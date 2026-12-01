import type { AiConfig } from './config';
import { createGeminiProvider } from './geminiProvider';
import { createOllamaProvider } from './ollamaProvider';
import { createSerializedProvider } from './serializedProvider';
import type { LlmProvider } from './provider';
import { createUnavailableProvider } from './unavailableProvider';

/** Picks the provider once at startup. `fetchImpl` is for tests. */
export function createLlmProvider(ai: AiConfig, fetchImpl?: typeof fetch): LlmProvider {
  switch (ai.provider) {
    case 'gemini':
      return createSerializedProvider(
        createGeminiProvider({ apiKey: ai.apiKey, model: ai.model, fetch: fetchImpl }),
      );
    case 'ollama':
      return createSerializedProvider(
        createOllamaProvider({
          baseUrl: ai.baseUrl,
          model: ai.model,
          numCtx: ai.numCtx,
          keepAlive: ai.keepAlive,
          fetch: fetchImpl,
        }),
      );
    case 'none':
      return createUnavailableProvider();
  }
}
