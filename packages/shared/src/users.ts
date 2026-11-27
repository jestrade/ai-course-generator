import { z } from 'zod';
import { roleSchema } from './roles';

export const userDtoSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  name: z.string(),
  avatarUrl: z.string().nullable(),
  role: roleSchema,
  active: z.boolean(),
});
export type UserDto = z.infer<typeof userDtoSchema>;

export const adminUsersQuerySchema = z.object({
  role: roleSchema.optional(),
  q: z.string().max(100).optional(),
});
export type AdminUsersQuery = z.infer<typeof adminUsersQuerySchema>;

export const adminUserPatchSchema = z
  .object({
    role: roleSchema.optional(),
    active: z.boolean().optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, {
    message: 'At least one field is required',
  });
export type AdminUserPatch = z.infer<typeof adminUserPatchSchema>;
