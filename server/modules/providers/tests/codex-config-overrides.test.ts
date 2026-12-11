import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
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
const defaultModel = CODEX_PREDEFINED_MODELS.OPTIONS.find(
  (option) => option.value === CODEX_PREDEFINED_MODELS.DEFAULT,
);
assert.ok(defaultModel?.effort?.values.length, 'the default model must define reasoning efforts');

// Codex 0.175 restricted --config keys; validate the SDK's real overrides offline.
for (const permissionMode of ['default', 'acceptEdits', 'bypassPermissions']) {
  for (const { value: effort } of defaultModel.effort.values) {
    test(`Codex accepts runtime config overrides for ${permissionMode} with ${effort} effort`, async (t) => {
      let capturedOptions: ThreadOptions | undefined;
      const messages: unknown[] = [];
      const thread = {
        id: 'config-probe',
        async runStreamed() {
          return { events: (async function* () {
            yield { type: 'thread.started', thread_id: 'config-probe' };
          })() };
        },
      } as unknown as Thread;
      const start = t.mock.method(Codex.prototype, 'startThread', (options?: ThreadOptions) => {
        capturedOptions = options;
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
        cwd: repoRoot,
      }, { isWebSocketWriter: true, send: (message) => messages.push(message) }, context);

      assert.equal(start.mock.callCount(), 1);
      assert.ok(capturedOptions);
      assert.equal(capturedOptions.model, CODEX_PREDEFINED_MODELS.DEFAULT);
      assert.equal(capturedOptions.modelReasoningEffort, effort);
      assert.equal(capturedOptions.approvalPolicy, permissionMode === 'default' ? 'on-request' : 'never');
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

        const codex = new Codex({ codexPathOverride: fakeExecutable });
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
