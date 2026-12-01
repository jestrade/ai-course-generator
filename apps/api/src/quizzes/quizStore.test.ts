import type { QuizQuestion } from '@coursegen/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createCategoryStore } from '../courses/categoryStore';
import { createCourseStore } from '../courses/courseStore';
import { createTopicStore } from '../courses/topicStore';
import { withTestDb } from '../db/testDb';
import { createUserStore } from '../db/users';
import { createQuizStore } from './quizStore';

const db = await withTestDb();
const users = createUserStore(db.pool);
const categories = createCategoryStore(db.pool);
const courses = createCourseStore(db.pool);
const topics = createTopicStore(db.pool);
const quizzes = createQuizStore(db.pool);

beforeEach(() => db.reset());
afterAll(() => db.close());

const sections = [{ type: 'text' as const, text: 'Paragraph' }];
const questions: QuizQuestion[] = [
  { kind: 'true_false', prompt: 'Is it?', options: ['True', 'False'], correctIndex: 0, explanation: 'Yes.' },
  { kind: 'multiple_choice', prompt: 'Which?', options: ['A', 'B', 'C', 'D'], correctIndex: 2, explanation: 'C.' },
];

async function generatingCourse() {
  const me = await users.upsertFromGoogle({ sub: 'q', email: 'q@x.com', emailVerified: true, name: 'Q' }, new Set());
  const [category] = await categories.list();
  const courseId = await courses.createDraft({
    creatorId: me.id,
    idea: 'Idea',
    level: 'beginner',
    categoryId: category!.id,
    title: 'Course',
    draftTopics: [
      { title: 'One', summary: 'a' },
      { title: 'Two', summary: 'b' },
      { title: 'Three', summary: 'c' },
    ],
    assistantReply: 'Hi',
  });
  const topicIds = (await courses.startGeneration(courseId, new Date()))!;
  return { courseId, topicIds };
}

describe('quiz store', () => {
  it('startGeneration creates a pending quiz per topic', async () => {
    const { topicIds } = await generatingCourse();
    for (const id of topicIds) {
      expect(await quizzes.findForJob(id)).toMatchObject({ quizStatus: 'pending', lessonStatus: 'pending' });
    }
    const { rows } = await db.pool.query('select * from topic_quizzes');
    expect(rows).toHaveLength(3);
  });

  it('markReady stores questions only when pending', async () => {
    const { topicIds } = await generatingCourse();
    expect(await quizzes.markReady(topicIds[0]!, questions)).toBe(true);
    expect(await quizzes.markReady(topicIds[0]!, [])).toBe(false);
    expect(await quizzes.readyQuestions(topicIds[0]!)).toEqual(questions);
  });

  it('markFailed only moves pending', async () => {
    const { topicIds } = await generatingCourse();
    await quizzes.markReady(topicIds[0]!, questions);
    expect(await quizzes.markFailed(topicIds[0]!)).toBe(false);
    expect(await quizzes.markFailed(topicIds[1]!)).toBe(true);
    expect(await quizzes.markFailed(topicIds[1]!)).toBe(false);
  });

  it('resetForRetry moves failed and pending quizzes to pending and returns only topics with a ready lesson', async () => {
    const { courseId, topicIds } = await generatingCourse();
    await topics.markReady(topicIds[0]!, sections);
    await topics.markReady(topicIds[2]!, sections);
    await quizzes.markReady(topicIds[0]!, questions);
    await quizzes.markFailed(topicIds[2]!);

    expect(await quizzes.resetForRetry(courseId)).toEqual([topicIds[2]!]);
    expect((await quizzes.findForJob(topicIds[0]!))?.quizStatus).toBe('ready');
    expect((await quizzes.findForJob(topicIds[1]!))?.quizStatus).toBe('pending');
    expect((await quizzes.findForJob(topicIds[2]!))?.quizStatus).toBe('pending');
  });

  it('findForJob returns null for a topic without a quiz row', async () => {
    const { topicIds } = await generatingCourse();
    await db.pool.query('delete from topic_quizzes where topic_id = $1', [topicIds[0]]);
    expect(await quizzes.findForJob(topicIds[0]!)).toBeNull();
  });

  it('findForJob returns what the quiz prompt needs', async () => {
    const { courseId, topicIds } = await generatingCourse();
    await topics.markReady(topicIds[1]!, sections);
    expect(await quizzes.findForJob(topicIds[1]!)).toEqual({
      quizStatus: 'pending',
      lessonStatus: 'ready',
      sections,
      topicTitle: 'Two',
      courseId,
      courseStatus: 'generating',
      generation: 0,
      courseTitle: 'Course',
      level: 'beginner',
      categoryName: expect.any(String),
      language: null,
    });
  });

  it('readyQuestions is null while pending', async () => {
    const { topicIds } = await generatingCourse();
    expect(await quizzes.readyQuestions(topicIds[0]!)).toBeNull();
  });
});
