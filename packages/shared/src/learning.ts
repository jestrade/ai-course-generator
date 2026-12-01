import { z } from 'zod';
import { categoryDtoSchema, contentLanguageSchema, levelSchema, sectionSchema } from './courses';
import { badgeDtoSchema } from './rewards';

/** An empty value (`?level=`, as an "All" select sends it) means "no filter". */
const optionalFilter = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema.optional());

export const catalogQuerySchema = z.object({
  level: optionalFilter(levelSchema),
  categoryId: optionalFilter(z.uuid()),
});
export type CatalogQuery = z.infer<typeof catalogQuerySchema>;

export const progressInputSchema = z.object({
  lastSectionIndex: z.number().int().nonnegative(),
});
export type ProgressInput = z.infer<typeof progressInputSchema>;

const percent = z.number().int().min(0).max(100);

export const courseProgressDtoSchema = z.object({
  completedTopics: z.number().int().nonnegative(),
  topicCount: z.number().int().nonnegative(),
  percent,
  state: z.enum(['new', 'in_progress', 'completed']),
});
export type CourseProgressDto = z.infer<typeof courseProgressDtoSchema>;

export const catalogCourseDtoSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  level: levelSchema,
  category: categoryDtoSchema,
  language: contentLanguageSchema.nullable(),
  topicCount: z.number().int().nonnegative(),
  publishedAt: z.iso.datetime(),
  progress: courseProgressDtoSchema,
});
export type CatalogCourseDto = z.infer<typeof catalogCourseDtoSchema>;

export const learnerTopicSummaryDtoSchema = z.object({
  id: z.uuid(),
  position: z.number().int().positive(),
  title: z.string(),
  summary: z.string(),
  sectionCount: z.number().int().nonnegative(),
  lastSectionIndex: z.number().int().nonnegative().nullable(),
  percent,
  completed: z.boolean(),
  locked: z.boolean(),
  hasQuiz: z.boolean(),
  quizBestScore: z.number().int().nonnegative().nullable(),
});
export type LearnerTopicSummaryDto = z.infer<typeof learnerTopicSummaryDtoSchema>;

export const learnerCourseDtoSchema = catalogCourseDtoSchema.extend({
  topics: z.array(learnerTopicSummaryDtoSchema),
});
export type LearnerCourseDto = z.infer<typeof learnerCourseDtoSchema>;

export const learnerTopicDtoSchema = learnerTopicSummaryDtoSchema.extend({
  courseId: z.uuid(),
  courseTitle: z.string(),
  sections: z.array(sectionSchema),
  nextTopicId: z.uuid().nullable(),
});
export type LearnerTopicDto = z.infer<typeof learnerTopicDtoSchema>;

export const completionResultDtoSchema = z.object({
  topicId: z.uuid(),
  starsEarned: z.number().int().nonnegative(),
  courseCompleted: z.boolean(),
  totalStars: z.number().int().nonnegative(),
  newBadges: z.array(badgeDtoSchema),
});
export type CompletionResultDto = z.infer<typeof completionResultDtoSchema>;

export const rewardsDtoSchema = z.object({
  stars: z.number().int().nonnegative(),
  completedCourses: z.number().int().nonnegative(),
  badges: z.array(badgeDtoSchema),
  nextBadge: badgeDtoSchema.extend({ remaining: z.number().int().positive() }).nullable(),
});
export type RewardsDto = z.infer<typeof rewardsDtoSchema>;
