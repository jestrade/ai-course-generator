import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { AiGenerationError, type LlmProvider } from '../ai/provider';
import { createCategoryStore } from '../courses/categoryStore';
import { createCourseStore } from '../courses/courseStore';
import { createTopicStore } from '../courses/topicStore';
import { withTestDb } from '../db/testDb';
import { createUserStore } from '../db/users';
import { createPgBossQueue } from './pgBossQueue';
import { createTopicContentHandler } from './topicContentJob';

const db = await withTestDb();
const databaseUrl = process.env.DATABASE_URL_TEST!;
const users = createUserStore(db.pool);
const categories = createCategoryStore(db.pool);
const courses = createCourseStore(db.pool);
const topics = createTopicStore(db.pool);

const schemas: string[] = [];
let stopQueue: (() => Promise<void>) | undefined;

beforeEach(() => db.reset());
afterEach(async () => {
  await stopQueue?.();
  stopQueue = undefined;
});
afterAll(async () => {
  const admin = new pg.Client({ connectionString: databaseUrl });
  await admin.connect();
  for (const schema of schemas) await admin.query(`drop schema if exists ${schema} cascade`);
  await admin.end();
  await db.close();
});

const newSchema = () => {
  const schema = `pgboss_${randomBytes(4).toString('hex')}`;
  schemas.push(schema);
  return schema;
};

const provider = (behaviour: 'succeed' | 'fail'): LlmProvider => ({
  name: 'ollama',
  available: true,
  async generateStructured<T>(_prompt: string, schema: z.ZodType<T>): Promise<T> {
    if (behaviour === 'fail') throw new AiGenerationError('model unavailable');
    return schema.parse({
      sections: [
        { type: 'text', text: 'Explained' },
        { type: 'key_idea', text: 'Remember' },
        { type: 'text', text: 'Practice' },
      ],
    });
  },
});

async function generatingCourse() {
  const me = await users.upsertFromGoogle({ sub: 'c', email: 'c@x.com', emailVerified: true, name: 'C' }, new Set());
  const [category] = await categories.list();
  const courseId = await courses.createDraft({
    creatorId: me.id,
    idea: 'UX design',
    level: 'beginner',
    categoryId: category!.id,
    title: 'Intro to UX',
    draftTopics: ['One', 'Two', 'Three'].map((title) => ({ title, summary: `${title} summary` })),
    assistantReply: 'Hi',
  });
  const topicIds = (await courses.startGeneration(courseId, new Date()))!;
  // These tests cover lessons only: model a course without quiz rows until the quiz job exists.
  await db.pool.query('delete from topic_quizzes where topic_id = any($1::uuid[])', [topicIds]);
  return { topicIds, status: async () => (await courses.findForCreator(courseId, me.id))!.status };
}

async function waitFor(check: () => Promise<boolean>, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error('condition not met in time');
}

describe('pg-boss queue', () => {
  it('runs one job per topic until the course is ready', async () => {
    const { topicIds, status } = await generatingCourse();
    const queue = await createPgBossQueue({ databaseUrl, schema: newSchema() });
    stopQueue = () => queue.stop();
    await queue.startWorker(createTopicContentHandler({ topics, courses, llm: provider('succeed') }), {
      pollingIntervalSeconds: 0.5,
    });

    await queue.enqueueTopicContent(topicIds, 0);

    await waitFor(async () => (await status()) === 'ready');
    const { rows } = await db.pool.query(`select status from topics order by position`);
    expect(rows.map((r) => r.status)).toEqual(['ready', 'ready', 'ready']);
  });

  it('fails the course once a topic has used its last retry', async () => {
    const { topicIds, status } = await generatingCourse();
    const queue = await createPgBossQueue({ databaseUrl, schema: newSchema(), retryLimit: 1, retryDelaySeconds: 1 });
    stopQueue = () => queue.stop();
    await queue.startWorker(createTopicContentHandler({ topics, courses, llm: provider('fail') }), {
      pollingIntervalSeconds: 0.5,
    });

    await queue.enqueueTopicContent([topicIds[0]!], 0);

    await waitFor(async () => (await status()) === 'failed');
    const { rows } = await db.pool.query(`select status from topics where id = $1`, [topicIds[0]]);
    expect(rows[0].status).toBe('failed');
  });
});
