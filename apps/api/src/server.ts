import { createLlmProvider } from './ai/createLlmProvider';
import { buildApp } from './app';
import { createGoogleIdentity } from './auth/googleIdentity';
import { createCategoryStore } from './courses/categoryStore';
import { createCourseStore } from './courses/courseStore';
import { createTopicStore } from './courses/topicStore';
import { createAiRateLimiter } from './rateLimit/aiRateLimiter';
import { runMigrations } from './db/migrate';
import { createPool } from './db/pool';
import { createSessionService } from './db/sessions';
import { createUserStore } from './db/users';
import { loadEnv } from './env';

const env = loadEnv(process.env);
await runMigrations(env.databaseUrl);

const pool = createPool(env.databaseUrl);
const llm = createLlmProvider(env.ai);
const app = buildApp(
  {
    env,
    users: createUserStore(pool),
    sessions: createSessionService(pool),
    google: createGoogleIdentity(env),
    llm,
    courses: createCourseStore(pool),
    categories: createCategoryStore(pool),
    rateLimiter: createAiRateLimiter(pool, { perHour: env.aiRateLimitPerHour }),
    topics: createTopicStore(pool),
    // Replaced by the pg-boss queue in the next task; until then confirm marks the course failed.
    queue: {
      enqueueTopicContent: async () => {
        throw new Error('Background jobs are not configured');
      },
    },
  },
  { logger: true },
);
app.log.info(llm.available ? `AI provider: ${llm.name}` : 'AI disabled: no provider configured');
app.addHook('onClose', async () => {
  await pool.end();
});

await app.listen({ port: env.port, host: process.env.HOST ?? '127.0.0.1' });
