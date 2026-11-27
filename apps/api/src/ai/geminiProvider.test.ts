import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { createGeminiProvider } from './geminiProvider';
import { AiGenerationError } from './provider';

const schema = z.object({ title: z.string() });
const API_KEY = 'super-secret-key';

const candidate = (text: string) =>
  new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }] }));

function makeFetch(...responses: (Response | Error)[]) {
  const queue = [...responses];
  return vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => {
    const next = queue.shift();
    if (next === undefined) throw new Error('unexpected extra fetch call');
    if (next instanceof Error) throw next;
    return next;
  });
}

const provider = (fetchImpl: typeof fetch, timeoutMs?: number) =>
  createGeminiProvider({ apiKey: API_KEY, model: 'test-model', timeoutMs, fetch: fetchImpl });

describe('createGeminiProvider', () => {
  it('identifies itself as an available gemini provider', () => {
    const p = provider(makeFetch());
    expect(p.name).toBe('gemini');
    expect(p.available).toBe(true);
  });

  it('calls generateContent with the key in a header, never in the URL', async () => {
    const fetchMock = makeFetch(candidate('{"title":"X"}'));
    await provider(fetchMock).generateStructured('Make a title', schema);

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/test-model:generateContent',
    );
    expect(String(url)).not.toContain(API_KEY);
    expect(init?.method).toBe('POST');
    expect(new Headers(init?.headers).get('x-goog-api-key')).toBe(API_KEY);
  });

  it('asks for JSON output that follows the schema', async () => {
    const fetchMock = makeFetch(candidate('{"title":"X"}'));
    await provider(fetchMock).generateStructured('Make a title', schema);

    const body = JSON.parse(String(fetchMock.mock.calls[0]![1]?.body));
    expect(body.generationConfig.responseMimeType).toBe('application/json');
    expect(body.generationConfig.responseJsonSchema).toMatchObject({ type: 'object' });
    expect(body.contents).toHaveLength(1);
    expect(body.contents[0].role).toBe('user');
    expect(body.contents[0].parts[0].text).toContain('Make a title');
    expect(body.contents[0].parts[0].text).toContain('"title"');
  });

  it('returns the parsed JSON from the first candidate', async () => {
    const result = await provider(makeFetch(candidate('{"title":"X"}'))).generateStructured('p', schema);
    expect(result).toEqual({ title: 'X' });
  });

  it('joins text split across several parts', async () => {
    const response = new Response(
      JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"title":' }, { text: '"X"}' }] } }] }),
    );
    await expect(provider(makeFetch(response)).generateStructured('p', schema)).resolves.toEqual({
      title: 'X',
    });
  });

  it('rejects with AiGenerationError when there are no candidates', async () => {
    const response = new Response(JSON.stringify({ promptFeedback: { blockReason: 'SAFETY' } }));
    const error = await provider(makeFetch(response))
      .generateStructured('p', schema)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiGenerationError);
    expect((error as Error).message).toContain('SAFETY');
  });

  it('rejects with AiGenerationError when the candidate was cut off without text', async () => {
    const response = new Response(JSON.stringify({ candidates: [{ finishReason: 'SAFETY' }] }));
    const error = await provider(makeFetch(response))
      .generateStructured('p', schema)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiGenerationError);
    expect((error as Error).message).toContain('SAFETY');
  });

  it('rejects on HTTP 429 without retrying or leaking the key', async () => {
    const fetchMock = makeFetch(new Response(`quota for ${API_KEY}`, { status: 429 }));
    const error = await provider(fetchMock)
      .generateStructured('p', schema)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiGenerationError);
    expect((error as Error).message).toContain('429');
    expect((error as Error).message).not.toContain(API_KEY);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("keeps Gemini's error message as detail so a bad request can be diagnosed", async () => {
    const body = JSON.stringify({ error: { code: 400, message: 'API key not valid. Please pass a valid API key.' } });
    const error = (await provider(makeFetch(new Response(body, { status: 400 })))
      .generateStructured('p', schema)
      .catch((e: unknown) => e)) as AiGenerationError;
    expect(error.detail).toBe('API key not valid. Please pass a valid API key.');
  });

  it('redacts the API key if the provider echoes it back in the error body', async () => {
    const body = JSON.stringify({ error: { message: `bad request for key ${API_KEY} today` } });
    const error = (await provider(makeFetch(new Response(body, { status: 400 })))
      .generateStructured('p', schema)
      .catch((e: unknown) => e)) as AiGenerationError;
    expect(error.detail).toContain('bad request for key');
    expect(error.detail).not.toContain(API_KEY);
  });

  it('wraps a network failure in AiGenerationError without the key', async () => {
    const error = await provider(makeFetch(new TypeError(`fetch failed for ${API_KEY}`)))
      .generateStructured('p', schema)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiGenerationError);
    expect((error as Error).message).not.toContain(API_KEY);
  });

  it('rejects instead of hanging when the request times out', async () => {
    const hanging = vi.fn(
      (_url: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
        }),
    );
    await expect(
      provider(hanging as unknown as typeof fetch, 20).generateStructured('p', schema),
    ).rejects.toBeInstanceOf(AiGenerationError);
  });

  it('retries once when the first reply is invalid and returns the second', async () => {
    const fetchMock = makeFetch(candidate('{"title":1}'), candidate('{"title":"Fixed"}'));
    await expect(provider(fetchMock).generateStructured('p', schema)).resolves.toEqual({
      title: 'Fixed',
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
