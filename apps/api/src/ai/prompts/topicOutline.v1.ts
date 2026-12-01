import type { ContentLanguage, Level } from '@coursegen/shared';
import { z } from 'zod';
import { DATA_RULE, escapeForPrompt, tagged, writingRules } from './common';

export const PROMPT_VERSION = 'topic-outline.v1';

export const topicOutlineSchema = z.object({
  parts: z
    .array(z.object({ heading: z.string().min(1).max(120), purpose: z.string().min(1).max(300) }))
    .min(5)
    .max(7),
  needsCode: z.boolean(),
});
/** Stored as-is in `topics.outline`; lesson progress counts `parts`. */
export type TopicOutline = z.infer<typeof topicOutlineSchema>;

export function buildTopicOutlinePrompt(input: {
  courseTitle: string;
  level: Level;
  category: string;
  language: ContentLanguage | null;
  topicTitle: string;
  topicSummary: string;
  allTopicTitles: string[];
  position: number;
}): string {
  const others = input.allTopicTitles.map((title, index) => `${index + 1}. ${escapeForPrompt(title)}`).join('\n');
  return [
    'You plan the lesson for one topic of an online course. The lesson is written later, one part at a time, from your plan.',
    `This is topic ${input.position} of ${input.allTopicTitles.length}. Plan only this topic; the others are listed so the lesson does not repeat them.`,
    'Split the lesson into 5 to 7 parts that build on each other in a sensible teaching order. For each part give a short "heading" (at most 120 characters) and a "purpose" (at most 300 characters) saying what the learner will understand or be able to do after that part.',
    'Set "needsCode" to true only if this topic is about software development or system configuration, so the lesson needs code or command examples; otherwise false.',
    writingRules(input.level, input.category, input.language),
    DATA_RULE,
    tagged('course', input.courseTitle),
    tagged('topic', `${input.topicTitle}: ${input.topicSummary}`),
    `All topics:\n${others}`,
  ].join('\n\n');
}
