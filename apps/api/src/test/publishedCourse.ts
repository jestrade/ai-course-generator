import type { ContentLanguage, CourseStatus, Level, QuizQuestion, Section } from '@coursegen/shared';
import { createCategoryStore } from '../courses/categoryStore';
import { createCourseStore } from '../courses/courseStore';
import { createTopicStore } from '../courses/topicStore';
import type { Pool } from '../db/pool';
import { createUserStore } from '../db/users';
import { createQuizStore } from '../quizzes/quizStore';

export interface CourseFixture {
  courseId: string;
  topicIds: string[];
  creatorId: string;
  categoryId: string;
}

export const sectionsOf = (count: number): Section[] =>
  Array.from({ length: count }, (_, i) => ({ type: 'text' as const, text: `Section ${i + 1}` }));

/**
 * Builds a course through the real creation stores and stops at `status`
 * (default `published`). Topics get `sectionsPerTopic` text sections.
 */
export async function createCourseFixture(
  pool: Pool,
  opts: {
    creatorSub?: string;
    title?: string;
    level?: Level;
    language?: ContentLanguage | null;
    categoryName?: string;
    topicCount?: number;
    sectionsPerTopic?: number;
    status?: CourseStatus;
    publishedAt?: Date;
    /** Gives every topic a ready quiz with these questions; otherwise the topics have no quiz row. */
    withQuizzes?: QuizQuestion[];
  } = {},
): Promise<CourseFixture> {
  const users = createUserStore(pool);
  const categories = createCategoryStore(pool);
  const courses = createCourseStore(pool);
  const topics = createTopicStore(pool);
  const quizzes = createQuizStore(pool);
  const status = opts.status ?? 'published';

  const sub = opts.creatorSub ?? 'fixture-creator';
  const creator = await users.upsertFromGoogle({ sub, email: `${sub}@x.com`, emailVerified: true, name: sub }, new Set());
  await users.update(creator.id, { role: 'creator' });
  const category = (await categories.list()).find((c) => c.name === (opts.categoryName ?? 'Design'))!;
  const topicCount = Math.max(3, opts.topicCount ?? 3);

  const courseId = await courses.createDraft({
    creatorId: creator.id,
    idea: `Idea for ${opts.title ?? 'a course'}`,
    level: opts.level ?? 'beginner',
    language: opts.language ?? null,
    categoryId: category.id,
    title: opts.title ?? 'Fixture course',
    draftTopics: Array.from({ length: topicCount }, (_, i) => ({ title: `Topic ${i + 1}`, summary: `About ${i + 1}` })),
    assistantReply: 'Hi',
  });
  const base = { courseId, creatorId: creator.id, categoryId: category.id };
  if (status === 'draft') return { ...base, topicIds: [] };

  const topicIds = (await courses.startGeneration(courseId, new Date()))!;
  if (status === 'generating') return { ...base, topicIds };
  if (status === 'failed') {
    await courses.transition(courseId, ['generating'], 'failed', { error: 'fixture' });
    return { ...base, topicIds };
  }

  for (const topicId of topicIds) await topics.markReady(topicId, sectionsOf(opts.sectionsPerTopic ?? 3));
  if (opts.withQuizzes) {
    for (const topicId of topicIds) await quizzes.markReady(topicId, opts.withQuizzes);
  } else {
    // startGeneration made pending quizzes; most fixtures model a course without any.
    await pool.query('delete from topic_quizzes where topic_id = any($1::uuid[])', [topicIds]);
  }
  await courses.completeIfAllTopicsReady(courseId);
  if (status === 'ready') return { ...base, topicIds };

  await courses.transition(courseId, ['ready'], 'published', { publishedAt: opts.publishedAt ?? new Date() });
  return { ...base, topicIds };
}

export async function createLearner(pool: Pool, sub = 'learner') {
  return createUserStore(pool).upsertFromGoogle({ sub, email: `${sub}@x.com`, emailVerified: true, name: sub }, new Set());
}
