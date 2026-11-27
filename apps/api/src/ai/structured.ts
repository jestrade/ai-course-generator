import type { z } from 'zod';
import { AiGenerationError } from './provider';

type Checked<T> = { ok: true; value: T } | { ok: false; problem: string };

/**
 * Asks the model (through `complete`, which returns its raw text), extracts the
 * JSON, and validates it. One invalid reply earns one retry with the problem
 * spelled out; a second invalid reply throws.
 */
export async function generateValidated<T>(
  complete: (prompt: string) => Promise<string>,
  prompt: string,
  schema: z.ZodType<T>,
): Promise<T> {
  const first = check(await complete(prompt), schema);
  if (first.ok) return first.value;

  const retryPrompt =
    `${prompt}\n\nYour previous reply was invalid: ${first.problem}\n` +
    'Reply again with only valid JSON that matches the schema.';
  const second = check(await complete(retryPrompt), schema);
  if (second.ok) return second.value;

  throw new AiGenerationError(
    `The model did not return JSON matching the requested schema: ${second.problem}`,
  );
}

function check<T>(text: string, schema: z.ZodType<T>): Checked<T> {
  const json = extractJson(text);
  if (json === undefined) return { ok: false, problem: 'the reply was not valid JSON' };
  const parsed = schema.safeParse(json.value);
  if (parsed.success) return { ok: true, value: parsed.data };
  const problem = parsed.error.issues
    .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
    .join('; ');
  return { ok: false, problem };
}

/** Plain JSON, JSON in a markdown fence, or JSON embedded in surrounding prose. */
function extractJson(text: string): { value: unknown } | undefined {
  const trimmed = text.trim();
  const candidates = [trimmed];
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fenced?.[1]) candidates.push(fenced[1].trim());

  const starts = [trimmed.indexOf('{'), trimmed.indexOf('[')].filter((i) => i >= 0);
  const end = Math.max(trimmed.lastIndexOf('}'), trimmed.lastIndexOf(']'));
  if (starts.length > 0 && end > Math.min(...starts)) {
    candidates.push(trimmed.slice(Math.min(...starts), end + 1));
  }

  for (const candidate of candidates) {
    try {
      return { value: JSON.parse(candidate) };
    } catch {
      // try the next candidate
    }
  }
  return undefined;
}
