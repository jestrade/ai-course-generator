# Deeper Lessons, Code Blocks and Content Language Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each generated topic becomes a 5–7 part lesson of about 1,800–2,600 words with code blocks for software and system topics, in the English or Spanish the creator picked, generated one AI call at a time so the Mac stays responsive.

**Architecture:** The lesson job writes an outline, then one part per call, storing progress on the topic (`topics.outline`, `topics.parts`) so a retry resumes. A `SerializedLlmProvider` decorator lets only one AI call run at a time and serves interactive calls first. Sections gain `heading` and `code` kinds; the reader reveals one part (a heading and what follows it) per Continue.

**Tech Stack:** TypeScript, Fastify 5, PostgreSQL (`pg`, node-pg-migrate), pg-boss 12, zod 4 (`packages/shared`), React, TanStack Query, Vitest + Testing Library, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-01-deeper-lessons-design.md` (approved). Background: `2026-11-27-technical-design.md`, `2026-11-30-quizzes-design.md`, `2026-11-30-material-palette-design.md`.

## Global Constraints

- English for code, comments, commit messages and all UI copy; the app interface stays English for Spanish courses too.
- Section kinds: `text` (1–2,000 chars), `key_idea` (1–500), `heading` (`text` 1–120), `code` (`language` 1–20 chars matching `/^[a-z0-9+#-]+$/`, `code` 1–4,000 chars). A lesson has at most 80 sections.
- Outline: 5–7 parts `{ heading ≤ 120, purpose ≤ 300 }` plus `needsCode: boolean`. A part: 2–8 sections of kinds `text`, `key_idea`, `code` (no `heading`; the job adds it), with 0 code sections when `needsCode` is false and at most 3 when true; prompt asks for 300–400 words of prose.
- Content language: `'en' | 'es'`, default `'en'` on create; `courses.language` is nullable, no back-fill. Writing rule: `'en'` → `Write everything in English.`, `'es'` → `Write everything in Spanish.`, `null` → `Write in the same language as the idea.`
- True/false options: exactly `["True","False"]` or exactly `["Verdadero","Falso"]`.
- One AI call at a time per process; interactive calls (proposal, refinement) run before queued background calls. Both job queues run 1 local worker. Lesson queue `expireInSeconds: 1800`. `PROPOSAL_STALE_MS` = 10 minutes. Per-call timeout stays 120,000 ms.
- Ollama requests send `options.num_ctx` (default `8192`, env `OLLAMA_NUM_CTX`, positive integer) and `keep_alive` (default `"30m"`, env `OLLAMA_KEEP_ALIVE`). Gemini unchanged.
- Code and all AI text render as React text, never HTML; no `dangerouslySetInnerHTML`; no syntax highlighting.
- Palette tokens from `apps/web/src/styles/tokens.css`; text/background pairs ≥ 4.5:1; no horizontal page scroll at 375 px (code scrolls inside its block).
- Tests never call Gemini or Ollama. Commands (repo root): API/shared tests `DATABASE_URL_TEST=postgres://coursegen:coursegen@127.0.0.1:54329/coursegen_test npx vitest run <path>` (start `npm run test:db --workspace apps/api` in the background, outside the sandbox, if no test database runs); web tests `npx vitest run apps/web/<path>`; `npm run typecheck`; browser checks only with `npm run check:browser` as the whole command, outside the sandbox, with the dev server on 5173 stopped.
- Commits: `git add` only the task's files; subject `feat(...)`/`test(...)`/`docs: ...`; body ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. A lesson job that fails mid-topic and is retried (or a course retry) must not rewrite the outline or any stored part, and must not store a part twice when two jobs for the same topic overlap.
2. A creator chatting while a course generates gets their reply after at most the call already running, and the chat update is not dropped as stale.
3. A long code line (200+ characters) in a lesson keeps the page free of horizontal scroll at 375 px in the reader and the creator preview.
4. Courses created before this feature (no `language`, no `heading` sections) still render, show no language badge, advance one block per Continue and keep their percent.
5. A Spanish course's quiz with `["Verdadero","Falso"]` is accepted and graded; a mixed pair such as `["True","Falso"]` is rejected and retried.

Each line has a pinned test in the owning task (Tasks 5, 3, 7, 8 and 1).

---

### Task 1: Shared content model, language and quiz pair

**Files:**
- Modify: `packages/shared/src/courses.ts`, `packages/shared/src/quizzes.ts`, `packages/shared/src/learning.ts`
- Test: `packages/shared/src/courses.test.ts`, `packages/shared/src/quizzes.test.ts`

**Interfaces:**
- Produces: `contentLanguageSchema = z.enum(['en','es'])`, `type ContentLanguage`; `sectionSchema` with `heading` and `code`; `MAX_LESSON_SECTIONS = 80`; `createCourseInputSchema.language` (default `'en'`); `courseSummaryDtoSchema.language` and `catalogCourseDtoSchema.language`: `contentLanguageSchema.nullable()`; `lessonPartsSchema = z.object({ done: int ≥ 0, total: int ≥ 1 }).nullable()` and `topicDtoSchema.lessonParts`; `TRUE_FALSE_OPTIONS = { en: ['True','False'], es: ['Verdadero','Falso'] } as const`.

- [ ] **Step 1: Write the failing tests**

```ts
test('sections accept headings and code blocks', () => {
  expect(sectionSchema.parse({ type: 'heading', text: 'Install it' })).toBeTruthy();
  expect(sectionSchema.parse({ type: 'code', language: 'bash', code: 'npm i' })).toBeTruthy();
  expect(sectionSchema.parse({ type: 'code', language: 'c++', code: 'int x;' })).toBeTruthy();
});
test('code language is a short lowercase tag', () => {
  expect(sectionSchema.safeParse({ type: 'code', language: 'Bash', code: 'x' }).success).toBe(false);
  expect(sectionSchema.safeParse({ type: 'code', language: 'a'.repeat(21), code: 'x' }).success).toBe(false);
  expect(sectionSchema.safeParse({ type: 'code', language: 'js', code: 'x'.repeat(4001) }).success).toBe(false);
  expect(sectionSchema.safeParse({ type: 'heading', text: 'x'.repeat(121) }).success).toBe(false);
});
test('new courses default to English and accept Spanish', () => {
  const base = { idea: 'Git basics', level: 'beginner', categoryId: crypto.randomUUID() };
  expect(createCourseInputSchema.parse(base).language).toBe('en');
  expect(createCourseInputSchema.parse({ ...base, language: 'es' }).language).toBe('es');
  expect(createCourseInputSchema.safeParse({ ...base, language: 'fr' }).success).toBe(false);
});
// quizzes.test.ts
test('true/false accepts the English or the Spanish pair, never a mix', () => {
  const q = (options: string[]) => ({ kind: 'true_false', prompt: 'p', options, correctIndex: 0, explanation: 'e' });
  expect(quizQuestionSchema.safeParse(q(['Verdadero', 'Falso'])).success).toBe(true);
  expect(quizQuestionSchema.safeParse(q(['True', 'False'])).success).toBe(true);
  expect(quizQuestionSchema.safeParse(q(['True', 'Falso'])).success).toBe(false);
});
```

- [ ] **Step 2:** Run `npx vitest run packages/shared` — Expected: the four new tests FAIL.
- [ ] **Step 3: Implement** the Produces list. `courseSummaryDtoSchema` and `catalogCourseDtoSchema` gain `language`; `topicDtoSchema` gains `lessonParts`. Fix existing test fixtures that build these DTOs (add `language: null` / `lessonParts: null`).
- [ ] **Step 4:** Run `npx vitest run packages/shared` and `npm run typecheck --workspace packages/shared` — Expected: PASS. (API/web typecheck errors from new required DTO fields are fixed in Tasks 2 and 6.)
- [ ] **Step 5: Commit** `feat(shared): heading and code sections, content language, Spanish true/false`.

### Task 2: Course language in the database, API and drafting prompts

**Files:**
- Create: `apps/api/migrations/006_deeper_lessons.sql`
- Modify: `apps/api/src/courses/courseStore.ts`, `apps/api/src/courses/dto.ts`, `apps/api/src/courses/draftingService.ts`, `apps/api/src/learning/catalogStore.ts`, `apps/api/src/learning/learningService.ts`, `apps/api/src/ai/prompts/common.ts`, `courseProposal.v1.ts`, `courseRefinement.v1.ts`, `topicContent.v1.ts` (drop the `.replace` hack; file is deleted in Task 5), `apps/api/src/test/publishedCourse.ts`
- Test: `apps/api/src/ai/prompts/prompts.test.ts`, `apps/api/src/routes/courseDraftRoutes.test.ts`, `apps/api/src/routes/learnRoutes.test.ts`, `apps/api/src/db/migrate.test.ts`

**Interfaces:**
- Consumes: Task 1 schemas.
- Produces: migration 006 (`courses.language text null check (language in ('en','es'))`, `topics.outline jsonb null`, `topics.parts jsonb not null default '[]'`); `CourseRow.language: ContentLanguage | null`; `createDraft({ …, language })`; `writingRules(level: Level, category: string, language: ContentLanguage | null): string`; `buildCourseProposalPrompt({ idea, level, category, language })`, `buildCourseRefinementPrompt({ …, language })`; summary/detail/catalog/learner-course DTOs carry `language`.

- [ ] **Step 1: Write the failing tests**
  - prompts: `writingRules('beginner','Code','es')` contains `Write everything in Spanish.`; `'en'` → `Write everything in English.`; `null` → `Write in the same language as the idea.`; none of them contains `plain text only` for code but all keep `no HTML, no markdown, no links` for text.
  - draft route: `POST /api/courses` with `language: 'es'` stores it, the scripted LLM's prompt contains `Write everything in Spanish.`, and `GET /api/courses/:id` returns `language: 'es'`; without `language` it returns `'en'`.
  - learn route: a published course created with `language: null` (fixture default) returns `language: null` in the catalog; one with `'es'` returns `'es'`.
- [ ] **Step 2:** Run those test files — Expected: FAIL.
- [ ] **Step 3: Implement** the Produces list. The proposal and refinement prompts pass `course.language` (refinement reads it from the stored course, so pre-feature drafts get `null`).
- [ ] **Step 4:** Run the API tests (`npx vitest run apps/api`) and `npm run typecheck` — Expected: PASS except web typecheck errors for `lessonParts`/`language` in web fixtures; fix those fixtures (`apps/web/src/test/fakeApi.ts`, `apps/web/e2e/fixtures.ts`) with `language: null`/`lessonParts: null` here.
- [ ] **Step 5: Commit** `feat(api): store and use each course's content language`.

### Task 3: One AI call at a time, creators first

**Files:**
- Create: `apps/api/src/ai/serializedProvider.ts`, `apps/api/src/ai/serializedProvider.test.ts`
- Modify: `apps/api/src/ai/provider.ts`, `apps/api/src/ai/createLlmProvider.ts`, `apps/api/src/courses/draftingService.ts`, `apps/api/src/courses/courseStore.ts` (`PROPOSAL_STALE_MS = 10 * 60 * 1000`), `apps/api/src/test/scriptedLlm.ts` (record the options)
- Test: `apps/api/src/courses/draftingService.test.ts`

**Interfaces:**
- Produces: `interface GenerateOptions { priority?: 'interactive' | 'background' }` (default `'background'`); `LlmProvider.generateStructured<T>(prompt, schema, options?: GenerateOptions)`; `createSerializedProvider(inner: LlmProvider): LlmProvider` (same `name`/`available`); `createLlmProvider` returns the wrapped provider for gemini and ollama (not for `none`).

- [ ] **Step 1: Write the failing tests** (`serializedProvider.test.ts`, with an inner fake whose calls resolve when the test releases them)
  - `runs one call at a time`: start 3 background calls; inner has seen 1; release it → inner has seen 2.
  - `interactive calls jump the queue`: start background A (running), background B, interactive C; release A → the next inner call is C, then B.
  - `a failed call frees the slot`: A rejects → B starts; A's promise rejects with A's error.
  - `keeps name and availability` of the inner provider.
  - drafting: `start` and `sendMessage` pass `{ priority: 'interactive' }` (read from the scripted LLM's recorded options).
- [ ] **Step 2:** Run `npx vitest run apps/api/src/ai/serializedProvider.test.ts apps/api/src/courses/draftingService.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `createSerializedProvider` as a Decorator with two FIFO arrays (interactive, background) and one running flag; when the slot frees, take the head of interactive, else background. Inner providers ignore `options`.
- [ ] **Step 4:** Run `npx vitest run apps/api` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): serialize AI calls and serve creators first`.

### Task 4: Bounded Ollama context and gentler queues

**Files:**
- Modify: `apps/api/src/ai/config.ts`, `apps/api/src/ai/ollamaProvider.ts`, `apps/api/src/ai/createLlmProvider.ts`, `apps/api/src/jobs/pgBossQueue.ts`, `apps/api/src/server.ts` (`concurrency: 1`), `README.md` (document `OLLAMA_NUM_CTX`, `OLLAMA_KEEP_ALIVE`)
- Test: `apps/api/src/ai/config.test.ts`, `apps/api/src/ai/ollamaProvider.test.ts`, `apps/api/src/jobs/pgBossQueue.test.ts`

**Interfaces:**
- Produces: ollama `AiConfig` gains `numCtx: number` and `keepAlive: string`; `OllamaOptions.numCtx?`, `keepAlive?`; `PgBossQueueOptions.contentExpireSeconds?` (default 1800).

- [ ] **Step 1: Write the failing tests**
  - config: ollama config defaults `numCtx: 8192`, `keepAlive: '30m'`; `OLLAMA_NUM_CTX=4096` → 4096; `OLLAMA_NUM_CTX=abc` or `0` throws naming `OLLAMA_NUM_CTX`.
  - ollama: the request body has `options: { num_ctx: 8192 }` and `keep_alive: '30m'`.
  - queue: after `createPgBossQueue`, `boss.getQueue('topic-content')` has `expireInSeconds === 1800`, also when the queue already existed with another value (call `updateQueue`).
- [ ] **Step 2:** Run those test files — Expected: FAIL.
- [ ] **Step 3: Implement.** Verify pg-boss 12's option names (`expireInSeconds`, `updateQueue`) in `node_modules/pg-boss` types before using them.
- [ ] **Step 4:** Run `npx vitest run apps/api` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): bounded Ollama context, one worker per queue, longer lesson expiry`.

### Task 5: Outline and part prompts, resumable lesson job

**Files:**
- Create: `apps/api/src/ai/prompts/topicOutline.v1.ts`, `apps/api/src/ai/prompts/topicPart.v1.ts`
- Delete: `apps/api/src/ai/prompts/topicContent.v1.ts`
- Modify: `apps/api/src/courses/topicStore.ts`, `apps/api/src/jobs/topicContentJob.ts`
- Test: `apps/api/src/ai/prompts/prompts.test.ts`, `apps/api/src/courses/topicStore.test.ts`, `apps/api/src/jobs/topicContentJob.test.ts`

**Interfaces:**
- Consumes: `writingRules(level, category, language)` (Task 2); `sectionSchema`, `MAX_LESSON_SECTIONS` (Task 1).
- Produces:
  - `topicOutlineSchema = z.object({ parts: z.array({ heading ≤120, purpose ≤300 }).min(5).max(7), needsCode: z.boolean() })`, `type TopicOutline`; `buildTopicOutlinePrompt({ courseTitle, level, category, language, topicTitle, topicSummary, allTopicTitles, position })`.
  - `topicPartSchema(needsCode: boolean)` → `{ sections: 2–8 of text|key_idea|code }` with a refinement: no code when `!needsCode`, ≤ 3 code sections otherwise; `buildTopicPartPrompt({ courseTitle, level, category, language, topicTitle, outline: TopicOutline, partIndex: number })`.
  - `TopicWithCourse.topic.outline: TopicOutline | null`, `.parts: Section[][]`; `TopicWithCourse.course.language: ContentLanguage | null`.
  - `TopicStore.saveOutline(topicId, outline): Promise<boolean>` (only when `status = 'pending' and outline is null`); `TopicStore.savePart(topicId, partIndex, sections): Promise<boolean>` (only when pending and `jsonb_array_length(parts) = partIndex`); both bump `updated_at`. `listForCourse` returns `lessonParts`: `null` without an outline, else `{ done: parts length, total: outline parts length }`.

- [ ] **Step 1: Write the failing tests**
  - prompts: the outline prompt names the topic, asks for 5 to 7 parts and `needsCode`, contains the language rule; the part prompt names part `partIndex + 1` of N, lists previous headings only (not their text), asks for 300 to 400 words, says code goes in `code` sections when `needsCode` and says no code when not; user text is tagged and escaped.
  - store: `saveOutline` twice → second returns false and the first outline stays; `savePart(id, 1, …)` before part 0 → false; `savePart(id, 0, …)` twice → second false.
  - job (scripted LLM, outline with 5 parts): a fresh topic makes 6 calls and ends `ready` with 5 `heading` sections each followed by that part's sections, and its quiz enqueued.
  - job resume: outline and 2 parts stored → the job makes exactly 3 calls and the outline prompt is never sent.
  - job failure: part 3 fails on a non-last attempt → the job throws, outline and parts 0–2 stay stored, topic still `pending`; on the last attempt → topic and course `failed`, stored parts still there.
  - job overlap (Review Focus 1): a second `savePart` for the same index loses; the job re-reads and continues from the first missing part; the final lesson has each part once.
  - job stale: course generation changed between parts → the job stops without writing.
- [ ] **Step 2:** Run those test files — Expected: FAIL.
- [ ] **Step 3: Implement** the job as a loop: read `findWithCourse`; stop if not pending / course not generating / generation differs; if no outline, call outline and `saveOutline`; else if `parts.length < outline.parts.length`, call part `parts.length` and `savePart`; else build the lesson (`heading` + part sections per part) and `markReady`, then the existing quiz/complete path. Re-read after every write. Catch/last-attempt handling unchanged.
- [ ] **Step 4:** Run `npx vitest run apps/api` and `npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): write each lesson as an outline and parts, resuming after failures`.

### Task 6: Quiz prompt for long, coded, bilingual lessons

**Files:**
- Modify: `apps/api/src/ai/prompts/topicQuiz.v1.ts`, `apps/api/src/quizzes/quizStore.ts` (`QuizJobContext` gains `categoryName`, `language`), `apps/api/src/jobs/topicQuizJob.ts`
- Test: `apps/api/src/ai/prompts/prompts.test.ts`, `apps/api/src/jobs/topicQuizJob.test.ts`

**Interfaces:**
- Consumes: Task 1 `TRUE_FALSE_OPTIONS`; Task 2 `writingRules`.
- Produces: `buildTopicQuizPrompt({ courseTitle, level, category, language: ContentLanguage | null, topicTitle, sections })`.

- [ ] **Step 1: Write the failing tests**
  - lesson text renders headings as their text, code as `` ```lang\n…\n``` `` and text/key ideas as today.
  - `'es'` → options rule says exactly `["Verdadero", "Falso"]`; `'en'` → `["True", "False"]`; `null` → `use ["True", "False"], or ["Verdadero", "Falso"] if the lesson is in Spanish`.
  - budget: a lesson of 7 parts at the schema maximum the job can produce for prose (7 × (1 heading of 120 + 400 words ≈ 2,800 chars of text + 1 key idea of 500) plus 3 code blocks of 1,000 chars per part) gives a prompt plus the quiz JSON schema whose `length / 4` is under 8,192 − 1,500 (reply allowance).
  - job: the quiz job passes the course language and category to the prompt.
- [ ] **Step 2:** Run — Expected: FAIL.
- [ ] **Step 3: Implement.** If the budget test fails at those sizes, report it (the spec says the builder raises the `OLLAMA_NUM_CTX` default) and raise the default in `config.ts` to the next of 12,288 / 16,384 that passes.
- [ ] **Step 4:** Run `npx vitest run apps/api` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): quiz prompt reads headings and code and follows the course language`.

