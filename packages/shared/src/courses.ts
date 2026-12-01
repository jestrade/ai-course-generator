import { z } from 'zod';
import { courseStatusSchema } from './courseStatus';
import { creatorQuizDtoSchema } from './quizzes';

export const levelSchema = z.enum(['beginner', 'intermediate', 'advanced']);
export type Level = z.infer<typeof levelSchema>;

export const topicStatusSchema = z.enum(['pending', 'ready', 'failed']);
export type TopicStatus = z.infer<typeof topicStatusSchema>;

export const sectionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string().min(1).max(2000) }),
  z.object({ type: z.literal('key_idea'), text: z.string().min(1).max(500) }),
  z.object({ type: z.literal('heading'), text: z.string().min(1).max(120) }),
  z.object({
    type: z.literal('code'),
    language: z.string().min(1).max(20).regex(/^[a-z0-9+#-]+$/),
    code: z.string().min(1).max(4000),
  }),
]);
export type Section = z.infer<typeof sectionSchema>;

export const MAX_LESSON_SECTIONS = 80;

/**
 * The index of the last section of each lesson part. A part starts at each `heading`;
 * sections before the first heading form their own part, and a lesson without headings
 * (written before parts existed) has one part per section.
 */
export function partEnds(sections: Section[]): number[] {
  if (!sections.some((section) => section.type === 'heading')) return sections.map((_, index) => index);
  const ends: number[] = [];
  sections.forEach((section, index) => {
    if (section.type === 'heading' && index > 0) ends.push(index - 1);
  });
  if (sections.length > 0) ends.push(sections.length - 1);
  return ends;
}

/** The position in `ends` of the part that holds section `index`; past the end, the last part. */
export function partIndexOf(ends: number[], index: number): number {
  const found = ends.findIndex((end) => end >= index);
  return found === -1 ? ends.length - 1 : found;
}

export const contentLanguageSchema = z.enum(['en', 'es']);
export type ContentLanguage = z.infer<typeof contentLanguageSchema>;

export const topicProposalSchema = z.object({
  title: z.string().min(1).max(120),
  summary: z.string().min(1).max(300),
});
export type TopicProposal = z.infer<typeof topicProposalSchema>;

export const categoryDtoSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  icon: z.string(),
});
export type CategoryDto = z.infer<typeof categoryDtoSchema>;

export const createCourseInputSchema = z.object({
  idea: z.string().trim().min(3).max(500),
  level: levelSchema,
  categoryId: z.uuid(),
  language: contentLanguageSchema.default('en'),
});
export type CreateCourseInput = z.infer<typeof createCourseInputSchema>;
/** The request body: `language` may be omitted and then defaults to English. */
export type CreateCourseRequest = z.input<typeof createCourseInputSchema>;

export const chatMessageInputSchema = z.object({
  content: z.string().trim().min(1).max(1000),
});
export type ChatMessageInput = z.infer<typeof chatMessageInputSchema>;

export const chatMessageDtoSchema = z.object({
  id: z.uuid(),
  role: z.enum(['user', 'assistant']),
  content: z.string(),
  createdAt: z.iso.datetime(),
});
export type ChatMessageDto = z.infer<typeof chatMessageDtoSchema>;

export const lessonPartsSchema = z.object({ done: z.number().int().min(0), total: z.number().int().min(1) }).nullable();
export type LessonParts = z.infer<typeof lessonPartsSchema>;

export const topicDtoSchema = z.object({
  id: z.uuid(),
  position: z.number().int().positive(),
  title: z.string(),
  summary: z.string(),
  status: topicStatusSchema,
  sections: z.array(sectionSchema),
  quiz: creatorQuizDtoSchema.nullable(),
  lessonParts: lessonPartsSchema,
});
export type TopicDto = z.infer<typeof topicDtoSchema>;

export const courseSummaryDtoSchema = z.object({
  id: z.uuid(),
  title: z.string().nullable(),
  idea: z.string(),
  level: levelSchema,
  category: categoryDtoSchema,
  language: contentLanguageSchema.nullable(),
  status: courseStatusSchema,
  topicCount: z.number().int().nonnegative(),
  createdAt: z.iso.datetime(),
  publishedAt: z.iso.datetime().nullable(),
});
export type CourseSummaryDto = z.infer<typeof courseSummaryDtoSchema>;

export const courseDetailDtoSchema = courseSummaryDtoSchema.extend({
  draftTopics: z.array(topicProposalSchema),
  messages: z.array(chatMessageDtoSchema),
  topics: z.array(topicDtoSchema),
  /** A chat update is in flight: confirm is blocked until it finishes. */
  updating: z.boolean(),
  retriesLeft: z.number().int().nonnegative(),
  error: z.string().nullable(),
});
export type CourseDetailDto = z.infer<typeof courseDetailDtoSchema>;
