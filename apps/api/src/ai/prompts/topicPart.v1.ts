import { sectionSchema, type ContentLanguage, type Level } from '@coursegen/shared';
import { z } from 'zod';
import { DATA_RULE, escapeForPrompt, tagged, writingRules } from './common';
import type { TopicOutline } from './topicOutline.v1';

export const PROMPT_VERSION = 'topic-part.v1';

const MAX_CODE_SECTIONS = 3;

const textSection = sectionSchema.options[0];
const keyIdeaSection = sectionSchema.options[1];
const codeSection = sectionSchema.options[3];

/**
 * One part of a lesson: 2–8 sections. Headings are added by the job from the outline, so the
 * model never writes one. Without `needsCode` the schema offers no code kind at all; with it,
 * at most 3 code sections.
 */
export function topicPartSchema(needsCode: boolean) {
  const section = needsCode
    ? z.discriminatedUnion('type', [textSection, keyIdeaSection, codeSection])
    : z.discriminatedUnion('type', [textSection, keyIdeaSection]);
  return z
    .object({ sections: z.array(section).min(2).max(8) })
    .superRefine((part, ctx) => {
      const codeCount = part.sections.filter((s) => s.type === 'code').length;
      if (codeCount > (needsCode ? MAX_CODE_SECTIONS : 0)) {
        ctx.addIssue({ code: 'custom', path: ['sections'], message: `At most ${needsCode ? MAX_CODE_SECTIONS : 0} code sections` });
      }
    });
}
export type TopicPart = z.infer<ReturnType<typeof topicPartSchema>>;

export function buildTopicPartPrompt(input: {
  courseTitle: string;
  level: Level;
  category: string;
  language: ContentLanguage | null;
  topicTitle: string;
  outline: TopicOutline;
  partIndex: number;
}): string {
  const { outline, partIndex } = input;
  const part = outline.parts[partIndex];
  if (!part) throw new RangeError(`Part ${partIndex} is not in the outline`);
  const total = outline.parts.length;
  // Only the earlier headings, not their text: enough to avoid repeating them, and the prompt stays small.
  const previous = outline.parts.slice(0, partIndex).map((p, index) => `${index + 1}. ${escapeForPrompt(p.heading)}`);
  const next = outline.parts.slice(partIndex + 1).map((p, index) => `${partIndex + index + 2}. ${escapeForPrompt(p.heading)}`);
  const codeRule = outline.needsCode
    ? `Put every code example, command or configuration snippet in "code" sections (at most ${MAX_CODE_SECTIONS} in this part), each with a short lowercase "language" tag such as "bash", "python" or "yaml". Never put code inside text sections.`
    : 'Do not write any code, commands or configuration snippets; this topic is explained in words.';
  return [
    'You write one part of the lesson for one topic of an online course.',
    `Write part ${partIndex + 1} of ${total}. The heading is added for you, so do not repeat it.`,
    'Aim for 300 to 400 words of prose in 2 to 8 sections. Use "text" sections for explanations (at most 2000 characters each) and one or two "key_idea" sections for short takeaways (at most 500 characters each).',
    'Go deep: explain the idea and why it matters, give at least one concrete example, and add numbered steps and a common mistake to avoid where they fit.',
    'No padding: do not restate the outline, summarize earlier parts or introduce later ones; teach only what this part is for.',
    codeRule,
    writingRules(input.level, input.category, input.language),
    DATA_RULE,
    tagged('course', input.courseTitle),
    tagged('topic', input.topicTitle),
    tagged('part', `${part.heading}: ${part.purpose}`),
    previous.length ? `Earlier parts (already written):\n${previous.join('\n')}` : 'This is the first part.',
    next.length ? `Later parts (written next):\n${next.join('\n')}` : 'This is the last part.',
  ].join('\n\n');
}
