import { describe, expect, it } from 'vitest';
import {
  chatMessageInputSchema,
  courseDetailDtoSchema,
  createCourseInputSchema,
  partEnds,
  sectionSchema,
  topicDtoSchema,
  topicProposalSchema,
} from './index';
import type { Section } from './index';

const CATEGORY_ID = '00000000-0000-4000-8000-000000000001';

describe('createCourseInputSchema', () => {
  const valid = { idea: 'UX basics', level: 'beginner', categoryId: CATEGORY_ID };

  it('trims the idea', () => {
    expect(createCourseInputSchema.parse({ ...valid, idea: '  UX  basics ' }).idea).toBe('UX  basics');
  });

  it.each([
    ['an idea shorter than 3 characters', { idea: 'ab' }],
    ['an idea that is only spaces around 2 characters', { idea: '   ab   ' }],
    ['an idea longer than 500 characters', { idea: 'a'.repeat(501) }],
    ['a category id that is not a uuid', { categoryId: 'design' }],
    ['an unknown level', { level: 'expert' }],
  ])('rejects %s', (_label, override) => {
    expect(createCourseInputSchema.safeParse({ ...valid, ...override }).success).toBe(false);
  });
});

describe('chatMessageInputSchema', () => {
  it('trims the content', () => {
    expect(chatMessageInputSchema.parse({ content: '  add a topic  ' }).content).toBe('add a topic');
  });

  it.each([
    ['blank content', '   '],
    ['content longer than 1000 characters', 'a'.repeat(1001)],
  ])('rejects %s', (_label, content) => {
    expect(chatMessageInputSchema.safeParse({ content }).success).toBe(false);
  });
});

describe('sectionSchema', () => {
  it('accepts text and key_idea blocks', () => {
    expect(sectionSchema.safeParse({ type: 'text', text: 'Hello' }).success).toBe(true);
    expect(sectionSchema.safeParse({ type: 'key_idea', text: 'Remember this' }).success).toBe(true);
  });

  it.each([
    ['an unknown block type', { type: 'html', text: '<b>x</b>' }],
    ['a text block over 2000 characters', { type: 'text', text: 'a'.repeat(2001) }],
    ['a key_idea block over 500 characters', { type: 'key_idea', text: 'a'.repeat(501) }],
    ['an empty text block', { type: 'text', text: '' }],
  ])('rejects %s', (_label, value) => {
    expect(sectionSchema.safeParse(value).success).toBe(false);
  });
});

describe('topicProposalSchema', () => {
  it('rejects a title longer than 120 characters', () => {
    expect(topicProposalSchema.safeParse({ title: 'a'.repeat(121), summary: 'ok' }).success).toBe(false);
  });

  it('rejects a summary longer than 300 characters', () => {
    expect(topicProposalSchema.safeParse({ title: 'ok', summary: 'a'.repeat(301) }).success).toBe(false);
  });
});

describe('courseDetailDtoSchema', () => {
  it('accepts a draft without a title', () => {
    const result = courseDetailDtoSchema.safeParse({
      id: '00000000-0000-4000-8000-0000000000c1',
      title: null,
      idea: 'UX basics',
      level: 'beginner',
      category: { id: CATEGORY_ID, name: 'Design', icon: '🎨' },
      status: 'draft',
      language: null,
      topicCount: 0,
      createdAt: '2026-11-27T10:00:00.000Z',
      publishedAt: null,
      draftTopics: [{ title: 'What is UX?', summary: 'Intro' }],
      messages: [],
      topics: [],
      updating: false,
      retriesLeft: 3,
      error: null,
    });
    expect(result.success).toBe(true);
  });
});

describe('topicDtoSchema quiz field', () => {
  const base = {
    id: '00000000-0000-4000-8000-000000000002',
    position: 1,
    title: 'T',
    summary: 'S',
    status: 'ready',
    sections: [],
    lessonParts: null,
  };
  const question = {
    kind: 'true_false',
    prompt: 'Is it?',
    options: ['True', 'False'],
    correctIndex: 0,
    explanation: 'Yes.',
  };

  it('accepts a topic without a quiz and one with a ready quiz', () => {
    expect(topicDtoSchema.safeParse({ ...base, quiz: null }).success).toBe(true);
    expect(topicDtoSchema.safeParse({ ...base, quiz: { status: 'ready', questions: [question] } }).success).toBe(true);
  });
});

describe('content model', () => {
  it('sections accept headings and code blocks', () => {
    expect(sectionSchema.parse({ type: 'heading', text: 'Install it' })).toBeTruthy();
    expect(sectionSchema.parse({ type: 'code', language: 'bash', code: 'npm i' })).toBeTruthy();
    expect(sectionSchema.parse({ type: 'code', language: 'c++', code: 'int x;' })).toBeTruthy();
  });

  it('code language is a short lowercase tag', () => {
    expect(sectionSchema.safeParse({ type: 'code', language: 'Bash', code: 'x' }).success).toBe(false);
    expect(sectionSchema.safeParse({ type: 'code', language: 'a'.repeat(21), code: 'x' }).success).toBe(false);
    expect(sectionSchema.safeParse({ type: 'code', language: 'js', code: 'x'.repeat(4001) }).success).toBe(false);
    expect(sectionSchema.safeParse({ type: 'heading', text: 'x'.repeat(121) }).success).toBe(false);
  });

  it('new courses default to English and accept Spanish', () => {
    const base = { idea: 'Git basics', level: 'beginner', categoryId: CATEGORY_ID };
    expect(createCourseInputSchema.parse(base).language).toBe('en');
    expect(createCourseInputSchema.parse({ ...base, language: 'es' }).language).toBe('es');
    expect(createCourseInputSchema.safeParse({ ...base, language: 'fr' }).success).toBe(false);
  });
});

describe('partEnds', () => {
  const T: Section = { type: 'text', text: 'Text' };
  const K: Section = { type: 'key_idea', text: 'Idea' };
  const H: Section = { type: 'heading', text: 'Heading' };
  const C: Section = { type: 'code', language: 'ts', code: 'let x = 1;' };

  it('ends a part before each heading', () => {
    expect(partEnds([H, T, K, H, T, C])).toEqual([2, 5]);
  });

  it('makes the sections before the first heading a part of their own', () => {
    expect(partEnds([T, H, T])).toEqual([0, 2]);
  });

  it('makes every section a part when there are no headings', () => {
    expect(partEnds([T, K, T])).toEqual([0, 1, 2]);
  });

  it('has no parts for an empty lesson', () => {
    expect(partEnds([])).toEqual([]);
  });
});
