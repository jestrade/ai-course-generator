import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createUnavailableProvider } from '../ai/unavailableProvider';
import { buildApp } from '../app';
import { createSessionService } from '../db/sessions';
import { withTestDb } from '../db/testDb';
import { createUserStore, type GoogleProfile } from '../db/users';
import { createTestDeps } from '../test/testDeps';
import { createTestEnv } from '../test/testEnv';
import type { GoogleIdentity } from './googleIdentity';
import { createFakeGoogleIdentity } from './testing';

const db = await withTestDb();
const users = createUserStore(db.pool);
const sessions = createSessionService(db.pool);
const openApps: FastifyInstance[] = [];

beforeEach(() => db.reset());
afterEach(async () => {
  await Promise.all(openApps.splice(0).map((app) => app.close()));
});
afterAll(() => db.close());

const baseProfile: GoogleProfile = {
  sub: 'google-1',
  email: 'ana@example.com',
  emailVerified: true,
  name: 'Ana',
};

function makeApp(options: {
  profile?: Partial<GoogleProfile>;
  env?: Record<string, string>;
  google?: GoogleIdentity;
} = {}) {
  const app = buildApp({
    ...createTestDeps(db.pool),
    env: createTestEnv(options.env),
    users,
    sessions,
    google: options.google ?? createFakeGoogleIdentity({ ...baseProfile, ...options.profile }),
    llm: createUnavailableProvider(),
  });
  openApps.push(app);
  return app;
}

type Cookies = Record<string, string>;
const toCookies = (res: { cookies: { name: string; value: string }[] }): Cookies =>
  Object.fromEntries(res.cookies.map((c) => [c.name, c.value]));

async function startLogin(app: FastifyInstance) {
  const res = await app.inject({ method: 'GET', url: '/auth/google' });
  const state = new URL(res.headers.location as string).searchParams.get('state')!;
  return { res, state, cookies: toCookies(res) };
}

const callback = (app: FastifyInstance, state: string | null, cookies: Cookies, extra = '') =>
  app.inject({
    method: 'GET',
    url: `/auth/google/callback?code=abc${state === null ? '' : `&state=${state}`}${extra}`,
    cookies,
  });

const loginErrorUrl = (code: string) => `http://localhost:5173/login?error=${code}`;

describe('GET /auth/google', () => {
  it('redirects to Google with state and sets both signed oauth cookies', async () => {
    const { res, state, cookies } = await startLogin(makeApp());
    expect(res.statusCode).toBe(302);
    expect(state.length).toBeGreaterThanOrEqual(40);
    expect(Object.keys(cookies).sort()).toEqual(['oauth_state', 'oauth_verifier']);
    for (const cookie of res.cookies) {
      expect(cookie).toMatchObject({ httpOnly: true, maxAge: 600 });
    }
  });
});

