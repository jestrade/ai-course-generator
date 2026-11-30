import { catalogQuerySchema, progressInputSchema, quizAttemptInputSchema, roleSchema } from '@coursegen/shared';
import type { FastifyInstance } from 'fastify';
import { requireRole } from '../auth/requireRole';
import type { LearningService } from '../learning/learningService';

type Params = { id: string };

/** Learner routes. Any signed-in role may learn; only published courses are visible. */
export function registerLearnRoutes(app: FastifyInstance, learning: LearningService): void {
  const signedIn = { preHandler: requireRole(...roleSchema.options) };
  const invalid = { code: 'INVALID_REQUEST' };

  app.get('/api/learn/courses', signedIn, async (request, reply) => {
    const query = catalogQuerySchema.safeParse(request.query);
    if (!query.success) return reply.code(400).send(invalid);
    return learning.catalog(request.user!.id, query.data);
  });

  app.get<{ Params: Params }>('/api/learn/courses/:id', signedIn, async (request) =>
    learning.course(request.user!.id, request.params.id),
  );

  app.get<{ Params: Params }>('/api/learn/topics/:id', signedIn, async (request) =>
    learning.topic(request.user!.id, request.params.id),
  );

  app.put<{ Params: Params }>('/api/learn/topics/:id/progress', signedIn, async (request, reply) => {
    const input = progressInputSchema.safeParse(request.body);
    if (!input.success) return reply.code(400).send(invalid);
    return learning.saveProgress(request.user!.id, request.params.id, input.data.lastSectionIndex);
  });

  app.post<{ Params: Params }>('/api/learn/topics/:id/complete', signedIn, async (request) =>
    learning.complete(request.user!.id, request.params.id),
  );

  app.get<{ Params: Params }>('/api/learn/topics/:id/quiz', signedIn, async (request) =>
    learning.quiz(request.user!.id, request.params.id),
  );

  app.post<{ Params: Params }>('/api/learn/topics/:id/quiz/attempts', signedIn, async (request, reply) => {
    const input = quizAttemptInputSchema.safeParse(request.body);
    if (!input.success) return reply.code(400).send(invalid);
    return learning.submitQuiz(request.user!.id, request.params.id, input.data.answers);
  });

  app.get('/api/me/rewards', signedIn, async (request) => learning.rewards(request.user!.id));
}
