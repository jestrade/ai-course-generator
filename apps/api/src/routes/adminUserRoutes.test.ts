import type { Role } from '@coursegen/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createUnavailableProvider } from '../ai/unavailableProvider';
import { buildApp } from '../app';
import { createFakeGoogleIdentity } from '../auth/testing';
import { createSessionService } from '../db/sessions';
import { withTestDb } from '../db/testDb';
import { createUserStore } from '../db/users';
import { createTestDeps } from '../test/testDeps';
import { createTestEnv } from '../test/testEnv';

const db = await withTestDb();
const users = createUserStore(db.pool);
const sessions = createSessionService(db.pool);
const app = buildApp({
  ...createTestDeps(db.pool),
  env: createTestEnv(),
  users,
  sessions,
  google: createFakeGoogleIdentity({ sub: 'x', email: 'x@x.com', emailVerified: true, name: 'X' }),
  llm: createUnavailableProvider(),
});

beforeEach(() => db.reset());
afterAll(async () => {
  await app.close();
  await db.close();
});

const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

async function signInAs(role: Role, sub: string = role) {
  const user = await users.upsertFromGoogle(
    { sub, email: `${sub}@x.com`, emailVerified: true, name: sub },
    new Set(),
  );
  const updated = (await users.update(user.id, { role }))!;
  const session = await sessions.create(updated.id);
  return { user: updated, cookies: { sid: session.id } };
}

describe('authorization', () => {
  it.each(['student', 'creator'] as const)('returns 403 on both routes for a %s', async (role) => {
    const { user, cookies } = await signInAs(role);
    const list = await app.inject({ method: 'GET', url: '/api/admin/users', cookies });
    const patch = await app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${user.id}`,
      cookies,
      payload: { role: 'admin' },
    });
    expect(list.statusCode).toBe(403);
    expect(patch.statusCode).toBe(403);
  });

  it('returns 401 without a session', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/admin/users' });
    expect(res.statusCode).toBe(401);
  });
});

describe('GET /api/admin/users', () => {
  it('lists users and filters by role', async () => {
    const { cookies } = await signInAs('admin');
    await signInAs('student', 'stu');
    const all = await app.inject({ method: 'GET', url: '/api/admin/users', cookies });
    expect(all.json()).toHaveLength(2);
    const students = await app.inject({ method: 'GET', url: '/api/admin/users?role=student', cookies });
    expect(students.json().map((u: { email: string }) => u.email)).toEqual(['stu@x.com']);
  });

  it('searches by text', async () => {
    const { cookies } = await signInAs('admin');
    await signInAs('student', 'zelda');
    const res = await app.inject({ method: 'GET', url: '/api/admin/users?q=zel', cookies });
    expect(res.json().map((u: { email: string }) => u.email)).toEqual(['zelda@x.com']);
  });

  it('returns 400 for an unknown role filter', async () => {
    const { cookies } = await signInAs('admin');
    const res = await app.inject({ method: 'GET', url: '/api/admin/users?role=owner', cookies });
    expect(res.statusCode).toBe(400);
  });
});

describe('PATCH /api/admin/users/:id', () => {
  it('changes a role and returns the updated user', async () => {
    const { cookies } = await signInAs('admin');
    const target = await signInAs('student', 'stu');
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${target.user.id}`,
      cookies,
      payload: { role: 'creator' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ id: target.user.id, role: 'creator' });
  });

  it.each([
    ['an unknown role', { role: 'owner' }],
    ['an empty body', {}],
  ])('returns 400 for %s', async (_label, payload) => {
    const { cookies } = await signInAs('admin');
    const target = await signInAs('student', 'stu');
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${target.user.id}`,
      cookies,
      payload,
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 404 for an unknown or malformed id', async () => {
    const { cookies } = await signInAs('admin');
    for (const id of [UNKNOWN_ID, 'not-a-uuid']) {
      const res = await app.inject({
        method: 'PATCH',
        url: `/api/admin/users/${id}`,
        cookies,
        payload: { active: false },
      });
      expect(res.statusCode).toBe(404);
    }
  });

  it('returns 409 when an admin changes their own account and leaves the row untouched', async () => {
    const { user, cookies } = await signInAs('admin');
    for (const payload of [{ role: 'student' }, { active: false }]) {
      const res = await app.inject({
        method: 'PATCH',
        url: `/api/admin/users/${user.id}`,
        cookies,
        payload,
      });
      expect(res.statusCode).toBe(409);
      expect(res.json()).toEqual({ code: 'SELF_CHANGE' });
    }
    expect(await users.findById(user.id)).toEqual(user);
  });

  it('locks out a student immediately when an admin disables them', async () => {
    const { cookies } = await signInAs('admin');
    const student = await signInAs('student', 'stu');
    const before = await app.inject({ method: 'GET', url: '/api/me', cookies: student.cookies });
    expect(before.statusCode).toBe(200);

    await app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${student.user.id}`,
      cookies,
      payload: { active: false },
    });

    const after = await app.inject({ method: 'GET', url: '/api/me', cookies: student.cookies });
    expect(after.statusCode).toBe(401);
  });
});
