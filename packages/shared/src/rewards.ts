import { z } from 'zod';
import { partEnds, partIndexOf, type Section } from './courses';

export const STARS_PER_TOPIC = 1;
/** Extra stars when the completed topic finishes the whole course. */
export const STARS_PER_COURSE = 3;

export const badgeDtoSchema = z.object({
  id: z.string(),
  name: z.string(),
  icon: z.string(),
  threshold: z.number().int().positive(),
  earned: z.boolean(),
});
export type BadgeDto = z.infer<typeof badgeDtoSchema>;

/** Badges are earned by number of completed courses. Ascending by threshold. */
export const BADGES: readonly Omit<BadgeDto, 'earned'>[] = [
  { id: 'first-steps', name: 'First Steps', icon: '🌱', threshold: 1 },
  { id: 'explorer', name: 'Explorer', icon: '🏅', threshold: 5 },
  { id: 'scholar', name: 'Scholar', icon: '🎓', threshold: 10 },
];

export function badgesFor(completedCourses: number): BadgeDto[] {
  return BADGES.map((badge) => ({ ...badge, earned: completedCourses >= badge.threshold }));
}

export function nextBadge(completedCourses: number): (BadgeDto & { remaining: number }) | null {
  const next = BADGES.find((badge) => completedCourses < badge.threshold);
  return next ? { ...next, earned: false, remaining: next.threshold - completedCourses } : null;
}

export function newlyEarnedBadges(before: number, after: number): BadgeDto[] {
  return BADGES.filter((badge) => before < badge.threshold && after >= badge.threshold).map((badge) => ({
    ...badge,
    earned: true,
  }));
}

/**
 * Percent of a topic read: lesson parts revealed (through the part holding the furthest
 * section reached) over parts, or 100 once completed. Without headings every section is a part.
 */
export function topicPercent(lastSectionIndex: number | null, sections: Section[], completed: boolean): number {
  if (completed) return 100;
  const ends = partEnds(sections);
  if (lastSectionIndex === null || ends.length === 0) return 0;
  return Math.floor(((partIndexOf(ends, lastSectionIndex) + 1) / ends.length) * 100);
}
