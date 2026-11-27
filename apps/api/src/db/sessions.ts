import { createHash, randomBytes } from 'node:crypto';
import type { UserDto } from '@coursegen/shared';
import type { Pool } from './pool';

export interface SessionService {
  create(userId: string): Promise<{ id: string; expiresAt: Date }>;
  resolve(id: string): Promise<UserDto | null>;
  destroy(id: string): Promise<void>;
}

const FOURTEEN_DAYS_MS = 14 * 24 * 60 * 60 * 1000;

const hashId = (id: string): string => createHash('sha256').update(id).digest('hex');

export function createSessionService(
  pool: Pool,
  opts: { ttlMs?: number; now?: () => Date } = {},
): SessionService {
  const ttlMs = opts.ttlMs ?? FOURTEEN_DAYS_MS;
  const now = opts.now ?? (() => new Date());

  return {
    async create(userId) {
      const id = randomBytes(32).toString('base64url');
      const expiresAt = new Date(now().getTime() + ttlMs);
      await pool.query('insert into sessions (id_hash, user_id, expires_at) values ($1, $2, $3)', [
        hashId(id),
        userId,
        expiresAt,
      ]);
      return { id, expiresAt };
    },

    async resolve(id) {
      const { rows } = await pool.query<UserDto>(
        `select u.id, u.email, u.name, u.avatar_url as "avatarUrl", u.role, u.active
         from sessions s
         join users u on u.id = s.user_id
         where s.id_hash = $1 and s.expires_at > $2 and u.active`,
        [hashId(id), now()],
      );
      return rows[0] ?? null;
    },

    async destroy(id) {
      await pool.query('delete from sessions where id_hash = $1', [hashId(id)]);
    },
  };
}
