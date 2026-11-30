# Quizzes: design

Status: draft for approval. Builds on `2026-11-27-technical-design.md` ("Extension points: Quizzes") and `2026-11-27-visual-design.md` (Playful style B).

## Intent

A short quiz after each topic lets a student check what they understood. It is a self-check, not a gate: a score never locks or unlocks anything, and it earns no stars. The product owner expects to iterate on this later (for example, making a score count), so the design stores what a later rule would need.

Quizzes are generated with the course, as the product owner described at the start: the creator confirms the outline, and the AI writes each topic's lesson and its evaluation before the creator publishes.

## Goals

- Every topic of a newly generated course gets a quiz of 5 questions, written by the AI from that topic's finished lesson.
- Questions are true/false or multiple choice (4 options, exactly one correct), each with a one-line explanation.
- The creator sees the quizzes, with the correct answers, in the preview before publishing. A course can be published only when every lesson and every quiz is ready.
- After completing a topic, the student is offered "Check what you learned". They answer one question at a time, then see their score, which answers were right, the correct answer and the explanation for each miss. They can retake it as often as they like.
- The student's best score per topic is kept and shown on the course page.

## Non-goals (this phase)

- Stars, badges or any reward for quiz scores (product owner: "no stars for now").
- Locking the next topic or the course completion on a score (product owner: "next topics are not locked by the result").
- A final course-wide evaluation (product owner chose "after each topic").
- Editing questions by hand, or regenerating one quiz on demand (see "Calls made by Claude").
- Quizzes for courses generated before this feature (see "Calls made by Claude").
- Question types beyond true/false and single-answer multiple choice.

## Anti-goals

- A quiz that contradicts its lesson. Questions are generated from the finished lesson text, never from the topic title alone.
- Correct answers reaching the learner's browser before they submit.
- A quiz failure that throws away a good lesson, or blocks the student from reading.

## Approaches (decided)

The product owner picked **A**.

- **A. A separate quiz job per topic, enqueued when that topic's lesson is ready.** The quiz is written from the finished lesson, so it matches what the student reads. A failed quiz is retried without touching the lesson. Costs one more job type and a second status per topic.
- B. The lesson and quiz in one AI call. No new job, but longer outputs fail more often (small Ollama models especially), and a bad quiz discards a good lesson.
- C. Generate quizzes at publish time. Publishing would wait on the AI, and the creator could not review questions before students see them.

## Screens (decided with mockups)

Playful style B, same tokens as the rest of the app.

1. **End of topic** (topic reader, after "Mark as complete ✓"): the existing completion message gains a card: "Want to check what you understood? 5 quick questions, no pressure." with **Check what you learned** (primary) and **Next topic →** (secondary). Shown only when the topic has a ready quiz.
2. **Answering: one question at a time** (product owner chose layout 2A). "Question 2 of 5" and a progress bar; a pill with the question type; the question; large option buttons (True/False, or A-D). **Next question →** is enabled once an option is picked; **← Back** returns to the previous question with its choice kept. The last question's button is **See my score**. Nothing is sent until then.
3. **Results**: "You got 4 of 5 right", a bar, "Best so far: 4 of 5". Then every question with a "✓ Right" or "✗ Not quite" pill, the student's answer, and for a miss the correct answer and the explanation. Buttons: **Try again** (a fresh attempt, answers cleared) and **Next topic →** (or **Back to the course** on the last topic).
4. **Course page**: each completed topic row shows its best score ("Quiz 4/5") or "Quiz not taken". Rows of topics not completed show nothing.
5. **Creator generation panel**: each topic row shows two parts, "Lesson" and "Quiz", each pending, ready or failed. The heading counts parts: "Generating your course… 3 of 8 parts ready". Retry stays course-wide, as today.
6. **Creator preview** (ready or published course): under each topic, after the lesson, a collapsible "Quiz · 5 questions" listing each question, its options and the correct one marked.

