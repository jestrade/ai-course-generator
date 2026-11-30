import { ApiError } from './client';

const DEFAULT_MESSAGE = 'Something went wrong. Please try again.';

const MESSAGES: Record<string, string> = {
  TOPIC_LOCKED: 'Finish the previous topic first.',
  NOT_FINISHED: 'Read to the end of the topic first.',
  UPDATE_IN_PROGRESS: 'The outline is still updating. Try again in a moment.',
  AI_RATE_LIMITED: "You've reached the hourly limit for AI requests. Try again later.",
  AI_FAILED: "The AI couldn't answer this time. Please try again.",
  AI_NOT_CONFIGURED: "AI isn't set up on this server yet.",
  RETRY_LIMIT_REACHED: 'This course has used all its retries.',
  INVALID_STATUS: "That action isn't available right now.",
  NO_TOPICS: 'An outline needs at least 3 topics.',
  NOT_A_DRAFT: 'This course is no longer a draft.',
  QUIZ_NOT_AVAILABLE: 'This topic has no quiz.',
  TOPIC_NOT_COMPLETED: 'Finish the topic first, then check what you learned.',
  FORBIDDEN: "You don't have access to this.",
};

/** Friendly copy for any error a request can throw, including network failures. */
export function messageFor(error: unknown): string {
  if (error instanceof ApiError && error.code && Object.hasOwn(MESSAGES, error.code)) {
    return MESSAGES[error.code]!;
  }
  return DEFAULT_MESSAGE;
}
