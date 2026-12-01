import { DEFAULT_OLLAMA_NUM_CTX } from './config';
import { postJson } from './http';
import { toJsonSchema } from './jsonSchema';
import { AiGenerationError, type LlmProvider } from './provider';
import { generateValidated } from './structured';

export interface OllamaOptions {
  baseUrl: string;
  model: string;
  /** Context window in tokens; bounds the model's memory use. */
  numCtx?: number;
  /** How long Ollama keeps the model loaded after a call, e.g. `30m`, or `-1` to keep it loaded. */
  keepAlive?: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

const DEFAULT_TIMEOUT_MS = 120_000;
const DEFAULT_KEEP_ALIVE = '30m';

/** Ollama reads a string as a duration (`30m`, which needs a unit) and a number as seconds (`-1`, `0`). */
function keepAliveValue(value: string): string | number {
  return /^-?\d+$/.test(value) ? Number(value) : value;
}

/** Adapts Ollama's /api/chat structured-output mode to LlmProvider. */
export function createOllamaProvider(options: OllamaOptions): LlmProvider {
  const url = `${options.baseUrl.replace(/\/+$/, '')}/api/chat`;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const fetchImpl = options.fetch ?? fetch;

  return {
    name: 'ollama',
    available: true,

    async generateStructured(prompt, schema) {
      const jsonSchema = toJsonSchema(schema);
      // Ollama's docs recommend repeating the schema in the prompt as well as in `format`.
      const fullPrompt = `${prompt}\n\nReply with only JSON matching this schema: ${JSON.stringify(jsonSchema)}`;

      const complete = async (content: string): Promise<string> => {
        const reply = await postJson('ollama', {
          url,
          body: {
            model: options.model,
            stream: false,
            format: jsonSchema,
            options: { num_ctx: options.numCtx ?? DEFAULT_OLLAMA_NUM_CTX },
            keep_alive: keepAliveValue(options.keepAlive ?? DEFAULT_KEEP_ALIVE),
            messages: [{ role: 'user', content }],
          },
          timeoutMs,
          fetch: fetchImpl,
        });
        const text = (reply as { message?: { content?: unknown } } | null)?.message?.content;
        if (typeof text !== 'string') {
          throw new AiGenerationError('ollama returned a response without message content');
        }
        return text;
      };

      return generateValidated(complete, fullPrompt, schema);
    },
  };
}
