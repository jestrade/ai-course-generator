import type { Role } from '@coursegen/shared';
import type { preHandlerAsyncHookHandler } from 'fastify';

export function requireRole(...roles: Role[]): preHandlerAsyncHookHandler {
  return async (request, reply) => {
    if (!request.user) return reply.code(401).send({ code: 'UNAUTHENTICATED' });
    if (!roles.includes(request.user.role)) return reply.code(403).send({ code: 'FORBIDDEN' });
  };
}
