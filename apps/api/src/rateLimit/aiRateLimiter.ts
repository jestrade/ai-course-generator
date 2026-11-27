import type { Pool } from '../db/pool';
import { withTransaction } from '../db/transaction';

/** The creator used up their AI requests for this hour. */
export class AiRateLimitedError extends Error {
  constructor() {
    super('AI request limit reached for this hour');
    this.name = 'AiRateLimitedError';
  }
}

export interface AiRateLimiter {
  /** Records one AI request for the user, or throws AiRateLimitedError when over the limit. */
  consume(userId: string): Promise<void>;
}

const HOUR_MS = 60 * 60 * 1000;

export function createAiRateLimiter(
  pool: Pool,
  opts: { perHour: number; now?: () => Date },
): AiRateLimiter {
  const now = opts.now ?? (() => new Date());

  return {
    consume: (userId) =>
      withTransaction(pool, async (client) => {
        // Serializes this user's requests so two parallel calls cannot both take the last slot.
        await client.query('select pg_advisory_xact_lock(hashtext($1))', [userId]);
        const at = now();
        const { rows } = await client.query<{ used: number }>(
          'select count(*)::int as used from ai_requests where user_id = $1 and created_at > $2',
          [userId, new Date(at.getTime() - HOUR_MS)],
        );
        if (rows[0]!.used >= opts.perHour) throw new AiRateLimitedError();
        await client.query('insert into ai_requests (user_id, created_at) values ($1, $2)', [userId, at]);
      }),
  };
}