### Task 7: Render headings and code; lesson progress while generating

**Files:**
- Create: `apps/web/src/components/LessonSection.tsx`, `apps/web/src/components/LessonSection.css`, `apps/web/src/components/LessonSection.test.tsx`
- Modify: `apps/web/src/pages/learn/TopicReaderPage.tsx` (use `LessonSection`), `apps/web/src/pages/create/GenerationPanel.tsx` (preview uses `LessonSection`; status line), `apps/web/e2e/fixtures.ts`, `apps/web/e2e/learner.pw.ts`, `apps/web/e2e/creator.pw.ts`
- Test: `apps/web/src/pages/create/GenerationPanel.test.tsx`

**Interfaces:**
- Produces: `LessonSection({ section, variant }: { section: Section; variant: 'reader' | 'preview' })`: `text` → `<p>`, `key_idea` → the 💡 block, `heading` → `<h2>`, `code` → `<figure>` with a `<figcaption>` showing the language and `<pre><code>` with the code as text.

- [ ] **Step 1: Write the failing tests**
  - `LessonSection`: a heading renders `role="heading"` level 2; code with `<b>x</b>` renders that literal text inside `code` (no `b` element) and shows `bash` as caption.
  - generation panel: a pending topic with `lessonParts: { done: 3, total: 6 }` shows `Lesson 3/6`; with `null` shows `Lesson pending` (today's copy); a ready topic shows `Lesson ready`.
  - browser (`learner.pw.ts`, `creator.pw.ts`, all viewports): a fixture topic with a 240-char single-line code section → `expectNoOverflow(page)` passes and the `pre` has `scrollWidth > clientWidth` at 375 px (Review Focus 3).
- [ ] **Step 2:** Run `npx vitest run apps/web` — Expected: new tests FAIL.
- [ ] **Step 3: Implement.** `pre { overflow-x: auto; max-width: 100% }`, monospace system stack, `--surface`/`--track`-free colours that keep ≥ 4.5:1 with existing tokens.
- [ ] **Step 4:** Run `npx vitest run apps/web`, then `npm run check:browser` — Expected: all pass.
- [ ] **Step 5: Commit** `feat(web): show lesson headings, code blocks and lesson progress`.

### Task 8: One part per Continue

**Files:**
- Modify: `packages/shared/src/rewards.ts` (`topicPercent`), `packages/shared/src/courses.ts` (`partEnds`), `apps/api/src/learning/learningService.ts`, `apps/web/src/pages/learn/TopicReaderPage.tsx`
- Test: `packages/shared/src/rewards.test.ts`, `packages/shared/src/courses.test.ts`, `apps/web/src/pages/learn/TopicReaderPage.test.tsx`, `apps/api/src/routes/learnRoutes.test.ts`

**Interfaces:**
- Produces: `partEnds(sections: Section[]): number[]` — the index of the last section of each part; a part starts at each `heading` (sections before the first heading form their own part); with no headings every section is a part. `topicPercent(lastSectionIndex: number | null, sections: Section[], completed: boolean): number` — parts revealed (parts whose end ≤ the end of the part containing `lastSectionIndex`) / parts, floored; same results as today for lessons without headings.

- [ ] **Step 1: Write the failing tests**
  - `partEnds([H,T,K,H,T,C])` → `[2,5]`; `partEnds([T,H,T])` → `[0,2]`; `partEnds([T,K,T])` → `[0,1,2]`; `partEnds([])` → `[]`.
  - `topicPercent(2, [H,T,K,H,T,C], false)` → 50; `topicPercent(0, same, false)` → 50; `topicPercent(1, [T,K,T], false)` → 66 (unchanged behaviour).
  - reader with a 2-part lesson: opening shows part 1 (heading, text, key idea) and saves progress `2`; Continue shows part 2 and saves `5`; then "Mark as complete" appears. Reader with an old 3-section lesson: one section per Continue, saves `0`, `1`, `2` (Review Focus 4).
  - API: learner course for a lesson with headings reports `percent` by parts.
- [ ] **Step 2:** Run those test files — Expected: FAIL.
- [ ] **Step 3: Implement.** Reader: `visible` = `partEnds[k] + 1`; initial `k` = completed → last part; `lastSectionIndex === null` → 0 (and the "started" save sends `partEnds[0]`); else the part containing `lastSectionIndex`. Continue saves the new part's end; a failed save hides that part again (today's pattern).
- [ ] **Step 4:** Run `npx vitest run packages/shared apps/web apps/api` and `npm run check:browser` — Expected: PASS.
- [ ] **Step 5: Commit** `feat: reveal one lesson part per Continue`.

