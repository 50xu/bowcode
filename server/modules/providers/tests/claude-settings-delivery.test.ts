import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test, { beforeEach } from 'node:test';

import { CLAUDE_PREDEFINED_MODELS } from '@/modules/providers/list/claude/claude-models.provider.js';
import { queryClaudeSDK } from '@/modules/providers/list/claude/claude-runtime.provider.js';
import { resetClaudeMcpServersDeliveryCache } from '@/shared/claude-cli-path.js';
import type { ProviderRuntimeContext } from '@/shared/types.js';

beforeEach(() => resetClaudeMcpServersDeliveryCache());

for (const [version, effort, expected] of [
  ['2.1.345', 'ultracode', 'initialize'],
  ['2.1.300', 'ultracode', 'argv'],
  ['2.1.345', 'high', undefined],
] as const) {
  test(`runtime settings delivery for ${version} with ${effort} is ${expected}`, async (t) => {
    t.mock.method(console, 'warn', () => {});
    const directory = await mkdtemp(path.join(os.tmpdir(), 'claude-settings-delivery-'));
    const previousPath = process.env.CLAUDE_CLI_PATH;
    try {
      const script = path.join(directory, 'claude.mjs');
      await writeFile(script, `if (process.argv[2] !== '--version') process.exit(1);\nconsole.log('${version} (Claude Code)');\n`);
      process.env.CLAUDE_CLI_PATH = script;
      let captured: { settings?: { ultracode?: boolean }; settingsDelivery?: string } | undefined;
      const context: ProviderRuntimeContext = {
        resolveProviderSessionId: () => null,
        resolveResumeModel: async () => undefined,
        getProviderModels: async () => CLAUDE_PREDEFINED_MODELS,
        normalizeMessage: () => [],
        isProviderInstalled: async () => true,
        createQuery: ({ options }) => {
          captured = options;
          const iterator = (async function* () { /* no messages */ })();
          return Object.assign(iterator, { interrupt: async () => {}, stopTask: async () => {} }) as never;
        },
      };
      await queryClaudeSDK('hello', {
        sessionId: 'settings-delivery-session', cwd: directory, model: 'best', effort,
      }, { send: () => {}, userId: null } as never, context);
      assert.ok(captured, 'the runtime never created a query');
      assert.equal(captured.settingsDelivery, expected);
      assert.equal(captured.settings?.ultracode, effort === 'ultracode' ? true : undefined);
    } finally {
      if (previousPath === undefined) delete process.env.CLAUDE_CLI_PATH;
      else process.env.CLAUDE_CLI_PATH = previousPath;
      resetClaudeMcpServersDeliveryCache();
      await rm(directory, { recursive: true, force: true });
    }
  });
}
