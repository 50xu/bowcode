import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { providerMcpService, providerSkillsService } from '@/modules/providers/index.js';
import { getModuleDirectory } from '@/shared/utils.js';

const NAME = 'bowcode-linear';
const SKILL = `---
name: bowcode-linear
description: Use when the user mentions a Linear issue (e.g. ENG-123), asks what to work on next, wants to plan work as issues, or when finishing work tracked in Linear. Provides the workflow and the bowcode-linear MCP tools.
---

1. Always pass your working directory as \`cwd\`.
2. When starting an issue, call \`linear_get_issue\` and read its description and comments. Call \`linear_list_states\`, move the issue to the team's \`started\` state, and assign it to me if unassigned. Include the identifier in branch names and commit messages (for example, \`feat/ENG-123-short-title\` and \`ENG-123: ...\`).
3. While working, add a short comment for significant decisions or blockers. Never paste secrets or large logs.
4. When finishing, comment with what changed, how it was verified, and a PR link if any. Move to a review state if the team has one; otherwise ask the user before moving to completed.
5. For a PRD or large request, search with \`linear_list_issues\` and \`query\` to avoid duplicates. Break work into issues with clear titles and acceptance criteria. Create parents, then sub-issues with \`linear_create_issue\` and \`parent\`. Confirm the plan with the user before creating more than five issues.
6. If a tool says the project is unlinked or Linear is disconnected, tell the user to open the Tasks tab in Bowcode. Do not retry.
`;
type Result = { provider: string; created?: boolean; removed?: boolean; error?: string };
type Dependencies = {
  config: { get(key: string): string | null; set(key: string, value: string): void };
  connected(userId: number): boolean;
  mcp?: Pick<typeof providerMcpService, 'addMcpServerToAllProviders' | 'removeMcpServerFromAllProviders'>;
  skills?: Pick<typeof providerSkillsService, 'addProviderSkills' | 'removeProviderSkill'>;
};

/** Used by Linear routes and startup to reconcile provider MCP and skill installation. */
export function createLinearAgentService(deps: Dependencies) {
  const mcp = deps.mcp ?? providerMcpService;
  const skills = deps.skills ?? providerSkillsService;
  let lastActive: boolean | null = null;
  let results: Result[] = [];
  const enabled = () => deps.config.get('task_provider_linear_enabled') === '1';
  const agentUserId = () => Number(deps.config.get('linear_agent_user_id'));
  const active = () => enabled() && agentUserId() > 0 && deps.connected(agentUserId());
  return {
    get token() { return deps.config.get('linear_mcp_token'); },
    getProviderStatus() {
      return { enabled: enabled(), enabledSet: deps.config.get('task_provider_linear_enabled') !== null,
        agentIntegration: { active: active(), mcpServer: NAME, skill: NAME, results } };
    },
    getAgentUserId() { return agentUserId(); },
    async setProviderEnabled(userId: number, value: boolean) {
      deps.config.set('task_provider_linear_enabled', value ? '1' : '0');
      if (value) deps.config.set('linear_agent_user_id', String(userId));
      await this.reconcileAgentIntegration();
      return this.getProviderStatus();
    },
    async reconcileAgentIntegration() {
      try {
        const nextActive = active();
        if (lastActive === nextActive && !results.some((result) => result.error)) return this.getProviderStatus();
        lastActive = nextActive;
        const nextResults: Result[] = [];
        if (nextActive) {
          let token = deps.config.get('linear_mcp_token');
          if (!token) {
            token = randomBytes(32).toString('hex');
            deps.config.set('linear_mcp_token', token);
          }
          const script = path.join(getModuleDirectory(import.meta.url), 'linear-mcp.js');
          const command = fs.existsSync(script) ? process.execPath : 'bowcode-linear-mcp';
          const args = fs.existsSync(script) ? [script] : [];
          const port = process.env.SERVER_PORT || process.env.PORT || '3001';
          nextResults.push(...await mcp.addMcpServerToAllProviders({ name: NAME, transport: 'stdio', scope: 'user', command, args,
            env: { BOWCODE_LINEAR_MCP_TOKEN: token, BOWCODE_LINEAR_API_URL: `http://127.0.0.1:${port}/api/linear-mcp` } }));
          for (const provider of ['claude', 'codex']) {
            try {
              await skills.addProviderSkills(provider, { entries: [{ directoryName: NAME, content: SKILL }] });
            } catch (error) {
              nextResults.push({ provider, error: String(error) });
            }
          }
        } else {
          nextResults.push(...await mcp.removeMcpServerFromAllProviders({ name: NAME, scope: 'user' }));
          for (const provider of ['claude', 'codex']) {
            try { await skills.removeProviderSkill(provider, { directoryName: NAME }); }
            catch (error) { nextResults.push({ provider, error: String(error) }); }
          }
        }
        results = nextResults;
        for (const result of results) if (result.error) console.warn(`[Linear] ${result.provider}: ${result.error}`);
      } catch (error) {
        lastActive = null;
        console.warn('[Linear] Agent integration reconciliation failed:', error);
      }
      return this.getProviderStatus();
    },
  };
}
