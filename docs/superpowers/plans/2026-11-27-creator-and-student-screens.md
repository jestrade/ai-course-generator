# Creator and Student Screens Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The React screens from the approved visual design for students (catalog, course, topic reader, rewards, achievements) and creators (dashboard, new course chat, generation progress, publish), on top of the APIs from plans 3 and 4.

**Architecture:** `apps/web` keeps its current shape: React Router routes, TanStack Query for all server state (fetching, polling, invalidation), `apiFetch` with the shared zod schemas, and the Playful tokens. A role-aware `AppShell` provides the top bar, star counter and navigation (bottom bar under 600 px). Each screen is a page component with small presentational components next to it. Tests are Vitest + Testing Library with the existing `stubApi`, plus Playwright browser checks with mocked routes.

**Tech Stack:** React, React Router, TanStack Query, zod 4, Vite, Vitest, Testing Library, Playwright (installed Chrome).

**Spec:** `docs/superpowers/specs/2026-11-27-visual-design.md` (screens 2-9 and the visual language), `docs/api-courses.md`, `docs/api-learning.md`. Plans 1-4 are merged on `main`.

**Plans that follow:** 6. Quizzes.

## Design patterns

- Forces: every screen reads server state that other screens change (completing a topic changes the catalog, rewards and course page); generation and chat updates need polling that must stop on its own; screens differ by role.
- Pattern (library-provided): **Observer** through TanStack Query: components subscribe to query keys and mutations invalidate them, so no screen refreshes another by hand. Polling uses `refetchInterval` as a function of the latest data.
- Pattern: **Composition** for role layouts: one `AppShell` with a per-role navigation list, no per-role page copies.
- Cost accepted: a query-key module and an endpoints module every page goes through.
- Considered and rejected: a global store (Redux/Zustand: the state is server state Query already owns); **Strategy** per role (roles only change the nav list and the home redirect, a lookup table is enough); WebSockets/SSE for progress (the API is poll-only by design).

## Global Constraints

- All UI copy in English. Generated course content is shown as it comes (it may be in another language).
- Visual language from the visual spec: cream background, orange primary, green for completion and confirm, amber stars, 14-16 px radii, bottom-shadow cards, emoji icons, level icons 🌱 Beginner, 🌿 Intermediate, 🌳 Advanced.
- AI text (titles, summaries, sections, chat replies) is rendered as React text, never with `dangerouslySetInnerHTML`; `key_idea` sections use the 💡 callout style.
- Every page works at 375 px with no horizontal page scroll; under 600 px the navigation is a bottom bar (Catalog 📚, Achievements 🏆, Profile 👤 for learners; Creator 🛠️ added for creators; Users 👥 for admins).
- Home by role: student → `/learn`; creator → `/create`; admin → `/admin/users`. Any role can open `/learn`.
- Buttons that start a mutation are disabled while it is pending (no double submissions). Error codes from the API map to friendly messages; unknown errors show "Something went wrong. Please try again."
- Polling: course detail every 2 s while `status` is `generating` or `updating` is true; stops otherwise and when the page unmounts. Generation never polls faster than 2 s.
- Reduced motion: the celebration animation is off under `prefers-reduced-motion: reduce`.
- Browser checks only through `npm run check:browser` from the repo root (Playwright, `apps/web/e2e/*.pw.ts`, installed Chrome).

## Review Focus

1. Double click on "Mark as complete", "Confirm & generate", "Send" or "Publish" sends one request.
2. API refusals show a message and keep the screen usable: 409 `UPDATE_IN_PROGRESS`/`NOT_FINISHED`, 403 `TOPIC_LOCKED`, 429 `AI_RATE_LIMITED`, 502 `AI_FAILED`, and 503 `AI_NOT_CONFIGURED` (creation disabled with the notice).
3. Polling stops when generation ends (`ready`/`failed`) and when leaving the page.
4. AI text containing `<script>`, `<b>` or markdown shows literally.
5. At 375 px no screen scrolls horizontally, including long titles and long chat messages.

## File Structure

