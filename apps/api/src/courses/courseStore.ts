import {
  canTransition,
  type CategoryDto,
  type ChatMessageDto,
  type CourseStatus,
  type Level,
  type TopicProposal,
} from '@coursegen/shared';
import { isUuid } from '../db/ids';
import type { Pool } from '../db/pool';
import { withTransaction } from '../db/transaction';

/** A chat update older than this is treated as abandoned (for example after a crash). */
export const PROPOSAL_STALE_MS = 5 * 60 * 1000;

export interface CourseRow {
  id: string;
  creatorId: string;
  idea: string;
  title: string | null;
  level: Level;
  category: CategoryDto;
  status: CourseStatus;
  draftTopics: TopicProposal[];
  proposingSince: Date | null;
  error: string | null;
  retryCount: number;
  createdAt: Date;
  publishedAt: Date | null;
  topicCount: number;
}

export interface ProposalResult {
  userMessage: string;
  reply: string;
  title: string;
  draftTopics: TopicProposal[];
}

export interface TransitionPatch {
  error?: string | null;
  incrementRetry?: boolean;
  publishedAt?: Date | null;
}

export interface CourseStore {
  createDraft(input: {
    creatorId: string;
    idea: string;
    level: Level;
    categoryId: string;
    title: string;
    draftTopics: TopicProposal[];
    assistantReply: string;
  }): Promise<string>;
  findForCreator(courseId: string, creatorId: string): Promise<CourseRow | null>;
  listForCreator(creatorId: string): Promise<CourseRow[]>;
  messages(courseId: string): Promise<ChatMessageDto[]>;
  beginProposal(courseId: string, now: Date): Promise<boolean>;
  finishProposal(courseId: string, result: ProposalResult | null): Promise<void>;
  transition(courseId: string, from: CourseStatus[], to: CourseStatus, patch?: TransitionPatch): Promise<boolean>;
  /**
   * Confirm: draft -> generating and one pending topic per draft topic, in one transaction.
   * Returns the topic ids in order, or null when the course is not a draft, a chat update
   * is in flight, or it has fewer than 3 draft topics.
   */
  startGeneration(courseId: string, now: Date): Promise<string[] | null>;
  /** generating -> ready, only once every topic of the course is ready. */
  completeIfAllTopicsReady(courseId: string): Promise<boolean>;
}

export const MIN_TOPICS_TO_CONFIRM = 3;

const selectCourse = `
  select c.id, c.creator_id as "creatorId", c.idea, c.title, c.level, c.status,
         c.draft_topics as "draftTopics", c.proposing_since as "proposingSince", c.error,
         c.retry_count as "retryCount", c.created_at as "createdAt", c.published_at as "publishedAt",
         json_build_object('id', k.id, 'name', k.name, 'icon', k.icon) as category,
         (select count(*)::int from topics t where t.course_id = c.id) as "topicCount"
  from courses c
  join categories k on k.id = c.category_id`;

export function createCourseStore(pool: Pool): CourseStore {
  return {
    createDraft(input) {
      return withTransaction(pool, async (client) => {
        const { rows } = await client.query<{ id: string }>(
          `insert into courses (creator_id, idea, level, category_id, title, draft_topics)
           values ($1, $2, $3, $4, $5, $6) returning id`,
          [input.creatorId, input.idea, input.level, input.categoryId, input.title, JSON.stringify(input.draftTopics)],
        );
        const id = rows[0]!.id;
        await client.query(`insert into chat_messages (course_id, role, content) values ($1, 'assistant', $2)`, [
          id,
          input.assistantReply,
        ]);
        return id;
      });
    },

    async findForCreator(courseId, creatorId) {
      if (!isUuid(courseId)) return null;
      const { rows } = await pool.query<CourseRow>(`${selectCourse} where c.id = $1 and c.creator_id = $2`, [
        courseId,
        creatorId,
      ]);
      return rows[0] ?? null;
    },

    async listForCreator(creatorId) {
      const { rows } = await pool.query<CourseRow>(
        `${selectCourse} where c.creator_id = $1 order by c.created_at desc, c.id`,
        [creatorId],
      );
      return rows;
    },

    async messages(courseId) {
      const { rows } = await pool.query<{ id: string; role: 'user' | 'assistant'; content: string; createdAt: Date }>(
        `select id, role, content, created_at as "createdAt"
         from chat_messages where course_id = $1 order by created_at, id`,
        [courseId],
      );
      return rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
    },

    async beginProposal(courseId, now) {
      const { rowCount } = await pool.query(
        `update courses set proposing_since = $2
         where id = $1 and status = 'draft'
           and (proposing_since is null or proposing_since < $3)`,
        [courseId, now, new Date(now.getTime() - PROPOSAL_STALE_MS)],
      );
      return rowCount === 1;
    },

    async finishProposal(courseId, result) {
      if (!result) {
        await pool.query('update courses set proposing_since = null where id = $1', [courseId]);
        return;
      }
      await withTransaction(pool, async (client) => {
        await client.query(`insert into chat_messages (course_id, role, content) values ($1, 'user', $2)`, [
          courseId,
          result.userMessage,
        ]);
        await client.query(`insert into chat_messages (course_id, role, content) values ($1, 'assistant', $2)`, [
          courseId,
          result.reply,
        ]);
        await client.query(
          'update courses set title = $2, draft_topics = $3, proposing_since = null where id = $1',
          [courseId, result.title, JSON.stringify(result.draftTopics)],
        );
      });
    },

    async transition(courseId, from, to, patch = {}) {
      const forbidden = from.filter((status) => !canTransition(status, to));
      if (forbidden.length > 0) {
        throw new Error(`Invalid course transition: ${forbidden.join('|')} -> ${to}`);
      }
      const { rowCount } = await pool.query(
        `update courses set
           status = $2,
           error = case when $3::boolean then $4 else error end,
           retry_count = retry_count + case when $5::boolean then 1 else 0 end,
           published_at = case when $6::boolean then $7::timestamptz else published_at end
         where id = $1 and status = any($8::text[])`,
        [
          courseId,
          to,
          'error' in patch,
          patch.error ?? null,
          patch.incrementRetry ?? false,
          'publishedAt' in patch,
          patch.publishedAt ?? null,
          from,
        ],
      );
      return rowCount === 1;
    },

    startGeneration(courseId, now) {
      return withTransaction(pool, async (client) => {
        const { rows } = await client.query<{ draftTopics: TopicProposal[] }>(
          `update courses set status = 'generating', proposing_since = null
           where id = $1 and status = 'draft'
             and (proposing_since is null or proposing_since < $2)
             and jsonb_array_length(draft_topics) >= $3
           returning draft_topics as "draftTopics"`,
          [courseId, new Date(now.getTime() - PROPOSAL_STALE_MS), MIN_TOPICS_TO_CONFIRM],
        );
        const draft = rows[0];
        if (!draft) return null;
        const ids: string[] = [];
        for (const [index, topic] of draft.draftTopics.entries()) {
          const inserted = await client.query<{ id: string }>(
            'insert into topics (course_id, position, title, summary) values ($1, $2, $3, $4) returning id',
            [courseId, index + 1, topic.title, topic.summary],
          );
          ids.push(inserted.rows[0]!.id);
        }
        return ids;
      });
    },

    async completeIfAllTopicsReady(courseId) {
      const { rowCount } = await pool.query(
        `update courses set status = 'ready'
         where id = $1 and status = 'generating'
           and not exists (select 1 from topics t where t.course_id = $1 and t.status <> 'ready')`,
        [courseId],
      );
      return rowCount === 1;
    },
  };
}
