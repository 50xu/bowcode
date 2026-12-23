import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { Codex } from '@openai/codex-sdk';
import type { Thread, ThreadOptions } from '@openai/codex-sdk';

import { CODEX_PREDEFINED_MODELS } from '@/modules/providers/list/codex/codex-models.provider.js';
import { codexRuntime } from '@/modules/providers/list/codex/codex-runtime.provider.js';
import type { ProviderRuntimeContext } from '@/shared/index.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const codexPath = path.join(repoRoot, 'node_modules', '.bin', 'codex');
const testHome = await mkdtemp(path.join(os.tmpdir(), 'bowcode-codex-test-home-'));
const testCwd = await mkdtemp(path.join(os.tmpdir(), 'bowcode-codex-test-cwd-'));
const previousCodexHome = process.env.CODEX_HOME;
process.env.CODEX_HOME = testHome;
test.after(async () => {
  if (previousCodexHome === undefined) {
    delete process.env.CODEX_HOME;
  } else {
    process.env.CODEX_HOME = previousCodexHome;
  }
  await Promise.all([
    rm(testHome, { recursive: true, force: true }),
    rm(testCwd, { recursive: true, force: true }),
  ]);
});
const defaultModel = CODEX_PREDEFINED_MODELS.OPTIONS.find(
  (option) => option.value === CODEX_PREDEFINED_MODELS.DEFAULT,
);
assert.ok(defaultModel?.effort?.values.length, 'the default model must define reasoning efforts');

// Codex 0.175 restricted --config keys; validate the SDK's real overrides offline.
for (const permissionMode of ['default', 'acceptEdits', 'bypassPermissions']) {
  for (const { value: effort } of defaultModel.effort.values) {
    test(`Codex accepts runtime config overrides for ${permissionMode} with ${effort} effort`, async (t) => {
      let capturedOptions: ThreadOptions | undefined;
      let capturedConfig: Record<string, unknown> | undefined;
      const messages: unknown[] = [];
      const thread = {
        id: 'config-probe',
        async runStreamed() {
          return { events: (async function* () {
            yield { type: 'thread.started', thread_id: 'config-probe' };
          })() };
        },
      } as unknown as Thread;
      const start = t.mock.method(Codex.prototype, 'startThread', function (this: Codex, options?: ThreadOptions) {
        capturedOptions = options;
        capturedConfig = (this as unknown as { options?: { config?: Record<string, unknown> } }).options?.config;
        return thread;
      });
      const context: ProviderRuntimeContext = {
        resolveProviderSessionId: () => null,
        resolveResumeModel: async (_sessionId, model) => model ?? undefined,
        getProviderModels: async () => CODEX_PREDEFINED_MODELS,
        normalizeMessage: () => [],
        isProviderInstalled: async () => true,
      };

      await codexRuntime.run('probe', {
        permissionMode,
        model: CODEX_PREDEFINED_MODELS.DEFAULT,
        effort,
        cwd: testCwd,
      }, { isWebSocketWriter: true, send: (message) => messages.push(message) }, context);

      assert.equal(start.mock.callCount(), 1);
      assert.ok(capturedOptions);
      assert.equal(capturedOptions.model, CODEX_PREDEFINED_MODELS.DEFAULT);
      assert.equal(capturedOptions.modelReasoningEffort, effort);
      assert.equal(capturedOptions.approvalPolicy, permissionMode === 'default' ? 'on-request' : 'never');
      assert.deepEqual(capturedConfig, permissionMode === 'default' ? { approvals_reviewer: 'auto_review' } : undefined);
      assert.ok(!messages.some((message: any) => message.kind === 'error'));
      start.mock.restore();

      await t.test('real SDK serialization produces CLI-supported config keys', {
        skip: process.platform === 'win32' ? 'the fake executable requires a Unix shebang' : false,
      }, async (t) => {
        const tempDir = await mkdtemp(path.join(os.tmpdir(), 'bowcode-codex-config-'));
        t.after(() => rm(tempDir, { recursive: true, force: true }));
        const argvPath = path.join(tempDir, 'argv.json');
        const fakeExecutable = path.join(tempDir, 'codex.cjs');
        await writeFile(fakeExecutable, [
          '#!/usr/bin/env node',
          `require('node:fs').writeFileSync(${JSON.stringify(argvPath)}, JSON.stringify(process.argv.slice(2)));`,
          'process.stdin.resume();',
          "process.stdin.on('end', () => process.exit(0));",
          '',
        ].join('\n'));
        await chmod(fakeExecutable, 0o755);

        const codex = new Codex({ codexPathOverride: fakeExecutable, config: capturedConfig as { [key: string]: string } | undefined });
        // The fake CLI only records argv; ignore a missing-turn failure from the SDK.
        await codex.startThread(capturedOptions).run('probe').catch(() => {});
        const argv = JSON.parse(await readFile(argvPath, 'utf8')) as string[];
        const overrides: string[] = [];
        for (let index = 0; index < argv.length; index += 1) {
          if (argv[index] === '--config') {
            assert.ok(argv[index + 1], '--config must have a value');
            overrides.push(argv[index + 1]);
          }
        }
        assert.ok(overrides.includes(`approval_policy="${capturedOptions?.approvalPolicy}"`));
        assert.ok(overrides.includes(`model_reasoning_effort="${effort}"`));
        assert.equal(overrides.includes('approvals_reviewer="auto_review"'), permissionMode === 'default');

        const codexHome = await mkdtemp(path.join(os.tmpdir(), 'bowcode-codex-home-'));
        t.after(() => rm(codexHome, { recursive: true, force: true }));
        const result = spawnSync(codexPath, [
          ...overrides.flatMap((override) => ['--config', override]),
          'debug', 'models', '--bundled',
        ], {
          encoding: 'utf8',
          env: { ...process.env, CODEX_HOME: codexHome },
          timeout: 60_000,
          maxBuffer: 64 * 1024 * 1024,
        });
        assert.ifError(result.error);
        assert.equal(result.status, 0, `Codex rejected SDK config overrides: ${result.stderr}`);
      });
    });
  }
}

