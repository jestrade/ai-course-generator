# AI Course Generator: Visual Design

> **Superseded (colours and shadows).** The Playful colours and the solid 3D button shadows in this document are replaced by the Educational Flow palette and flat Material controls in `2026-11-30-material-palette-design.md`. The rest of this document (intent, roles, screens, layout) still applies.

Status: draft for approval. Scope: visual design only. Technical design and implementation come next.

## Intent

A public web app where creators generate full courses with AI from a title, and students learn them topic by topic with visible progress and light gamification. The visual design makes learning feel rewarding and approachable, and makes the AI-assisted creation flow feel conversational and safe to iterate on.

## Users and roles

- **Student:** browses a public catalog, reads topics, sees progress, earns stars and badges.
- **Creator:** creates courses through a title, a suggested topic list refined by chat, then a confirmed full generation. Manages a creation inbox and a list of own courses.
- **Admin:** manages users only (role, enable/disable).

Sign-in is Google only. A new account starts as student; only an admin promotes it.

## Goals

- Playful, motivating look for students, with gamification as a visible feature.
- Creator flow where the suggested topics stay visible while the chat edits them.
- Catalog filterable by level and category, showing each student's own progress on every card.
- Works at 375 px wide as well as desktop.

## Non-goals (this phase)

- Quizzes (true/false and multiple choice). They are built last and have no screens yet.
- The achievements screen (stars and badges overview). Referenced from navigation but not drawn.
- Backend, data model, and pattern choices. These belong to the technical design.

## Approaches considered

Three visual directions were shown on the student catalog:

- **A. Clean & focused:** light, sober, single accent, discreet gamification.
- **B. Playful:** warm orange palette, very rounded corners, emoji icons, gamification up front.
- **C. Dark & modern:** dark background, purple/blue gradients, technical feel.

**Chosen: B (Playful)** by the product owner. A and C were rejected: A under-sells the gamification and C suits a developer audience, while the courses are public and general.

## Visual language

- Palette: warm cream background (`#fff7ed`), orange primary (`#f97316`), green for completion and the main confirm action (`#22c55e`), amber for stars (`#fde68a`).
- Shape: large radii (14-16 px cards, pill buttons and chips), soft offset "bottom shadow" instead of blur.
- Icons: emoji-style category and status icons.
- Progress: horizontal bars everywhere. Orange while in progress, green when complete.
- Language: all UI copy is English. Level labels: Beginner, Intermediate, Advanced.

## Screens

1. **Login:** single "Continue with Google" button.
2. **Student catalog:** two filter rows (level, category), combinable. Cards show icon, title, progress bar or state (New, In progress, Completed), topic count.
3. **Student course page:** course header with overall progress, ordered topic list with per-topic progress bar, states Done / Continue / Locked, and a "finish to earn +3 stars" banner.
4. **Student topic reading:** one column, content blocks (text, key-idea callout), course progress bar with "Topic N of M", Previous and "Mark as complete".
5. **Star reward moment:** full celebration screen on course completion (stars earned, running total, progress to next badge, "Find my next course"). Completing a single topic shows only a small toast ("+1 star").
6. **Creator new course chat:** the creator starts with a short idea (for example "UX design for beginners") and picks level and category. The AI proposes a title and the topic list. Both stay visible above the chat and the creator edits either through chat. Then chat bubbles, an "Updating…" state, and a green "Confirm & generate full course" button. The mockup shown earlier had a fixed title; this step replaces it.
7. **Creator dashboard:** tabs "Creation inbox" (Draft, Generating, Failed with retry) and "My courses" (published, with level, category, student count, unpublish).
8. **Admin users:** search, role filter, per-user role dropdown, enabled/disabled state.
9. **Mobile (375 px):** catalog as one column with horizontally scrolling filter chips, topic reading, and celebration. Bottom navigation: catalog, achievements, profile.

## Decisions taken in the conversation

Stated by the product owner:

- Courses are public; students find them by level and category.
- Creators have a creation inbox and a course list.
- Students see a progress bar per topic and earn stars every so many completed courses.

Proposed by Claude and accepted when the visual design was closed (change any of these before approval):

- Topics unlock sequentially. Free-order reading is the alternative.
- Stars: +1 per completed topic, +3 per completed course. Values are tunable.
- Badges by number of completed courses (e.g. Explorer at 5). Not in the original request.
- A topic is completed with an explicit button, not by scrolling.
- "Confirm & generate" is disabled while the topic list is being updated.
- Admin cannot edit courses.
- The creator picks level and category when starting a course (the AI does not guess them), and can change the AI's title through chat.

## AI generation (product constraint, detailed in the technical design)

- Topic suggestions, topic edits through chat, and the full course content (topics and their text) are generated by an AI model.
- The backend connects to the model through an API key, with two interchangeable providers: **Ollama** and **Gemini**. Which one is used is a configuration choice, not a screen. Neither provider is hard-wired into the product.
- The visual design assumes generation is slow and can fail, which is why the creator flow has "Updating topics…", "Generating", and "Failed with retry" states.
- Decided: the AI suggests the course title. The creator provides a starting idea, not a title (see screen 6).

## Left to the builder

- Final component styling details (exact spacing, type scale, focus and hover states, empty and error states).
- Accessibility: contrast checks on orange-on-cream, keyboard navigation, reduced-motion handling for the celebration.
- Exact badge names, thresholds, and the achievements screen.
- Category list and who manages it (not decided yet; see open questions).

## Open questions for the technical design

- Who defines categories: fixed list, or free text by the creator?
- Can a creator edit a published course, and what happens to students' progress if topics change?
- Does regeneration after a "Failed" status cost the creator anything (rate limits)?
