import { AiGenerationError } from './provider';

export interface PostJsonOptions {
  url: string;
  headers?: Record<string, string>;
  body: unknown;
  timeoutMs: number;
  fetch: typeof fetch;
}

/**
 * POSTs JSON and returns the parsed JSON reply. Every failure (network, timeout,
 * HTTP status, unreadable body) becomes an AiGenerationError. Messages carry the
 * provider label and status only: never the URL, headers or bodies, which can
 * hold credentials or the user's prompt.
 */
export async function postJson(label: string, options: PostJsonOptions): Promise<unknown> {
  let response: Response;
  try {
    response = await options.fetch(options.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...options.headers },
      body: JSON.stringify(options.body),
      signal: AbortSignal.timeout(options.timeoutMs),
    });
  } catch (cause) {
    const reason = cause instanceof Error ? cause.name : 'unknown error';
    throw new AiGenerationError(`${label} request failed (${reason})`, { cause });
  }

  if (!response.ok) {
    throw new AiGenerationError(`${label} request failed with HTTP ${response.status}`);
  }
  try {
    return await response.json();
  } catch (cause) {
    throw new AiGenerationError(`${label} returned a response that is not JSON`, { cause });
  }
}
