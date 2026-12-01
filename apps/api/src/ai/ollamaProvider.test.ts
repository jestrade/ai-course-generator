import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { AiGenerationError } from './provider';
import { createOllamaProvider } from './ollamaProvider';

const schema = z.object({ title: z.string() });

const reply = (content: string, status = 200) =>
  new Response(JSON.stringify({ message: { role: 'assistant', content } }), { status });

function makeFetch(...responses: (Response | Error)[]) {
  const queue = [...responses];
  return vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => {
    const next = queue.shift();
    if (next === undefined) throw new Error('unexpected extra fetch call');
    if (next instanceof Error) throw next;
    return next;
  });
}

const provider = (fetchImpl: typeof fetch, extra: { baseUrl?: string; timeoutMs?: number; keepAlive?: string } = {}) =>
  createOllamaProvider({
    baseUrl: extra.baseUrl ?? 'http://ollama.test:11434',
    model: 'test-model',
    timeoutMs: extra.timeoutMs,
    keepAlive: extra.keepAlive,
    fetch: fetchImpl,
  });

describe('createOllamaProvider', () => {
  it('identifies itself as an available ollama provider', () => {
    const p = provider(makeFetch());
    expect(p.name).toBe('ollama');
    expect(p.available).toBe(true);
  });

  it('posts a non-streaming chat request with the schema as format', async () => {
    const fetchMock = makeFetch(reply('{"title":"X"}'));
    const result = await provider(fetchMock).generateStructured('Make a title', schema);

    expect(result).toEqual({ title: 'X' });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe('http://ollama.test:11434/api/chat');
    expect(init?.method).toBe('POST');
    const body = JSON.parse(String(init?.body));
    expect(body).toMatchObject({ model: 'test-model', stream: false });
    expect(body.format).toMatchObject({ type: 'object' });
    expect(body.options).toEqual({ num_ctx: 16384 });
    expect(body.keep_alive).toBe('30m');
    expect(body.messages).toHaveLength(1);
    expect(body.messages[0].role).toBe('user');
    expect(body.messages[0].content).toContain('Make a title');
    expect(body.messages[0].content).toContain('"title"');
  });

  it.each([
    ['-1', -1],
    ['0', 0],
    ['30m', '30m'],
    ['1h', '1h'],
  ])('sends keep_alive %s as %j', async (keepAlive, expected) => {
    const fetchMock = makeFetch(reply('{"title":"X"}'));
    await provider(fetchMock, { keepAlive }).generateStructured('p', schema);
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1]?.body)).keep_alive).toBe(expected);
  });

  it('keeps a single slash when the base URL ends with one', async () => {
    const fetchMock = makeFetch(reply('{"title":"X"}'));
    await provider(fetchMock, { baseUrl: 'http://ollama.test:11434/' }).generateStructured('p', schema);
    expect(String(fetchMock.mock.calls[0]![0])).toBe('http://ollama.test:11434/api/chat');
  });

  it('passes an abort signal on every call', async () => {
    const fetchMock = makeFetch(reply('{"title":"X"}'));
    await provider(fetchMock).generateStructured('p', schema);
    expect(fetchMock.mock.calls[0]![1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it('rejects with AiGenerationError on an HTTP error and does not retry', async () => {
    const fetchMock = makeFetch(new Response('boom', { status: 500 }));
    const error = await provider(fetchMock)
      .generateStructured('p', schema)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiGenerationError);
    expect((error as Error).message).toMatch(/ollama/);
    expect((error as Error).message).toContain('500');
    expect((error as Error).message).not.toContain('boom');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps the provider error text as detail, out of the message', async () => {
    const fetchMock = makeFetch(
      new Response(JSON.stringify({ error: "model 'x' not found" }), { status: 404 }),
    );
    const error = (await provider(fetchMock)
      .generateStructured('p', schema)
      .catch((e: unknown) => e)) as AiGenerationError;
    expect(error.detail).toBe("model 'x' not found");
    expect(error.message).not.toContain('not found');
  });

  it('caps the detail at 300 characters', async () => {
    const fetchMock = makeFetch(new Response('x'.repeat(5000), { status: 500 }));
    const error = (await provider(fetchMock)
      .generateStructured('p', schema)
      .catch((e: unknown) => e)) as AiGenerationError;
    expect(error.detail?.length).toBe(300);
  });

  it('has no detail when the error body is empty', async () => {
    const fetchMock = makeFetch(new Response(null, { status: 502 }));
    const error = (await provider(fetchMock)
      .generateStructured('p', schema)
      .catch((e: unknown) => e)) as AiGenerationError;
    expect(error.detail).toBeUndefined();
  });

  it('wraps a network failure in AiGenerationError with the cause attached', async () => {
    const cause = new TypeError('fetch failed');
    const error = await provider(makeFetch(cause))
      .generateStructured('p', schema)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiGenerationError);
    expect((error as Error).cause).toBe(cause);
  });

  it('rejects with AiGenerationError instead of hanging when the request times out', async () => {
    const hanging = vi.fn(
      (_url: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
        }),
    );
    await expect(
      provider(hanging as unknown as typeof fetch, { timeoutMs: 20 }).generateStructured('p', schema),
    ).rejects.toBeInstanceOf(AiGenerationError);
  });

  it('rejects when the response has no message content', async () => {
    const fetchMock = makeFetch(new Response(JSON.stringify({ done: true }), { status: 200 }));
    await expect(provider(fetchMock).generateStructured('p', schema)).rejects.toBeInstanceOf(
      AiGenerationError,
    );
  });

  it('retries once when the first reply is invalid and returns the second', async () => {
    const fetchMock = makeFetch(reply('{"title":1}'), reply('{"title":"Fixed"}'));
    await expect(provider(fetchMock).generateStructured('p', schema)).resolves.toEqual({
      title: 'Fixed',
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondBody = JSON.parse(String(fetchMock.mock.calls[1]![1]?.body));
    expect(secondBody.messages[0].content).toContain('invalid');
  });
});
