import express from 'express';
import type { Request, Response } from 'express';
import type { createLinearOauthService } from './linear-oauth.service.js';
import type { createLinearIssuesService } from './linear-issues.service.js';
import type { createLinearPrdService } from './linear-prd.service.js';
import { LinearError } from './linear-error.js';
import type { createLinearAgentService } from './linear-agent.service.js';

type UserRequest = Request & { user?: { id: number } };
function fail(response: Response, error: unknown) {
  const value = error as { message?: string; code?: string; status?: number };
  response.status(value.status ?? 502).json({
    error: value.message ?? 'Linear request failed',
    ...(value.code ? { code: value.code } : {}),
  });
}
function origin(request: Request) {
  const protocol = (request.get('x-forwarded-proto') ?? request.protocol)
    .split(',')[0]
    .trim();
  const host = (request.get('x-forwarded-host') ?? request.get('host') ?? '')
    .split(',')[0]
    .trim();
  return process.env.LINEAR_REDIRECT_ORIGIN || `${protocol}://${host}`;
}
function userId(request: Request) {
  return (request as UserRequest).user!.id;
}
function route(
  handler: (request: Request, response: Response) => Promise<unknown> | unknown,
) {
  return (request: Request, response: Response) => {
    Promise.resolve()
      .then(() => handler(request, response))
      .catch((error) => fail(response, error));
  };
}
function param(value: string | string[] | undefined) {
  return typeof value === 'string' ? value : '';
}
function callbackParameters(input: unknown) {
  if (typeof input !== 'string' || !input.trim() || input.length > 4096) {
    throw new LinearError('Invalid callback URL', 400);
  }
  try {
    const value = input.trim();
    if (/^https?:\/\//i.test(value)) return new URL(value).searchParams;
    if (value.startsWith('?') || !value.includes('://')) {
      return new URLSearchParams(value.replace(/^\?/, ''));
    }
  } catch {
    // Invalid URLs are reported with the same input error.
  }
  throw new LinearError('Invalid callback URL', 400);
}
function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]!);
}
function issueInput(body: unknown, partial: boolean) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new LinearError('Invalid issue body', 400);
  }
  const source = body as Record<string, unknown>;
  const allowed = [
    'title',
    'description',
    'priority',
    'stateId',
    'assigneeId',
    'parentId',
    'labelIds',
  ];
  if (
    Object.keys(source).some((key) => !allowed.includes(key)) ||
    (!partial && (typeof source.title !== 'string' || !source.title.trim()))
  ) {
    throw new LinearError('Invalid issue body', 400);
  }
  for (const key of [
    'title',
    'description',
    'stateId',
    'assigneeId',
    'parentId',
  ]) {
    if (
      source[key] !== undefined &&
      !(key === 'assigneeId' && source[key] === null) &&
      typeof source[key] !== 'string'
    ) {
      throw new LinearError(`Invalid ${key}`, 400);
    }
  }
  if (
    source.priority !== undefined &&
    (!Number.isInteger(source.priority) ||
      Number(source.priority) < 0 ||
      Number(source.priority) > 4)
  ) {
    throw new LinearError('Invalid priority', 400);
  }
  if (
    source.labelIds !== undefined &&
    (!Array.isArray(source.labelIds) ||
      !source.labelIds.every((id) => typeof id === 'string'))
  ) {
    throw new LinearError('Invalid labels', 400);
  }
  return source;
}

