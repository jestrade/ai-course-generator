import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { runMigrations } from './migrate';
import { createPool, type Pool } from './pool';

export interface TestDb {
  pool: Pool;
  reset(): Promise<void>;
  close(): Promise<void>;
}

/**
 * Gives a test file its own schema in the test database, so files running in
 * parallel never see each other's rows.
 */
export async function withTestDb(): Promise<TestDb> {
  const url = process.env.DATABASE_URL_TEST;
  if (!url) throw new Error('DATABASE_URL_TEST is not set (the Vitest globalSetup sets it)');

  const schema = `t_${randomBytes(6).toString('hex')}`;
  await runMigrations(url, { schema });
  const pool = createPool(url, { options: `-c search_path=${schema}` });

  return {
    pool,
    async reset() {
      await pool.query('truncate sessions, users cascade');
    },
    async close() {
      await pool.end();
      const admin = new pg.Client({ connectionString: url });
      await admin.connect();
      await admin.query(`drop schema if exists ${schema} cascade`);
      await admin.end();
    },
  };
}
