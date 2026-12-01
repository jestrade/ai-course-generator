import type { ContentLanguage, Level, TopicProposal } from '@coursegen/shared';
import { z } from 'zod';
import { DATA_RULE, escapeForPrompt, tagged, writingRules } from './common';
import { courseProposalSchema } from './courseProposal.v1';

export const PROMPT_VERSION = 'course-refinement.v1';

export const courseRefinementSchema = courseProposalSchema.extend({
  reply: z.string().min(1).max(1000),
});
export type CourseRefinement = z.infer<typeof courseRefinementSchema>;

export function buildCourseRefinementPrompt(input: {
  idea: string;
  level: Level;
  category: string;
  language: ContentLanguage | null;
  title: string;
  topics: TopicProposal[];
  history: { role: 'user' | 'assistant'; content: string }[];
  message: string;
}): string {
  const outline = input.topics
    .map((topic, index) => `${index + 1}. ${escapeForPrompt(topic.title)}: ${escapeForPrompt(topic.summary)}`)
    .join('\n');
  const history = input.history
    .map((entry) => `${entry.role === 'user' ? 'Creator' : 'Assistant'}: ${escapeForPrompt(entry.content)}`)
    .join('\n');

  return [
    'You help a course creator refine a course outline.',
    'Apply the creator\'s new message to the current outline. Keep what they did not ask to change.',
    'Return the full updated title and topic list (3 to 10 topics) and a short reply telling the creator what you changed.',
    writingRules(input.level, input.category, input.language),
    DATA_RULE,
    tagged('idea', input.idea),
    `Current title: ${escapeForPrompt(input.title)}`,
    `Current topics:\n${outline}`,
    `<history>\n${history}\n</history>`,
    tagged('message', input.message),
  ].join('\n\n');
}
