import type { z } from 'zod';

/** Who is waiting on the call: a creator in a chat ('interactive') or a background job. */
export interface GenerateOptions {
  /** Default 'background'. Providers may ignore it; the serializing wrapper uses it to order calls. */
  priority?: 'interactive' | 'background';
}

export interface LlmProvider {
  readonly name: 'gemini' | 'ollama' | 'none';
  /** False for the "no AI configured" provider; the UI uses it to show a notice. */
  readonly available: boolean;
  /** Returns JSON that already passed `schema`, or throws. Never returns unvalidated data. */
  generateStructured<T>(prompt: string, schema: z.ZodType<T>, options?: GenerateOptions): Promise<T>;
}

/** The app runs without AI; callers that need it get this error. */
export class AiNotConfiguredError extends Error {
  constructor() {
    super('AI is not configured');
    this.name = 'AiNotConfiguredError';
  }
}

/** The provider failed or kept returning output that does not match the schema. */
export class AiGenerationError extends Error {
  /** Capped text from the provider's error body. For logs and `ai:smoke` only: never sent to clients. */
  readonly detail?: string;

  constructor(message: string, options?: { cause?: unknown; detail?: string }) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'AiGenerationError';
    if (options?.detail) this.detail = options.detail;
  }
}
