import { AiNotConfiguredError, type LlmProvider } from './provider';

/** Null Object for "no AI provider configured": callers never check for it. */
export function createUnavailableProvider(): LlmProvider {
  return {
    name: 'none',
    available: false,
    generateStructured: () => Promise.reject(new AiNotConfiguredError()),
  };
}