```
apps/web/src/api/{endpoints.ts,queryKeys.ts,errors.ts}
apps/web/src/components/{AppShell.tsx,AppShell.css,ProgressBar.tsx,Chip.tsx,Toast.tsx,LevelBadge.tsx,ui.css}
apps/web/src/pages/learn/{CatalogPage.tsx,CoursePage.tsx,TopicReaderPage.tsx,CelebrationPage.tsx,AchievementsPage.tsx,learn.css}
apps/web/src/pages/create/{CreatorDashboardPage.tsx,NewCoursePage.tsx,CreatorCoursePage.tsx,ChatPanel.tsx,GenerationPanel.tsx,create.css}
apps/web/src/pages/ProfilePage.tsx
apps/web/src/App.tsx (modify)          apps/web/src/pages/HomePlaceholder.tsx (delete)
apps/web/e2e/{fixtures.ts,learner.pw.ts,creator.pw.ts}
```

---

### Task 1: API endpoints, error messages, shell and routing

**Files:**
- Create: `src/api/endpoints.ts`, `src/api/queryKeys.ts`, `src/api/errors.ts`, `src/components/AppShell.tsx`, `src/components/AppShell.css`, `src/components/{ProgressBar,Chip,LevelBadge,Toast}.tsx`, `src/components/ui.css`, `src/pages/ProfilePage.tsx`
- Modify: `src/App.tsx`, `src/App.test.tsx`, `src/main.tsx` (ToastProvider); delete `src/pages/HomePlaceholder.tsx`
- Test: `src/api/errors.test.ts`, `src/components/AppShell.test.tsx`, `src/App.test.tsx`

**Interfaces:**
- `endpoints.ts`: typed functions over `apiFetch` with the shared schemas: `getConfig`, `getCategories`, `getCatalog(filter)`, `getLearnerCourse(id)`, `getLearnerTopic(id)`, `saveProgress(id, index)`, `completeTopic(id)`, `getRewards()`, `getCreatorCourses()`, `getCreatorCourse(id)`, `startCourse(input)`, `sendMessage(id, content)`, `confirmCourse(id)`, `retryCourse(id)`, `publishCourse(id)`, `unpublishCourse(id)`.
- `queryKeys.ts`: `qk.config`, `qk.categories`, `qk.catalog(filter)`, `qk.learnerCourse(id)`, `qk.learnerTopic(id)`, `qk.rewards`, `qk.creatorCourses`, `qk.creatorCourse(id)`; a learning mutation invalidates `['learn']` and `qk.rewards`.
- `errors.ts`: `messageFor(error: unknown): string` mapping `ApiError.code` to copy: `TOPIC_LOCKED` "Finish the previous topic first.", `NOT_FINISHED` "Read to the end of the topic first.", `UPDATE_IN_PROGRESS` "The outline is still updating. Try again in a moment.", `AI_RATE_LIMITED` "You've reached the hourly limit for AI requests. Try again later.", `AI_FAILED` "The AI couldn't answer this time. Please try again.", `AI_NOT_CONFIGURED` "AI isn't set up on this server yet.", `RETRY_LIMIT_REACHED` "This course has used all its retries.", `INVALID_STATUS` "That action isn't available right now.", default "Something went wrong. Please try again."
- `AppShell`: top bar (🚀 Learnly, star counter `⭐ {stars}` from `qk.rewards` for every role, profile link) and the nav list for the role (Global Constraints); `<main>` outlet. Bottom bar under 600 px.
- `Toast`: `ToastProvider` + `useToast().show(text)`; an `aria-live="polite"` region; auto-hide after 3 s.
- `ProfilePage` at `/profile`: name, email, role, Sign out.
- Routes: `/` redirects by role; `/learn`, `/learn/courses/:id`, `/learn/courses/:id/celebrate`, `/learn/topics/:id`, `/learn/achievements`, `/create`, `/create/new`, `/create/courses/:id` (creator only), `/admin/users`, `/profile`. Unbuilt pages render a heading-only placeholder until their task.

- [ ] **Step 1: Write failing tests**: `messageFor` returns the copy above for each code and the default for a network `TypeError`; `/` sends a student to `/learn`, a creator to `/create`, an admin to `/admin/users`; a student opening `/create` is sent to `/learn`; the shell shows `⭐ 6` from a mocked rewards call; the nav shows Creator only for creators and Users only for admins; the profile page signs out.
- [ ] **Step 2: Run** `npx vitest run apps/web` — Expected: FAIL.
- [ ] **Step 3: Implement** the modules, components, shell and routes.
- [ ] **Step 4: Run** `npx vitest run apps/web && npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): endpoints, app shell and role routing`

### Task 2: Catalog page

