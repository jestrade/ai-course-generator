import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { withTestDb } from './testDb';

const db = await withTestDb();

beforeEach(() => db.reset());
afterAll(() => db.close());

const insertUser = (sub: string, email: string, role = 'student') =>
  db.pool.query(
    'insert into users (google_sub, email, name, role) values ($1, $2, $3, $4) returning id',
    [sub, email, 'Test', role],
  );

describe('withTestDb', () => {
  it('lets several test databases migrate at the same time', async () => {
    const others = await Promise.all([withTestDb(), withTestDb(), withTestDb()]);
    await Promise.all(others.map((other) => other.close()));
  });
});

describe('schema', () => {
  it('rejects a course language outside en and es', async () => {
    const { rows } = await insertUser('s1', 'a@x.com', 'creator');
    const { rows: cats } = await db.pool.query('select id from categories limit 1');
    const insert = (language: string | null) =>
      db.pool.query(
        `insert into courses (creator_id, idea, level, category_id, language)
         values ($1, 'idea', 'beginner', $2, $3)`,
        [rows[0].id, cats[0].id, language],
      );
    await expect(insert('fr')).rejects.toThrow();
    await insert('es');
    await insert(null);
  });

  it('rejects a role outside student, creator, admin', async () => {
    await expect(insertUser('s1', 'a@x.com', 'owner')).rejects.toThrow();
  });

  it('rejects two users with the same email', async () => {
    await insertUser('s1', 'a@x.com');
    await expect(insertUser('s2', 'a@x.com')).rejects.toThrow();
  });

  it('removes sessions when their user is deleted', async () => {
    const { rows } = await insertUser('s1', 'a@x.com');
    await db.pool.query(
      "insert into sessions (id_hash, user_id, expires_at) values ('h', $1, now() + interval '1 day')",
      [rows[0].id],
    );
    await db.pool.query('delete from users where id = $1', [rows[0].id]);
    const left = await db.pool.query('select 1 from sessions');
    expect(left.rowCount).toBe(0);
  });
});
