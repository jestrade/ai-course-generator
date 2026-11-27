import { describe, expect, it } from 'vitest';
import { catalogQuerySchema, completionResultDtoSchema, progressInputSchema } from './index';

describe('progressInputSchema', () => {
  it('accepts a non-negative integer index', () => {
    expect(progressInputSchema.safeParse({ lastSectionIndex: 0 }).success).toBe(true);
    expect(progressInputSchema.safeParse({ lastSectionIndex: 4 }).success).toBe(true);
  });

  it.each([-1, 1.5, '2', null])('rejects %s', (value) => {
    expect(progressInputSchema.safeParse({ lastSectionIndex: value }).success).toBe(false);
  });
});

describe('catalogQuerySchema', () => {
  it('accepts no filter, a level, a category id or both', () => {
    expect(catalogQuerySchema.safeParse({}).success).toBe(true);
    expect(
      catalogQuerySchema.safeParse({ level: 'beginner', categoryId: '00000000-0000-4000-8000-000000000001' }).success,
    ).toBe(true);
  });

  it('treats empty filter values as "all"', () => {
    expect(catalogQuerySchema.parse({ level: '', categoryId: '' })).toEqual({});
  });

  it('rejects an unknown level or a malformed category id', () => {
    expect(catalogQuerySchema.safeParse({ level: 'expert' }).success).toBe(false);
    expect(catalogQuerySchema.safeParse({ categoryId: 'design' }).success).toBe(false);
  });
});

describe('completionResultDtoSchema', () => {
  it('accepts a completion that earned a badge', () => {
    const result = completionResultDtoSchema.safeParse({
      topicId: '00000000-0000-4000-8000-000000000002',
      starsEarned: 4,
      courseCompleted: true,
      totalStars: 6,
      newBadges: [{ id: 'first-steps', name: 'First Steps', icon: '🌱', threshold: 1, earned: true }],
    });
    expect(result.success).toBe(true);
  });
});
