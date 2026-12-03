import express from "express";
import type { Request, Response } from "express";
import type { createLinearOauthService } from "./linear-oauth.service.js";
import type { createLinearIssuesService } from "./linear-issues.service.js";
import type { createLinearPrdService } from "./linear-prd.service.js";
import { LinearError } from "./linear-error.js";

type UserRequest = Request & { user?: { id: number } };
function fail(response: Response, error: unknown) {
  const value = error as { message?: string; code?: string; status?: number };
  response.status(value.status ?? 502).json({
    error: value.message ?? "Linear request failed",
    ...(value.code ? { code: value.code } : {}),
  });
}
function origin(request: Request) {
  const protocol = (request.get("x-forwarded-proto") ?? request.protocol)
    .split(",")[0]
    .trim();
  const host = (request.get("x-forwarded-host") ?? request.get("host") ?? "")
    .split(",")[0]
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
  return typeof value === "string" ? value : "";
}
function issueInput(body: unknown, partial: boolean) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new LinearError("Invalid issue body", 400);
  }
  const source = body as Record<string, unknown>;
  const allowed = [
    "title",
    "description",
    "priority",
    "stateId",
    "assigneeId",
    "parentId",
    "labelIds",
  ];
  if (
    Object.keys(source).some((key) => !allowed.includes(key)) ||
    (!partial && (typeof source.title !== "string" || !source.title.trim()))
  ) {
    throw new LinearError("Invalid issue body", 400);
  }
  for (const key of [
    "title",
    "description",
    "stateId",
    "assigneeId",
    "parentId",
  ]) {
    if (
      source[key] !== undefined &&
      !(key === "assigneeId" && source[key] === null) &&
      typeof source[key] !== "string"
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
    throw new LinearError("Invalid priority", 400);
  }
  if (
    source.labelIds !== undefined &&
    (!Array.isArray(source.labelIds) ||
      !source.labelIds.every((id) => typeof id === "string"))
  ) {
    throw new LinearError("Invalid labels", 400);
  }
  return source;
}

/** Mounted by the server at authenticated /api/linear. */
export function createLinearRoutes(
  oauth: ReturnType<typeof createLinearOauthService>,
  issues: ReturnType<typeof createLinearIssuesService>,
  prd: ReturnType<typeof createLinearPrdService>,
) {
  const router = express.Router();
  router.get(
    "/config",
    route((request, response) => response.json(oauth.config(origin(request)))),
  );
  router.put(
    "/config",
    route((request, response) => {
      oauth.setConfig(request.body?.clientId, request.body?.clientSecret);
      response.json(oauth.config(origin(request)));
    }),
  );
  router.get(
    "/status",
    route((request, response) => response.json(oauth.status(userId(request)))),
  );
  router.post(
    "/oauth/start",
    route((request, response) =>
      response.json(oauth.start(userId(request), origin(request))),
    ),
  );
  router.post(
    "/disconnect",
    route(async (request, response) => {
      await oauth.disconnect(userId(request));
      response.json({ connected: false });
    }),
  );
  router.get(
    "/teams",
    route(async (request, response) =>
      response.json(await issues.teams(userId(request))),
    ),
  );
  router.get(
    "/teams/:teamId/projects",
    route(async (request, response) => {
      response.json(
        await issues.projects(userId(request), param(request.params.teamId)),
      );
    }),
  );
  router.get(
    "/teams/:teamId/states",
    route(async (request, response) => {
      response.json(
        await issues.states(userId(request), param(request.params.teamId)),
      );
    }),
  );
  router.get(
    "/teams/:teamId/members",
    route(async (request, response) => {
      response.json(
        await issues.members(userId(request), param(request.params.teamId)),
      );
    }),
  );
  router.get(
    "/projects/:projectId/link",
    route((request, response) => {
      response.json(issues.getLink(param(request.params.projectId)));
    }),
  );
  router.put(
    "/projects/:projectId/link",
    route(async (request, response) => {
      if (
        typeof request.body?.teamId !== "string" ||
        (request.body.linearProjectId !== undefined &&
          typeof request.body.linearProjectId !== "string")
      ) {
        throw new LinearError("Invalid team or project", 400);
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
    "/projects/:projectId/link",
    route((request, response) => {
      issues.deleteLink(param(request.params.projectId));
      response.status(204).end();
    }),
  );
  router.get(
    "/projects/:projectId/issues",
    route(async (request, response) => {
      response.json(
        await issues.issues(userId(request), param(request.params.projectId)),
      );
    }),
  );
  router.post(
    "/projects/:projectId/issues",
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
    "/projects/:projectId/issues/:issueId",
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
    "/projects/:projectId/prd",
    route(async (request, response) => {
      response.json({ files: await prd.list(param(request.params.projectId)) });
    }),
  );
  router.get(
    "/projects/:projectId/prd/:fileName",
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
    "/projects/:projectId/prd",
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
    "/projects/:projectId/prd/:fileName/import-issues",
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
) {
  const router = express.Router();
  router.get("/", async (request, response) => {
    let target = process.env.LINEAR_REDIRECT_ORIGIN || origin(request);
    let ok = false;
    let error: string | undefined;
    try {
      if (typeof request.query.state !== "string")
        throw new Error("Missing OAuth state");
      const state = oauth.consumeState(request.query.state);
      target = state.redirectOrigin;
      if (typeof request.query.code !== "string")
        throw new Error("Missing OAuth code");
      // State is single use; exchange needs the consumed entry.
      await oauth.finishCallback(request.query.code, state);
      ok = true;
    } catch (caught) {
      error = caught instanceof Error ? caught.message : "OAuth failed";
    }
    const payload = JSON.stringify({
      type: "bowcode-linear-oauth",
      ok,
      ...(error ? { error } : {}),
    }).replace(/</g, "\\u003c");
    const safeOrigin = JSON.stringify(target).replace(/</g, "\\u003c");
    response
      .type("html")
      .send(
        `<!doctype html><meta charset="utf-8"><script>window.opener?.postMessage(${payload},${safeOrigin});window.close()</script><a href="/">Return to Bowcode</a>`,
      );
  });
  return router;
}