**Files:**
- Create: `src/pages/learn/CatalogPage.tsx`, `src/pages/learn/learn.css`
- Test: `src/pages/learn/CatalogPage.test.tsx`

**Interfaces:**
- `/learn`: title "Courses"; level chips All / 🌱 Beginner / 🌿 Intermediate / 🌳 Advanced and category chips All + one per category (icon + name), each a toggle button with `aria-pressed`, combinable; the selection is kept in the URL (`?level=&categoryId=`) so back/forward and reload keep it. Cards: category icon, title, a progress bar and a state line ("New · N topics", "In progress", "✅ Completed"). Two columns on desktop, one under 600 px. Empty result: "No courses match these filters yet." Loading and error states.

- [ ] **Step 1: Write failing tests**: cards render for the mocked catalog with the right state lines; clicking "🌱 Beginner" requests `/api/learn/courses?level=beginner` and marks it pressed; adding a category requests both params; "All" clears that filter; a title like `<b>Bold</b>` shows literally; the empty message shows for `[]`; a card links to `/learn/courses/:id`.
- [ ] **Step 2: Run** `npx vitest run apps/web/src/pages/learn/CatalogPage.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement** the page.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): course catalog`

### Task 3: Course page

**Files:**
- Create: `src/pages/learn/CoursePage.tsx`
- Test: `src/pages/learn/CoursePage.test.tsx`

**Interfaces:**
- `/learn/courses/:id`: "← Catalog" link, category icon, title, "🌱 Beginner · Design · N topics", overall progress bar with percent; ordered topic list: completed topics show ✅ and a green full bar with "Done"; the first not-completed unlocked topic is highlighted with a "Continue" (or "Start") button; locked topics show 🔒, are dimmed and not links; banner "🏆 Finish this course to earn +3 stars" until completed, then "✅ You completed this course". 404 shows "This course isn't available." with a link to the catalog.

- [ ] **Step 1: Write failing tests**: with topic 1 done, topic 2 shows "Continue" linking to `/learn/topics/:id` and topic 3 shows 🔒 and is not a link; the overall bar reads 33%; a completed course shows the completed banner; a 404 shows the unavailable message.
- [ ] **Step 2: Run** `npx vitest run apps/web/src/pages/learn/CoursePage.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement** the page.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): course page with topic progress and locks`

### Task 4: Topic reader, completion toast and celebration

**Files:**
- Create: `src/pages/learn/TopicReaderPage.tsx`, `src/pages/learn/CelebrationPage.tsx`
- Test: `src/pages/learn/TopicReaderPage.test.tsx`, `src/pages/learn/CelebrationPage.test.tsx`

**Interfaces:**
- `/learn/topics/:id`: course link, star counter, a bar "Topic N of M" for the course, topic title, then the sections revealed one at a time: the reader starts at `lastSectionIndex` (or the first section) with every earlier section visible; "Continue" reveals the next section and calls `saveProgress(id, index)`; at the last section the button becomes "Mark as complete ✓", which calls `completeTopic`. `text` sections are paragraphs (line breaks kept), `key_idea` sections are 💡 callouts. "← Previous topic" when there is one.
- After completion: when `courseCompleted` is false, toast "+{starsEarned} ⭐ Topic done!" (or "Topic already completed" for 0) and navigate to the next topic, or to the course page if none; when `courseCompleted` is true, navigate to `/learn/courses/:id/celebrate` with the result in router state.
- `CelebrationPage` (`/learn/courses/:id/celebrate`): "⭐⭐⭐", "Course completed!", the course title, "+{starsEarned} ⭐", "Total: {totalStars} stars", the new badges, the progress to the next badge (from `qk.rewards`), buttons "Find my next course" (→ `/learn`) and "Back to course". Without router state (reload) it shows the rewards summary only. Animation respects reduced motion.
- 403 `TOPIC_LOCKED` shows the friendly message with a link back to the course.

