import cookie from '@fastify/cookie';
import Fastify, { type FastifyInstance } from 'fastify';
import { registerAuthRoutes } from './auth/authRoutes';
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
}

export function buildApp(deps: AppDeps, options: { logger?: boolean } = {}): FastifyInstance {
  const app = Fastify({ logger: options.logger ?? false });
  app.register(cookie, { secret: deps.env.sessionSecret });
  registerSessionHook(app, deps.sessions);
  registerAuthRoutes(app, deps);
  registerMeRoutes(app);
  registerAdminUserRoutes(app, createUserAdminService(deps.users));
  return app;
}
