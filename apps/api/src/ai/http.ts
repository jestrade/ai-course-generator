import { AiGenerationError } from './provider';

export interface PostJsonOptions {
  url: string;
  headers?: Record<string, string>;
  body: unknown;
  timeoutMs: number;
  fetch: typeof fetch;
  /** Strings (API keys) to blank out of any error text taken from the provider. */
  secrets?: string[];
}

const MAX_DETAIL_CHARS = 300;

/** The provider's own error text (capped, secrets redacted), so a failure can be diagnosed. */
async function readErrorDetail(response: Response, secrets: string[]): Promise<string | undefined> {
  let text = (await response.text().catch(() => '')).slice(0, 4000);
  try {
    const body = JSON.parse(text) as { error?: unknown; message?: unknown };
    const error = body.error;
    const picked =
      typeof error === 'string'
        ? error
        : typeof (error as { message?: unknown } | undefined)?.message === 'string'
          ? (error as { message: string }).message
          : typeof body.message === 'string'
            ? body.message
            : undefined;
    if (picked !== undefined) text = picked;
  } catch {
    // not JSON: keep the raw text
  }
  for (const secret of secrets) if (secret) text = text.split(secret).join('***');
  text = text.trim().slice(0, MAX_DETAIL_CHARS);
  return text || undefined;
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
    throw new AiGenerationError(`${label} request failed with HTTP ${response.status}`, {
      detail: await readErrorDetail(response, options.secrets ?? []),
    });
  }
  try {
    return await response.json();
  } catch (cause) {
    throw new AiGenerationError(`${label} returned a response that is not JSON`, { cause });
  }
}
