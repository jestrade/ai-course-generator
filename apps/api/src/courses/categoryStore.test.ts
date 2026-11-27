import { afterAll, describe, expect, it } from 'vitest';
import { withTestDb } from '../db/testDb';
import { createCategoryStore } from './categoryStore';

const db = await withTestDb();
const categories = createCategoryStore(db.pool);
afterAll(() => db.close());

describe('category store', () => {
  it('lists the four seeded categories by name', async () => {
    const list = await categories.list();
    expect(list.map((c) => [c.name, c.icon])).toEqual([
      ['Business', '💼'],
      ['Code', '💻'],
      ['Data', '📊'],
      ['Design', '🎨'],
    ]);
  });

  it('finds a category by id and returns null for an unknown or malformed id', async () => {
    const [first] = await categories.list();
    expect(await categories.findById(first!.id)).toEqual(first);
    expect(await categories.findById('00000000-0000-4000-8000-000000000000')).toBeNull();
    expect(await categories.findById('not-a-uuid')).toBeNull();
  });

  it('survives a test reset', async () => {
    await db.reset();
    expect(await categories.list()).toHaveLength(4);
  });
});
