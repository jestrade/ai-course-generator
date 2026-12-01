# Deeper lessons, code blocks and content language: design

Status: approved 2026-12-01. Builds on `2026-11-27-technical-design.md`, `2026-11-30-quizzes-design.md` and `2026-11-30-material-palette-design.md`.

## Intent

The product owner wants generated topics to have the depth of a reference lesson of about 2,135 words (14,225 characters, 12,036 without spaces). What matters is depth — explanation, concrete examples, steps, common mistakes — not an exact count. Topics about software development or system configuration should include code examples. The creator chooses whether a course is generated in English or Spanish.

Generation runs on the product owner's Mac with Ollama (`qwen3-coder:30b`, about 18 GB). It must not overload CPU or memory and must stay within the 2-minute limit of a single AI call.

## Goals

- A topic lesson reaches roughly 1,800–2,600 words, written as 5–7 parts of about 300–400 words each.
- Each part is deep: an explanation, at least one concrete example, and where they fit, numbered steps and a common mistake.
- Topics about software development or system configuration (judged by the model from the course, category and topic) include code blocks with their language (for example `bash`, `typescript`, `yaml`), shown as code in the reader and the creator preview.
- The new course form has a content language choice, English or Spanish (default English). Everything the AI writes for that course follows it: title and outline proposal, chat replies, lessons, quizzes. The app's own interface stays in English.
- At most one AI call runs at a time in the whole app, and Ollama is asked for a bounded context, so generating a course keeps CPU and memory steady.
- A failed part is retried on its own; parts already written are kept.

## Non-goals

- Exact word or character counts enforced by validation (a near miss would fail a good lesson).
- Syntax highlighting, copy-to-clipboard or running code.
- Languages other than English and Spanish; translating existing courses; translating the interface.
- Changing courses generated before this feature (their lessons keep the old sections and still render).
- A catalog filter by language.

## Anti-goals

- A long lesson that pads: repeating the same idea, generic filler, or restating the outline.
- Code blocks in topics that are not about software or system configuration.
- A Mac that becomes unusable while a course generates.

## Approaches (decided)

The product owner picked **A**.

- **A. Write each topic in parts, one at a time.** One short call writes the topic's outline (5–7 parts, each with a heading and its purpose); then one call per part writes that part's sections. Each call takes tens of seconds, well under the 2-minute limit, and a failure repeats only that part. Costs 6–8 calls per topic and a little more total time.
- B. One call per topic with a longer timeout. Simplest, but long structured output from a local model fails more often, a failure loses the whole topic, and depth fades towards the end.
- C. Two halves per topic. B's problems at a smaller scale.

## How it works

### Content model

- `sectionSchema` gains `{ type: 'code', language: string (1–20 chars, lowercase letters, digits, `+`, `#`, `-`), code: string (1–4,000 chars) }` and `{ type: 'heading', text: string (1–120 chars) }` for each part's heading. `text` (≤ 2,000 chars) and `key_idea` (≤ 500 chars) stay.
- A finished lesson is the parts' sections concatenated in order, each part starting with its `heading` section. The lesson's section limit rises from 12 to 80.
- The prompts no longer say "plain text only" for code: code goes in `code` sections; `text` sections stay plain text (no HTML, no markdown).

### Generation (lesson job)

