import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { AiGenerationError } from '../ai/provider';
import { createCategoryStore } from '../courses/categoryStore';
import { createCourseStore } from '../courses/courseStore';
import { createTopicStore } from '../courses/topicStore';
import { withTestDb } from '../db/testDb';
import { createUserStore } from '../db/users';
import { createQuizStore } from '../quizzes/quizStore';
import { createScriptedLlm } from '../test/scriptedLlm';
import { createFakeQueue } from './fakeQueue';
import { createTopicContentHandler, TOPICS_FAILED_MESSAGE } from './topicContentJob';
import { createTopicQuizHandler } from './topicQuizJob';

const db = await withTestDb();
const users = createUserStore(db.pool);
const categories = createCategoryStore(db.pool);
const courses = createCourseStore(db.pool);
const topics = createTopicStore(db.pool);
const quizzes = createQuizStore(db.pool);

beforeEach(() => db.reset());
afterAll(() => db.close());

const content = (label: string) => ({
  sections: [
    { type: 'text', text: `${label} explained` },
    { type: 'key_idea', text: `${label} matters` },
    { type: 'text', text: `${label} in practice` },
  ],
});

/** `withoutQuizzes` models a course from before quizzes existed: its topics have no quiz row. */
async function generatingCourse({ withoutQuizzes = false } = {}) {
  const me = await users.upsertFromGoogle({ sub: 'c', email: 'c@x.com', emailVerified: true, name: 'C' }, new Set());
  const [category] = await categories.list();
  const courseId = await courses.createDraft({
    creatorId: me.id,
    idea: 'UX design',
    level: 'intermediate',
    categoryId: category!.id,
    title: 'Intro to UX',
    draftTopics: ['One', 'Two', 'Three'].map((title) => ({ title, summary: `${title} summary` })),
    assistantReply: 'Hi',
  });
  const topicIds = (await courses.startGeneration(courseId, new Date()))!;
  if (withoutQuizzes) await db.pool.query('delete from topic_quizzes where topic_id = any($1::uuid[])', [topicIds]);
  const status = async () => (await courses.findForCreator(courseId, me.id))!.status;
  return { courseId, topicIds, status };
}

function handlerWith(llm = createScriptedLlm()) {
  const queue = createFakeQueue();
  return { llm, queue, handle: createTopicContentHandler({ topics, courses, quizzes, queue, llm }) };
}

