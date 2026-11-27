import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AppDeps } from '../app';
import { SESSION_COOKIE } from './sessionHook';

const STATE_COOKIE = 'oauth_state';
const VERIFIER_COOKIE = 'oauth_verifier';
const OAUTH_COOKIE_MAX_AGE_SECONDS = 600;

const randomToken = () => randomBytes(32).toString('base64url');

function sameString(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function registerAuthRoutes(app: FastifyInstance, deps: AppDeps): void {
  const { env, users, sessions, google } = deps;
  const redirectUri = `${env.appBaseUrl}/auth/google/callback`;
  const cookieBase = { httpOnly: true, sameSite: 'lax', secure: env.secureCookies } as const;

  const readSigned = (request: FastifyRequest, name: string): string | null => {
    const raw = request.cookies[name];
    if (!raw) return null;
    const result = request.unsignCookie(raw);
    return result.valid ? result.value : null;
  };

  const clearOauthCookies = (reply: FastifyReply) => {
    reply.clearCookie(STATE_COOKIE, { ...cookieBase, path: '/auth' });
    reply.clearCookie(VERIFIER_COOKIE, { ...cookieBase, path: '/auth' });
  };

  app.get('/auth/google', async (_request, reply) => {
    const state = randomToken();
    const codeVerifier = randomToken();
    const oauthCookie = { ...cookieBase, path: '/auth', signed: true, maxAge: OAUTH_COOKIE_MAX_AGE_SECONDS };
    reply.setCookie(STATE_COOKIE, state, oauthCookie);
    reply.setCookie(VERIFIER_COOKIE, codeVerifier, oauthCookie);
    return reply.redirect(google.authorizationUrl({ state, codeVerifier, redirectUri }), 302);
  });

  app.get('/auth/google/callback', async (request, reply) => {
    const query = request.query as { code?: string; state?: string; error?: string };
    const expectedState = readSigned(request, STATE_COOKIE);
    const codeVerifier = readSigned(request, VERIFIER_COOKIE);
    clearOauthCookies(reply);

    if (!query.state || !expectedState || !codeVerifier || !sameString(query.state, expectedState)) {
      return reply.code(400).send({ code: 'INVALID_STATE' });
    }
    if (query.error || !query.code) {
      return reply.redirect(`${env.appBaseUrl}/login?error=access_denied`, 302);
    }

    let profile;
    try {
      profile = await google.exchange({ code: query.code, codeVerifier, redirectUri });
    } catch (error) {
      request.log.warn({ err: error }, 'Google code exchange failed');
      return reply.code(400).send({ code: 'SIGN_IN_FAILED' });
    }

    if (!profile.emailVerified) return reply.code(403).send({ code: 'EMAIL_NOT_VERIFIED' });

    const user = await users.upsertFromGoogle(profile, env.adminEmails);
    if (!user.active) return reply.code(403).send({ code: 'ACCOUNT_DISABLED' });

    const session = await sessions.create(user.id);
    reply.setCookie(SESSION_COOKIE, session.id, { ...cookieBase, path: '/', expires: session.expiresAt });
    return reply.redirect(env.appBaseUrl, 302);
  });

  app.post('/auth/logout', async (request, reply) => {
    const sid = request.cookies[SESSION_COOKIE];
    if (sid) await sessions.destroy(sid);
    reply.clearCookie(SESSION_COOKIE, { ...cookieBase, path: '/' });
    return reply.code(204).send();
  });
}