/** Mounted by the server at authenticated /api/linear. */
export function createLinearRoutes(
  oauth: ReturnType<typeof createLinearOauthService>,
  issues: ReturnType<typeof createLinearIssuesService>,
  prd: ReturnType<typeof createLinearPrdService>,
  agent?: ReturnType<typeof createLinearAgentService>,
) {
  const router = express.Router();
  router.get('/provider', route((_request, response) => response.json(agent?.getProviderStatus())));
  router.put('/provider', route(async (request, response) => {
    if (typeof request.body?.enabled !== 'boolean') throw new LinearError('enabled must be a boolean', 400);
    response.json(await agent?.setProviderEnabled(userId(request), request.body.enabled));
  }));
  router.get(
    '/config',
    route((request, response) => response.json(oauth.config(origin(request)))),
  );
  router.put(
    '/config',
    route((request, response) => {
      oauth.setConfig(request.body?.clientId, request.body?.clientSecret);
      response.json(oauth.config(origin(request)));
    }),
  );
  router.delete(
    '/config',
    route((request, response) => {
      oauth.deleteConfig();
      response.json(oauth.config(origin(request)));
    }),
  );
  router.get(
    '/status',
    route((request, response) => response.json(oauth.status(userId(request)))),
  );
  router.post(
    '/oauth/start',
    route((request, response) =>
      response.json(oauth.start(userId(request), origin(request))),
    ),
  );
  router.post(
    '/oauth/complete',
    route(async (request, response) => {
      if (!oauth.status(userId(request)).configured) {
        throw new LinearError('Linear OAuth is not configured', 409, 'LINEAR_NOT_CONFIGURED');
      }
      const params = callbackParameters(request.body?.callbackUrl);
      const state = params.get('state');
      if (!state) throw new LinearError('Invalid or expired OAuth state', 400);
      const entry = oauth.consumeState(state, userId(request));
      const error = params.get('error');
      if (error) {
        throw new LinearError(params.get('error_description') || error, 400);
      }
      const code = params.get('code');
      if (!code) throw new LinearError('Missing OAuth code', 400);
      await oauth.finishCallback(code, entry);
      await agent?.reconcileAgentIntegration();
      response.json(oauth.status(userId(request)));
    }),
  );
  router.post(
    '/disconnect',
    route(async (request, response) => {
      await oauth.disconnect(userId(request));
      await agent?.reconcileAgentIntegration();
      response.json({ connected: false });
    }),
  );
  router.get(
    '/teams',
    route(async (request, response) =>
      response.json(await issues.teams(userId(request))),
    ),
  );
  router.get(
    '/teams/:teamId/projects',
    route(async (request, response) => {
      response.json(
        await issues.projects(userId(request), param(request.params.teamId)),
      );
    }),
  );
  router.get(
    '/teams/:teamId/states',
    route(async (request, response) => {
      response.json(
        await issues.states(userId(request), param(request.params.teamId)),
      );
    }),
  );
  router.get(
    '/teams/:teamId/members',
    route(async (request, response) => {
      response.json(
        await issues.members(userId(request), param(request.params.teamId)),
      );
    }),
  );
  router.get(
    '/projects/:projectId/link',
    route((request, response) => {
      response.json(issues.getLink(param(request.params.projectId)));
    }),
  );
  router.put(
    '/projects/:projectId/link',
    route(async (request, response) => {
      if (
        typeof request.body?.teamId !== 'string' ||
        (request.body.linearProjectId !== undefined &&
          typeof request.body.linearProjectId !== 'string')
      ) {
        throw new LinearError('Invalid team or project', 400);
      }
      response.json(
        await issues.putLink(
          userId(request),
          param(request.params.projectId),
          request.body.teamId,
          request.body.linearProjectId,
        ),
      );
    }),
  );
  router.delete(
    '/projects/:projectId/link',
    route((request, response) => {
      issues.deleteLink(param(request.params.projectId));
      response.status(204).end();
    }),
  );
  router.get(
    '/projects/:projectId/issues',
    route(async (request, response) => {
      response.json(
        await issues.issues(userId(request), param(request.params.projectId)),
      );
    }),
  );
  router.post(
    '/projects/:projectId/issues',
    route(async (request, response) => {
      response
        .status(201)
        .json(
          await issues.createIssue(
            userId(request),
            param(request.params.projectId),
            issueInput(request.body, false),
          ),
        );
    }),
  );
  router.patch(
    '/projects/:projectId/issues/:issueId',
    route(async (request, response) => {
      response.json(
        await issues.updateIssue(
          userId(request),
          param(request.params.projectId),
          param(request.params.issueId),
          issueInput(request.body, true),
        ),
      );
    }),
  );
  router.get(
    '/projects/:projectId/prd',
    route(async (request, response) => {
      response.json({ files: await prd.list(param(request.params.projectId)) });
    }),
  );
  router.get(
    '/projects/:projectId/prd/:fileName',
    route(async (request, response) => {
      response.json(
        await prd.read(
          param(request.params.projectId),
          param(request.params.fileName),
        ),
      );
    }),
  );
  router.post(
    '/projects/:projectId/prd',
    route(async (request, response) => {
      response.json(
        await prd.save(
          param(request.params.projectId),
          request.body?.fileName,
          request.body?.content,
        ),
      );
    }),
  );
  router.post(
    '/projects/:projectId/prd/:fileName/import-issues',
    route(async (request, response) => {
      response.json(
        await prd.importIssues(
          userId(request),
          param(request.params.projectId),
          param(request.params.fileName),
        ),
      );
    }),
  );
  return router;
}

