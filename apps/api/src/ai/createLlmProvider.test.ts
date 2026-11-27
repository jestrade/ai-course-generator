import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { createLlmProvider } from './createLlmProvider';

describe('createLlmProvider', () => {
  it('returns the unavailable provider when nothing is configured', () => {
    const provider = createLlmProvider({ provider: 'none' });
    expect(provider.name).toBe('none');
    expect(provider.available).toBe(false);
  });

  it('returns a Gemini provider for a gemini config', () => {
    const provider = createLlmProvider({ provider: 'gemini', apiKey: 'k', model: 'm' });
    expect(provider.name).toBe('gemini');
    expect(provider.available).toBe(true);
  });

  it('returns an Ollama provider wired to the configured URL and the injected fetch', async () => {
    const fetchMock = vi.fn(
      async (_url: string | URL | Request, _init?: RequestInit) =>
        new Response(JSON.stringify({ message: { content: '{"ok":true}' } })),
    );
    const provider = createLlmProvider(
      { provider: 'ollama', baseUrl: 'http://ollama.test:11434', model: 'm' },
      fetchMock as unknown as typeof fetch,
    );
    expect(provider.name).toBe('ollama');
    await expect(provider.generateStructured('p', z.object({ ok: z.boolean() }))).resolves.toEqual({
      ok: true,
    });
    expect(String(fetchMock.mock.calls[0]![0])).toBe('http://ollama.test:11434/api/chat');
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1]?.body)).model).toBe('m');
  });
});
