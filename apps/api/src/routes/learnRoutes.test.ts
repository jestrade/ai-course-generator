import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp, type AppDeps } from '../app';
import { withTestDb } from '../db/testDb';
import { createCourseFixture } from '../test/publishedCourse';
import { createTestDeps, signInAs } from '../test/testDeps';

const db = await withTestDb();
const apps: FastifyInstance[] = [];

beforeEach(() => db.reset());
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});
afterAll(() => db.close());

type Cookies = { sid: string };

async function setup() {
  const deps: AppDeps = createTestDeps(db.pool);
  const app = buildApp(deps);
  apps.push(app);
  const fixture = await createCourseFixture(db.pool, { title: 'Intro to UX', sectionsPerTopic: 3 });
  const student = await signInAs(deps, 'student', 'student-1');
  const get = (url: string, cookies: Cookies = student.cookies) => app.inject({ method: 'GET', url, cookies });
  const progress = (topicId: string, lastSectionIndex: unknown, cookies: Cookies = student.cookies) =>
    app.inject({ method: 'PUT', url: `/api/learn/topics/${topicId}/progress`, cookies, payload: { lastSectionIndex } });
  const complete = (topicId: string, cookies: Cookies = student.cookies) =>
    app.inject({ method: 'POST', url: `/api/learn/topics/${topicId}/complete`, cookies });
  const finish = async (topicId: string, cookies: Cookies = student.cookies) => {
    await progress(topicId, 2, cookies);
    return complete(topicId, cookies);
  };
  return { app, deps, fixture, student, get, progress, complete, finish };
}

describe('catalog', () => {
  it('lists the published course as new for a student', async () => {
    const { get, fixture } = await setup();
    const res = await get('/api/learn/courses');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual([
      expect.objectContaining({
        id: fixture.courseId,
        title: 'Intro to UX',
        topicCount: 3,
        progress: { completedTopics: 0, topicCount: 3, percent: 0, state: 'new' },
      }),
    ]);
  });

  it.each(['creator', 'admin'] as const)('is readable by a %s too', async (role) => {
    const { get, deps } = await setup();
    const other = await signInAs(deps, role, `${role}-reader`);
    expect((await get('/api/learn/courses', other.cookies)).statusCode).toBe(200);
  });

  it('treats empty filters as "all", as sent by an "All levels" select', async () => {
    const { get, fixture } = await setup();
    const res = await get('/api/learn/courses?level=&categoryId=');
    expect(res.statusCode).toBe(200);
    expect(res.json().map((c: { id: string }) => c.id)).toEqual([fixture.courseId]);
  });

  it('is 401 without a session and 400 for an unknown level', async () => {
    const { app, get } = await setup();
    expect((await app.inject({ method: 'GET', url: '/api/learn/courses' })).statusCode).toBe(401);
    const bad = await get('/api/learn/courses?level=expert');
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toEqual({ code: 'INVALID_REQUEST' });
  });
});

describe('unlocking', () => {
  it('opens topic 1 and locks the rest at the start', async () => {
    const { get, fixture } = await setup();
    const course = (await get(`/api/learn/courses/${fixture.courseId}`)).json();
    expect(course.topics.map((t: { locked: boolean }) => t.locked)).toEqual([false, true, true]);
    expect(course.topics[0]).toMatchObject({ sectionCount: 3, lastSectionIndex: null, percent: 0, completed: false });
  });

  it('refuses to show topic 2 before topic 1 is finished', async () => {
    const { get, fixture } = await setup();
    const res = await get(`/api/learn/topics/${fixture.topicIds[1]}`);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ code: 'TOPIC_LOCKED' });
  });

  it('refuses progress and completion on a locked topic called directly', async () => {
    const { progress, complete, fixture } = await setup();
    expect((await progress(fixture.topicIds[2]!, 2)).json()).toEqual({ code: 'TOPIC_LOCKED' });
    expect((await complete(fixture.topicIds[2]!)).statusCode).toBe(403);
  });

  it('shows an unlocked topic with its sections and the next topic id', async () => {
    const { get, fixture } = await setup();
    const topic = (await get(`/api/learn/topics/${fixture.topicIds[0]}`)).json();
    expect(topic).toMatchObject({
      id: fixture.topicIds[0],
      courseId: fixture.courseId,
      courseTitle: 'Intro to UX',
      nextTopicId: fixture.topicIds[1],
      locked: false,
    });
    expect(topic.sections).toHaveLength(3);
  });
});

