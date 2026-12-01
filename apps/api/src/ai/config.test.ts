import { describe, expect, it } from 'vitest';
import { loadAiConfig } from './config';

const gemini = { GEMINI_API_KEY: 'key-123', GEMINI_MODEL: 'some-gemini-model' };
const ollama = { OLLAMA_BASE_URL: 'http://localhost:11434', OLLAMA_MODEL: 'some-local-model' };

describe('loadAiConfig', () => {
  it('is "none" when nothing is configured', () => {
    expect(loadAiConfig({})).toEqual({ provider: 'none' });
  });

  it('picks Gemini when only Gemini is configured', () => {
    expect(loadAiConfig(gemini)).toEqual({
      provider: 'gemini',
      apiKey: 'key-123',
      model: 'some-gemini-model',
    });
  });

  it('picks Ollama when only Ollama is configured and drops a trailing slash', () => {
    expect(loadAiConfig({ ...ollama, OLLAMA_BASE_URL: 'http://localhost:11434/' })).toEqual({
      provider: 'ollama',
      baseUrl: 'http://localhost:11434',
      model: 'some-local-model',
      numCtx: 16384,
      keepAlive: '30m',
    });
  });

  it('reads the Ollama context size and keep-alive', () => {
    expect(loadAiConfig({ ...ollama, OLLAMA_NUM_CTX: '4096', OLLAMA_KEEP_ALIVE: '1h' })).toMatchObject({
      numCtx: 4096,
      keepAlive: '1h',
    });
  });

  it('rejects an invalid OLLAMA_NUM_CTX', () => {
    expect(() => loadAiConfig({ ...ollama, OLLAMA_NUM_CTX: 'abc' })).toThrow(/OLLAMA_NUM_CTX/);
    expect(() => loadAiConfig({ ...ollama, OLLAMA_NUM_CTX: '0' })).toThrow(/OLLAMA_NUM_CTX/);
  });

  it('refuses to start when both are configured without AI_PROVIDER', () => {
    expect(() => loadAiConfig({ ...gemini, ...ollama })).toThrow(/AI_PROVIDER/);
  });

  it('lets AI_PROVIDER choose when both are configured', () => {
    expect(loadAiConfig({ ...gemini, ...ollama, AI_PROVIDER: 'ollama' }).provider).toBe('ollama');
    expect(loadAiConfig({ ...gemini, ...ollama, AI_PROVIDER: 'gemini' }).provider).toBe('gemini');
  });

  it('rejects AI_PROVIDER naming a provider that is not configured', () => {
    expect(() => loadAiConfig({ ...ollama, AI_PROVIDER: 'gemini' })).toThrow(/GEMINI_API_KEY/);
    expect(() => loadAiConfig({ AI_PROVIDER: 'ollama' })).toThrow(/OLLAMA_BASE_URL/);
  });

  it('requires GEMINI_MODEL when the Gemini key is set', () => {
    expect(() => loadAiConfig({ GEMINI_API_KEY: 'key-123' })).toThrow(/GEMINI_MODEL/);
  });

  it('requires OLLAMA_MODEL when the Ollama URL is set', () => {
    expect(() => loadAiConfig({ OLLAMA_BASE_URL: 'http://localhost:11434' })).toThrow(/OLLAMA_MODEL/);
  });

  it('treats blank values as unset', () => {
    expect(
      loadAiConfig({ GEMINI_API_KEY: '', GEMINI_MODEL: '', OLLAMA_BASE_URL: '  ', AI_PROVIDER: '' }),
    ).toEqual({ provider: 'none' });
  });

  it('rejects an unknown AI_PROVIDER', () => {
    expect(() => loadAiConfig({ ...gemini, AI_PROVIDER: 'openai' })).toThrow(/AI_PROVIDER/);
  });

  it('rejects an invalid OLLAMA_BASE_URL', () => {
    expect(() => loadAiConfig({ ...ollama, OLLAMA_BASE_URL: 'not a url' })).toThrow(/OLLAMA_BASE_URL/);
  });

  it('rejects an OLLAMA_BASE_URL that carries credentials, without echoing them', () => {
    const run = () => loadAiConfig({ ...ollama, OLLAMA_BASE_URL: 'http://user:s3cretpw@host:11434' });
    expect(run).toThrow(/OLLAMA_BASE_URL/);
    expect(run).toThrow(/credentials/);
    try {
      run();
    } catch (error) {
      expect(String(error)).not.toContain('s3cretpw');
    }
  });

  it('lists every problem in one error', () => {
    expect(() => loadAiConfig({ GEMINI_API_KEY: 'k', OLLAMA_BASE_URL: 'http://x' })).toThrow(
      /GEMINI_MODEL[\s\S]*OLLAMA_MODEL/,
    );
  });

  it('never puts the API key in an error message', () => {
    try {
      loadAiConfig({ GEMINI_API_KEY: 'super-secret-key', ...ollama, OLLAMA_BASE_URL: 'bad url' });
    } catch (error) {
      expect(String(error)).not.toContain('super-secret-key');
    }
  });
});
