import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { withTestDb } from '../db/testDb';
import { createUserStore } from '../db/users';
import { AiRateLimitedError, createAiRateLimiter } from './aiRateLimiter';

const db = await withTestDb();
const users = createUserStore(db.pool);

beforeEach(() => db.reset());
afterAll(() => db.close());

const user = (sub: string) =>
  users.upsertFromGoogle({ sub, email: `${sub}@x.com`, emailVerified: true, name: sub }, new Set());

describe('createAiRateLimiter', () => {
  it('allows up to the hourly limit and then refuses', async () => {
    const me = await user('me');
    const limiter = createAiRateLimiter(db.pool, { perHour: 2 });
    await limiter.consume(me.id);
    await limiter.consume(me.id);
    await expect(limiter.consume(me.id)).rejects.toBeInstanceOf(AiRateLimitedError);
  });

  it('counts each user separately', async () => {
    const me = await user('me');
    const other = await user('other');
    const limiter = createAiRateLimiter(db.pool, { perHour: 1 });
    await limiter.consume(me.id);
    await expect(limiter.consume(other.id)).resolves.toBeUndefined();
  });

  it('lets the user through again once the hour has passed', async () => {
    const me = await user('me');
    let now = new Date();
    const limiter = createAiRateLimiter(db.pool, { perHour: 1, now: () => now });
    await limiter.consume(me.id);
    await expect(limiter.consume(me.id)).rejects.toBeInstanceOf(AiRateLimitedError);
    now = new Date(now.getTime() + 61 * 60_000);
    await expect(limiter.consume(me.id)).resolves.toBeUndefined();
  });

  it('never lets parallel calls pass the limit', async () => {
    const me = await user('me');
    const limiter = createAiRateLimiter(db.pool, { perHour: 3 });
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => limiter.consume(me.id)));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(3);
    expect(results.filter((r) => r.status === 'rejected').every((r) => r.reason instanceof AiRateLimitedError)).toBe(
      true,
    );
  });
});
