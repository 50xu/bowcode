import * as fs from 'node:fs/promises';
import {
  projectLinearLinksDb,
  projectsDb,
  appConfigDb,
  credentialsDb,
} from '@/modules/database/index.js';
import { createLinearOauthService } from './linear-oauth.service.js';
import { createLinearClient } from './linear-client.service.js';
import { createLinearIssuesService } from './linear-issues.service.js';
import { createLinearPrdService } from './linear-prd.service.js';
import {
  createLinearRoutes,
  createLinearOauthCallbackRoutes,
} from './linear.routes.js';
import { LinearError } from './linear-error.js';
import { createLinearAgentService } from './linear-agent.service.js';
import { createLinearMcpRoutes } from './linear-mcp.routes.js';

let reconcileCredentials: () => void = () => {};

const oauth = createLinearOauthService({
  fetch,
  config: appConfigDb,
  tokens: credentialsDb,
  onCredentialsChanged: () => reconcileCredentials(),
});
const query = createLinearClient({ fetch, oauth });
const issues = createLinearIssuesService({
  query,
  links: projectLinearLinksDb,
  projectExists: (projectId) =>
    Boolean(projectsDb.getProjectPathById(projectId)),
  projectPaths: () => projectsDb.getProjectPaths(),
});
/** Used by Linear routes and server startup to keep agent tools in sync. */
export const linearAgentService = createLinearAgentService({
  config: appConfigDb,
  connected: (userId) => {
    const status = oauth.status(userId);
    return status.connected && !status.needsReconnect;
  },
});
reconcileCredentials = () => { void linearAgentService.reconcileAgentIntegration(); };
const prd = createLinearPrdService({
  fs,
  projectPath: (projectId) => projectsDb.getProjectPathById(projectId),
  ensureLinked: (projectId) => {
    if (!issues.getLink(projectId)) {
      throw new LinearError(
        'Project is not linked to Linear',
        409,
        'PROJECT_NOT_LINKED',
      );
    }
  },
  createIssue: (userId, projectId, input) =>
    issues.createIssue(userId, projectId, input),
});

/** Used by the server entry point for authenticated Linear endpoints. */
export const linearRoutes = createLinearRoutes(oauth, issues, prd, linearAgentService);
/** Used by the server entry point for the public OAuth callback. */
export const linearOauthCallbackRoutes = createLinearOauthCallbackRoutes(oauth, linearAgentService);
/** Used by the server entry point for bearer-protected agent tool requests. */
export const linearMcpRoutes = createLinearMcpRoutes(issues, linearAgentService);
