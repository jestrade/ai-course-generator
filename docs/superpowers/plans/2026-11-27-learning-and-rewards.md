# Learning and Rewards Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The learner side of the API: a catalog of published courses filtered by level and category, sequentially unlocked topics read section by section, per-topic progress, and stars and badges for completing topics and courses.

**Architecture:** A `learning/` module in `apps/api` with plain stores over `pg`, one `LearningService`, and routes under `/api/learn/*` that parse, authorize and delegate. Reward amounts and badge thresholds are a pure table in `packages/shared` so the frontend can show "next badge" without asking. Completing a topic and awarding its stars happen in one transaction; a unique key on star events makes double awards impossible.

**Tech Stack:** TypeScript, Fastify, PostgreSQL (`pg`, `node-pg-migrate`), zod 4, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-27-technical-design.md` (section "Student flow and rewards", data model `topic_progress` and `star_events`) and `2026-11-27-visual-design.md` (screens 2-5 and the reward moment). Plans 1-3 are merged on `main`: reuse `requireRole`, `withTestDb`, `createTestDeps`, `signInAs`, `withTransaction`, `isUuid`, `CourseError` mapping, and the published courses produced by plan 3.

**Plans that follow:** 5. Creator and student screens. 6. Quizzes.

## Design patterns

- Forces: reward rules (amounts, badge thresholds) will be tuned; completing a topic must update progress and stars atomically; the unlock rule depends only on the learner's own progress.
- Pattern: none. A pure rule table (`rewards.ts`) plus plain store functions and one service cover it; nothing varies at runtime.
- Considered and rejected: **Observer** for "on topic completed, award stars" (a single listener that must run in the same transaction; an event bus would only hide it); **Strategy** for badge rules (all badges are "completed courses ≥ N", one function); **State** for topic locks (a lock is a derived boolean, not behavior).

## Global Constraints

- All code, comments, errors and seed or fixed copy in English.
- Learner routes live under `/api/learn/*` and accept any signed-in role (students, creators and admins can all learn); `GET /api/me/rewards` likewise.
- Only `published` courses are visible to learners. An unpublished or never-published course, and its topics, answer 404 `NOT_FOUND`; earned stars and saved progress stay in the database.
- Topic 1 is always unlocked; topic N is unlocked when the learner completed topic N-1. The server enforces this on read, progress and complete: a locked topic answers 403 `TOPIC_LOCKED`.
- Per-topic progress: `lastSectionIndex` (0-based) of the furthest section reached; percent = `(lastSectionIndex + 1) / sections.length`, and 100 once completed. Saving a lower index never moves progress backwards. An index outside `0..sections.length-1` answers 400 `INVALID_REQUEST`.
- Complete is allowed only when `lastSectionIndex` is the last section; otherwise 409 `NOT_FINISHED`. Completing again is not an error: it answers 200 with `starsEarned: 0`.
- Stars: +1 when a topic is completed for the first time, +3 more when that completion finishes the course (all its topics completed). Star events are unique per `(user_id, reason, ref_id)`.
- Badges (derived from completed-course count): First Steps 🌱 at 1, Explorer 🏅 at 5, Scholar 🎓 at 10.
- Catalog order: newest `published_at` first. Filters: `level` and `categoryId`, combinable. No pagination in this plan.
- Section content is returned as structured blocks; never HTML.

## Review Focus

1. Completing the same topic twice at once (double click, two tabs) awards stars exactly once and answers 200 both times.
2. A learner who calls `complete` or `progress` directly on topic 3 without finishing topic 2 gets 403 `TOPIC_LOCKED`: the lock is not only a UI hint.
3. `lastSectionIndex` of -1, of `sections.length`, or a non-integer answers 400; sending a lower index after a higher one leaves progress at the higher one.
4. A course unpublished after a learner started it disappears from the catalog and its topics answer 404, while the learner's stars and badges are unchanged.
5. Drafts, generating, failed and ready (unpublished) courses never appear in the catalog, including other creators' drafts.

## File Structure

```
packages/shared/src/{learning.ts,rewards.ts}     (exported from index.ts)
apps/api/migrations/004_learning.sql
apps/api/src/learning/{catalogStore.ts,progressStore.ts,rewardStore.ts,learningService.ts,errors.ts}
apps/api/src/routes/learnRoutes.ts
apps/api/src/{app.ts,server.ts}  (modify)   apps/api/src/test/testDeps.ts (modify)
docs/api-learning.md
```

---

### Task 1: Shared learner schemas and reward rules

**Files:**
- Create: `packages/shared/src/learning.ts`, `packages/shared/src/rewards.ts`; export both from `index.ts`
- Test: `packages/shared/src/learning.test.ts`, `packages/shared/src/rewards.test.ts`

**Interfaces:**
- Produces:
  - `catalogQuerySchema` `{ level?: Level, categoryId?: uuid }`
  - `progressInputSchema` `{ lastSectionIndex: int ≥ 0 }`
  - `courseProgressDtoSchema` `{ completedTopics: int, topicCount: int, percent: int 0-100, state: 'new' | 'in_progress' | 'completed' }`
  - `catalogCourseDtoSchema` `{ id, title, level, category: CategoryDto, topicCount, publishedAt, progress: CourseProgressDto }`
  - `learnerTopicSummaryDtoSchema` `{ id, position, title, summary, sectionCount, lastSectionIndex: int | null, percent: int 0-100, completed: boolean, locked: boolean }`
  - `learnerCourseDtoSchema` = the catalog course fields plus `topics: LearnerTopicSummaryDto[]`
  - `learnerTopicDtoSchema` = topic summary + `{ courseId, courseTitle, sections: Section[], nextTopicId: uuid | null }`
  - `completionResultDtoSchema` `{ topicId, starsEarned: int ≥ 0, courseCompleted: boolean, totalStars: int, newBadges: BadgeDto[] }`
  - `badgeDtoSchema` `{ id, name, icon, threshold, earned: boolean }`; `rewardsDtoSchema` `{ stars, completedCourses, badges: BadgeDto[], nextBadge: (BadgeDto & { remaining: int }) | null }`
  - In `rewards.ts`: `STARS_PER_TOPIC = 1`, `STARS_PER_COURSE = 3`, `BADGES` (the three in Global Constraints, ascending), `badgesFor(completedCourses: number): BadgeDto[]`, `nextBadge(completedCourses: number)`, `newlyEarnedBadges(before: number, after: number): BadgeDto[]`, `topicPercent(lastSectionIndex: number | null, sectionCount: number, completed: boolean): number` (integer, floor).

- [ ] **Step 1: Write failing tests**: `progressInputSchema` rejects `-1`, `1.5`, `'2'`; `badgesFor(0)` has none earned, `badgesFor(5)` earns First Steps and Explorer, not Scholar; `nextBadge(1)` is Explorer with `remaining: 4`; `nextBadge(10)` is null; `newlyEarnedBadges(4, 5)` is `[Explorer]` and `newlyEarnedBadges(5, 5)` is empty; `topicPercent(null, 4, false)` is 0, `(1, 4, false)` is 50, `(3, 4, false)` is 100, `(0, 3, false)` is 33, and any input with `completed: true` is 100.
- [ ] **Step 2: Run** `npx vitest run packages/shared` — Expected: FAIL.
- [ ] **Step 3: Implement** the schemas and the rule functions.
- [ ] **Step 4: Run** the tests and `npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(shared): learner schemas and reward rules`

### Task 2: Migration and progress store

**Files:**
- Create: `apps/api/migrations/004_learning.sql`, `apps/api/src/learning/progressStore.ts`
- Test: `apps/api/src/learning/progressStore.test.ts`

**Interfaces:**
- Tables:
  - `topic_progress(user_id uuid not null references users on delete cascade, topic_id uuid not null references topics on delete cascade, last_section_index int not null check (last_section_index >= 0), completed_at timestamptz, updated_at timestamptz not null default clock_timestamp(), primary key (user_id, topic_id))`
  - `star_events(id bigserial pk, user_id uuid not null references users on delete cascade, reason text not null check in ('topic_completed','course_completed'), amount int not null check (amount > 0), ref_id uuid not null, created_at timestamptz not null default clock_timestamp(), unique (user_id, reason, ref_id))`
- Produces `createProgressStore(pool)` with:
  - `forCourse(userId, courseId): Promise<Map<string, { lastSectionIndex: number; completed: boolean }>>` keyed by topic id
  - `saveReached(userId, topicId, index): Promise<number>`: upsert keeping `greatest(old, new)`; returns the stored index
  - `complete(input: { userId; topicId; courseId; topicStars: number; courseStars: number }): Promise<{ newlyCompleted: boolean; courseCompleted: boolean; starsEarned: number }>`: one transaction that sets `completed_at` only if it was null, inserts the `topic_completed` star event (`on conflict do nothing`) when newly completed, and when every topic of the course is now completed by this user inserts the `course_completed` event (`on conflict do nothing`); `starsEarned` counts only rows actually inserted.

- [ ] **Step 1: Write failing tests** (with a published course built through the plan-3 stores): `saveReached` 2 then 1 returns 2 both times and stores 2 (Review Focus 3); `forCourse` returns only that user's rows; `complete` of a topic returns `{newlyCompleted: true, starsEarned: 1, courseCompleted: false}` and a second call returns `{newlyCompleted: false, starsEarned: 0}`; ten parallel `complete` calls for the same topic insert exactly one star event (Review Focus 1); completing the last remaining topic returns `courseCompleted: true` and `starsEarned: 4`, and completing it again returns `starsEarned: 0`; another user's completion of the same course does not count for this user.
- [ ] **Step 2: Run** `npx vitest run apps/api/src/learning/progressStore.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the migration and the store. The guard for "newly completed" is `update topic_progress set completed_at = clock_timestamp() where user_id = $1 and topic_id = $2 and completed_at is null returning 1` (row locks make parallel calls see exactly one success); star inserts use `on conflict do nothing returning amount`, and `starsEarned` sums what was returned.
- [ ] **Step 4: Run** `npx vitest run && npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): learner progress and star events`

### Task 3: Reward totals

**Files:**
- Create: `apps/api/src/learning/rewardStore.ts`
- Test: `apps/api/src/learning/rewardStore.test.ts`

**Interfaces:**
- Produces `createRewardStore(pool)` with `totals(userId): Promise<{ stars: number; completedCourses: number }>`: `stars` = sum of the user's star events; `completedCourses` = count of the user's `course_completed` events (so a course stays completed after it is unpublished).

- [ ] **Step 1: Write failing tests**: a new user has `{stars: 0, completedCourses: 0}`; after one completed topic `stars` is 1; after finishing a three-topic course `{stars: 6, completedCourses: 1}`; unpublishing that course leaves the totals unchanged (Review Focus 4); totals never include another user's events.
- [ ] **Step 2: Run** `npx vitest run apps/api/src/learning/rewardStore.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the store.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): reward totals`

### Task 4: Catalog store

**Files:**
- Create: `apps/api/src/learning/catalogStore.ts`
- Test: `apps/api/src/learning/catalogStore.test.ts`

**Interfaces:**
- Produces `createCatalogStore(pool)` with:
  - `listPublished(filter: { level?: Level; categoryId?: string }, userId: string): Promise<CatalogRow[]>` where `CatalogRow` = `{ id; title; level; category: CategoryDto; topicCount; publishedAt: Date; completedTopics: number }` (completed topics counted for `userId`), newest `published_at` first.
  - `findPublished(courseId: string): Promise<{ course: CatalogRow minus completedTopics; topics: { id; position; title; summary; sections: Section[] }[] } | null>` (null for malformed ids and non-published courses).
  - `findPublishedTopic(topicId: string): Promise<{ courseId; courseTitle; topic: {...with sections}; previousTopicId: string | null; nextTopicId: string | null } | null>`.

- [ ] **Step 1: Write failing tests**: with one course in each status (draft, generating, failed, ready, published) from two creators, only the published one is listed (Review Focus 5); `level` and `categoryId` filters combine; order is newest `publishedAt` first; `completedTopics` reflects only the caller; `findPublished` is null for a ready-but-unpublished course and for `'not-a-uuid'`; `findPublishedTopic` returns previous and next ids (null at the ends) and is null once the course is unpublished.
- [ ] **Step 2: Run** `npx vitest run apps/api/src/learning/catalogStore.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the store.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): catalog of published courses`

### Task 5: Learning service and routes

**Files:**
- Create: `apps/api/src/learning/learningService.ts`, `apps/api/src/learning/errors.ts`, `apps/api/src/routes/learnRoutes.ts`
- Modify: `apps/api/src/app.ts` (`AppDeps` gains `catalog`, `progress`, `rewards`; register routes), `apps/api/src/server.ts`, `apps/api/src/test/testDeps.ts`
- Test: `apps/api/src/routes/learnRoutes.test.ts`

**Interfaces:**
- Produces:
  - Errors (extend `CourseError` so the existing mapping applies): `TopicLockedError` 403 `TOPIC_LOCKED`, `NotFinishedError` 409 `NOT_FINISHED`, `SectionOutOfRangeError` 400 `INVALID_REQUEST`; reuse `CourseNotFoundError` for 404.
  - `createLearningService(deps: { catalog; progress; rewards })` with `catalog(userId, filter)`, `course(userId, courseId)`, `topic(userId, topicId)`, `saveProgress(userId, topicId, index)`, `complete(userId, topicId)`, `rewards(userId)`.
  - Lock rule computed from `progress.forCourse`: a topic is locked when the topic before it is not completed.
  - `complete` returns `CompletionResultDto`: `newBadges` = `newlyEarnedBadges(before, after)` using reward totals read before and after the completion.
  - Routes (any signed-in role): `GET /api/learn/courses?level=&categoryId=` → `CatalogCourseDto[]`; `GET /api/learn/courses/:id` → `LearnerCourseDto`; `GET /api/learn/topics/:id` → `LearnerTopicDto`; `PUT /api/learn/topics/:id/progress` `{lastSectionIndex}` → `LearnerTopicSummaryDto`; `POST /api/learn/topics/:id/complete` → `CompletionResultDto`; `GET /api/me/rewards` → `RewardsDto`.

- [ ] **Step 1: Write failing tests** (a published three-topic course built through the plan-3 routes or stores): a student sees it in the catalog with `progress.state: 'new'`; a creator and an admin can also read the catalog; 401 without a session; an invalid `level` filter is 400; the course detail marks topic 1 unlocked and topics 2-3 locked; reading topic 2 before finishing topic 1 is 403 `TOPIC_LOCKED`; `progress` and `complete` on topic 3 directly are 403 (Review Focus 2); progress 99 on a 3-section topic is 400 and -1 is 400 (Review Focus 3); completing before reaching the last section is 409 `NOT_FINISHED`; walking all three topics to the end returns `starsEarned` 1, 1, then 4 with `courseCompleted: true` and `newBadges` containing First Steps; two parallel completes of the same topic both answer 200 and the total grows by 1 (Review Focus 1); the catalog then shows `state: 'completed'` and `percent: 100`; `GET /api/me/rewards` returns stars 6, one completed course, and `nextBadge` Explorer with `remaining: 4`; after the creator unpublishes, the course is gone from the catalog, its detail and topics are 404, and `/api/me/rewards` is unchanged (Review Focus 4).
- [ ] **Step 2: Run** `npx vitest run apps/api/src/routes/learnRoutes.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** service, errors, routes and wiring (`server.ts` and `createTestDeps` add the three stores).
- [ ] **Step 4: Run** `npx vitest run && npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): learning routes with unlocks, progress and rewards`

### Task 6: Learner API docs

**Files:**
- Create: `docs/api-learning.md`

- [ ] **Step 1: Write** the endpoints, the unlock and progress rules, reward amounts and badges, error codes, and the note that learner routes are under `/api/learn/*` (not `/api/courses`, which is the creator's view).
- [ ] **Step 2: Verify** `npx vitest run && npm run typecheck` once more — Expected: PASS.
- [ ] **Step 3: Commit** `docs(api): learner API guide`

---

## Self-Review (done)

- **Spec coverage:** catalog with level/category filters and caller progress, course with per-topic progress, sequential unlock enforced server-side, section-based progress, complete only at the last section, +1/+3 stars idempotent by unique key, badges derived from completed courses, completion response with stars earned for the toast/celebration. Not here: screens (plan 5), quizzes (plan 6).
- **Types:** DTOs and rule functions are defined in Task 1 and reused by name; store row types are defined where produced.
- **Proportion:** signatures, rules, test names with assertions; no bodies.

## Calls made in this plan (please check)

- Learner routes are `/api/learn/*` instead of the spec's `GET /api/courses` and `GET /api/courses/:id`, because `/api/courses/:id` is already the creator's view of their own course.
- Any signed-in role can learn and earn stars (creators and admins too), not only students.
- Badges: First Steps at 1 course and Scholar at 10, besides the spec's Explorer at 5.
- A course stays "completed" for badges even after it is unpublished; its content is then hidden.
- Completing an already completed topic answers 200 with 0 stars (not an error), so a double click is harmless.
- No catalog pagination yet.
