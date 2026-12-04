import { spawn } from 'node:child_process';

type ShellExecResult = {
  exitCode: number | null;
  signal: string | null;
  output: string;
  truncated: boolean;
  timedOut: boolean;
  durationMs: number;
};

type ShellExecOptions = {
  cwd: string;
  command: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  spawnProcess?: typeof spawn;
};

const OUTPUT_LIMIT = 30_000;
const OUTPUT_HEAD = 5_000;
const OUTPUT_TAIL = 25_000;

function stripAnsi(value: string): string {
  return value.replace(/\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07]*(?:\x07|\x1b\\)|[@-_])/g, '');
}

/** Runs one user command in its project directory; the shell process group is terminated on timeout or abort. Used by shell-exec routes. */
export function executeShellCommand({ cwd, command, signal, timeoutMs = 120_000, spawnProcess = spawn }: ShellExecOptions): Promise<ShellExecResult> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const windows = process.platform === 'win32';
    const shell = windows ? (process.env.ComSpec || 'cmd.exe') : (process.env.SHELL || '/bin/bash');
    const args = windows ? ['/d', '/s', '/c', command] : ['-lc', command];
    let child: ReturnType<typeof spawn>;
    try {
      child = spawnProcess(shell, args, {
        cwd,
        env: { ...process.env, TERM: 'dumb', NO_COLOR: '1', GIT_PAGER: 'cat', PAGER: 'cat' },
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: !windows,
      });
    } catch (error) {
      reject(error);
      return;
    }

    let head = '';
    let tail = '';
    let total = 0;
    let timedOut = false;
    let forceKillTimer: ReturnType<typeof setTimeout> | undefined;
    const append = (data: Buffer) => {
      const clean = stripAnsi(data.toString());
      total += clean.length;
      head = (head + clean).slice(0, OUTPUT_HEAD);
      tail = (tail + clean).slice(-OUTPUT_TAIL);
    };
    child.stdout?.on('data', append);
    child.stderr?.on('data', append);

    const kill = () => {
      // The group is signalled even after the shell exits: a backgrounded child can still be alive in it.
      if (!child.pid || (windows && child.exitCode !== null)) return;
      const send = (killSignal: NodeJS.Signals) => {
        try {
          if (windows) child.kill(killSignal);
          else process.kill(-child.pid!, killSignal);
        } catch { /* The process already exited. */ }
      };
      send('SIGTERM');
      forceKillTimer = setTimeout(() => send('SIGKILL'), 2_000);
      forceKillTimer.unref?.();
    };
    const onAbort = () => kill();
    signal?.addEventListener('abort', onAbort, { once: true });
    if (signal?.aborted) kill();
    const timeout = setTimeout(() => { timedOut = true; kill(); }, timeoutMs);
    timeout.unref?.();
    const cleanup = () => {
      clearTimeout(timeout);
      if (forceKillTimer) clearTimeout(forceKillTimer);
      if (detachTimer) clearTimeout(detachTimer);
      signal?.removeEventListener('abort', onAbort);
    };
    // A command such as `npm run dev &` leaves a background process holding the pipes,
    // so 'close' would never fire. Once the shell itself exits, stop reading after a grace period.
    let detachTimer: ReturnType<typeof setTimeout> | undefined;
    child.once('exit', () => {
      detachTimer = setTimeout(() => { child.stdout?.destroy(); child.stderr?.destroy(); }, 1_000);
      detachTimer.unref?.();
    });
    child.once('error', (error) => { cleanup(); reject(error); });
    child.once('close', (exitCode, exitSignal) => {
      cleanup();
      const truncated = total > OUTPUT_LIMIT;
      const output = truncated
        ? `${head}… [${total - OUTPUT_LIMIT} chars truncated] …${tail}`
        : total <= OUTPUT_HEAD ? head : head + tail.slice(OUTPUT_HEAD - total);
      resolve({ exitCode, signal: exitSignal, output, truncated, timedOut, durationMs: Date.now() - started });
    });
  });
}
