import { PgBoss } from 'pg-boss';
import type { JobQueue } from './jobQueue';
import type { TopicContentJob } from './topicContentJob';

export const TOPIC_CONTENT_QUEUE = 'topic-content';

export interface PgBossQueueOptions {
  databaseUrl: string;
  /** Postgres schema for pg-boss's own tables (tests use a throwaway one). */
  schema?: string;
  retryLimit?: number;
  retryDelaySeconds?: number;
  onError?: (error: Error) => void;
}

export interface PgBossQueue extends JobQueue {
  startWorker(
    handler: (job: TopicContentJob) => Promise<void>,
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

  if (!(await boss.getQueue(TOPIC_CONTENT_QUEUE))) {
    await boss.createQueue(TOPIC_CONTENT_QUEUE, {
      retryLimit: options.retryLimit ?? 3,
      retryDelay: options.retryDelaySeconds ?? 10,
      retryBackoff: true,
    });
  }

  return {
    async enqueueTopicContent(topicIds, generation) {
      for (const topicId of topicIds) await boss.send(TOPIC_CONTENT_QUEUE, { topicId, generation });
    },

    async startWorker(handler, opts = {}) {
      // No explicit type arguments: they would stop TypeScript inferring `includeMetadata: true`.
      await boss.work(
        TOPIC_CONTENT_QUEUE,
        {
          includeMetadata: true,
          batchSize: 1,
          pollingIntervalSeconds: opts.pollingIntervalSeconds ?? 2,
          localConcurrency: opts.concurrency ?? 2,
        },
        async (jobs) => {
          // batchSize 1: a throw fails (and retries) exactly this one job.
          for (const job of jobs) {
            const { topicId, generation } = job.data as { topicId: string; generation: number };
            await handler({ topicId, generation, isLastAttempt: job.retryCount >= job.retryLimit });
          }
        },
      );
    },

    stop: () => boss.stop({ graceful: true, timeout: 10_000 }),
  };
}
