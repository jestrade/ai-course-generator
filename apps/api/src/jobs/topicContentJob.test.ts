import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { AiGenerationError } from '../ai/provider';
import { createCategoryStore } from '../courses/categoryStore';
import { createCourseStore } from '../courses/courseStore';
import { createTopicStore } from '../courses/topicStore';
import { withTestDb } from '../db/testDb';
import { createUserStore } from '../db/users';
import { createScriptedLlm } from '../test/scriptedLlm';
import { createTopicContentHandler, TOPICS_FAILED_MESSAGE } from './topicContentJob';

const db = await withTestDb();
const users = createUserStore(db.pool);
const categories = createCategoryStore(db.pool);
const courses = createCourseStore(db.pool);
const topics = createTopicStore(db.pool);

beforeEach(() => db.reset());
afterAll(() => db.close());

const content = (label: string) => ({
  sections: [
    { type: 'text', text: `${label} explained` },
    { type: 'key_idea', text: `${label} matters` },
    { type: 'text', text: `${label} in practice` },
  ],
});

async function generatingCourse() {
  const me = await users.upsertFromGoogle({ sub: 'c', email: 'c@x.com', emailVerified: true, name: 'C' }, new Set());
  const [category] = await categories.list();
  const courseId = await courses.createDraft({
    creatorId: me.id,
    idea: 'UX design',
    level: 'intermediate',
    categoryId: category!.id,
    title: 'Intro to UX',
    draftTopics: ['One', 'Two', 'Three'].map((title) => ({ title, summary: `${title} summary` })),
    assistantReply: 'Hi',
  });
  const topicIds = (await courses.startGeneration(courseId, new Date()))!;
  // These tests cover lessons only: model a course without quiz rows until the quiz job exists.
  await db.pool.query('delete from topic_quizzes where topic_id = any($1::uuid[])', [topicIds]);
  const status = async () => (await courses.findForCreator(courseId, me.id))!.status;
  return { courseId, topicIds, status };
}

function handlerWith(llm = createScriptedLlm()) {
  return { llm, handle: createTopicContentHandler({ topics, courses, llm }) };
}

describe('topic content job', () => {
  it('stores the generated sections and marks the topic ready', async () => {
    const { courseId, topicIds } = await generatingCourse();
    const { llm, handle } = handlerWith();
    llm.reply(content('Two'));
    await handle({ topicId: topicIds[1]!, generation: 0, isLastAttempt: false });

    const list = await topics.listForCourse(courseId);
    expect(list[1]).toMatchObject({ status: 'ready', sections: content('Two').sections });
    expect(llm.prompts[0]).toMatch(/topic 2 of 3/i);
    expect(llm.prompts[0]).toContain('intermediate');
  });

  it('marks the course ready when the last topic is done, and not before', async () => {
    const { topicIds, status } = await generatingCourse();
    const { llm, handle } = handlerWith();
    llm.reply(content('One'));
    llm.reply(content('Two'));
    llm.reply(content('Three'));
    await handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: false });
    await handle({ topicId: topicIds[1]!, generation: 0, isLastAttempt: false });
    expect(await status()).toBe('generating');
    await handle({ topicId: topicIds[2]!, generation: 0, isLastAttempt: false });
    expect(await status()).toBe('ready');
  });

  it('does not regenerate a topic that is already ready', async () => {
    const { topicIds } = await generatingCourse();
    const { llm, handle } = handlerWith();
    llm.reply(content('One'));
    await handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: false });
    await handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: false });
    expect(llm.prompts).toHaveLength(1);
  });

  it('does nothing for a topic whose course is no longer generating', async () => {
    const { courseId, topicIds, status } = await generatingCourse();
    await courses.transition(courseId, ['generating'], 'ready');
    await courses.transition(courseId, ['ready'], 'published', { publishedAt: new Date() });
    const { llm, handle } = handlerWith();
    await handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: true });
    expect(llm.prompts).toHaveLength(0);
    expect(await status()).toBe('published');
  });

  it('ignores a job from an earlier generation, even on its last attempt', async () => {
    const { courseId, topicIds, status } = await generatingCourse();
    // Simulate a retry: the course is on generation 1 now.
    await courses.transition(courseId, ['generating'], 'failed');
    await courses.transition(courseId, ['failed'], 'generating', { incrementRetry: true });
    const { llm, handle } = handlerWith();
    llm.fail(new AiGenerationError('old job'));

    await handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: true });

    expect(llm.prompts).toHaveLength(0);
    expect((await topics.listForCourse(courseId))[0]?.status).toBe('pending');
    expect(await status()).toBe('generating');
  });

  it('does nothing for an unknown topic', async () => {
    const { llm, handle } = handlerWith();
    await handle({ topicId: '00000000-0000-4000-8000-000000000000', generation: 0, isLastAttempt: true });
    expect(llm.prompts).toHaveLength(0);
  });

  it('rethrows a failure and keeps the topic pending while retries remain', async () => {
    const { courseId, topicIds, status } = await generatingCourse();
    const { llm, handle } = handlerWith();
    llm.fail(new AiGenerationError('busy'));
    await expect(handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: false })).rejects.toBeInstanceOf(AiGenerationError);
    expect((await topics.listForCourse(courseId))[0]?.status).toBe('pending');
    expect(await status()).toBe('generating');
  });

  it('fails the topic and the course on the last attempt, even with other topics pending', async () => {
    const { courseId, topicIds, status } = await generatingCourse();
    const { llm, handle } = handlerWith();
    llm.fail(new AiGenerationError('broken'));
    await expect(handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: true })).rejects.toBeInstanceOf(AiGenerationError);
    expect((await topics.listForCourse(courseId)).map((t) => t.status)).toEqual(['failed', 'pending', 'pending']);
    expect(await status()).toBe('failed');
    const row = await db.pool.query('select error from courses where id = $1', [courseId]);
    expect(row.rows[0].error).toBe(TOPICS_FAILED_MESSAGE);
  });

  it('completes the course exactly once when the last two topics finish in parallel', async () => {
    const { topicIds, status } = await generatingCourse();
    const { llm, handle } = handlerWith();
    llm.reply(content('One'));
    await handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: false });
    llm.reply(content('Two'), 20);
    llm.reply(content('Three'), 20);
    await Promise.all([
      handle({ topicId: topicIds[1]!, generation: 0, isLastAttempt: false }),
      handle({ topicId: topicIds[2]!, generation: 0, isLastAttempt: false }),
    ]);
    expect(await status()).toBe('ready');
  });
});
