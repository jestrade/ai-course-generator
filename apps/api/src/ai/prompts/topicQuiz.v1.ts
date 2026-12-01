import { TRUE_FALSE_OPTIONS, type ContentLanguage, type Level, type Section } from '@coursegen/shared';
import { DATA_RULE, escapeForPrompt, tagged, writingRules } from './common';

export const PROMPT_VERSION = 'topic-quiz.v1';

/** The lesson as the model reads it: headings and prose as text, code as a fenced block. */
function renderSection(section: Section): string {
  return section.type === 'code' ? `\`\`\`${section.language}\n${section.code}\n\`\`\`` : section.text;
}

export function buildTopicQuizPrompt(input: {
  courseTitle: string;
  level: Level;
  category: string;
  language: ContentLanguage | null;
  topicTitle: string;
  sections: Section[];
}): string {
  const lesson = input.sections.map(renderSection).join('\n\n');
  const trueFalse = input.language
    ? `exactly ${JSON.stringify([...TRUE_FALSE_OPTIONS[input.language]]).replace(',', ', ')}`
    : 'use ["True", "False"], or ["Verdadero", "Falso"] if the lesson is in Spanish';
  return [
    'You write a short quiz that checks what a learner understood from one lesson of an online course.',
    'Write exactly 5 questions with at least one "true_false" and at least one "multiple_choice" question.',
    'Every question must be answerable from the lesson text alone, with no outside knowledge.',
    `For "true_false" questions the options are ${trueFalse}. For "multiple_choice" questions give exactly 4 different options, each at most 120 characters.`,
    '"correctIndex" is the zero-based index of the correct option. Each question has a "prompt" of at most 300 characters and a short "explanation" of at most 200 characters saying why the answer is right.',
    writingRules(input.level, input.category, input.language, 'lesson'),
    DATA_RULE,
    tagged('course', input.courseTitle),
    `Topic: ${escapeForPrompt(input.topicTitle)}`,
    tagged('lesson', lesson),
  ].join('\n\n');
}
