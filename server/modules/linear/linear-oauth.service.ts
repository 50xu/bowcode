import { createHash, randomBytes } from 'node:crypto';
import { LinearError } from './linear-error.js';

type Token = {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number | null;
  scope: string;
  organizationName: string;
  userName: string;
  clientId: string;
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
// Public client ID of the Bowcode-owned Linear OAuth app. No secret ships: the shared app signs in with PKCE.
const DEFAULT_LINEAR_CLIENT_ID = 'a92b48ce057827a06b9bdc31c50b396c';
const DEFAULT_LINEAR_REDIRECT_URI = 'http://localhost:3001/api/linear/oauth/callback';
const TOKEN_TYPE = 'linear_oauth';
type OAuthState = {
  userId: number;
  redirectOrigin: string;
  redirectUri: string;
  codeVerifier: string;
  clientId: string;
  clientSecret: string | null;
  expiresAt: number;
};
const states = new Map<string, OAuthState>();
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
  defaultClientId?: string;
  onCredentialsChanged?: () => void;
}) {
  const now = deps.now ?? Date.now;
  // Linear rotates refresh tokens, so concurrent refreshes for one user must share a single exchange.
  const refreshesInFlight = new Map<number, Promise<Token>>();
  function redirectUri(origin: string) {
    return `${origin}/api/linear/oauth/callback`;
  }
  function app(origin: string) {
    if (process.env.LINEAR_CLIENT_ID) {
      return {
        clientId: process.env.LINEAR_CLIENT_ID,
        clientSecret: process.env.LINEAR_CLIENT_SECRET || null,
        source: 'env' as const,
        redirectUri: redirectUri(origin),
      };
    }
    const customClientId = deps.config.get('linear_client_id');
    if (customClientId) {
      return {
        clientId: customClientId,
        clientSecret: deps.config.get('linear_client_secret') || null,
        source: 'custom' as const,
        redirectUri: redirectUri(origin),
      };
    }
    const defaultClientId = deps.defaultClientId ?? DEFAULT_LINEAR_CLIENT_ID;
    if (defaultClientId) {
      return {
        clientId: defaultClientId,
        clientSecret: null,
        source: 'default' as const,
        redirectUri: process.env.LINEAR_DEFAULT_REDIRECT_URI || DEFAULT_LINEAR_REDIRECT_URI,
      };
    }
    return null;
  }
  function tokenParams(
    grantType: string,
    clientId: string,
    clientSecret: string | null,
  ) {
    const params = new URLSearchParams({
      client_id: clientId,
      grant_type: grantType,
    });
    if (clientSecret) params.set('client_secret', clientSecret);
    return params;
  }
  function read(userId: number): Token | null {
    const raw = deps.tokens.getActiveCredential(userId, TOKEN_TYPE);
    return raw ? (JSON.parse(raw) as Token) : null;
  }
  function save(userId: number, token: Token) {
    deps.tokens.replaceCredential(
      userId,
      TOKEN_TYPE,
      'Linear',
      JSON.stringify(token),
    );
  }
  async function exchange(params: URLSearchParams) {
    const response = await deps.fetch('https://api.linear.app/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params,
    });
    if (!response.ok) throw new Error('Linear token exchange failed');
    return (await response.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
    };
  }
  async function refresh(userId: number, oldToken: Token): Promise<Token> {
    if (!oldToken.refreshToken) throw new Error('No refresh token');
    try {
      const currentApp = app('');
      if (!currentApp || currentApp.clientId !== oldToken.clientId) {
        throw new LinearError(
          'Reconnect Linear with the current OAuth app',
          409,
          'LINEAR_RECONNECT_REQUIRED',
        );
      }
      const params = tokenParams(
        'refresh_token',
        currentApp.clientId,
        currentApp.clientSecret,
      );
      params.set('refresh_token', oldToken.refreshToken);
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
    } catch (error) {
      if (
        error instanceof LinearError &&
        error.code === 'LINEAR_RECONNECT_REQUIRED'
      ) {
        throw error;
      }
      deps.tokens.deleteCredentialsByType(userId, TOKEN_TYPE);
      deps.onCredentialsChanged?.();
      throw new LinearError(
        'Linear connection expired',
        401,
        'LINEAR_NOT_CONNECTED',
      );
    }
  }
  return {
    config(origin: string) {
      const resolved = app(origin);
      const customClientId = deps.config.get('linear_client_id');
      return {
        configured: Boolean(resolved),
        source: resolved?.source ?? null,
        defaultAvailable: Boolean(
          deps.defaultClientId ?? DEFAULT_LINEAR_CLIENT_ID,
        ),
        hasCustomApp: Boolean(customClientId),
        ...(customClientId ? { customClientId } : {}),
        redirectUri: resolved?.redirectUri ?? redirectUri(origin),
        installRedirectUri: redirectUri(origin),
      };
    },
    setConfig(clientId: string, clientSecret?: string) {
      if (process.env.LINEAR_CLIENT_ID) {
        throw new LinearError(
          'Linear OAuth is configured through environment variables',
          409,
        );
      }
      if (
        typeof clientId !== 'string' ||
        !clientId.trim() ||
        (clientSecret !== undefined && typeof clientSecret !== 'string')
      ) {
        throw new LinearError('Client ID is required', 400);
      }
      deps.config.set('linear_client_id', clientId.trim());
      deps.config.set('linear_client_secret', clientSecret?.trim() ?? '');
    },
    deleteConfig() {
      if (process.env.LINEAR_CLIENT_ID) {
        throw new LinearError(
          'Linear OAuth is configured through environment variables',
          409,
        );
      }
      deps.config.set('linear_client_id', '');
      deps.config.set('linear_client_secret', '');
    },
    status(userId: number) {
      const token = read(userId);
      const resolved = app('');
      return {
        configured: Boolean(resolved),
        connected: Boolean(token),
        needsReconnect: Boolean(token && token.clientId !== resolved?.clientId),
        source: resolved?.source ?? null,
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
      const resolved = app(origin);
      if (!resolved) {
        throw new LinearError(
          'Linear OAuth is not configured',
          409,
          'LINEAR_NOT_CONFIGURED',
        );
      }
      for (const [key, entry] of states) {
        if (entry.expiresAt < now()) states.delete(key);
      }
      const codeVerifier = randomBytes(32).toString('base64url');
      const codeChallenge = createHash('sha256')
        .update(codeVerifier)
        .digest('base64url');
      const nonce = randomBytes(32).toString('hex');
      states.set(nonce, {
        userId,
        redirectOrigin: origin,
        redirectUri: resolved.redirectUri,
        codeVerifier,
        clientId: resolved.clientId,
        clientSecret: resolved.clientSecret,
        expiresAt: now() + 600_000,
      });
      const url = new URL('https://linear.app/oauth/authorize');
      for (const [key, value] of Object.entries({
        client_id: resolved.clientId,
        redirect_uri: resolved.redirectUri,
        response_type: 'code',
        scope: 'read,write',
        state: nonce,
        prompt: 'consent',
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
      })) {
        url.searchParams.set(key, value);
      }
      return { authorizeUrl: url.toString() };
    },
    consumeState(state: string, userId?: number) {
      const value = states.get(state);
      if (!/^[a-f0-9]{64}$/.test(state) || !value || value.expiresAt < now()) {
        states.delete(state);
        throw new LinearError('Invalid or expired OAuth state', 400);
      }
      if (userId !== undefined && value.userId !== userId) {
        throw new LinearError('This link belongs to a different sign-in', 400);
      }
      states.delete(state);
      return value;
    },
    async finishCallback(code: string, entry: OAuthState) {
      const params = tokenParams(
        'authorization_code',
        entry.clientId,
        entry.clientSecret,
      );
      params.set('redirect_uri', entry.redirectUri);
      params.set('code_verifier', entry.codeVerifier);
      params.set('code', code);
      let data: Awaited<ReturnType<typeof exchange>>;
      try {
        data = await exchange(params);
      } catch {
        throw new LinearError('Linear token exchange failed', 502);
      }
      const profileResponse = await deps.fetch(
        'https://api.linear.app/graphql',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${data.access_token}`,
            'Content-Type': 'application/json',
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
        scope: data.scope ?? 'read,write',
        organizationName: profile.data?.organization?.name ?? '',
        userName: profile.data?.viewer?.name ?? '',
        clientId: entry.clientId,
      };
      save(entry.userId, token);
      deps.onCredentialsChanged?.();
      return entry.redirectOrigin;
    },
    async accessToken(userId: number, forceRefresh = false) {
      let token = read(userId);
      if (!token)
        throw new LinearError(
          'Connect Linear first',
          401,
          'LINEAR_NOT_CONNECTED',
        );
      if (token.clientId !== app('')?.clientId) {
        throw new LinearError(
          'Reconnect Linear with the current OAuth app',
          409,
          'LINEAR_RECONNECT_REQUIRED',
        );
      }
      if (forceRefresh && !token.refreshToken) {
        deps.tokens.deleteCredentialsByType(userId, TOKEN_TYPE);
        deps.onCredentialsChanged?.();
        throw new LinearError(
          'Linear connection expired',
          401,
          'LINEAR_NOT_CONNECTED',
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
          const currentApp = app('');
          await deps.fetch('https://api.linear.app/oauth/revoke', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
              token: token.accessToken,
              client_id: token.clientId,
              ...(currentApp?.clientId === token.clientId &&
              currentApp.clientSecret
                ? { client_secret: currentApp.clientSecret }
                : {}),
            }),
          });
        } catch {
          // Revocation is best effort; local credentials are still removed.
        }
      }
      deps.tokens.deleteCredentialsByType(userId, TOKEN_TYPE);
      deps.onCredentialsChanged?.();
    },
  };
}
