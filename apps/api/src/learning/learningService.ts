import {
  badgesFor,
  learnerQuestionSchema,
  newlyEarnedBadges,
  nextBadge,
  STARS_PER_COURSE,
  STARS_PER_TOPIC,
  topicPercent,
  type CatalogCourseDto,
  type CatalogQuery,
  type CompletionResultDto,
  type CourseProgressDto,
  type LearnerCourseDto,
  type LearnerQuizDto,
  type LearnerTopicDto,
  type LearnerTopicSummaryDto,
  type QuizResultDto,
  type RewardsDto,
} from '@coursegen/shared';
import { CourseNotFoundError } from '../courses/errors';
import type { AttemptStore } from '../quizzes/attemptStore';
import { InvalidAnswersError, QuizNotAvailableError, TopicNotCompletedError } from '../quizzes/errors';
import { gradeAttempt } from '../quizzes/grading';
import type { QuizStore } from '../quizzes/quizStore';
import type { CatalogStore, PublishedCourse, PublishedTopic } from './catalogStore';
import { NotFinishedError, SectionOutOfRangeError, TopicLockedError } from './errors';
import type { ProgressStore, TopicProgress } from './progressStore';
import type { RewardStore } from './rewardStore';

export interface LearningService {
  catalog(userId: string, filter: CatalogQuery): Promise<CatalogCourseDto[]>;
  course(userId: string, courseId: string): Promise<LearnerCourseDto>;
  topic(userId: string, topicId: string): Promise<LearnerTopicDto>;
  saveProgress(userId: string, topicId: string, index: number): Promise<LearnerTopicSummaryDto>;
  complete(userId: string, topicId: string): Promise<CompletionResultDto>;
  quiz(userId: string, topicId: string): Promise<LearnerQuizDto>;
  submitQuiz(userId: string, topicId: string, answers: number[]): Promise<QuizResultDto>;
  rewards(userId: string): Promise<RewardsDto>;
}

function courseProgress(completedTopics: number, topicCount: number): CourseProgressDto {
  const done = topicCount > 0 && completedTopics >= topicCount;
  return {
    completedTopics,
    topicCount,
    percent: topicCount === 0 ? 0 : Math.floor((completedTopics / topicCount) * 100),
    state: done ? 'completed' : completedTopics > 0 ? 'in_progress' : 'new',
  };
}

function summarize(
  topic: PublishedTopic,
  progress: TopicProgress | undefined,
  locked: boolean,
  quizBestScore: number | null,
): LearnerTopicSummaryDto {
  const completed = progress?.completed ?? false;
  const lastSectionIndex = progress?.lastSectionIndex ?? null;
  return {
    id: topic.id,
    position: topic.position,
    title: topic.title,
    summary: topic.summary,
    sectionCount: topic.sections.length,
    lastSectionIndex,
    percent: topicPercent(lastSectionIndex, topic.sections.length, completed),
    completed,
    locked,
    hasQuiz: topic.hasQuiz,
    quizBestScore,
  };
}

const courseFields = (course: PublishedCourse) => ({
  id: course.id,
  title: course.title,
  level: course.level,
  language: course.language,
  category: course.category,
  topicCount: course.topicCount,
  publishedAt: course.publishedAt.toISOString(),
});

