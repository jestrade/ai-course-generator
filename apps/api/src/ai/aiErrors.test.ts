import { afterAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { buildApp } from '../app';
import { createFakeGoogleIdentity } from '../auth/testing';
import { createSessionService } from '../db/sessions';
import { withTestDb } from '../db/testDb';
import { createUserStore } from '../db/users';
import { createTestDeps } from '../test/testDeps';
import { createTestEnv } from '../test/testEnv';
import { AiRateLimitedError } from '../rateLimit/aiRateLimiter';
import { AiGenerationError } from './provider';
import { createUnavailableProvider } from './unavailableProvider';

const db = await withTestDb();
const llm = createUnavailableProvider();
const app = buildApp({
  ...createTestDeps(db.pool),
  env: createTestEnv(),
  users: createUserStore(db.pool),
  sessions: createSessionService(db.pool),
  google: createFakeGoogleIdentity({ sub: 'x', email: 'x@x.com', emailVerified: true, name: 'X' }),
  llm,
});
app.get('/test/ai-needed', async () => llm.generateStructured('hello', z.string()));
app.get('/test/ai-fails', async () => {
  throw new AiGenerationError('internal detail: prompt text and stack');
});
app.get('/test/rate-limited', async () => {
  throw new AiRateLimitedError();
});
app.get('/test/other-error', async () => {
  throw new Error('plain bug');
});

afterAll(async () => {
  await app.close();
  await db.close();
});

describe('AI error mapping', () => {
  it('answers 503 AI_NOT_CONFIGURED when AI is needed but not configured', async () => {
    const res = await app.inject({ method: 'GET', url: '/test/ai-needed' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ code: 'AI_NOT_CONFIGURED' });
  });

  it('answers 502 AI_FAILED without leaking the error message', async () => {
    const res = await app.inject({ method: 'GET', url: '/test/ai-fails' });
    expect(res.statusCode).toBe(502);
    expect(res.json()).toEqual({ code: 'AI_FAILED' });
    expect(res.body).not.toContain('internal detail');
  });

  it('answers 429 AI_RATE_LIMITED when the creator is over the hourly limit', async () => {
    const res = await app.inject({ method: 'GET', url: '/test/rate-limited' });
    expect(res.statusCode).toBe(429);
    expect(res.json()).toEqual({ code: 'AI_RATE_LIMITED' });
  });

  it('leaves other errors to Fastify as a 500', async () => {
    const res = await app.inject({ method: 'GET', url: '/test/other-error' });
    expect(res.statusCode).toBe(500);
  });
});