- [ ] **Step 1: Write failing tests**: a topic with `lastSectionIndex: 1` of 3 shows sections 1-2 and a "Continue" button; clicking it shows section 3, sends `PUT .../progress` with `{lastSectionIndex: 2}` and turns the button into "Mark as complete ✓"; double clicking "Mark as complete ✓" sends one `POST .../complete`; a result with `courseCompleted: false` shows the "+1 ⭐ Topic done!" toast and navigates to the next topic; `courseCompleted: true` navigates to the celebration with stars and the First Steps badge; a `key_idea` renders inside the 💡 callout; section text `<script>alert(1)</script>` shows literally; a 403 shows "Finish the previous topic first."; a 409 `NOT_FINISHED` shows its message and keeps the button usable.
- [ ] **Step 2: Run** `npx vitest run apps/web/src/pages/learn` — Expected: FAIL.
- [ ] **Step 3: Implement** both pages; the reader invalidates `['learn']` and `qk.rewards` after completion.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): topic reader, star toast and course celebration`

### Task 5: Achievements page

**Files:**
- Create: `src/pages/learn/AchievementsPage.tsx`
- Test: `src/pages/learn/AchievementsPage.test.tsx`

**Interfaces:**
- `/learn/achievements`: total stars, completed courses, every badge with icon, name and "N courses" (earned in color, the rest dimmed with "🔒"), and "Next: Explorer — 4 more courses" with a progress bar, or "You've earned every badge!" when `nextBadge` is null.

- [ ] **Step 1: Write failing tests**: earned and unearned badges render differently (`aria-label` "Explorer, not earned yet"); the next-badge line and bar use `remaining`; the all-earned message shows for `nextBadge: null`.
- [ ] **Step 2: Run** `npx vitest run apps/web/src/pages/learn/AchievementsPage.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement** the page.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): achievements page`

### Task 6: Creator dashboard

**Files:**
- Create: `src/pages/create/CreatorDashboardPage.tsx`, `src/pages/create/create.css`
- Test: `src/pages/create/CreatorDashboardPage.test.tsx`

**Interfaces:**
- `/create`: "My workspace", "+ New course" button (→ `/create/new`; disabled with the "AI isn't set up on this server yet." notice when `getConfig().aiAvailable` is false), tabs "Creation inbox (n)" (draft, generating, failed, ready) and "My courses (n)" (published), kept in `?tab=`. Rows: status icon (✍️ draft, ⏳ generating, ⚠️ failed, ✅ ready, 📢 published), title or the idea while untitled, a status line ("Topics drafted", "Generating content…", "Generation failed · retry", "Ready to publish", "Published"), and a tag. Each row links to `/create/courses/:id`. Empty states per tab.

- [ ] **Step 1: Write failing tests**: courses split into the two tabs with counts; a published course appears only under "My courses"; a draft without title shows its idea; with `aiAvailable: false` the button is disabled and the notice shows; rows link to the course.
- [ ] **Step 2: Run** `npx vitest run apps/web/src/pages/create/CreatorDashboardPage.test.tsx` — Expected: FAIL.
- [ ] **Step 3: Implement** the page.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): creator dashboard`

### Task 7: New course and the chat screen

**Files:**
- Create: `src/pages/create/NewCoursePage.tsx`, `src/pages/create/CreatorCoursePage.tsx`, `src/pages/create/ChatPanel.tsx`
- Test: `src/pages/create/NewCoursePage.test.tsx`, `src/pages/create/ChatPanel.test.tsx`

**Interfaces:**
- `/create/new`: "What do you want to teach?" textarea (3-500 characters, counter), level select, category chips (one required); "Suggest an outline" submits `startCourse` and navigates to `/create/courses/:id`. While waiting: "✨ Drafting your outline…" and the button disabled. Errors through `messageFor`.
- `/create/courses/:id` (`CreatorCoursePage`) loads `getCreatorCourse`, polls per Global Constraints, and renders `ChatPanel` for `draft` and `GenerationPanel` (Task 8) otherwise.
- `ChatPanel`: the suggested title and numbered topics always visible in a "✨ Suggested outline" card; the chat history as bubbles (creator right in orange, assistant left in white); an input "Ask for changes…" (1-1000 characters) with Send; while a message is in flight or `updating` is true: "⏳ Updating the outline…" in an `aria-live` region, Send and Confirm disabled; "✔ Confirm & generate full course" (green) calls `confirmCourse`. A 409 `UPDATE_IN_PROGRESS` refetches and shows its message. Long messages wrap.

