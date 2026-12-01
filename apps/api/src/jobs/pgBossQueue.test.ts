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
import { PgBoss } from 'pg-boss';
import { createPgBossQueue, type PgBossQueue } from './pgBossQueue';
import { createQuizStore } from '../quizzes/quizStore';
import { createTopicContentHandler } from './topicContentJob';
import { createTopicQuizHandler, type TopicQuizJob } from './topicQuizJob';

const db = await withTestDb();
const databaseUrl = process.env.DATABASE_URL_TEST!;
const users = createUserStore(db.pool);
const categories = createCategoryStore(db.pool);
const courses = createCourseStore(db.pool);
const topics = createTopicStore(db.pool);
const quizzes = createQuizStore(db.pool);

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

const quizReply = {
  questions: [
    ...[1, 2, 3].map((n) => ({
      kind: 'multiple_choice',
      prompt: `Question ${n}?`,
      options: ['A', 'B', 'C', 'D'],
      correctIndex: 0,
      explanation: 'Because A.',
    })),
    ...[4, 5].map((n) => ({
      kind: 'true_false',
      prompt: `Statement ${n}.`,
      options: ['True', 'False'],
      correctIndex: 1,
      explanation: 'It is false.',
    })),
  ],
};

const provider = (behaviour: 'succeed' | 'fail' | 'fail-quiz'): LlmProvider => ({
  name: 'ollama',
  available: true,
  async generateStructured<T>(_prompt: string, schema: z.ZodType<T>): Promise<T> {
    if (behaviour === 'fail') throw new AiGenerationError('model unavailable');
    const isQuiz = _prompt.includes('short quiz');
    if (behaviour === 'fail-quiz' && isQuiz) throw new AiGenerationError('quiz model unavailable');
    if (isQuiz) return schema.parse(quizReply);
    if (/5 to 7 parts/i.test(_prompt)) {
      return schema.parse({
        parts: [1, 2, 3, 4, 5].map((n) => ({ heading: `Part ${n}`, purpose: `Purpose ${n}` })),
        needsCode: false,
      });
    }
    return schema.parse({
      sections: [
        { type: 'text', text: 'Explained' },
        { type: 'key_idea', text: 'Remember' },
        { type: 'text', text: 'Practice' },
      ],
    });
  },
});

/** `withoutQuizzes` models a course from before quizzes existed. */
async function generatingCourse({ withoutQuizzes = false } = {}) {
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
  if (withoutQuizzes) await db.pool.query('delete from topic_quizzes where topic_id = any($1::uuid[])', [topicIds]);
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

const workers = (queue: PgBossQueue, llm: LlmProvider, onQuizJob?: (job: TopicQuizJob) => void) => {
  const quiz = createTopicQuizHandler({ quizzes, courses, llm });
  return {
    content: createTopicContentHandler({ topics, courses, quizzes, queue, llm }),
    quiz: async (job: TopicQuizJob) => {
      onQuizJob?.(job);
      await quiz(job);
    },
  };
};

describe('pg-boss queue', () => {
  it('gives the lesson queue a 30 minute expiry, also when it already existed', async () => {
    const schema = newSchema();
    const old = new PgBoss({ connectionString: databaseUrl, schema });
    await old.start();
    await old.createQueue('topic-content', { expireInSeconds: 60 });
    await old.stop({ graceful: false });

    const queue = await createPgBossQueue({ databaseUrl, schema });
    stopQueue = () => queue.stop();

    const check = new PgBoss({ connectionString: databaseUrl, schema });
    await check.start();
    try {
      expect((await check.getQueue('topic-content'))?.expireInSeconds).toBe(1800);
    } finally {
      await check.stop({ graceful: false });
    }
  });

  it('runs a lesson job and then a quiz job per topic until the course is ready', async () => {
    const { topicIds, status } = await generatingCourse();
    const queue = await createPgBossQueue({ databaseUrl, schema: newSchema() });
    stopQueue = () => queue.stop();
    await queue.startWorkers(workers(queue, provider('succeed')), { pollingIntervalSeconds: 0.5 });

    await queue.enqueueTopicContent(topicIds, 0);

    await waitFor(async () => (await status()) === 'ready');
    const { rows } = await db.pool.query(`select status from topics order by position`);
    expect(rows.map((r) => r.status)).toEqual(['ready', 'ready', 'ready']);
    const quizRows = await db.pool.query(`select status from topic_quizzes`);
    expect(quizRows.rows.map((r) => r.status)).toEqual(['ready', 'ready', 'ready']);
  });

  it('fails the course once a topic has used its last retry', async () => {
    const { topicIds, status } = await generatingCourse();
    const queue = await createPgBossQueue({ databaseUrl, schema: newSchema(), retryLimit: 1, retryDelaySeconds: 1 });
    stopQueue = () => queue.stop();
    await queue.startWorkers(workers(queue, provider('fail')), { pollingIntervalSeconds: 0.5 });

    await queue.enqueueTopicContent([topicIds[0]!], 0);

    await waitFor(async () => (await status()) === 'failed');
    const { rows } = await db.pool.query(`select status from topics where id = $1`, [topicIds[0]]);
    expect(rows[0].status).toBe('failed');
  });

  it('quiz jobs reach the quiz handler with isLastAttempt', async () => {
    const { topicIds, status } = await generatingCourse();
    const queue = await createPgBossQueue({ databaseUrl, schema: newSchema(), retryLimit: 1, retryDelaySeconds: 1 });
    stopQueue = () => queue.stop();
    const seen: TopicQuizJob[] = [];
    await queue.startWorkers(workers(queue, provider('fail-quiz'), (job) => seen.push(job)), {
      pollingIntervalSeconds: 0.5,
    });

    // Quiz jobs need a ready lesson, so the handler only reaches the model once it exists.
    await topics.markReady(topicIds[0]!, [{ type: 'text', text: 'Lesson' }]);
    await queue.enqueueTopicQuiz([topicIds[0]!], 0);

    await waitFor(async () => (await status()) === 'failed');
    expect(seen.map((job) => job.isLastAttempt)).toEqual([false, true]);
    expect(seen.every((job) => job.topicId === topicIds[0] && job.generation === 0)).toBe(true);
    const { rows } = await db.pool.query(`select status from topic_quizzes where topic_id = $1`, [topicIds[0]]);
    expect(rows[0].status).toBe('failed');
  });
});
