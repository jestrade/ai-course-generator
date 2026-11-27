import { describe, expect, it } from 'vitest';
import { canTransition, courseStatusSchema, type CourseStatus } from './index';

const allowed: [CourseStatus, CourseStatus][] = [
  ['draft', 'generating'],
  ['generating', 'ready'],
  ['generating', 'failed'],
  ['failed', 'generating'],
  ['ready', 'published'],
  ['published', 'ready'],
];

describe('canTransition', () => {
  it.each(allowed)('allows %s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(true);
  });

  it('allows nothing else', () => {
    const statuses = courseStatusSchema.options;
    for (const from of statuses) {
      for (const to of statuses) {
        const expected = allowed.some(([a, b]) => a === from && b === to);
        expect(canTransition(from, to), `${from} -> ${to}`).toBe(expected);
      }
    }
  });

  it.each([
    ['ready', 'draft'],
    ['published', 'generating'],
    ['failed', 'published'],
    ['draft', 'published'],
  ] as [CourseStatus, CourseStatus][])('rejects %s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(false);
  });
});