### Task 9: Language choice on the form and language badges

**Files:**
- Modify: `apps/web/src/pages/create/NewCoursePage.tsx`, `apps/web/src/pages/learn/CatalogPage.tsx`, `apps/web/src/pages/learn/CoursePage.tsx`, `apps/web/src/pages/learn/learn.css`
- Create: `apps/web/src/components/LanguageBadge.tsx`
- Test: `apps/web/src/pages/create/NewCoursePage.test.tsx`, `apps/web/src/pages/learn/CatalogPage.test.tsx`, `apps/web/src/pages/learn/CoursePage.test.tsx`

**Interfaces:**
- Consumes: Task 1 `ContentLanguage`; Task 2 DTO `language`.
- Produces: `LanguageBadge({ language }: { language: ContentLanguage | null })` → `null` for `null`, else a small pill with text `EN` / `ES` and `aria-label` `Content in English` / `Content in Spanish`.

- [ ] **Step 1: Write the failing tests**
  - new course form: a radio group labelled `Content language` with `English` (checked by default) and `Español`; submitting after choosing Español sends `language: 'es'`; by default sends `'en'`.
  - catalog card and course page show `ES` for a Spanish course, `EN` for English, and no badge for `language: null`.
- [ ] **Step 2:** Run `npx vitest run apps/web` — Expected: FAIL.
- [ ] **Step 3: Implement** with existing form and chip styles; the badge uses `--track` background with `--primary-dark` text.
- [ ] **Step 4:** Run `npx vitest run apps/web`, `npm run typecheck`, `npm run check:browser` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): choose the content language and show it on courses`.

### Task 10: Real-model check

**Files:** none (manual, no commit unless a prompt fix is needed)

- [ ] **Step 1:** With Ollama running and the test DB up, run `npm run ai:smoke --workspace apps/api` — Expected: success. Then start the `dev-ollama` preview, create a Spanish "Docker basics" course, confirm and let one topic generate. Expected: `Lesson n/6`-style progress, a lesson of roughly 1,800–2,600 words with headings and `bash`/`yaml` code, a quiz with `Verdadero`/`Falso`, and the Mac stays usable (one `ollama` request at a time in its logs).
- [ ] **Step 2:** If a prompt produces padding or schema failures on most calls, adjust the prompt wording only (versions stay `v1`, nothing shipped yet), rerun the API tests, and commit `fix(api): tune lesson prompts for qwen3-coder`.
