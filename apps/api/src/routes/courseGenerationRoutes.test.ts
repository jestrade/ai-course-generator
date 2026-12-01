import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, type AppDeps } from '../app';
import { withTestDb } from '../db/testDb';
import { createFakeQueue } from '../jobs/fakeQueue';
import { createCourseFixture } from '../test/publishedCourse';
import { createScriptedLlm } from '../test/scriptedLlm';
import { createTestDeps, signInAs } from '../test/testDeps';

const db = await withTestDb();
const apps: FastifyInstance[] = [];

beforeEach(() => db.reset());
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});
afterAll(() => db.close());

const outline = {
  title: 'Intro to UX',
  topics: [1, 2, 3].map((n) => ({ title: `Topic ${n}`, summary: `About ${n}` })),
};
const quizQuestions = [
  { kind: 'true_false' as const, prompt: 'Is it?', options: ['True', 'False'], correctIndex: 0, explanation: 'Yes.' },
  { kind: 'multiple_choice' as const, prompt: 'Which?', options: ['A', 'B', 'C', 'D'], correctIndex: 2, explanation: 'C.' },
];
const sections = [1, 2, 3].map((n) => ({ type: 'text' as const, text: `Paragraph ${n}` }));

async function draftCourse() {
  const llm = createScriptedLlm();
  const queue = createFakeQueue();
  const deps = createTestDeps(db.pool, { llm, queue });
  const app = buildApp(deps);
  apps.push(app);
  const me = await signInAs(deps, 'creator');
  const [category] = await deps.categories.list();
  llm.reply(outline);
  const res = await app.inject({
    method: 'POST',
    url: '/api/courses',
    cookies: me.cookies,
    payload: { idea: 'UX design', level: 'beginner', categoryId: category!.id },
  });
  const id = res.json().id as string;
  const post = (action: string, cookies = me.cookies) =>
    app.inject({ method: 'POST', url: `/api/courses/${id}/${action}`, cookies });
  return { app, deps, llm, queue, id, post, ...me };
}

/** Puts a generating course into `failed` the way the job handler would. */
async function failGeneration(deps: AppDeps, courseId: string, failTopicIds: string[]) {
  for (const topicId of failTopicIds) await deps.topics.markFailed(topicId);
  await deps.courses.transition(courseId, ['generating'], 'failed', { error: 'Some topics failed' });
}

describe('POST /api/courses/:id/confirm', () => {
  it('starts generation and enqueues exactly the new topics', async () => {
    const { post, queue } = await draftCourse();
    const res = await post('confirm');
    expect(res.statusCode).toBe(202);
    const body = res.json();
    expect(body.status).toBe('generating');
    expect(body.topics).toHaveLength(3);
    expect(body.topics.every((t: { status: string }) => t.status === 'pending')).toBe(true);
    expect(queue.enqueued).toEqual(body.topics.map((t: { id: string }) => t.id));
    expect(queue.jobs.every((job) => job.generation === 0)).toBe(true);
  });

  it('is 409 UPDATE_IN_PROGRESS while a chat update runs', async () => {
    const { post, deps, id, queue } = await draftCourse();
    await deps.courses.beginProposal(id, new Date());
    const res = await post('confirm');
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ code: 'UPDATE_IN_PROGRESS' });
    expect(queue.enqueued).toEqual([]);
  });

  it('confirms once a chat update has been stuck for more than 10 minutes', async () => {
    const { post, deps, id } = await draftCourse();
    await deps.courses.beginProposal(id, new Date(Date.now() - 11 * 60_000));
    expect((await post('confirm')).statusCode).toBe(202);
  });

  it('is 409 INVALID_STATUS the second time and enqueues nothing more', async () => {
    const { post, queue } = await draftCourse();
    await post('confirm');
    const again = await post('confirm');
    expect(again.statusCode).toBe(409);
    expect(again.json()).toEqual({ code: 'INVALID_STATUS' });
    expect(queue.enqueued).toHaveLength(3);
  });

  it('leaves the course failed and retryable when enqueueing fails', async () => {
    const { post, queue } = await draftCourse();
    queue.failNext(new Error('queue down'));
    const res = await post('confirm');
    expect(res.statusCode).toBe(202);
    expect(res.json()).toMatchObject({ status: 'failed', error: 'Could not start generation. Please retry.', retriesLeft: 3 });
  });
});

