import { topicProposalSchema, type ContentLanguage, type Level } from '@coursegen/shared';
import { z } from 'zod';
import { DATA_RULE, tagged, writingRules } from './common';

export const PROMPT_VERSION = 'course-proposal.v1';

export const courseProposalSchema = z.object({
  title: z.string().min(1).max(120),
  topics: z.array(topicProposalSchema).min(3).max(10),
});
export type CourseProposal = z.infer<typeof courseProposalSchema>;

export function buildCourseProposalPrompt(input: { idea: string; level: Level; category: string; language: ContentLanguage | null }): string {
  return [
    'You design short online courses.',
    'From the idea below, propose a course title and between 3 and 10 topics in a sensible learning order.',
    'Each topic has a short title and a one-sentence summary.',
    writingRules(input.level, input.category, input.language),
    DATA_RULE,
    tagged('idea', input.idea),
  ].join('\n\n');
}
