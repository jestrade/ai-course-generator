import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { AiGenerationError } from '../ai/provider';
import { createCategoryStore } from '../courses/categoryStore';
import { createCourseStore } from '../courses/courseStore';
import { createTopicStore, type TopicStore } from '../courses/topicStore';
import { withTestDb } from '../db/testDb';
import { createUserStore } from '../db/users';
import { createQuizStore } from '../quizzes/quizStore';
import { createScriptedLlm } from '../test/scriptedLlm';
import { createFakeQueue } from './fakeQueue';
import { createTopicContentHandler, TOPICS_FAILED_MESSAGE } from './topicContentJob';
import { createTopicQuizHandler } from './topicQuizJob';

const db = await withTestDb();
const users = createUserStore(db.pool);
const categories = createCategoryStore(db.pool);
const courses = createCourseStore(db.pool);
const topics = createTopicStore(db.pool);
const quizzes = createQuizStore(db.pool);

beforeEach(() => db.reset());
afterAll(() => db.close());

const PARTS = 5;
const outlineFor = (label: string) => ({
  parts: Array.from({ length: PARTS }, (_, i) => ({ heading: `${label} part ${i + 1}`, purpose: `Purpose ${i + 1}` })),
  needsCode: false,
});
const partFor = (label: string, index: number) => ({
  sections: [
    { type: 'text', text: `${label} part ${index + 1} explained` },
    { type: 'key_idea', text: `${label} part ${index + 1} matters` },
  ],
});
/** The lesson the job builds: each part's heading, then that part's sections. */
const lessonFor = (label: string) =>
  outlineFor(label).parts.flatMap((part, i) => [{ type: 'heading', text: part.heading }, ...partFor(label, i).sections]);

/** Scripts a whole lesson: the outline call, then one call per part. `delayMs` applies to the last part. */
function scriptLesson(llm: ReturnType<typeof createScriptedLlm>, label: string, delayMs?: number) {
  llm.reply(outlineFor(label));
  for (let i = 0; i < PARTS; i++) llm.reply(partFor(label, i), i === PARTS - 1 ? delayMs : undefined);
}

/** Stores the outline and the first `count` parts as an earlier attempt would have. */
async function storeProgress(topicId: string, label: string, count: number) {
  expect(await topics.saveOutline(topicId, outlineFor(label))).toBe(true);
  for (let i = 0; i < count; i++) expect(await topics.savePart(topicId, i, partFor(label, i).sections as never)).toBe(true);
}

const isOutlinePrompt = (prompt: string) => /5 to 7 parts/i.test(prompt);

/** `withoutQuizzes` models a course from before quizzes existed: its topics have no quiz row. */
async function generatingCourse({ withoutQuizzes = false } = {}) {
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
  if (withoutQuizzes) await db.pool.query('delete from topic_quizzes where topic_id = any($1::uuid[])', [topicIds]);
  const status = async () => (await courses.findForCreator(courseId, me.id))!.status;
  return { courseId, topicIds, status };
}

function handlerWith(llm = createScriptedLlm(), topicStore: TopicStore = topics) {
  const queue = createFakeQueue();
  return { llm, queue, handle: createTopicContentHandler({ topics: topicStore, courses, quizzes, queue, llm }) };
}

