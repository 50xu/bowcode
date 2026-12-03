import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLinearAgentService } from '../linear-agent.service.js';

test('reconcile installs and removes MCP and skill once per state', async () => {
  const values = new Map<string, string>();
  let connected = true;
  const calls: string[] = [];
  const service = createLinearAgentService({
    config: { get: (key) => values.get(key) ?? null, set: (key, value) => { values.set(key, value); } },
    connected: () => connected,
    mcp: {
      addMcpServerToAllProviders: async (input) => {
        assert.equal(input.name, 'bowcode-linear');
        assert.equal(input.scope, 'user');
        assert.equal(input.transport, 'stdio');
        assert.ok(input.env?.BOWCODE_LINEAR_MCP_TOKEN);
        calls.push('add');
        return [];
      },
      removeMcpServerFromAllProviders: async () => { calls.push('remove'); return []; },
    },
    skills: {
      addProviderSkills: async (provider, input) => { calls.push(`skill:${provider}`); assert.match(input.entries[0].content, /linear_get_issue/); return []; },
      removeProviderSkill: async (provider) => { calls.push(`unskill:${provider}`); return { removed: true, provider, directoryName: 'bowcode-linear' }; },
    },
  });
  await service.setProviderEnabled(7, true);
  assert.equal(service.getProviderStatus().agentIntegration.active, true);
  assert.equal(values.get('linear_agent_user_id'), '7');
  await service.reconcileAgentIntegration();
  assert.deepEqual(calls, ['add', 'skill:claude', 'skill:codex']);
  connected = false;
  await service.reconcileAgentIntegration();
  await service.reconcileAgentIntegration();
  assert.deepEqual(calls.slice(3), ['remove', 'unskill:claude', 'unskill:codex']);
  connected = true;
  await service.setProviderEnabled(7, false);
  assert.equal(service.getProviderStatus().agentIntegration.active, false);
});

test('provider failures are reported without throwing during startup', async () => {
  const service = createLinearAgentService({
    config: { get: (key) => ({ task_provider_linear_enabled: '1', linear_agent_user_id: '7' })[key as 'task_provider_linear_enabled'] ?? null, set: () => {} },
    connected: () => true,
    mcp: { addMcpServerToAllProviders: async () => [{ provider: 'claude', created: false, error: 'offline' }], removeMcpServerFromAllProviders: async () => [] },
    skills: { addProviderSkills: async () => { throw new Error('unavailable'); }, removeProviderSkill: async () => ({ removed: false, provider: 'claude', directoryName: 'bowcode-linear' }) },
  });
  const result = await service.reconcileAgentIntegration();
  assert.equal(result.agentIntegration.results?.length, 3);
});
