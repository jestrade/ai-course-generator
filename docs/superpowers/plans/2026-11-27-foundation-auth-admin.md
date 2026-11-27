# Foundation, Auth and User Administration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A working monorepo where a user signs in with Google, gets a role, and an admin manages users from a Playful-styled React screen.

**Architecture:** npm-workspaces monorepo (`apps/api` Fastify, `apps/web` React + Vite, `packages/shared` zod schemas). Sessions are opaque IDs stored (hashed) in PostgreSQL and sent in an `HttpOnly` cookie. Google sign-in sits behind a `GoogleIdentity` interface so tests never touch the network.

**Tech Stack:** TypeScript, Node, Fastify, `@fastify/cookie`, `pg`, `node-pg-migrate`, `openid-client`, zod, Vitest, React, Vite, React Router, TanStack Query, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-27-technical-design.md` (backend) and `docs/superpowers/specs/2026-11-27-visual-design.md` (screens). Read both.

**Plans that follow (not in this plan):** 2. AI layer (`LlmProvider`, Gemini, Ollama, Unavailable, config selection). 3. Course creation (chat, jobs, publish). 4. Student catalog, reading, progress, rewards. 5. Creator and student screens. 6. Quizzes.

## Design patterns

- Forces: Google sign-in varies between real and test. Stable: session creation and role checks. Auth and role checks run on every request in a fixed order.
- Pattern: **Strategy via dependency injection**, the `GoogleIdentity` interface with a real `openid-client` implementation and a fake for tests. It solves "tests must not call Google".
- Pattern (framework-provided): **Chain of Responsibility** through Fastify hooks: session hook sets `request.user`, then `requireRole(...)` decides. No custom chain code.
- Cost accepted: one interface and one fake.
- Considered and rejected: **Repository classes** (plain modules with functions over a `Pool` are enough, no second storage exists); **State** for roles (roles are data, not behavior); **Singleton** for the pool (created in the composition root and passed in).

## Global Constraints

- All code, comments, commit messages, logs, errors and UI copy are in English.
- Roles are exactly `student`, `creator`, `admin`. New accounts are `student`.
- Google only: no passwords anywhere.
- Session cookie: name `sid`, `HttpOnly`, `SameSite=Lax`, `Secure` when `APP_BASE_URL` is `https`. No tokens in browser storage.
- Session ID: 32 random bytes, base64url. Only its SHA-256 hex is stored. TTL 14 days.
- `ADMIN_EMAILS`: comma-separated, compared case-insensitively. Matching accounts become `admin` at login.
- Disabled accounts cannot sign in and their live sessions are rejected immediately.
- UI style: Playful tokens from the visual spec (`#fff7ed` background, `#f97316` primary, `#22c55e` confirm, `#fde68a` stars, 14-16 px radii, soft bottom shadow).
- Browser checks run only with `npm run check:browser` from the repo root (forwards to `apps/web`, runs `playwright test`, tests in `apps/web/e2e/*.pw.ts`). Never launch Chrome from a one-off script.
- Library versions: use the latest stable at install time and commit the lockfile.
- Tests never call Google, Gemini, or Ollama.

## Review Focus

1. Google profile with `email_verified: false` must be rejected (no account, no session).
2. OAuth callback with missing or mismatched `state` must fail with 400 and create no session.
3. `ADMIN_EMAILS` match must ignore case (`Admin@X.com` in env, `admin@x.com` from Google).
4. A user disabled while signed in must get 401 on the next request, not after cookie expiry.
5. An admin must not be able to change their own role or active flag (prevents locking everyone out).

## File Structure

```
package.json, tsconfig.base.json, vitest.workspace.ts, docker-compose.yml, .env.example
packages/shared/src/{roles.ts,users.ts,config.ts,index.ts}
apps/api/migrations/001_users_sessions.sql
apps/api/src/{env.ts,app.ts,server.ts}
apps/api/src/db/{pool.ts,migrate.ts,users.ts,sessions.ts,testDb.ts}
apps/api/src/auth/{googleIdentity.ts,authRoutes.ts,sessionHook.ts,requireRole.ts}
apps/api/src/routes/{meRoutes.ts,adminUserRoutes.ts}
apps/api/src/services/userAdminService.ts
apps/web/src/{main.tsx,App.tsx,styles/tokens.css,api/client.ts,auth/AuthProvider.tsx}
apps/web/src/pages/{LoginPage.tsx,AdminUsersPage.tsx,HomePlaceholder.tsx}
apps/web/e2e/admin-users.pw.ts
```

---

### Task 1: Monorepo scaffold and shared schemas

