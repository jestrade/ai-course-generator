import type { CategoryDto } from '@coursegen/shared';
import { isUuid } from '../db/ids';
import type { Pool } from '../db/pool';

export interface CategoryStore {
  list(): Promise<CategoryDto[]>;
  findById(id: string): Promise<CategoryDto | null>;
}

export function createCategoryStore(pool: Pool): CategoryStore {
  return {
    async list() {
      const { rows } = await pool.query<CategoryDto>('select id, name, icon from categories order by name');
      return rows;
    },

    async findById(id) {
      if (!isUuid(id)) return null;
      const { rows } = await pool.query<CategoryDto>('select id, name, icon from categories where id = $1', [id]);
      return rows[0] ?? null;
    },
  };
}
