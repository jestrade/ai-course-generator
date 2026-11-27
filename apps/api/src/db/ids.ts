import { z } from 'zod';

const uuid = z.uuid();

/** Ids come from URLs; anything that is not a uuid can never match a row. */
export const isUuid = (value: string): boolean => uuid.safeParse(value).success;
