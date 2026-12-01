import type { TopicProposal } from '@coursegen/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { withTestDb } from '../db/testDb';
import { createUserStore } from '../db/users';
import { createAiRateLimiter } from '../rateLimit/aiRateLimiter';
import { createScriptedLlm } from '../test/scriptedLlm';
import { createCategoryStore } from './categoryStore';
import { createCourseStore, type CourseStore } from './courseStore';
import { createDraftingService } from './draftingService';
import { UpdateInProgressError } from './errors';

const db = await withTestDb();
const users = createUserStore(db.pool);
const categories = createCategoryStore(db.pool);
const real = createCourseStore(db.pool);

beforeEach(() => db.reset());
afterAll(() => db.close());

const outline = (prefix: string): TopicProposal[] =>
  [1, 2, 3].map((n) => ({ title: `${prefix} topic ${n}`, summary: `${prefix} ${n}` }));

async function draft() {
  const me = await users.upsertFromGoogle({ sub: 'c', email: 'c@x.com', emailVerified: true, name: 'C' }, new Set());
  const [category] = await categories.list();
  const id = await real.createDraft({
    creatorId: me.id,
    idea: 'UX',
    level: 'beginner',
    categoryId: category!.id,
    title: 'Version 1',
    draftTopics: outline('v1'),
    assistantReply: 'Hi',
  });
  return { creatorId: me.id, id };
}

function serviceWith(courses: CourseStore) {
  const llm = createScriptedLlm();
  const service = createDraftingService({
    courses,
    categories,
    llm,
    rateLimiter: createAiRateLimiter(db.pool, { perHour: 100 }),
  });
  return { llm, service };
}

describe('drafting service concurrency', () => {
  it('builds the prompt from the outline as it is once the update slot is taken', async () => {
    const { creatorId, id } = await draft();
    let first = true;
    // Another tab's update lands between this request's first read and its slot.
    const racing: CourseStore = {
      ...real,
      async findForCreator(courseId, ownerId) {
        const row = await real.findForCreator(courseId, ownerId);
        if (first) {
          first = false;
          const slot = (await real.beginProposal(courseId, new Date()))!;
          await real.finishProposal(courseId, slot.token, {
            userMessage: 'other tab',
            reply: 'ok',
            title: 'Version 2',
            draftTopics: outline('v2'),
          });
        }
        return row;
      },
    };
    const { llm, service } = serviceWith(racing);
    llm.reply({ title: 'Version 3', topics: outline('v3'), reply: 'done' });

    await service.sendMessage(creatorId, id, 'mine');

    expect(llm.prompts[0]).toContain('Version 2');
    expect(llm.prompts[0]).toContain('v2 topic 1');
    expect(llm.prompts[0]).not.toContain('v1 topic 1');
  });

  it('reports a conflict instead of writing when its update was taken over meanwhile', async () => {
    const { creatorId, id } = await draft();
    const stealing: CourseStore = {
      ...real,
      async finishProposal(courseId, token, result) {
        // A newer request took the slot after this one's lock went stale.
        await real.beginProposal(courseId, new Date(Date.now() + 11 * 60_000));
        return real.finishProposal(courseId, token, result);
      },
    };
    const { llm, service } = serviceWith(stealing);
    llm.reply({ title: 'Late', topics: outline('late'), reply: 'late' });

    await expect(service.sendMessage(creatorId, id, 'mine')).rejects.toBeInstanceOf(UpdateInProgressError);
    expect((await real.findForCreator(id, creatorId))?.title).toBe('Version 1');
  });

  it('asks for interactive priority on start and on every chat message', async () => {
    const { creatorId, id } = await draft();
    const { llm, service } = serviceWith(real);
    const [category] = await categories.list();
    llm.reply({ title: 'T', topics: outline('s'), reply: 'hi' });
    llm.reply({ title: 'T2', topics: outline('m'), reply: 'ok' });

    await service.start(creatorId, { idea: 'Another idea', level: 'beginner', categoryId: category!.id, language: 'en' });
    await service.sendMessage(creatorId, id, 'change it');

    expect(llm.options).toEqual([{ priority: 'interactive' }, { priority: 'interactive' }]);
  });
});
