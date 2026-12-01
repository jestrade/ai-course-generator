import { PgBoss } from 'pg-boss';
import type { JobQueue } from './jobQueue';
import type { TopicContentJob } from './topicContentJob';
import type { TopicQuizJob } from './topicQuizJob';

export const TOPIC_CONTENT_QUEUE = 'topic-content';
export const TOPIC_QUIZ_QUEUE = 'topic-quiz';

export interface PgBossQueueOptions {
  databaseUrl: string;
  /** Postgres schema for pg-boss's own tables (tests use a throwaway one). */
  schema?: string;
  retryLimit?: number;
  retryDelaySeconds?: number;
  /** How long a lesson job may run before pg-boss expires it. */
  contentExpireSeconds?: number;
  onError?: (error: Error) => void;
}

export interface PgBossQueue extends JobQueue {
  startWorkers(
    handlers: {
      content: (job: TopicContentJob) => Promise<void>;
      quiz: (job: TopicQuizJob) => Promise<void>;
    },
    opts?: { pollingIntervalSeconds?: number; concurrency?: number },
  ): Promise<void>;
  stop(): Promise<void>;
}

/** pg-boss adapter for JobQueue: one job per topic, retried with exponential backoff. */
export async function createPgBossQueue(options: PgBossQueueOptions): Promise<PgBossQueue> {
  const boss = new PgBoss({ connectionString: options.databaseUrl, schema: options.schema ?? 'pgboss' });
  // pg-boss is an EventEmitter: an unhandled 'error' event would crash the process.
  boss.on('error', (error: Error) => options.onError?.(error));
  await boss.start();

  for (const queueName of [TOPIC_CONTENT_QUEUE, TOPIC_QUIZ_QUEUE]) {
    const queueOptions = {
      retryLimit: options.retryLimit ?? 3,
      retryDelay: options.retryDelaySeconds ?? 10,
      retryBackoff: true,
      // Lesson jobs wait behind other AI calls, so they get longer than pg-boss's 15 minute default.
      ...(queueName === TOPIC_CONTENT_QUEUE
        ? { expireInSeconds: options.contentExpireSeconds ?? 1800 }
        : {}),
    };
    if (await boss.getQueue(queueName)) await boss.updateQueue(queueName, queueOptions);
    else await boss.createQueue(queueName, queueOptions);
  }

  return {
    async enqueueTopicContent(topicIds, generation) {
      for (const topicId of topicIds) await boss.send(TOPIC_CONTENT_QUEUE, { topicId, generation });
    },

    async enqueueTopicQuiz(topicIds, generation) {
      for (const topicId of topicIds) await boss.send(TOPIC_QUIZ_QUEUE, { topicId, generation });
    },

    async startWorkers(handlers, opts = {}) {
      const workerOptions = {
        includeMetadata: true,
        batchSize: 1,
        pollingIntervalSeconds: opts.pollingIntervalSeconds ?? 2,
        localConcurrency: opts.concurrency ?? 1,
      } as const;
      // No explicit type arguments: they would stop TypeScript inferring `includeMetadata: true`.
      for (const [queueName, handler] of [
        [TOPIC_CONTENT_QUEUE, handlers.content],
        [TOPIC_QUIZ_QUEUE, handlers.quiz],
      ] as const) {
        await boss.work(queueName, workerOptions, async (jobs) => {
          // batchSize 1: a throw fails (and retries) exactly this one job.
          for (const job of jobs) {
            const { topicId, generation } = job.data as { topicId: string; generation: number };
            await handler({ topicId, generation, isLastAttempt: job.retryCount >= job.retryLimit });
          }
        });
      }
    },

    stop: () => boss.stop({ graceful: true, timeout: 10_000 }),
  };
}
