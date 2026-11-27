import { z } from 'zod';

/** The JSON Schema for a zod schema, without the `$schema` key some APIs reject. */
export function toJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const { $schema: _dropped, ...rest } = z.toJSONSchema(schema) as Record<string, unknown>;
  return rest;
}
