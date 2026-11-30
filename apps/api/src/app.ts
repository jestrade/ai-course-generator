import cookie from '@fastify/cookie';
import Fastify, { type FastifyInstance } from 'fastify';
import { AiGenerationError, AiNotConfiguredError, type LlmProvider } from './ai/provider';
import { registerAuthRoutes } from './auth/authRoutes';
import type { CategoryStore } from './courses/categoryStore';
import type { CourseStore } from './courses/courseStore';
import { createDraftingService } from './courses/draftingService';
import { CourseError } from './courses/errors';
import { createGenerationService } from './courses/generationService';
import type { TopicStore } from './courses/topicStore';
import type { JobQueue } from './jobs/jobQueue';
import type { AttemptStore } from './quizzes/attemptStore';
import type { QuizStore } from './quizzes/quizStore';
import type { CatalogStore } from './learning/catalogStore';
import { createLearningService } from './learning/learningService';
import type { ProgressStore } from './learning/progressStore';
import type { RewardStore } from './learning/rewardStore';
import { registerLearnRoutes } from './routes/learnRoutes';
import { AiRateLimitedError, type AiRateLimiter } from './rateLimit/aiRateLimiter';
import { registerCourseRoutes } from './routes/courseRoutes';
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
  courses: CourseStore;
  categories: CategoryStore;
  rateLimiter: AiRateLimiter;
  topics: TopicStore;
  queue: JobQueue;
  quizzes: QuizStore;
  attempts: AttemptStore;
  catalog: CatalogStore;
  progress: ProgressStore;
  rewards: RewardStore;
}

export function buildApp(deps: AppDeps, options: { logger?: boolean } = {}): FastifyInstance {
  const app = Fastify({ logger: options.logger ?? false });
  app.register(cookie, { secret: deps.env.sessionSecret });
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof CourseError) {
      return reply.code(error.statusCode).send({ code: error.code });
    }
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
  registerCourseRoutes(app, {
    courses: deps.courses,
    categories: deps.categories,
    topics: deps.topics,
    drafting: createDraftingService(deps),
    generation: createGenerationService({ ...deps, log: app.log }),
  });
  registerLearnRoutes(app, createLearningService(deps));
  registerAdminUserRoutes(app, createUserAdminService(deps.users));
  return app;
}