- [ ] **Step 1: Write failing tests**: the new-course form rejects a 2-character idea and requires a category; submitting sends `{idea, level, categoryId}` and navigates; the chat shows title, topics and bubbles in order; sending a message shows the updating state, disables Send and Confirm, and then shows the new outline; double clicking Send posts once; a 429 shows the rate-limit message and re-enables Send; Confirm posts `/confirm` once and the page switches to the generation panel; a chat reply `**bold** <i>x</i>` shows literally.
- [ ] **Step 2: Run** `npx vitest run apps/web/src/pages/create` — Expected: FAIL.
- [ ] **Step 3: Implement** the pages and panel.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): new course form and outline chat`

### Task 8: Generation progress, retry and publish

**Files:**
- Create: `src/pages/create/GenerationPanel.tsx`
- Test: `src/pages/create/GenerationPanel.test.tsx`, `src/pages/create/CreatorCoursePage.test.tsx`

**Interfaces:**
- `GenerationPanel` by status:
  - `generating`: "⏳ Generating your course…", a bar `ready topics / total`, the topic list with ✅ / ⏳ / ⚠️ per topic.
  - `failed`: the `error` text, failed topics marked ⚠️, "Retry failed topics ({retriesLeft} left)" calling `retryCourse`, disabled at 0 with "This course has used all its retries."
  - `ready`: "✅ Ready to publish", a read-only preview of each topic's sections (collapsible), "Publish" calling `publishCourse`.
  - `published`: "📢 Published", a link "View in catalog" (`/learn/courses/:id`), "Unpublish" calling `unpublishCourse` after `window.confirm("Unpublish this course? Learners will no longer see it.")`.
- `CreatorCoursePage` polling: refetches every 2 s while `generating` (or `updating` in draft) and stops on other statuses and on unmount.

- [ ] **Step 1: Write failing tests** (fake timers for polling): a generating course refetches after 2 s and shows 2/3 topics ready; when the response turns `ready` no further request happens after another 4 s; unmounting stops polling; a failed course shows the error and a retry button with "(2 left)", and retry posts once; `retriesLeft: 0` disables it; ready shows the preview and Publish posts once; published shows the catalog link and Unpublish asks for confirmation (cancel sends nothing).
- [ ] **Step 2: Run** `npx vitest run apps/web/src/pages/create` — Expected: FAIL.
- [ ] **Step 3: Implement** the panel and the polling rule.
- [ ] **Step 4: Run** `npx vitest run && npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): generation progress, retry and publishing`

### Task 9: Browser checks

**Files:**
- Create: `apps/web/e2e/fixtures.ts` (mocked API payloads and a `mockApi(page, overrides)` helper), `apps/web/e2e/learner.pw.ts`, `apps/web/e2e/creator.pw.ts`

- [ ] **Step 1: Write** the checks with `page.route` mocks, each at 1280×800 and 375×812, asserting the main heading, no horizontal overflow (`scrollWidth <= clientWidth`), no console errors, and:
  - learner: catalog cards and filter chips; course page with a locked topic; reader with a 💡 callout, "Continue" reveals a section; the celebration page with the badge; achievements;
  - creator: dashboard tabs; chat with a very long message and a long title (still no overflow); generation panel at 2/3; ready preview with Publish.
- [ ] **Step 2: Run** `npm run check:browser` from the repo root, as the whole command — Expected: PASS (all checks, both viewports).
- [ ] **Step 3: Commit** `test(web): browser checks for learner and creator screens`

---

## Self-Review (done)

- **Spec coverage:** visual screens 2-9: catalog with level and category filters, course page with progress and locks, topic reading, star toast and celebration, achievements (left open by the visual spec), creator dashboard with inbox and my courses, new course with idea + level + category, chat with the outline always visible and "Updating…", confirm disabled while updating, generation progress, failed with retry, publish/unpublish, mobile layout and bottom navigation, AI-not-configured notice. Login and admin users already exist.
- **Types:** pages use the shared DTOs through `endpoints.ts`; query keys are defined once in `queryKeys.ts`.
- **Proportion:** interfaces, copy the spec fixes, test names with assertions; no component bodies.

## Calls made in this plan (please check)

- The reader reveals sections one at a time with "Continue" (each one saves progress), instead of a single long page, so progress per section is exact and testable.
- Every role gets the learner navigation; creators also get Creator 🛠️ and admins Users 👥. Home is `/learn`, `/create` or `/admin/users` by role.
- An achievements page and a simple profile page are added (the visual spec referenced them but did not draw them).
- After completing a topic the reader moves to the next topic automatically.
- Unpublishing asks for a browser confirmation.
- Creation is disabled in the UI when the server reports `aiAvailable: false`.
