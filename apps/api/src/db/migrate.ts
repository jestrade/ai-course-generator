import { fileURLToPath } from 'node:url';
import { runner } from 'node-pg-migrate';

const migrationsDir = fileURLToPath(new URL('../../migrations', import.meta.url));

export async function runMigrations(
  databaseUrl: string,
  options: { schema?: string } = {},
): Promise<void> {
  await runner({
    databaseUrl,
    dir: migrationsDir,
    direction: 'up',
    migrationsTable: 'pgmigrations',
    // A private schema cannot clash with other migrations, so it skips the
    // database-wide advisory lock that would serialize parallel test files.
    ...(options.schema ? { schema: options.schema, createSchema: true, noLock: true } : {}),
    log: () => {},
  });
}
