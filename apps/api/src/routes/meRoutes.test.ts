import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app';
import { createUnavailableProvider } from '../ai/unavailableProvider';
import { createFakeGoogleIdentity } from '../auth/testing';
import { requireRole } from '../auth/requireRole';
import { createSessionService } from '../db/sessions';
import { withTestDb } from '../db/testDb';
import { createUserStore, type GoogleProfile } from '../db/users';
import { createTestDeps } from '../test/testDeps';
import { createTestEnv } from '../test/testEnv';

const db = await withTestDb();
const users = createUserStore(db.pool);
const sessions = createSessionService(db.pool);
const profile: GoogleProfile = { sub: 's', email: 'a@x.com', emailVerified: true, name: 'A' };

const app = buildApp({
  ...createTestDeps(db.pool),
  env: createTestEnv(),
  users,
  sessions,
  google: createFakeGoogleIdentity(profile),
  llm: createUnavailableProvider(),
});
const appWithAi = buildApp({
  ...createTestDeps(db.pool),
  env: createTestEnv(),
  users,
  sessions,
  google: createFakeGoogleIdentity(profile),
  llm: { name: 'ollama', available: true, generateStructured: async () => ({}) as never },
});
app.get('/test/admin-only', { preHandler: requireRole('admin') }, async () => ({ ok: true }));

beforeEach(() => db.reset());
afterAll(async () => {
  await app.close();
  await appWithAi.close();
  await db.close();
});

const signIn = async (sub: string, email: string) => {
  const user = await users.upsertFromGoogle(
    { sub, email, emailVerified: true, name: 'Someone' },
    new Set(),
  );
  const session = await sessions.create(user.id);
  return { user, sid: session.id };
};

describe('GET /api/me', () => {
  it('is 401 without a session cookie', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/me' });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ code: 'UNAUTHENTICATED' });
  });

  it('returns the signed-in user', async () => {
    const { user, sid } = await signIn('s1', 'a@x.com');
    const res = await app.inject({ method: 'GET', url: '/api/me', cookies: { sid } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(user);
  });

  it('is 401 for a session whose user was disabled afterwards', async () => {
    const { user, sid } = await signIn('s1', 'a@x.com');
    await users.update(user.id, { active: false });
    const res = await app.inject({ method: 'GET', url: '/api/me', cookies: { sid } });
    expect(res.statusCode).toBe(401);
  });

  it('is 401 for an unknown session cookie', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/me', cookies: { sid: 'nope' } });
    expect(res.statusCode).toBe(401);
  });
});

describe('GET /api/config', () => {
  it('is public and reports AI as unavailable when no provider is configured', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/config' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ aiAvailable: false });
  });

  it('reports AI as available when a provider is configured', async () => {
    const res = await appWithAi.inject({ method: 'GET', url: '/api/config' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ aiAvailable: true });
  });
});

describe('requireRole', () => {
  it('is 403 for a student on an admin-only route', async () => {
    const { sid } = await signIn('s1', 'a@x.com');
    const res = await app.inject({ method: 'GET', url: '/test/admin-only', cookies: { sid } });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ code: 'FORBIDDEN' });
  });

  it('is 401 without a session', async () => {
    const res = await app.inject({ method: 'GET', url: '/test/admin-only' });
    expect(res.statusCode).toBe(401);
  });

  it('lets an admin through', async () => {
    const { user, sid } = await signIn('s1', 'a@x.com');
    await users.update(user.id, { role: 'admin' });
    const res = await app.inject({ method: 'GET', url: '/test/admin-only', cookies: { sid } });
    expect(res.statusCode).toBe(200);
  });
});
