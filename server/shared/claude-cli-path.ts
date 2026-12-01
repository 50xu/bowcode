import { execFile, execFileSync } from 'node:child_process';
import { stripVTControlCharacters } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_CLAUDE_COMMAND = 'claude';
const CLAUDE_SCRIPT_EXTENSIONS = new Set(['.cjs', '.js', '.jsx', '.mjs', '.ts', '.tsx']);
const CLAUDE_WRAPPER_SEGMENTS = ['node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe'] as const;

// SDK 0.3.333 defaults to initialize delivery, which requires Claude Code >= 2.1.326.
const MINIMUM_MCP_INITIALIZE_VERSION = [2, 1, 326] as const;
const MCP_DELIVERY_CACHE_TTL_MS = 60_000;
const mcpDeliveryCache = new Map<string, {
  expiresAt: number;
  promise: Promise<'argv' | 'initialize'>;
}>();
const warnedMcpVersions = new Map<string, Set<string>>();

function parseClaudeVersion(output: string): RegExpMatchArray | null {
  return stripVTControlCharacters(output).match(/\b(\d+)\.(\d+)\.(\d+)(-[\da-zA-Z.-]+)?/);
}

function probeClaudeMcpVersion(executablePath: string): Promise<string | null> {
  return new Promise((resolve) => {
    const isScript = /\.(?:js|mjs|cjs)$/i.test(executablePath);
    const child = execFile(
      isScript ? process.execPath : executablePath,
      isScript ? [executablePath, '--version'] : ['--version'],
      { encoding: 'utf8', timeout: 5_000, windowsHide: true },
      (error, stdout) => resolve(error ? null : parseClaudeVersion(stdout)?.[0] ?? null),
    );
    // execFile pipes stdin; close it immediately so version probes cannot wait for input.
    child.stdin?.end();
  });
}

/**
 * Used by the providers' Claude runtime to keep MCP delivery compatible with the
 * user's installed CLI. Undefined selects the SDK's bundled binary without probing.
 * Per-path promises deduplicate probes and cache results for 60 seconds; probe
 * failures and unparseable versions conservatively select command-line delivery.
 */
export async function resolveClaudeMcpServersDelivery(
  executablePath: string | undefined,
  deps: { probeVersion?: (path: string) => Promise<string | null>; now?: () => number } = {},
): Promise<'argv' | 'initialize'> {
  if (executablePath === undefined) {
    return 'initialize';
  }

  const now = deps.now ?? Date.now;
  const cached = mcpDeliveryCache.get(executablePath);
  if (cached && cached.expiresAt > now()) {
    return cached.promise;
  }

  const entry = {
    expiresAt: Infinity,
    promise: Promise.resolve<'argv' | 'initialize'>('argv'),
  };
  entry.promise = Promise.resolve().then(async () => {
    let version: string | null;
    try {
      version = await (deps.probeVersion ?? probeClaudeMcpVersion)(executablePath);
    } catch {
      version = null;
    }
    const parsed = version === null ? null : parseClaudeVersion(version);
    let delivery: 'argv' | 'initialize' = 'argv';
    if (parsed) {
      for (const [index, minimum] of MINIMUM_MCP_INITIALIZE_VERSION.entries()) {
        const actual = Number(parsed[index + 1]);
        if (actual !== minimum) {
          delivery = actual > minimum ? 'initialize' : 'argv';
          break;
        }
        if (index === 2 && !parsed[4]) {
          delivery = 'initialize';
        }
      }
    }
    if (delivery === 'argv') {
      const label = parsed?.[0] ?? 'unknown';
      const warnedVersions = warnedMcpVersions.get(executablePath) ?? new Set<string>();
      if (!warnedVersions.has(label)) {
        warnedVersions.add(label);
        warnedMcpVersions.set(executablePath, warnedVersions);
        console.warn(`[Claude SDK] Claude Code at ${executablePath} reports version ${label}, not 2.1.326 or newer; MCP servers are passed on the command line (--mcp-config). Update Claude Code to keep their env and headers off the command line.`);
      }
    }
    entry.expiresAt = now() + MCP_DELIVERY_CACHE_TTL_MS;
    return delivery;
  });
  mcpDeliveryCache.set(executablePath, entry);
  return entry.promise;
}

/** Test-only: used by shared MCP delivery tests to reset cached probes and warning deduplication. */
export function resetClaudeMcpServersDeliveryCache(): void {
  mcpDeliveryCache.clear();
  warnedMcpVersions.clear();
}

/** Used by shared CLI-path tests to inject platform and filesystem behavior without launching a CLI. */
export type ResolveClaudeCodeExecutablePathDependencies = {
  execFileSync?: typeof execFileSync;
  existsSync?: typeof fs.existsSync;
  platform?: NodeJS.Platform;
  readFileSync?: typeof fs.readFileSync;
};

