import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { createLinearOauthService } from '../linear-oauth.service.js';
import { createLinearIssuesService } from '../linear-issues.service.js';
import { createLinearPrdService } from '../linear-prd.service.js';

function oauth(fetchImpl: typeof fetch, now = () => Date.now()) {
  const values = new Map<string, string>();
  let raw: string | null = null;
  const service = createLinearOauthService({
    fetch: fetchImpl,
    now,
    // Tests opt into the shared app explicitly, independent of the shipped client ID.
    defaultClientId: '',
    config: {
      get: (key) => values.get(key) ?? null,
      set: (key, value) => {
        values.set(key, value);
      },
    },
    tokens: {
      getActiveCredential: () => raw,
      replaceCredential: (_userId, _type, _name, value) => {
        raw = value;
      },
      deleteCredentialsByType: () => {
        raw = null;
      },
    },
  });
  service.setConfig('client', 'secret');
  return { service, token: () => raw };
}

test('OAuth state is single use and expires', () => {
  const now = () => 1000;
  const { service } = oauth(fetch, now);
  const url = new URL(service.start(1, 'http://localhost:3000').authorizeUrl);
  const state = url.searchParams.get('state')!;
  assert.equal(service.consumeState(state).userId, 1);
  assert.throws(() => service.consumeState(state));
  assert.throws(() => service.consumeState('unknown'));
  const second = new URL(service.start(1, 'http://localhost:3000').authorizeUrl).searchParams.get(
    'state',
  )!;
  // Independent service instances share the state map.
  const expired = oauth(fetch, () => 700_000);
  assert.throws(() => expired.service.consumeState(second));
});

test('exchanges a code and refreshes an expiring token', async () => {
  let calls = 0;
  const mocked = (async (url: string) => {
    if (url.endsWith('/oauth/token')) {
      calls += 1;
      return Response.json(
        calls === 1
          ? {
              access_token: 'first',
              refresh_token: 'refresh',
              expires_in: 200,
              scope: 'read,write',
            }
          : {
              access_token: 'second',
              refresh_token: 'refresh2',
              expires_in: 3600,
              scope: 'read,write',
            },
      );
    }
    return Response.json({
      data: { viewer: { name: 'Alice' }, organization: { name: 'Acme' } },
    });
  }) as typeof fetch;
  const { service, token } = oauth(mocked);
  const state = new URL(service.start(2, 'https://bowcode.example').authorizeUrl).searchParams.get(
    'state',
  )!;
  await service.finishCallback('code', service.consumeState(state));
  assert.equal(service.status(2).organizationName, 'Acme');
  assert.equal(await service.accessToken(2), 'second');
  assert.equal(JSON.parse(token()!).refreshToken, 'refresh2');
});

test('concurrent requests share one refresh of an expiring token', async () => {
  let refreshCalls = 0;
  const mocked = (async (url: string, init?: RequestInit) => {
    if (url.endsWith('/oauth/token')) {
      const grant = new URLSearchParams(String(init?.body)).get('grant_type');
      if (grant === 'authorization_code') {
        return Response.json({
          access_token: 'first',
          refresh_token: 'refresh',
          expires_in: 60,
        });
      }
      refreshCalls += 1;
      // Linear rotates refresh tokens: a second use of the same token fails.
      if (refreshCalls > 1) return new Response('invalid_grant', { status: 400 });
      await new Promise((resolve) => setTimeout(resolve, 10));
      return Response.json({
        access_token: 'second',
        refresh_token: 'refresh2',
        expires_in: 3600,
      });
    }
    return Response.json({
      data: { viewer: { name: 'Bob' }, organization: { name: 'Acme' } },
    });
  }) as typeof fetch;
  const { service } = oauth(mocked);
  const state = new URL(service.start(3, 'https://bowcode.example').authorizeUrl).searchParams.get(
    'state',
  )!;
  await service.finishCallback('code', service.consumeState(state));
  const tokens = await Promise.all([service.accessToken(3), service.accessToken(3)]);
  assert.deepEqual(tokens, ['second', 'second']);
  assert.equal(refreshCalls, 1);
  assert.equal(service.status(3).connected, true);
});

test('paginates issues and maps nested data', async () => {
  let page = 0;
  const query = (async () => {
    page += 1;
    return {
      issues: {
        nodes: [
          {
            id: String(page),
            identifier: `ENG-${page}`,
            title: 'Issue',
            state: { id: 'state', type: 'started' },
            labels: { nodes: [{ id: 'label', name: 'Bug', color: '#f00' }] },
            children: { nodes: [{ id: 'child' }] },
            updatedAt: new Date().toISOString(),
          },
        ],
        pageInfo: {
          hasNextPage: page === 1,
          endCursor: page === 1 ? 'cursor' : null,
        },
      },
    };
  }) as never;
  const service = createLinearIssuesService({
    query,
    links: {
      get: () => ({
        projectId: 'p',
        teamId: 't',
        teamKey: 'ENG',
        teamName: 'Engineering',
        linearProjectId: null,
        linearProjectName: null,
        updatedAt: '',
      }),
      upsert: (input) => ({ ...input, updatedAt: '' }),
      delete: () => {},
    },
    projectExists: () => true,
  });
  const result = await service.issues(1, 'p');
  assert.equal(result.length, 2);
  assert.deepEqual(result[0].children, ['child']);
  assert.deepEqual(result[0].labels, [{ id: 'label', name: 'Bug', color: '#f00' }]);
});

