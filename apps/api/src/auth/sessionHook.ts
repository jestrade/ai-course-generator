import type { UserDto } from '@coursegen/shared';
import type { FastifyInstance } from 'fastify';
import type { SessionService } from '../db/sessions';

declare module 'fastify' {
  interface FastifyRequest {
    user: UserDto | null;
  }
}

export const SESSION_COOKIE = 'sid';

/** Resolves the `sid` cookie to `request.user` (or null) before every handler. */
export function registerSessionHook(app: FastifyInstance, sessions: SessionService): void {
  app.decorateRequest('user', null);
  app.addHook('onRequest', async (request) => {
    const sid = request.cookies[SESSION_COOKIE];
    request.user = sid ? await sessions.resolve(sid) : null;
  });
}
