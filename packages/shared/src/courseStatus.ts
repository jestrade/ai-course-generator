import { z } from 'zod';

export const courseStatusSchema = z.enum(['draft', 'generating', 'failed', 'ready', 'published']);
export type CourseStatus = z.infer<typeof courseStatusSchema>;

/** The only status changes a course may make. */
const NEXT: Record<CourseStatus, readonly CourseStatus[]> = {
  draft: ['generating'],
  generating: ['ready', 'failed'],
  failed: ['generating'],
  ready: ['published'],
  published: ['ready'],
};

export function canTransition(from: CourseStatus, to: CourseStatus): boolean {
  return NEXT[from].includes(to);
}
