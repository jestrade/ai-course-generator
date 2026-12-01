import {
  canTransition,
  type CategoryDto,
  type ChatMessageDto,
  type ContentLanguage,
  type CourseStatus,
  type Level,
  type TopicProposal,
} from '@coursegen/shared';
import { isUuid } from '../db/ids';
import type { Pool } from '../db/pool';
import { withTransaction } from '../db/transaction';

/** A chat update older than this is treated as abandoned (for example after a crash). */
export const PROPOSAL_STALE_MS = 10 * 60 * 1000;

export interface CourseRow {
  id: string;
  creatorId: string;
  idea: string;
  title: string | null;
  level: Level;
  language: ContentLanguage | null;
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
  /** Marks the start of a new generation run (used to detect stalled runs). */
  generationStartedAt?: Date;
}

/** The update slot a chat request holds: the course as of taking it, and the token that proves ownership. */
export interface ProposalSlot {
  course: CourseRow;
  token: Date;
}

export const STALLED_MESSAGE = 'Generation stopped unexpectedly. Please retry.';

export interface CourseStore {
  createDraft(input: {
    creatorId: string;
    idea: string;
    level: Level;
    /** Omitted for courses without a chosen language. */
    language?: ContentLanguage | null;
    categoryId: string;
    title: string;
    draftTopics: TopicProposal[];
    assistantReply: string;
  }): Promise<string>;
  findForCreator(courseId: string, creatorId: string): Promise<CourseRow | null>;
  listForCreator(creatorId: string): Promise<CourseRow[]>;
  messages(courseId: string): Promise<ChatMessageDto[]>;
  /** Takes the course's update slot (null when it is a non-draft or another update holds it). */
  beginProposal(courseId: string, now: Date): Promise<ProposalSlot | null>;
  /**
   * Releases the slot, storing `result` if given. Writes nothing and returns false when the
   * slot was taken over by a newer request (token mismatch) or the course left `draft`.
   */
  finishProposal(courseId: string, token: Date, result: ProposalResult | null): Promise<boolean>;
  transition(courseId: string, from: CourseStatus[], to: CourseStatus, patch?: TransitionPatch): Promise<boolean>;
  /**
   * Confirm: draft -> generating and one pending topic per draft topic, in one transaction.
   * Returns the topic ids in order, or null when the course is not a draft, a chat update
   * is in flight, or it has fewer than 3 draft topics.
   */
  startGeneration(courseId: string, now: Date): Promise<string[] | null>;
  /** generating -> ready, only once every topic and every quiz row of the course is ready. */
  completeIfAllTopicsReady(courseId: string): Promise<boolean>;
  /**
   * Fails `generating` courses with no progress (run start or any topic or quiz change) for `stallMs`:
   * their pending topics and quizzes become failed so the creator can retry. Returns how many it failed.
   */
  failStalledGenerations(now: Date, stallMs: number): Promise<number>;
}

export const MIN_TOPICS_TO_CONFIRM = 3;

const selectCourse = `
  select c.id, c.creator_id as "creatorId", c.idea, c.title, c.level, c.language, c.status,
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
          `insert into courses (creator_id, idea, level, language, category_id, title, draft_topics)
           values ($1, $2, $3, $4, $5, $6, $7) returning id`,
          [
            input.creatorId,
            input.idea,
            input.level,
            input.language ?? null,
            input.categoryId,
            input.title,
            JSON.stringify(input.draftTopics),
          ],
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
      if (!isUuid(courseId)) return null;
      const { rowCount } = await pool.query(
        `update courses set proposing_since = $2
         where id = $1 and status = 'draft'
           and (proposing_since is null or proposing_since < $3)`,
        [courseId, now, new Date(now.getTime() - PROPOSAL_STALE_MS)],
      );
      if (rowCount !== 1) return null;
      // Read after taking the slot: nobody else can change the outline while we hold it.
      const { rows } = await pool.query<CourseRow>(`${selectCourse} where c.id = $1`, [courseId]);
      return { course: rows[0]!, token: now };
    },

    async finishProposal(courseId, token, result) {
      const owned = `id = $1 and proposing_since = $2 and status = 'draft'`;
      if (!result) {
        const { rowCount } = await pool.query(`update courses set proposing_since = null where ${owned}`, [
          courseId,
          token,
        ]);
        return rowCount === 1;
      }
      return withTransaction(pool, async (client) => {
        const { rowCount } = await client.query(
          `update courses set title = $3, draft_topics = $4, proposing_since = null where ${owned}`,
          [courseId, token, result.title, JSON.stringify(result.draftTopics)],
        );
        if (rowCount !== 1) return false;
        await client.query(`insert into chat_messages (course_id, role, content) values ($1, 'user', $2)`, [
          courseId,
          result.userMessage,
        ]);
        await client.query(`insert into chat_messages (course_id, role, content) values ($1, 'assistant', $2)`, [
          courseId,
          result.reply,
        ]);
        return true;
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
           published_at = case when $6::boolean then $7::timestamptz else published_at end,
           generation_started_at = coalesce($9::timestamptz, generation_started_at)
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
          patch.generationStartedAt ?? null,
        ],
      );
      return rowCount === 1;
    },

    startGeneration(courseId, now) {
      return withTransaction(pool, async (client) => {
        const { rows } = await client.query<{ draftTopics: TopicProposal[] }>(
          `update courses set status = 'generating', proposing_since = null, generation_started_at = $4
           where id = $1 and status = 'draft'
             and (proposing_since is null or proposing_since < $2)
             and jsonb_array_length(draft_topics) >= $3
           returning draft_topics as "draftTopics"`,
          [courseId, new Date(now.getTime() - PROPOSAL_STALE_MS), MIN_TOPICS_TO_CONFIRM, now],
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
        await client.query('insert into topic_quizzes (topic_id) select unnest($1::uuid[])', [ids]);
        return ids;
      });
    },

    async completeIfAllTopicsReady(courseId) {
      const { rowCount } = await pool.query(
        `update courses set status = 'ready'
         where id = $1 and status = 'generating'
           and not exists (select 1 from topics t where t.course_id = $1 and t.status <> 'ready')
           and not exists (
             select 1 from topic_quizzes q join topics t on t.id = q.topic_id
             where t.course_id = $1 and q.status <> 'ready'
           )`,
        [courseId],
      );
      return rowCount === 1;
    },

    failStalledGenerations(now, stallMs) {
      return withTransaction(pool, async (client) => {
        const { rows } = await client.query<{ id: string }>(
          `update courses c set status = 'failed', error = $2
           where c.status = 'generating'
             and greatest(
                   coalesce(c.generation_started_at, c.created_at),
                   (select max(t.updated_at) from topics t where t.course_id = c.id),
                   (select max(q.updated_at) from topic_quizzes q join topics t on t.id = q.topic_id where t.course_id = c.id)
                 ) < $1
           returning c.id`,
          [new Date(now.getTime() - stallMs), STALLED_MESSAGE],
        );
        if (rows.length === 0) return 0;
        await client.query(
          `update topics set status = 'failed', updated_at = clock_timestamp()
           where course_id = any($1::uuid[]) and status = 'pending'`,
          [rows.map((row) => row.id)],
        );
        await client.query(
          `update topic_quizzes set status = 'failed', updated_at = clock_timestamp()
           where status = 'pending' and topic_id in (select id from topics where course_id = any($1::uuid[]))`,
          [rows.map((row) => row.id)],
        );
        return rows.length;
      });
    },
  };
}
