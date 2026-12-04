import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createServer } from 'node:http';
import express from 'express';
import { createShellExecRouter } from '../shell-exec.routes.js';
import { executeShellCommand } from '../shell-exec.service.js';

const app = express();
app.use(express.json());
app.use('/api/shell', createShellExecRouter({ resolveProjectPathById: (id) => id === 'known' ? process.cwd() : null }));
const server = createServer(app);
let base = '';
before(async () => {
  await new Promise<void>((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
after(async () => { await new Promise<void>((resolve) => server.close(() => resolve())); });

async function request(body: unknown) {
  const response = await fetch(`${base}/api/shell/exec`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() as Record<string, unknown> };
}

test('route validates input and project resolution', async () => {
  assert.equal((await request({ projectId: '', command: 'pwd' })).status, 400);
  assert.equal((await request({ projectId: 'known', command: ' ' })).status, 400);
  assert.equal((await request({ projectId: 'known', command: 'x'.repeat(10001) })).status, 400);
  assert.equal((await request({ projectId: 'missing', command: 'pwd' })).status, 404);
});

test('returns output and exit code, including nonzero exit', async () => {
  const success = await request({ projectId: 'known', command: 'printf hello' });
  assert.equal(success.status, 200);
  assert.equal(success.body.output, 'hello');
  assert.equal(success.body.exitCode, 0);
  const failure = await request({ projectId: 'known', command: 'printf failed >&2; exit 7' });
  assert.equal(failure.status, 200);
  assert.equal(failure.body.output, 'failed');
  assert.equal(failure.body.exitCode, 7);
});

test('strips ANSI and truncates output with head and tail', async () => {
  const colored = await executeShellCommand({ cwd: process.cwd(), command: "printf '\\033[31mred\\033[0m'" });
  assert.equal(colored.output, 'red');
  const long = await executeShellCommand({ cwd: process.cwd(), command: "printf 'A%.0s' {1..31000}; printf Z" });
  assert.equal(long.truncated, true);
  assert.ok(long.output.startsWith('AAAA'));
  assert.ok(long.output.includes('chars truncated'));
  assert.ok(long.output.endsWith('Z'));
});

test('timeout kills the shell process group', async () => {
  const result = await executeShellCommand({ cwd: process.cwd(), command: 'sleep 30 & wait', timeoutMs: 30 });
  assert.equal(result.timedOut, true);
  assert.ok(result.durationMs < 3000);
});

test('returns once the shell exits even if a background child keeps the pipes open', { skip: process.platform === 'win32' }, async () => {
  const started = Date.now();
  const result = await executeShellCommand({ cwd: process.cwd(), command: 'sleep 30 & echo started', timeoutMs: 20_000 });
  assert.equal(result.exitCode, 0);
  assert.match(result.output, /started/);
  assert.equal(result.timedOut, false);
  assert.ok(Date.now() - started < 10_000);
});


test('preserves multi-byte UTF-8 output across chunks', async () => {
  const result = await executeShellCommand({
    cwd: process.cwd(),
    command: `"${process.execPath}" -e 'const data = Buffer.from("tiếng Việt ✓"); let i = 0; const timer = setInterval(() => { process.stdout.write(data.subarray(i, ++i)); if (i === data.length) clearInterval(timer); }, 10)'`,
  });
  assert.equal(result.output, 'tiếng Việt ✓');
});
