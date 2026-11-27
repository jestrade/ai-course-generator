import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, type AppDeps } from '../app';
import { withTestDb } from '../db/testDb';
import { createFakeQueue } from '../jobs/fakeQueue';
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

  it('confirms once a chat update has been stuck for more than 5 minutes', async () => {
    const { post, deps, id } = await draftCourse();
    await deps.courses.beginProposal(id, new Date(Date.now() - 6 * 60_000));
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