Routes: the quiz is `/learn/topics/:id/quiz` (answering and results on one page, results replace the questions after submitting). All copy in English.

## How it works

### Data

New migration `005_quizzes.sql`:

- `topic_quizzes`: `topic_id` (primary key, references `topics` on delete cascade), `status` (`pending` | `ready` | `failed`), `questions` jsonb (empty until ready), `updated_at`.
- `quiz_attempts`: `id`, `user_id` (references `users`, cascade), `topic_id` (references `topics`, cascade), `answers` jsonb (one option index per question), `score` int, `total` int, `created_at`. Index on `(user_id, topic_id)`. The best score is `max(score)` over a user's attempts for a topic.

A question, as stored and as the AI returns it (zod schema in `packages/shared`):

```
{ kind: 'true_false' | 'multiple_choice',
  prompt: string (≤ 300 chars),
  options: string[]   // true_false: exactly ["True", "False"]; multiple_choice: exactly 4, each ≤ 120 chars, no duplicates
  correctIndex: int   // index into options
  explanation: string (≤ 200 chars) }
```

A quiz is exactly 5 questions with at least one of each kind. These rules (counts, option shapes, `correctIndex` in range, one of each kind) are enforced by the zod schema (a `superRefine`) when validating the AI output; the JSON schema sent to the provider carries only the shape. A validation failure is retried with the same prompt, as for lessons. The learner-facing schema omits `correctIndex` and `explanation`.

### Generation

- `confirm` creates a `topic_quizzes` row (`pending`) for each topic, in the same transaction that creates the topics.
- The topic content job, after marking the lesson ready, enqueues a quiz job `{ topicId, generation }` for that topic.
- The quiz job follows the content job's rules: it skips a stale generation, a course no longer `generating`, or a quiz no longer `pending`; it calls `LlmProvider.generateStructured` with a new versioned prompt `topicQuiz.v1` built from the course title, level, topic title and the lesson sections (escaped and tagged, as the other prompts do), validated against the quiz schema; on the queue's last attempt it marks the quiz `failed` and the course `failed` with "Some topics could not be generated. Please retry."
- If enqueueing the quiz job fails after the lesson is marked ready, the lesson stays ready; the quiz is marked `failed` and the course `failed` with the same message, so the creator's retry recovers it. A quiz failure never marks a lesson failed.
- A quiz that fails on its last attempt fails the course, so the course cannot be published until retry fixes it. It never affects reading.
- A course becomes `ready` only when every topic is `ready` and no `topic_quizzes` row of the course is anything but `ready` (extends `completeIfAllTopicsReady`). A topic with no quiz row counts as "no quiz", so a course already generating when migration 005 deploys finishes without quizzes. The migration back-fills nothing.
- Course retry, besides resetting failed lessons as today, puts every quiz that is not `ready` back to `pending`. Those whose lesson is `ready` are enqueued right away (`JobQueue` gains `enqueueTopicQuiz`); those whose lesson is being regenerated wait for their lesson job to enqueue them. This also covers a quiz left `pending` when another topic's failure stopped the run.
- The stall sweeper counts quiz updates as progress and fails pending quizzes of a stalled run, as it does for topics.
- AI calls made by jobs do not count against the creator's hourly AI rate limit, as today for lessons.

### API

Creator (extends existing responses):

- The creator course detail adds, per topic, `quiz: { status, questions } | null` (null when the topic has no quiz row), with full questions (correct answers included) once ready, in any course status. No new progress field: the web counts parts from the lesson and quiz statuses it already receives.

Learner:

