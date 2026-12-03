import type { createLinearOauthService } from './linear-oauth.service.js';
import { LinearError } from './linear-error.js';

/** Used by Linear issue and link services for authenticated GraphQL requests. */
export function createLinearClient(deps: {
  fetch: typeof fetch;
  oauth: ReturnType<typeof createLinearOauthService>;
}) {
  return async function query<Payload>(
    userId: number,
    document: string,
    variables: Record<string, unknown> = {},
  ): Promise<Payload> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const token = await deps.oauth.accessToken(userId, attempt === 1);
      const response = await deps.fetch('https://api.linear.app/graphql', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ query: document, variables }),
      });
      if (response.status === 401 && attempt === 0) continue;
      if (!response.ok)
        throw new LinearError(
          'Linear API request failed',
          502,
          'LINEAR_API_ERROR',
        );
      const body = (await response.json()) as {
        data?: Payload;
        errors?: Array<{ message: string }>;
      };
      if (body.errors?.length || !body.data) {
        throw new LinearError(
          body.errors?.[0]?.message ?? 'Linear API returned no data',
          502,
          'LINEAR_API_ERROR',
        );
      }
      return body.data;
    }
    throw new LinearError(
      'Linear connection expired',
      401,
      'LINEAR_NOT_CONNECTED',
    );
  };
}
