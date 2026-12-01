import { MAX_LESSON_SECTIONS, sectionSchema, type Section } from '@coursegen/shared';
import type { FastifyBaseLogger } from 'fastify';
import { z } from 'zod';
import { buildTopicOutlinePrompt, topicOutlineSchema, type TopicOutline } from '../ai/prompts/topicOutline.v1';
import { buildTopicPartPrompt, topicPartSchema } from '../ai/prompts/topicPart.v1';
import type { LlmProvider } from '../ai/provider';
import type { CourseStore } from '../courses/courseStore';
import type { TopicStore, TopicWithCourse } from '../courses/topicStore';
import type { QuizStore } from '../quizzes/quizStore';
import type { JobQueue } from './jobQueue';

export const TOPICS_FAILED_MESSAGE = 'Some topics could not be generated. Please retry.';

/** Rounds in a row that may store nothing before the job gives up instead of looping. */
const MAX_ROUNDS_WITHOUT_PROGRESS = 2;

export interface TopicContentJob {
  topicId: string;
  /** The course run this job belongs to; a different current run means the job is stale. */
  generation: number;
  /** True when the queue will not retry this job again if it fails now. */
  isLastAttempt: boolean;
}

const lessonSchema = z.array(sectionSchema).max(MAX_LESSON_SECTIONS);

/** The finished lesson: each part's heading from the outline, then that part's sections. */
function buildLesson(outline: TopicOutline, parts: Section[][]): Section[] {
  return lessonSchema.parse(
    outline.parts.flatMap((part, index): Section[] => [{ type: 'heading', text: part.heading }, ...(parts[index] ?? [])]),
  );
}

/** How much of the lesson is stored: the outline counts as one step, then each part. */
function stepsStored(topic: TopicWithCourse['topic']): number {
  return (topic.outline ? 1 : 0) + topic.parts.length;
}

/** The topic still needs its lesson, and the job belongs to the course's current run. */
function isCurrent(found: TopicWithCourse | null, generation: number): found is TopicWithCourse {
  return (
    !!found && found.topic.status === 'pending' && found.course.status === 'generating' && found.course.generation === generation
  );
}

/**
 * Writes one topic's lesson as an outline call, then one call per part. Progress is stored on
 * the topic after every call and the topic is re-read before every call, so a retried or
 * overlapping job resumes from the first missing part and never rewrites what is stored.
 * A topic that is no longer pending, a course that is no longer generating, or a job from an
 * earlier run stops without asking the AI for anything more.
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

  /** Asks for the next missing piece (the outline, or the first missing part) and stores it. */
  async function writeNextStep({ topic, course, allTopicTitles }: TopicWithCourse): Promise<void> {
    const common = { courseTitle: course.title ?? '', level: course.level, category: course.categoryName, language: course.language };
    if (!topic.outline) {
      const outline = await llm.generateStructured(
        buildTopicOutlinePrompt({
          ...common,
          topicTitle: topic.title,
          topicSummary: topic.summary,
          allTopicTitles,
          position: topic.position,
        }),
        topicOutlineSchema,
      );
      // False means another job stored an outline first; the caller's re-read picks that one up.
      await topics.saveOutline(topic.id, outline);
      return;
    }
    const partIndex = topic.parts.length;
    const part = await llm.generateStructured(
      buildTopicPartPrompt({ ...common, topicTitle: topic.title, outline: topic.outline, partIndex }),
      topicPartSchema(topic.outline.needsCode),
    );
    // False means another job stored this part first; the caller's re-read continues after it.
    await topics.savePart(topic.id, partIndex, part.sections);
  }

  /**
   * Fails the topic and its course after the last attempt, but only while the job still belongs to
   * the course's current run; a stale job must not fail a run it no longer owns. If the re-read
   * itself fails nothing is marked, and the stall sweeper recovers the course later.
   */
  async function failIfStillCurrent(topicId: string, generation: number): Promise<void> {
    let latest: TopicWithCourse | null;
    try {
      latest = await topics.findWithCourse(topicId);
    } catch (readError) {
      deps.log?.warn({ err: readError, topicId }, 'Could not re-read the topic to fail it');
      return;
    }
    if (!isCurrent(latest, generation)) return;
    await topics.markFailed(topicId);
    await courses.transition(latest.course.id, ['generating'], 'failed', { error: TOPICS_FAILED_MESSAGE });
  }

  return async ({ topicId, generation, isLastAttempt }) => {
    try {
      let found = await topics.findWithCourse(topicId);
      if (!isCurrent(found, generation)) return;
      let roundsWithoutProgress = 0;
      for (;;) {
        const { topic, course } = found;
        if (topic.outline && topic.parts.length >= topic.outline.parts.length) {
          if (await topics.markReady(topicId, buildLesson(topic.outline, topic.parts))) {
            // Only the run that made the lesson ready gets here, so a retried lesson job never queues a second quiz.
            // The quiz belongs to the course's current run, which a retry may have advanced while this job ran.
            const quiz = await quizzes.findForJob(topicId);
            if (quiz && !(await enqueueQuiz(topicId, course.id, quiz.generation))) return;
            await courses.completeIfAllTopicsReady(course.id);
          }
          return;
        }
        const before = stepsStored(topic);
        await writeNextStep(found);
        found = await topics.findWithCourse(topicId);
        if (!isCurrent(found, generation)) return;
        // A lost race still counts as progress: the other job's write shows up in the re-read.
        roundsWithoutProgress = stepsStored(found.topic) > before ? 0 : roundsWithoutProgress + 1;
        if (roundsWithoutProgress > MAX_ROUNDS_WITHOUT_PROGRESS) {
          throw new Error(`The lesson for topic ${topicId} is making no progress`);
        }
      }
    } catch (error) {
      deps.log?.warn({ err: error, topicId, isLastAttempt }, 'Topic generation failed');
      // The stored outline and parts stay, so a course retry resumes from them.
      if (isLastAttempt) await failIfStillCurrent(topicId, generation);
      throw error;
    }
  };
}