**Files:**
- Create: root `package.json` (workspaces `apps/*`, `packages/*`; scripts `test`, `typecheck`, `dev`, `check:browser`), `tsconfig.base.json`, `vitest.workspace.ts`, `docker-compose.yml` (PostgreSQL, port 5432, db `coursegen` and `coursegen_test`), `.env.example`, `.gitignore` additions (`node_modules`, `dist`, `.env`).
- Create: `packages/shared/package.json`, `packages/shared/src/{roles,users,config,index}.ts`
- Test: `packages/shared/src/users.test.ts`

**Interfaces:**
- Produces (all exported from `@coursegen/shared`):
  - `roleSchema: z.ZodEnum<['student','creator','admin']>`, `type Role`
  - `userDtoSchema` = `{ id: uuid, email: string, name: string, avatarUrl: string | null, role: Role, active: boolean }`, `type UserDto`
  - `adminUsersQuerySchema` = `{ role?: Role, q?: string (max 100) }`
  - `adminUserPatchSchema` = `{ role?: Role, active?: boolean }` refined to require at least one key
  - `configDtoSchema` = `{ aiAvailable: boolean }`

- [ ] **Step 1: Write failing tests** in `users.test.ts`: `adminUserPatchSchema` rejects `{}`; accepts `{role:'creator'}`; rejects `{role:'owner'}`; `adminUsersQuerySchema` rejects `q` of 101 chars; `userDtoSchema` rejects a non-uuid `id`.
- [ ] **Step 2: Run** `npx vitest run packages/shared` — Expected: FAIL (modules missing).
- [ ] **Step 3: Implement** the scaffold and the schemas above. `check:browser` at the root runs `npm run check:browser --workspace apps/web`; `.env.example` lists every variable from Task 3.
- [ ] **Step 4: Run** `npx vitest run packages/shared` and `npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** `chore: scaffold monorepo and shared schemas`

### Task 2: Database, migrations and test database helper

**Files:**
- Create: `apps/api/migrations/001_users_sessions.sql`, `apps/api/src/db/{pool.ts,migrate.ts,testDb.ts}`
- Test: `apps/api/src/db/migrate.test.ts`

**Interfaces:**
- Produces:
  - `createPool(databaseUrl: string): Pool`
  - `runMigrations(databaseUrl: string): Promise<void>` (node-pg-migrate, direction up, SQL files)
  - `withTestDb(): Promise<{ pool: Pool; reset(): Promise<void>; close(): Promise<void> }>`: connects to `DATABASE_URL_TEST`, runs migrations once, `reset()` truncates `sessions` and `users` cascade.
- Tables: `users(id uuid pk default gen_random_uuid(), google_sub text unique not null, email text unique not null, name text not null, avatar_url text, role text not null default 'student' check in the three roles, active boolean not null default true, created_at timestamptz default now())`; `sessions(id_hash text pk, user_id uuid references users on delete cascade, expires_at timestamptz not null)`.

- [ ] **Step 1: Write failing test** `migrate.test.ts`: after `withTestDb()`, inserting a user with `role='owner'` rejects (check constraint); inserting two users with the same `email` rejects; deleting a user removes its sessions.
- [ ] **Step 2: Run** `npx vitest run apps/api/src/db/migrate.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** migration SQL, `pool.ts`, `migrate.ts`, `testDb.ts`.
- [ ] **Step 4: Run** the test with `docker compose up -d` running — Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): database schema and migrations`

### Task 3: Environment configuration

**Files:**
- Create: `apps/api/src/env.ts`
- Test: `apps/api/src/env.test.ts`

**Interfaces:**
- Produces: `interface Env { port: number; databaseUrl: string; sessionSecret: string; googleClientId: string; googleClientSecret: string; appBaseUrl: string; adminEmails: ReadonlySet<string>; secureCookies: boolean }` and `loadEnv(raw: Record<string, string | undefined>): Env`. Variables: `PORT` (default 3000), `DATABASE_URL`, `SESSION_SECRET` (min 32 chars), `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `APP_BASE_URL`, `ADMIN_EMAILS` (optional). Throws an error listing every invalid variable.

- [ ] **Step 1: Write failing tests**: `ADMIN_EMAILS=" Admin@X.com , b@y.com "` yields the set `{admin@x.com, b@y.com}`; missing `DATABASE_URL` throws and the message contains `DATABASE_URL`; `SESSION_SECRET` of 10 chars throws; `APP_BASE_URL=https://a.com` gives `secureCookies: true`, `http://localhost:5173` gives `false`.
- [ ] **Step 2: Run** `npx vitest run apps/api/src/env.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `loadEnv` with a zod schema and a transform for `adminEmails`.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): validated environment config`

