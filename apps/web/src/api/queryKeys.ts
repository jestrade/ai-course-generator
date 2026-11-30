import type { CatalogQuery } from '@coursegen/shared';
import type { QueryClient } from '@tanstack/react-query';

/** Every learner query lives under `['learn']` so one invalidation refreshes them all. */
export const LEARN_KEY = ['learn'] as const;

export const qk = {
  config: ['config'] as const,
  categories: ['categories'] as const,
  catalog: (filter: CatalogQuery) => [...LEARN_KEY, 'catalog', filter] as const,
  learnerCourse: (id: string) => [...LEARN_KEY, 'course', id] as const,
  learnerTopic: (id: string) => [...LEARN_KEY, 'topic', id] as const,
  learnerQuiz: (id: string) => [...LEARN_KEY, 'quiz', id] as const,
  rewards: ['rewards'] as const,
  creatorCourses: ['creator', 'courses'] as const,
  creatorCourse: (id: string) => ['creator', 'course', id] as const,
};

/** A learning mutation changes progress, locks and stars: refresh all three. */
export function invalidateLearning(queryClient: QueryClient): Promise<unknown> {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: LEARN_KEY }),
    queryClient.invalidateQueries({ queryKey: qk.rewards }),
  ]);
}
