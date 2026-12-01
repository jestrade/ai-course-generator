import type { ChatMessageDto, CourseDetailDto, CourseSummaryDto, TopicDto } from '@coursegen/shared';
import { PROPOSAL_STALE_MS, type CourseRow } from './courseStore';

/** How many times a creator may retry a failed generation. */
export const MAX_COURSE_RETRIES = 3;

export function isUpdating(row: CourseRow, now: Date = new Date()): boolean {
  return row.proposingSince !== null && now.getTime() - row.proposingSince.getTime() < PROPOSAL_STALE_MS;
}

export function toCourseSummaryDto(row: CourseRow): CourseSummaryDto {
  return {
    id: row.id,
    title: row.title,
    idea: row.idea,
    level: row.level,
    language: row.language,
    category: row.category,
    status: row.status,
    topicCount: row.topicCount,
    createdAt: row.createdAt.toISOString(),
    publishedAt: row.publishedAt?.toISOString() ?? null,
  };
}

export function toCourseDetailDto(
  row: CourseRow,
  messages: ChatMessageDto[],
  topics: TopicDto[],
  now: Date = new Date(),
): CourseDetailDto {
  return {
    ...toCourseSummaryDto(row),
    draftTopics: row.draftTopics,
    messages,
    topics,
    updating: isUpdating(row, now),
    retriesLeft: Math.max(0, MAX_COURSE_RETRIES - row.retryCount),
    error: row.error,
  };
}
