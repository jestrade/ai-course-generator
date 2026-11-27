import { postJson } from './http';
import { toJsonSchema } from './jsonSchema';
import { AiGenerationError, type LlmProvider } from './provider';
import { generateValidated } from './structured';

export interface GeminiOptions {
  apiKey: string;
  model: string;
  baseUrl?: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

const DEFAULT_BASE_URL = 'https://generativelanguage.googleapis.com';
const DEFAULT_TIMEOUT_MS = 120_000;

interface GeminiReply {
  candidates?: { content?: { parts?: { text?: unknown }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
}

/** Adapts Gemini's generateContent JSON mode to LlmProvider. The key travels only in a header. */
export function createGeminiProvider(options: GeminiOptions): LlmProvider {
  const baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
  const url = `${baseUrl}/v1beta/models/${encodeURIComponent(options.model)}:generateContent`;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const fetchImpl = options.fetch ?? fetch;

  return {
    name: 'gemini',
    available: true,

    async generateStructured(prompt, schema) {
      const jsonSchema = toJsonSchema(schema);
      // The schema is also in the prompt so the model still gets it if the API ignores a field.
      const fullPrompt = `${prompt}\n\nReply with only JSON matching this schema: ${JSON.stringify(jsonSchema)}`;

      const complete = async (text: string): Promise<string> => {
        const reply = (await postJson('gemini', {
          url,
          headers: { 'x-goog-api-key': options.apiKey },
          body: {
            contents: [{ role: 'user', parts: [{ text }] }],
            generationConfig: {
              responseMimeType: 'application/json',
              responseJsonSchema: jsonSchema,
            },
          },
          timeoutMs,
          fetch: fetchImpl,
          secrets: [options.apiKey],
        })) as GeminiReply | null;
        return textOf(reply);
      };

      return generateValidated(complete, fullPrompt, schema);
    },
  };
}

function textOf(reply: GeminiReply | null): string {
  const first = reply?.candidates?.[0];
  const text = (first?.content?.parts ?? [])
    .map((part) => (typeof part.text === 'string' ? part.text : ''))
    .join('');
  if (text) return text;

  const reason = first?.finishReason ?? reply?.promptFeedback?.blockReason ?? 'no candidates';
  throw new AiGenerationError(`gemini returned no text (${reason})`);
}
