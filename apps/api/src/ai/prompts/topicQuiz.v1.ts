import type { ContentLanguage, Level, Section } from '@coursegen/shared';
import { DATA_RULE, escapeForPrompt, tagged, writingRules } from './common';

export const PROMPT_VERSION = 'topic-quiz.v1';

export function buildTopicQuizPrompt(input: {
  courseTitle: string;
  level: Level;
  category?: string;
  language?: ContentLanguage | null;
  topicTitle: string;
  sections: Section[];
}): string {
  const lesson = input.sections.map((section) => (section.type === 'code' ? section.code : section.text)).join('\n\n');
  const rules = input.category
    ? writingRules(input.level, input.category, input.language ?? null)
    : [`Audience: ${input.level} learners.`, 'Write in the same language as the lesson.', 'Use plain text only: no HTML, no markdown, no links.'].join('\n');
  return [
    'You write a short quiz that checks what a learner understood from one lesson of an online course.',
    'Write exactly 5 questions with at least one "true_false" and at least one "multiple_choice" question.',
    'Every question must be answerable from the lesson text alone, with no outside knowledge.',
    'For "true_false" questions the options are exactly ["True", "False"]. For "multiple_choice" questions give exactly 4 different options, each at most 120 characters.',
    '"correctIndex" is the zero-based index of the correct option. Each question has a "prompt" of at most 300 characters and a short "explanation" of at most 200 characters saying why the answer is right.',
    rules,
    DATA_RULE,
    tagged('course', input.courseTitle),
    `Topic: ${escapeForPrompt(input.topicTitle)}`,
    tagged('lesson', lesson),
  ].join('\n\n');
}
