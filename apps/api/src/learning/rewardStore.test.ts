import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createCourseStore } from '../courses/courseStore';
import { withTestDb } from '../db/testDb';
import { createCourseFixture, createLearner } from '../test/publishedCourse';
import { createProgressStore } from './progressStore';
import { createRewardStore } from './rewardStore';

const db = await withTestDb();
const progress = createProgressStore(db.pool);
const rewards = createRewardStore(db.pool);
const courses = createCourseStore(db.pool);

beforeEach(() => db.reset());
afterAll(() => db.close());

async function finishTopic(userId: string, courseId: string, topicId: string) {
  await progress.saveReached(userId, topicId, 2);
  await progress.complete({ userId, topicId, courseId, topicStars: 1, courseStars: 3 });
}

describe('reward store', () => {
  it('starts at zero', async () => {
    const me = await createLearner(db.pool);
    expect(await rewards.totals(me.id)).toEqual({ stars: 0, completedCourses: 0 });
  });

  it('counts stars from completed topics and completed courses', async () => {
    const { courseId, topicIds } = await createCourseFixture(db.pool);
    const me = await createLearner(db.pool);
    await finishTopic(me.id, courseId, topicIds[0]!);
    expect(await rewards.totals(me.id)).toEqual({ stars: 1, completedCourses: 0 });
    await finishTopic(me.id, courseId, topicIds[1]!);
    await finishTopic(me.id, courseId, topicIds[2]!);
    expect(await rewards.totals(me.id)).toEqual({ stars: 6, completedCourses: 1 });
  });

  it('keeps the totals after the course is unpublished', async () => {
    const { courseId, topicIds } = await createCourseFixture(db.pool);
    const me = await createLearner(db.pool);
    for (const topicId of topicIds) await finishTopic(me.id, courseId, topicId);
    await courses.transition(courseId, ['published'], 'ready', { publishedAt: null });
    expect(await rewards.totals(me.id)).toEqual({ stars: 6, completedCourses: 1 });
  });

  it('never includes another user\'s events', async () => {
    const { courseId, topicIds } = await createCourseFixture(db.pool);
    const me = await createLearner(db.pool, 'me');
    const other = await createLearner(db.pool, 'other');
    await finishTopic(other.id, courseId, topicIds[0]!);
    expect(await rewards.totals(me.id)).toEqual({ stars: 0, completedCourses: 0 });
  });
});
