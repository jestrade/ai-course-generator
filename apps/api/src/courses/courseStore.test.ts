import type { QuizQuestion, TopicProposal } from '@coursegen/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { withTestDb } from '../db/testDb';
import { createUserStore } from '../db/users';
import { createCategoryStore } from './categoryStore';
import { createQuizStore } from '../quizzes/quizStore';
import { createCourseStore } from './courseStore';
import { createTopicStore } from './topicStore';

const db = await withTestDb();
const users = createUserStore(db.pool);
const categories = createCategoryStore(db.pool);
const courses = createCourseStore(db.pool);
const topicStore = createTopicStore(db.pool);
const quizStore = createQuizStore(db.pool);

beforeEach(() => db.reset());
afterAll(() => db.close());

const topics: TopicProposal[] = [
  { title: 'What is UX?', summary: 'The basics' },
  { title: 'User research', summary: 'Talking to users' },
  { title: 'Wireframing', summary: 'Boxes and labels' },
];

const creator = (sub = 'c1') =>
  users.upsertFromGoogle({ sub, email: `${sub}@x.com`, emailVerified: true, name: sub }, new Set());

async function draftFor(creatorId: string, idea = 'UX basics') {
  const [category] = await categories.list();
  return courses.createDraft({
    creatorId,
    idea,
    level: 'beginner',
    categoryId: category!.id,
    title: 'Intro to UX',
    draftTopics: topics,
    assistantReply: 'Here is a first outline.',
  });
}

const minutes = (base: Date, n: number) => new Date(base.getTime() + n * 60_000);

describe('createDraft and reads', () => {
  it('stores a draft with its topics and one assistant message', async () => {
    const me = await creator();
    const id = await draftFor(me.id);
    const row = await courses.findForCreator(id, me.id);
    expect(row).toMatchObject({
      id,
      creatorId: me.id,
      idea: 'UX basics',
      title: 'Intro to UX',
      level: 'beginner',
      status: 'draft',
      draftTopics: topics,
      proposingSince: null,
      error: null,
      retryCount: 0,
      publishedAt: null,
      topicCount: 0,
    });
    expect(row?.category.name).toBe('Business');
    expect(row?.createdAt).toBeInstanceOf(Date);
    const messages = await courses.messages(id);
    expect(messages.map((m) => [m.role, m.content])).toEqual([['assistant', 'Here is a first outline.']]);
  });

  it('hides a course from another creator and ignores malformed ids', async () => {
    const owner = await creator('owner');
    const other = await creator('other');
    const id = await draftFor(owner.id);
    expect(await courses.findForCreator(id, other.id)).toBeNull();
    expect(await courses.findForCreator('not-a-uuid', owner.id)).toBeNull();
  });

  it('lists only the creator\'s courses, newest first', async () => {
    const me = await creator('me');
    const other = await creator('other');
    const first = await draftFor(me.id, 'first idea');
    const second = await draftFor(me.id, 'second idea');
    await draftFor(other.id, 'not mine');
    const list = await courses.listForCreator(me.id);
    expect(list.map((c) => c.id)).toEqual([second, first]);
  });
});

describe('chat proposals', () => {
  it('lets only one update run at a time', async () => {
    const me = await creator();
    const id = await draftFor(me.id);
    const t0 = new Date();
    expect(await courses.beginProposal(id, t0)).not.toBeNull();
    expect(await courses.beginProposal(id, minutes(t0, 1))).toBeNull();
  });

  it('returns the course as it is when the update slot is taken, with a token', async () => {
    const me = await creator();
    const id = await draftFor(me.id);
    const t0 = new Date();
    const slot = await courses.beginProposal(id, t0);
    expect(slot?.token).toEqual(t0);
    expect(slot?.course).toMatchObject({ id, title: 'Intro to UX', draftTopics: topics });
  });

  it('treats an update older than 10 minutes as stale', async () => {
    const me = await creator();
    const id = await draftFor(me.id);
    const t0 = new Date();
    await courses.beginProposal(id, t0);
    expect(await courses.beginProposal(id, minutes(t0, 11))).not.toBeNull();
  });

  it('refuses to start an update on a course that is not a draft', async () => {
    const me = await creator();
    const id = await draftFor(me.id);
    await courses.transition(id, ['draft'], 'generating');
    expect(await courses.beginProposal(id, new Date())).toBeNull();
  });

  it('ignores a late result from an update that was taken over', async () => {
    const me = await creator();
    const id = await draftFor(me.id);
    const t0 = new Date();
    const late = (await courses.beginProposal(id, t0))!;
    const current = (await courses.beginProposal(id, minutes(t0, 11)))!;

    const written = await courses.finishProposal(id, late.token, {
      userMessage: 'old',
      reply: 'old reply',
      title: 'Stale outline',
      draftTopics: topics,
    });
    expect(written).toBe(false);
    expect(await courses.findForCreator(id, me.id)).toMatchObject({
      title: 'Intro to UX',
      proposingSince: current.token,
    });
    expect(await courses.messages(id)).toHaveLength(1);
  });

  it('does not unlock a newer update when a late one gives up', async () => {
    const me = await creator();
    const id = await draftFor(me.id);
    const t0 = new Date();
    const late = (await courses.beginProposal(id, t0))!;
    const current = (await courses.beginProposal(id, minutes(t0, 11)))!;
    await courses.finishProposal(id, late.token, null);
    expect((await courses.findForCreator(id, me.id))?.proposingSince).toEqual(current.token);
  });

  it('stores the result, both messages in order, and clears the flag', async () => {
    const me = await creator();
    const id = await draftFor(me.id);
    const slot = (await courses.beginProposal(id, new Date()))!;
    const newTopics = [...topics, { title: 'Accessibility', summary: 'For everyone' }];
    expect(
      await courses.finishProposal(id, slot.token, {
        userMessage: 'Add accessibility',
        reply: 'Added it.',
        title: 'UX for Everyone',
        draftTopics: newTopics,
      }),
    ).toBe(true);
    const row = await courses.findForCreator(id, me.id);
    expect(row).toMatchObject({ title: 'UX for Everyone', draftTopics: newTopics, proposingSince: null });
    const messages = await courses.messages(id);
    expect(messages.map((m) => [m.role, m.content])).toEqual([
      ['assistant', 'Here is a first outline.'],
      ['user', 'Add accessibility'],
      ['assistant', 'Added it.'],
    ]);
  });

  it('only clears the flag when there is no result', async () => {
    const me = await creator();
    const id = await draftFor(me.id);
    const slot = (await courses.beginProposal(id, new Date()))!;
    await courses.finishProposal(id, slot.token, null);
    const row = await courses.findForCreator(id, me.id);
    expect(row).toMatchObject({ title: 'Intro to UX', draftTopics: topics, proposingSince: null });
    expect(await courses.messages(id)).toHaveLength(1);
  });
});

