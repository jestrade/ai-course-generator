import { sectionSchema, type ContentLanguage, type Level } from '@coursegen/shared';
import { z } from 'zod';
import { DATA_RULE, escapeForPrompt, tagged, writingRules } from './common';

export const PROMPT_VERSION = 'topic-content.v1';

export const topicContentSchema = z.object({
  sections: z.array(sectionSchema).min(3).max(12),
});
export type TopicContent = z.infer<typeof topicContentSchema>;

export function buildTopicContentPrompt(input: {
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
    'You write the lesson for one topic of an online course.',
    `This is topic ${input.position} of ${input.allTopicTitles.length}. Cover only this topic; the others are listed so you do not repeat them.`,
    'Write 3 to 12 sections. Use "text" sections for explanations (at most 2000 characters each) and a few "key_idea" sections for short takeaways (at most 500 characters each).',
    writingRules(input.level, input.category, input.language),
    DATA_RULE,
    tagged('course', input.courseTitle),
    tagged('topic', `${input.topicTitle}: ${input.topicSummary}`),
    `All topics:\n${others}`,
  ].join('\n\n');
}
