import type { Pool } from '../db/pool';

export interface AttemptStore {
  insert(input: { userId: string; topicId: string; answers: number[]; score: number; total: number }): Promise<void>;
  /** Highest score per topic; topics the user has not attempted are absent. */
  bestScores(userId: string, topicIds: string[]): Promise<Map<string, number>>;
}

export function createAttemptStore(pool: Pool): AttemptStore {
  return {
    async insert({ userId, topicId, answers, score, total }) {
      await pool.query(
        'insert into quiz_attempts (user_id, topic_id, answers, score, total) values ($1, $2, $3, $4, $5)',
        [userId, topicId, JSON.stringify(answers), score, total],
      );
    },

    async bestScores(userId, topicIds) {
      if (topicIds.length === 0) return new Map();
      const { rows } = await pool.query<{ topicId: string; best: number }>(
        `select topic_id as "topicId", max(score)::int as best from quiz_attempts
         where user_id = $1 and topic_id = any($2::uuid[]) group by topic_id`,
        [userId, topicIds],
      );
      return new Map(rows.map((row) => [row.topicId, row.best]));
    },
  };
}