describe('POST /api/courses/:id/retry', () => {
  it('re-enqueues only the topics that are not ready and uses one retry', async () => {
    const { post, deps, id, queue } = await draftCourse();
    const topics = (await post('confirm')).json().topics as { id: string }[];
    await deps.topics.markReady(topics[0]!.id, sections);
    await failGeneration(deps, id, [topics[1]!.id]);
    queue.enqueued.length = 0;
    queue.jobs.length = 0;

    const res = await post('retry');
    expect(res.statusCode).toBe(202);
    expect(res.json()).toMatchObject({ status: 'generating', error: null, retriesLeft: 2 });
    expect(queue.enqueued.sort()).toEqual([topics[1]!.id, topics[2]!.id].sort());
    expect(queue.jobs.map((job) => job.generation)).toEqual([1, 1]);
  });

  it('retry re-enqueues a failed quiz whose lesson is ready, without regenerating the lesson', async () => {
    const { post, deps, id, queue } = await draftCourse();
    const topics = (await post('confirm')).json().topics as { id: string }[];
    for (const topic of topics) await deps.topics.markReady(topic.id, sections);
    for (const topic of [topics[0]!, topics[2]!]) await deps.quizzes.markReady(topic.id, quizQuestions);
    await deps.quizzes.markFailed(topics[1]!.id);
    await deps.courses.transition(id, ['generating'], 'failed', { error: 'Some topics failed' });
    queue.enqueued.length = 0;
    queue.jobs.length = 0;
    queue.quizJobs.length = 0;

    const res = await post('retry');
    expect(res.statusCode).toBe(202);
    expect(res.json().status).toBe('generating');
    expect(queue.jobs).toEqual([]);
    expect(queue.quizJobs).toEqual([{ topicId: topics[1]!.id, generation: 1 }]);
  });

  it('retry re-enqueues a quiz left pending when another topic failed the run', async () => {
    const { post, deps, id, queue } = await draftCourse();
    const topics = (await post('confirm')).json().topics as { id: string }[];
    await deps.topics.markReady(topics[0]!.id, sections);
    await failGeneration(deps, id, [topics[1]!.id]);
    queue.enqueued.length = 0;
    queue.jobs.length = 0;
    queue.quizJobs.length = 0;

    await post('retry');
    expect(queue.quizJobs).toEqual([{ topicId: topics[0]!.id, generation: 1 }]);
  });

  it('retry of a failed lesson resets its quiz to pending but enqueues only the lesson', async () => {
    const { post, deps, id, queue } = await draftCourse();
    const topics = (await post('confirm')).json().topics as { id: string }[];
    for (const topic of topics.slice(0, 2)) await deps.topics.markReady(topic.id, sections);
    for (const topic of topics.slice(0, 2)) await deps.quizzes.markReady(topic.id, quizQuestions);
    await deps.topics.markFailed(topics[2]!.id);
    await db.pool.query("update topic_quizzes set status = 'failed' where topic_id = $1", [topics[2]!.id]);
    await deps.courses.transition(id, ['generating'], 'failed', { error: 'Some topics failed' });
    queue.enqueued.length = 0;
    queue.jobs.length = 0;
    queue.quizJobs.length = 0;

    await post('retry');
    expect(queue.enqueued).toEqual([topics[2]!.id]);
    expect(queue.quizJobs).toEqual([]);
    const { rows } = await db.pool.query('select status from topic_quizzes where topic_id = $1', [topics[2]!.id]);
    expect(rows[0].status).toBe('pending');
  });

  it('fails the course when the quiz jobs cannot be enqueued', async () => {
    const { post, deps, id, queue } = await draftCourse();
    const topics = (await post('confirm')).json().topics as { id: string }[];
    for (const topic of topics) await deps.topics.markReady(topic.id, sections);
    await deps.quizzes.markFailed(topics[0]!.id);
    await deps.courses.transition(id, ['generating'], 'failed', { error: 'Some topics failed' });
    queue.failNext(new Error('queue down'));

    const res = await post('retry');
    expect(res.json()).toMatchObject({ status: 'failed', error: 'Could not start generation. Please retry.' });
  });

  it('recovers a course whose confirm could not enqueue', async () => {
    const { post, queue } = await draftCourse();
    queue.failNext(new Error('queue down'));
    await post('confirm');
    const res = await post('retry');
    expect(res.json().status).toBe('generating');
    expect(queue.enqueued).toHaveLength(3);
  });

  it('refuses the fourth retry', async () => {
    const { post, deps, id } = await draftCourse();
    const topics = (await post('confirm')).json().topics as { id: string }[];
    for (let attempt = 0; attempt < 3; attempt++) {
      await failGeneration(deps, id, [topics[0]!.id]);
      expect((await post('retry')).statusCode).toBe(202);
    }
    await failGeneration(deps, id, [topics[0]!.id]);
    const res = await post('retry');
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ code: 'RETRY_LIMIT_REACHED' });
  });

  it('is 409 INVALID_STATUS for a course that has not failed', async () => {
    const { post } = await draftCourse();
    expect((await post('retry')).json()).toEqual({ code: 'INVALID_STATUS' });
  });
});