test('Codex resumes a thread with an image through CLI-supported arguments', {
  skip: process.platform === 'win32' ? 'the fake executable requires a Unix shebang' : false,
}, async (t) => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'bowcode-codex-resume-'));
  t.after(() => rm(tempDir, { recursive: true, force: true }));
  const argvPath = path.join(tempDir, 'argv.json');
  const fakeExecutable = path.join(tempDir, 'codex.cjs');
  await writeFile(fakeExecutable, [
    '#!/usr/bin/env node',
    `require('node:fs').writeFileSync(${JSON.stringify(argvPath)}, JSON.stringify(process.argv.slice(2)));`,
    'process.stdin.resume();',
    "process.stdin.on('end', () => process.exit(0));",
    '',
  ].join('\n'));
  await chmod(fakeExecutable, 0o755);

  const original = Codex.prototype.resumeThread;
  const resume = t.mock.method(Codex.prototype, 'resumeThread', function (this: Codex, id: string, options?: ThreadOptions) {
    const config = (this as unknown as { options?: { config?: Record<string, unknown> } }).options?.config;
    const fake = new Codex({ codexPathOverride: fakeExecutable, config: config as { [key: string]: string } | undefined });
    return original.call(fake, id, options);
  });
  const start = t.mock.method(Codex.prototype, 'startThread', () => {
    throw new Error('startThread must not be called when resuming');
  });
  const threadId = '019b0000-0000-7000-8000-000000000000';
  const imagePath = path.join(repoRoot, 'public', 'favicon.png');
  const messages: unknown[] = [];
  const context: ProviderRuntimeContext = {
    resolveProviderSessionId: () => threadId,
    resolveResumeModel: async (_sessionId, model) => model ?? undefined,
    getProviderModels: async () => CODEX_PREDEFINED_MODELS,
    normalizeMessage: () => [],
    isProviderInstalled: async () => true,
  };
  await codexRuntime.run('describe this image', {
    sessionId: 'app-session',
    permissionMode: 'default',
    model: CODEX_PREDEFINED_MODELS.DEFAULT,
    cwd: repoRoot,
    images: [{ path: imagePath, mimeType: 'image/png' }],
  }, { isWebSocketWriter: true, send: (message) => messages.push(message) }, context);

  // SDK 0.179 moved the thread id behind `--`; SDK and CLI must stay on matching versions.
  const argv = JSON.parse(await readFile(argvPath, 'utf8')) as string[];
  assert.equal(argv[0], 'exec');
  assert.equal(resume.mock.callCount(), 1);
  assert.equal(start.mock.callCount(), 0);
  const resumeIndex = argv.indexOf('resume');
  const separator = argv.indexOf('--');
  assert.ok(resumeIndex > 0);
  assert.ok(separator > resumeIndex);
  assert.deepEqual(argv.slice(separator + 1), [threadId]);
  assert.ok(argv.some((arg, index) => arg === '--image'
    && index > resumeIndex && index < separator && argv[index + 1] === imagePath));

  const codexHome = await mkdtemp(path.join(os.tmpdir(), 'bowcode-codex-home-'));
  t.after(() => rm(codexHome, { recursive: true, force: true }));
  const env: NodeJS.ProcessEnv = { ...process.env, CODEX_HOME: codexHome };
  delete env.OPENAI_API_KEY;
  delete env.CODEX_API_KEY;
  delete env.OPENAI_BASE_URL;
  const result = spawnSync(codexPath, argv, {
    input: 'describe this image',
    encoding: 'utf8',
    timeout: 60_000,
    maxBuffer: 64 * 1024 * 1024,
    env,
  });
  assert.ok(!result.error, `Codex failed: ${result.error}; stderr: ${result.stderr}`);
  assert.notEqual(result.status, 2, result.stderr);
  assert.doesNotMatch(result.stderr, /unexpected argument|error: invalid value|Usage: codex/i, result.stderr);
  assert.match(result.stderr, /Not logged in/, result.stderr);
});

