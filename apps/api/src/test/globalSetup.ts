import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });
}

/**
 * Starts a throwaway PostgreSQL for the test run unless DATABASE_URL_TEST
 * already points at one (for example the docker-compose database).
 */
export default async function setup(): Promise<(() => Promise<void>) | void> {
  if (process.env.DATABASE_URL_TEST) return;

  const dir = await mkdtemp(join(tmpdir(), 'coursegen-pg-'));
  const port = await freePort();
  const server = new EmbeddedPostgres({
    databaseDir: join(dir, 'data'),
    user: 'coursegen',
    password: 'coursegen',
    port,
    persistent: false,
  });
  await server.initialise();
  await server.start();
  await server.createDatabase('coursegen_test');
  process.env.DATABASE_URL_TEST = `postgres://coursegen:coursegen@127.0.0.1:${port}/coursegen_test`;

  return async () => {
    await server.stop();
    await rm(dir, { recursive: true, force: true });
  };
}
