import { configDtoSchema, roleSchema } from '@coursegen/shared';
import type { FastifyInstance } from 'fastify';
import { requireRole } from '../auth/requireRole';

export function registerMeRoutes(app: FastifyInstance): void {
  app.get('/api/me', { preHandler: requireRole(...roleSchema.options) }, async (request) => request.user);

  // The AI plan replaces the constant with the configured provider's availability.
  app.get('/api/config', async () => configDtoSchema.parse({ aiAvailable: false }));
}
