import { createHash } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createSessionService } from './sessions';
import { withTestDb } from './testDb';
import { createUserStore } from './users';

const db = await withTestDb();
const users = createUserStore(db.pool);

const TTL_MS = 60_000;
let now = new Date('2026-01-01T00:00:00Z');
const sessions = createSessionService(db.pool, { ttlMs: TTL_MS, now: () => now });

beforeEach(async () => {
  await db.reset();
  now = new Date('2026-01-01T00:00:00Z');
});
afterAll(() => db.close());

const newUser = () =>
  users.upsertFromGoogle(
    { sub: 'sub-1', email: 'ana@example.com', emailVerified: true, name: 'Ana' },
    new Set(),
  );

describe('session service', () => {
  it('resolves a created session to its user', async () => {
    const user = await newUser();
    const session = await sessions.create(user.id);
    expect(await sessions.resolve(session.id)).toEqual(user);
  });

  it('stores only the SHA-256 hash of the session id', async () => {
    const user = await newUser();
    const session = await sessions.create(user.id);
    const { rows } = await db.pool.query('select id_hash from sessions');
    expect(rows).toEqual([{ id_hash: createHash('sha256').update(session.id).digest('hex') }]);
    expect(rows[0].id_hash).not.toBe(session.id);
  });

  it('sets the expiry to now plus the TTL', async () => {
    const user = await newUser();
    const session = await sessions.create(user.id);
    expect(session.expiresAt).toEqual(new Date(now.getTime() + TTL_MS));
  });

  it('returns null once the session has expired', async () => {
    const user = await newUser();
    const session = await sessions.create(user.id);
    now = new Date(now.getTime() + TTL_MS + 1);
    expect(await sessions.resolve(session.id)).toBeNull();
  });

  it('returns null for an unknown session id', async () => {
    expect(await sessions.resolve('does-not-exist')).toBeNull();
  });

  it('returns null as soon as the user is disabled', async () => {
    const user = await newUser();
    const session = await sessions.create(user.id);
    await users.update(user.id, { active: false });
    expect(await sessions.resolve(session.id)).toBeNull();
  });

  it('returns null after destroy', async () => {
    const user = await newUser();
    const session = await sessions.create(user.id);
    await sessions.destroy(session.id);
    expect(await sessions.resolve(session.id)).toBeNull();
  });
});