- `GET /api/learn/topics/:id/quiz` → `{ topicId, courseId, questions: LearnerQuestion[], bestScore: number | null, total: 5 }`. 404 `QUIZ_NOT_AVAILABLE` when the topic has no ready quiz; 403 `TOPIC_NOT_COMPLETED` when the student has not completed the topic; same course-published and topic-lock checks as reading a topic.
- Check order for both quiz endpoints: the same checks as opening the topic (course published, topic unlocked), then `TOPIC_NOT_COMPLETED`, then `QUIZ_NOT_AVAILABLE`.
- `POST /api/learn/topics/:id/quiz/attempts` body `{ answers: number[] }` (length must equal the question count, each a valid option index) → `{ score, total, bestScore, results: [{ yourAnswer, correctIndex, correct, explanation }] }`. Grading happens on the server; the attempt is stored only when every check passes (a course unpublished between loading and submitting answers 404 and stores nothing).
- The learner course detail adds, per topic, `quizBestScore: number | null` and `hasQuiz: boolean`.

New error codes get copy in `apps/web/src/api/errors.ts`: `QUIZ_NOT_AVAILABLE` → "This topic has no quiz.", `TOPIC_NOT_COMPLETED` → "Finish the topic first, then check what you learned."

### Web

- New page `QuizPage` at `/learn/topics/:id/quiz`; local state holds the answers until submit; submit is a mutation guarded against double clicks (same ref pattern as "Mark as complete"); results come from the POST response. "Try again" resets local state and refetches the quiz.
- The topic reader's completion message and the course page rows read the new fields.
- The creator generation panel and preview read the new `quiz` field.
- Questions, options and explanations are rendered as text, never HTML (same rule as all AI text).
- Browser checks (`e2e/*.pw.ts`) cover the quiz page and results at 1280 and 375 px, and the creator preview with a quiz.

## Design patterns

- Forces: what varies is the kind of AI-generated content per topic (lesson now, quiz now too, maybe more later) and when each piece is ready; what stays stable is the queue, the provider interface, the course status rules and the retry/stall handling.
- Pattern: Command (already provided by pg-boss jobs) — the quiz is one more job type with the same idempotent, generation-checked handler shape as the lesson job; chaining is one enqueue at the end of the lesson job. Strategy (existing `LlmProvider`) is reused unchanged.
- Cost accepted: a second status per topic, and course readiness checking two tables.
- Considered and rejected: a generic "topic part" table with a type column (lesson, quiz) — it would fold two different payloads into one schema for a second case that exists only once; Template Method for the two job handlers — they share about ten lines of guard logic, which a small shared function covers.

## Constraints

- TypeScript, Fastify, PostgreSQL, pg-boss, React, TanStack Query, zod schemas in `packages/shared`, as in the rest of the app.
- Tests never call Gemini or Ollama (fake provider).
- English for code and copy.
- Browser checks only through `npm run check:browser`.

## Calls made by Claude (please check)

1. **5 questions per topic, at least one of each kind, 4 options for multiple choice.** Short enough to feel like a quick check.
2. **No "Regenerate quiz" button this phase.** The mockup showed one; you did not choose it, and the course-wide retry already recovers failed quizzes. It is a small later addition.
3. **The quiz opens only after the topic is completed.** It checks what was read; the offer appears at completion, and the course page shows scores only for completed topics.
4. **Courses generated before this feature get no quizzes.** Their topic rows simply show no quiz. Back-filling would need a creator action on a published course, which the app does not support yet.
5. **Best score is kept; every attempt is stored.** Keeping attempts lets a later iteration use scores (locks, stars, statistics) without a migration.
6. **Retry stays course-wide.** It matches today's screen; the per-topic "Retry" link in the mockup is dropped.
7. **A quiz that still fails after its retries blocks publishing** (the course becomes `failed` until the creator retries). It keeps "confirm the course and its evaluations" whole; the alternative, publishing with that topic's quiz missing, is a one-line change later.
8. **Courses already generating when this ships finish without quizzes,** like older courses (call 4).

## Left to the builder

- Exact prompt wording for `topicQuiz.v1`.
- Component and file names inside the existing structure.
- How the progress bar animates, and focus handling between questions (focus moves to the new question heading).
