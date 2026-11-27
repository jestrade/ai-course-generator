import { z } from 'zod';

export const configDtoSchema = z.object({
  aiAvailable: z.boolean(),
});
export type ConfigDto = z.infer<typeof configDtoSchema>;
