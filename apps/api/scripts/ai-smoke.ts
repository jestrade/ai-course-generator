/**
 * Live check of the configured AI provider: asks it for a tiny JSON object and
 * prints the validated result. Needs real credentials or a running Ollama, so it
 * is run by hand and is not part of the test suite:
 *
 *   npm run ai:smoke --workspace apps/api
 *
 * Prints the provider name and the result, or the error message (never the key).
 */
import { z } from 'zod';
import { loadAiConfig } from '../src/ai/config';
import { createLlmProvider } from '../src/ai/createLlmProvider';
import { AiGenerationError } from '../src/ai/provider';

try {
  const provider = createLlmProvider(loadAiConfig(process.env));
  if (!provider.available) {
    console.error(
      'AI is not configured. Set GEMINI_API_KEY and GEMINI_MODEL, or OLLAMA_BASE_URL and OLLAMA_MODEL (see docs/ai-providers.md).',
    );
    process.exit(1);
  }

  const result = await provider.generateStructured(
    'Write one short, friendly greeting for a student who is starting an online course.',
    z.object({ greeting: z.string().min(1) }),
  );
  console.log(`provider: ${provider.name}`);
  console.log('result:', result);
} catch (error) {
  console.error(`AI smoke test failed: ${error instanceof Error ? error.message : 'unknown error'}`);
  if (error instanceof AiGenerationError && error.detail) {
    console.error(`provider said: ${error.detail}`);
  }
  process.exit(1);
}
