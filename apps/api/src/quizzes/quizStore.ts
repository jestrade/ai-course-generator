import type { ContentLanguage, CourseStatus, Level, QuizQuestion, QuizStatus, Section, TopicStatus } from '@coursegen/shared';
import { isUuid } from '../db/ids';
import type { Pool } from '../db/pool';
import { withTransaction } from '../db/transaction';

export interface QuizJobContext {
  quizStatus: QuizStatus;
  lessonStatus: TopicStatus;
  sections: Section[];
  topicTitle: string;
  courseId: string;
  courseStatus: CourseStatus;
  /** The course's retry count: jobs from an earlier run carry an older number. */
  generation: number;
  courseTitle: string | null;
  level: Level;
  /** Null for a course made before languages existed. */
  language: ContentLanguage | null;
  categoryName: string;
}

export interface QuizStore {
  /** What a quiz job needs; null when the topic has no quiz row (older courses). */
  findForJob(topicId: string): Promise<QuizJobContext | null>;
  /** pending -> ready with its questions. False if the quiz was not pending. */
  markReady(topicId: string, questions: QuizQuestion[]): Promise<boolean>;
  /** pending -> failed. */
  markFailed(topicId: string): Promise<boolean>;
  /**
   * Every non-ready quiz of the course goes back to pending. Returns the topics whose lesson is
   * ready (their quiz job can run now), in order; the others are enqueued when their lesson lands.
   */
  resetForRetry(courseId: string): Promise<string[]>;
  /** The questions of a ready quiz, null otherwise. */
  readyQuestions(topicId: string): Promise<QuizQuestion[] | null>;
}

export function createQuizStore(pool: Pool): QuizStore {
  return {
    async findForJob(topicId) {
      if (!isUuid(topicId)) return null;
      const { rows } = await pool.query<QuizJobContext>(
        `select q.status as "quizStatus", t.status as "lessonStatus", t.sections,
                t.title as "topicTitle", t.course_id as "courseId", c.status as "courseStatus",
                c.retry_count as "generation", c.title as "courseTitle", c.level, c.language, k.name as "categoryName"
         from topic_quizzes q
         join topics t on t.id = q.topic_id
         join courses c on c.id = t.course_id
         join categories k on k.id = c.category_id
         where q.topic_id = $1`,
        [topicId],
      );
      return rows[0] ?? null;
    },

    async markReady(topicId, questions) {
      const { rowCount } = await pool.query(
        `update topic_quizzes set status = 'ready', questions = $2, updated_at = clock_timestamp()
         where topic_id = $1 and status = 'pending'`,
        [topicId, JSON.stringify(questions)],
      );
      return rowCount === 1;
    },

    async markFailed(topicId) {
      const { rowCount } = await pool.query(
        `update topic_quizzes set status = 'failed', updated_at = clock_timestamp()
         where topic_id = $1 and status = 'pending'`,
        [topicId],
      );
      return rowCount === 1;
    },

    resetForRetry(courseId) {
      return withTransaction(pool, async (client) => {
        await client.query(
          `update topic_quizzes set status = 'pending', updated_at = clock_timestamp()
           where status = 'failed' and topic_id in (select id from topics where course_id = $1)`,
          [courseId],
        );
        const { rows } = await client.query<{ id: string }>(
          `select t.id from topics t
           join topic_quizzes q on q.topic_id = t.id
           where t.course_id = $1 and q.status = 'pending' and t.status = 'ready'
           order by t.position`,
          [courseId],
        );
        return rows.map((row) => row.id);
      });
    },

    async readyQuestions(topicId) {
      if (!isUuid(topicId)) return null;
      const { rows } = await pool.query<{ questions: QuizQuestion[] }>(
        `select questions from topic_quizzes where topic_id = $1 and status = 'ready'`,
        [topicId],
      );
      return rows[0]?.questions ?? null;
    },
  };
}
