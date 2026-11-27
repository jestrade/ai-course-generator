import { buildApp } from './app';
import { createGoogleIdentity } from './auth/googleIdentity';
import { runMigrations } from './db/migrate';
import { createPool } from './db/pool';
import { createSessionService } from './db/sessions';
import { createUserStore } from './db/users';
import { loadEnv } from './env';

const env = loadEnv(process.env);
await runMigrations(env.databaseUrl);

const pool = createPool(env.databaseUrl);
const app = buildApp(
  {
    env,
    users: createUserStore(pool),
    sessions: createSessionService(pool),
    google: createGoogleIdentity(env),
  },
  { logger: true },
);
app.addHook('onClose', async () => {
  await pool.end();
});

await app.listen({ port: env.port, host: process.env.HOST ?? '127.0.0.1' });
