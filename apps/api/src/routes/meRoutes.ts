import { configDtoSchema, roleSchema } from '@coursegen/shared';
import type { FastifyInstance } from 'fastify';
import type { LlmProvider } from '../ai/provider';
import { requireRole } from '../auth/requireRole';

export function registerMeRoutes(app: FastifyInstance, llm: LlmProvider): void {
  app.get('/api/me', { preHandler: requireRole(...roleSchema.options) }, async (request) => request.user);

  app.get('/api/config', async () => configDtoSchema.parse({ aiAvailable: llm.available }));
}
