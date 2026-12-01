import type { FastifyBaseLogger } from 'fastify';
import { quizGenerationSchema } from '@coursegen/shared';
import { buildTopicQuizPrompt } from '../ai/prompts/topicQuiz.v1';
import type { LlmProvider } from '../ai/provider';
import type { CourseStore } from '../courses/courseStore';
import type { QuizJobContext, QuizStore } from '../quizzes/quizStore';
import { TOPICS_FAILED_MESSAGE } from './topicContentJob';

export interface TopicQuizJob {
  topicId: string;
  /** The course run this job belongs to; a different current run means the job is stale. */
  generation: number;
  /** True when the queue will not retry this job again if it fails now. */
  isLastAttempt: boolean;
}

/**
 * Generates one topic's quiz from its ready lesson. Safe to run more than once: a quiz that is
 * not pending, a lesson that is not ready, a course that is no longer generating, or a job from
 * an earlier run is skipped without touching anything.
 */
export function createTopicQuizHandler(deps: {
  quizzes: QuizStore;
  courses: CourseStore;
  llm: LlmProvider;
  log?: Pick<FastifyBaseLogger, 'warn'>;
}): (job: TopicQuizJob) => Promise<void> {
  const { quizzes, courses, llm } = deps;

  return async ({ topicId, generation, isLastAttempt }) => {
    let found: QuizJobContext | null = null;
    try {
      found = await quizzes.findForJob(topicId);
      if (
        !found ||
        found.quizStatus !== 'pending' ||
        found.lessonStatus !== 'ready' ||
        found.courseStatus !== 'generating' ||
        found.generation !== generation
      ) {
        return;
      }
      const quiz = await llm.generateStructured(
        buildTopicQuizPrompt({
          courseTitle: found.courseTitle ?? '',
          level: found.level,
          category: found.categoryName,
          language: found.language,
          topicTitle: found.topicTitle,
          sections: found.sections,
        }),
        quizGenerationSchema,
      );
      if (await quizzes.markReady(topicId, quiz.questions)) {
        await courses.completeIfAllTopicsReady(found.courseId);
      }
    } catch (error) {
      deps.log?.warn({ err: error, topicId, isLastAttempt }, 'Quiz generation failed');
      // Without `found` (the lookup itself failed) the stall sweeper recovers the course later.
      if (isLastAttempt && found) {
        await quizzes.markFailed(topicId);
        await courses.transition(found.courseId, ['generating'], 'failed', { error: TOPICS_FAILED_MESSAGE });
      }
      throw error;
    }
  };
}
