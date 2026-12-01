import type { ContentLanguage, CourseStatus, Level, Section, TopicDto } from '@coursegen/shared';
import { isUuid } from '../db/ids';
import type { Pool } from '../db/pool';
import { withTransaction } from '../db/transaction';
import type { TopicOutline } from '../ai/prompts/topicOutline.v1';

export interface TopicWithCourse {
  /** `outline` and `parts` are the lesson written so far: the plan, then each finished part's sections in order. */
  topic: TopicDto & { courseId: string; outline: TopicOutline | null; parts: Section[][] };
  /** `generation` is the course's retry count: jobs from an earlier run carry an older number. */
  course: { id: string; status: CourseStatus; generation: number; title: string | null; level: Level; language: ContentLanguage | null; categoryName: string };
  allTopicTitles: string[];
}

export interface TopicStore {
  listForCourse(courseId: string): Promise<TopicDto[]>;
  findWithCourse(topicId: string): Promise<TopicWithCourse | null>;
  /** Stores the lesson outline. False if the topic is not pending or already has one (the first outline wins). */
  saveOutline(topicId: string, outline: TopicOutline): Promise<boolean>;
  /**
   * Appends part `partIndex`. False unless the topic is pending and exactly `partIndex` parts are stored,
   * so overlapping jobs never store a part twice or out of order.
   */
  savePart(topicId: string, partIndex: number, sections: Section[]): Promise<boolean>;
  /** pending -> ready with its content. False if the topic was not pending (already done, or failed). */
  markReady(topicId: string, sections: Section[]): Promise<boolean>;
  /** pending -> failed. */
  markFailed(topicId: string): Promise<boolean>;
  /** failed -> pending for a retry; returns every topic of the course that still needs content. */
  resetForRetry(courseId: string): Promise<string[]>;
}

const topicColumns = 't.id, t.position, t.title, t.summary, t.status, t.sections';

// The stored outline is `{ parts: [...], needsCode }`; progress is parts written over parts planned.
const lessonPartsColumn = `case when t.outline is null then null
       else json_build_object('done', jsonb_array_length(t.parts), 'total', jsonb_array_length(t.outline->'parts')) end
       as "lessonParts"`;

export function createTopicStore(pool: Pool): TopicStore {
  return {
    async listForCourse(courseId) {
      const { rows } = await pool.query<Omit<TopicDto, 'quiz'> & { quiz: TopicDto['quiz'] }>(
        `select ${topicColumns}, ${lessonPartsColumn},
                case when q.topic_id is null then null
                     else json_build_object('status', q.status, 'questions', q.questions) end as quiz
         from topics t
         left join topic_quizzes q on q.topic_id = t.id
         where t.course_id = $1 order by t.position`,
        [courseId],
      );
      return rows;
    },

    async findWithCourse(topicId) {
      if (!isUuid(topicId)) return null;
      const { rows } = await pool.query<
        Omit<TopicDto, 'quiz'> & {
          courseId: string;
          courseStatus: CourseStatus;
          generation: number;
          courseTitle: string | null;
          level: Level;
          language: ContentLanguage | null;
          categoryName: string;
          allTopicTitles: string[];
          outline: TopicOutline | null;
          parts: Section[][];
        }
      >(
        `select ${topicColumns}, t.outline, t.parts, t.course_id as "courseId",
                c.status as "courseStatus", c.retry_count as "generation", c.title as "courseTitle", c.level, c.language, k.name as "categoryName",
                (select array_agg(o.title order by o.position) from topics o where o.course_id = c.id)
                  as "allTopicTitles"
         from topics t
         join courses c on c.id = t.course_id
         join categories k on k.id = c.category_id
         where t.id = $1`,
        [topicId],
      );
      const row = rows[0];
      if (!row) return null;
      return {
        topic: {
          id: row.id,
          courseId: row.courseId,
          position: row.position,
          title: row.title,
          summary: row.summary,
          status: row.status,
          sections: row.sections,
          quiz: null,
          lessonParts: null,
          outline: row.outline,
          parts: row.parts,
        },
        course: {
          id: row.courseId,
          status: row.courseStatus,
          generation: row.generation,
          title: row.courseTitle,
          level: row.level,
          language: row.language,
          categoryName: row.categoryName,
        },
        allTopicTitles: row.allTopicTitles,
      };
    },

    async saveOutline(topicId, outline) {
      const { rowCount } = await pool.query(
        `update topics set outline = $2, updated_at = clock_timestamp() where id = $1 and status = 'pending' and outline is null`,
        [topicId, JSON.stringify(outline)],
      );
      return rowCount === 1;
    },

    async savePart(topicId, partIndex, sections) {
      // jsonb_build_array wraps the part, so `||` appends it as one element instead of splicing its sections.
      const { rowCount } = await pool.query(
        `update topics set parts = parts || jsonb_build_array($3::jsonb), updated_at = clock_timestamp()
         where id = $1 and status = 'pending' and jsonb_array_length(parts) = $2`,
        [topicId, partIndex, JSON.stringify(sections)],
      );
      return rowCount === 1;
    },

    async markReady(topicId, sections) {
      const { rowCount } = await pool.query(
        `update topics set status = 'ready', sections = $2, updated_at = clock_timestamp() where id = $1 and status = 'pending'`,
        [topicId, JSON.stringify(sections)],
      );
      return rowCount === 1;
    },

    async markFailed(topicId) {
      const { rowCount } = await pool.query(
        `update topics set status = 'failed', updated_at = clock_timestamp() where id = $1 and status = 'pending'`,
        [topicId],
      );
      return rowCount === 1;
    },

    resetForRetry(courseId) {
      return withTransaction(pool, async (client) => {
        await client.query(`update topics set status = 'pending', updated_at = clock_timestamp() where course_id = $1 and status = 'failed'`, [
          courseId,
        ]);
        const { rows } = await client.query<{ id: string }>(
          `select id from topics where course_id = $1 and status = 'pending' order by position`,
          [courseId],
        );
        return rows.map((row) => row.id);
      });
    },
  };
}
