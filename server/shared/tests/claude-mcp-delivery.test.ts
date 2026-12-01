import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test, { beforeEach } from 'node:test';

import {
  resetClaudeMcpServersDeliveryCache,
  resolveClaudeMcpServersDelivery,
} from '@/shared/claude-cli-path.js';

beforeEach(() => {
  resetClaudeMcpServersDeliveryCache();
});

test('undefined uses bundled CLI delivery without probing', async () => {
  assert.equal(await resolveClaudeMcpServersDelivery(undefined, {
    probeVersion: async () => assert.fail('must not probe the bundled CLI'),
  }), 'initialize');
});

for (const version of ['2.1.326', '2.1.333', '2.2.0', '3.0.0', '2.1.1000']) {
  test(`${version} supports initialize delivery`, async () => {
    assert.equal(await resolveClaudeMcpServersDelivery('claude', {
      probeVersion: async () => version,
    }), 'initialize');
  });
}

for (const version of ['2.1.325', '2.0.999', '1.9.999', '2.1.326-dev', null, 'unparseable']) {
  test(`${version ?? 'unknown'} falls back to argv delivery`, async (t) => {
    t.mock.method(console, 'warn', () => {});
    assert.equal(await resolveClaudeMcpServersDelivery('claude', {
      probeVersion: async () => version,
    }), 'argv');
  });
}

test('probe failures fall back to argv delivery', async (t) => {
  t.mock.method(console, 'warn', () => {});
  assert.equal(await resolveClaudeMcpServersDelivery('claude', {
    probeVersion: async () => { throw new Error('probe failed'); },
  }), 'argv');
});

test('parses the first version token and strips ANSI', async () => {
  assert.equal(await resolveClaudeMcpServersDelivery('claude', {
    probeVersion: async () => '\u001b[32m2.1.330\u001b[0m (Claude Code) 1.0.0',
  }), 'initialize');
});

test('caches per path for 60 seconds and warns once per path and version', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  let now = 0;
  let probes = 0;
  let version = '2.1.300';
  const deps = {
    now: () => now,
    probeVersion: async () => { probes += 1; return version; },
  };
  assert.equal(await resolveClaudeMcpServersDelivery('claude', deps), 'argv');
  now = 59_999;
  assert.equal(await resolveClaudeMcpServersDelivery('claude', deps), 'argv');
  assert.equal(probes, 1);
  now = 60_000;
  assert.equal(await resolveClaudeMcpServersDelivery('claude', deps), 'argv');
  assert.equal(probes, 2);
  assert.equal(warn.mock.callCount(), 1);
  assert.match(String(warn.mock.calls[0].arguments[0]), /version 2\.1\.300, not 2\.1\.326 or newer/);

  version = '2.1.301';
  now = 120_000;
  await resolveClaudeMcpServersDelivery('claude', deps);
  await resolveClaudeMcpServersDelivery('other-claude', deps);
  assert.equal(probes, 4);
  assert.equal(warn.mock.callCount(), 3);
});

test('concurrent calls share one pending probe even after 60 seconds', async () => {
  let probes = 0;
  let now = 0;
  let finishProbe!: (version: string) => void;
  const version = new Promise<string>((resolve) => { finishProbe = resolve; });
  const deps = {
    now: () => now,
    probeVersion: async () => { probes += 1; return version; },
  };
  const first = resolveClaudeMcpServersDelivery('claude', deps);
  now = 60_001;
  const second = resolveClaudeMcpServersDelivery('claude', deps);
  finishProbe('2.1.333');
  assert.deepEqual(await Promise.all([first, second]), ['initialize', 'initialize']);
  assert.equal(probes, 1);
});

for (const [version, expected] of [['2.1.330', 'initialize'], ['2.1.300', 'argv']] as const) {
  test(`default probe runs a temporary .mjs launcher reporting ${version}`, async (t) => {
    t.mock.method(console, 'warn', () => {});
    const directory = await mkdtemp(path.join(os.tmpdir(), 'bowcode-claude-mcp-delivery-'));
    try {
      const script = path.join(directory, 'claude.mjs');
      await writeFile(script, `if (process.argv[2] !== '--version') process.exit(1);\nconsole.log('${version} (Claude Code)');\n`);
      assert.equal(await resolveClaudeMcpServersDelivery(script), expected);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
}
