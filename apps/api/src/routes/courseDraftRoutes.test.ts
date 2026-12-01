import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { AiGenerationError } from '../ai/provider';
import { buildApp, type AppDeps } from '../app';
import { withTestDb } from '../db/testDb';
import { createScriptedLlm } from '../test/scriptedLlm';
import { createTestDeps, signInAs } from '../test/testDeps';
import { createTestEnv } from '../test/testEnv';

const db = await withTestDb();
const apps: FastifyInstance[] = [];

beforeEach(() => db.reset());
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});
afterAll(() => db.close());

const outline = (title = 'Intro to UX', n = 3) => ({
  title,
  topics: Array.from({ length: n }, (_, i) => ({ title: `Topic ${i + 1}`, summary: `About ${i + 1}` })),
});

function setup(overrides: Partial<AppDeps> = {}) {
  const llm = createScriptedLlm();
  const deps = createTestDeps(db.pool, { llm, ...overrides });
  const app = buildApp(deps);
  apps.push(app);
  return { app, deps, llm };
}

async function categoryId(deps: AppDeps) {
  const [first] = await deps.categories.list();
  return first!.id;
}

async function startCourse(app: FastifyInstance, deps: AppDeps, cookies: { sid: string }) {
  return app.inject({
    method: 'POST',
    url: '/api/courses',
    cookies,
    payload: { idea: 'UX design for beginners', level: 'beginner', categoryId: await categoryId(deps) },
  });
}

describe('POST /api/courses language', () => {
  it('stores the chosen language, writes the prompt in it and returns it', async () => {
    const { app, deps, llm } = setup();
    const { cookies } = await signInAs(deps, 'creator');
    llm.reply(outline());
    const res = await app.inject({
      method: 'POST',
      url: '/api/courses',
      cookies,
      payload: { idea: 'Diseno UX', level: 'beginner', categoryId: await categoryId(deps), language: 'es' },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().language).toBe('es');
    expect(llm.prompts[0]).toContain('Write everything in Spanish.');
    const again = await app.inject({ method: 'GET', url: `/api/courses/${res.json().id}`, cookies });
    expect(again.json().language).toBe('es');
  });

  it('defaults to English', async () => {
    const { app, deps, llm } = setup();
    const { cookies } = await signInAs(deps, 'creator');
    llm.reply(outline());
    const res = await startCourse(app, deps, cookies);
    expect(res.json().language).toBe('en');
    expect(llm.prompts[0]).toContain('Write everything in English.');
  });

  it('keeps the language in later refinements', async () => {
    const { app, deps, llm } = setup();
    const { cookies } = await signInAs(deps, 'creator');
    llm.reply(outline());
    const created = await app.inject({
      method: 'POST',
      url: '/api/courses',
      cookies,
      payload: { idea: 'Diseno UX', level: 'beginner', categoryId: await categoryId(deps), language: 'es' },
    });
    llm.reply({ ...outline('Nuevo'), reply: 'Hecho' });
    await app.inject({
      method: 'POST',
      url: `/api/courses/${created.json().id}/messages`,
      cookies,
      payload: { content: 'Shorter' },
    });
    expect(llm.prompts[1]).toContain('Write everything in Spanish.');
  });
});

describe('GET /api/categories', () => {
  it('lists categories for any signed-in user', async () => {
    const { app, deps } = setup();
    const { cookies } = await signInAs(deps, 'student');
    const res = await app.inject({ method: 'GET', url: '/api/categories', cookies });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toHaveLength(4);
  });

  it('is 401 without a session', async () => {
    const { app } = setup();
    expect((await app.inject({ method: 'GET', url: '/api/categories' })).statusCode).toBe(401);
  });
});

describe('POST /api/courses', () => {
  it('creates a draft from the AI proposal with one assistant message', async () => {
    const { app, deps, llm } = setup();
    const { cookies } = await signInAs(deps, 'creator');
    llm.reply(outline());
    const res = await startCourse(app, deps, cookies);

    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body).toMatchObject({ status: 'draft', title: 'Intro to UX', idea: 'UX design for beginners', updating: false });
    expect(body.draftTopics).toHaveLength(3);
    expect(body.messages).toHaveLength(1);
    expect(body.messages[0].role).toBe('assistant');
    expect(body.category.name).toBe('Business');
    expect(llm.prompts[0]).toContain('<idea>UX design for beginners</idea>');
  });

  it('rejects an unknown category without calling the AI', async () => {
    const { app, deps, llm } = setup();
    const { cookies } = await signInAs(deps, 'creator');
    const res = await app.inject({
      method: 'POST',
      url: '/api/courses',
      cookies,
      payload: { idea: 'UX', level: 'beginner', categoryId: '00000000-0000-4000-8000-000000000000' },
    });
    expect(res.statusCode).toBe(400);
    expect(llm.prompts).toHaveLength(0);
  });

  it('rejects an invalid body with 400 INVALID_REQUEST', async () => {
    const { app, deps } = setup();
    const { cookies } = await signInAs(deps, 'creator');
    const res = await app.inject({ method: 'POST', url: '/api/courses', cookies, payload: { idea: 'x' } });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ code: 'INVALID_REQUEST' });
  });

  it.each(['student', 'admin'] as const)('is 403 for a %s', async (role) => {
    const { app, deps } = setup();
    const { cookies } = await signInAs(deps, role);
    expect((await startCourse(app, deps, cookies)).statusCode).toBe(403);
  });

  it('answers 503 and stores nothing when AI is not configured', async () => {
    const deps = createTestDeps(db.pool); // the default llm is the unavailable provider
    const app = buildApp(deps);
    apps.push(app);
    const { user, cookies } = await signInAs(deps, 'creator');
    const res = await startCourse(app, deps, cookies);
    expect(res.statusCode).toBe(503);
    expect(await deps.courses.listForCreator(user.id)).toHaveLength(0);
  });

  it('answers 502 and stores nothing when the AI fails', async () => {
    const { app, deps, llm } = setup();
    const { user, cookies } = await signInAs(deps, 'creator');
    llm.fail(new AiGenerationError('model broke'));
    const res = await startCourse(app, deps, cookies);
    expect(res.statusCode).toBe(502);
    expect(await deps.courses.listForCreator(user.id)).toHaveLength(0);
  });
});