/** Mounted publicly so the Linear browser redirect can complete without a bearer token. */
export function createLinearOauthCallbackRoutes(
  oauth: ReturnType<typeof createLinearOauthService>,
  agent?: ReturnType<typeof createLinearAgentService>,
) {
  const router = express.Router();
  router.get('/', async (request, response) => {
    response.set('Referrer-Policy', 'no-referrer');
    try {
      if (typeof request.query.state !== 'string')
        throw new Error('Missing OAuth state');
      if (typeof request.query.error === 'string') {
        const description =
          typeof request.query.error_description === 'string'
            ? request.query.error_description
            : request.query.error;
        throw new Error(description);
      }
      const state = oauth.consumeState(request.query.state);
      if (typeof request.query.code !== 'string')
        throw new Error('Missing OAuth code');
      // State is single use; exchange needs the consumed entry.
      await oauth.finishCallback(request.query.code, state);
      await agent?.reconcileAgentIntegration();
      const payload = JSON.stringify({ type: 'bowcode-linear-oauth', ok: true });
      const safeOrigin = JSON.stringify(state.redirectOrigin).replace(/</g, '\\u003c');
      response.type('html').send(
        `<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer"><script>window.opener?.postMessage(${payload},${safeOrigin});window.close()</script><a href="/">Return to Bowcode</a>`,
      );
    } catch {
      const currentUrl = `${request.protocol}://${request.get('host') ?? ''}${request.originalUrl}`;
      response.type('html').send(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer">
<title>Finish Linear sign-in</title><style>
body{font:16px system-ui,sans-serif;background:#fff;color:#172033;margin:0;padding:32px}main{max-width:620px;margin:12vh auto}h1{font-size:1.5rem}p{line-height:1.5}label{display:block;margin:24px 0 8px;font-weight:600}.row{display:flex;gap:8px}input{flex:1;min-width:0;padding:10px;border:1px solid #8791a1;border-radius:6px;background:inherit;color:inherit}button{padding:10px 16px;border:0;border-radius:6px;background:#4764c7;color:#fff;cursor:pointer}@media(prefers-color-scheme:dark){body{background:#161923;color:#f3f4f6}input{border-color:#858b98}}
</style></head><body><main><h1>Sign-in could not be completed here</h1><p>Copy this URL and paste it into the Bowcode window that started the Linear sign-in.</p><label for="callback-url">Current URL</label><div class="row"><input id="callback-url" readonly value="${escapeHtml(currentUrl)}"><button id="copy-url" type="button">Copy</button></div></main><script>document.getElementById('copy-url').addEventListener('click',()=>navigator.clipboard.writeText(document.getElementById('callback-url').value))</script></body></html>`);
    }
  });
  return router;
}