1. **Outline call** (prompt `topicOutline.v1`): from the course title, level, category, language, the topic's title and summary and the other topic titles, returns 5–7 parts `{ heading (≤ 120), purpose (≤ 300) }`, and `needsCode: boolean` (whether this topic is about software development or system configuration).
2. **Part calls** (prompt `topicPart.v1`), one per part, in order: given the outline, the part to write, `needsCode`, the language, and the headings of the previous parts (not their full text, to keep prompts small), returns that part's sections (2–8 sections: text, key_idea and, when `needsCode`, 0–3 code sections), aiming at 300–400 words of prose.
3. Progress is stored after every call on the topic: `topics.outline jsonb` (null until the outline exists) and `topics.parts jsonb` (the sections of each finished part). A retried job resumes from the first missing part; the outline is not regenerated once stored.
4. When all parts exist, the lesson becomes `ready` with the concatenated sections, and the quiz is enqueued as today.
- The job keeps today's rules: skips stale generations and courses no longer `generating`; on its last attempt marks the topic failed and the course failed. Course retry keeps stored outline and parts and resumes.
- Every stored part updates `topics.updated_at`, so the stall sweeper keeps seeing progress.
- *(Claude's call)* The failure budget stays per job (pg-boss `retryLimit` 3 with backoff): a part that keeps failing fails the topic after 3 job attempts, but each attempt resumes from the stored parts, so finished parts are never rewritten. The lesson queue's job expiry rises to 30 minutes (`expireInSeconds: 1800`), since a topic now takes several minutes plus waits for the AI slot.
- The quiz prompt and anything else that reads `section.text` handles the new `heading` and `code` kinds.

### Quiz

- The quiz prompt receives the full lesson text (headings, text and key ideas, plus code) and the language.
- True/false options are `["True", "False"]` for English courses and `["Verdadero", "Falso"]` for Spanish ones. The shared quiz schema accepts either pair; the learner screens show the stored options.

### Language

- *(Claude's call)* `courses.language text null check (language in ('en','es'))`, with no back-fill: courses created before this feature keep `null`, because they were written "in the same language as the idea" and may be Spanish. `createCourseInputSchema` gains `language: 'en' | 'es'` (default `'en'`), so every new course has one; summary, detail and learner DTOs return `language: 'en' | 'es' | null`.
- `writingRules` takes the language: `'en'` → "Write everything in English", `'es'` → "Write everything in Spanish", `null` → today's "Write in the same language as the idea" (so pre-feature drafts still in chat keep their language). Used by the proposal, refinement, outline, part and quiz prompts; the `.replace('the idea', …)` hack in the old lesson prompt goes away.
- True/false options for `null` courses stay `["True", "False"]` unless the model wrote the lesson in Spanish; the schema accepts either pair, so the quiz prompt for `null` says "use True/False, or Verdadero/Falso if the lesson is in Spanish".
- The new course form shows "Content language" with English / Español (radio or select, default English). Catalog cards and the course page show a small language badge ("EN" / "ES"); courses with `null` show none.
- Context size: a test checks the quiz prompt for the longest lesson the job can produce (7 full parts with 3 code blocks each) stays under the context budget, estimated at 4 characters per token. That worst case measured about 11,300 tokens, over 8192 and 12288, so the builder raised the default to 16384 (updated during implementation).

### Keeping the Mac responsive

- **One AI call at a time:** a decorator around the `LlmProvider` (a one-slot queue) serialises every call in the process — job calls and creators' chat calls alike. The two job queues also drop to one local worker each.
- *(Claude's call)* **Creators go first:** interactive calls (course proposal and chat refinement) take priority over queued job calls, so a creator waits at most for the call already running. To keep a long wait from failing a chat update, `PROPOSAL_STALE_MS` rises from 5 to 10 minutes (a provider call can take up to 2 × 2 minutes with its one retry, plus the call it waits behind).
- **Bounded context for Ollama:** requests send `options.num_ctx` (default 16384, env `OLLAMA_NUM_CTX`) and `keep_alive` (default `30m`, env `OLLAMA_KEEP_ALIVE`) so the model stays loaded between calls instead of reloading. Gemini is unaffected by these two settings.
- The per-call timeout stays at 2 minutes.

### Screens

- Reader and creator preview render `heading` as a section heading (`h2`) and `code` as a `<pre><code>` block with the language shown above it, as text (never HTML), scrolling horizontally inside the block at 375 px rather than widening the page.
- **Reader pacing (product owner's choice A): one part per "Continue".** The reader groups a lesson's sections into parts, each starting at a `heading` section; "Continue" reveals the whole next part (heading, text, key ideas, code). A topic takes 5–7 clicks. Lessons with no `heading` sections (courses generated before this feature) keep today's behaviour: each section is its own part, so they still advance one block per click.
- Progress needs no migration: `lastSectionIndex` keeps storing a section index, now the last section of the last revealed part. The topic's progress bar and percentage count parts revealed out of parts in the lesson; course progress is unchanged (topics completed).
- The creator generation panel shows lesson progress per topic while it is being written: "Lesson 3/6" (parts done / parts in the outline), then "Lesson ready".

## Constraints

- Same stack and rules as the rest of the app: zod schemas in `packages/shared`, versioned prompts with escaped, tagged user text, tests never call Gemini or Ollama, English for code and interface copy, browser checks through `npm run check:browser`.
- Contrast and overflow rules from the palette design apply to the new code block style.

## Design patterns

- Forces: the AI backend's call rate must be limited without the use cases knowing; lesson generation becomes a resumable sequence of steps; content sections gain new kinds.
- Pattern: **Decorator** — `SerializedLlmProvider` wraps any `LlmProvider` and adds a one-slot queue, so callers and providers stay unchanged. The resumable steps use the existing job pattern (Command) with progress stored on the topic, not a new pattern. New section kinds extend the existing discriminated union.
- Cost accepted: chat replies can wait behind a generation call; two new topic columns.
- Considered and rejected: one pg-boss job per part (finer retries, but more jobs, ordering logic and queue rows for a gain the stored-progress resume already gives); Ollama's own `OLLAMA_NUM_PARALLEL` setting (it is the user's machine-wide Ollama config, outside the app).

## Calls made by Claude (please check)

1. 5–7 parts of ~300–400 words: about 1,800–2,600 words per topic, around the reference's 2,135.
2. The model decides whether a topic needs code (`needsCode` in the outline), from the course, category and topic.
3. Chat replies wait behind generation calls (one AI call at a time across the whole app).
4. A new `heading` section kind for each part's title, so long lessons stay scannable.
5. Language badge on catalog cards and the course page; no language filter.
6. Defaults: `num_ctx` 16384 (raised from 8192 by the quiz budget test) and `keep_alive` 30 minutes, both overridable in `.env`.

## Left to the builder

- Exact prompt wording for the outline and part prompts.
- The code block's visual style within the palette tokens.
- How the language choice looks on the new course form (radio or select).
