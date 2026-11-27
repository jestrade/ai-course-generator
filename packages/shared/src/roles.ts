import { z } from 'zod';

export const roleSchema = z.enum(['student', 'creator', 'admin']);
export type Role = z.infer<typeof roleSchema>;
