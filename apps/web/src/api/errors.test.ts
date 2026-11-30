import { describe, expect, it } from 'vitest';
import { ApiError } from './client';
import { messageFor } from './errors';

const DEFAULT = 'Something went wrong. Please try again.';

describe('messageFor', () => {
  it.each([
    ['TOPIC_LOCKED', 'Finish the previous topic first.'],
    ['NOT_FINISHED', 'Read to the end of the topic first.'],
    ['UPDATE_IN_PROGRESS', 'The outline is still updating. Try again in a moment.'],
    ['AI_RATE_LIMITED', "You've reached the hourly limit for AI requests. Try again later."],
    ['AI_FAILED', "The AI couldn't answer this time. Please try again."],
    ['AI_NOT_CONFIGURED', "AI isn't set up on this server yet."],
    ['RETRY_LIMIT_REACHED', 'This course has used all its retries.'],
    ['INVALID_STATUS', "That action isn't available right now."],
    ['NO_TOPICS', 'An outline needs at least 3 topics.'],
    ['NOT_A_DRAFT', 'This course is no longer a draft.'],
    ['FORBIDDEN', "You don't have access to this."],
    ['QUIZ_NOT_AVAILABLE', 'This topic has no quiz.'],
    ['TOPIC_NOT_COMPLETED', 'Finish the topic first, then check what you learned.'],
  ])('maps %s', (code, text) => {
    expect(messageFor(new ApiError(409, code))).toBe(text);
  });

  it('falls back for an unknown code', () => {
    expect(messageFor(new ApiError(500, 'WHATEVER'))).toBe(DEFAULT);
    expect(messageFor(new ApiError(500))).toBe(DEFAULT);
  });

  it('falls back for a network TypeError', () => {
    expect(messageFor(new TypeError('Failed to fetch'))).toBe(DEFAULT);
  });
});