describe('topic content job', () => {
  it('stores the generated sections and marks the topic ready', async () => {
    const { courseId, topicIds } = await generatingCourse();
    const { llm, handle } = handlerWith();
    llm.reply(content('Two'));
    await handle({ topicId: topicIds[1]!, generation: 0, isLastAttempt: false });

    const list = await topics.listForCourse(courseId);
    expect(list[1]).toMatchObject({ status: 'ready', sections: content('Two').sections });
    expect(llm.prompts[0]).toMatch(/topic 2 of 3/i);
    expect(llm.prompts[0]).toContain('intermediate');
  });

  it('marks a course without quizzes ready when the last topic is done, and not before', async () => {
    const { topicIds, status } = await generatingCourse({ withoutQuizzes: true });
    const { llm, handle } = handlerWith();
    llm.reply(content('One'));
    llm.reply(content('Two'));
    llm.reply(content('Three'));
    await handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: false });
    await handle({ topicId: topicIds[1]!, generation: 0, isLastAttempt: false });
    expect(await status()).toBe('generating');
    await handle({ topicId: topicIds[2]!, generation: 0, isLastAttempt: false });
    expect(await status()).toBe('ready');
  });

  it('does not regenerate a topic that is already ready', async () => {
    const { topicIds } = await generatingCourse();
    const { llm, handle } = handlerWith();
    llm.reply(content('One'));
    await handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: false });
    await handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: false });
    expect(llm.prompts).toHaveLength(1);
  });

  it('does nothing for a topic whose course is no longer generating', async () => {
    const { courseId, topicIds, status } = await generatingCourse();
    await courses.transition(courseId, ['generating'], 'ready');
    await courses.transition(courseId, ['ready'], 'published', { publishedAt: new Date() });
    const { llm, handle } = handlerWith();
    await handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: true });
    expect(llm.prompts).toHaveLength(0);
    expect(await status()).toBe('published');
  });

  it('ignores a job from an earlier generation, even on its last attempt', async () => {
    const { courseId, topicIds, status } = await generatingCourse();
    // Simulate a retry: the course is on generation 1 now.
    await courses.transition(courseId, ['generating'], 'failed');
    await courses.transition(courseId, ['failed'], 'generating', { incrementRetry: true });
    const { llm, handle } = handlerWith();
    llm.fail(new AiGenerationError('old job'));

    await handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: true });

    expect(llm.prompts).toHaveLength(0);
    expect((await topics.listForCourse(courseId))[0]?.status).toBe('pending');
    expect(await status()).toBe('generating');
  });

  it('does nothing for an unknown topic', async () => {
    const { llm, handle } = handlerWith();
    await handle({ topicId: '00000000-0000-4000-8000-000000000000', generation: 0, isLastAttempt: true });
    expect(llm.prompts).toHaveLength(0);
  });

  it('rethrows a failure and keeps the topic pending while retries remain', async () => {
    const { courseId, topicIds, status } = await generatingCourse();
    const { llm, handle } = handlerWith();
    llm.fail(new AiGenerationError('busy'));
    await expect(handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: false })).rejects.toBeInstanceOf(AiGenerationError);
    expect((await topics.listForCourse(courseId))[0]?.status).toBe('pending');
    expect(await status()).toBe('generating');
  });

  it('fails the topic and the course on the last attempt, even with other topics pending', async () => {
    const { courseId, topicIds, status } = await generatingCourse();
    const { llm, handle } = handlerWith();
    llm.fail(new AiGenerationError('broken'));
    await expect(handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: true })).rejects.toBeInstanceOf(AiGenerationError);
    expect((await topics.listForCourse(courseId)).map((t) => t.status)).toEqual(['failed', 'pending', 'pending']);
    expect(await status()).toBe('failed');
    const row = await db.pool.query('select error from courses where id = $1', [courseId]);
    expect(row.rows[0].error).toBe(TOPICS_FAILED_MESSAGE);
  });

  it('completes a course without quizzes exactly once when the last two topics finish in parallel', async () => {
    const { topicIds, status } = await generatingCourse({ withoutQuizzes: true });
    const { llm, handle } = handlerWith();
    llm.reply(content('One'));
    await handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: false });
    llm.reply(content('Two'), 20);
    llm.reply(content('Three'), 20);
    await Promise.all([
      handle({ topicId: topicIds[1]!, generation: 0, isLastAttempt: false }),
      handle({ topicId: topicIds[2]!, generation: 0, isLastAttempt: false }),
    ]);
    expect(await status()).toBe('ready');
  });

  it('enqueues the quiz job once the lesson is ready', async () => {
    const { topicIds, status } = await generatingCourse();
    const { llm, queue, handle } = handlerWith();
    llm.reply(content('One'));
    await handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: false });
    expect(queue.quizJobs).toEqual([{ topicId: topicIds[0], generation: 0 }]);
    // The course waits for the quiz even when every lesson is ready.
    llm.reply(content('Two'));
    llm.reply(content('Three'));
    await handle({ topicId: topicIds[1]!, generation: 0, isLastAttempt: false });
    await handle({ topicId: topicIds[2]!, generation: 0, isLastAttempt: false });
    expect(queue.quizJobs).toHaveLength(3);
    expect(await status()).toBe('generating');
  });

  it('a lesson job retried after the lesson is ready enqueues no second quiz job', async () => {
    const { topicIds } = await generatingCourse();
    const { llm, queue, handle } = handlerWith();
    llm.reply(content('One'));
    await handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: false });
    await handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: false });
    expect(queue.quizJobs).toHaveLength(1);
  });

  it('a stale lesson job that lands after a retry enqueues the quiz with the current generation', async () => {
    const { courseId, topicIds } = await generatingCourse();
    const { llm, queue, handle } = handlerWith();
    llm.reply(content('One'), 50);

    const running = handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: false });
    // While the run-0 lesson call is in flight, the course fails and the creator retries (run 1).
    await new Promise((resolve) => setTimeout(resolve, 10));
    await courses.transition(courseId, ['generating'], 'failed');
    await courses.transition(courseId, ['failed'], 'generating', { incrementRetry: true });
    await running;

    expect(queue.quizJobs).toEqual([{ topicId: topicIds[0], generation: 1 }]);
    // The quiz job of that generation writes the quiz.
    const quizLlm = createScriptedLlm();
    quizLlm.reply({
      questions: [
        ...[1, 2, 3].map((n) => ({
          kind: 'multiple_choice',
          prompt: `Question ${n}?`,
          options: ['A', 'B', 'C', 'D'],
          correctIndex: 1,
          explanation: 'Because B.',
        })),
        ...[4, 5].map((n) => ({
          kind: 'true_false',
          prompt: `Statement ${n}.`,
          options: ['True', 'False'],
          correctIndex: 0,
          explanation: 'It is true.',
        })),
      ],
    });
    await createTopicQuizHandler({ quizzes, courses, llm: quizLlm })({ ...queue.quizJobs[0]!, isLastAttempt: false });
    const quiz = await db.pool.query('select status from topic_quizzes where topic_id = $1', [topicIds[0]]);
    expect(quiz.rows[0].status).toBe('ready');
  });

  it('a topic without a quiz row enqueues nothing', async () => {
    const { topicIds } = await generatingCourse({ withoutQuizzes: true });
    const { llm, queue, handle } = handlerWith();
    llm.reply(content('One'));
    await handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: false });
    expect(queue.quizJobs).toHaveLength(0);
    expect((await topics.listForCourse((await db.pool.query('select course_id from topics where id = $1', [topicIds[0]])).rows[0].course_id))[0]?.status).toBe('ready');
  });

  it('when enqueueing the quiz fails the lesson stays ready, the quiz and course become failed', async () => {
    const { courseId, topicIds, status } = await generatingCourse();
    const { llm, queue, handle } = handlerWith();
    llm.reply(content('One'));
    queue.failNext(new Error('queue down'));

    await handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: false });

    expect((await topics.listForCourse(courseId))[0]?.status).toBe('ready');
    const quiz = await db.pool.query('select status from topic_quizzes where topic_id = $1', [topicIds[0]]);
    expect(quiz.rows[0].status).toBe('failed');
    expect(await status()).toBe('failed');
    const row = await db.pool.query('select error from courses where id = $1', [courseId]);
    expect(row.rows[0].error).toBe(TOPICS_FAILED_MESSAGE);
  });
});
