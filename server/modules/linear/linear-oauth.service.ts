import { randomBytes } from "node:crypto";
import { LinearError } from "./linear-error.js";

type Token = {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number | null;
  scope: string;
  organizationName: string;
  userName: string;
};
type ConfigStore = {
  get(key: string): string | null;
  set(key: string, value: string): void;
};
type TokenStore = {
  getActiveCredential(userId: number, type: string): string | null;
  replaceCredential(
    userId: number,
    type: string,
    name: string,
    value: string,
  ): void;
  deleteCredentialsByType(userId: number, type: string): void;
};
const TOKEN_TYPE = "linear_oauth";
const states = new Map<
  string,
  { userId: number; redirectOrigin: string; expiresAt: number }
>();
const PROFILE_QUERY = `
  query {
    viewer { name }
    organization { name }
  }
`;

/** Used by Linear routes and client to manage OAuth configuration and per-user tokens. */
export function createLinearOauthService(deps: {
  fetch: typeof fetch;
  config: ConfigStore;
  tokens: TokenStore;
  now?: () => number;
}) {
  const now = deps.now ?? Date.now;
  // Linear rotates refresh tokens, so concurrent refreshes for one user must share a single exchange.
  const refreshesInFlight = new Map<number, Promise<Token>>();
  function credentials() {
    return {
      clientId:
        process.env.LINEAR_CLIENT_ID || deps.config.get("linear_client_id"),
      clientSecret:
        process.env.LINEAR_CLIENT_SECRET ||
        deps.config.get("linear_client_secret"),
    };
  }
  function configured() {
    const app = credentials();
    return Boolean(app.clientId && app.clientSecret);
  }
  function redirectUri(origin: string) {
    return `${origin}/api/linear/oauth/callback`;
  }
  function read(userId: number): Token | null {
    const raw = deps.tokens.getActiveCredential(userId, TOKEN_TYPE);
    return raw ? (JSON.parse(raw) as Token) : null;
  }
  function save(userId: number, token: Token) {
    deps.tokens.replaceCredential(
      userId,
      TOKEN_TYPE,
      "Linear",
      JSON.stringify(token),
    );
  }
  async function exchange(params: URLSearchParams) {
    const response = await deps.fetch("https://api.linear.app/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: params,
    });
    if (!response.ok) throw new Error("Linear token exchange failed");
    return (await response.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
    };
  }
  function tokenParams(grantType: string, redirectOrigin?: string) {
    const app = credentials();
    if (!app.clientId || !app.clientSecret) {
      throw new LinearError(
        "Linear OAuth is not configured",
        409,
        "LINEAR_NOT_CONFIGURED",
      );
    }
    const params = new URLSearchParams({
      client_id: app.clientId,
      client_secret: app.clientSecret,
      grant_type: grantType,
    });
    if (redirectOrigin) params.set("redirect_uri", redirectUri(redirectOrigin));
    return params;
  }
  async function refresh(userId: number, oldToken: Token): Promise<Token> {
    if (!oldToken.refreshToken) throw new Error("No refresh token");
    try {
      const params = tokenParams("refresh_token");
      params.set("refresh_token", oldToken.refreshToken);
      const data = await exchange(params);
      const updated = {
        ...oldToken,
        accessToken: data.access_token,
        refreshToken: data.refresh_token ?? oldToken.refreshToken,
        expiresAt: data.expires_in ? now() + data.expires_in * 1000 : null,
        scope: data.scope ?? oldToken.scope,
      };
      save(userId, updated);
      return updated;
    } catch {
      deps.tokens.deleteCredentialsByType(userId, TOKEN_TYPE);
      throw new LinearError(
        "Linear connection expired",
        401,
        "LINEAR_NOT_CONNECTED",
      );
    }
  }
  return {
    config(origin: string) {
      const app = credentials();
      return {
        configured: configured(),
        clientIdSource:
          process.env.LINEAR_CLIENT_ID || process.env.LINEAR_CLIENT_SECRET
            ? "env"
            : app.clientId
              ? "settings"
              : null,
        redirectUri: redirectUri(origin),
      };
    },
    setConfig(clientId: string, clientSecret: string) {
      if (process.env.LINEAR_CLIENT_ID || process.env.LINEAR_CLIENT_SECRET) {
        throw new LinearError(
          "Linear OAuth is configured through environment variables",
          409,
        );
      }
      if (
        typeof clientId !== "string" ||
        typeof clientSecret !== "string" ||
        !clientId.trim() ||
        !clientSecret.trim()
      ) {
        throw new LinearError("Client ID and secret are required", 400);
      }
      deps.config.set("linear_client_id", clientId.trim());
      deps.config.set("linear_client_secret", clientSecret.trim());
    },
    status(userId: number) {
      const token = read(userId);
      return {
        configured: configured(),
        connected: Boolean(token),
        ...(token
          ? {
              organizationName: token.organizationName,
              userName: token.userName,
              scope: token.scope,
            }
          : {}),
      };
    },
    start(userId: number, origin: string) {
      const app = credentials();
      if (!configured())
        throw new LinearError(
          "Linear OAuth is not configured",
          409,
          "LINEAR_NOT_CONFIGURED",
        );
      // Drop abandoned OAuth attempts so the state map cannot grow without bound.
      for (const [key, entry] of states) {
        if (entry.expiresAt < now()) states.delete(key);
      }
      const state = randomBytes(32).toString("hex");
      states.set(state, {
        userId,
        redirectOrigin: origin,
        expiresAt: now() + 600_000,
      });
      const url = new URL("https://linear.app/oauth/authorize");
      for (const [key, value] of Object.entries({
        client_id: app.clientId!,
        redirect_uri: redirectUri(origin),
        response_type: "code",
        scope: "read,write",
        state,
        prompt: "consent",
      })) {
        url.searchParams.set(key, value);
      }
      return { authorizeUrl: url.toString() };
    },
    consumeState(state: string) {
      const value = states.get(state);
      states.delete(state);
      if (!value || value.expiresAt < now())
        throw new LinearError("Invalid or expired OAuth state", 400);
      return value;
    },
    async finishCallback(
      code: string,
      entry: { userId: number; redirectOrigin: string },
    ) {
      const params = tokenParams("authorization_code", entry.redirectOrigin);
      params.set("code", code);
      const data = await exchange(params);
      const profileResponse = await deps.fetch(
        "https://api.linear.app/graphql",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${data.access_token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ query: PROFILE_QUERY }),
        },
      );
      const profile = profileResponse.ok
        ? ((await profileResponse.json()) as {
            data?: {
              viewer?: { name?: string };
              organization?: { name?: string };
            };
          })
        : {};
      const token: Token = {
        accessToken: data.access_token,
        refreshToken: data.refresh_token ?? null,
        expiresAt: data.expires_in ? now() + data.expires_in * 1000 : null,
        scope: data.scope ?? "read,write",
        organizationName: profile.data?.organization?.name ?? "",
        userName: profile.data?.viewer?.name ?? "",
      };
      save(entry.userId, token);
      return entry.redirectOrigin;
    },
    async accessToken(userId: number, forceRefresh = false) {
      let token = read(userId);
      if (!token)
        throw new LinearError(
          "Connect Linear first",
          401,
          "LINEAR_NOT_CONNECTED",
        );
      if (forceRefresh && !token.refreshToken) {
        deps.tokens.deleteCredentialsByType(userId, TOKEN_TYPE);
        throw new LinearError(
          "Linear connection expired",
          401,
          "LINEAR_NOT_CONNECTED",
        );
      }
      if (
        token.refreshToken &&
        (forceRefresh ||
          (token.expiresAt !== null && token.expiresAt - now() < 300_000))
      ) {
        const currentToken = token;
        let pending = refreshesInFlight.get(userId);
        if (!pending) {
          pending = refresh(userId, currentToken).finally(() =>
            refreshesInFlight.delete(userId),
          );
          refreshesInFlight.set(userId, pending);
        }
        token = await pending;
      }
      return token.accessToken;
    },
    async disconnect(userId: number) {
      const token = read(userId);
      if (token) {
        try {
          await deps.fetch("https://api.linear.app/oauth/revoke", {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
              token: token.accessToken,
              client_id: credentials().clientId ?? "",
              client_secret: credentials().clientSecret ?? "",
            }),
          });
        } catch {
          // Revocation is best effort; local credentials are still removed.
        }
      }
      deps.tokens.deleteCredentialsByType(userId, TOKEN_TYPE);
    },
  };
}
