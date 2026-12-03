import { timingSafeEqual } from 'node:crypto';
import express from 'express';
import type { createLinearIssuesService } from './linear-issues.service.js';
import type { createLinearAgentService } from './linear-agent.service.js';
import { LinearError } from './linear-error.js';

function requiredString(input: Record<string, unknown>, key: string) {
  const value = input[key];
  if (typeof value !== 'string' || !value.trim()) throw new LinearError(`${key} is required`, 400);
  return value.trim();
}
function optionalString(input: Record<string, unknown>, key: string) {
  const value = input[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !value.trim()) throw new LinearError(`Invalid ${key}`, 400);
  return value.trim();
}
function priority(input: Record<string, unknown>) {
  const value = input.priority;
  if (value === undefined) return undefined;
  if (!Number.isInteger(value) || Number(value) < 0 || Number(value) > 4) throw new LinearError('Invalid priority', 400);
  return value as number;
}
function issueId(input: Record<string, unknown>) {
  const id = requiredString(input, 'id');
  // Linear team keys may start with a digit (e.g. 50X-38), so only require alphanumerics before the number.
  if (!/^(?:[A-Za-z0-9]{1,10}-\d+|[a-f0-9-]{36})$/i.test(id)) throw new LinearError('Invalid issue identifier', 400);
  return id;
}
function validKeys(input: Record<string, unknown>, allowed: string[]) {
  if (Object.keys(input).some((key) => !allowed.includes(key))) throw new LinearError('Unknown tool input', 400);
}

/** Mounted by the server at /api/linear-mcp for bearer-authenticated agent tools. */
export function createLinearMcpRoutes(issues: ReturnType<typeof createLinearIssuesService>, agent: ReturnType<typeof createLinearAgentService>) {
  const router = express.Router();
  router.use((request, response, next) => {
    const token = /^Bearer\s+(.+)$/i.exec(request.headers.authorization ?? '')?.[1] ?? '';
    const expected = agent.token ?? '';
    const left = Buffer.from(token);
    const right = Buffer.from(expected);
    if (!agent.getProviderStatus().agentIntegration.active || !token || left.length !== right.length || !timingSafeEqual(left, right)) {
      response.status(401).json({ success: false, error: 'Invalid Linear MCP token.' });
      return;
    }
    next();
  });
  router.post('/tools/:toolName', async (request, response) => {
    try {
      const input = request.body;
      if (!input || typeof input !== 'object' || Array.isArray(input)) throw new LinearError('Invalid tool input', 400);
      const args = input as Record<string, unknown>;
      const userId = agent.getAgentUserId();
      let result: unknown;
      switch (request.params.toolName) {
        case 'linear_list_issues': {
          validKeys(args, ['cwd', 'query', 'state', 'assignee', 'limit']);
          const limit = args.limit === undefined ? undefined : Number(args.limit);
          if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 50)) throw new LinearError('Invalid limit', 400);
          result = await issues.agentListIssues(userId, optionalString(args, 'cwd') ?? '', {
            query: optionalString(args, 'query'), state: optionalString(args, 'state'), assignee: optionalString(args, 'assignee'), limit,
          });
          break;
        }
        case 'linear_get_issue':
          validKeys(args, ['id']);
          result = await issues.agentGetIssue(userId, issueId(args));
          break;
        case 'linear_create_issue': {
          validKeys(args, ['cwd', 'title', 'description', 'priority', 'state', 'parent', 'labels']);
          if (args.labels !== undefined && (!Array.isArray(args.labels) || !args.labels.every((value) => typeof value === 'string' && value.trim()))) throw new LinearError('Invalid labels', 400);
          result = await issues.agentCreateIssue(userId, requiredString(args, 'cwd'), {
            title: requiredString(args, 'title'), description: optionalString(args, 'description'), priority: priority(args),
            state: optionalString(args, 'state'), parent: optionalString(args, 'parent'), labels: args.labels as string[] | undefined,
          });
          break;
        }
        case 'linear_update_issue':
          validKeys(args, ['id', 'title', 'description', 'state', 'priority', 'assignee']);
          result = await issues.agentUpdateIssue(userId, issueId(args), {
            title: optionalString(args, 'title'), description: optionalString(args, 'description'), state: optionalString(args, 'state'),
            priority: priority(args), assignee: args.assignee === null ? null : optionalString(args, 'assignee'),
          });
          break;
        case 'linear_add_comment':
          validKeys(args, ['id', 'body']);
          result = await issues.agentAddComment(userId, issueId(args), requiredString(args, 'body'));
          break;
        case 'linear_list_states':
          validKeys(args, ['cwd']);
          result = await issues.agentListStates(userId, requiredString(args, 'cwd'));
          break;
        default:
          throw new LinearError('Unknown Linear MCP tool', 404);
      }
      response.json({ success: true, data: result });
    } catch (error) {
      const failure = error as { status?: number; message?: string };
      response.status(failure.status ?? 500).json({ success: false, error: failure.message ?? 'Linear tool failed' });
    }
  });
  return router;
}
