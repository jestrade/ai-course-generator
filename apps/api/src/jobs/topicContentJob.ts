import type { FastifyBaseLogger } from 'fastify';
import { buildTopicContentPrompt, topicContentSchema } from '../ai/prompts/topicContent.v1';
import type { LlmProvider } from '../ai/provider';
import type { CourseStore } from '../courses/courseStore';
import type { TopicStore, TopicWithCourse } from '../courses/topicStore';

export const TOPICS_FAILED_MESSAGE = 'Some topics could not be generated. Please retry.';

export interface TopicContentJob {
  topicId: string;
  /** The course run this job belongs to; a different current run means the job is stale. */
  generation: number;
  /** True when the queue will not retry this job again if it fails now. */
  isLastAttempt: boolean;
}

/**
 * Generates one topic's content. Safe to run more than once for the same topic: a topic
 * that is no longer pending, a course that is no longer generating, or a job from an
 * earlier run is skipped without touching anything.
 */
export function createTopicContentHandler(deps: {
  topics: TopicStore;
  courses: CourseStore;
  llm: LlmProvider;
  log?: Pick<FastifyBaseLogger, 'warn'>;
}): (job: TopicContentJob) => Promise<void> {
  const { topics, courses, llm } = deps;

  return async ({ topicId, generation, isLastAttempt }) => {
    let found: TopicWithCourse | null = null;
    try {
      found = await topics.findWithCourse(topicId);
      if (
        !found ||
        found.topic.status !== 'pending' ||
        found.course.status !== 'generating' ||
        found.course.generation !== generation
      ) {
        return;
      }
      const { topic, course } = found;
      const content = await llm.generateStructured(
        buildTopicContentPrompt({
          courseTitle: course.title ?? '',
          level: course.level,
          category: course.categoryName,
          topicTitle: topic.title,
          topicSummary: topic.summary,
          allTopicTitles: found.allTopicTitles,
          position: topic.position,
        }),
        topicContentSchema,
      );
      if (await topics.markReady(topicId, content.sections)) {
        await courses.completeIfAllTopicsReady(course.id);
      }
    } catch (error) {
      deps.log?.warn({ err: error, topicId, isLastAttempt }, 'Topic generation failed');
      // Without `found` (the lookup itself failed) the stall sweeper recovers the course later.
      if (isLastAttempt && found) {
        await topics.markFailed(topicId);
        await courses.transition(found.course.id, ['generating'], 'failed', { error: TOPICS_FAILED_MESSAGE });
      }
      throw error;
    }
  };
}