describe('POST /api/courses/:id/messages', () => {
  async function draft() {
    const ctx = setup();
    const me = await signInAs(ctx.deps, 'creator');
    ctx.llm.reply(outline());
    const id = (await startCourse(ctx.app, ctx.deps, me.cookies)).json().id as string;
    return { ...ctx, ...me, id };
  }

  const send = (app: FastifyInstance, id: string, cookies: { sid: string }, content = 'Add accessibility') =>
    app.inject({ method: 'POST', url: `/api/courses/${id}/messages`, cookies, payload: { content } });

  it('returns the updated outline and both new messages in order', async () => {
    const { app, llm, id, cookies } = await draft();
    llm.reply({ ...outline('UX for Everyone', 4), reply: 'Added an accessibility topic.' });
    const res = await send(app, id, cookies);

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.title).toBe('UX for Everyone');
    expect(body.draftTopics).toHaveLength(4);
    expect(body.messages.map((m: { role: string; content: string }) => [m.role, m.content]).slice(1)).toEqual([
      ['user', 'Add accessibility'],
      ['assistant', 'Added an accessibility topic.'],
    ]);
    expect(llm.prompts[1]).toContain('<message>Add accessibility</message>');
  });

  it('lets only one of two parallel messages through', async () => {
    const { app, llm, id, cookies } = await draft();
    llm.reply({ ...outline('First'), reply: 'ok' }, 80);
    llm.reply({ ...outline('Second'), reply: 'ok' });
    const [a, b] = await Promise.all([send(app, id, cookies, 'one'), send(app, id, cookies, 'two')]);
    const codes = [a.statusCode, b.statusCode].sort();
    expect(codes).toEqual([200, 409]);
    const conflict = a.statusCode === 409 ? a : b;
    const winner = a.statusCode === 200 ? a : b;
    expect(conflict.json()).toEqual({ code: 'UPDATE_IN_PROGRESS' });
    const saved = (await app.inject({ method: 'GET', url: `/api/courses/${id}`, cookies })).json();
    expect(saved.title).toBe(winner.json().title);
    expect(saved.updating).toBe(false);
  });

  it('is 409 NOT_A_DRAFT once the course is generating', async () => {
    const { app, deps, id, cookies } = await draft();
    await deps.courses.transition(id, ['draft'], 'generating');
    const res = await send(app, id, cookies);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ code: 'NOT_A_DRAFT' });
  });

  it('keeps the previous outline and clears the update flag when the AI fails', async () => {
    const { app, llm, id, cookies } = await draft();
    llm.fail(new AiGenerationError('nope'));
    expect((await send(app, id, cookies)).statusCode).toBe(502);
    const detail = (await app.inject({ method: 'GET', url: `/api/courses/${id}`, cookies })).json();
    expect(detail).toMatchObject({ title: 'Intro to UX', updating: false });
    expect(detail.messages).toHaveLength(1);
  });

  it('hides the course from another creator', async () => {
    const { app, deps, id } = await draft();
    const other = await signInAs(deps, 'creator', 'other-creator');
    expect((await app.inject({ method: 'GET', url: `/api/courses/${id}`, cookies: other.cookies })).statusCode).toBe(404);
    expect((await send(app, id, other.cookies)).statusCode).toBe(404);
  });

  it('answers 404 for a malformed id', async () => {
    const { app, cookies } = await draft();
    expect((await app.inject({ method: 'GET', url: '/api/courses/not-a-uuid', cookies })).statusCode).toBe(404);
  });
});

describe('GET /api/creator/courses', () => {
  it('lists only the caller\'s courses', async () => {
    const { app, deps, llm } = setup();
    const me = await signInAs(deps, 'creator', 'me');
    const other = await signInAs(deps, 'creator', 'other');
    llm.reply(outline('Mine'));
    llm.reply(outline('Theirs'));
    await startCourse(app, deps, me.cookies);
    await startCourse(app, deps, other.cookies);
    const res = await app.inject({ method: 'GET', url: '/api/creator/courses', cookies: me.cookies });
    expect(res.statusCode).toBe(200);
    expect(res.json().map((c: { title: string }) => c.title)).toEqual(['Mine']);
  });
});

describe('AI rate limit', () => {
  it('answers 429 on the third AI call within the hour', async () => {
    const { app, deps, llm } = setup({ env: createTestEnv({ AI_RATE_LIMIT_PER_HOUR: '2' }) });
    const { cookies } = await signInAs(deps, 'creator');
    llm.reply(outline());
    llm.reply({ ...outline('Again'), reply: 'ok' });
    const id = (await startCourse(app, deps, cookies)).json().id as string;
    const send = () => app.inject({ method: 'POST', url: `/api/courses/${id}/messages`, cookies, payload: { content: 'more' } });
    expect((await send()).statusCode).toBe(200);
    const third = await send();
    expect(third.statusCode).toBe(429);
    expect(third.json()).toEqual({ code: 'AI_RATE_LIMITED' });
  });
});