describe('GET /auth/google/callback', () => {
  it('signs the user in: creates the account, sets sid, and /api/me works', async () => {
    const app = makeApp();
    const { state, cookies } = await startLogin(app);
    const res = await callback(app, state, cookies);

    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe('http://localhost:5173');
    const sid = toCookies(res).sid;
    expect(sid).toBeTruthy();
    expect(res.cookies.find((c) => c.name === 'sid')).toMatchObject({ httpOnly: true, sameSite: 'Lax' });

    const me = await app.inject({ method: 'GET', url: '/api/me', cookies: { sid: sid! } });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ email: 'ana@example.com', role: 'student' });
  });

  it('clears the oauth cookies after a successful sign-in', async () => {
    const app = makeApp();
    const { state, cookies } = await startLogin(app);
    const res = await callback(app, state, cookies);
    const cleared = res.cookies.filter((c) => c.name.startsWith('oauth_'));
    expect(cleared).toHaveLength(2);
    for (const cookie of cleared) expect(cookie.value).toBe('');
  });

  it('sends a mismatched state back to the login page and creates nothing', async () => {
    const app = makeApp();
    const { cookies } = await startLogin(app);
    const res = await callback(app, 'attacker-state', cookies);
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(loginErrorUrl('invalid_state'));
    expect(toCookies(res).sid).toBeUndefined();
    expect(await users.list({})).toHaveLength(0);
  });

  it('sends a callback that carries no cookies back to the login page', async () => {
    const app = makeApp();
    const { state } = await startLogin(app);
    const res = await callback(app, state, {});
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(loginErrorUrl('invalid_state'));
    expect(await users.list({})).toHaveLength(0);
  });

  it('sends a callback without a state parameter back to the login page', async () => {
    const app = makeApp();
    const { cookies } = await startLogin(app);
    const res = await callback(app, null, cookies);
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(loginErrorUrl('invalid_state'));
    expect(toCookies(res).sid).toBeUndefined();
    expect(await users.list({})).toHaveLength(0);
  });

  it('sends an unverified Google email back to the login page with no user or session', async () => {
    const app = makeApp({ profile: { emailVerified: false } });
    const { state, cookies } = await startLogin(app);
    const res = await callback(app, state, cookies);
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(loginErrorUrl('email_not_verified'));
    expect(toCookies(res).sid).toBeUndefined();
    expect(await users.list({})).toHaveLength(0);
    expect((await db.pool.query('select 1 from sessions')).rowCount).toBe(0);
  });

  it('promotes an ADMIN_EMAILS match to admin regardless of case', async () => {
    const app = makeApp({
      profile: { email: 'admin@x.com' },
      env: { ADMIN_EMAILS: 'Admin@X.com' },
    });
    const { state, cookies } = await startLogin(app);
    const res = await callback(app, state, cookies);
    const me = await app.inject({ method: 'GET', url: '/api/me', cookies: { sid: toCookies(res).sid! } });
    expect(me.json()).toMatchObject({ role: 'admin' });
  });

  it('sends a disabled account back to the login page and sets no sid', async () => {
    const existing = await users.upsertFromGoogle(baseProfile, new Set());
    await users.update(existing.id, { active: false });
    const app = makeApp();
    const { state, cookies } = await startLogin(app);
    const res = await callback(app, state, cookies);
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(loginErrorUrl('account_disabled'));
    expect(toCookies(res).sid).toBeUndefined();
  });

  it('sends an email already held by another Google account back to the login page', async () => {
    await users.upsertFromGoogle({ ...baseProfile, sub: 'old-sub', name: 'Old Ana' }, new Set());
    const app = makeApp({ profile: { sub: 'new-sub' } });
    const { state, cookies } = await startLogin(app);
    const res = await callback(app, state, cookies);

    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(loginErrorUrl('email_in_use'));
    expect(toCookies(res).sid).toBeUndefined();
    const all = await users.list({});
    expect(all.map((u) => u.name)).toEqual(['Old Ana']);
  });

  it('hands every callback parameter, including iss, to the Google identity', async () => {
    let received: Record<string, string> | undefined;
    const google: GoogleIdentity = {
      authorizationUrl: ({ state }) => `https://accounts.example.test/auth?state=${state}`,
      exchange: async (input) => {
        received = input.params;
        return baseProfile;
      },
    };
    const app = makeApp({ google });
    const { state, cookies } = await startLogin(app);
    await callback(app, state, cookies, '&iss=https%3A%2F%2Faccounts.google.com&scope=openid');
    expect(received).toMatchObject({
      code: 'abc',
      iss: 'https://accounts.google.com',
      scope: 'openid',
    });
  });

  it('sends a rejected code back to the login page as sign_in_failed', async () => {
    const google: GoogleIdentity = {
      authorizationUrl: ({ state }) => `https://accounts.example.test/auth?state=${state}`,
      exchange: async () => {
        throw new Error('invalid_grant');
      },
    };
    const app = makeApp({ google });
    const { state, cookies } = await startLogin(app);
    const res = await callback(app, state, cookies);
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(loginErrorUrl('sign_in_failed'));
    expect(toCookies(res).sid).toBeUndefined();
  });

  it('sends the user back to the login page when they cancel at Google', async () => {
    const app = makeApp();
    const { state, cookies } = await startLogin(app);
    const res = await app.inject({
      method: 'GET',
      url: `/auth/google/callback?error=access_denied&state=${state}`,
      cookies,
    });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe('http://localhost:5173/login?error=access_denied');
  });
});

describe('POST /auth/logout', () => {
  it('destroys the session so the old sid is rejected', async () => {
    const app = makeApp();
    const { state, cookies } = await startLogin(app);
    const sid = toCookies(await callback(app, state, cookies)).sid!;

    const out = await app.inject({ method: 'POST', url: '/auth/logout', cookies: { sid } });
    expect(out.statusCode).toBe(204);

    const me = await app.inject({ method: 'GET', url: '/api/me', cookies: { sid } });
    expect(me.statusCode).toBe(401);
  });

  it('is 204 even without a session', async () => {
    const res = await makeApp().inject({ method: 'POST', url: '/auth/logout' });
    expect(res.statusCode).toBe(204);
  });
});
