import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createCourseStore } from '../courses/courseStore';
import { withTestDb } from '../db/testDb';
import { createCourseFixture, createLearner } from '../test/publishedCourse';
import { createCatalogStore } from './catalogStore';
import { createProgressStore } from './progressStore';

const db = await withTestDb();
const catalog = createCatalogStore(db.pool);
const progress = createProgressStore(db.pool);
const courses = createCourseStore(db.pool);

beforeEach(() => db.reset());
afterAll(() => db.close());

const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000);

describe('listPublished', () => {
  it('lists only published courses, whoever created the rest', async () => {
    for (const [status, sub] of [
      ['draft', 'a'],
      ['generating', 'b'],
      ['failed', 'a'],
      ['ready', 'b'],
    ] as const) {
      await createCourseFixture(db.pool, { status, creatorSub: sub, title: `Course ${status}` });
    }
    const published = await createCourseFixture(db.pool, { creatorSub: 'b', title: 'Live course' });
    const me = await createLearner(db.pool);

    const list = await catalog.listPublished({}, me.id);
    expect(list.map((c) => c.id)).toEqual([published.courseId]);
    expect(list[0]).toMatchObject({ title: 'Live course', topicCount: 3, completedTopics: 0 });
    expect(list[0]?.category.name).toBe('Design');
    expect(list[0]?.publishedAt).toBeInstanceOf(Date);
  });

  it('combines the level and category filters and orders newest first', async () => {
    const old = await createCourseFixture(db.pool, { title: 'Old', level: 'beginner', publishedAt: minutesAgo(10) });
    const fresh = await createCourseFixture(db.pool, { title: 'Fresh', level: 'beginner', publishedAt: minutesAgo(1) });
    const advanced = await createCourseFixture(db.pool, { title: 'Hard', level: 'advanced' });
    const data = await createCourseFixture(db.pool, { title: 'Data', level: 'beginner', categoryName: 'Data' });
    const me = await createLearner(db.pool);

    expect((await catalog.listPublished({ level: 'beginner', categoryId: old.categoryId }, me.id)).map((c) => c.id)).toEqual([
      fresh.courseId,
      old.courseId,
    ]);
    expect((await catalog.listPublished({ level: 'advanced' }, me.id)).map((c) => c.id)).toEqual([advanced.courseId]);
    expect((await catalog.listPublished({ categoryId: data.categoryId }, me.id)).map((c) => c.id)).toEqual([data.courseId]);
  });

  it('counts completed topics for the caller only', async () => {
    const { courseId, topicIds } = await createCourseFixture(db.pool);
    const me = await createLearner(db.pool, 'me');
    const other = await createLearner(db.pool, 'other');
    await progress.saveReached(other.id, topicIds[0]!, 2);
    await progress.complete({ userId: other.id, topicId: topicIds[0]!, courseId, topicStars: 1, courseStars: 3 });
    await progress.saveReached(me.id, topicIds[0]!, 2);
    await progress.saveReached(me.id, topicIds[1]!, 0);
    await progress.complete({ userId: me.id, topicId: topicIds[0]!, courseId, topicStars: 1, courseStars: 3 });

    expect((await catalog.listPublished({}, me.id))[0]?.completedTopics).toBe(1);
  });
});

describe('findPublished and findPublishedTopic', () => {
  it('returns a published course with its topics and their sections in order', async () => {
    const { courseId, topicIds } = await createCourseFixture(db.pool, { sectionsPerTopic: 4 });
    const found = await catalog.findPublished(courseId);
    expect(found?.course).toMatchObject({ id: courseId, title: 'Fixture course', topicCount: 3 });
    expect(found?.topics.map((t) => [t.id, t.position, t.sections.length])).toEqual([
      [topicIds[0], 1, 4],
      [topicIds[1], 2, 4],
      [topicIds[2], 3, 4],
    ]);
  });

  it('hides courses that are not published, and malformed ids', async () => {
    const ready = await createCourseFixture(db.pool, { status: 'ready' });
    expect(await catalog.findPublished(ready.courseId)).toBeNull();
    expect(await catalog.findPublished('not-a-uuid')).toBeNull();
    expect(await catalog.findPublishedTopic(ready.topicIds[0]!)).toBeNull();
    expect(await catalog.findPublishedTopic('not-a-uuid')).toBeNull();
  });

  it('returns a topic with its neighbours, and nothing once the course is unpublished', async () => {
    const { courseId, topicIds } = await createCourseFixture(db.pool);
    expect(await catalog.findPublishedTopic(topicIds[0]!)).toMatchObject({
      courseId,
      courseTitle: 'Fixture course',
      topic: { id: topicIds[0], position: 1 },
      previousTopicId: null,
      nextTopicId: topicIds[1],
    });
    expect(await catalog.findPublishedTopic(topicIds[2]!)).toMatchObject({
      previousTopicId: topicIds[1],
      nextTopicId: null,
    });

    await courses.transition(courseId, ['published'], 'ready', { publishedAt: null });
    expect(await catalog.findPublishedTopic(topicIds[1]!)).toBeNull();
    expect(await catalog.findPublished(courseId)).toBeNull();
  });
});
