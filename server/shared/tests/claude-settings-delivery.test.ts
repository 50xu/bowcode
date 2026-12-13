import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';

import {
  resetClaudeMcpServersDeliveryCache,
  resolveClaudeMcpServersDelivery,
  resolveClaudeSettingsDelivery,
} from '@/shared/claude-cli-path.js';

beforeEach(() => resetClaudeMcpServersDeliveryCache());

test('undefined uses bundled CLI settings delivery without probing', async () => {
  assert.equal(await resolveClaudeSettingsDelivery(undefined, {
    probeVersion: async () => assert.fail('must not probe the bundled CLI'),
  }), 'initialize');
});

for (const version of ['2.1.327', '2.1.330', '2.2.0', '3.0.0']) {
  test(`${version} supports initialize settings delivery`, async () => {
    assert.equal(await resolveClaudeSettingsDelivery('claude', {
      probeVersion: async () => version,
    }), 'initialize');
  });
}

for (const version of ['2.1.326', '2.0.999', '2.1.327-dev', null, 'unparseable']) {
  test(`${version ?? 'unknown'} falls back to argv settings delivery`, async (t) => {
    t.mock.method(console, 'warn', () => {});
    assert.equal(await resolveClaudeSettingsDelivery('claude', {
      probeVersion: async () => version,
    }), 'argv');
  });
}

test('probe failures fall back to argv settings delivery', async (t) => {
  t.mock.method(console, 'warn', () => {});
  assert.equal(await resolveClaudeSettingsDelivery('claude', {
    probeVersion: async () => { throw new Error('probe failed'); },
  }), 'argv');
});

test('settings warnings are emitted once per path and version and reset with the cache', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  let now = 0;
  let version = '2.1.300';
  const deps = { now: () => now, probeVersion: async () => version };
  await resolveClaudeSettingsDelivery('claude', deps);
  now = 60_000;
  await resolveClaudeSettingsDelivery('claude', deps);
  assert.equal(warn.mock.callCount(), 1);
  assert.equal(warn.mock.calls[0].arguments[0], '[Claude SDK] Claude Code at claude reports version 2.1.300, not 2.1.327 or newer; inline settings are passed on the command line (--settings). Update Claude Code so a future Claude Agent SDK can keep starting it.');
  version = '2.1.301';
  now = 120_000;
  await resolveClaudeSettingsDelivery('claude', deps);
  await resolveClaudeSettingsDelivery('other-claude', deps);
  assert.equal(warn.mock.callCount(), 3);
  resetClaudeMcpServersDeliveryCache();
  await resolveClaudeSettingsDelivery('claude', deps);
  assert.equal(warn.mock.callCount(), 4);
});

for (const settingsFirst of [false, true]) {
  test(`both resolvers share one pending probe and its TTL (settings first: ${settingsFirst})`, async (t) => {
    t.mock.method(console, 'warn', () => {});
    let now = 0;
    let probes = 0;
    let finishProbe!: (version: string) => void;
    const pending = new Promise<string>((resolve) => { finishProbe = resolve; });
    const deps = {
      now: () => now,
      probeVersion: async () => { probes += 1; return pending; },
    };
    const resolvers = settingsFirst
      ? [resolveClaudeSettingsDelivery, resolveClaudeMcpServersDelivery]
      : [resolveClaudeMcpServersDelivery, resolveClaudeSettingsDelivery];
    const first = resolvers[0]('claude', deps);
    now = 60_001;
    const second = resolvers[1]('claude', deps);
    finishProbe('2.1.326');
    assert.deepEqual(await Promise.all([first, second]), settingsFirst ? ['argv', 'initialize'] : ['initialize', 'argv']);
    assert.equal(probes, 1);
    now = 120_000;
    assert.equal(await resolveClaudeSettingsDelivery('claude', deps), 'argv');
    assert.equal(await resolveClaudeMcpServersDelivery('claude', deps), 'initialize');
    assert.equal(probes, 1);
    now = 120_001;
    await resolveClaudeSettingsDelivery('claude', deps);
    await resolveClaudeMcpServersDelivery('claude', deps);
    assert.equal(probes, 2);
  });
}
