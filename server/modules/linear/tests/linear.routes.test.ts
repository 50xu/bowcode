import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import express from "express";
import { createLinearRoutes } from "../linear.routes.js";

async function withRoutes(run: (base: string) => Promise<void>) {
  const app = express();
  app.use(express.json());
  app.use((request, _response, next) => {
    (request as express.Request & { user?: { id: number } }).user = { id: 7 };
    next();
  });
  const oauth = {
    config: (origin: string) => ({
      configured: true,
      clientIdSource: "settings",
      redirectUri: `${origin}/api/linear/oauth/callback`,
    }),
    setConfig: () => {},
    status: () => ({ configured: true, connected: true }),
    start: () => ({ authorizeUrl: "https://linear.app" }),
    disconnect: async () => {},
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
    createIssue: async () => ({ id: "issue" }),
    updateIssue: async () => ({ id: "issue" }),
  };
  const prd = {
    list: async () => [],
    read: async () => ({}),
    save: async () => ({}),
    importIssues: async () => ({ created: [], errors: [] }),
  };
  app.use(createLinearRoutes(oauth as never, issues as never, prd as never));
  const server = app.listen(0);
  await once(server, "listening");
  try {
    await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test("config uses forwarded origin and issue route rejects invalid priority", async () => {
  await withRoutes(async (base) => {
    const config = await fetch(`${base}/config`, {
      headers: {
        "x-forwarded-proto": "https",
        "x-forwarded-host": "bowcode.example",
      },
    });
    assert.equal(
      ((await config.json()) as { redirectUri: string }).redirectUri,
      "https://bowcode.example/api/linear/oauth/callback",
    );
    const response = await fetch(`${base}/projects/p/issues`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Issue", priority: 8 }),
    });
    assert.equal(response.status, 400);
    assert.match(
      ((await response.json()) as { error: string }).error,
      /priority/,
    );
  });
});