describe('progress', () => {
  it.each([99, 3, -1, 1.5, '2'])('rejects lastSectionIndex %s', async (value) => {
    const { progress, fixture } = await setup();
    const res = await progress(fixture.topicIds[0]!, value);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ code: 'INVALID_REQUEST' });
  });

  it('stores the furthest section and never goes back', async () => {
    const { progress, fixture } = await setup();
    expect((await progress(fixture.topicIds[0]!, 1)).json()).toMatchObject({ lastSectionIndex: 1, percent: 66 });
    expect((await progress(fixture.topicIds[0]!, 0)).json()).toMatchObject({ lastSectionIndex: 1, percent: 66 });
  });

  it('refuses completion before the last section is reached', async () => {
    const { progress, complete, fixture } = await setup();
    await progress(fixture.topicIds[0]!, 1);
    const res = await complete(fixture.topicIds[0]!);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ code: 'NOT_FINISHED' });
  });
});

describe('completing a course', () => {
  it('earns 1, 1 and then 4 stars with First Steps, and shows the course completed', async () => {
    const { finish, get, fixture } = await setup();
    const results = [];
    for (const topicId of fixture.topicIds) results.push((await finish(topicId)).json());

    expect(results.map((r) => [r.starsEarned, r.courseCompleted, r.totalStars])).toEqual([
      [1, false, 1],
      [1, false, 2],
      [4, true, 6],
    ]);
    expect(results[2].newBadges.map((b: { name: string }) => b.name)).toEqual(['First Steps']);
    expect(results[0].newBadges).toEqual([]);

    const [listed] = (await get('/api/learn/courses')).json();
    expect(listed.progress).toEqual({ completedTopics: 3, topicCount: 3, percent: 100, state: 'completed' });

    const rewards = (await get('/api/me/rewards')).json();
    expect(rewards).toMatchObject({ stars: 6, completedCourses: 1, nextBadge: { name: 'Explorer', remaining: 4 } });
    expect(rewards.badges.filter((b: { earned: boolean }) => b.earned).map((b: { name: string }) => b.name)).toEqual([
      'First Steps',
    ]);
  });

  it('counts a double-clicked completion once and answers 200 to both', async () => {
    const { progress, complete, get, fixture } = await setup();
    await progress(fixture.topicIds[0]!, 2);
    const [a, b] = await Promise.all([complete(fixture.topicIds[0]!), complete(fixture.topicIds[0]!)]);
    expect([a.statusCode, b.statusCode]).toEqual([200, 200]);
    expect([a.json().starsEarned, b.json().starsEarned].sort()).toEqual([0, 1]);
    expect((await get('/api/me/rewards')).json().stars).toBe(1);
  });

  it('shows the course in progress after one topic', async () => {
    const { finish, get, fixture } = await setup();
    await finish(fixture.topicIds[0]!);
    const [listed] = (await get('/api/learn/courses')).json();
    expect(listed.progress).toEqual({ completedTopics: 1, topicCount: 3, percent: 33, state: 'in_progress' });
    const course = (await get(`/api/learn/courses/${fixture.courseId}`)).json();
    expect(course.topics.map((t: { locked: boolean }) => t.locked)).toEqual([false, false, true]);
  });
});

describe('unpublished courses', () => {
  it('disappear for learners but keep their stars', async () => {
    const { app, deps, finish, get, fixture } = await setup();
    for (const topicId of fixture.topicIds) await finish(topicId);
    const creator = await signInAs(deps, 'creator', 'fixture-creator');
    const unpublish = await app.inject({
      method: 'POST',
      url: `/api/courses/${fixture.courseId}/unpublish`,
      cookies: creator.cookies,
    });
    expect(unpublish.statusCode).toBe(200);

    expect((await get('/api/learn/courses')).json()).toEqual([]);
    expect((await get(`/api/learn/courses/${fixture.courseId}`)).statusCode).toBe(404);
    expect((await get(`/api/learn/topics/${fixture.topicIds[0]}`)).statusCode).toBe(404);
    expect((await get('/api/me/rewards')).json()).toMatchObject({ stars: 6, completedCourses: 1 });
  });

  it('are never listed while being drafted or generated', async () => {
    const { get } = await setup();
    await createCourseFixture(db.pool, { status: 'draft', creatorSub: 'someone-else', title: 'Secret draft' });
    await createCourseFixture(db.pool, { status: 'ready', creatorSub: 'someone-else', title: 'Not yet' });
    const titles = (await get('/api/learn/courses')).json().map((c: { title: string }) => c.title);
    expect(titles).toEqual(['Intro to UX']);
  });

  it('answer 404 for an unknown or malformed id', async () => {
    const { get } = await setup();
    expect((await get('/api/learn/courses/not-a-uuid')).statusCode).toBe(404);
    expect((await get('/api/learn/topics/00000000-0000-4000-8000-000000000000')).statusCode).toBe(404);
  });
});