describe('publish and unpublish', () => {
  async function readyCourse() {
    const ctx = await draftCourse();
    await ctx.post('confirm');
    await ctx.deps.courses.transition(ctx.id, ['generating'], 'ready');
    return ctx;
  }

  it('publishes a ready course and sets publishedAt', async () => {
    const { post } = await readyCourse();
    const res = await post('publish');
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('published');
    expect(res.json().publishedAt).not.toBeNull();
  });

  it('unpublishes back to ready and clears publishedAt', async () => {
    const { post } = await readyCourse();
    await post('publish');
    const res = await post('unpublish');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'ready', publishedAt: null });
  });

  it('refuses to publish a course that is not ready', async () => {
    const { post } = await draftCourse();
    const res = await post('publish');
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ code: 'INVALID_STATUS' });
  });
});

describe('ownership', () => {
  it.each(['confirm', 'retry', 'publish', 'unpublish'])('hides %s from another creator', async (action) => {
    const { post, deps, queue } = await draftCourse();
    const other = await signInAs(deps, 'creator', 'other-creator');
    const res = await post(action, other.cookies);
    expect(res.statusCode).toBe(404);
    expect(queue.enqueued).toEqual([]);
  });
});

describe('GET /api/courses/:id quizzes', () => {
  const questions = quizQuestions;
  const get = async (withQuizzes?: typeof questions) => {
    const { courseId } = await createCourseFixture(db.pool, { status: 'ready', creatorSub: 'creator', withQuizzes });
    const deps = createTestDeps(db.pool, { llm: createScriptedLlm(), queue: createFakeQueue() });
    const app = buildApp(deps);
    apps.push(app);
    const me = await signInAs(deps, 'creator');
    return app.inject({ method: 'GET', url: `/api/courses/${courseId}`, cookies: me.cookies });
  };

  it('creator detail includes each topic\'s quiz with correct answers once ready', async () => {
    const res = await get(questions);
    expect(res.statusCode).toBe(200);
    for (const topic of res.json().topics) {
      expect(topic.quiz).toEqual({ status: 'ready', questions });
    }
  });

  it('creator detail shows quiz null for a topic without a quiz row', async () => {
    const res = await get();
    expect(res.json().topics.every((t: { quiz: unknown }) => t.quiz === null)).toBe(true);
  });
});
