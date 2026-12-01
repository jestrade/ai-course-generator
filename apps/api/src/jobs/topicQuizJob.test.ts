import type { QuizQuestion } from '@coursegen/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { AiGenerationError } from '../ai/provider';
import { createCourseStore } from '../courses/courseStore';
import { createTopicStore } from '../courses/topicStore';
import { withTestDb } from '../db/testDb';
import { createQuizStore } from '../quizzes/quizStore';
import { createCourseFixture } from '../test/publishedCourse';
import { createScriptedLlm } from '../test/scriptedLlm';
import { TOPICS_FAILED_MESSAGE } from './topicContentJob';
import { createTopicQuizHandler } from './topicQuizJob';

const db = await withTestDb();
const courses = createCourseStore(db.pool);
const topics = createTopicStore(db.pool);
const quizzes = createQuizStore(db.pool);

beforeEach(() => db.reset());
afterAll(() => db.close());

const mc = (n: number): QuizQuestion => ({
  kind: 'multiple_choice',
  prompt: `Question ${n}?`,
  options: ['A', 'B', 'C', 'D'],
  correctIndex: 1,
  explanation: 'Because B.',
});
const tf = (n: number): QuizQuestion => ({
  kind: 'true_false',
  prompt: `Statement ${n}.`,
  options: ['True', 'False'],
  correctIndex: 0,
  explanation: 'It is true.',
});
const questions = [mc(1), mc(2), mc(3), tf(4), tf(5)];

/** A generating course whose lessons are all ready and whose quizzes are pending. */
async function courseWithReadyLessons() {
  const { courseId, topicIds } = await createCourseFixture(db.pool, { status: 'generating' });
  for (const topicId of topicIds) await topics.markReady(topicId, [{ type: 'text', text: 'Lesson text' }]);
  const status = async () =>
    (await db.pool.query('select status from courses where id = $1', [courseId])).rows[0].status as string;
  const quizStatus = async (topicId: string) =>
    (await db.pool.query('select status from topic_quizzes where topic_id = $1', [topicId])).rows[0].status as string;
  return { courseId, topicIds, status, quizStatus };
}

function handlerWith() {
  const llm = createScriptedLlm();
  return { llm, handle: createTopicQuizHandler({ quizzes, courses, llm }) };
}

describe('topic quiz job', () => {
  it('stores the questions and completes the course when it was the last part', async () => {
    const { topicIds, status, quizStatus } = await courseWithReadyLessons();
    const { llm, handle } = handlerWith();
    for (const topicId of topicIds.slice(0, 2)) {
      llm.reply({ questions });
      await handle({ topicId, generation: 0, isLastAttempt: false });
    }
    expect(await status()).toBe('generating');
    llm.reply({ questions });
    await handle({ topicId: topicIds[2]!, generation: 0, isLastAttempt: false });

    expect(await quizStatus(topicIds[2]!)).toBe('ready');
    expect(await quizzes.readyQuestions(topicIds[2]!)).toEqual(questions);
    expect(llm.prompts[0]).toContain('Lesson text');
    expect(await status()).toBe('ready');
  });

  it('passes the course language and category to the prompt', async () => {
    const { courseId, topicIds } = await createCourseFixture(db.pool, {
      status: 'generating',
      language: 'es',
      categoryName: 'Design',
    });
    for (const topicId of topicIds) await topics.markReady(topicId, [{ type: 'text', text: 'Lesson text' }]);
    const { llm, handle } = handlerWith();
    llm.reply({ questions });
    await handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: false });
    expect(courseId).toBeTruthy();
    expect(llm.prompts[0]).toContain('Write everything in Spanish.');
    expect(llm.prompts[0]).toContain('Category: Design');
    expect(llm.prompts[0]).toContain('["Verdadero", "Falso"]');
  });

  it('skips a job from an earlier generation run without writing', async () => {
    const { courseId, topicIds, status, quizStatus } = await courseWithReadyLessons();
    await courses.transition(courseId, ['generating'], 'failed');
    await courses.transition(courseId, ['failed'], 'generating', { incrementRetry: true });
    const { llm, handle } = handlerWith();
    llm.reply({ questions });

    await handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: true });

    expect(llm.prompts).toHaveLength(0);
    expect(await quizStatus(topicIds[0]!)).toBe('pending');
    expect(await status()).toBe('generating');
  });

  it('skips when the quiz is no longer pending', async () => {
    const { topicIds } = await courseWithReadyLessons();
    await quizzes.markReady(topicIds[0]!, questions);
    const { llm, handle } = handlerWith();
    await handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: false });
    expect(llm.prompts).toHaveLength(0);
  });

  it('skips when the lesson is not ready or the topic has no quiz', async () => {
    const { courseId, topicIds } = await createCourseFixture(db.pool, { status: 'generating' });
    const { llm, handle } = handlerWith();
    await handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: true });
    await db.pool.query('delete from topic_quizzes where topic_id = $1', [topicIds[1]]);
    await handle({ topicId: topicIds[1]!, generation: 0, isLastAttempt: true });
    expect(llm.prompts).toHaveLength(0);
    expect((await db.pool.query('select status from courses where id = $1', [courseId])).rows[0].status).toBe('generating');
  });

  it('on a non-final failure rethrows and leaves the quiz pending', async () => {
    const { topicIds, status, quizStatus } = await courseWithReadyLessons();
    const { llm, handle } = handlerWith();
    llm.fail(new AiGenerationError('busy'));
    await expect(handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: false })).rejects.toBeInstanceOf(AiGenerationError);
    expect(await quizStatus(topicIds[0]!)).toBe('pending');
    expect(await status()).toBe('generating');
  });

  it('on the last attempt marks the quiz failed and the course failed with the topics message', async () => {
    const { courseId, topicIds, status, quizStatus } = await courseWithReadyLessons();
    const { llm, handle } = handlerWith();
    llm.fail(new AiGenerationError('broken'));
    await expect(handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: true })).rejects.toBeInstanceOf(AiGenerationError);
    expect(await quizStatus(topicIds[0]!)).toBe('failed');
    expect(await status()).toBe('failed');
    const row = await db.pool.query('select error from courses where id = $1', [courseId]);
    expect(row.rows[0].error).toBe(TOPICS_FAILED_MESSAGE);
  });

  it('an invalid AI quiz (only true/false) counts as a failure', async () => {
    const { topicIds, quizStatus } = await courseWithReadyLessons();
    const { llm, handle } = handlerWith();
    llm.reply({ questions: [tf(1), tf(2), tf(3), tf(4), tf(5)] });
    await expect(handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: false })).rejects.toThrow();
    expect(await quizStatus(topicIds[0]!)).toBe('pending');
    expect(await quizzes.readyQuestions(topicIds[0]!)).toBeNull();
  });
});
