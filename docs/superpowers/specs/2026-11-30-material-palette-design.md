# Material palette and flat controls: design

Status: approved by the product owner on 2026-11-30 ("sí, aprobado con las tarjetas"). Small change. It supersedes the colours and the "3D" shadows of style B (Playful) in `2026-11-27-visual-design.md`; layouts, copy and components stay as they are.

## Intent

The product owner wants the app to use the "Educational Flow" palette (https://www.color-hex.com/color-palette/1059929: pastel green `#d2f1e4`, steel blue `#4c7389`, soft cream `#fffbea`, white) and Material Design 3's flat look for controls: no thick bottom "3D" shadow on buttons, and, as agreed, none on cards and bars either.

## Goals

- Every screen uses the palette through the design tokens in `apps/web/src/styles/tokens.css`.
- Buttons follow Material 3: fully rounded (pill), flat, filled primary in steel blue with white text; secondary buttons outlined (thin border, steel-blue text, no fill); hover and press only darken slightly.
- Cards, the top bar and the mobile bottom bar lose the 3D bottom border and get a soft Material-style elevation shadow.
- Text and controls keep at least 4.5:1 contrast (WCAG AA).

## Non-goals

- Rebuilding screens with a Material component library, new layouts, Material icons or the Roboto font.
- Dark mode.
- Changing any behaviour or copy.

## Approaches

- **Chosen: change the tokens and the few rules that draw the 3D shadow.** All colour comes from `tokens.css`; the 3D effect is drawn in `base.css` (`.card`, `.btn`, `.btn--confirm`, `.btn-secondary`), `AppShell.css` (top bar, mobile bottom bar), `create.css:201` and `learn.css:464`. A handful of hard-coded `#fff` stay (white text on filled controls is still right); `base.css:71`'s alert red stays.
- Rejected: adopting a Material 3 component library (or generating a full M3 tonal palette and restyling every component). It redesigns every screen, while the request is the palette and flat buttons.

## Colour mapping (decided)

| Token | Today | New |
|---|---|---|
| `--bg` | `#fff7ed` | `#fffbea` soft cream |
| `--surface` | `#ffffff` | `#ffffff` |
| `--primary` | `#f97316` | `#4c7389` steel blue (white text 5.1:1) |
| `--primary-dark` | `#c2410c` | `#3a5a6c` (hover/pressed, and text on light green) |
| `--track` | `#ffedd5` | `#d2f1e4` pastel green (progress track, chips, active tabs, tonal backgrounds) |
| `--border` | `#fed7aa` | a light blue-grey derived from steel blue, e.g. `#c9d6dd` |
| `--text` | `#1c1917` | a near-black with a blue tint, e.g. `#1b2328` |
| `--text-muted` | `#9a3412` | `#3a5a6c` (≥ 4.5:1 on cream and white) |
| `--text-faint` | `#a8a29e` | a blue-grey, e.g. `#6b7f8a` (used only for hints; keep ≥ 4.5:1 on white if it carries meaning) |
| `--confirm` / `--confirm-dark` | `#22c55e` / `#15803d` | a dark green, e.g. `#2e7d5b` / `#1f5e43` (white text ≥ 4.5:1) |
| `--star` | `#fde68a` | unchanged: stars and badges keep yellow as the rewards accent |
| `--danger` | `#dc2626` | unchanged |
| `--radius-control` | `14px` | `999px` (pill buttons) |
| `--shadow-card` | `0 3px 0 var(--border)` | soft elevation, e.g. `0 1px 2px rgba(27,35,40,.12), 0 1px 3px 1px rgba(27,35,40,.08)` |
| `--shadow-button` | `0 3px 0 var(--primary-dark)` | `none` |

Values written "e.g." are the builder's call within the stated contrast rule.

## Checks

- Unit tests are unaffected (they do not assert colours). Browser checks (`npm run check:browser`) must stay green at 1280 and 375 px, plus one new check that a primary button has no box-shadow and a pill radius, and that the page background is the cream.
- A visual pass of every screen in the browser at both widths.
- `2026-11-27-visual-design.md` gets a note that its colours and 3D shadows are superseded by this document.

## Design patterns

- Forces: colours and elevation vary; components and layouts stay stable.
- Pattern: none — design tokens (CSS custom properties) already centralise the values; changing them is the whole change.
