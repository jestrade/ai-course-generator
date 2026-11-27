import { describe, expect, it } from 'vitest';
import { loadEnv } from './env';

const valid = {
  DATABASE_URL: 'postgres://u:p@localhost:5432/db',
  SESSION_SECRET: 'x'.repeat(32),
  GOOGLE_CLIENT_ID: 'client-id',
  GOOGLE_CLIENT_SECRET: 'client-secret',
  APP_BASE_URL: 'http://localhost:5173',
};

describe('loadEnv', () => {
  it('normalizes ADMIN_EMAILS to a lowercase set', () => {
    const env = loadEnv({ ...valid, ADMIN_EMAILS: ' Admin@X.com , b@y.com ' });
    expect(env.adminEmails).toEqual(new Set(['admin@x.com', 'b@y.com']));
  });

  it('defaults ADMIN_EMAILS to an empty set and PORT to 3000', () => {
    const env = loadEnv(valid);
    expect(env.adminEmails.size).toBe(0);
    expect(env.port).toBe(3000);
  });

  it('defaults the AI rate limit to 20 per hour', () => {
    expect(loadEnv(valid).aiRateLimitPerHour).toBe(20);
    expect(loadEnv({ ...valid, AI_RATE_LIMIT_PER_HOUR: '5' }).aiRateLimitPerHour).toBe(5);
    expect(loadEnv({ ...valid, AI_RATE_LIMIT_PER_HOUR: '' }).aiRateLimitPerHour).toBe(20);
  });

  it.each(['0', 'abc', '-1', '2.5'])('rejects AI_RATE_LIMIT_PER_HOUR=%s', (value) => {
    expect(() => loadEnv({ ...valid, AI_RATE_LIMIT_PER_HOUR: value })).toThrow(/AI_RATE_LIMIT_PER_HOUR/);
  });

  it('reports no AI provider when none is configured', () => {
    expect(loadEnv(valid).ai).toEqual({ provider: 'none' });
  });

  it('includes the configured AI provider', () => {
    const env = loadEnv({ ...valid, GEMINI_API_KEY: 'k', GEMINI_MODEL: 'm' });
    expect(env.ai).toEqual({ provider: 'gemini', apiKey: 'k', model: 'm' });
  });

  it('names the missing variable when DATABASE_URL is absent', () => {
    const { DATABASE_URL: _omitted, ...rest } = valid;
    expect(() => loadEnv(rest)).toThrow(/DATABASE_URL/);
  });

  it('rejects a SESSION_SECRET shorter than 32 characters', () => {
    expect(() => loadEnv({ ...valid, SESSION_SECRET: 'short-secret' })).toThrow(/SESSION_SECRET/);
  });

  it('lists every invalid variable in one error', () => {
    expect(() => loadEnv({ ...valid, SESSION_SECRET: 'x', GOOGLE_CLIENT_ID: '' })).toThrow(
      /SESSION_SECRET[\s\S]*GOOGLE_CLIENT_ID/,
    );
  });

  it('marks cookies secure only for https APP_BASE_URL', () => {
    expect(loadEnv({ ...valid, APP_BASE_URL: 'https://a.com' }).secureCookies).toBe(true);
    expect(loadEnv({ ...valid, APP_BASE_URL: 'http://localhost:5173' }).secureCookies).toBe(false);
  });
});