test('reviewer override follows user and project Codex config', async (t) => {
  const userConfigPath = path.join(testHome, 'config.toml');
  const projectConfigPath = path.join(testCwd, '.codex', 'config.toml');
  const thread = {
    id: 'config-probe',
    async runStreamed() { return { events: (async function* () {})() }; },
  } as unknown as Thread;
  const context: ProviderRuntimeContext = {
    resolveProviderSessionId: () => null,
    resolveResumeModel: async () => 'test-model',
    getProviderModels: async () => ({ OPTIONS: [], DEFAULT: 'test-model' }),
    normalizeMessage: () => [],
    isProviderInstalled: async () => true,
  };

  for (const { name, userConfig, projectConfig, expected } of [
    { name: 'explicit user reviewer', userConfig: 'approvals_reviewer = "user"', expected: undefined },
    { name: 'non OpenAI user provider', userConfig: 'model_provider = "azure"', expected: undefined },
    { name: 'non OpenAI active profile', userConfig: 'profile = "p"\n[profiles.p]\nmodel_provider = "azure"', expected: undefined },
    { name: 'explicit project reviewer', projectConfig: 'approvals_reviewer = "user"', expected: undefined },
    { name: 'explicit OpenAI provider', userConfig: 'model_provider = "openai"', expected: 'auto_review' },
  ]) {
    await t.test(name, async (subtest) => {
      await writeFile(userConfigPath, userConfig ?? '');
      await mkdir(path.dirname(projectConfigPath), { recursive: true });
      await writeFile(projectConfigPath, projectConfig ?? '');
      let capturedConfig: Record<string, unknown> | undefined;
      const start = subtest.mock.method(Codex.prototype, 'startThread', function (this: Codex) {
        capturedConfig = (this as unknown as { options?: { config?: Record<string, unknown> } }).options?.config;
        return thread;
      });
      await codexRuntime.run('probe', { permissionMode: 'default', cwd: testCwd }, {
        isWebSocketWriter: true,
        send: () => {},
      }, context);
      assert.equal(start.mock.callCount(), 1);
      assert.equal(capturedConfig?.approvals_reviewer, expected);
    });
  }
});

test('Codex rejects an unknown config key (negative control for restricted --config)', async (t) => {
  const codexHome = await mkdtemp(path.join(os.tmpdir(), 'bowcode-codex-home-'));
  t.after(() => rm(codexHome, { recursive: true, force: true }));
  const result = spawnSync(codexPath, [
    '--config', 'bowcode_probe_unknown_key="x"', 'debug', 'models', '--bundled',
  ], {
    encoding: 'utf8',
    env: { ...process.env, CODEX_HOME: codexHome },
    timeout: 60_000,
  });
  assert.ifError(result.error);
  assert.notEqual(result.status, 0, 'the unknown config key must be rejected');
  assert.match(result.stderr, /unknown configuration field/);
});