test('resolves and upserts a project link', async () => {
  let saved: unknown;
  const query = (async (_userId: number, document: string) =>
    document.includes('teams {')
      ? { teams: { nodes: [{ id: 't', key: 'ENG', name: 'Engineering' }] } }
      : {
          team: {
            projects: {
              nodes: [{ id: 'lp', name: 'Roadmap', state: 'planned' }],
            },
          },
        }) as never;
  const service = createLinearIssuesService({
    query,
    links: {
      get: () => null,
      upsert: (input) => {
        saved = input;
        return { ...input, updatedAt: '' };
      },
      delete: () => {},
    },
    projectExists: () => true,
  });
  const link = await service.putLink(1, 'p', 't', 'lp');
  assert.equal(link.linearProjectName, 'Roadmap');
  assert.ok(saved);
});

test('PRD rejects traversal, reads legacy, and imports parents before children', async () => {
  const reads: string[] = [];
  const made: Array<Record<string, unknown>> = [];
  const fs = {
    readFile: async (file: string) => {
      reads.push(file);
      if (file.endsWith('prd.md')) {
        if (file.includes('.bowcode')) {
          const missing = new Error('missing') as NodeJS.ErrnoException;
          missing.code = 'ENOENT';
          throw missing;
        }
        return '# Legacy';
      }
      return JSON.stringify({
        issues: [{ title: 'Parent', children: [{ title: 'Child' }] }],
      });
    },
    writeFile: async () => {},
    mkdir: async () => {},
    readdir: async () => [],
    stat: async () => ({ isFile: () => true, size: 1, mtime: new Date() }),
  } as never;
  const service = createLinearPrdService({
    fs,
    projectPath: () => '/project',
    createIssue: async (_userId, _projectId, input) => {
      made.push(input);
      return {
        id: `id-${made.length}`,
        identifier: `ENG-${made.length}`,
        title: String(input.title),
        url: 'https://linear.app',
      };
    },
  });
  assert.equal((await service.read('p', 'prd.md')).legacy, true);
  await assert.rejects(service.read('p', '../secret.md'));
  const result = await service.importIssues(1, 'p', 'prd.md');
  assert.equal(result.created.length, 2);
  assert.equal(made[1].parentId, 'id-1');
});

test('OAuth app resolution and PKCE use the exact authorized redirect', async () => {
  const exchanges: URLSearchParams[] = [];
  const mocked = (async (url: string, init?: RequestInit) => {
    if (url.endsWith('/oauth/token')) {
      exchanges.push(new URLSearchParams(String(init?.body)));
      return Response.json({
        access_token: 'access',
        refresh_token: 'refresh',
        expires_in: 10,
      });
    }
    return Response.json({
      data: { viewer: { name: 'Alice' }, organization: { name: 'Acme' } },
    });
  }) as typeof fetch;
  const { service } = oauth(mocked);
  const custom = service.config('https://bowcode.example');
  assert.equal(custom.source, 'custom');
  assert.equal(custom.hasCustomApp, true);
  assert.equal(custom.redirectUri, 'https://bowcode.example/api/linear/oauth/callback');
  assert.equal(custom.installRedirectUri, custom.redirectUri);
  service.deleteConfig();
  assert.equal(service.config('https://bowcode.example').configured, false);
  service.setConfig('public-client');
  const authorized = new URL(service.start(11, 'https://bowcode.example').authorizeUrl);
  const state = authorized.searchParams.get('state')!;
  assert.match(state, /^[a-f0-9]{64}$/);
  assert.equal(authorized.searchParams.get('code_challenge_method'), 'S256');
  assert.throws(() => service.consumeState(state, 12), { status: 400 });
  const entry = service.consumeState(state, 11);
  assert.equal(entry.redirectOrigin, 'https://bowcode.example');
  await service.finishCallback('code', entry);
  assert.equal(exchanges[0].get('code_verifier'), entry.codeVerifier);
  assert.equal(exchanges[0].get('client_secret'), null);
  assert.equal(exchanges[0].get('redirect_uri'), authorized.searchParams.get('redirect_uri'));
  assert.equal(
    authorized.searchParams.get('code_challenge'),
    createHash('sha256').update(entry.codeVerifier).digest('base64url'),
  );
  assert.equal(await service.accessToken(11), 'access');
  assert.equal(exchanges[1].get('client_secret'), null);
  assert.equal(exchanges[1].get('client_id'), 'public-client');
  service.setConfig('another-client');
  assert.equal(service.status(11).needsReconnect, true);
  assert.equal(service.status(11).connected, true);
});

