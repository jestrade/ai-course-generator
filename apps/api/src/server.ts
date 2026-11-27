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
import { createAiRateLimiter } from './rateLimit/aiRateLimiter';

const env = loadEnv(process.env);
await runMigrations(env.databaseUrl);

const pool = createPool(env.databaseUrl);
const llm = createLlmProvider(env.ai);
const courses = createCourseStore(pool);
const topics = createTopicStore(pool);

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
  },
  { logger: true },
);
logError = (error) => app.log.error({ err: error }, 'pg-boss error');

await queue.startWorker(createTopicContentHandler({ topics, courses, llm, log: app.log }), { concurrency: 2 });
app.log.info(llm.available ? `AI provider: ${llm.name}` : 'AI disabled: no provider configured');
app.log.info('Topic generation worker started');

app.addHook('onClose', async () => {
  await queue.stop();
  await pool.end();
});

await app.listen({ port: env.port, host: process.env.HOST ?? '127.0.0.1' });
