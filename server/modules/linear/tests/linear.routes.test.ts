import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import express from 'express';
import { createLinearRoutes } from '../linear.routes.js';

async function withRoutes(run: (base: string) => Promise<void>, oauthOverrides: Record<string, unknown> = {}) {
  const app = express();
  app.use(express.json());
  app.use((request, _response, next) => {
    (request as express.Request & { user?: { id: number } }).user = { id: 7 };
    next();
  });
  const oauth = {
    config: (origin: string) => ({
      configured: true,
      clientIdSource: 'settings',
      redirectUri: `${origin}/api/linear/oauth/callback`,
    }),
    setConfig: () => {},
    status: () => ({ configured: true, connected: true }),
    start: () => ({ authorizeUrl: 'https://linear.app' }),
    disconnect: async () => {},
    ...oauthOverrides,
  };
  const issues = {
    getLink: () => null,
    putLink: async () => null,
    deleteLink: () => {},
    teams: async () => [],
    projects: async () => [],
    states: async () => [],
    members: async () => [],
    issues: async () => [],
    createIssue: async () => ({ id: 'issue' }),
    updateIssue: async () => ({ id: 'issue' }),
  };
  const prd = {
    list: async () => [],
    read: async () => ({}),
    save: async () => ({}),
    importIssues: async () => ({ created: [], errors: [] }),
  };
  app.use(createLinearRoutes(oauth as never, issues as never, prd as never));
  const server = app.listen(0);
  await once(server, 'listening');
  try {
    await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('config uses forwarded origin and issue route rejects invalid priority', async () => {
  await withRoutes(async (base) => {
    const config = await fetch(`${base}/config`, {
      headers: {
        'x-forwarded-proto': 'https',
        'x-forwarded-host': 'bowcode.example',
      },
    });
    assert.equal(
      ((await config.json()) as { redirectUri: string }).redirectUri,
      'https://bowcode.example/api/linear/oauth/callback',
    );
    const response = await fetch(`${base}/projects/p/issues`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Issue', priority: 8 }),
    });
    assert.equal(response.status, 400);
    assert.match(
      ((await response.json()) as { error: string }).error,
      /priority/,
    );
  });
});

test('OAuth completion accepts a full URL and a bare query string', async () => {
  const completed: string[] = [];
  const oauth = {
    consumeState: (state: string, userId: number) => {
      assert.equal(userId, 7);
      return { state };
    },
    finishCallback: async (code: string) => { completed.push(code); },
  };
  await withRoutes(async (base) => {
    for (const callbackUrl of [
      'https://example.test/callback?code=first&state=nonce',
      '?code=second&state=nonce',
      'code=third&state=nonce',
    ]) {
      const response = await fetch(`${base}/oauth/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ callbackUrl }),
      });
      assert.equal(response.status, 200);
      assert.equal((await response.json() as { connected: boolean }).connected, true);
    }
    assert.deepEqual(completed, ['first', 'second', 'third']);
    const denied = await fetch(`${base}/oauth/complete`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ callbackUrl: '?error=access_denied&error_description=User%20denied&state=nonce' }),
    });
    assert.equal(denied.status, 400);
    assert.match((await denied.json() as { error: string }).error, /User denied/);
  }, oauth);
});

test('OAuth callback failure shows an escaped URL and copy control', async () => {
  const { createLinearOauthCallbackRoutes } = await import(
    '../linear.routes.js'
  );
  const app = express();
  const oauth = {
    consumeState: () => ({ redirectOrigin: 'https://bowcode.example' }),
    finishCallback: async () => {
      throw new Error('Code exchange must not run after a denial');
    },
  };
  app.use(createLinearOauthCallbackRoutes(oauth as never));
  const server = app.listen(0);
  await once(server, 'listening');
  try {
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const response = await fetch(
      `${base}/?state=nonce&error=access_denied&error_description=%3Cbad%3E%26message`,
    );
    const html = await response.text();
    assert.match(html, /Sign-in could not be completed here/);
    assert.match(html, /id="copy-url"/);
    assert.match(html, /error_description=%3Cbad%3E%26message/);
    assert.match(html, /state=nonce&amp;error=/);
    assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