function getPathApi(platform: NodeJS.Platform) {
  return platform === 'win32' ? path.win32 : path;
}

function stripWrappingQuotes(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function isPathLike(value: string): boolean {
  return value.includes('/') || value.includes('\\');
}

function resolveClaudeWrapperBinary(
  wrapperPath: string,
  deps: Required<ResolveClaudeCodeExecutablePathDependencies>,
): string | null {
  const pathApi = getPathApi(deps.platform);
  const directCandidate = pathApi.resolve(pathApi.dirname(wrapperPath), ...CLAUDE_WRAPPER_SEGMENTS);

  if (deps.existsSync(directCandidate)) {
    return directCandidate;
  }

  let content: string;
  try {
    content = deps.readFileSync(wrapperPath, 'utf8');
  } catch {
    return null;
  }

  const matches = content.matchAll(/["']([^"'\\\r\n]*claude\.exe)["']/gi);
  for (const match of matches) {
    const rawTarget = match[1]
      .replace(/^\$basedir[\\/]/i, '')
      .replace(/^%dp0%[\\/]/i, '')
      .replace(/^%~dp0[\\/]/i, '');
    const normalizedTarget = rawTarget.replace(/[\\/]/g, pathApi.sep);
    const candidate = pathApi.isAbsolute(normalizedTarget)
      ? normalizedTarget
      : pathApi.resolve(pathApi.dirname(wrapperPath), normalizedTarget);

    if (deps.existsSync(candidate)) {
      return candidate;
    }
  }

  return null;
}

/**
 * Windows has no PATH lookup to fall back on: the SDK spawns the path we hand
 * it with a raw `child_process.spawn`, which never consults PATH or PATHEXT.
 * A bare `claude` therefore fails with "native binary not found at claude"
 * even on a machine where the CLI is installed and on PATH, so an unresolved
 * default returns undefined and lets the SDK use its own bundled binary.
 */
function resolveWindowsClaudeExecutablePath(
  configuredPath: string,
  configuredExplicitly: boolean,
  deps: Required<ResolveClaudeCodeExecutablePathDependencies>,
): string | undefined {
  const pathApi = getPathApi(deps.platform);
  const extension = pathApi.extname(configuredPath).toLowerCase();
  const explicitPath = isPathLike(configuredPath) || pathApi.isAbsolute(configuredPath);
  // An explicit CLAUDE_CLI_PATH is the operator's call even when we cannot
  // verify it; only our own `claude` default defers to the SDK.
  const unresolved = configuredExplicitly ? configuredPath : undefined;

  if (CLAUDE_SCRIPT_EXTENSIONS.has(extension)) {
    return configuredPath;
  }

  if (explicitPath && extension === '.exe') {
    return configuredPath;
  }

  if (explicitPath) {
    return resolveClaudeWrapperBinary(configuredPath, deps) ?? unresolved;
  }

  try {
    const stdout = deps.execFileSync('where.exe', [configuredPath], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
    });
    const candidates = stdout
      .split(/\r?\n/)
      .map((entry) => entry.trim())
      .filter(Boolean);

    for (const candidate of candidates) {
      if (pathApi.extname(candidate).toLowerCase() === '.exe') {
        return candidate;
      }
    }

    for (const candidate of candidates) {
      const resolved = resolveClaudeWrapperBinary(candidate, deps);
      if (resolved) {
        return resolved;
      }
    }
  } catch {
    return unresolved;
  }

  return unresolved;
}

/**
 * Used by providers' Claude runtime, authentication, CLI, and quota services to
 * resolve the Claude Code executable to hand the SDK or invoke directly.
 *
 * Returns undefined when no real executable could be found and the caller did
 * not configure one, which means "let the SDK pick its own bundled binary".
 */
export function resolveClaudeCodeExecutablePath(
  configuredPath: string | undefined = process.env.CLAUDE_CLI_PATH,
  dependencies: ResolveClaudeCodeExecutablePathDependencies = {},
): string | undefined {
  const deps: Required<ResolveClaudeCodeExecutablePathDependencies> = {
    execFileSync: dependencies.execFileSync ?? execFileSync,
    existsSync: dependencies.existsSync ?? fs.existsSync,
    platform: dependencies.platform ?? process.platform,
    readFileSync: dependencies.readFileSync ?? fs.readFileSync,
  };

  const configuredExplicitly = Boolean(stripWrappingQuotes(configuredPath || ''));
  const normalizedPath = stripWrappingQuotes(configuredPath || DEFAULT_CLAUDE_COMMAND);
  if (deps.platform !== 'win32') {
    return normalizedPath;
  }

  return resolveWindowsClaudeExecutablePath(normalizedPath, configuredExplicitly, deps);
}
