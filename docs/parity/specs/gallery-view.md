# Spec card — Gallery view (Batch 2)

Scope: `src/renderer/components/DatabaseView.tsx` gallery block, `src/renderer/styles.css`
gallery rules, `tests/e2e/gallery-parity.spec.ts`. Registry deviations untouched (D8 n/a).

Evidence legend: REFERENCE = `/reference`-era measured value or public-page script
measurement · HELP = official Notion help text (behaviour only, never a number) ·
VISION = video/frame/help image observation (identity + order only, never a number) ·
DERIVED = arithmetic from REFERENCE values (documented) · MISSING = no trustworthy
source; value absent from CSS or left at prior app value and flagged.

## Sources studied (batch-2 scope only)

| Source | Tag | Artefact |
| --- | --- | --- |
| NOTION_BENCHMARK.md gallery line (`/reference`-era) | REFERENCE | `.parity`-era measurement, recorded here + benchmark |
| notion.com/help/galleries (full text) | HELP | `.parity/site/help-galleries/summary.json`, `full.png` |
| Gallery walkthrough YT `RNkpc84wYn8` (386 s) contact sheet + frames | VISION | `.parity/site/help-galleries/yt-sheet.png`, `frames/f80,f95,f205,f300,f330.png` |
| Light public capture of Recipes (unrelated to gallery — rate-limited page has no gallery view) | — | view-tab probe: `view-tabs.json` (Table only) |

Public gallery page search exhausted (no live public gallery DOM found; dead links:
noelledevoe Ex-Task-Database, childish-century-632, dudethatserin App-Seeker) →
gallery geometry beyond the REFERENCE values is MISSING, see MISSING_REFERENCES
entry B2-1.

## Values implemented

| # | Value | Evidence |
| --- | --- | --- |
| 1 | Card width track `minmax(0, 321px)` auto-fill, `justify-content: start`, gap `16px` | 321 REFERENCE (empty card width). Gap 16 = prior app value, PROVISIONAL (frame shows a small constant gap; video not measurable) |
| 2 | Card radius `10px` | REFERENCE (empty card) — card chrome shared by all cards |
| 3 | Card ring dark theme: `box-shadow: 0 0 0 1px rgba(255,255,235,0.1)`, border transparent | REFERENCE (empty-card shadow, dark-theme measurement) |
| 4 | Card ring light theme: `1px solid var(--line)` (`#e6e5e3`) | Style identity VISION (light hairline visible in walkthrough frame); value = app line token, PROVISIONAL — light-theme ring colour has no source (B2-1) |
| 5 | New-page slot: height `40px`, padding `9px 14px 8px`, radius `10px`, same ring, left `＋ New page` | REFERENCE (empty card 321×40, r10, pad 9/14/8, shadow) |
| 6 | New-page label size `14px` | DERIVED: 40 − 9 − 8 = 23px line box → fs 14–16 band; chose 14 (matches table-header fs14 band). PROVISIONAL |
| 7 | Cover height `180px`, `object-fit: cover` | Prior app value; frame ratio≈ 0.57 × card width (≈184 at 321) VISION — 180 retained, PROVISIONAL (B2-1) |
| 8 | Body padding `11px 12px 13px` | Prior app value; frame indent ≈13px VISION-consistent. PROVISIONAL |
| 9 | Card props stacked vertically (column order): `status/select/multiSelect` → pill (`.gallery-badge`), all other types → plain muted row (`.gallery-prop`) | Order + pill/plain split VISION (walkthrough frame) + HELP (Property visibility order). Font sizes = prior values, PROVISIONAL (B2-1) |
| 10 | Row without cover renders no cover area (no plus placeholder) | HELP (Page cover = the image you chose; absence otherwise) + VISION (no such affordance anywhere) |
| 11 | Gallery cards open **center** peek by default; explicit `viewConfig.peekMode` (`side`/`center`/`full`) wins | REFERENCE ("Gallery opens Center peek by default", benchmark). Scope: full-page databases (`onOpenPeek` present) — covered by `gallery-parity.spec.ts`. **Inline (embedded) databases** now open the same center peek over the page — fixed in Batch 3 (separate `peekDetail` state; see specs/peeks-modals.md, QUESTIONS.md B2-Q1 resolved) |
| 12 | Card title + card properties are display-only (click anywhere opens the page) | HELP + VISION (walkthrough: clicks open the page; edits happen in the peek). Board cards untouched |
| 13 | Toolbar / view tabs / filters / New split button | Not in this batch — shared table chrome already delivered in Batch 1 |

## Not implemented (no trustworthy source)

- Card size Small/Medium/Large effect dimensions — settings vocabulary known
  (REFERENCE/HELP) but per-size widths/heights MISSING (B2-1). `cardSize` stays
  stored, not acted on (unchanged from prior app).
- Card hover treatment, cover aspect ratio exact, card typography exact sizes,
  property-row font, dark card background beyond current token — MISSING (B2-1).
- Card drag-rearrange, Fit image / Reposition, Property visibility UI — behaviour
  documented (HELP), UI surface = later batch (settings shell = Batch 3).
