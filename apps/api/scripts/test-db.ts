/**
 * Starts a throwaway PostgreSQL (no Docker needed) and keeps it running until
 * stopped. Use it when the test run cannot start its own server, for example
 * inside a sandbox that forbids shared memory:
 *
 *   npm run test:db --workspace apps/api
 *   DATABASE_URL_TEST=postgres://coursegen:coursegen@127.0.0.1:54329/coursegen_test npm test
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';

const port = Number(process.env.TEST_DB_PORT ?? 54329);
const dir = await mkdtemp(join(tmpdir(), 'coursegen-pg-'));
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
console.log(`READY postgres://coursegen:coursegen@127.0.0.1:${port}/coursegen_test`);

async function shutdown(): Promise<void> {
  await server.stop();
  await rm(dir, { recursive: true, force: true });
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
setInterval(() => {}, 1 << 30);
