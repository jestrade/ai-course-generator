import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AiNotConfiguredError } from './provider';
import { createUnavailableProvider } from './unavailableProvider';

describe('createUnavailableProvider', () => {
  it('reports that AI is not available', () => {
    const provider = createUnavailableProvider();
    expect(provider.available).toBe(false);
    expect(provider.name).toBe('none');
  });

  it('rejects generation with AiNotConfiguredError', async () => {
    const provider = createUnavailableProvider();
    await expect(provider.generateStructured('hi', z.string())).rejects.toBeInstanceOf(
      AiNotConfiguredError,
    );
  });
});
