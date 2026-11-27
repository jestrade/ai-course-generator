import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { toJsonSchema } from './jsonSchema';

describe('toJsonSchema', () => {
  it('converts a zod object to a JSON Schema without the $schema key', () => {
    const schema = toJsonSchema(z.object({ a: z.string(), n: z.number().optional() }));
    expect(schema.type).toBe('object');
    expect(schema.properties).toHaveProperty('a');
    expect(schema.required).toEqual(['a']);
    expect(schema).not.toHaveProperty('$schema');
  });
});
