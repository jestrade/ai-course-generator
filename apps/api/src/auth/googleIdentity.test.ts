import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createGoogleIdentity } from './googleIdentity';

describe('createGoogleIdentity().authorizationUrl', () => {
  it('builds a Google authorization URL with PKCE S256 and the required scopes', () => {
    const identity = createGoogleIdentity({ googleClientId: 'cid', googleClientSecret: 'secret' });
    const url = new URL(
      identity.authorizationUrl({
        state: 'st',
        codeVerifier: 'verifier-123',
        redirectUri: 'http://localhost:5173/auth/google/callback',
      }),
    );
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: 'cid',
      redirect_uri: 'http://localhost:5173/auth/google/callback',
      response_type: 'code',
      scope: 'openid email profile',
      state: 'st',
      code_challenge: createHash('sha256').update('verifier-123').digest('base64url'),
      code_challenge_method: 'S256',
    });
  });
});
