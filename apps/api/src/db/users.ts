import type { Role, UserDto } from '@coursegen/shared';
import type { Pool } from './pool';

export interface GoogleProfile {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string;
  picture?: string;
}

/** A different Google account already holds this email address. */
export class EmailInUseError extends Error {
  constructor() {
    super('This email is already linked to another Google account');
    this.name = 'EmailInUseError';
  }
}

const isEmailConflict = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  (error as { code?: string }).code === '23505' &&
  (error as { constraint?: string }).constraint === 'users_email_key';

export interface UserStore {
  upsertFromGoogle(profile: GoogleProfile, adminEmails: ReadonlySet<string>): Promise<UserDto>;
  findById(id: string): Promise<UserDto | null>;
  list(filter: { role?: Role; q?: string }): Promise<UserDto[]>;
  update(id: string, patch: { role?: Role; active?: boolean }): Promise<UserDto | null>;
}

const columns = `id, email, name, avatar_url as "avatarUrl", role, active`;

function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, (char) => `\\${char}`);
}

export function createUserStore(pool: Pool): UserStore {
  return {
    async upsertFromGoogle(profile, adminEmails) {
      const email = profile.email.toLowerCase();
      try {
        const { rows } = await pool.query<UserDto>(
          `insert into users (google_sub, email, name, avatar_url, role)
           values ($1, $2, $3, $4, case when $5::boolean then 'admin' else 'student' end)
           on conflict (google_sub) do update set
             email = excluded.email,
             name = excluded.name,
             avatar_url = excluded.avatar_url,
             role = case when $5::boolean then 'admin' else users.role end
           returning ${columns}`,
          [profile.sub, email, profile.name, profile.picture ?? null, adminEmails.has(email)],
        );
        return rows[0]!;
      } catch (error) {
        // Never merge a new Google account into an old row: that would be account takeover.
        if (isEmailConflict(error)) throw new EmailInUseError();
        throw error;
      }
    },

    async findById(id) {
      const { rows } = await pool.query<UserDto>(`select ${columns} from users where id = $1`, [id]);
      return rows[0] ?? null;
    },

    async list({ role, q }) {
      const pattern = q ? `%${escapeLike(q)}%` : null;
      const { rows } = await pool.query<UserDto>(
        `select ${columns} from users
         where ($1::text is null or role = $1)
           and ($2::text is null or name ilike $2 escape '\\' or email ilike $2 escape '\\')
         order by created_at, id`,
        [role ?? null, pattern],
      );
      return rows;
    },

    async update(id, patch) {
      const { rows } = await pool.query<UserDto>(
        `update users set
           role = coalesce($2, role),
           active = coalesce($3, active)
         where id = $1
         returning ${columns}`,
        [id, patch.role ?? null, patch.active ?? null],
      );
      return rows[0] ?? null;
    },
  };
}
