import cookie from '@fastify/cookie';
import Fastify, { type FastifyInstance } from 'fastify';
import { AiGenerationError, AiNotConfiguredError, type LlmProvider } from './ai/provider';
import { registerAuthRoutes } from './auth/authRoutes';
import { AiRateLimitedError } from './rateLimit/aiRateLimiter';
import type { GoogleIdentity } from './auth/googleIdentity';
import { registerSessionHook } from './auth/sessionHook';
import type { SessionService } from './db/sessions';
import type { UserStore } from './db/users';
import type { Env } from './env';
import { registerAdminUserRoutes } from './routes/adminUserRoutes';
import { registerMeRoutes } from './routes/meRoutes';
import { createUserAdminService } from './services/userAdminService';

export interface AppDeps {
  env: Env;
  users: UserStore;
  sessions: SessionService;
  google: GoogleIdentity;
  llm: LlmProvider;
}

export function buildApp(deps: AppDeps, options: { logger?: boolean } = {}): FastifyInstance {
  const app = Fastify({ logger: options.logger ?? false });
  app.register(cookie, { secret: deps.env.sessionSecret });
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AiNotConfiguredError) {
      return reply.code(503).send({ code: 'AI_NOT_CONFIGURED' });
    }
    if (error instanceof AiRateLimitedError) {
      return reply.code(429).send({ code: 'AI_RATE_LIMITED' });
    }
    if (error instanceof AiGenerationError) {
      request.log.warn({ err: error }, 'AI generation failed');
      return reply.code(502).send({ code: 'AI_FAILED' });
    }
    return reply.send(error); // Fastify's default handling
  });
  registerSessionHook(app, deps.sessions);
  registerAuthRoutes(app, deps);
  registerMeRoutes(app, deps.llm);
  registerAdminUserRoutes(app, createUserAdminService(deps.users));
  return app;
}
