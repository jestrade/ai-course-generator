import { createLlmProvider } from './ai/createLlmProvider';
import { buildApp } from './app';
import { createGoogleIdentity } from './auth/googleIdentity';
import { createCategoryStore } from './courses/categoryStore';
import { createCourseStore } from './courses/courseStore';
import { createTopicStore } from './courses/topicStore';
import { runMigrations } from './db/migrate';
import { createPool } from './db/pool';
import { createSessionService } from './db/sessions';
import { createUserStore } from './db/users';
import { loadEnv } from './env';
import { createPgBossQueue } from './jobs/pgBossQueue';
import { createTopicContentHandler } from './jobs/topicContentJob';
import { createTopicQuizHandler } from './jobs/topicQuizJob';
import { createAttemptStore } from './quizzes/attemptStore';
import { createQuizStore } from './quizzes/quizStore';
import { createCatalogStore } from './learning/catalogStore';
import { createProgressStore } from './learning/progressStore';
import { createRewardStore } from './learning/rewardStore';
import { createAiRateLimiter } from './rateLimit/aiRateLimiter';

const env = loadEnv(process.env);
await runMigrations(env.databaseUrl);

const pool = createPool(env.databaseUrl);
const llm = createLlmProvider(env.ai);
const courses = createCourseStore(pool);
const topics = createTopicStore(pool);
const quizzes = createQuizStore(pool);

// The queue starts before the app exists, so its errors go to the console until the logger is ready.
let logError: (error: Error) => void = (error) => console.error('pg-boss error', error);
const queue = await createPgBossQueue({ databaseUrl: env.databaseUrl, onError: (error) => logError(error) });

const app = buildApp(
  {
    env,
    users: createUserStore(pool),
    sessions: createSessionService(pool),
    google: createGoogleIdentity(env),
    llm,
    courses,
    categories: createCategoryStore(pool),
    rateLimiter: createAiRateLimiter(pool, { perHour: env.aiRateLimitPerHour }),
    topics,
    queue,
    quizzes,
    attempts: createAttemptStore(pool),
    catalog: createCatalogStore(pool),
    progress: createProgressStore(pool),
    rewards: createRewardStore(pool),
  },
  { logger: true },
);
logError = (error) => app.log.error({ err: error }, 'pg-boss error');

await queue.startWorkers(
  {
    content: createTopicContentHandler({ topics, courses, quizzes, queue, llm, log: app.log }),
    quiz: createTopicQuizHandler({ quizzes, courses, llm, log: app.log }),
  },
  { concurrency: 1 },
);
app.log.info(llm.available ? `AI provider: ${llm.name}` : 'AI disabled: no provider configured');
app.log.info('Topic generation worker started');

// A run can stop without any job failing it (process killed, job expired). Courses with no
// progress for an hour are failed so the creator can retry instead of waiting forever.
const STALL_MS = 60 * 60 * 1000;
const sweeper = setInterval(() => {
  courses
    .failStalledGenerations(new Date(), STALL_MS)
    .then((count) => count > 0 && app.log.warn({ count }, 'Failed stalled course generations'))
    .catch((error: unknown) => app.log.error({ err: error }, 'Stall sweep failed'));
}, 5 * 60 * 1000);
sweeper.unref();

app.addHook('onClose', async () => {
  clearInterval(sweeper);
  await queue.stop();
  await pool.end();
});

// Without this, a deploy or Ctrl+C would skip onClose and abandon running jobs mid-flight.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    app.log.info({ signal }, 'Shutting down');
    app
      .close()
      .then(() => process.exit(0))
      .catch((error: unknown) => {
        app.log.error({ err: error }, 'Shutdown failed');
        process.exit(1);
      });
  });
}

await app.listen({ port: env.port, host: process.env.HOST ?? '127.0.0.1' });
