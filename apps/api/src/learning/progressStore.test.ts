import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { withTestDb } from '../db/testDb';
import { createCourseFixture, createLearner } from '../test/publishedCourse';
import { createProgressStore } from './progressStore';

const db = await withTestDb();
const progress = createProgressStore(db.pool);

beforeEach(() => db.reset());
afterAll(() => db.close());

const stars = { topicStars: 1, courseStars: 3 };

async function finish(userId: string, courseId: string, topicId: string) {
  await progress.saveReached(userId, topicId, 2);
  return progress.complete({ userId, topicId, courseId, ...stars });
}

describe('progress store', () => {
  it('never moves progress backwards', async () => {
    const { topicIds, courseId } = await createCourseFixture(db.pool);
    const me = await createLearner(db.pool);
    expect(await progress.saveReached(me.id, topicIds[0]!, 2)).toBe(2);
    expect(await progress.saveReached(me.id, topicIds[0]!, 1)).toBe(2);
    expect((await progress.forCourse(me.id, courseId)).get(topicIds[0]!)).toEqual({
      lastSectionIndex: 2,
      completed: false,
    });
  });

  it('returns only the asking user\'s progress', async () => {
    const { topicIds, courseId } = await createCourseFixture(db.pool);
    const me = await createLearner(db.pool, 'me');
    const other = await createLearner(db.pool, 'other');
    await progress.saveReached(other.id, topicIds[0]!, 1);
    expect((await progress.forCourse(me.id, courseId)).size).toBe(0);
  });

  it('awards 1 star the first time a topic is completed and nothing the second time', async () => {
    const { topicIds, courseId } = await createCourseFixture(db.pool);
    const me = await createLearner(db.pool);
    expect(await finish(me.id, courseId, topicIds[0]!)).toEqual({
      newlyCompleted: true,
      courseCompleted: false,
      starsEarned: 1,
    });
    expect(await progress.complete({ userId: me.id, topicId: topicIds[0]!, courseId, ...stars })).toEqual({
      newlyCompleted: false,
      courseCompleted: false,
      starsEarned: 0,
    });
    expect((await progress.forCourse(me.id, courseId)).get(topicIds[0]!)?.completed).toBe(true);
  });

  it('awards the topic star exactly once under ten parallel completions', async () => {
    const { topicIds, courseId } = await createCourseFixture(db.pool);
    const me = await createLearner(db.pool);
    await progress.saveReached(me.id, topicIds[0]!, 2);
    const results = await Promise.all(
      Array.from({ length: 10 }, () => progress.complete({ userId: me.id, topicId: topicIds[0]!, courseId, ...stars })),
    );
    expect(results.filter((r) => r.newlyCompleted)).toHaveLength(1);
    const { rows } = await db.pool.query('select count(*)::int as n from star_events where user_id = $1', [me.id]);
    expect(rows[0].n).toBe(1);
  });

  it('adds the course bonus when the last topic is completed, once', async () => {
    const { topicIds, courseId } = await createCourseFixture(db.pool);
    const me = await createLearner(db.pool);
    await finish(me.id, courseId, topicIds[0]!);
    await finish(me.id, courseId, topicIds[1]!);
    expect(await finish(me.id, courseId, topicIds[2]!)).toEqual({
      newlyCompleted: true,
      courseCompleted: true,
      starsEarned: 4,
    });
    expect(await progress.complete({ userId: me.id, topicId: topicIds[2]!, courseId, ...stars })).toMatchObject({
      starsEarned: 0,
      courseCompleted: false,
    });
  });

  it('does not count another user\'s completions toward my course', async () => {
    const { topicIds, courseId } = await createCourseFixture(db.pool);
    const me = await createLearner(db.pool, 'me');
    const other = await createLearner(db.pool, 'other');
    await finish(other.id, courseId, topicIds[0]!);
    await finish(other.id, courseId, topicIds[1]!);
    await finish(me.id, courseId, topicIds[0]!);
    await finish(me.id, courseId, topicIds[1]!);
    await finish(other.id, courseId, topicIds[2]!);
    expect(await finish(me.id, courseId, topicIds[2]!)).toMatchObject({ courseCompleted: true });
    const { rows } = await db.pool.query(
      `select count(*)::int as n from star_events where user_id = $1 and reason = 'course_completed'`,
      [me.id],
    );
    expect(rows[0].n).toBe(1);
  });

  it('cannot complete a topic that was never read', async () => {
    const { topicIds, courseId } = await createCourseFixture(db.pool);
    const me = await createLearner(db.pool);
    expect(await progress.complete({ userId: me.id, topicId: topicIds[0]!, courseId, ...stars })).toMatchObject({
      newlyCompleted: false,
      starsEarned: 0,
    });
  });
});