### Task 4: User store

**Files:**
- Create: `apps/api/src/db/users.ts`
- Test: `apps/api/src/db/users.test.ts`

**Interfaces:**
- Consumes: `withTestDb` (Task 2), `Role`, `UserDto` (Task 1).
- Produces:
  - `interface GoogleProfile { sub: string; email: string; emailVerified: boolean; name: string; picture?: string }`
  - `createUserStore(pool: Pool): UserStore` with
    `upsertFromGoogle(profile: GoogleProfile, adminEmails: ReadonlySet<string>): Promise<UserDto>`,
    `findById(id: string): Promise<UserDto | null>`,
    `list(filter: { role?: Role; q?: string }): Promise<UserDto[]>` (ordered by `created_at`),
    `update(id: string, patch: { role?: Role; active?: boolean }): Promise<UserDto | null>`.
- Rules: a new user is `student`; an email in `adminEmails` (compare lowercased) becomes or stays `admin` on every upsert; an existing user's role is otherwise untouched; email is stored lowercased; `q` matches name or email, case-insensitive, with `%` and `_` treated literally.

- [ ] **Step 1: Write failing tests**: first login creates a `student`; second login with same `sub` does not duplicate and refreshes `name`; email `Boss@X.com` with `adminEmails={'boss@x.com'}` becomes `admin`; a promoted `creator` stays `creator` on re-login; `list({role:'creator'})` filters; `list({q:'50%'})` matches only a user named `50% Off` and not `500 Cafe`; `update` of an unknown id returns `null`.
- [ ] **Step 2: Run** `npx vitest run apps/api/src/db/users.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `createUserStore` with parameterized SQL; escape `\`, `%`, `_` in `q` and use `ILIKE ... ESCAPE '\'`.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): user store`

### Task 5: Session service

**Files:**
- Create: `apps/api/src/db/sessions.ts`
- Test: `apps/api/src/db/sessions.test.ts`

**Interfaces:**
- Consumes: `withTestDb`, `createUserStore`.
- Produces: `createSessionService(pool: Pool, opts?: { ttlMs?: number; now?: () => Date }): SessionService` with
  `create(userId: string): Promise<{ id: string; expiresAt: Date }>`,
  `resolve(id: string): Promise<UserDto | null>`,
  `destroy(id: string): Promise<void>`.
- Rules: only the SHA-256 hex of `id` is stored; `resolve` returns `null` for unknown, expired, or inactive-user sessions; default TTL 14 days.

- [ ] **Step 1: Write failing tests**: created session resolves to its user; the raw id does not appear in `sessions.id_hash`; a session resolved after `now` is moved beyond TTL returns `null`; after `userStore.update(id,{active:false})` the same session returns `null`; after `destroy` it returns `null`.
- [ ] **Step 2: Run** `npx vitest run apps/api/src/db/sessions.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** with `crypto.randomBytes(32).toString('base64url')` and `createHash('sha256')`.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): session service`

### Task 6: App assembly, session hook, role guard, `/api/me`, `/api/config`

**Files:**
- Create: `apps/api/src/{app.ts,server.ts}`, `apps/api/src/auth/{sessionHook.ts,requireRole.ts}`, `apps/api/src/routes/meRoutes.ts`
- Test: `apps/api/src/routes/meRoutes.test.ts`

**Interfaces:**
- Consumes: `Env`, `UserStore`, `SessionService`, `GoogleIdentity` (Task 7 defines it; here `buildApp` accepts it already).
- Produces:
  - `interface AppDeps { env: Env; users: UserStore; sessions: SessionService; google: GoogleIdentity }`
  - `buildApp(deps: AppDeps): FastifyInstance` registering cookie support, the session hook (decorates `request.user: UserDto | null` from cookie `sid`), `GET /api/me`, `GET /api/config`.
  - `requireRole(...roles: Role[])`: a Fastify `preHandler` returning 401 `{code:'UNAUTHENTICATED'}` without a user and 403 `{code:'FORBIDDEN'}` when the role is not allowed.
  - `GET /api/config` returns `{ aiAvailable: false }` (the AI plan wires the real value).
  - `server.ts` loads env, runs migrations, builds real deps, listens on `env.port`.

- [ ] **Step 1: Write failing tests** with `buildApp` and fakes: `GET /api/me` without cookie is 401; with a valid `sid` returns the user DTO; with a `sid` of a user later disabled is 401; `GET /api/config` is 200 and anonymous-accessible with `{aiAvailable:false}`; a route guarded by `requireRole('admin')` returns 403 for a student.
- [ ] **Step 2: Run** `npx vitest run apps/api/src/routes/meRoutes.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `buildApp`, the hook, `requireRole`, and `meRoutes`. Registering a throwaway guarded route inside the test is fine.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): app assembly, session hook and role guard`

