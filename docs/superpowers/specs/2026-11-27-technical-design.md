# AI Course Generator: Technical Design

Status: draft for approval. Builds on `2026-11-27-visual-design.md` (approved). Implementation comes after this is approved.

## Intent

Backend and architecture for an app where creators generate courses with an AI model and students read them with progress and rewards. The AI provider (Gemini or Ollama) is chosen by the deployment environment, and the app works without any AI provider configured.

## Goals

- One TypeScript codebase: React frontend, Fastify API, shared types.
- AI provider chosen by environment configuration. No product code knows which provider is active.
- AI support is optional: with no provider configured the app runs, students read existing courses, and creation features report "AI not configured".
- Long generations run as background jobs with retries and visible status.

## Non-goals (this phase)

- Quizzes (true/false, multiple choice). Built last; the course content model leaves room for them (see "Extension points").
- Editing a published course. Creators can unpublish only.
- Category management UI. Categories are a seeded list.
- Payments, certificates, social features, multi-language content.

## Approaches considered

Chosen by the product owner: **A. TypeScript with Fastify + PostgreSQL**, with background jobs on a PostgreSQL-backed queue (pg-boss).

- **B. Python/FastAPI + PostgreSQL:** better AI ecosystem, but the app only calls two HTTP APIs, so it would cost a second language and toolchain for little gain.
- **C. Backend-as-a-service (Firebase/Supabase):** easy Google login, but long job orchestration and reaching a self-hosted Ollama are awkward, and it ties the product to a vendor.

## Design patterns

- Forces: the AI provider varies by environment (Gemini, Ollama, possibly others later). Stable: the course use cases (suggest title and topics, refine through chat, generate topic content). The use cases depend on an interface, never on a provider.
- Pattern: **Strategy**, with `GeminiProvider` and `OllamaProvider` each adapting a vendor API to one `LlmProvider` interface, selected once at startup by a factory function in the composition root. It solves "different provider per environment, same product code".
- Pattern: **Null Object** for the unconfigured case. `UnavailableProvider` implements `LlmProvider` and throws `AiNotConfiguredError`, mapped to HTTP 503. Callers contain no "is AI configured?" conditionals, and the frontend asks `GET /api/config` once to show the notice.
- Pattern (provided by the library): **Command** via pg-boss jobs. A job is a serialized request that can be queued, retried, and logged. No custom code beyond job handlers.
- Cost accepted: one interface, three small classes, and a factory. Provider options are validated at startup, so misconfiguration fails fast.
- Considered and rejected: **Abstract Factory** (there is one product family, the provider, not matching sets); **Singleton** (dependency injection through the composition root gives the same single instance without a hidden global); **State** for course status (statuses only differ in allowed transitions, so a transition table in one function is enough); **Observer/SSE** for chat streaming (see "Chat").

## Architecture

Monorepo with npm workspaces:

```
apps/api        Fastify API + job workers (same process in dev, separable later)
apps/web        React (Vite) frontend
packages/shared zod schemas and TypeScript types used by both
```

API layers inside `apps/api`:

