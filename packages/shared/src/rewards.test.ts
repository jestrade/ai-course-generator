import { describe, expect, it } from 'vitest';
import {
  badgesFor,
  BADGES,
  newlyEarnedBadges,
  nextBadge,
  STARS_PER_COURSE,
  STARS_PER_TOPIC,
  topicPercent,
} from './index';
import type { Section } from './index';

const T: Section = { type: 'text', text: 'Text' };
const K: Section = { type: 'key_idea', text: 'Idea' };
const H: Section = { type: 'heading', text: 'Heading' };
const C: Section = { type: 'code', language: 'ts', code: 'let x = 1;' };
const FOUR = [T, T, T, T];

const earnedNames = (completed: number) => badgesFor(completed).filter((b) => b.earned).map((b) => b.name);

describe('reward rules', () => {
  it('gives 1 star per topic and 3 more per course', () => {
    expect(STARS_PER_TOPIC).toBe(1);
    expect(STARS_PER_COURSE).toBe(3);
  });

  it('defines First Steps, Explorer and Scholar in ascending order', () => {
    expect(BADGES.map((b) => [b.name, b.threshold])).toEqual([
      ['First Steps', 1],
      ['Explorer', 5],
      ['Scholar', 10],
    ]);
  });

  it('earns badges by completed courses', () => {
    expect(earnedNames(0)).toEqual([]);
    expect(earnedNames(1)).toEqual(['First Steps']);
    expect(earnedNames(5)).toEqual(['First Steps', 'Explorer']);
    expect(earnedNames(12)).toEqual(['First Steps', 'Explorer', 'Scholar']);
    expect(badgesFor(0)).toHaveLength(3);
  });

  it('names the next badge and how many courses remain', () => {
    expect(nextBadge(0)).toMatchObject({ name: 'First Steps', remaining: 1 });
    expect(nextBadge(1)).toMatchObject({ name: 'Explorer', remaining: 4 });
    expect(nextBadge(10)).toBeNull();
  });

  it('lists only the badges crossed between two counts', () => {
    expect(newlyEarnedBadges(4, 5).map((b) => b.name)).toEqual(['Explorer']);
    expect(newlyEarnedBadges(5, 5)).toEqual([]);
    expect(newlyEarnedBadges(0, 1).map((b) => b.name)).toEqual(['First Steps']);
    expect(newlyEarnedBadges(0, 1)[0]?.earned).toBe(true);
  });

  it('computes topic progress from the furthest section reached when a lesson has no headings', () => {
    expect(topicPercent(null, FOUR, false)).toBe(0);
    expect(topicPercent(1, FOUR, false)).toBe(50);
    expect(topicPercent(3, FOUR, false)).toBe(100);
    expect(topicPercent(0, [T, K, T], false)).toBe(33);
    expect(topicPercent(1, [T, K, T], false)).toBe(66);
    expect(topicPercent(null, FOUR, true)).toBe(100);
    expect(topicPercent(0, FOUR, true)).toBe(100);
    expect(topicPercent(null, [], false)).toBe(0);
  });

  it('computes topic progress as parts revealed over parts when a lesson has headings', () => {
    const lesson = [H, T, K, H, T, C];
    expect(topicPercent(null, lesson, false)).toBe(0);
    expect(topicPercent(0, lesson, false)).toBe(50);
    expect(topicPercent(2, lesson, false)).toBe(50);
    expect(topicPercent(3, lesson, false)).toBe(100);
    expect(topicPercent(5, lesson, false)).toBe(100);
    expect(topicPercent(0, lesson, true)).toBe(100);
  });
});