### Task 7: Google sign-in routes

**Files:**
- Create: `apps/api/src/auth/{googleIdentity.ts,authRoutes.ts}`; register in `app.ts`
- Test: `apps/api/src/auth/authRoutes.test.ts`

**Interfaces:**
- Produces:
  - `interface GoogleIdentity { authorizationUrl(input: { state: string; codeVerifier: string; redirectUri: string }): string; exchange(input: { code: string; codeVerifier: string; redirectUri: string }): Promise<GoogleProfile> }`
  - `createGoogleIdentity(env: Pick<Env,'googleClientId'|'googleClientSecret'>): GoogleIdentity` using `openid-client` against Google discovery, PKCE S256, scopes `openid email profile`.
  - `createFakeGoogleIdentity(profile: GoogleProfile): GoogleIdentity` for tests (exported from a `testing.ts` next to it).
  - Routes: `GET /auth/google` sets signed short-lived cookies `oauth_state` and `oauth_verifier` (HttpOnly, 10 minutes) and redirects (302) to Google. `GET /auth/google/callback` validates `state` against the cookie, exchanges the code, rejects unverified emails, upserts the user, rejects inactive users, creates a session, sets `sid`, clears the oauth cookies, redirects to `APP_BASE_URL`. `POST /auth/logout` destroys the session, clears `sid`, returns 204.
  - Error responses: 400 `{code:'INVALID_STATE'}`, 403 `{code:'EMAIL_NOT_VERIFIED'}`, 403 `{code:'ACCOUNT_DISABLED'}`.

- [ ] **Step 1: Write failing tests** with `fastify.inject` and the fake identity: `/auth/google` returns 302 and sets both oauth cookies; a full callback with matching state creates the user and sets `sid`, and then `/api/me` works with it; callback with wrong `state` is 400 and `users` is empty (Review Focus 2); callback with no cookies is 400; fake profile `emailVerified:false` is 403 and creates no user and no session (Review Focus 1); profile email `admin@x.com` with `ADMIN_EMAILS=Admin@X.com` yields role `admin` (Review Focus 3); a disabled user's callback is 403 with no `sid`; `POST /auth/logout` makes the old `sid` return 401 on `/api/me`.
- [ ] **Step 2: Run** `npx vitest run apps/api/src/auth/authRoutes.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** routes and the real identity. `state` and verifier are random 32-byte base64url values. Redirect URI is `${appBaseUrl}/auth/google/callback`.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): Google sign-in and logout`

### Task 8: Admin users API

**Files:**
- Create: `apps/api/src/services/userAdminService.ts`, `apps/api/src/routes/adminUserRoutes.ts`; register in `app.ts`
- Test: `apps/api/src/routes/adminUserRoutes.test.ts`

**Interfaces:**
- Consumes: `UserStore`, `requireRole`, `adminUsersQuerySchema`, `adminUserPatchSchema`.
- Produces:
  - `class SelfChangeError extends Error` and `createUserAdminService(users: UserStore): { list(q: AdminUsersQuery): Promise<UserDto[]>; update(actorId: string, targetId: string, patch: AdminUserPatch): Promise<UserDto | null> }`. `update` throws `SelfChangeError` when `actorId === targetId`.
  - `GET /api/admin/users?role=&q=` (admin only) returns `UserDto[]`.
  - `PATCH /api/admin/users/:id` (admin only): 200 with the updated user, 400 for invalid body, 404 for unknown id, 409 `{code:'SELF_CHANGE'}` for self change. Setting `active:false` also invalidates that user's sessions through the existing `resolve` rule (no extra code).

