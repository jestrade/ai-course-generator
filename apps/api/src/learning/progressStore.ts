import type { Pool } from '../db/pool';
import { withTransaction } from '../db/transaction';

export interface TopicProgress {
  lastSectionIndex: number;
  completed: boolean;
}

export interface CompletionOutcome {
  /** True only for the call that actually completed the topic. */
  newlyCompleted: boolean;
  /** True only when this completion finished every topic of the course. */
  courseCompleted: boolean;
  starsEarned: number;
}

export interface ProgressStore {
  forCourse(userId: string, courseId: string): Promise<Map<string, TopicProgress>>;
  /** Stores the furthest section reached; a lower index never moves it back. Returns the stored index. */
  saveReached(userId: string, topicId: string, index: number): Promise<number>;
  /**
   * Completes a topic that was read, and awards its stars, in one transaction.
   * Star events are unique per (user, reason, ref), so repeats and parallel calls earn nothing.
   */
  complete(input: {
    userId: string;
    topicId: string;
    courseId: string;
    topicStars: number;
    courseStars: number;
  }): Promise<CompletionOutcome>;
}

export function createProgressStore(pool: Pool): ProgressStore {
  return {
    async forCourse(userId, courseId) {
      const { rows } = await pool.query<{ topicId: string; lastSectionIndex: number; completed: boolean }>(
        `select p.topic_id as "topicId", p.last_section_index as "lastSectionIndex",
                p.completed_at is not null as completed
         from topic_progress p
         join topics t on t.id = p.topic_id
         where p.user_id = $1 and t.course_id = $2`,
        [userId, courseId],
      );
      return new Map(rows.map((row) => [row.topicId, { lastSectionIndex: row.lastSectionIndex, completed: row.completed }]));
    },

    async saveReached(userId, topicId, index) {
      const { rows } = await pool.query<{ lastSectionIndex: number }>(
        `insert into topic_progress (user_id, topic_id, last_section_index) values ($1, $2, $3)
         on conflict (user_id, topic_id) do update set
           last_section_index = greatest(topic_progress.last_section_index, excluded.last_section_index),
           updated_at = clock_timestamp()
         returning last_section_index as "lastSectionIndex"`,
        [userId, topicId, index],
      );
      return rows[0]!.lastSectionIndex;
    },

    complete({ userId, topicId, courseId, topicStars, courseStars }) {
      return withTransaction(pool, async (client) => {
        // The row lock makes parallel calls queue here; only the first sees completed_at null.
        const marked = await client.query(
          `update topic_progress set completed_at = clock_timestamp(), updated_at = clock_timestamp()
           where user_id = $1 and topic_id = $2 and completed_at is null`,
          [userId, topicId],
        );
        if (marked.rowCount !== 1) return { newlyCompleted: false, courseCompleted: false, starsEarned: 0 };

        const award = async (reason: 'topic_completed' | 'course_completed', refId: string, amount: number) => {
          const { rows } = await client.query<{ amount: number }>(
            `insert into star_events (user_id, reason, ref_id, amount) values ($1, $2, $3, $4)
             on conflict (user_id, reason, ref_id) do nothing returning amount`,
            [userId, reason, refId, amount],
          );
          return rows[0]?.amount ?? 0;
        };

        let starsEarned = await award('topic_completed', topicId, topicStars);
        const { rows } = await client.query<{ allDone: boolean }>(
          `select bool_and(p.completed_at is not null) as "allDone"
           from topics t
           left join topic_progress p on p.topic_id = t.id and p.user_id = $1
           where t.course_id = $2`,
          [userId, courseId],
        );
        const courseCompleted = rows[0]?.allDone === true;
        if (courseCompleted) starsEarned += await award('course_completed', courseId, courseStars);
        return { newlyCompleted: true, courseCompleted, starsEarned };
      });
    },
  };
}
