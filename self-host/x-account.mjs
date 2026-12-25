// The X account that the API asks with, when there is one. X gives its translations and posts for adults only to one.
import { readFileSync } from 'node:fs';

// Asked again after an hour, because the owner can unlock an account on X without a new login.
const refusalRestMs = 60 * 60 * 1000;
const limitRestMs = 15 * 60 * 1000;
let rest = { authToken: undefined, until: 0 };

/** The login in the file that X_LOGIN_FILE names, as `{ "authToken", "csrfToken" }`: X's cookies `auth_token` and `ct0`. */
function readLogin() {
  if (!process.env.X_LOGIN_FILE) return null;

  try {
    const { authToken, csrfToken } = JSON.parse(readFileSync(process.env.X_LOGIN_FILE, 'utf8'));

    return authToken && csrfToken ? { authToken, csrfToken } : null;
  } catch (error) {
    if (error.code !== 'ENOENT') console.error(`The X login cannot be read: ${error.message}`);

    return null;
  }
}

/**
 * What the worker takes as `TwitterProxy`, or undefined while there is no login or X refuses it. The worker then asks as a
 * visitor. X is asked once for each request: the worker's own proxy tries ten times, which is meant for many accounts.
 */
export function getXAccount() {
  const login = readLogin();

  if (!login || (rest.authToken === login.authToken && Date.now() < rest.until)) return undefined;

  return {
    fetch: async (url, init) => {
      const headers = new Headers(init.headers);

      headers.delete('x-guest-token');
      headers.set('cookie', `auth_token=${login.authToken}; ct0=${login.csrfToken}`);
      headers.set('x-csrf-token', login.csrfToken);

      const response = await fetch(url, { ...init, headers });

      if ([401, 403, 429].includes(response.status)) {
        const until =
          response.status === 429
            ? Number(response.headers.get('x-rate-limit-reset')) * 1000 || Date.now() + limitRestMs
            : Date.now() + refusalRestMs;
        const [error] =
          (
            await response
              .clone()
              .json()
              .catch(() => null)
          )?.errors ?? [];

        rest = { authToken: login.authToken, until };
        console.error(
          `X refused its account until ${new Date(until).toISOString()}: ${response.status} ${error?.code ?? ''} ${error?.message ?? ''}`.trimEnd()
        );
      }

      return response;
    }
  };
}
