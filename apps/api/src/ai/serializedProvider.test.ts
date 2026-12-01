import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { LlmProvider } from './provider';
import { createSerializedProvider } from './serializedProvider';

const schema = z.string();

function fakeInner() {
  const seen: string[] = [];
  const pending: { resolve(v: string): void; reject(e: Error): void }[] = [];
  const inner: LlmProvider = {
    name: 'ollama',
    available: true,
    generateStructured<T>(prompt: string): Promise<T> {
      seen.push(prompt);
      return new Promise<T>((resolve, reject) =>
        pending.push({ resolve: resolve as (v: string) => void, reject }),
      );
    },
  };
  return { inner, seen, pending };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('createSerializedProvider', () => {
  it('runs one call at a time', async () => {
    const { inner, seen, pending } = fakeInner();
    const p = createSerializedProvider(inner);
    const calls = ['a', 'b', 'c'].map((x) => p.generateStructured(x, schema));
    await tick();
    expect(seen).toEqual(['a']);
    pending[0]!.resolve('ra');
    await tick();
    expect(seen).toEqual(['a', 'b']);
    pending[1]!.resolve('rb');
    await tick();
    pending[2]!.resolve('rc');
    await expect(Promise.all(calls)).resolves.toEqual(['ra', 'rb', 'rc']);
  });

  it('interactive calls jump the queue', async () => {
    const { inner, seen, pending } = fakeInner();
    const p = createSerializedProvider(inner);
    const a = p.generateStructured('A', schema, { priority: 'background' });
    const b = p.generateStructured('B', schema);
    const c = p.generateStructured('C', schema, { priority: 'interactive' });
    await tick();
    pending[0]!.resolve('a');
    await tick();
    expect(seen).toEqual(['A', 'C']);
    pending[1]!.resolve('c');
    await tick();
    expect(seen).toEqual(['A', 'C', 'B']);
    pending[2]!.resolve('b');
    await expect(Promise.all([a, b, c])).resolves.toEqual(['a', 'b', 'c']);
  });

  it('a failed call frees the slot', async () => {
    const { inner, seen, pending } = fakeInner();
    const p = createSerializedProvider(inner);
    const a = p.generateStructured('A', schema);
    const b = p.generateStructured('B', schema);
    await tick();
    const boom = new Error('boom');
    pending[0]!.reject(boom);
    await expect(a).rejects.toBe(boom);
    await tick();
    expect(seen).toEqual(['A', 'B']);
    pending[1]!.resolve('b');
    await expect(b).resolves.toBe('b');
  });

  it('a synchronous throw from the inner provider frees the slot', async () => {
    const seen: string[] = [];
    const inner: LlmProvider = {
      name: 'ollama',
      available: true,
      generateStructured<T>(prompt: string): Promise<T> {
        seen.push(prompt);
        if (prompt === 'A') throw new Error('sync');
        return Promise.resolve('ok' as T);
      },
    };
    const p = createSerializedProvider(inner);
    const a = p.generateStructured('A', schema);
    const b = p.generateStructured('B', schema);
    await expect(a).rejects.toThrow('sync');
    await expect(b).resolves.toBe('ok');
    expect(seen).toEqual(['A', 'B']);
  });

  it('keeps name and availability of the inner provider', () => {
    const { inner } = fakeInner();
    const p = createSerializedProvider({ ...inner, name: 'gemini', available: true });
    expect(p.name).toBe('gemini');
    expect(p.available).toBe(true);
  });
});
