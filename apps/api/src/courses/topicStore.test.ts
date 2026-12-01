import type { TopicProposal } from '@coursegen/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { withTestDb } from '../db/testDb';
import { createUserStore } from '../db/users';
import { createCategoryStore } from './categoryStore';
import { createCourseStore } from './courseStore';
import { createTopicStore } from './topicStore';

const db = await withTestDb();
const users = createUserStore(db.pool);
const categories = createCategoryStore(db.pool);
const courses = createCourseStore(db.pool);
const topics = createTopicStore(db.pool);

beforeEach(() => db.reset());
afterAll(() => db.close());

const proposals: TopicProposal[] = [
  { title: 'One', summary: 'first' },
  { title: 'Two', summary: 'second' },
  { title: 'Three', summary: 'third' },
];
const sections = [
  { type: 'text' as const, text: 'Paragraph' },
  { type: 'key_idea' as const, text: 'Remember' },
  { type: 'text' as const, text: 'More' },
];

async function generatingCourse() {
  const me = await users.upsertFromGoogle({ sub: 'c', email: 'c@x.com', emailVerified: true, name: 'C' }, new Set());
  const [category] = await categories.list();
  const id = await courses.createDraft({
    creatorId: me.id,
    idea: 'Idea',
    level: 'beginner',
    categoryId: category!.id,
    title: 'Course',
    draftTopics: proposals,
    assistantReply: 'Hi',
  });
  const topicIds = (await courses.startGeneration(id, new Date()))!;
  return { courseId: id, topicIds, creatorId: me.id };
}

describe('topics.listForCourse lessonParts', () => {
  it('is null without an outline and counts written over planned parts with one', async () => {
    const { courseId, topicIds } = await generatingCourse();
    expect((await topics.listForCourse(courseId)).map((t) => t.lessonParts)).toEqual([null, null, null]);

    await db.pool.query(`update topics set outline = $2, parts = $3 where id = $1`, [
      topicIds[0],
      JSON.stringify({ parts: [{}, {}, {}, {}], needsCode: false }),
      JSON.stringify([{}, {}]),
    ]);
    const list = await topics.listForCourse(courseId);
    expect(list[0]!.lessonParts).toEqual({ done: 2, total: 4 });
    expect(list[1]!.lessonParts).toBeNull();
  });
});

describe('topics.saveOutline and savePart', () => {
  const outline = (label: string) => ({
    parts: [1, 2, 3, 4, 5].map((n) => ({ heading: `${label} ${n}`, purpose: 'Purpose' })),
    needsCode: false,
  });
  const updatedAt = async (id: string) =>
    (await db.pool.query<{ updated_at: Date }>('select updated_at from topics where id = $1', [id])).rows[0]!.updated_at;

  it('stores the outline once; a second save loses and the first stays', async () => {
    const { topicIds } = await generatingCourse();
    const before = await updatedAt(topicIds[0]!);
    expect(await topics.saveOutline(topicIds[0]!, outline('First'))).toBe(true);
    expect(await updatedAt(topicIds[0]!)).not.toEqual(before);
    expect(await topics.saveOutline(topicIds[0]!, outline('Second'))).toBe(false);
    const found = await topics.findWithCourse(topicIds[0]!);
    expect(found!.topic.outline).toEqual(outline('First'));
    expect(found!.topic.parts).toEqual([]);
  });

  it('appends parts only in order and only once per index', async () => {
    const { topicIds } = await generatingCourse();
    const id = topicIds[0]!;
    await topics.saveOutline(id, outline('O'));
    expect(await topics.savePart(id, 1, sections)).toBe(false);
    const before = await updatedAt(id);
    expect(await topics.savePart(id, 0, sections)).toBe(true);
    expect(await updatedAt(id)).not.toEqual(before);
    expect(await topics.savePart(id, 0, [{ type: 'text', text: 'Other' }, { type: 'text', text: 'Other' }])).toBe(false);
    expect(await topics.savePart(id, 1, sections)).toBe(true);
    expect((await topics.findWithCourse(id))!.topic.parts).toEqual([sections, sections]);
  });

  it('writes nothing once the topic is no longer pending', async () => {
    const { topicIds } = await generatingCourse();
    const id = topicIds[0]!;
    await topics.saveOutline(id, outline('O'));
    await topics.markFailed(id);
    expect(await topics.savePart(id, 0, sections)).toBe(false);
    expect(await topics.saveOutline(topicIds[1]!, outline('O'))).toBe(true);
    await topics.markFailed(topicIds[2]!);
    expect(await topics.saveOutline(topicIds[2]!, outline('O'))).toBe(false);
  });

  it('findWithCourse returns null outline and no parts for a fresh topic', async () => {
    const { topicIds } = await generatingCourse();
    const found = await topics.findWithCourse(topicIds[0]!);
    expect(found!.topic.outline).toBeNull();
    expect(found!.topic.parts).toEqual([]);
  });
});

