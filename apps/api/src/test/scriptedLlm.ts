import type { z } from 'zod';
import type { GenerateOptions, LlmProvider } from '../ai/provider';

type Step = { value: unknown; delayMs?: number } | { error: Error; delayMs?: number };

/**
 * Test double for LlmProvider: replies come from a script the test writes, and
 * every prompt is recorded. Replies are validated with the caller's schema, as
 * the real providers do, so a wrong shape fails the test loudly.
 */
export function createScriptedLlm() {
  const steps: Step[] = [];
  const prompts: string[] = [];
  const options: (GenerateOptions | undefined)[] = [];

  const provider: LlmProvider & {
    prompts: string[];
    options: (GenerateOptions | undefined)[];
    reply(value: unknown, delayMs?: number): void;
    fail(error: Error, delayMs?: number): void;
  } = {
    name: 'ollama',
    available: true,
    prompts,
    options,
    reply: (value, delayMs) => void steps.push({ value, delayMs }),
    fail: (error, delayMs) => void steps.push({ error, delayMs }),
    async generateStructured<T>(prompt: string, schema: z.ZodType<T>, callOptions?: GenerateOptions): Promise<T> {
      prompts.push(prompt);
      options.push(callOptions);
      const step = steps.shift();
      if (!step) throw new Error('scripted LLM: no reply scripted for this call');
      if (step.delayMs) await new Promise((resolve) => setTimeout(resolve, step.delayMs));
      if ('error' in step) throw step.error;
      return schema.parse(step.value);
    },
  };
  return provider;
}
