import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import express from 'express';
import { createLinearMcpRoutes } from '../linear-mcp.routes.js';
import { createLinearIssuesService } from '../linear-issues.service.js';

test('MCP route authenticates and dispatches all tools for a nested linked cwd', async () => {
  const calls: string[] = [];
  const issues = createLinearIssuesService({
    query: (async (_userId: number, document: string) => {
      calls.push(document);
      if (document.includes('commentCreate')) return { commentCreate: { success: true, comment: { id: 'comment', body: 'Done' } } };
      if (document.includes('issueCreate')) return { issueCreate: { success: true, issue: { id: 'new', identifier: 'ENG-2', title: 'New', url: 'url' } } };
      if (document.includes('issueUpdate')) return { issueUpdate: { success: true, issue: { id: 'issue', identifier: 'ENG-1', title: 'Updated', url: 'url' } } };
      if (document.includes('issues(filter:')) return { issues: { nodes: [{ identifier: 'ENG-1', title: 'Task', state: { name: 'Todo' }, priority: 1, assignee: null, url: 'url' }] } };
      if (document.includes('team(id:')) return { team: { states: { nodes: [{ id: 'started', name: 'In Progress', type: 'started', color: '#fff', position: 1 }] } } };
      return { issue: { id: 'issue', identifier: 'ENG-1', team: { id: 'team' }, comments: { nodes: [] } } };
    }) as never,
    links: { get: (id) => id === 'project' ? { projectId: id, teamId: 'team', linearProjectId: null } as never : null, upsert: (value) => value as never, delete: () => {} },
    projectExists: () => true,
    projectPaths: () => [{ project_id: 'project', project_path: '/workspace/app' }],
  });
  const app = express();
  app.use(express.json());
  app.use(createLinearMcpRoutes(issues, {
    token: 'secret', getAgentUserId: () => 7, getProviderStatus: () => ({ agentIntegration: { active: true } }),
  } as never));
  const server = app.listen(0);
  await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = (name: string, body: object, token = 'secret') => fetch(`${base}/tools/${name}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body),
  });
  try {
    assert.equal((await call('linear_list_issues', {}, '')).status, 401);
    assert.equal((await call('linear_list_issues', {}, 'wrong')).status, 401);
    const cwd = '/workspace/app/src/nested';
    for (const [name, input] of [
      ['linear_list_issues', { cwd }], ['linear_get_issue', { id: 'ENG-1' }],
      ['linear_create_issue', { cwd, title: 'New' }], ['linear_update_issue', { id: 'ENG-1', title: 'Updated' }],
      ['linear_add_comment', { id: 'ENG-1', body: 'Done' }], ['linear_list_states', { cwd }],
    ] as const) {
      const response = await call(name, input);
      assert.equal(response.status, 200, name);
      assert.equal((await response.json() as { success: boolean }).success, true);
    }
    assert.equal((await call('linear_list_states', { cwd: '/other' })).status, 409);
    assert.ok(calls.length >= 6);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('MCP executable lists six Linear tools with schemas', async () => {
  const child = spawn(process.execPath, ['--import', 'tsx', 'server/modules/linear/linear-mcp.ts'], { cwd: process.cwd(), stdio: ['pipe', 'pipe', 'pipe'] });
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })}\n`);
  const [chunk] = await once(child.stdout, 'data');
  child.kill();
  const message = JSON.parse(String(chunk).trim()) as { result: { tools: Array<{ name: string; inputSchema: { type: string } }> } };
  assert.equal(message.result.tools.length, 6);
  assert.ok(message.result.tools.every((tool) => tool.inputSchema.type === 'object'));
});
