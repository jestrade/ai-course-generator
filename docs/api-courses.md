# Course creation API

All routes need a signed-in session (`sid` cookie). Course routes need the `creator` role. Another creator's course answers `404`, so ids never reveal anything. Bodies are JSON, and shapes are the zod schemas in `packages/shared/src/courses.ts`.

## Endpoints

| Method and path | Who | Result |
|---|---|---|
| `GET /api/categories` | any signed-in user | `CategoryDto[]` |
| `POST /api/courses` `{ idea, level, categoryId }` | creator | `201 CourseDetailDto`. The AI proposes a title and 3 to 10 topics. |
| `GET /api/creator/courses` | creator | `CourseSummaryDto[]`, newest first |
| `GET /api/courses/:id` | owner | `CourseDetailDto` |
| `POST /api/courses/:id/messages` `{ content }` | owner | `200 CourseDetailDto`. The AI updates the title and topics. |
| `POST /api/courses/:id/confirm` | owner | `202`. Generation starts. |
| `POST /api/courses/:id/retry` | owner | `202`. The failed topics are generated again, and so are the quizzes that are not ready (see below). |
| `POST /api/courses/:id/publish` | owner | `200`. The course is visible in the catalog. |
| `POST /api/courses/:id/unpublish` | owner | `200`. The course is back to `ready`. |

Limits: `idea` is 3 to 500 characters, and a chat message is 1 to 1000 characters (both after trimming). Levels are `beginner`, `intermediate` and `advanced`.

## Statuses

```
draft --confirm--> generating --all topics ready--> ready --publish--> published
                       |  ^                           ^                    |
          a topic used |  | retry (max 3)             +-----unpublish------+
         its last try  v  |
                      failed
```

- **draft:** chat changes are allowed. While an update is running, `updating` is `true`, and both confirm and a second message answer `409 UPDATE_IN_PROGRESS`. An update that never finished (for example after a crash) stops counting after 5 minutes.
- **generating:** one background job per topic (pg-boss queue `topic-content`), each retried up to 3 times with exponential backoff starting at 10 s.
- **failed:** `error` explains what happened and `retriesLeft` counts down from 3.
- **Stalled runs:** if a `generating` course makes no progress for 60 minutes (for example because the server was killed mid-job), a sweeper that runs every 5 minutes marks it `failed` with "Generation stopped unexpectedly. Please retry."
- **Jobs from an earlier run:** each job carries the run number (the course's retry count). After a retry, jobs still queued from the previous run do nothing.

## Following progress

The creator screen polls `GET /api/courses/:id` while `status` is `generating`. Each topic in `topics` goes from `pending` to `ready` (with its `sections`) or to `failed`.

Each topic also carries `quiz`: `null` when the topic has no quiz (older courses), otherwise `{ status: "pending" | "ready" | "failed", questions }`. The creator sees the questions with `correctIndex` and `explanation` once the quiz is `ready`; `questions` is empty before that.

**Retry and quizzes:** a retry puts every failed quiz back to `pending`. A quiz whose lesson is already ready gets its own job right away (the lesson is not generated again); a quiz whose lesson is being regenerated is enqueued when that lesson lands. If the quiz jobs cannot be enqueued, the course fails with "Could not start generation. Please retry.". If no lesson and no quiz needs work, the course becomes `ready`.

## Errors

The error body is always `{ "code": "..." }`.

| Status | Code | When |
|---|---|---|
| 400 | `INVALID_REQUEST` | The body does not match the schema. |
| 400 | `UNKNOWN_CATEGORY` | `categoryId` does not exist. |
| 401 | `UNAUTHENTICATED` | No session. |
| 403 | `FORBIDDEN` | The role is not `creator`. |
| 404 | `NOT_FOUND` | No such course for this creator. |
| 409 | `UPDATE_IN_PROGRESS` | A chat update is running. |
| 409 | `NOT_A_DRAFT` | A chat message was sent to a course that is not a draft. |
| 409 | `INVALID_STATUS` | The action is not allowed in the current status. |
| 409 | `NO_TOPICS` | Fewer than 3 topics to confirm. |
| 409 | `RETRY_LIMIT_REACHED` | All 3 retries are used. |
| 429 | `AI_RATE_LIMITED` | More than `AI_RATE_LIMIT_PER_HOUR` (default 20) AI calls in the last hour. Starting a course and chat messages count; background generation does not. |
| 502 | `AI_FAILED` | The AI provider failed or returned an invalid shape twice. |
| 503 | `AI_NOT_CONFIGURED` | No AI provider is configured (see `docs/ai-providers.md`). |

## Content format

A topic's `sections` is an array of `{ "type": "text", "text": "..." }` (up to 2000 characters) and `{ "type": "key_idea", "text": "..." }` (up to 500 characters) blocks. Render it as text, never as HTML. The content is written in the language of the creator's idea.
