import { adminUserPatchSchema, adminUsersQuerySchema } from '@coursegen/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireRole } from '../auth/requireRole';
import { SelfChangeError, type UserAdminService } from '../services/userAdminService';

export function registerAdminUserRoutes(app: FastifyInstance, service: UserAdminService): void {
  const adminOnly = { preHandler: requireRole('admin') };

  app.get('/api/admin/users', adminOnly, async (request, reply) => {
    const query = adminUsersQuerySchema.safeParse(request.query);
    if (!query.success) return reply.code(400).send({ code: 'INVALID_REQUEST' });
    return service.list(query.data);
  });

  app.patch('/api/admin/users/:id', adminOnly, async (request, reply) => {
    const id = z.uuid().safeParse((request.params as { id: string }).id);
    if (!id.success) return reply.code(404).send({ code: 'NOT_FOUND' });
    const patch = adminUserPatchSchema.safeParse(request.body);
    if (!patch.success) return reply.code(400).send({ code: 'INVALID_REQUEST' });

    try {
      const updated = await service.update(request.user!.id, id.data, patch.data);
      return updated ?? reply.code(404).send({ code: 'NOT_FOUND' });
    } catch (error) {
      if (error instanceof SelfChangeError) return reply.code(409).send({ code: 'SELF_CHANGE' });
      throw error;
    }
  });
}
