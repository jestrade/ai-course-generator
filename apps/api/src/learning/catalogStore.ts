import type { CategoryDto, ContentLanguage, Level, Section } from '@coursegen/shared';
import { isUuid } from '../db/ids';
import type { Pool } from '../db/pool';

export interface PublishedCourse {
  id: string;
  title: string;
  level: Level;
  language: ContentLanguage | null;
  category: CategoryDto;
  topicCount: number;
  publishedAt: Date;
}

export interface CatalogRow extends PublishedCourse {
  /** Topics of this course the asking user completed. */
  completedTopics: number;
}

export interface PublishedTopic {
  id: string;
  position: number;
  title: string;
  summary: string;
  sections: Section[];
  /** A ready quiz exists for this topic. */
  hasQuiz: boolean;
}

export interface CatalogStore {
  listPublished(filter: { level?: Level; categoryId?: string }, userId: string): Promise<CatalogRow[]>;
  findPublished(courseId: string): Promise<{ course: PublishedCourse; topics: PublishedTopic[] } | null>;
  findPublishedTopic(topicId: string): Promise<{
    courseId: string;
    courseTitle: string;
    topic: PublishedTopic;
    previousTopicId: string | null;
    nextTopicId: string | null;
  } | null>;
}

const courseColumns = `
  c.id, c.title, c.level, c.language, c.published_at as "publishedAt",
  json_build_object('id', k.id, 'name', k.name, 'icon', k.icon) as category,
  (select count(*)::int from topics t where t.course_id = c.id) as "topicCount"`;

/** Learners only ever see published courses; every query below filters on it. */
export function createCatalogStore(pool: Pool): CatalogStore {
  return {
    async listPublished({ level, categoryId }, userId) {
      const { rows } = await pool.query<CatalogRow>(
        `select ${courseColumns},
                (select count(*)::int from topic_progress p join topics t on t.id = p.topic_id
                 where t.course_id = c.id and p.user_id = $1 and p.completed_at is not null)
                  as "completedTopics"
         from courses c join categories k on k.id = c.category_id
         where c.status = 'published'
           and ($2::text is null or c.level = $2)
           and ($3::uuid is null or c.category_id = $3)
         order by c.published_at desc, c.id`,
        [userId, level ?? null, categoryId ?? null],
      );
      return rows;
    },

    async findPublished(courseId) {
      if (!isUuid(courseId)) return null;
      const { rows } = await pool.query<PublishedCourse>(
        `select ${courseColumns} from courses c join categories k on k.id = c.category_id
         where c.id = $1 and c.status = 'published'`,
        [courseId],
      );
      const course = rows[0];
      if (!course) return null;
      const topics = await pool.query<PublishedTopic>(
        `select t.id, t.position, t.title, t.summary, t.sections,
                exists (select 1 from topic_quizzes q where q.topic_id = t.id and q.status = 'ready') as "hasQuiz"
         from topics t where t.course_id = $1 order by t.position`,
        [courseId],
      );
      return { course, topics: topics.rows };
    },

    async findPublishedTopic(topicId) {
      if (!isUuid(topicId)) return null;
      const { rows } = await pool.query<
        PublishedTopic & { courseId: string; courseTitle: string; previousTopicId: string | null; nextTopicId: string | null }
      >(
        `select t.id, t.position, t.title, t.summary, t.sections,
                exists (select 1 from topic_quizzes q where q.topic_id = t.id and q.status = 'ready') as "hasQuiz",
                c.id as "courseId", c.title as "courseTitle",
                (select o.id from topics o where o.course_id = c.id and o.position = t.position - 1) as "previousTopicId",
                (select o.id from topics o where o.course_id = c.id and o.position = t.position + 1) as "nextTopicId"
         from topics t join courses c on c.id = t.course_id
         where t.id = $1 and c.status = 'published'`,
        [topicId],
      );
      const row = rows[0];
      if (!row) return null;
      const { courseId, courseTitle, previousTopicId, nextTopicId, ...topic } = row;
      return { courseId, courseTitle, topic, previousTopicId, nextTopicId };
    },
  };
}
