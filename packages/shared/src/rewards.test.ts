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

  it('computes topic progress from the furthest section reached', () => {
    expect(topicPercent(null, 4, false)).toBe(0);
    expect(topicPercent(1, 4, false)).toBe(50);
    expect(topicPercent(3, 4, false)).toBe(100);
    expect(topicPercent(0, 3, false)).toBe(33);
    expect(topicPercent(null, 4, true)).toBe(100);
    expect(topicPercent(0, 4, true)).toBe(100);
  });
});
