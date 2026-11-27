import type { AdminUserPatch, AdminUsersQuery, UserDto } from '@coursegen/shared';
import type { UserStore } from '../db/users';

/** An admin tried to change their own role or active flag. */
export class SelfChangeError extends Error {
  constructor() {
    super('Admins cannot change their own role or active status');
    this.name = 'SelfChangeError';
  }
}

export interface UserAdminService {
  list(query: AdminUsersQuery): Promise<UserDto[]>;
  update(actorId: string, targetId: string, patch: AdminUserPatch): Promise<UserDto | null>;
}

export function createUserAdminService(users: UserStore): UserAdminService {
  return {
    list: (query) => users.list(query),

    async update(actorId, targetId, patch) {
      if (actorId === targetId) throw new SelfChangeError();
      return users.update(targetId, patch);
    },
  };
}
