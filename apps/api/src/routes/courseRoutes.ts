import { chatMessageInputSchema, createCourseInputSchema, roleSchema } from '@coursegen/shared';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { z } from 'zod';
import { requireRole } from '../auth/requireRole';
import type { CategoryStore } from '../courses/categoryStore';
import type { CourseStore } from '../courses/courseStore';
import type { DraftingService } from '../courses/draftingService';
import { toCourseDetailDto, toCourseSummaryDto } from '../courses/dto';
import { CourseNotFoundError } from '../courses/errors';

export interface CourseRouteDeps {
  courses: CourseStore;
  categories: CategoryStore;
  drafting: DraftingService;
}

type Params = { id: string };

function parseBody<T>(schema: z.ZodType<T>, body: unknown, reply: FastifyReply): T | undefined {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    void reply.code(400).send({ code: 'INVALID_REQUEST' });
    return undefined;
  }
  return parsed.data;
}

export function registerCourseRoutes(app: FastifyInstance, deps: CourseRouteDeps): void {
  const { courses, categories, drafting } = deps;
  const signedIn = { preHandler: requireRole(...roleSchema.options) };
  const creatorOnly = { preHandler: requireRole('creator') };

  const detail = async (courseId: string, creatorId: string) => {
    const row = await courses.findForCreator(courseId, creatorId);
    if (!row) throw new CourseNotFoundError();
    return toCourseDetailDto(row, await courses.messages(row.id), []);
  };

  app.get('/api/categories', signedIn, async () => categories.list());

  app.post('/api/courses', creatorOnly, async (request, reply) => {
    const input = parseBody(createCourseInputSchema, request.body, reply);
    if (!input) return reply;
    const id = await drafting.start(request.user!.id, input);
    return reply.code(201).send(await detail(id, request.user!.id));
  });

  app.get('/api/creator/courses', creatorOnly, async (request) =>
    (await courses.listForCreator(request.user!.id)).map(toCourseSummaryDto),
  );

  app.get<{ Params: Params }>('/api/courses/:id', creatorOnly, async (request) =>
    detail(request.params.id, request.user!.id),
  );

  app.post<{ Params: Params }>('/api/courses/:id/messages', creatorOnly, async (request, reply) => {
    const input = parseBody(chatMessageInputSchema, request.body, reply);
    if (!input) return reply;
    await drafting.sendMessage(request.user!.id, request.params.id, input.content);
    return detail(request.params.id, request.user!.id);
  });
}
