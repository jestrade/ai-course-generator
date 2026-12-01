export type AiConfig =
  | { provider: 'none' }
  | { provider: 'gemini'; apiKey: string; model: string }
  | { provider: 'ollama'; baseUrl: string; model: string; numCtx: number; keepAlive: string };

export const DEFAULT_OLLAMA_NUM_CTX = 16384;
const DEFAULT_OLLAMA_KEEP_ALIVE = '30m';

type Raw = Record<string, string | undefined>;

/**
 * Chooses the AI provider from the environment.
 * - exactly one provider configured: use it
 * - both configured: AI_PROVIDER must pick one, otherwise refuse to start
 * - none configured: AI stays off and the app runs without it
 * Blank values count as unset. Messages name variables, never their values.
 */
export function loadAiConfig(raw: Raw): AiConfig {
  const read = (name: string): string | undefined => raw[name]?.trim() || undefined;

  const requested = read('AI_PROVIDER');
  const geminiKey = read('GEMINI_API_KEY');
  const geminiModel = read('GEMINI_MODEL');
  const ollamaUrl = read('OLLAMA_BASE_URL');
  const ollamaModel = read('OLLAMA_MODEL');
  const numCtxRaw = read('OLLAMA_NUM_CTX');
  const keepAlive = read('OLLAMA_KEEP_ALIVE') ?? DEFAULT_OLLAMA_KEEP_ALIVE;
  const numCtx = numCtxRaw === undefined ? DEFAULT_OLLAMA_NUM_CTX : Number(numCtxRaw);
  const geminiOn = geminiKey !== undefined;
  const ollamaOn = ollamaUrl !== undefined;

  const problems: string[] = [];
  const explicit = requested === 'gemini' || requested === 'ollama' ? requested : undefined;
  if (requested !== undefined && explicit === undefined) {
    problems.push('AI_PROVIDER: must be "gemini" or "ollama"');
  }
  if (geminiOn && !geminiModel) problems.push('GEMINI_MODEL: required when GEMINI_API_KEY is set');
  if (ollamaOn && !ollamaModel) problems.push('OLLAMA_MODEL: required when OLLAMA_BASE_URL is set');
  if (ollamaOn && !isPlainHttpUrl(ollamaUrl)) {
    problems.push('OLLAMA_BASE_URL: must be a valid http(s) URL without credentials');
  }
  if (!Number.isInteger(numCtx) || numCtx <= 0) {
    problems.push('OLLAMA_NUM_CTX: must be a positive whole number');
  }
  if (explicit === 'gemini' && !geminiOn) {
    problems.push('GEMINI_API_KEY: required when AI_PROVIDER=gemini');
  }
  if (explicit === 'ollama' && !ollamaOn) {
    problems.push('OLLAMA_BASE_URL: required when AI_PROVIDER=ollama');
  }
  if (geminiOn && ollamaOn && requested === undefined) {
    problems.push('AI_PROVIDER: both Gemini and Ollama are configured; set AI_PROVIDER to "gemini" or "ollama"');
  }
  if (problems.length > 0) throw new Error(`Invalid AI configuration:\n${problems.join('\n')}`);

  const provider = explicit ?? (geminiOn ? 'gemini' : ollamaOn ? 'ollama' : 'none');
  if (provider === 'gemini') return { provider, apiKey: geminiKey!, model: geminiModel! };
  if (provider === 'ollama') {
    return { provider, baseUrl: ollamaUrl!.replace(/\/+$/, ''), model: ollamaModel!, numCtx, keepAlive };
  }
  return { provider: 'none' };
}

/** http(s) only, and no user:password@ (fetch rejects it and the error text would carry the password). */
function isPlainHttpUrl(value: string | undefined): boolean {
  if (!value || !URL.canParse(value)) return false;
  const { protocol, username, password } = new URL(value);
  return (protocol === 'http:' || protocol === 'https:') && !username && !password;
}