test('environment app takes priority over custom and default apps', async () => {
  const oldId = process.env.LINEAR_CLIENT_ID;
  const oldSecret = process.env.LINEAR_CLIENT_SECRET;
  try {
    const tokenRequests: URLSearchParams[] = [];
    const mocked = (async (url: string, init?: RequestInit) => {
      if (url.endsWith('/oauth/token')) {
        tokenRequests.push(new URLSearchParams(String(init?.body)));
        return Response.json({ access_token: 'access' });
      }
      return Response.json({ data: {} });
    }) as typeof fetch;
    const config = new Map<string, string>([['linear_client_id', 'custom']]);
    const service = createLinearOauthService({
      fetch: mocked,
      defaultClientId: 'default',
      config: {
        get: (key) => config.get(key) ?? null,
        set: (key, value) => {
          config.set(key, value);
        },
      },
      tokens: {
        getActiveCredential: () => null,
        replaceCredential: () => {},
        deleteCredentialsByType: () => {},
      },
    });
    assert.equal(service.config('https://bowcode.example').source, 'custom');
    service.deleteConfig();
    assert.equal(service.config('https://bowcode.example').source, 'default');
    assert.equal(
      service.config('https://bowcode.example').redirectUri,
      'http://localhost:3001/api/linear/oauth/callback',
    );
    const defaultUrl = new URL(service.start(1, 'https://bowcode.example').authorizeUrl);
    assert.equal(
      defaultUrl.searchParams.get('redirect_uri'),
      'http://localhost:3001/api/linear/oauth/callback',
    );
    const state = defaultUrl.searchParams.get('state')!;
    await service.finishCallback('code', service.consumeState(state));
    assert.equal(tokenRequests[0].get('client_id'), 'default');
    assert.equal(tokenRequests[0].get('client_secret'), null);
    assert.equal(
      tokenRequests[0].get('redirect_uri'),
      'http://localhost:3001/api/linear/oauth/callback',
    );
    process.env.LINEAR_CLIENT_ID = 'environment';
    delete process.env.LINEAR_CLIENT_SECRET;
    assert.equal(service.config('https://bowcode.example').source, 'env');
    const envUrl = new URL(service.start(1, 'https://bowcode.example').authorizeUrl);
    assert.equal(
      envUrl.searchParams.get('redirect_uri'),
      'https://bowcode.example/api/linear/oauth/callback',
    );
    assert.throws(() => service.setConfig('other'), { status: 409 });
  } finally {
    if (oldId === undefined) delete process.env.LINEAR_CLIENT_ID;
    else process.env.LINEAR_CLIENT_ID = oldId;
    if (oldSecret === undefined) delete process.env.LINEAR_CLIENT_SECRET;
    else process.env.LINEAR_CLIENT_SECRET = oldSecret;
  }
});

test('create and update return the mapped issue used by the board', async () => {
  const issue = {
    id: 'i',
    identifier: 'ENG-1',
    title: 'Task',
    description: 'Body',
    url: 'https://linear.app',
    priority: 2,
    priorityLabel: 'High',
    estimate: null,
    state: { id: 's', name: 'Todo', type: 'unstarted', color: '#fff' },
    assignee: null,
    labels: { nodes: [{ id: 'l', name: 'Bug', color: '#f00' }] },
    parent: null,
    children: { nodes: [] },
    dueDate: null,
    createdAt: '2026-01-01',
    updatedAt: '2026-01-02',
    completedAt: null,
    canceledAt: null,
    sortOrder: 0,
    archivedAt: null,
  };
  const documents: string[] = [];
  const service = createLinearIssuesService({
    query: (async (_userId: number, document: string) => {
      documents.push(document);
      return document.includes('issueCreate(')
        ? { issueCreate: { success: true, issue } }
        : { issueUpdate: { success: true, issue } };
    }) as never,
    links: {
      get: () => ({
        projectId: 'p',
        teamId: 't',
        teamKey: 'ENG',
        teamName: 'Engineering',
        linearProjectId: null,
        linearProjectName: null,
        updatedAt: '',
      }),
      upsert: (input) => ({ ...input, updatedAt: '' }),
      delete: () => {},
    },
    projectExists: () => true,
  });
  for (const result of [
    await service.createIssue(1, 'p', { title: 'Task' }),
    await service.updateIssue(1, 'p', 'i', { priority: 2 }),
  ]) {
    assert.deepEqual(result.labels, [{ id: 'l', name: 'Bug', color: '#f00' }]);
    assert.deepEqual(result.children, []);
    assert.equal(result.description, 'Body');
  }
  assert.ok(documents.every((document) => document.includes('children { nodes { id } }')));
});
