import type { CourseStatus, QuizQuestion } from '@coursegen/shared';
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

  it('carries the course language, null for courses without one', async () => {
    const { get } = await setup();
    await createCourseFixture(db.pool, { creatorSub: 'es-creator', title: 'Curso', language: 'es' });
    const list = (await get('/api/learn/courses')).json() as { title: string; language: string | null }[];
    expect(list.find((c) => c.title === 'Intro to UX')?.language).toBeNull();
    expect(list.find((c) => c.title === 'Curso')?.language).toBe('es');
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

  it('reports percent by lesson parts when the lesson has headings', async () => {
    const { get, progress, fixture } = await setup();
    const sections = [
      { type: 'heading', text: 'Part one' },
      { type: 'text', text: 'One' },
      { type: 'key_idea', text: 'Idea' },
      { type: 'heading', text: 'Part two' },
      { type: 'text', text: 'Two' },
      { type: 'code', language: 'ts', code: 'let x = 1;' },
    ];
    await db.pool.query('update topics set sections = $2 where id = $1', [fixture.topicIds[0], JSON.stringify(sections)]);
    expect((await progress(fixture.topicIds[0]!, 0)).json()).toMatchObject({ lastSectionIndex: 0, percent: 50 });
    const course = (await get(`/api/learn/courses/${fixture.courseId}`)).json();
    expect(course.topics[0]).toMatchObject({ sectionCount: 6, lastSectionIndex: 0, percent: 50 });
    expect((await progress(fixture.topicIds[0]!, 3)).json()).toMatchObject({ lastSectionIndex: 3, percent: 100 });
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

describe('quizzes', () => {
  const questions: QuizQuestion[] = [
    { kind: 'true_false', prompt: 'Is it?', options: ['True', 'False'], correctIndex: 0, explanation: 'Because yes.' },
    { kind: 'multiple_choice', prompt: 'Which one?', options: ['A', 'B', 'C', 'D'], correctIndex: 2, explanation: 'It is C.' },
    { kind: 'multiple_choice', prompt: 'Which other?', options: ['A', 'B', 'C', 'D'], correctIndex: 1, explanation: 'It is B.' },
    { kind: 'true_false', prompt: 'Really?', options: ['True', 'False'], correctIndex: 1, explanation: 'No.' },
    { kind: 'multiple_choice', prompt: 'Last?', options: ['A', 'B', 'C', 'D'], correctIndex: 3, explanation: 'It is D.' },
  ];
  const perfect = [0, 2, 1, 1, 3];

  async function quizSetup(opts: { withQuizzes?: QuizQuestion[]; status?: CourseStatus } = {}) {
    const deps: AppDeps = createTestDeps(db.pool);
    const app = buildApp(deps);
    apps.push(app);
    const fixture = await createCourseFixture(db.pool, {
      sectionsPerTopic: 3,
      withQuizzes: 'withQuizzes' in opts ? opts.withQuizzes : questions,
      status: opts.status,
    });
    const student = await signInAs(deps, 'student', 'quiz-student');
    const [first, second] = fixture.topicIds as [string, string];
    const quiz = (topicId: string) =>
      app.inject({ method: 'GET', url: `/api/learn/topics/${topicId}/quiz`, cookies: student.cookies });
    const attempt = (topicId: string, answers: unknown) =>
      app.inject({
        method: 'POST',
        url: `/api/learn/topics/${topicId}/quiz/attempts`,
        cookies: student.cookies,
        payload: { answers },
      });
    const finish = async (topicId: string) => {
      await app.inject({
        method: 'PUT',
        url: `/api/learn/topics/${topicId}/progress`,
        cookies: student.cookies,
        payload: { lastSectionIndex: 2 },
      });
      await app.inject({ method: 'POST', url: `/api/learn/topics/${topicId}/complete`, cookies: student.cookies });
    };
    const stored = async () => Number((await db.pool.query('select count(*) from quiz_attempts')).rows[0].count);
    const course = async () =>
      (await app.inject({ method: 'GET', url: `/api/learn/courses/${fixture.courseId}`, cookies: student.cookies })).json();
    return { fixture, first, second, quiz, attempt, finish, stored, course };
  }

  it('GET quiz returns 5 questions without correctIndex or explanation', async () => {
    const { first, finish, quiz } = await quizSetup();
    await finish(first);
    const res = await quiz(first);
    expect(res.statusCode).toBe(200);
    expect(res.body).not.toContain('correctIndex');
    expect(res.body).not.toContain('explanation');
    const body = res.json();
    expect(body.questions).toHaveLength(5);
    expect(body.questions[1]).toEqual({ kind: 'multiple_choice', prompt: 'Which one?', options: ['A', 'B', 'C', 'D'] });
    expect(body).toMatchObject({ topicId: first, courseTitle: 'Fixture course', topicTitle: 'Topic 1', bestScore: null, total: 5 });
  });

  it('GET quiz on a topic not completed answers 403 TOPIC_NOT_COMPLETED', async () => {
    const { first, quiz } = await quizSetup();
    const res = await quiz(first);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ code: 'TOPIC_NOT_COMPLETED' });
  });

  it('GET quiz on a completed topic without a quiz answers 404 QUIZ_NOT_AVAILABLE', async () => {
    const { first, finish, quiz } = await quizSetup({ withQuizzes: undefined });
    await finish(first);
    const res = await quiz(first);
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ code: 'QUIZ_NOT_AVAILABLE' });
  });

  it('GET quiz on a locked topic answers 403 TOPIC_LOCKED', async () => {
    const { second, quiz } = await quizSetup();
    const res = await quiz(second);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ code: 'TOPIC_LOCKED' });
  });

  it('on an unpublished course answers 404 and an attempt is not stored', async () => {
    const { first, quiz, attempt, stored } = await quizSetup({ status: 'ready' });
    expect((await quiz(first)).statusCode).toBe(404);
    expect((await attempt(first, perfect)).statusCode).toBe(404);
    expect(await stored()).toBe(0);
  });

  it('POST attempts on a topic not completed answers 403 TOPIC_NOT_COMPLETED and stores nothing', async () => {
    const { first, attempt, stored } = await quizSetup();
    const res = await attempt(first, perfect);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ code: 'TOPIC_NOT_COMPLETED' });
    expect(await stored()).toBe(0);
  });

  it('POST attempts on a completed topic without a quiz answers 404 QUIZ_NOT_AVAILABLE and stores nothing', async () => {
    const { first, finish, attempt, stored } = await quizSetup({ withQuizzes: undefined });
    await finish(first);
    const res = await attempt(first, perfect);
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ code: 'QUIZ_NOT_AVAILABLE' });
    expect(await stored()).toBe(0);
  });

  it('POST attempts grades on the server and stores the attempt', async () => {
    const { first, finish, attempt, stored } = await quizSetup();
    await finish(first);
    const res = await attempt(first, [0, 2, 1, 0, 0]);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      score: 3,
      total: 5,
      bestScore: 3,
      results: [
        { yourAnswer: 0, correctIndex: 0, correct: true, explanation: 'Because yes.' },
        { yourAnswer: 2, correctIndex: 2, correct: true, explanation: 'It is C.' },
        { yourAnswer: 1, correctIndex: 1, correct: true, explanation: 'It is B.' },
        { yourAnswer: 0, correctIndex: 1, correct: false, explanation: 'No.' },
        { yourAnswer: 0, correctIndex: 3, correct: false, explanation: 'It is D.' },
      ],
    });
    expect(await stored()).toBe(1);
  });

  it.each([
    ['4 answers', [0, 0, 0, 0]],
    ['6 answers', [0, 0, 0, 0, 0, 0]],
    ['an index of 4 on a multiple choice', [0, 4, 0, 0, 0]],
    ['an index of 2 on a true/false', [2, 0, 0, 0, 0]],
    ['a negative index', [0, 0, 0, 0, -1]],
    ['a non-integer index', [0, 0, 0, 0, 1.5]],
  ])('POST attempts with %s answers 400 INVALID_REQUEST and stores nothing', async (_name, answers) => {
    const { first, finish, attempt, stored } = await quizSetup();
    await finish(first);
    const res = await attempt(first, answers);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ code: 'INVALID_REQUEST' });
    expect(await stored()).toBe(0);
  });

  it('a lower retake keeps the higher bestScore in the result and in the course detail', async () => {
    const { first, finish, attempt, quiz, course } = await quizSetup();
    await finish(first);
    expect((await attempt(first, perfect)).json()).toMatchObject({ score: 5, bestScore: 5 });
    const retake = await attempt(first, [1, 0, 0, 0, 0]);
    expect(retake.json()).toMatchObject({ score: 0, bestScore: 5 });
    expect((await quiz(first)).json().bestScore).toBe(5);
    expect((await course()).topics[0]).toMatchObject({ hasQuiz: true, quizBestScore: 5 });
  });

  it('course detail reports hasQuiz and quizBestScore per topic', async () => {
    const { first, finish, attempt, course } = await quizSetup();
    expect((await course()).topics.map((t: { hasQuiz: boolean; quizBestScore: number | null }) => [t.hasQuiz, t.quizBestScore])).toEqual([
      [true, null],
      [true, null],
      [true, null],
    ]);
    await finish(first);
    await attempt(first, [0, 2, 1, 1, 0]);
    expect((await course()).topics[0].quizBestScore).toBe(4);
  });

  it('course detail reports hasQuiz false for a course without quizzes', async () => {
    const { course } = await quizSetup({ withQuizzes: undefined });
    expect((await course()).topics.every((t: { hasQuiz: boolean }) => t.hasQuiz === false)).toBe(true);
  });
});
