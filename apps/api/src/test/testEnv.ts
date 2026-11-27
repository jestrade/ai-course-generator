import { loadEnv, type Env } from '../env';

export function createTestEnv(overrides: Record<string, string> = {}): Env {
  return loadEnv({
    DATABASE_URL: 'postgres://unused:unused@127.0.0.1:5432/unused',
    SESSION_SECRET: 'test-secret-test-secret-test-secret-123',
    GOOGLE_CLIENT_ID: 'test-client-id',
    GOOGLE_CLIENT_SECRET: 'test-client-secret',
    APP_BASE_URL: 'http://localhost:5173',
    ...overrides,
  });
}
