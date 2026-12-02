# skɪlUp: AI Course Generator

Creators describe a course idea, an AI model proposes a title and topics, the creator refines the outline by chat, and the app generates every topic's lesson in the background. Students browse a public catalog by level and category, read topics in order, track their progress, and earn stars and badges.

## Screenshots

**Learners** browse the catalog, follow a course topic by topic, read each lesson one part at a time, and check what they learned with a short quiz.

| Catalog | Course |
|---|---|
| ![Course catalog with level and category filters](docs/screenshots/catalog.png) | ![Course page with a finished, a current and a locked topic](docs/screenshots/course.png) |
| **Reader** | **Quiz results** |
| ![Lesson reader with a key idea callout](docs/screenshots/reader.png) | ![Quiz results with right and wrong answers explained](docs/screenshots/quiz-results.png) |

| Achievements | Reader on a phone |
|---|---|
| ![Stars, completed courses and badges](docs/screenshots/achievements.png) | <img src="docs/screenshots/reader-mobile.png" alt="Lesson reader on a phone, with the navigation at the bottom" width="260"> |

**Creators** refine the AI-suggested outline by chat, then review the generated lessons and quizzes before publishing. **Admins** manage roles and accounts.

| Outline chat | Review and publish |
|---|---|
| ![Suggested outline and the chat that refines it](docs/screenshots/creator-outline.png) | ![Generated course ready to publish, with one topic expanded](docs/screenshots/creator-preview.png) |
| **User administration** | |
| ![Users list with role and enabled controls](docs/screenshots/admin-users.png) | |

The screenshots come from the web app with a mocked API. To refresh them after a UI change, run `npm run check:browser -- readme-screenshots`; it rewrites the images in `docs/screenshots/`.

## Roles

| Role | Can |
|---|---|
| **Student** | Browse published courses, read topics (each one unlocks the next), earn stars (+1 per topic, +3 per finished course) and badges, and check what they learned with a 5-question quiz after a topic (no stars or locks from scores). |
| **Creator** | Everything a student can do, plus start a course from an idea, refine the outline by chat, generate the content, retry failed topics, review each topic's generated quiz with the correct answers marked, publish and unpublish. |
| **Admin** | Everything a student can do, plus manage users: change roles, enable or disable accounts. |

Everyone signs in with Google. New accounts are students; emails listed in `ADMIN_EMAILS` become admins at sign-in.

## Stack

- **API** (`apps/api`): Node.js, TypeScript, Fastify, PostgreSQL (`pg`, `node-pg-migrate`), pg-boss for background jobs, zod.
- **Web** (`apps/web`): React, Vite, React Router, TanStack Query.
- **Shared** (`packages/shared`): zod schemas and types for every API request and response.
- **AI**: Gemini or Ollama, chosen by environment variables. The app also runs with no AI configured; creation features then answer "AI not configured".
- **Tests**: Vitest and Testing Library; Playwright for browser checks.

## Getting started

Requirements: Node.js 22 or newer, and PostgreSQL 17 or newer (Docker is the easiest way to get it).

1. Install dependencies:

   ```bash
   npm install
   ```

2. Start PostgreSQL. With Docker:

   ```bash
   docker compose up -d
   ```

   This creates the `coursegen` database and a `coursegen_test` database for the tests.

3. Copy `.env.example` to `.env` in the repo root and fill it in:
   - `SESSION_SECRET`: any random string of at least 32 characters.
   - `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`: an OAuth client from Google Cloud with the authorized redirect URI `http://localhost:5173/auth/google/callback`.
   - `ADMIN_EMAILS`: your Google email, so you start as an admin.
   - AI (optional): `GEMINI_API_KEY` + `GEMINI_MODEL`, or `OLLAMA_BASE_URL` + `OLLAMA_MODEL`. Optional Ollama tuning: `OLLAMA_NUM_CTX` (context tokens, default `16384`) and `OLLAMA_KEEP_ALIVE` (default `30m`). See [docs/ai-providers.md](docs/ai-providers.md).

4. Run the API and the web app together:

   ```bash
   npm run dev
   ```

   Open http://localhost:5173. The web dev server proxies `/api` and `/auth` to the API on port 3000. Migrations run automatically when the API starts.

   If port 3000 or 5173 is already taken, use `npm start` instead. It moves each app to the next free port and prints the URLs it picked.

To check that your AI provider answers, run:

```bash
npm run ai:smoke --workspace apps/api
```

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | API (port 3000) and web app (port 5173) with reload |
| `npm start` | API and web app without API reload; if port 3000 (`PORT`) or 5173 (`WEB_PORT`) is busy, each moves to the next free port and the printed URLs show where. When the web port moves, a local `APP_BASE_URL` follows it, so Google sign-in needs that redirect URI registered too. |
| `npm test` | Every unit and integration test (needs PostgreSQL, see below) |
| `npm run typecheck` | TypeScript checks for every workspace |
| `npm run check:browser` | Playwright browser checks of the web app (installed Google Chrome, mocked API). Stop any running web dev server first: Vite allows only one per project. |
| `npm run check:browser -- readme-screenshots` | Recaptures the README screenshots into `docs/screenshots/` |
| `npm run ai:smoke --workspace apps/api` | One real call to the configured AI provider |
| `npm run test:db --workspace apps/api` | A throwaway PostgreSQL on port 54329, for running tests without Docker |

### Tests and the database

API tests need a PostgreSQL:

- With the Docker database running, set `DATABASE_URL_TEST=postgres://coursegen:coursegen@localhost:5432/coursegen_test`.
- Without `DATABASE_URL_TEST`, the test run starts an embedded PostgreSQL by itself.
- If that cannot start (for example inside a sandbox that forbids shared memory), run `npm run test:db --workspace apps/api` in another terminal and set `DATABASE_URL_TEST=postgres://coursegen:coursegen@127.0.0.1:54329/coursegen_test`.

Each test file uses its own schema, so files run in parallel safely. The tests never call Google, Gemini or Ollama.

## Repository layout

```
apps/api/            Fastify API, migrations, background worker
  migrations/        SQL migrations (run on startup)
  src/ai/            LlmProvider (Gemini, Ollama, none) and versioned prompts
  src/courses/       Course creation: drafts, chat, generation, publishing
  src/learning/      Catalog, progress, stars and badges
  src/jobs/          pg-boss queue and the topic content job
apps/web/            React app (pages under src/pages, Playwright checks under e2e/)
packages/shared/     zod schemas shared by the API and the web app
docs/                API guides, design documents and implementation plans
  screenshots/       README screenshots (see Screenshots)
```

## Documentation

- [docs/api-courses.md](docs/api-courses.md): creator API (drafts, chat, generation, publishing)
- [docs/api-learning.md](docs/api-learning.md): learner API (catalog, progress, rewards)
- [docs/ai-providers.md](docs/ai-providers.md): configuring Gemini or Ollama
- [docs/superpowers/specs/](docs/superpowers/specs/): visual and technical design
- [docs/superpowers/plans/](docs/superpowers/plans/): the implementation plans, one per part

## Status

Done:
- Sign-in with Google, roles and user administration.
- The AI provider layer.
- The course creation API with background generation.
- The learner API (catalog, progress, stars).
- All screens: sign-in, admin users, the learner catalog, course, reader, celebration and achievements, and the creator workspace, new course, outline chat, generation and publishing.
- Quizzes: five true/false and multiple choice questions generated with each topic, a learner quiz page with scores, and a quiz preview for creators.

Not verified yet: a real Google sign-in and a real call to Gemini or Ollama.
