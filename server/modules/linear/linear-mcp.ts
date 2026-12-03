#!/usr/bin/env node
// eslint-disable-next-line boundaries/no-unknown
import '../../load-env.js';
// eslint-disable-next-line boundaries/no-unknown
import { readEnv } from '../../shared/env.js';

type Tool = { name: string; description: string; inputSchema: Record<string, unknown> };
const string = { type: 'string' };
const issue = { type: 'string', description: 'Linear identifier such as ENG-123 or issue UUID.' };
const cwd = { type: 'string', description: 'Absolute working directory of the Bowcode project.' };
const properties = {
  linear_list_issues: { cwd, query: string, state: string, assignee: string, limit: { type: 'integer', minimum: 1, maximum: 50 } },
  linear_get_issue: { id: issue },
  linear_create_issue: { cwd, title: string, description: string, priority: { type: 'integer', minimum: 0, maximum: 4 }, state: string, parent: issue, labels: { type: 'array', items: string } },
  linear_update_issue: { id: issue, title: string, description: string, state: string, priority: { type: 'integer', minimum: 0, maximum: 4 }, assignee: { anyOf: [string, { type: 'null' }] } },
  linear_add_comment: { id: issue, body: string },
  linear_list_states: { cwd },
};
const descriptions = {
  linear_list_issues: 'List linked project issues. Pass cwd; filter by title, state, assignee, or limit.',
  linear_get_issue: 'Read a Linear issue with description, labels, sub-issues, and recent comments.',
  linear_create_issue: 'Create an issue in the Linear team and project linked to cwd.',
  linear_update_issue: 'Update issue fields; state is a name in the issue team and assignee can be me, a name, or null.',
  linear_add_comment: 'Add a concise progress or decision comment to a Linear issue.',
  linear_list_states: 'List workflow states for the Linear team linked to cwd.',
};
const required = {
  linear_list_issues: [], linear_get_issue: ['id'], linear_create_issue: ['cwd', 'title'],
  linear_update_issue: ['id'], linear_add_comment: ['id', 'body'], linear_list_states: ['cwd'],
};
const tools: Tool[] = (Object.keys(properties) as Array<keyof typeof properties>).map((name) => ({
  name, description: descriptions[name], inputSchema: { type: 'object', properties: properties[name], required: required[name], additionalProperties: false },
}));
const apiUrl = (readEnv('BOWCODE_LINEAR_API_URL') || `http://127.0.0.1:${process.env.SERVER_PORT || process.env.PORT || '3001'}/api/linear-mcp`).replace(/\/$/, '');
const token = readEnv('BOWCODE_LINEAR_MCP_TOKEN') || '';
async function callTool(name: string, input: unknown) {
  if (!tools.some((tool) => tool.name === name)) throw new Error(`Unknown tool: ${name}`);
  if (!token) throw new Error('BOWCODE_LINEAR_MCP_TOKEN is not configured.');
  const response = await fetch(`${apiUrl}/tools/${encodeURIComponent(name)}`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(input ?? {}), signal: AbortSignal.timeout(60000),
  });
  const value = await response.json() as { success: boolean; data?: unknown; error?: string };
  if (!response.ok || !value.success) throw new Error(value.error || `Linear request failed (${response.status})`);
  return { content: [{ type: 'text', text: JSON.stringify(value.data) }] };
}
async function handle(request: { id?: string | number | null; method: string; params?: Record<string, unknown> }) {
  if (request.method === 'initialize') return { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'bowcode-linear', version: '1.0.0' } };
  if (request.method === 'tools/list') return { tools };
  if (request.method === 'tools/call') return callTool(String(request.params?.name ?? ''), request.params?.arguments);
  if (request.method.startsWith('notifications/')) return undefined;
  throw new Error(`Unsupported method: ${request.method}`);
}
let buffer = '';
process.stdin.on('data', (chunk: Buffer) => {
  buffer += chunk.toString('utf8');
  let index: number;
  while ((index = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, index).trim();
    buffer = buffer.slice(index + 1);
    if (!line) continue;
    void (async () => {
      let id: string | number | null = null;
      try {
        const request = JSON.parse(line) as { id?: string | number | null; method: string; params?: Record<string, unknown> };
        id = request.id ?? null;
        const result = await handle(request);
        if (request.id !== undefined) process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, result })}\n`);
      } catch (error) {
        process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32000, message: String(error) } })}\n`);
      }
    })();
  }
});
