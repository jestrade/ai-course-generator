import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { withTestDb } from '../db/testDb';
import { createCourseFixture, createLearner } from '../test/publishedCourse';
import { createAttemptStore } from './attemptStore';

const db = await withTestDb();
const attempts = createAttemptStore(db.pool);

beforeEach(() => db.reset());
afterAll(() => db.close());

describe('attempt store', () => {
  it('bestScores returns the highest score per topic and nothing for untaken topics', async () => {
    const { topicIds } = await createCourseFixture(db.pool);
    const me = await createLearner(db.pool, 'me');
    const other = await createLearner(db.pool, 'other');
    const [first, second, untaken] = topicIds as [string, string, string];
    const insert = (userId: string, topicId: string, score: number) =>
      attempts.insert({ userId, topicId, answers: [0, 0, 0, 0, 0], score, total: 5 });
    await insert(me.id, first, 3);
    await insert(me.id, first, 5);
    await insert(me.id, first, 2);
    await insert(me.id, second, 1);
    await insert(other.id, second, 5);

    const best = await attempts.bestScores(me.id, [first, second, untaken]);
    expect(best).toEqual(new Map([[first, 5], [second, 1]]));
    expect(await attempts.bestScores(me.id, [])).toEqual(new Map());
  });
});
