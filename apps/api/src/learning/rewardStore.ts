import type { Pool } from '../db/pool';

export interface RewardTotals {
  stars: number;
  /** Counted from course-completion star events, so a course stays completed after it is unpublished. */
  completedCourses: number;
}

export interface RewardStore {
  totals(userId: string): Promise<RewardTotals>;
}

export function createRewardStore(pool: Pool): RewardStore {
  return {
    async totals(userId) {
      const { rows } = await pool.query<RewardTotals>(
        `select coalesce(sum(amount), 0)::int as stars,
                (count(*) filter (where reason = 'course_completed'))::int as "completedCourses"
         from star_events where user_id = $1`,
        [userId],
      );
      return rows[0]!;
    },
  };
}
