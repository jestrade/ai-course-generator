import { createHash } from 'node:crypto';
import * as client from 'openid-client';
import type { GoogleProfile } from '../db/users';
import type { Env } from '../env';

export interface GoogleIdentity {
  authorizationUrl(input: { state: string; codeVerifier: string; redirectUri: string }): string;
  /** `params` are all query parameters Google sent back (code, iss, scope, ...). */
  exchange(input: {
    code: string;
    codeVerifier: string;
    redirectUri: string;
    params: Record<string, string>;
  }): Promise<GoogleProfile>;
}

/** Rebuilds the callback URL Google redirected to, so openid-client can check `iss` and friends. */
export function buildCallbackUrl(redirectUri: string, params: Record<string, string>): URL {
  const url = new URL(redirectUri);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url;
}

const GOOGLE_ISSUER = 'https://accounts.google.com';
const GOOGLE_AUTHORIZATION_ENDPOINT = `${GOOGLE_ISSUER}/o/oauth2/v2/auth`;

/**
 * The authorization URL is built by hand (it is a fixed, documented endpoint)
 * so it can stay synchronous. The code exchange goes through openid-client,
 * which discovers Google's metadata and validates the ID token (issuer,
 * audience, signature, expiry).
 */
export function createGoogleIdentity(
  env: Pick<Env, 'googleClientId' | 'googleClientSecret'>,
): GoogleIdentity {
  let configuration: Promise<client.Configuration> | undefined;
  const getConfiguration = () => {
    configuration ??= client
      .discovery(new URL(GOOGLE_ISSUER), env.googleClientId, env.googleClientSecret)
      .catch((error: unknown) => {
        configuration = undefined;
        throw error;
      });
    return configuration;
  };

  return {
    authorizationUrl({ state, codeVerifier, redirectUri }) {
      const url = new URL(GOOGLE_AUTHORIZATION_ENDPOINT);
      url.search = new URLSearchParams({
        client_id: env.googleClientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: 'openid email profile',
        state,
        code_challenge: createHash('sha256').update(codeVerifier).digest('base64url'),
        code_challenge_method: 'S256',
      }).toString();
      return url.toString();
    },

    async exchange({ code, codeVerifier, redirectUri, params }) {
      const callbackUrl = buildCallbackUrl(redirectUri, { ...params, code });
      const tokens = await client.authorizationCodeGrant(await getConfiguration(), callbackUrl, {
        pkceCodeVerifier: codeVerifier,
        // The route has already compared `state` with the signed cookie.
        expectedState: client.skipStateCheck,
        idTokenExpected: true,
      });
      const claims = tokens.claims();
      if (!claims) throw new Error('Google returned no ID token');
      return {
        sub: claims.sub,
        email: String(claims.email ?? ''),
        emailVerified: claims.email_verified === true,
        name: String(claims.name ?? claims.email ?? ''),
        picture: typeof claims.picture === 'string' ? claims.picture : undefined,
      };
    },
  };
}
