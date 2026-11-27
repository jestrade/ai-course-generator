import { describe, expect, it } from 'vitest';
import { adminUserPatchSchema, adminUsersQuerySchema, userDtoSchema } from './index';

describe('adminUserPatchSchema', () => {
  it('rejects an empty patch', () => {
    expect(adminUserPatchSchema.safeParse({}).success).toBe(false);
  });

  it('accepts a role change', () => {
    expect(adminUserPatchSchema.safeParse({ role: 'creator' }).success).toBe(true);
  });

  it('rejects an unknown role', () => {
    expect(adminUserPatchSchema.safeParse({ role: 'owner' }).success).toBe(false);
  });
});

describe('adminUsersQuerySchema', () => {
  it('rejects a search term longer than 100 characters', () => {
    expect(adminUsersQuerySchema.safeParse({ q: 'a'.repeat(101) }).success).toBe(false);
  });
});

describe('userDtoSchema', () => {
  it('rejects a non-uuid id', () => {
    const result = userDtoSchema.safeParse({
      id: 'not-a-uuid',
      email: 'a@b.com',
      name: 'A',
      avatarUrl: null,
      role: 'student',
      active: true,
    });
    expect(result.success).toBe(false);
  });
});
