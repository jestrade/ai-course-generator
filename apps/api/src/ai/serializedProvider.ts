import type { z } from 'zod';
import type { GenerateOptions, LlmProvider } from './provider';

interface Waiting {
  start: () => void;
}

/**
 * Decorator: lets one call at a time reach the inner provider, so a slow local
 * model is never asked for two things at once. Waiting callers are served
 * first-in-first-out, creators ('interactive') before background work.
 * Each caller gets its own result or its own rejection.
 */
export function createSerializedProvider(inner: LlmProvider): LlmProvider {
  const interactive: Waiting[] = [];
  const background: Waiting[] = [];
  let running = false;

  const next = () => {
    const waiting = interactive.shift() ?? background.shift();
    if (waiting) waiting.start();
    else running = false;
  };

  return {
    name: inner.name,
    available: inner.available,
    generateStructured<T>(prompt: string, schema: z.ZodType<T>, options?: GenerateOptions): Promise<T> {
      return new Promise<T>((resolve, reject) => {
        const run = () => {
          // Promise.resolve().then turns a synchronous throw into a rejection too.
          Promise.resolve()
            .then(() => inner.generateStructured(prompt, schema, options))
            .then(resolve, reject)
            .finally(next);
        };
        if (!running) {
          running = true;
          run();
        } else {
          (options?.priority === 'interactive' ? interactive : background).push({ start: run });
        }
      });
    },
  };
}