- `routes/` HTTP handlers only: parse, authorize, call a service, serialize.
- `services/` use cases (`CourseCreationService`, `ProgressService`, `RewardService`, `UserAdminService`). They receive `LlmProvider`, repositories, and the job queue through constructor arguments.
- `ai/` `LlmProvider` interface, `GeminiProvider`, `OllamaProvider`, `UnavailableProvider`, prompts, and `createLlmProvider(env)`.
- `db/` PostgreSQL access (Kysely or plain `pg`; builder's choice) and migrations.
- `jobs/` pg-boss handlers.

## AI provider configuration

Environment variables (all optional unless stated):

| Variable | Meaning |
|---|---|
| `AI_PROVIDER` | `gemini` or `ollama`. Required only when both providers are configured. |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Enables Gemini. |
| `OLLAMA_BASE_URL`, `OLLAMA_MODEL` | Enables Ollama. |

Selection rule (Claude's call, confirm in review):

1. Exactly one provider configured: use it.
2. Both configured: `AI_PROVIDER` must pick one, otherwise the app refuses to start with a clear message.
3. None configured: start normally with `UnavailableProvider`.

`LlmProvider` exposes one method the use cases need: `generateStructured<T>(prompt, schema)`, which returns JSON validated against a zod schema. Each provider asks its model for JSON, validates the result, and retries once with the validation error appended before failing. Prompts are versioned files in `ai/prompts/`, shared by both providers.

## Roles and authentication

- Google OAuth (OpenID Connect, authorization code flow). The server stores the Google `sub`, email, name, and avatar.
- Session: opaque session ID in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie, stored in PostgreSQL. No tokens in browser storage.
- New accounts are `student`. `ADMIN_EMAILS` (env list) promotes matching accounts to `admin` at login, so a first admin exists. Admins promote others to `creator` or `admin` in the Users screen.
- Disabled accounts cannot sign in and existing sessions are rejected.
- Authorization is a role check in a route-level hook (`requireRole('creator')`), plus an ownership check for creator resources.

## Data model (PostgreSQL)

- `users(id, google_sub unique, email unique, name, avatar_url, role, active, created_at)`
- `sessions(id, user_id, expires_at)`
- `categories(id, name, icon)`, seeded.
- `courses(id, creator_id, idea, title, level, category_id, status, draft_topics jsonb, error, created_at, published_at)`
  - `status`: `draft`, `generating`, `failed`, `ready`, `published`.
  - While `draft`, `title` and `draft_topics` hold the current AI proposal from the chat.
- `chat_messages(id, course_id, role, content, created_at)`
- `topics(id, course_id, position, title, summary, sections jsonb, status)`
  - `sections` is an ordered array of content blocks (`text`, `key_idea`). `status`: `pending`, `ready`, `failed`.
- `topic_progress(user_id, topic_id, last_section_index, completed_at)`, primary key `(user_id, topic_id)`.
- `star_events(id, user_id, reason, amount, ref_id, created_at)`, unique `(user_id, reason, ref_id)`.

Derived, not stored: course progress (completed topics / total), star total (sum of events), badges (from completed course count).

## Course creation flow

1. `POST /api/courses` with `idea`, `level`, `category_id`. Creates a `draft` course and runs one AI call that returns a proposed title and topic list, stored in the course.
2. `POST /api/courses/:id/messages` with the creator's chat message. One AI call receives the idea, current proposal, and chat history, and returns `{reply, title, topics[]}`, validated and stored. The UI shows "Updating…" while the request is open.
3. `POST /api/courses/:id/confirm` sets `generating`, inserts one `topics` row per proposed topic (`pending`), and enqueues one job per topic.
4. Each job generates that topic's `sections`. On success the topic becomes `ready`. Jobs retry up to 3 times with backoff.
5. When all topics are `ready`, the course becomes `ready` and the creator can publish. If any topic exhausts retries, the course becomes `failed` with a message.
6. `POST /api/courses/:id/retry` re-enqueues only the failed topics (limited to 3 retries per course, Claude's call).
7. `POST /api/courses/:id/publish` and `/unpublish` toggle visibility in the catalog.

Confirm is rejected while a chat update is in flight (an in-flight flag on the course), matching the disabled button in the UI.

### Chat

Plain request and response, not streaming. The model returns structured JSON, which cannot be shown partially, and the approved UI shows an "Updating…" state rather than token-by-token text. This replaces the earlier idea of Server-Sent Events.

## Student flow and rewards

- `GET /api/courses?level=&category=` lists published courses with the caller's progress.
- `GET /api/courses/:id` returns the course and its topics with per-topic progress.
- Topics unlock sequentially: topic N is readable when topic N-1 is completed (enforced server-side).
- Per-topic progress bar = sections reached / total sections. `PUT /api/topics/:id/progress` stores `last_section_index`. "Mark as complete" (`POST /api/topics/:id/complete`) is allowed only when the last section was reached.
- Completing a topic awards +1 star, completing the last topic awards +3 more (`star_events`, idempotent by unique key). Badges (Explorer at 5 completed courses, others tunable) are derived. Values live in one `rewards` config module.
- The completion response includes the stars earned so the UI can show the toast or the celebration screen.

## API surface (summary)

- Auth: `GET /auth/google`, `GET /auth/google/callback`, `POST /auth/logout`, `GET /api/me`, `GET /api/config` (includes `aiAvailable`).
- Student: catalog, course, progress, complete, `GET /api/me/rewards`.
- Creator: courses CRUD-lite (create, list own, messages, confirm, retry, publish, unpublish).
- Admin: `GET /api/admin/users`, `PATCH /api/admin/users/:id` (role, active).

All request and response shapes are zod schemas in `packages/shared`.

## Errors and limits

- `AiNotConfiguredError` returns 503 with a stable code the UI maps to the notice.
- AI failures after the validation retry return 502 for chat calls, and mark the topic or course failed for jobs.
- Per-creator rate limit on AI endpoints (for example 20 requests per hour, configurable) to protect API key cost.
- Input length limits on `idea` and chat messages. Content produced by the AI is stored as structured blocks and rendered by React as text, never as raw HTML.

## Testing

- Unit: `LlmProvider` implementations against recorded HTTP responses; provider selection rule; reward and unlock rules; status transitions.
- Integration: API with a test PostgreSQL and a fake `LlmProvider`.
- Browser: Playwright tests under `e2e/*.pw.ts`, run only with `npm run check:browser` from the folder holding `package.json` (project rule). The root `package.json` defines the script.
- A fake provider is the test double, so tests never call Gemini or Ollama.

## Extension points

- Quizzes: a `quizzes` table per topic and a new job type, generated through the same `LlmProvider.generateStructured`. No change to the provider layer.
- Another AI provider: one new class and one branch in the factory.

## Left to the builder

- Database library (Kysely or plain `pg`) and migration tool.
- Exact prompt wording, default model names, and chunking of long content.
- Rate-limit numbers, badge names and thresholds beyond Explorer.
- Deployment target. Ollama only needs a reachable `OLLAMA_BASE_URL`.

## Calls made by Claude (please check)

- Provider selection rule, including refusing to start when both are configured without `AI_PROVIDER`.
- `ADMIN_EMAILS` to create the first admin.
- Chat is request/response, not streaming.
- Topic progress measured in sections; the content has `text` and `key_idea` blocks only.
- Retry cap of 3 per course and the rate limit on AI endpoints.
- Categories are seeded, with no admin screen.
- Creators cannot edit published courses.
