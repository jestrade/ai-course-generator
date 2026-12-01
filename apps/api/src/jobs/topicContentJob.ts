import type { FastifyBaseLogger } from 'fastify';
import { buildTopicContentPrompt, topicContentSchema } from '../ai/prompts/topicContent.v1';
import type { LlmProvider } from '../ai/provider';
import type { CourseStore } from '../courses/courseStore';
import type { TopicStore, TopicWithCourse } from '../courses/topicStore';
import type { QuizStore } from '../quizzes/quizStore';
import type { JobQueue } from './jobQueue';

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
  quizzes: QuizStore;
  queue: JobQueue;
  llm: LlmProvider;
  log?: Pick<FastifyBaseLogger, 'warn'>;
}): (job: TopicContentJob) => Promise<void> {
  const { topics, courses, quizzes, queue, llm } = deps;

  /** Queues the topic's quiz job. If that fails, the quiz and the course fail; false means it failed. */
  async function enqueueQuiz(topicId: string, courseId: string, generation: number): Promise<boolean> {
    try {
      await queue.enqueueTopicQuiz([topicId], generation);
      return true;
    } catch (error) {
      deps.log?.warn({ err: error, topicId }, 'Could not enqueue the quiz job');
      await quizzes.markFailed(topicId);
      await courses.transition(courseId, ['generating'], 'failed', { error: TOPICS_FAILED_MESSAGE });
      return false;
    }
  }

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
          language: course.language,
          topicTitle: topic.title,
          topicSummary: topic.summary,
          allTopicTitles: found.allTopicTitles,
          position: topic.position,
        }),
        topicContentSchema,
      );
      if (await topics.markReady(topicId, content.sections)) {
        // Only the run that made the lesson ready gets here, so a retried lesson job never queues a second quiz.
        // The quiz belongs to the course's current run, which a retry may have advanced while this job ran.
        const quiz = await quizzes.findForJob(topicId);
        if (quiz && !(await enqueueQuiz(topicId, course.id, quiz.generation))) return;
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