describe('transition', () => {
  it('changes the status once and reports later attempts as no-ops', async () => {
    const me = await creator();
    const id = await draftFor(me.id);
    expect(await courses.transition(id, ['draft'], 'generating')).toBe(true);
    expect(await courses.transition(id, ['draft'], 'generating')).toBe(false);
    expect((await courses.findForCreator(id, me.id))?.status).toBe('generating');
  });

  it('applies the patch: error, retry count and publish date', async () => {
    const me = await creator();
    const id = await draftFor(me.id);
    await courses.transition(id, ['draft'], 'generating');
    await courses.transition(id, ['generating'], 'failed', { error: 'boom' });
    await courses.transition(id, ['failed'], 'generating', { error: null, incrementRetry: true });
    await courses.transition(id, ['generating'], 'ready');
    const publishedAt = new Date('2026-11-27T12:00:00Z');
    await courses.transition(id, ['ready'], 'published', { publishedAt });
    expect(await courses.findForCreator(id, me.id)).toMatchObject({
      status: 'published',
      error: null,
      retryCount: 1,
      publishedAt,
    });
  });

  it('throws for a transition the status table forbids', async () => {
    const me = await creator();
    const id = await draftFor(me.id);
    await expect(courses.transition(id, ['ready'], 'draft')).rejects.toThrow(/ready -> draft/);
  });
});

describe('course readiness with quizzes', () => {
  const HOUR = 60 * 60 * 1000;
  const sections = [{ type: 'text' as const, text: 'Paragraph' }];
  const quiz: QuizQuestion[] = [
    { kind: 'true_false', prompt: 'Is it?', options: ['True', 'False'], correctIndex: 0, explanation: 'Yes.' },
  ];

  async function generating() {
    const me = await creator('quiz');
    const courseId = await draftFor(me.id);
    const topicIds = (await courses.startGeneration(courseId, new Date()))!;
    return { courseId, topicIds, creatorId: me.id };
  }

  async function lessonsReady(topicIds: string[]) {
    for (const id of topicIds) await topicStore.markReady(id, sections);
  }

  it('a course with all lessons ready but a pending quiz stays generating', async () => {
    const { courseId, topicIds, creatorId } = await generating();
    await lessonsReady(topicIds);
    await quizStore.markReady(topicIds[0]!, quiz);
    expect(await courses.completeIfAllTopicsReady(courseId)).toBe(false);
    expect((await courses.findForCreator(courseId, creatorId))?.status).toBe('generating');
  });

  it('a course becomes ready when lessons and quizzes are ready', async () => {
    const { courseId, topicIds, creatorId } = await generating();
    await lessonsReady(topicIds);
    for (const id of topicIds) await quizStore.markReady(id, quiz);
    expect(await courses.completeIfAllTopicsReady(courseId)).toBe(true);
    expect((await courses.findForCreator(courseId, creatorId))?.status).toBe('ready');
  });

  it('a course whose topics have no quiz rows becomes ready on lessons alone', async () => {
    const { courseId, topicIds, creatorId } = await generating();
    await db.pool.query('delete from topic_quizzes');
    await lessonsReady(topicIds);
    expect(await courses.completeIfAllTopicsReady(courseId)).toBe(true);
    expect((await courses.findForCreator(courseId, creatorId))?.status).toBe('ready');
  });

  it('a recent quiz update keeps a run from being swept as stalled', async () => {
    const { courseId, topicIds, creatorId } = await generating();
    await lessonsReady(topicIds);
    await db.pool.query(`update topics set updated_at = now() - interval '3 hours'`);
    await db.pool.query(`update courses set generation_started_at = now() - interval '3 hours'`);
    await quizStore.markReady(topicIds[0]!, quiz);
    expect(await courses.failStalledGenerations(new Date(), HOUR)).toBe(0);
    expect((await courses.findForCreator(courseId, creatorId))?.status).toBe('generating');
  });

  it('a stalled run fails its pending quizzes', async () => {
    const { courseId, topicIds, creatorId } = await generating();
    await quizStore.markReady(topicIds[0]!, quiz);
    expect(await courses.failStalledGenerations(new Date(Date.now() + HOUR + 60_000), HOUR)).toBe(1);
    expect((await courses.findForCreator(courseId, creatorId))?.status).toBe('failed');
    const { rows } = await db.pool.query('select status from topic_quizzes order by topic_id');
    expect(rows.map((r) => r.status).sort()).toEqual(['failed', 'failed', 'ready']);
  });
});
