# Learner API

Learner routes are under `/api/learn/*`, and the rewards route is `/api/me/rewards`. Any signed-in role can use them: students, creators and admins can all learn and earn stars. These are separate from `/api/courses/*`, which is the creator's view of their own courses.

Learners only ever see **published** courses. An unpublished course, and its topics, answer `404`. Stars and saved progress stay in the database, so they reappear if the course is published again. Shapes are the zod schemas in `packages/shared/src/learning.ts` and `rewards.ts`.

## Endpoints

| Method and path | Result |
|---|---|
| `GET /api/learn/courses?level=&categoryId=` | `CatalogCourseDto[]`, newest first. The two filters can be combined. |
| `GET /api/learn/courses/:id` | `LearnerCourseDto`: the course and every topic's progress and lock state. |
| `GET /api/learn/topics/:id` | `LearnerTopicDto`: the topic's `sections` and `nextTopicId`. |
| `PUT /api/learn/topics/:id/progress` `{ lastSectionIndex }` | `LearnerTopicSummaryDto` |
| `POST /api/learn/topics/:id/complete` | `CompletionResultDto` |
| `GET /api/learn/topics/:id/quiz` | `LearnerQuizDto`: the questions without `correctIndex` or `explanation`, plus `bestScore` (or `null`). |
| `POST /api/learn/topics/:id/quiz/attempts` `{ answers }` | `QuizResultDto`: `score`, `total`, `bestScore` and, per question, `yourAnswer`, `correctIndex`, `correct`, `explanation`. |
| `GET /api/me/rewards` | `RewardsDto` |

## Rules

- **Unlocking:** topic 1 is always open, and topic N opens once topic N-1 is completed. The server enforces this on read, progress and complete; a locked topic answers `403 TOPIC_LOCKED`.
- **Progress:** `lastSectionIndex` is the 0-based index of the furthest section reached.
  - It never goes back: sending a lower index keeps the higher one.
  - Topic percent is `floor((lastSectionIndex + 1) / sectionCount * 100)`, and 100 once the topic is completed.
  - Course percent is completed topics over total topics.
  - Course state is `new`, `in_progress` or `completed`.
- **Completing:** a topic can only be completed once its last section is reached; otherwise the answer is `409 NOT_FINISHED`. Completing it again answers `200` with `starsEarned: 0`, so a double click is harmless.

## Quizzes

- Both quiz endpoints check, in order: the course is published and the topic unlocked (`404` / `403 TOPIC_LOCKED`), the topic is completed (`403 TOPIC_NOT_COMPLETED`), and a ready quiz exists (`404 QUIZ_NOT_AVAILABLE`). Older courses, and courses still generating, have no quiz.
- `answers` holds one index per question. A body with the wrong length, or an index outside the options of its question, answers `400 INVALID_REQUEST` and stores nothing.
- Grading happens on the server and every attempt is stored. `bestScore` is the highest score over all attempts, so a lower retake keeps it.
- Topic summaries carry `hasQuiz` (a ready quiz exists) and `quizBestScore` (`null` before the first attempt).
- Quiz scores award no stars and never block reading or unlocking.

## Rewards

| Event | Stars |
|---|---|
| A topic completed for the first time | +1 |
| The completion that finishes the whole course | +3 more |

Each award is stored once per user and topic or course, so parallel requests never pay twice.

Badges depend on the number of completed courses. A course stays completed even after it is unpublished.

| Badge | Courses |
|---|---|
| 🌱 First Steps | 1 |
| 🏅 Explorer | 5 |
| 🎓 Scholar | 10 |

The completion response includes `starsEarned`, `totalStars`, `courseCompleted` and `newBadges`. The UI shows a small "+1 star" toast for a topic and the celebration screen when `courseCompleted` is true. `GET /api/me/rewards` returns `nextBadge` with `remaining` (courses to go), or `null` once every badge is earned.

## Errors

The error body is always `{ "code": "..." }`.

| Status | Code | When |
|---|---|---|
| 400 | `INVALID_REQUEST` | Bad filter, `lastSectionIndex` that is not an integer from 0 to the last section, or quiz `answers` that do not match the quiz. |
| 401 | `UNAUTHENTICATED` | No session. |
| 403 | `TOPIC_LOCKED` | The previous topic is not completed yet. |
| 403 | `TOPIC_NOT_COMPLETED` | The quiz of a topic that is not completed yet. |
| 404 | `NOT_FOUND` | Unknown id, or the course is not published. |
| 404 | `QUIZ_NOT_AVAILABLE` | The topic has no ready quiz. |
| 409 | `NOT_FINISHED` | Complete was called before the last section was reached. |
