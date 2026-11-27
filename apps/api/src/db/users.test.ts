import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { withTestDb } from './testDb';
import { createUserStore, EmailInUseError, type GoogleProfile } from './users';

const db = await withTestDb();
const users = createUserStore(db.pool);
const noAdmins = new Set<string>();

beforeEach(() => db.reset());
afterAll(() => db.close());

const profile = (overrides: Partial<GoogleProfile> = {}): GoogleProfile => ({
  sub: 'sub-1',
  email: 'ana@example.com',
  emailVerified: true,
  name: 'Ana',
  ...overrides,
});

describe('upsertFromGoogle', () => {
  it('creates a student on first login', async () => {
    const user = await users.upsertFromGoogle(profile(), noAdmins);
    expect(user).toMatchObject({ email: 'ana@example.com', name: 'Ana', role: 'student', active: true });
    expect(user.avatarUrl).toBeNull();
  });

  it('does not duplicate on a second login and refreshes the name', async () => {
    await users.upsertFromGoogle(profile(), noAdmins);
    await users.upsertFromGoogle(profile({ name: 'Ana Maria' }), noAdmins);
    const all = await users.list({});
    expect(all).toHaveLength(1);
    expect(all[0]?.name).toBe('Ana Maria');
  });

  it('makes an email from adminEmails an admin, ignoring case', async () => {
    const user = await users.upsertFromGoogle(
      profile({ sub: 'boss', email: 'Boss@X.com' }),
      new Set(['boss@x.com']),
    );
    expect(user.role).toBe('admin');
    expect(user.email).toBe('boss@x.com');
  });

  it('keeps a promoted creator as creator on re-login', async () => {
    const created = await users.upsertFromGoogle(profile(), noAdmins);
    await users.update(created.id, { role: 'creator' });
    const again = await users.upsertFromGoogle(profile(), noAdmins);
    expect(again.role).toBe('creator');
  });
});

describe('upsertFromGoogle with an email held by another account', () => {
  it('throws EmailInUseError and leaves the existing account untouched', async () => {
    await users.upsertFromGoogle(profile({ sub: 'old', name: 'Old Ana' }), noAdmins);
    await expect(
      users.upsertFromGoogle(profile({ sub: 'new', name: 'New Ana' }), noAdmins),
    ).rejects.toBeInstanceOf(EmailInUseError);
    const all = await users.list({});
    expect(all.map((u) => u.name)).toEqual(['Old Ana']);
  });
});

describe('list', () => {
  it('filters by role', async () => {
    const a = await users.upsertFromGoogle(profile({ sub: 'a', email: 'a@x.com' }), noAdmins);
    await users.upsertFromGoogle(profile({ sub: 'b', email: 'b@x.com' }), noAdmins);
    await users.update(a.id, { role: 'creator' });
    const creators = await users.list({ role: 'creator' });
    expect(creators.map((u) => u.email)).toEqual(['a@x.com']);
  });

  it('treats % in the search term literally', async () => {
    await users.upsertFromGoogle(profile({ sub: 'a', email: 'a@x.com', name: '50% Off' }), noAdmins);
    await users.upsertFromGoogle(profile({ sub: 'b', email: 'b@x.com', name: '500 Cafe' }), noAdmins);
    const found = await users.list({ q: '50%' });
    expect(found.map((u) => u.name)).toEqual(['50% Off']);
  });

  it('searches name or email case-insensitively', async () => {
    await users.upsertFromGoogle(profile({ sub: 'a', email: 'zed@x.com', name: 'Alice' }), noAdmins);
    expect(await users.list({ q: 'ALI' })).toHaveLength(1);
    expect(await users.list({ q: 'ZED@' })).toHaveLength(1);
  });
});

describe('findById and update', () => {
  it('returns null when updating an unknown id', async () => {
    const result = await users.update('00000000-0000-4000-8000-000000000000', { active: false });
    expect(result).toBeNull();
  });

  it('returns null when the id is unknown', async () => {
    expect(await users.findById('00000000-0000-4000-8000-000000000000')).toBeNull();
  });

  it('updates only the fields given', async () => {
    const created = await users.upsertFromGoogle(profile(), noAdmins);
    const updated = await users.update(created.id, { active: false });
    expect(updated).toMatchObject({ role: 'student', active: false });
  });
});
