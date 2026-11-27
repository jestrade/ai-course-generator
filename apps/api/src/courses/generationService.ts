import type { FastifyBaseLogger } from 'fastify';
import type { JobQueue } from '../jobs/jobQueue';
import { MIN_TOPICS_TO_CONFIRM, type CourseRow, type CourseStore } from './courseStore';
import { isUpdating, MAX_COURSE_RETRIES } from './dto';
import {
  CourseNotFoundError,
  InvalidTransitionError,
  NoTopicsError,
  RetryLimitReachedError,
  UpdateInProgressError,
} from './errors';
import type { TopicStore } from './topicStore';

export const START_FAILED_MESSAGE = 'Could not start generation. Please retry.';

type CourseAction = (creatorId: string, courseId: string) => Promise<CourseRow>;

export interface GenerationService {
  confirm: CourseAction;
  retry: CourseAction;
  publish: CourseAction;
  unpublish: CourseAction;
}

export function createGenerationService(deps: {
  courses: CourseStore;
  topics: TopicStore;
  queue: JobQueue;
  now?: () => Date;
  log?: Pick<FastifyBaseLogger, 'error'>;
}): GenerationService {
  const { courses, topics, queue } = deps;
  const now = deps.now ?? (() => new Date());

  const load = async (creatorId: string, courseId: string) => {
    const course = await courses.findForCreator(courseId, creatorId);
    if (!course) throw new CourseNotFoundError();
    return course;
  };

  /** Enqueues after the status change committed; if that fails, the course becomes retryable. */
  const enqueueOrFail = async (courseId: string, topicIds: string[], generation: number) => {
    if (topicIds.length === 0) {
      await courses.transition(courseId, ['generating'], 'ready');
      return;
    }
    try {
      await queue.enqueueTopicContent(topicIds, generation);
    } catch (error) {
      deps.log?.error({ err: error, courseId }, 'Could not enqueue topic generation');
      await courses.transition(courseId, ['generating'], 'failed', { error: START_FAILED_MESSAGE });
    }
  };

  return {
    async confirm(creatorId, courseId) {
      const course = await load(creatorId, courseId);
      if (course.status !== 'draft') throw new InvalidTransitionError();
      if (isUpdating(course, now())) throw new UpdateInProgressError();
      if (course.draftTopics.length < MIN_TOPICS_TO_CONFIRM) throw new NoTopicsError();

      const topicIds = await courses.startGeneration(courseId, now());
      if (!topicIds) {
        const latest = await load(creatorId, courseId);
        throw latest.status === 'draft' ? new UpdateInProgressError() : new InvalidTransitionError();
      }
      await enqueueOrFail(courseId, topicIds, course.retryCount);
      return load(creatorId, courseId);
    },

    async retry(creatorId, courseId) {
      const course = await load(creatorId, courseId);
      if (course.status !== 'failed') throw new InvalidTransitionError();
      if (course.retryCount >= MAX_COURSE_RETRIES) throw new RetryLimitReachedError();

      const moved = await courses.transition(courseId, ['failed'], 'generating', {
        error: null,
        incrementRetry: true,
        generationStartedAt: now(),
      });
      if (!moved) throw new InvalidTransitionError();
      // The new run's number; jobs still queued from the previous run will see a mismatch and stop.
      const generation = course.retryCount + 1;
      await enqueueOrFail(courseId, await topics.resetForRetry(courseId), generation);
      return load(creatorId, courseId);
    },

    async publish(creatorId, courseId) {
      await load(creatorId, courseId);
      if (!(await courses.transition(courseId, ['ready'], 'published', { publishedAt: now() }))) {
        throw new InvalidTransitionError();
      }
      return load(creatorId, courseId);
    },

    async unpublish(creatorId, courseId) {
      await load(creatorId, courseId);
      if (!(await courses.transition(courseId, ['published'], 'ready', { publishedAt: null }))) {
        throw new InvalidTransitionError();
      }
      return load(creatorId, courseId);
    },
  };
}
