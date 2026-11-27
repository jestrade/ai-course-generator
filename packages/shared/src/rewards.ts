import { z } from 'zod';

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

/** Percent of a topic read: furthest section reached over the total, or 100 once completed. */
export function topicPercent(lastSectionIndex: number | null, sectionCount: number, completed: boolean): number {
  if (completed) return 100;
  if (lastSectionIndex === null || sectionCount === 0) return 0;
  return Math.min(100, Math.floor(((lastSectionIndex + 1) / sectionCount) * 100));
}
