import type { Role } from '@coursegen/shared';
import { createUnavailableProvider } from '../ai/unavailableProvider';
import type { AppDeps } from '../app';
import { createFakeGoogleIdentity } from '../auth/testing';
import { createCategoryStore } from '../courses/categoryStore';
import { createCourseStore } from '../courses/courseStore';
import { createTopicStore } from '../courses/topicStore';
import { createFakeQueue } from '../jobs/fakeQueue';
import { createAttemptStore } from '../quizzes/attemptStore';
import { createQuizStore } from '../quizzes/quizStore';
import { createCatalogStore } from '../learning/catalogStore';
import { createProgressStore } from '../learning/progressStore';
import { createRewardStore } from '../learning/rewardStore';
import type { Pool } from '../db/pool';
import { createSessionService } from '../db/sessions';
import { createUserStore } from '../db/users';
import { createAiRateLimiter } from '../rateLimit/aiRateLimiter';
import { createTestEnv } from './testEnv';

/** Real stores on the test database, fakes for the outside world. Override any piece. */
export function createTestDeps(pool: Pool, overrides: Partial<AppDeps> = {}): AppDeps {
  const env = overrides.env ?? createTestEnv();
  return {
    env,
    users: createUserStore(pool),
    sessions: createSessionService(pool),
    google: createFakeGoogleIdentity({ sub: 'test', email: 'test@x.com', emailVerified: true, name: 'Test' }),
    llm: createUnavailableProvider(),
    courses: createCourseStore(pool),
    categories: createCategoryStore(pool),
    rateLimiter: createAiRateLimiter(pool, { perHour: env.aiRateLimitPerHour }),
    topics: createTopicStore(pool),
    queue: createFakeQueue(),
    quizzes: createQuizStore(pool),
    attempts: createAttemptStore(pool),
    catalog: createCatalogStore(pool),
    progress: createProgressStore(pool),
    rewards: createRewardStore(pool),
    ...overrides,
  };
}

/** Creates a user with `role` and returns the cookies of a fresh session. */
export async function signInAs(deps: AppDeps, role: Role, sub: string = role) {
  const created = await deps.users.upsertFromGoogle(
    { sub, email: `${sub}@x.com`, emailVerified: true, name: sub },
    new Set(),
  );
  const user = (await deps.users.update(created.id, { role }))!;
  const session = await deps.sessions.create(user.id);
  return { user, cookies: { sid: session.id } };
}
