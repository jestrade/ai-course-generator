# AI providers

The API generates course content with an AI model. The provider is chosen by environment variables, and the app also runs with no provider at all.

## Variables

| Variable | Meaning |
|---|---|
| `GEMINI_API_KEY` | Enables Gemini. Needs `GEMINI_MODEL` as well. |
| `GEMINI_MODEL` | The Gemini model to call. |
| `OLLAMA_BASE_URL` | Enables Ollama, for example `http://localhost:11434`. Needs `OLLAMA_MODEL` as well. |
| `OLLAMA_MODEL` | The Ollama model to call (it must already be pulled). |
| `OLLAMA_NUM_CTX` | Ollama context window in tokens. Defaults to `16384`. |
| `OLLAMA_KEEP_ALIVE` | How long Ollama keeps the model loaded, `30m` (default), `1h`, or `-1` to keep the model loaded. |
| `AI_PROVIDER` | `gemini` or `ollama`. Required only when both providers are configured. |

Blank values count as unset, so the empty lines in `.env.example` do nothing until filled in.

**There are no default model names.** Model names change often. Use one your Google account or your Ollama install provides.

## Which provider is used

1. Exactly one provider configured: that one.
2. Both configured: `AI_PROVIDER` must pick one. Without it the API refuses to start and says so.
3. None configured: the API starts normally with AI turned off. Students can read existing courses; creation features answer `503` with `{"code":"AI_NOT_CONFIGURED"}`.

If a configured provider fails or keeps returning output that does not match the expected shape, AI endpoints answer `502` with `{"code":"AI_FAILED"}`.

## What the frontend sees

`GET /api/config` returns `{ "aiAvailable": true }` when a provider is configured and `false` otherwise. The creator screens use it to show an "AI is not configured" notice.

## Checking a provider by hand

The automated tests use a fake `fetch` and never call Gemini or Ollama. To check a real provider, set the variables in your local environment file and run:

```bash
npm run ai:smoke --workspace apps/api
```

It asks the provider for a small JSON greeting and prints the result, or the error message (never the API key). With no provider configured it prints `AI is not configured` and exits with code 1.

The Gemini request follows the current `generateContent` reference (`generationConfig.responseMimeType` and `responseJsonSchema`). Google's docs were inconsistent about this field when it was written, so run `ai:smoke` against Gemini once before relying on it.
