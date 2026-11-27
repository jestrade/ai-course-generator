import { z } from 'zod';
import { loadAiConfig, type AiConfig } from './ai/config';

export interface Env {
  port: number;
  databaseUrl: string;
  sessionSecret: string;
  googleClientId: string;
  googleClientSecret: string;
  appBaseUrl: string;
  adminEmails: ReadonlySet<string>;
  secureCookies: boolean;
  ai: AiConfig;
  aiRateLimitPerHour: number;
}

const rawSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().min(1),
  SESSION_SECRET: z.string().min(32),
  GOOGLE_CLIENT_ID: z.string().min(1),
  GOOGLE_CLIENT_SECRET: z.string().min(1),
  APP_BASE_URL: z.url(),
  ADMIN_EMAILS: z.string().default(''),
  AI_RATE_LIMIT_PER_HOUR: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.coerce.number().int().positive().default(20),
  ),
});

export function loadEnv(raw: Record<string, string | undefined>): Env {
  const parsed = rawSchema.safeParse(raw);
  if (!parsed.success) {
    const problems = parsed.error.issues.map(
      (issue) => `${issue.path.join('.')}: ${issue.message}`,
    );
    throw new Error(`Invalid environment:\n${problems.join('\n')}`);
  }
  const env = parsed.data;
  return {
    port: env.PORT,
    databaseUrl: env.DATABASE_URL,
    sessionSecret: env.SESSION_SECRET,
    googleClientId: env.GOOGLE_CLIENT_ID,
    googleClientSecret: env.GOOGLE_CLIENT_SECRET,
    appBaseUrl: env.APP_BASE_URL.replace(/\/$/, ''),
    adminEmails: new Set(
      env.ADMIN_EMAILS.split(',')
        .map((email) => email.trim().toLowerCase())
        .filter(Boolean),
    ),
    secureCookies: env.APP_BASE_URL.startsWith('https://'),
    ai: loadAiConfig(raw),
    aiRateLimitPerHour: env.AI_RATE_LIMIT_PER_HOUR,
  };
}