describe('topic content job', () => {
  it('writes an outline then each part, and marks the topic ready with a heading before each part', async () => {
    const { courseId, topicIds } = await generatingCourse();
    const { llm, queue, handle } = handlerWith();
    scriptLesson(llm, 'Two');
    await handle({ topicId: topicIds[1]!, generation: 0, isLastAttempt: false });

    expect(llm.prompts).toHaveLength(1 + PARTS);
    expect(llm.options.every((option) => option === undefined)).toBe(true);
    const list = await topics.listForCourse(courseId);
    expect(list[1]).toMatchObject({ status: 'ready', sections: lessonFor('Two'), lessonParts: { done: PARTS, total: PARTS } });
    expect(list[1]!.sections.filter((section) => section.type === 'heading')).toHaveLength(PARTS);
    expect(isOutlinePrompt(llm.prompts[0]!)).toBe(true);
    expect(llm.prompts[0]).toMatch(/topic 2 of 3/i);
    expect(llm.prompts[0]).toContain('intermediate');
    expect(llm.prompts[1]).toMatch(/part 1 of 5/i);
    expect(llm.prompts[5]).toMatch(/part 5 of 5/i);
    expect(queue.quizJobs).toEqual([{ topicId: topicIds[1], generation: 0 }]);
  });

  it('resumes from the stored outline and parts without asking for the outline again', async () => {
    const { courseId, topicIds } = await generatingCourse();
    await storeProgress(topicIds[0]!, 'One', 2);
    const { llm, handle } = handlerWith();
    for (let i = 2; i < PARTS; i++) llm.reply(partFor('One', i));
    await handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: false });

    expect(llm.prompts).toHaveLength(3);
    expect(llm.prompts.some(isOutlinePrompt)).toBe(false);
    expect(llm.prompts[0]).toMatch(/part 3 of 5/i);
    expect((await topics.listForCourse(courseId))[0]).toMatchObject({ status: 'ready', sections: lessonFor('One') });
  });

  it('keeps the outline and finished parts when a part fails, and fails the topic only on the last attempt', async () => {
    const { courseId, topicIds, status } = await generatingCourse();
    const { llm, handle } = handlerWith();
    llm.reply(outlineFor('One'));
    for (let i = 0; i < 3; i++) llm.reply(partFor('One', i));
    llm.fail(new AiGenerationError('busy'));
    await expect(handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: false })).rejects.toBeInstanceOf(AiGenerationError);

    let found = await topics.findWithCourse(topicIds[0]!);
    expect(found!.topic.status).toBe('pending');
    expect(found!.topic.outline).toEqual(outlineFor('One'));
    expect(found!.topic.parts).toEqual([0, 1, 2].map((i) => partFor('One', i).sections));
    expect(await status()).toBe('generating');

    llm.fail(new AiGenerationError('still busy'));
    await expect(handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: true })).rejects.toBeInstanceOf(AiGenerationError);
    expect(llm.prompts.slice(-1)[0]).toMatch(/part 4 of 5/i);
    found = await topics.findWithCourse(topicIds[0]!);
    expect(found!.topic.status).toBe('failed');
    expect(found!.topic.outline).toEqual(outlineFor('One'));
    expect(found!.topic.parts).toHaveLength(3);
    expect(await status()).toBe('failed');
    expect((await topics.listForCourse(courseId))[0]!.lessonParts).toEqual({ done: 3, total: PARTS });
  });

  it('when an overlapping job stores the same part first, re-reads and continues from the first missing part', async () => {
    const { courseId, topicIds } = await generatingCourse();
    await storeProgress(topicIds[0]!, 'One', 0);
    const winner = [
      { type: 'text' as const, text: 'Winner part 1' },
      { type: 'text' as const, text: 'Winner part 1 again' },
    ];
    let raced = false;
    // The other job's save for part 0 lands while this job's part 0 call is running.
    const racing: TopicStore = {
      ...topics,
      async savePart(topicId, partIndex, sections) {
        if (!raced) {
          raced = true;
          expect(await topics.savePart(topicId, partIndex, winner)).toBe(true);
        }
        return topics.savePart(topicId, partIndex, sections);
      },
    };
    const { llm, handle } = handlerWith(createScriptedLlm(), racing);
    for (let i = 0; i < PARTS; i++) llm.reply(partFor('Loser', i));
    llm.reply(partFor('Never', 0));
    await handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: false });

    // Part 0 lost, then parts 1..4: five calls, the sixth reply is never used.
    expect(llm.prompts).toHaveLength(PARTS);
    expect(llm.prompts[1]).toMatch(/part 2 of 5/i);
    const sections = (await topics.listForCourse(courseId))[0]!.sections;
    expect(sections.filter((section) => section.type === 'heading')).toHaveLength(PARTS);
    expect(sections.slice(0, 3)).toEqual([{ type: 'heading', text: 'One part 1' }, ...winner]);
    expect(JSON.stringify(sections)).not.toContain('Loser part 1 explained');
    expect(JSON.stringify(sections)).toContain('Loser part 2 explained');
  });

  it('gives up with an error instead of looping when a write never makes progress', async () => {
    const { courseId, topicIds } = await generatingCourse();
    await storeProgress(topicIds[0]!, 'One', 0);
    const stuck: TopicStore = { ...topics, savePart: async () => false };
    const { llm, handle } = handlerWith(createScriptedLlm(), stuck);
    for (let i = 0; i < 20; i++) llm.reply(partFor('One', 0));
    await expect(handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: false })).rejects.toThrow(/progress/i);
    expect(llm.prompts.length).toBeLessThanOrEqual(PARTS + 2);
    expect((await topics.listForCourse(courseId))[0]!.status).toBe('pending');
  });

  it('marks a course without quizzes ready when the last topic is done, and not before', async () => {
    const { topicIds, status } = await generatingCourse({ withoutQuizzes: true });
    const { llm, handle } = handlerWith();
    scriptLesson(llm, 'One');
    scriptLesson(llm, 'Two');
    scriptLesson(llm, 'Three');
    await handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: false });
    await handle({ topicId: topicIds[1]!, generation: 0, isLastAttempt: false });
    expect(await status()).toBe('generating');
    await handle({ topicId: topicIds[2]!, generation: 0, isLastAttempt: false });
    expect(await status()).toBe('ready');
  });

  it('does not regenerate a topic that is already ready', async () => {
    const { topicIds } = await generatingCourse();
    const { llm, handle } = handlerWith();
    scriptLesson(llm, 'One');
    await handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: false });
    await handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: false });
    expect(llm.prompts).toHaveLength(1 + PARTS);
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

  it('a stale job failing on its last attempt leaves the current run alone and still rethrows', async () => {
    const { courseId, topicIds, status } = await generatingCourse();
    const { llm, handle } = handlerWith();
    llm.fail(new AiGenerationError('stale failure'), 50);

    const running = handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: true });
    const settled = expect(running).rejects.toBeInstanceOf(AiGenerationError);
    // While the run-0 call is in flight, the course fails and the creator retries (run 1).
    await new Promise((resolve) => setTimeout(resolve, 10));
    await courses.transition(courseId, ['generating'], 'failed');
    await courses.transition(courseId, ['failed'], 'generating', { incrementRetry: true });
    await settled;

    expect((await topics.listForCourse(courseId))[0]?.status).toBe('pending');
    expect(await status()).toBe('generating');
  });

  it('rethrows the original error without marking anything when the re-read itself fails', async () => {
    const { courseId, topicIds, status } = await generatingCourse();
    let reads = 0;
    const flaky: TopicStore = {
      ...topics,
      findWithCourse: async (id) => {
        if (++reads > 1) throw new Error('db down');
        return topics.findWithCourse(id);
      },
    };
    const { llm, handle } = handlerWith(createScriptedLlm(), flaky);
    llm.fail(new AiGenerationError('original'));
    await expect(handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: true })).rejects.toThrow('original');
    expect((await topics.listForCourse(courseId))[0]?.status).toBe('pending');
    expect(await status()).toBe('generating');
  });

  it('completes a course without quizzes exactly once when the last two topics finish in parallel', async () => {
    const { topicIds, status } = await generatingCourse({ withoutQuizzes: true });
    const { llm, handle } = handlerWith();
    scriptLesson(llm, 'One');
    await handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: false });
    // Both topics are one part away from done, so their last calls run in parallel.
    await storeProgress(topicIds[1]!, 'Two', PARTS - 1);
    await storeProgress(topicIds[2]!, 'Three', PARTS - 1);
    llm.reply(partFor('Two', PARTS - 1), 20);
    llm.reply(partFor('Three', PARTS - 1), 20);
    await Promise.all([
      handle({ topicId: topicIds[1]!, generation: 0, isLastAttempt: false }),
      handle({ topicId: topicIds[2]!, generation: 0, isLastAttempt: false }),
    ]);
    expect(await status()).toBe('ready');
  });

  it('enqueues the quiz job once the lesson is ready', async () => {
    const { topicIds, status } = await generatingCourse();
    const { llm, queue, handle } = handlerWith();
    scriptLesson(llm, 'One');
    await handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: false });
    expect(queue.quizJobs).toEqual([{ topicId: topicIds[0], generation: 0 }]);
    // The course waits for the quiz even when every lesson is ready.
    scriptLesson(llm, 'Two');
    scriptLesson(llm, 'Three');
    await handle({ topicId: topicIds[1]!, generation: 0, isLastAttempt: false });
    await handle({ topicId: topicIds[2]!, generation: 0, isLastAttempt: false });
    expect(queue.quizJobs).toHaveLength(3);
    expect(await status()).toBe('generating');
  });

  it('a lesson job retried after the lesson is ready enqueues no second quiz job', async () => {
    const { topicIds } = await generatingCourse();
    const { llm, queue, handle } = handlerWith();
    scriptLesson(llm, 'One');
    await handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: false });
    await handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: false });
    expect(queue.quizJobs).toHaveLength(1);
  });

  it('a lesson job made stale by a retry between parts stops, and the current run resumes its parts', async () => {
    const { courseId, topicIds } = await generatingCourse();
    await storeProgress(topicIds[0]!, 'One', 0);
    const { llm, queue, handle } = handlerWith();
    llm.reply(partFor('One', 0), 50);
    llm.reply(partFor('Never', 1));

    const running = handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: false });
    // While the run-0 part call is in flight, the course fails and the creator retries (run 1).
    await new Promise((resolve) => setTimeout(resolve, 10));
    await courses.transition(courseId, ['generating'], 'failed');
    await courses.transition(courseId, ['failed'], 'generating', { incrementRetry: true });
    await running;

    // The finished part is kept for the new run; the stale job asks for nothing more and writes no lesson.
    expect(llm.prompts).toHaveLength(1);
    const found = await topics.findWithCourse(topicIds[0]!);
    expect(found!.topic).toMatchObject({ status: 'pending', sections: [] });
    expect(found!.topic.parts).toHaveLength(1);
    expect(queue.quizJobs).toHaveLength(0);

    const current = handlerWith();
    for (let i = 1; i < PARTS; i++) current.llm.reply(partFor('One', i));
    await current.handle({ topicId: topicIds[0]!, generation: 1, isLastAttempt: false });
    expect(current.llm.prompts).toHaveLength(PARTS - 1);
    expect((await topics.listForCourse(courseId))[0]).toMatchObject({ status: 'ready', sections: lessonFor('One') });
    expect(current.queue.quizJobs).toEqual([{ topicId: topicIds[0], generation: 1 }]);

    // The quiz job of that generation writes the quiz.
    const quizLlm = createScriptedLlm();
    quizLlm.reply({
      questions: [
        ...[1, 2, 3].map((n) => ({
          kind: 'multiple_choice',
          prompt: `Question ${n}?`,
          options: ['A', 'B', 'C', 'D'],
          correctIndex: 1,
          explanation: 'Because B.',
        })),
        ...[4, 5].map((n) => ({
          kind: 'true_false',
          prompt: `Statement ${n}.`,
          options: ['True', 'False'],
          correctIndex: 0,
          explanation: 'It is true.',
        })),
      ],
    });
    await createTopicQuizHandler({ quizzes, courses, llm: quizLlm })({ ...current.queue.quizJobs[0]!, isLastAttempt: false });
    const quiz = await db.pool.query('select status from topic_quizzes where topic_id = $1', [topicIds[0]]);
    expect(quiz.rows[0].status).toBe('ready');
  });

  it('a topic without a quiz row enqueues nothing', async () => {
    const { topicIds } = await generatingCourse({ withoutQuizzes: true });
    const { llm, queue, handle } = handlerWith();
    scriptLesson(llm, 'One');
    await handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: false });
    expect(queue.quizJobs).toHaveLength(0);
    expect((await topics.listForCourse((await db.pool.query('select course_id from topics where id = $1', [topicIds[0]])).rows[0].course_id))[0]?.status).toBe('ready');
  });

  it('when enqueueing the quiz fails the lesson stays ready, the quiz and course become failed', async () => {
    const { courseId, topicIds, status } = await generatingCourse();
    const { llm, queue, handle } = handlerWith();
    scriptLesson(llm, 'One');
    queue.failNext(new Error('queue down'));

    await handle({ topicId: topicIds[0]!, generation: 0, isLastAttempt: false });

    expect((await topics.listForCourse(courseId))[0]?.status).toBe('ready');
    const quiz = await db.pool.query('select status from topic_quizzes where topic_id = $1', [topicIds[0]]);
    expect(quiz.rows[0].status).toBe('failed');
    expect(await status()).toBe('failed');
    const row = await db.pool.query('select error from courses where id = $1', [courseId]);
    expect(row.rows[0].error).toBe(TOPICS_FAILED_MESSAGE);
  });
});
