# Material Palette and Flat Controls Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restyle every screen with the "Educational Flow" palette and Material 3 flat controls (no 3D bottom shadows on buttons, cards or bars).

**Architecture:** All colours already come from CSS custom properties in `apps/web/src/styles/tokens.css`; the 3D effect is drawn by a few rules. The change is new token values plus those rules, pinned by one new browser check.

**Tech Stack:** CSS custom properties, React (unchanged), Playwright browser checks.

**Spec:** `docs/superpowers/specs/2026-11-30-material-palette-design.md` (approved).

## Global Constraints

- Palette: soft cream `#fffbea` (`--bg`), white `#ffffff` (`--surface`), steel blue `#4c7389` (`--primary`), pastel green `#d2f1e4` (`--track`), `--primary-dark` `#3a5a6c`.
- Values marked "e.g." in the spec's colour table are the builder's call, but every text/background pair that carries meaning keeps ≥ 4.5:1 contrast (WCAG AA); white on filled controls included.
- `--star` (`#fde68a`) and `--danger` (`#dc2626`) stay unchanged.
- `--radius-control: 999px`; `--shadow-button: none`; `--shadow-card` becomes a soft elevation, never a solid `0 3px 0` offset.
- No behaviour, copy, layout or component changes. No new dependencies, fonts or icons. No dark mode.
- Browser checks only with `npm run check:browser` as the whole command from the repo root (outside the Bash sandbox). Unit tests: `npx vitest run apps/web`.
- Commits: `git add` only the task's files; body ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Secondary buttons (`.btn-secondary`) and the confirm button (`.btn--confirm`) also lose their 3D shadow, not only `.btn` — checked on the topic reader's "Mark as complete ✓" and a secondary link.
2. Disabled buttons stay visibly disabled on the new colours (opacity on steel blue) and keep `cursor: not-allowed`.
3. Text on the pastel green (chips, active tabs, "Quiz 4/5" pills, progress labels) stays ≥ 4.5:1 — use `--primary-dark` or `--text`, never white or `--text-faint`, on `--track`.
4. Focus rings remain visible on the cream background (`outline: 3px solid var(--primary)`).
5. The mobile bottom bar keeps a visible separation from content after the 3D top border is removed.

Lines 1 and 4 are pinned by the Task 1 check; lines 2, 3 and 5 by the Task 2 visual pass.

---

### Task 1: Tokens, flat controls and the browser check

**Files:**
- Create: `apps/web/e2e/theme.pw.ts`
- Modify: `apps/web/src/styles/tokens.css`, `apps/web/src/styles/base.css` (`.card`, `.btn`, `.btn:disabled`, `.btn--confirm`, `.btn-secondary`, hover/active rules), `apps/web/src/components/AppShell.css` (top bar `:16`, mobile bottom bar `:94`), `apps/web/src/pages/create/create.css:201`, `apps/web/src/pages/learn/learn.css:464`, and any other rule whose colour reads wrong on the new tokens (found in the visual pass).

**Interfaces:**
- Consumes: `describeAtViewports`, `watchProblems`, `expectNoOverflow` from `e2e/checks.ts`; `mockApi` and learner fixtures from `e2e/fixtures.ts`.

- [ ] **Step 1: Write the failing check** `apps/web/e2e/theme.pw.ts`, inside `describeAtViewports('theme', …)`, on the mocked topic reader (a topic at its last section, so "Mark as complete ✓" shows, with a "← Previous topic" secondary link):
  - `page background is the soft cream`: `getComputedStyle(document.body).backgroundColor === 'rgb(255, 251, 234)'`
  - `primary buttons are flat steel-blue pills`: for the "Mark as complete ✓" button and one `.btn` (primary) on the page: `boxShadow === 'none'`, `borderTopLeftRadius` resolves to at least half the button height (pill), and the `.btn` background is `rgb(76, 115, 137)`
  - `secondary buttons are flat and outlined`: the "← Previous topic" link has `boxShadow === 'none'` and a non-zero border width
  - `cards have no solid 3D offset`: the reader card's `boxShadow` does not match `/0px 3px 0px/`
  - `focus ring stays visible`: after `focus()` on the primary button, `outlineStyle === 'solid'` and `outlineWidth === '3px'`
- [ ] **Step 2:** Run `npm run check:browser` — Expected: the new theme checks FAIL (orange background, 3D shadows), every existing check still passes.
- [ ] **Step 3: Implement** the token values from the spec's table, then remove the 3D rules: `.btn` and `.btn--confirm` use `--shadow-button` (`none`); hover darkens (`--primary-dark`, confirm → `--confirm-dark`) and active darkens slightly more, with no `translateY`; `.btn-secondary` becomes outlined (transparent/surface background, 1px `--border`… or `--primary` border, `--primary` text, no shadow); `.card`, top bar and `create.css:201`/`learn.css:464` use the new `--shadow-card`; the mobile bottom bar uses a soft upward shadow or a 1px `--border` top line instead of `0 -3px 0`.
- [ ] **Step 4:** Run `npm run check:browser` and `npx vitest run apps/web` — Expected: all checks pass (the new theme checks included), all web tests pass.
- [ ] **Step 5: Commit** `feat(web): Educational Flow palette and flat Material controls`.

### Task 2: Visual pass and design note

**Files:**
- Modify: CSS rules found in the pass (only colour/contrast fixes), `docs/superpowers/specs/2026-11-27-visual-design.md` (a "Superseded" note at the top pointing to `2026-11-30-material-palette-design.md` for colours and shadows).

- [ ] **Step 1:** Open every screen in the browser at 1280 and 375 px (login, catalog, course, reader incl. the quiz offer, quiz and results, celebration, achievements, profile, creator workspace, new course, chat, generation, preview, admin users) and list each spot where text or a control reads poorly on the new colours (Review Focus 2, 3, 5).
- [ ] **Step 2:** Fix each listed spot with existing tokens only; measure any changed text/background pair and keep ≥ 4.5:1.
- [ ] **Step 3:** Run `npm run check:browser` and `npx vitest run apps/web` — Expected: all pass.
- [ ] **Step 4: Commit** `style(web): contrast fixes after the palette change` (skip if Step 1 found nothing) and `docs: mark the Playful colours as superseded`.