export function createLearningService(deps: {
  catalog: CatalogStore;
  progress: ProgressStore;
  rewards: RewardStore;
  quizzes: QuizStore;
  attempts: AttemptStore;
}): LearningService {
  const { catalog, progress, rewards, quizzes, attempts } = deps;

  /** Loads a published topic and enforces the unlock rule: the previous topic must be completed. */
  const openTopic = async (userId: string, topicId: string) => {
    const found = await catalog.findPublishedTopic(topicId);
    if (!found) throw new CourseNotFoundError();
    const mine = await progress.forCourse(userId, found.courseId);
    if (found.previousTopicId && !mine.get(found.previousTopicId)?.completed) throw new TopicLockedError();
    return { ...found, own: mine.get(topicId) };
  };

  /** A quiz opens for a completed topic that has a ready quiz, in that order of checks. */
  const openQuiz = async (userId: string, topicId: string) => {
    const opened = await openTopic(userId, topicId);
    if (!opened.own?.completed) throw new TopicNotCompletedError();
    const questions = await quizzes.readyQuestions(topicId);
    if (!questions) throw new QuizNotAvailableError();
    return { ...opened, questions };
  };

  const bestScoreOf = async (userId: string, topicId: string) =>
    (await attempts.bestScores(userId, [topicId])).get(topicId) ?? null;

  return {
    async catalog(userId, filter) {
      const rows = await catalog.listPublished(filter, userId);
      return rows.map((row) => ({ ...courseFields(row), progress: courseProgress(row.completedTopics, row.topicCount) }));
    },

    async course(userId, courseId) {
      const found = await catalog.findPublished(courseId);
      if (!found) throw new CourseNotFoundError();
      const mine = await progress.forCourse(userId, courseId);
      const best = await attempts.bestScores(
        userId,
        found.topics.map((topic) => topic.id),
      );
      const topics = found.topics.map((topic, index) => {
        const previous = found.topics[index - 1];
        return summarize(
          topic,
          mine.get(topic.id),
          previous !== undefined && !mine.get(previous.id)?.completed,
          best.get(topic.id) ?? null,
        );
      });
      const completed = topics.filter((topic) => topic.completed).length;
      return { ...courseFields(found.course), progress: courseProgress(completed, topics.length), topics };
    },

    async topic(userId, topicId) {
      const { topic, own, courseId, courseTitle, nextTopicId } = await openTopic(userId, topicId);
      const best = await bestScoreOf(userId, topicId);
      return { ...summarize(topic, own, false, best), courseId, courseTitle, sections: topic.sections, nextTopicId };
    },

    async saveProgress(userId, topicId, index) {
      const { topic, own } = await openTopic(userId, topicId);
      if (index > topic.sections.length - 1) throw new SectionOutOfRangeError();
      const stored = await progress.saveReached(userId, topicId, index);
      return summarize(
        topic,
        { lastSectionIndex: stored, completed: own?.completed ?? false },
        false,
        await bestScoreOf(userId, topicId),
      );
    },

    async complete(userId, topicId) {
      const { topic, own, courseId } = await openTopic(userId, topicId);
      if (!own?.completed && (own === undefined || own.lastSectionIndex < topic.sections.length - 1)) {
        throw new NotFinishedError();
      }
      const outcome = await progress.complete({
        userId,
        topicId,
        courseId,
        topicStars: STARS_PER_TOPIC,
        courseStars: STARS_PER_COURSE,
      });
      const totals = await rewards.totals(userId);
      // Only the call that finished the course can have crossed a badge threshold.
      const newBadges = outcome.courseCompleted
        ? newlyEarnedBadges(totals.completedCourses - 1, totals.completedCourses)
        : [];
      return {
        topicId,
        starsEarned: outcome.starsEarned,
        courseCompleted: outcome.courseCompleted,
        totalStars: totals.stars,
        newBadges,
      };
    },

    async quiz(userId, topicId) {
      const { topic, courseId, courseTitle, nextTopicId, questions } = await openQuiz(userId, topicId);
      return {
        topicId,
        courseId,
        courseTitle,
        topicTitle: topic.title,
        nextTopicId,
        // Parsing strips everything the learner schema does not name: the answer and the explanation.
        questions: questions.map((question) => learnerQuestionSchema.parse(question)),
        bestScore: await bestScoreOf(userId, topicId),
        total: questions.length,
      };
    },

    async submitQuiz(userId, topicId, answers) {
      const { questions } = await openQuiz(userId, topicId);
      // The length is checked first: the range check indexes questions by answer position.
      if (answers.length !== questions.length) throw new InvalidAnswersError();
      if (answers.some((answer, index) => answer >= questions[index]!.options.length)) throw new InvalidAnswersError();
      const graded = gradeAttempt(questions, answers);
      await attempts.insert({ userId, topicId, answers, score: graded.score, total: graded.total });
      const best = (await bestScoreOf(userId, topicId)) ?? graded.score;
      return { ...graded, bestScore: best };
    },

    async rewards(userId) {
      const totals = await rewards.totals(userId);
      return { ...totals, badges: badgesFor(totals.completedCourses), nextBadge: nextBadge(totals.completedCourses) };
    },
  };
}