describe('courses.startGeneration', () => {
  it('moves the draft to generating and creates pending topics numbered 1..n', async () => {
    const { courseId, topicIds, creatorId } = await generatingCourse();
    expect(topicIds).toHaveLength(3);
    const list = await topics.listForCourse(courseId);
    expect(list.map((t) => [t.position, t.title, t.status])).toEqual([
      [1, 'One', 'pending'],
      [2, 'Two', 'pending'],
      [3, 'Three', 'pending'],
    ]);
    expect(list.map((t) => t.id)).toEqual(topicIds);
    expect((await courses.findForCreator(courseId, creatorId))?.status).toBe('generating');
  });

  it('returns null and creates nothing the second time', async () => {
    const { courseId } = await generatingCourse();
    expect(await courses.startGeneration(courseId, new Date())).toBeNull();
    expect(await topics.listForCourse(courseId)).toHaveLength(3);
  });

  it('returns null while a chat update is in flight', async () => {
    const me = await users.upsertFromGoogle({ sub: 'd', email: 'd@x.com', emailVerified: true, name: 'D' }, new Set());
    const [category] = await categories.list();
    const id = await courses.createDraft({
      creatorId: me.id,
      idea: 'Idea',
      level: 'beginner',
      categoryId: category!.id,
      title: 'Course',
      draftTopics: proposals,
      assistantReply: 'Hi',
    });
    const now = new Date();
    await courses.beginProposal(id, now);
    expect(await courses.startGeneration(id, now)).toBeNull();
    expect(await topics.listForCourse(id)).toHaveLength(0);
    // ...but a stale update (older than 10 minutes) no longer blocks confirm.
    expect(await courses.startGeneration(id, new Date(now.getTime() + 11 * 60_000))).toHaveLength(3);
  });
});

describe('courses.failStalledGenerations', () => {
  const HOUR = 60 * 60 * 1000;

  it('fails a generation with no progress for longer than the stall limit', async () => {
    const { courseId, topicIds, creatorId } = await generatingCourse();
    await topics.markReady(topicIds[0]!, sections);
    const later = new Date(Date.now() + HOUR + 60_000);

    expect(await courses.failStalledGenerations(later, HOUR)).toBe(1);
    expect(await courses.findForCreator(courseId, creatorId)).toMatchObject({
      status: 'failed',
      error: 'Generation stopped unexpectedly. Please retry.',
    });
    expect((await topics.listForCourse(courseId)).map((t) => t.status)).toEqual(['ready', 'failed', 'failed']);
  });

  it('leaves a generation alone while topics keep finishing', async () => {
    const { courseId, topicIds, creatorId } = await generatingCourse();
    const soon = new Date(Date.now() + HOUR / 2);
    expect(await courses.failStalledGenerations(soon, HOUR)).toBe(0);
    await topics.markReady(topicIds[0]!, sections);
    expect(await courses.failStalledGenerations(new Date(Date.now() + HOUR - 60_000), HOUR)).toBe(0);
    expect((await courses.findForCreator(courseId, creatorId))?.status).toBe('generating');
  });

  it('never touches courses that are not generating', async () => {
    const { courseId, creatorId } = await generatingCourse();
    await courses.transition(courseId, ['generating'], 'ready');
    expect(await courses.failStalledGenerations(new Date(Date.now() + 10 * HOUR), HOUR)).toBe(0);
    expect((await courses.findForCreator(courseId, creatorId))?.status).toBe('ready');
  });
});

describe('topic store', () => {
  it('marks a pending topic ready once, with its sections', async () => {
    const { courseId, topicIds } = await generatingCourse();
    expect(await topics.markReady(topicIds[0]!, sections)).toBe(true);
    expect(await topics.markReady(topicIds[0]!, sections)).toBe(false);
    const [first] = await topics.listForCourse(courseId);
    expect(first).toMatchObject({ status: 'ready', sections });
  });

  it('marks only pending topics failed', async () => {
    const { topicIds } = await generatingCourse();
    await topics.markReady(topicIds[0]!, sections);
    expect(await topics.markFailed(topicIds[0]!)).toBe(false);
    expect(await topics.markFailed(topicIds[1]!)).toBe(true);
  });

  it('resets failed topics for a retry and returns every topic still to generate', async () => {
    const { courseId, topicIds } = await generatingCourse();
    await topics.markReady(topicIds[0]!, sections);
    await topics.markFailed(topicIds[1]!);
    const again = await topics.resetForRetry(courseId);
    expect(again.sort()).toEqual([topicIds[1]!, topicIds[2]!].sort());
    const list = await topics.listForCourse(courseId);
    expect(list.map((t) => t.status)).toEqual(['ready', 'pending', 'pending']);
  });

  it('finds a topic with what its prompt needs', async () => {
    const { courseId, topicIds } = await generatingCourse();
    const found = await topics.findWithCourse(topicIds[1]!);
    expect(found).toMatchObject({
      topic: { id: topicIds[1], courseId, position: 2, title: 'Two', status: 'pending' },
      course: {
        id: courseId,
        status: 'generating',
        title: 'Course',
        level: 'beginner',
        categoryName: 'Business',
        generation: 0,
      },
      allTopicTitles: ['One', 'Two', 'Three'],
    });
    expect(await topics.findWithCourse('00000000-0000-4000-8000-000000000000')).toBeNull();
  });
});

describe('topic store quiz', () => {
  it('listForCourse returns quiz null without a row and status+questions with one', async () => {
    const { courseId, topicIds } = await generatingCourse();
    await db.pool.query('delete from topic_quizzes where topic_id = $1', [topicIds[0]]);
    const quiz = [
      { kind: 'true_false' as const, prompt: 'Is it?', options: ['True', 'False'], correctIndex: 0, explanation: 'Yes.' },
    ];
    await db.pool.query(`update topic_quizzes set status = 'ready', questions = $2 where topic_id = $1`, [
      topicIds[1],
      JSON.stringify(quiz),
    ]);
    const list = await topics.listForCourse(courseId);
    expect(list[0]!.quiz).toBeNull();
    expect(list[1]!.quiz).toEqual({ status: 'ready', questions: quiz });
    expect(list[2]!.quiz).toEqual({ status: 'pending', questions: [] });
  });
});
