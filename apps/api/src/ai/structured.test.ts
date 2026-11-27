import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { AiGenerationError } from './provider';
import { generateValidated } from './structured';

const schema = z.object({ title: z.string() });

const completes = (...replies: string[]) => {
  const queue = [...replies];
  return vi.fn(async (_prompt: string) => {
    const next = queue.shift();
    if (next === undefined) throw new Error('unexpected extra call');
    return next;
  });
};

describe('generateValidated', () => {
  it('parses plain JSON', async () => {
    const complete = completes('{"title":"A"}');
    await expect(generateValidated(complete, 'make one', schema)).resolves.toEqual({ title: 'A' });
    expect(complete).toHaveBeenCalledTimes(1);
    expect(complete).toHaveBeenCalledWith('make one');
  });

  it('parses JSON inside a markdown fence', async () => {
    const complete = completes('```json\n{"title":"A"}\n```');
    await expect(generateValidated(complete, 'p', schema)).resolves.toEqual({ title: 'A' });
  });

  it('parses JSON inside an unlabeled fence', async () => {
    const complete = completes('```\n{"title":"A"}\n```');
    await expect(generateValidated(complete, 'p', schema)).resolves.toEqual({ title: 'A' });
  });

  it('parses JSON surrounded by a sentence', async () => {
    const complete = completes('Sure! Here you go: {"title":"A"} Hope that helps.');
    await expect(generateValidated(complete, 'p', schema)).resolves.toEqual({ title: 'A' });
  });

  it('parses a top-level array', async () => {
    const complete = completes('Here: [{"title":"A"},{"title":"B"}]');
    await expect(generateValidated(complete, 'p', z.array(schema))).resolves.toEqual([
      { title: 'A' },
      { title: 'B' },
    ]);
  });

  it('retries once with the problem appended when the JSON fails the schema', async () => {
    const complete = completes('{"title":42}', '{"title":"Fixed"}');
    await expect(generateValidated(complete, 'original prompt', schema)).resolves.toEqual({
      title: 'Fixed',
    });
    expect(complete).toHaveBeenCalledTimes(2);
    const second = complete.mock.calls[1]![0];
    expect(second).toContain('original prompt');
    expect(second).toContain('invalid');
    expect(second).toContain('title');
  });

  it('retries once when the reply is not JSON at all', async () => {
    const complete = completes('I cannot do that.', '{"title":"Ok"}');
    await expect(generateValidated(complete, 'p', schema)).resolves.toEqual({ title: 'Ok' });
    expect(complete).toHaveBeenCalledTimes(2);
  });

  it('throws AiGenerationError after two schema failures and never returns the data', async () => {
    const complete = completes('{"title":1}', '{"title":2}');
    await expect(generateValidated(complete, 'p', schema)).rejects.toBeInstanceOf(AiGenerationError);
    expect(complete).toHaveBeenCalledTimes(2);
  });

  it('throws AiGenerationError after two replies that are not JSON', async () => {
    const complete = completes('nope', 'still nope');
    await expect(generateValidated(complete, 'p', schema)).rejects.toBeInstanceOf(AiGenerationError);
  });

  it('lets an error from the completion propagate without a retry', async () => {
    const boom = new AiGenerationError('upstream failed');
    const complete = vi.fn(async () => {
      throw boom;
    });
    await expect(generateValidated(complete, 'p', schema)).rejects.toBe(boom);
    expect(complete).toHaveBeenCalledTimes(1);
  });
});