- [ ] **Step 1: Write failing tests**: student and creator get 403 on both routes; admin lists users and `?role=student` filters; `PATCH` to `{role:'creator'}` returns the updated user; `{role:'owner'}` is 400; empty body is 400; unknown id is 404; admin patching own id is 409 and the DB row is unchanged (Review Focus 5); after an admin sets `active:false` on a signed-in student, that student's `/api/me` is 401 (Review Focus 4).
- [ ] **Step 2: Run** `npx vitest run apps/api/src/routes/adminUserRoutes.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** service and routes; parse with the shared zod schemas; map `SelfChangeError` to 409.
- [ ] **Step 4: Run** `npx vitest run` — Expected: all API tests PASS.
- [ ] **Step 5: Commit** `feat(api): admin user management`

### Task 9: Web shell, tokens, auth state and login page

**Files:**
- Create: `apps/web/` (Vite React TS app; dev proxy `/api` and `/auth` to the API), `src/styles/tokens.css`, `src/api/client.ts`, `src/auth/AuthProvider.tsx`, `src/pages/{LoginPage,HomePlaceholder}.tsx`, `src/App.tsx`, `src/main.tsx`
- Test: `apps/web/src/auth/AuthProvider.test.tsx`, `apps/web/src/pages/LoginPage.test.tsx` (Vitest + Testing Library)

**Interfaces:**
- Produces:
  - `apiFetch<T>(path: string, schema: z.ZodType<T>, init?: RequestInit): Promise<T>`: sends credentials, validates with the shared schema, throws `ApiError { status: number; code?: string }`.
  - `AuthProvider` and `useAuth(): { user: UserDto | null; loading: boolean; logout(): Promise<void> }`, loading `/api/me` once (401 means `user: null`).
  - Routes: `/login` (public), `/` (any signed-in user, placeholder per role), `/admin/users` (admin only; others redirected to `/`). Unsigned users go to `/login`.
  - `tokens.css` defines the Playful variables from Global Constraints.
  - `LoginPage` shows the 🚀 logo, "Learn something new, one topic at a time.", and a "Continue with Google" link to `/auth/google`, plus "New accounts start as students."

- [ ] **Step 1: Write failing tests**: `useAuth` gives `user: null` after a 401 and the user after a 200; unsigned visit to `/` redirects to `/login`; a student visiting `/admin/users` is redirected to `/`; `LoginPage` renders the Google link with `href="/auth/google"`.
- [ ] **Step 2: Run** `npx vitest run apps/web` — Expected: FAIL.
- [ ] **Step 3: Implement** the shell, client, provider, routing and login page using the tokens.
- [ ] **Step 4: Run** `npx vitest run apps/web && npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): app shell, auth state and login page`

### Task 10: Admin users screen

**Files:**
- Create: `apps/web/src/pages/AdminUsersPage.tsx` and small components next to it as needed
- Test: `apps/web/src/pages/AdminUsersPage.test.tsx`, `apps/web/e2e/admin-users.pw.ts`; add `apps/web/playwright.config.ts` and the `check:browser` script (`playwright test`) in `apps/web/package.json`

**Interfaces:**
- Consumes: `apiFetch`, `userDtoSchema`, `useAuth`.
- Produces: the screen from the visual spec: title "Users", search input "Search by name or email" (debounced 300 ms, sent as `q`), role filter chips All / Students / Creators / Admins (sent as `role`), one row per user with avatar or 🧑, name, email, role dropdown (Student, Creator, Admin), and an enabled/disabled toggle. Changes call `PATCH /api/admin/users/:id`. The signed-in admin's own row has the dropdown and toggle disabled. A failed PATCH shows an inline error and reverts the control. Empty result shows "No users found".

- [ ] **Step 1: Write failing tests** (component, API mocked): rows render for the list; clicking the "Creators" chip requests `?role=creator`; changing a role calls PATCH with `{role}` and shows the new value; a 409 reverts the control and shows an error; the current admin's own controls are disabled; an empty list shows "No users found".
- [ ] **Step 2: Run** `npx vitest run apps/web/src/pages/AdminUsersPage.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement** the page with TanStack Query and the tokens, mobile-friendly at 375 px (rows stack, chips scroll horizontally).
- [ ] **Step 4: Browser check.** Write `admin-users.pw.ts` with API calls mocked through `page.route`: at 1280 px and at 375 px the page shows the title, three user rows, no horizontal page scroll, and no console errors. Run `npm run check:browser` from the repo root, as the whole command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): admin users screen`

---

## Self-Review (done)

- **Spec coverage:** Google login, roles, sessions, `ADMIN_EMAILS`, disabled accounts, admin screen, `/api/config`, mobile layout, Playwright rule: covered. Not covered here by design: AI layer, courses, progress, rewards, student and creator screens (plans 2-5).
- **Types:** `UserDto`, `Role`, `GoogleProfile`, `UserStore`, `SessionService`, `GoogleIdentity`, `AppDeps` are defined once and used with the same names.
- **Proportion:** tasks give signatures, test names with assertions, and commands; bodies are left to the implementer.

## Calls made in this plan (please check)

- Admins cannot change their own role or active flag (also covers "last admin").
- `ADMIN_EMAILS` re-promotes at every login, so demoting such a user through the UI is undone at their next sign-in.
- Session IDs are stored hashed; unsigned `sid` is fine because the ID is 256-bit random.
- `/api/config` returns `aiAvailable: false` until plan 2.
- Web tests mock the API; no fake login endpoint exists in the product.
