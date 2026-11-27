import type { z } from 'zod';

export interface LlmProvider {
  readonly name: 'gemini' | 'ollama' | 'none';
  /** False for the "no AI configured" provider; the UI uses it to show a notice. */
  readonly available: boolean;
  /** Returns JSON that already passed `schema`, or throws. Never returns unvalidated data. */
  generateStructured<T>(prompt: string, schema: z.ZodType<T>): Promise<T>;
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
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'AiGenerationError';
  }
}
