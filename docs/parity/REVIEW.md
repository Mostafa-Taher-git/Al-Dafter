# Batch 1 review — table view (rows, hover, quick actions, header, footer)

Date: 2026-12-02. Build based on `docs/parity/specs/database-table.md` (evidence-tagged).
Compare images: `/out/compare/batch1-table-1440.png`, `/out/compare/batch1-table-1280.png`
(Notion reference left, AL-Dafter right). **Ready for review** — the owner decides match.

## Evidence legend

`DOM` computed style / bounding box by script · `PIXEL` colour sampled by script ·
`TEXT` Notion help wording (behaviour/order only) · `VISION` looked at an image/frame —
never a measurement · `REFERENCE` owner `/reference` image (absent in this environment).
`PUBLIC-PAGE, PROVISIONAL` = measured on read-only notion.site headless; Desktop edit
mode may differ; `/reference` wins on conflict.

## Spec values → evidence → where implemented

| Spec value | Evidence | Implemented in |
|---|---|---|
| header row height 36 px (1 px hairline inside box) | DOM | `.data-table th` height 36 + `border-bottom` (test asserts) |
| header hairline colour `rgba(255,255,243,.082)` dark / `rgba(42,28,0,.07)` light | DOM (both themes) | `border-bottom: 1px solid var(--chip)` (test asserts both) |
| header label 14 px, weight 400, `rgb(173,169,163)` / `rgb(125,122,117)` | DOM | `.data-table th` (font-weight 400) |
| header cursor `text` | DOM | `.data-table th { cursor: text }` |
| header hover = inner-wrapper fill `rgba(255,255,255,.0549)` dark / `rgba(33,27,23,.051)` light, hovered cell only | DOM both themes + PIXEL | existing `.database-property:hover { background: var(--hover) }` (exact token; test asserts) |
| no vertical hairlines in header row | PIXEL | `th { border-right: 0 }` kept |
| data row box height 38 px (37 + 1 px border) | DOM both themes | `.data-table td { height: 38px }` (test asserts) |
| cell hairlines right+bottom `rgba(255,255,243,.082)` / `rgba(42,28,0,.07)` | DOM both themes | `td { border-right/bottom: 1px solid var(--chip) }` (test asserts) |
| **row hover: no background fill** — PUBLIC-PAGE, PROVISIONAL | DOM both themes + PIXEL | nothing added (test asserts transparent); Desktop edit controls = B1-13 list item 1, pending `/reference` |
| cell font 16 px | DOM | `.data-table td { font-size: 16px }` |
| number cells right-aligned, 14 px, right inset 10 px | PIXEL (digit height → 14 px; inset 10) + `NOTION_BENCHMARK` | `.col-number` padding-right 10 + input `text-align: right; font-size: 14px` (test asserts) |
| title cell content inset 10 px, page icon 18 px | PIXEL | `.title-cell { padding-left: 10px }`, `PageIcon size={18}` (test asserts padding) |
| header icon 18×18, inset 7 px, gap 8 px (label at +33) | PIXEL (ink runs) | `.database-property-icon` 18×18, button `padding-left: 7; gap: 8` (test asserts icon box) |
| header type icons: `Aa` text, list multi-select, `Σ` number, `↗` relation | VISION (glyph identity only, from crop `crops-header-icons.png`) + size/insets PIXEL | `COLUMN_TYPE_ICONS` in `database-shared.tsx`; **glyphs for non-verified types (select, status, date, person, checkbox, url, phone, email, button, id, place, created/edited)** follow Notion convention and are flagged here as pending `/reference` — identity only, no measurement involved |
| OPEN pill container 69.3×24, radius 6, bg `rgb(32,32,32)`/white, ring `var(--line)`, inset 5 px right, top 6 px | DOM + PIXEL, both themes — PUBLIC-PAGE, PROVISIONAL | `.row-quick-open` (test asserts box + gap + colours) |
| OPEN face 65.3×20, radius 4, bg `rgb(37,37,37)`/white, **font 14 px** uppercase, color `rgb(173,169,163)`/`rgb(125,122,117)` | PIXEL dark + DOM/PIXEL light; **14 px replaces the earlier VISION-ONLY "10–11 px" claim** | `.row-quick-face` (test asserts size, radius, colour, transform) |
| OPEN `aria-label="Open in side peek"`; click → side peek | DOM (probe) + `TEXT` (help default) | button in title cell; forces `onOpenPeek(pageId, 'side')` (test asserts peek opens with row title) |
| copy container 28×24, radius 6, bg `rgb(32,32,32)`/white, at cell x+4, top 6 px | DOM + PIXEL, both themes — PUBLIC-PAGE, PROVISIONAL | `.row-quick-copy` (test asserts box + offset + colour) |
| copy icon colour `rgb(173,169,163)` dark; light = `rgb(125,122,117)` | PIXEL dark; light is a **theme-analog (muted token), pending `/reference`** | `color: var(--muted)` |
| copy `aria-label="Copy to Clipboard"`, writes cell value to clipboard | DOM (probe) + `TEXT` (help) | button in value cells (test asserts aria + no row navigation) |
| footer row height 36 px, no borders of its own | DOM + PIXEL | `.data-table tfoot td` (test asserts height) |
| footer labels 10 px/15, 500, uppercase, ls 1 px, right inset 11 px, colour `rgb(125,122,117)`/`rgb(161,158,153)`, value `rgb(173,169,163)`/`rgb(125,122,117)` | DOM + PIXEL, both themes | `.calc-label` / `.calc-value` (test asserts all) |
| empty footer cells show no label | DOM (5 labels / 7 columns) | label rendered only when aggregation set (test asserts) |
| Calculate item list & order (Count all … Range) | `TEXT` help (canonical list) | footer `<select>` options (unchanged mechanism; existing test `selectOption`) |
| Calculate **menu chrome** (open) | — | **NOT implemented: B1-12 MISSING_REFERENCE** (list in MISSING_REFERENCES); visible rest-state labels only |
| column header **editor** menu items/order | `TEXT` help — **re-check by script required before implementing** | **NOT implemented: B1-09 MISSING_REFERENCE**; public Filter/Sort-only panel was measured but is not the editor menu |
| column resize hit 5×36, `col-resize`, active blue 200 ms | `NOTION_BENCHMARK` (DOM-era) | existing `.column-resize-handle` (unchanged; existing tests) |
| side/center/full peek geometry (575.5+12; 975×649 @88,72; overlay `.8`) | `NOTION_BENCHMARK` + `TEXT` help | existing peek implementation (existing tests) — **open-state chrome: B1-13 MISSING_REFERENCE** |
| view tab / toolbar / Filter-Sort icons blue | `TEXT`/`VISION` (not this batch) | untouched this batch |
| number column width 100 px (others min 120) | DOM (measured columns) | `columnWidth` clamp `type==='number' ? 100 : 120` |

## VISION-ONLY values — absent from implemented CSS

No measurement, colour, size or timing in the shipped CSS/JSX comes from a vision-only
read. The only VISION-derived inputs that reached the build are **glyph identities**
(header type icons, flagged above) — identities, not measurements. Vision-sourced claims
that earlier drafts carried and that are now **withdrawn or re-measured**:

- OPEN pill font "10–11 px" → withdrawn; re-measured **14 px** (PIXEL + DOM).
- Header hover band "~#202020" → withdrawn; re-measured **`rgba(255,255,255,.0549)`** (DOM).
- "Row hover fill" / full hover affordance set → held as **PUBLIC-PAGE, PROVISIONAL**;
  Desktop edit-mode row hover (drag handle, checkbox, selection) is B1-13 item 1 pending
  `/reference`.
- View-options panel order and Layout-panel contents (§6 of inventory) remain `[VISION]`
  and are **not implemented in this batch**; they must be re-checked by script before
  their build item.

## Blocked states this build does not claim

B1-01…B1-06 (cell editors), B1-07/08 (checkbox/person/files chrome), B1-09/B1-10
(editor header menu, property picker), B1-11 (resize in-progress visuals), B1-12
(Calculate menu open), B1-13 (peek open states + row-hover edit-mode list — exact
states in MISSING_REFERENCES), B1-14 (bulk selection), B1-15 (drag handle).
Existing AL-Dafter behaviours for these (popovers, native select menu) are unchanged and
are not represented as Notion matches.

## Tests & suite

- `tests/e2e/table-parity.spec.ts` — geometry at 1440×900, 1280×800, light theme
  (3 tests). Values above marked "test asserts" are enforced.
- Suite status for this package: see `PACKAGE_STATUS` line appended below after the run.

---

# Batch 2 — gallery view (ready for review)

Compare images (owner decides): `/out/compare/batch2-gallery.png` (light, side-by-side
with the official walkthrough frame — layout-level comparison, different page/data)
and `/out/compare/batch2-gallery-dark.png`. The walkthrough frame is a scaled video
source, so **no number is taken from it** — geometry comes only from the evidence column
below (`docs/parity/specs/gallery-view.md` has the full table).

| # | Implemented value | Evidence |
|---|---|---|
| 1 | Card track `minmax(0, 321px)` auto-fill, gap `16px`, justify start | 321 REFERENCE (`/reference`-era empty-card width); gap 16 = prior app value, PROVISIONAL |
| 2 | Card radius `10px` | REFERENCE |
| 3 | Dark ring `box-shadow 0 0 0 1px rgba(255,255,235,0.1)`, border transparent | REFERENCE (dark measurement) |
| 4 | Light hairline `1px solid #e6e5e3`, no shadow | VISION (style) + prior `--line` token — PROVISIONAL, light ring colour has no source (B2-1) |
| 5 | New-page slot: h `40px`, pad `9px 14px 8px`, r `10px`, same ring, `＋ New page` | REFERENCE (321×40, pad 9/14/8, r10, shadow) |
| 6 | New-page label `14px` | DERIVED (40−9−8 line box) — PROVISIONAL |
| 7 | Cover `180px`, `object-fit: cover` | Prior app value; walkthrough ratio ≈0.57×card width VISION-consistent — PROVISIONAL (B2-1) |
| 8 | Body padding `11px 12px 13px` | Prior app value — PROVISIONAL (B2-1) |
| 9 | Props stacked in column order; status/select/multiSelect → pill, other types → plain muted row | Stacking + pill/plain split VISION (walkthrough) + TEXT (Property visibility order); font sizes prior values |
| 10 | No cover → no cover area (plus-placeholder removed) | TEXT (Page cover = the image you chose) + VISION (affordance absent) |
| 11 | Gallery default open = **center** peek (explicit `peekMode` wins) | REFERENCE (benchmark). Verified on full-page databases (`gallery-parity.spec.ts`). Inline DBs keep full-page open until the Batch 3 peek substrate — QUESTIONS.md B2-Q1 |
| 12 | Card title + props display-only on card | TEXT + VISION (click opens the page; edits happen in the peek) |

VISION-ONLY notes (walkthrough/help images): overall card anatomy (photo top, name
+ props below), 4-column look at wide windows, light hairline style, layout-panel
order. **None of them contribute a number to `styles.css`** — every numeric CSS value
above is REFERENCE/DERIVED/prior-app with its PROVISIONAL flag.

Not implemented (no source): card-size Small/Medium/Large effect geometry, card hover,
cover aspect, card typography sizes, dark card background beyond current token —
all `MISSING_REFERENCES.md` **B2-1** with the exact unblock request.

Tests: `tests/e2e/gallery-parity.spec.ts` (3) — 1440×900 + 1280×800 geometry
(321 track, r10, dark ring, 3/2 columns, 40px slot + padding + fs14, read-only stacked
props, center peek open/Escape) + light hairline. Suite: `npm run verify` EXIT 0 ·
E2E **89/89** `--workers=1` · `security:audit` EXIT 0 (Node 24.23.0).

---

# Batch 3 — modals & peeks (ready for review)

Compare images (owner decides): `/out/compare/batch3-center-peek.png` (Notion walkthrough
t=145 s vs AL-Dafter center peek, light) and `/out/compare/batch3-confirm.png`
(walkthrough t=195 s vs AL-Dafter delete-property confirm, light). Side peek, Quick Find
and Settings have **no reference image** (B3-1) — their geometry is test-asserted from
the `/reference`-era benchmark instead.

| # | Item | Evidence |
|---|---|---|
| 1 | Peek substrate: open page + peeked page coexist (`detail` vs `peekDetail`, per-target handler binding, peek-aware undo/redo refresh) | Behaviour parity (Notion never replaces the page under a peek) — regression-locked by `peek-parity.spec.ts` |
| 2 | Inline DB rows/cards open side/center peek over the page (resolves B2-Q1) | Behaviour + REFERENCE (gallery center default) |
| 3 | Side peek: 50 % split, 12 px resizer, sidebar hidden | REFERENCE (benchmark L460) — asserted |
| 4 | Center peek: 975×649, r12, backdrop `rgba(15,15,15,.8)`, shadow per benchmark | REFERENCE (benchmark L461) — asserted + compare PNG |
| 5 | Confirm dialog copy `Delete this property for everyone on <database>?` | TEXT (walkthrough) |
| 6 | Confirm dialog structure: text centered, stacked full-width buttons, Delete on top with pale danger tint, Cancel below | VISION (walkthrough t=195) — arrangement only; **colours/width/opacity PROVISIONAL (B3-1)** |
| 7 | Quick Find 1006×700 r20, 16 px input, activedescendant | REFERENCE — already asserted in `shell.spec.ts` |
| 8 | Settings shell `min(82vh,720px)` | REFERENCE — asserted at both viewports in `peek-parity.spec.ts` |

VISION-ONLY notes (walkthrough frames): confirm-dialog arrangement/alignment, center
peek "opens over the page" look, layout panel listing `Open pages in → Center peek`.
**No number in `styles.css` comes from a frame** — confirm-dialog numeric values are
flagged PROVISIONAL and listed in MISSING_REFERENCES **B3-1**.

Test updates (documented, not weakened): `database.spec.ts` board-card assertion now
scopes to `.page-peek.side-peek .editor-title` (value unchanged) and additionally
asserts the main page title survives — the old locator encoded the pre-fix behaviour
where a click navigated away from the page.

Suite: `npm run verify` EXIT 0 · E2E **94/94** `--workers=1` · `security:audit` EXIT 0.

---

# Batch 4 — typing & blocks (ready for review)

No compare PNGs: typing is keystroke-evidenced per the Batch-4 method note in
NOTION_BENCHMARK ("AL-Dafter behavior is covered directly by E2E"). Sources:
help/writing-and-editing-basics + help/keyboard-shortcuts captured 2026-12-03
(TEXT; `.parity/site/help-writing`, `.parity/site/help-shortcuts`).

| # | Item | Evidence |
|---|---|---|
| 1 | Line shortcuts: `+`, `a.`/`i.`, `[]` (no inner space), `"`→quote | TEXT (both help pages) |
| 2 | `>` + space → **toggle list** (was: quote — deviation fixed) | TEXT ×2 pages; conflict logged B4-1; `editor.spec.ts` assertion updated (documented test change, not weakened) |
| 3 | Inline `**bold** *italic* \`code\` ~strike~` convert at closing marker | TEXT; `<b>/<i>` tags are Chromium execCommand output |
| 4 | Shift+Enter line break in-block | TEXT |
| 5 | Backspace at paragraph start merges with previous block | Baseline ("works as simply as any word processor") |
| 6 | Esc selects block / clears; Ctrl+A = block → page; Shift+Up/Down expands; arrows move; Backspace deletes selection | TEXT ("Edit and move blocks") — `typing-parity.spec.ts` |
| 7 | Ctrl+Shift+0..8 block kinds (0–8; 9 not implemented) | TEXT (Windows/Linux mapping) |
| 8 | Slash: `/h1..h4` aliases, `/turn` `/color` auto-submenu, `/delete` `/duplicate` actions | TEXT |
| 9 | Paste plain/HTML/image/MIME (unchanged) | Shipped baseline; no help source for markdown-paste → no change (no guess) |
| 10 | Undo/redo, Arabic RTL (unchanged) | Existing tests (`history.test.ts`, `v050` RTL) |

Implementation notes (no numbers from vision anywhere): inline conversion anchors the
caret with a ZWSP that is stripped in `saveBlock` (stored content stays clean);
block-level Delete interception only fires for keyboard block selections so
select-all+Delete keeps deleting text.

Suite on Batch-4 commit: `npm run verify` EXIT 0 · E2E **101/101** `--workers=1` ·
`security:audit` EXIT 0. New: `tests/e2e/typing-parity.spec.ts` (7 tests).
Prerequisite commit `ba8ffc7`: BlockEditor >60KB split (MERGE_NOTES has line ranges).

---

# Batch 5 — page chrome (ready for review)

Sources: customize-and-style-your-content + comments-mentions-and-reminders
(TEXT, captured 2026-12-03). No compare PNG: the help article's own figures are
lazy-loaded demos — captured image list = nav/decor pixels only → menu pixel
compare BLOCKED on a /reference screenshot (MISSING B5-1). Geometry for
icons/covers stays covered by editor.spec (Batch-1 reference measurements).

| # | Item | Evidence |
|---|---|---|
| 1 | Appearance & layout: font / small text / full width (shipped) | TEXT |
| 2 | **Page discussions** switch (NEW, persisted page field `pageDiscussions`) | TEXT — hides `.page-comments` + comment buttons |
| 3 | **Show backlinks** switch (NEW, `showBacklinks`) | TEXT (Customize page → Show backlinks) |
| 4 | Icon picker: Emoji/Icon/Upload tabs, 🔀 shuffle, Remove | TEXT (shipped, verified) |
| 5 | Cover menu: Gallery/Upload/Link + Remove | TEXT (shipped; Unsplash excluded offline → B5-2) |
| 6 | Comments: reply/edit/delete/resolve/reopen + resolved badge | TEXT (shipped) |
| 7 | **ctrl+shift+M** focuses the comment composer; inert when discussions off | TEXT |
| 8 | @page mention = hyperlink + automatic backlink (not a subpage) | TEXT (shipped behaviour) |

Schema: **v8 → v9** (`page_discussions`, `show_backlinks` INTEGER DEFAULT 1 on
pages; DDL + addColumnIfMissing + snapshot upsert + crdt defaults true for
legacy records). Version assertions in `vault.test.ts`/`p2p-vault.test.ts`
updated 8→9 and `local-api` status constant to 9 — required by the migration,
not a behaviour weakening.

Prerequisite commits: `082068d` vault.ts >60KB split (MERGE_NOTES), then this
Batch-5 commit. Suite on Batch-5 commit: `npm run verify` EXIT 0 · E2E
**103/103** `--workers=1` (new `tests/e2e/page-chrome.spec.ts`, 2 tests) ·
`security:audit` EXIT 0.

Not implemented (logged in MISSING_REFERENCES B5-1…B5-6): ToC toggle effect
unknown, inline-comment display styles (database layout), workspace emoji
library (cloud), Unsplash (online), foreground text color + ctrl+shift+H
(styling feature absent — own batch needed).

---

# Batch 6 — sidebar/shell + database views sweep + :emoji (ready for review)

Sources: help/create-a-database (TEXT, captured 2026-12-03) + customize doc
(`:emoji` line) + galleries (Batch 2). No compare PNG: this batch's changes are
behavioural (autocomplete menu has no Notion screenshot — help figures are lazy
demos); database view geometry remains covered by Batch-1/2 reference tests.

| # | Item | Evidence |
|---|---|---|
| 1 | Views: table/board/list/gallery/calendar/timeline; `+` add view; per-view filters/sorts; grouping; row OPEN; property editor; templates | TEXT (create-a-database) — 14 `database.spec.ts` tests already lock this; no gaps found |
| 2 | Sidebar/shell (tree, favorites, trash, Quick Find, settings, RTL, collapse) | Existing shell/v050 suites; no new TEXT-backed gap this batch; D8 strip untouched (owner) |
| 3 | **Inline `:emoji`** — `:name` menu inserts glyph; word boundary so "Note:" never triggers | TEXT (customize: ":fire for 🔥"); new `typing-parity.spec.ts` test verifies `:fire`→🔥, `:clapping`→👏, boundary case |
| 4 | Foreground text color + ctrl+shift+H | TEXT but **no palette reference** → BLOCKED, question B6-Q1 (no VISION-ONLY colours) |
| 5 | Build with AI / template gallery online / person mentions | AI excluded; cloud = OWNER_DECISION (standing rules) |

Not implemented this batch (unchanged, logged): Ctrl+Shift+9, selection word
count (B4-2), ToC toggle (B5-3), inline-comment display styles (B5-4),
workspace emoji library (B5-5), Unsplash (B5-2), paste-markdown (no source).

Suite on Batch-6 commit: `npm run verify` EXIT 0 · E2E **104/104**
`--workers=1` (typing-parity 8) · `security:audit` EXIT 0.

---

# Batch 7 — text colors, ctrl+shift+H, reference-blocked items resolved (ready for review)

User direction: source the missing Notion screenshots from the web (they had
provided access earlier). Four reference gaps closed with saved images + script
measurement (sources and method in `docs/parity/specs/text-colors.md`).

| # | Item | Evidence |
|---|---|---|
| 1 | Text/background color palette (9 hues × light/dark, text+bg) | **REFERENCE image measured by PIL** (`image-search/notion-color-palette-measured.json`; source URL in spec §A) — no VISION-ONLY values |
| 2 | Selection toolbar **A** color panel: Recently used / Text color / Background color, flips when near viewport edge | REFERENCE structure image (selection-toolbar figure) + help TEXT ("A dropdown") |
| 3 | `ctrl+shift+H` repeats last applied color | help TEXT (customize doc) |
| 4 | `<font color="#hex">` persistence: sanitizer allows hex-only `font[color]` | implementation + reload test |
| 5 | Word-count menu footer `N words, M characters` | REFERENCE screenshot (21notion block-word-count) confirms the already-shipped BlockMenu footer (`v050.spec.ts` lock) — B4-2 resolved |
| 6 | Appearance panel rows (font tiles + Small text/Full width/Lock page) match ours | REFERENCE screenshot (reddit crop) — B5-1 resolved; our extra rows are help-TEXT-backed (Batch 5) |
| 7 | Table of contents = slash block ("Show an outline of your page") | REFERENCE screenshot (notiontour) — B5-3 resolved; `toc` block already shipped |

Compare PNG: `out/compare/batch7-colors.png` (reference panel | ours) — ready for
review, not marked verified.

Suite on Batch-7 commit: `npm run verify` EXIT 0 · E2E **106/106**
`--workers=1` (new `tests/e2e/color-parity.spec.ts`, 2 tests) · `security:audit` EXIT 0.
Environment note: a workspace reset during this batch wiped `node_modules`,
Playwright browsers, `out/` — recovered via `npm ci` + `playwright install chromium`
+ Electron reinstall; packages rebuilt from git (see package READMEs).

## Batch 8 — A→Z sweep, Letter A (2026-12-02)

- **Corpus:** all-features page mined → 326 A→Z features (`AZ_AUDIT.md`), classified; page-media conflict documented (null thumbnails, no video → help-page screenshots as reference).
- **Letter A gaps closed (help/account-settings TEXT):**
  1. Appearance **Use system setting** (third option; follows `prefers-color-scheme` live; Ctrl+Shift+L flips to explicit theme) — `settings-snapshot.ts` resolve + App matchMedia effect.
  2. **Start week on Monday** toggle → date picker + database calendar + meetings grids rotate (`calendarDays` startOnMonday param, weekday headers).
  3. **Profile photo** — local upload (asset store, like workspace icon) shown in Settings profile row, settings nav identity, and every comment/preview avatar via `ProfileAvatar`.
- **E2E:** `appearance-week.spec.ts` 3/3 (system theme dark/light emulation; picker Su→Mo with computed first-cell date; photo upload/change/remove + nav avatar).
- **Blocked/questions:** A-Q1 page media, A-Q2 high-contrast palette, A-Q3 time zone, A-Q4 startup restore.
- **AI/external/enterprise features in A** excluded per classification (AZ_AUDIT.md).

## Batch 9 — A→Z sweep, Letter B (2026-12-02)

- **Letter B audit** (15 features, AZ_AUDIT.md): 8 SHIPPED with evidence, 1 external, 4+1 owner questions (B-Q1 charts, B-Q2 buttons), **1 gap closed**.
- **Bulk Editor** per help/tables#bulk-edit-multiple-rows: row checkboxes (hover-reveal, header select-all with indeterminate), selected-row highlight, sticky **bulk-edit bar** (property picker → typed value editor → Apply writes every selected row via databaseRows.update with per-row revision; Clear dismisses). Structure follows the help TEXT; no reference screenshot exists for the menu chrome (geometry logged, not invented).
- Table structure gained a select column: table-parity/database specs retargeted to `.title-cell` / `.footer-calc` / `th:has(.database-property)` selectors (content cells, same geometry assertions).
- **E2E:** bulk-edit.spec 1/1; database+table-parity 18/18 together.
- Help captures: tables, boards, back-up-your-data, block-basics, writing-basics (+ letter-B contact sheet from their ctfassets images).

## Batch 10 — A→Z sweep, Letter C (2026-12-02)

- **Letter C audit** (29 features): 10 shipped/local with evidence, conditional color gap closed, contrast blocked on A-Q2, charts/forms/html owner questions, enterprise/external/ai excluded as tabled in AZ_AUDIT.md.
- **Conditional color** per help/database-properties#conditional-color: toolbar View settings (sliders) → Conditional color list → New color setting (property + rule operator from the Notion-parity filter set + value + 9-swatch page background from the measured Batch-7 palette + Apply to Row/Property in table view + 🗑 delete). Evaluated via `evaluateConditionalColors` (wraps evaluateFilterGroup); applied to table rows/cells, board cards, list rows, calendar events, timeline bars; stored in view config (persists per view; first matching rule wins).
- Toolbar popovers now close on Escape (was click-again only).
- **E2E:** conditional-color.spec 1/1 (row tint, property tint, persistence, delete) — titles-in-input locator pitfall documented (row lookup by data-row-id, not hasText).
- Help captures: database-properties, views-filters-and-sorts, comments-mentions-and-reminders (+ letter-C contact sheet).

## Batch 11 — A→Z sweep, Letter D (2026-12-02)

- **Letter D audit** (27 features): 9 shipped/local, 3 gaps closed, dependencies planned batch 12, D-Q1 formula question, dashboards/automations owner (B-Q1 family), external/enterprise excluded as tabled.
- **Database export to CSV** (help/export-your-content): database More → "Export view as CSV" → `buildViewCsv(columns, rows)` (header + RFC-style quoting) via shared downloadFile; unit-tested (tests/csv-export.test.ts 3/3) + e2e wiring.
- **Duplicate view** (help/views-filters-and-sorts): Add view popover → "Duplicate current view" copies id/name/config, persists, switches to the copy (e2e).
- **Developer Mode** (help/turn-on-developer-mode): Settings → General → toggle (local per-device setting); bottom **developer bar** shows the current page ID with Copy (toast); block actions menu gains **Copy block ID** when on (e2e).
- **Dependencies/sub-items** captured (help/tasks-and-dependencies) — full feature (enable settings, display options, date shifting, avoid weekends) scheduled as batch 12.
- Help captures: export-your-content, tasks-and-dependencies, developer-mode, new-formulas (+ letter-D contact sheet).

## Batch 12 — A→Z sweep, Letter E (emoji reactions) (2026-12-03)

- **Letter E audit** (11 features): 1 gap closed (emoji reactions), 3 shipped earlier (embeds, equation, edit pages), rest excluded/enterprise/external/import as tabled.
- **Emoji reactions** (help/comments-mentions-and-reminders): comment chips (hover → 🙂 → picker → count chips, click toggles, per-user) + inline chips (select text → format toolbar 🙂 → chips below block with selection quote). 12-emoji picker set (Notion's list unpublished — documented).
- **Persistence:** SQLite schema v10 — `comments.reactions` JSON column (fresh CREATE + `addColumnIfMissing`) and block `data.reactions` whitelisted in `normalizeBlockData` (**without it the vault silently stripped the key** — same bug class as batch 10 `appliedColor`); IPC `comments:toggle-reaction` + preload bridge; local-api mirror for web.
- **Fixed along the way:** emoji picker cells overlapped (fixed 34px grid); picker mousedown collapsed the live selection (context captured at panel open + mousedown preventDefault); Reset-7 junk file (name with quotes/backslashes/newline) broke `security:audit` — removed from index and disk.
- **Evidence:** tests/e2e/reactions.spec.ts 2/2; verify 0 (typecheck + 85/85 + build); **E2E 116/116** (--workers=1); security:audit 0. Contact sheet: az-letter-e-help.png (8 help images). Note: /home/user/out was found wiped — batch-12 package rebuilt fresh; earlier batch packages lost to the reset.

## Batch 13 — Sub-items & dependencies (Letter D leftovers) (2026-12-03)

- **Sub-items** (help/sub-items-and-dependencies): More → **Sub-items** popover — Turn on sub-items; **Display options** (Nested in toggle / Flattened list for table-list-timeline; Card property / Flattened list for board-calendar-gallery); **Filter options** (Parents only / Parents and sub-items / Sub-items only — parents-only only on card views, per help); **Advanced settings** (Property: Sub-item | Parent item label parity; Show nesting toggle on title); Turn off sub-items (rows flatten; links kept for re-enable). Row action **Add sub-item** nests the child directly under its parent (depth-first order, indent + collapse toggles); parents-only + active filters show the **sub-item count badge**; deleting a parent **cascade-deletes** descendants and prunes links/edges.
- **Dependencies**: More → **Dependencies** popover — Automatic date shifting radios (*Shift only when dates overlap* / *Shift & maintain time between items* / *Do not automatically shift* — default = first listed) + **Avoid weekends** + Turn on/off. Row action **Add dependency** → picker (blocker list; remove existing). Editing a date cell automatically shifts dependents per mode; weekend landings roll forward (Sat→Mon, Sun→Mon).
- **Storage:** database-level keys in `viewConfig` (`subitems`, `subitemLinks`, `dependencies`, `dependencyEdges`) — preserved across view saves via `topLevelViewConfig()`; pure logic in `src/renderer/components/subitems.ts`.
- **Scope notes / deliberate limits:** row actions render in table/list/board/gallery (calendar/timeline rows open the page only); no row-duplicate action exists in the app → duplicate-cascade N/A; date shifts apply one level per edit (chains shift on the next edit); Advanced "Property" flips the label only (same tree); turn-off keeps links (documented).
- **Evidence:** unit `tests/subitems.test.ts` 12/12; e2e `tests/e2e/dependencies.spec.ts` 3/3 (enable/nest/collapse/advanced/turn-off; filter options + badge; all three shift modes + avoid-weekends weekend roll). Suite: verify 0 (typecheck + **97/97** + build); **E2E 119/119** (`--workers=1`); security:audit 0. Reference: `.parity/site/help-dependencies/full.png`.

## Batch 14 — A→Z sweep, Letter F (2026-12-03)

- **Letter F audit** (16 features): 3 gaps closed (Feed view, Find in page, Freeze columns), 5 shipped earlier (Favorites, Figma/generic embed, File uploads, Full-page database, Full-width pages), AI excluded, Forms family → **F-Q1 OWNER**, Formula family → **D-Q1 restated (open)**, Forms on sites EXTERNAL.
- **Find in page** (help/search#search-in-a-page): cmd/ctrl+F → fixed find bar (input, `N/M` count, Previous/Next, Close/Escape); text-node TreeWalker over `.editor-page` (popovers/toolbars excluded); CSS Custom Highlight API paints matches (`::highlight(al-dafter-find*)` — standard browser-find utility colors, documented as NOT Notion palette); current match scrolled to center.
- **Freeze columns** (help/views-filters-and-sorts#freeze-column): column name → Freeze up to column / Unfreeze column; per-view `frozenUpTo` config; sticky `th/td` with computed left offsets from live column widths; frozen cells keep conditional/row tint.
- **Feed view** (help/feeds): `DatabaseViewType` += `feed` (types, CRDT normalize, vault DATABASE_VIEW_TYPES, MCP zod enums, view menu, VIEW_ICONS/labels); stacked `.feed-card`s (header + visible properties); View settings → **Property visibility** checkboxes (per-view `visibleColumns`). help/feeds page capture failed twice (CF/timeout — not retried; spec sourced from notion.com/help/feeds via web search, recorded).
- **D-Q1 restated:** formula engine scope (Formulas 2.0 language subset, editor UX, rich outputs) — still open; formula cell remains the documented `options[0]` placeholder. **F-Q1 (new):** Forms family (builder/customization/questions/notifications; with C-Q1 conditional logic) = OWNER product area.
- **Evidence:** e2e `tests/e2e/letter-f.spec.ts` 3/3; verify 0 (typecheck + 97/97 + build); **E2E 122/122** (`--workers=1`); security:audit 0. Captures: help-search, help-forms (+ prior help-views, help-formulas). Sheet: az-letter-f-help.png.

## Batch 15 — A→Z sweep, Letter G (2026-12-03)

- **Letter G audit** (7 features): **no code gaps** — Gallery view (gallery-parity.spec, B2) and Generic embed block (editor.spec) already shipped; Google Drive embed = generic embed; Google Docs importer → IMPORT family (Settings → Import supports txt/md/html/csv; .doc/.docx/pdf deferred — same queue as Evernote E8 toward the Z universal importer); Guest ×3 → EXCLUDED (cloud workspace membership — local single-user app).
- **Evidence:** existing specs only; verify 0 (97/97) + E2E 122/122 + audit 0 reconfirmed at package time. Sheet: az-letter-g-help.png (help-galleries capture + video frames).

## Batch 16 — A→Z sweep, Letter H (2026-12-03)

- **Letter H audit** (3 features): Help = SHIPPED (sidebar Help and shortcuts menu, shell.spec); HIPAA = ENTERPRISE; HTML import = SHIPPED — Settings → Import .html/.htm via `htmlToPageBlocks` (code existed; added e2e `settings.spec` "imports HTML files as pages": title + heading + paragraph blocks round-trip).
- **Evidence:** new settings.spec test 1/1; typecheck 0; full verify/E2E/audit at package time (123 E2E expected). Sheet: az-letter-h-help.png (help-shortcuts capture).

## Batch 17 — A→Z sweep, Letter I (2026-12-04)

- **Letter I audit** (11 features): **Image editing** shipped — ••• menu (Crop image / Alt text / Download image) + Mask row (None/Circle/Rounded); crop = drag rect → Save bakes a new asset via canvas (help: hover → ••• → Crop image → drag → Save); Alt text → hover ALT badge (`data-alt`, `img[alt]`); mask = clip-path circle/rounded; align left/center/right + size 50/75/100 toolbar (help Align step). **Notion nests Mask inside the Crop dialog; Al-Dafter exposes it as a menu row — same outcomes, UX difference recorded (not a gap).** **Inbox** shipped-local: page-update toasts also push to a sidebar Inbox popover (filter Unread/Archived/All, mark read/unread, archive + Restore, bulk Archive read, unread badge, Escape, cap 100); chained behind `settingsMutationRef` so it can't race the settings:merge fail-once gate. **Inline comments** shipped: format-Comment + Ctrl+Shift+M capture an anchor `{blockId, text}` → schema v11 `anchor_json` → CSS Custom Highlight `::highlight(al-dafter-comment)` (no spans — BlockEditor innerHTML writeback), click-to-flash jump, ZWSP-hardened anchor matching. Reconfirmed: Icon picker, Inline database, Internal integrations. Notion Agent = EXCLUDED-AI; Integration directory = EXCLUDED; Insert blocks = OWNER (get-started shortcuts e2e'd); Invite/IP = ENTERPRISE.
- **Fix found by e2e:** the editor article's canvas `pointerdown` handler called `preventDefault()` on image-block clicks, which suppresses the compatibility `mousedown` stream — the crop drag (then mouse-based) never received events. Crop now uses pointer events (`pointerdown/pointermove/pointerup`) and `.image-crop-stage` is excluded from the canvas handler.
- **E2E hardening:** comment-anchor test retries select→Comment (any scroll hides the format toolbar via Editor's capture-phase scroll listener) and click→flash (smooth-scroll settle). Full suite 127/127 three consecutive runs.
- **Evidence:** new `tests/e2e/letter-i.spec.ts` 4/4; typecheck 0; vitest 98/98; **E2E 127/127** (`--workers=1`, ×3); security:audit 0. Captures: help-images (10842/9), help-updates (6697/8). Sheet: az-letter-i-help.png.

## Batch 18 — A→Z sweep, Letter J (2026-12-04)

- **Letter J audit** (0 features): the all-features list has no `J` entries (verified against `entries-classified.json` via `name[0]`). Merge step — no Letter J code.
- **Letter I test hardening (found at this batch's green gate):** the comment-anchor e2e flaked ~40% in full runs — root cause = the post-reload session restore racing the tree click and leaving the default blank page open (empty selection → format toolbar never appears; captured via in-test diagnostics). Fix: `openAnchorDemo` guard (re-click until title + paragraph content are on screen) used after both reloads and inside the select→Comment retry. Note discovered while fixing: raw `pages.create` does not push a live tree update — new API-created rows appear only after reload (tests already reload first; live external-create push = future D-series candidate, not a Letter I spec item).
- **Evidence:** suite reconfirmed green at package time (typecheck 0, vitest 98/98, E2E **127/127 ×3 consecutive** with the guard, audit 0).

## Batch 19 — A→Z sweep, Letter K (2026-12-04)

- **Letter K audit (1 feature — Keyboard shortcuts):** full sweep of help/keyboard-shortcuts against the local Electron binding set — table in AZ_AUDIT Letter K. New this batch: ctrl+L copy link, ctrl+K-over-selection link dialog (the old `window.prompt` flow was broken — the sandbox has no prompt polyfill), paste-URL-over-selection → link, ctrl+D duplicate, ctrl+/ block menu, ctrl+enter modify (to-do/toggle/lightbox), ctrl+alt+T toggle-all, ctrl+shift+U up-one-level, ctrl+/- zoom (preload webFrame, runtime-only), space/ctrl+enter image+embed lightbox, shift+click span + alt/cmd+shift edge-toggle block selection, `+` line-start page menu, database peek row walk (ctrl+K/J, Windows help binding, context-gated), help popover shortcut rows extended to 10.
- **Sandbox reset recovery (environment, not code):** this session's sandbox came back wiped — node_modules, xvfb, Electron shared libs, and Node (project requires >=24 for `node:sqlite`) all had to be reinstalled (`npm ci`, `apt-get xvfb + libnss3/gtk set`, Node v24.23.0 to /usr/local, `npx playwright install chromium` for the web OTA specs). Suite verified from scratch after the restore.
- **Two real findings while building Letter K:** (1) Chromium's `Selection` holds a **single range** — `addRange` silently caps at 1, so multi-range mouse selection is impossible; the shipped model is one span range with edge-based shrink/extend toggling (pointerdown snapshot survives the native alt+shift rewrite; middle-of-range removal is a documented no-op). (2) `Enter` creates the next block **asynchronously** — fast `keyboard.type` after Enter races the insert and splits words across blocks; Letter K tests now wait for the block count after every Enter.
- **Evidence:** typecheck 0/0, build 0, vitest **98/98**, E2E **139/139** (127 prior + 12 letter-k), security:audit 0.

## Batch 20 — A→Z sweep, Letter L (2026-12-02)

- **Letter L audit (14 features — Legal hold → Loom embed):** table in AZ_AUDIT Letter L. New this batch: (1) **Library** — sidebar special view listing every non-trashed page with search (Home/Graph/Meetings/`library` all flow through `openSpecial` + `TabKind`); (2) **Locked views** — per-view `locked` flag (persisted through `normalizeViews`), lock toggle in the Add-view popover, lock badge on the tab, Filter/Sort/Group popovers render a “This view is locked.” notice with Unlock, and `updateFilters`/`updateSorts`/`updateConfig` guard with a toast; (3) **Loom embeds** — Web embed recognizes `loom.com/share/…` and renders the real `loom.com/embed/…` iframe inline (other URLs keep the generic preview card). Documentation-only decisions: Legal hold/Login methods/Live collaboration = EXCLUDED (cloud/multi-user/zero-login), Line charts = OWNER (B-Q1), Linked view of data source = OWNER (single-source design), Localization = OWNER (EN UI + AR/RTL content), page Locking/List view/Live data/Link previews = SHIPPED (prior).
- **Suite impact:** the sidebar nav grew to four buttons (Home, Graph, Library, Meetings) — v050’s nav geometry assertion updated (3 → 4, monotonic x check extended). Fresh letter-l spec: 3 tests (library + search, lock/unlock flow, Loom iframe vs generic preview).
- **Evidence:** typecheck 0/0, build 0, vitest **98/98**, E2E **142/142** (139 prior + 3 letter-l), security:audit 0.

## Batch 21 — A→Z sweep, Letter M (2026-12-02)

- **Letter M audit (24 features — Map embed → Multiple calendars):** table in AZ_AUDIT Letter M. New this batch: **Map embeds** (Google Maps search/place/@coords links → `maps.google.com/...&output=embed` iframe) and **Miro embeds** (`miro.com/board/{id}` → `miro.com/app/live-embed/{id}` iframe), both as provider detectors in the Web embed chain (loom → map → miro → video → generic). Decisions: Markdown import/export + shortcuts = SHIPPED prior (Settings import `.md`, `pageToMarkdown` export, typing-parity), local MCP server = SHIPPED-LOCAL (`src/mcp/server.ts`), Mentions/Move page/Media blocks/Multi-block selection = SHIPPED prior/19, EXCLUDED = meeting recording/detection/transcription (offline calendar, AI), Members/MFA (zero-login), EXTERNAL = MCP connections + all four Mobile features, IMPORT = Monday.com importer, OWNER = Map view (tile engine), Mermaid (offline diagram lib), Multi-source databases, Multiple calendars.
- **Evidence:** typecheck 0/0, build 0, vitest **98/98**, E2E **144/144** (142 prior + 2 letter-m), security:audit 0.

## Batch 22 — A→Z sweep, Letter N (2026-12-02)

- **Letter N audit (13 features — Navigation → Number format options):** table in AZ_AUDIT Letter N. New this batch: **Number format options** — Property settings gains a Format select for number properties (Number / Percent / Currency USD); cells render `1234.5%` / `$1,234.5` when idle and switch to the raw numeric input on focus; `DatabaseColumn.format` rides the full column object through `commitProperty` → `updateColumns` → vault (the column sanitizer now round-trips `format`, which was being stripped — found because the first e2e run kept showing the raw value). Decisions: Navigation/Notion Calendar/CLI/Sites = EXTERNAL (Sites header links, services — local MCP server + Meetings calendar are the shipped equivalents), Network control = ENTERPRISE, Notion Agent(s) = EXCLUDED (AI), Notifications/Notification settings/Nested pages = SHIPPED prior, No training on your data = SHIPPED-LOCAL (no cloud pipeline exists), Number charts = OWNER (B-Q1).
- **Evidence:** typecheck 0/0, build 0, vitest **98/98**, E2E **145/145** (144 prior + 1 letter-n), security:audit 0.

## Batch 23 — A→Z sweep, Letter O (2026-12-02)

- **Letter O audit (6 features — OAuth → Owners):** documentation-only batch, table in AZ_AUDIT Letter O. Offline access = SHIPPED-LOCAL (the local vault is the offline copy; no network needed to read or edit), Open page/form/URL = SHIPPED-LOCAL (internal `#page=` links + `openExternal` for http(s)), Open pages in preview mode = SHIPPED prior (side/center peek, full page), EXTERNAL = OAuth for public integrations, ENTERPRISE = Open access + Owners (teamspace policy/ownership).
- **Evidence:** typecheck 0/0, build 0, vitest 98/98, E2E 145/145 (unchanged), security:audit 0.

## Batch 24 — A→Z sweep, Letter P (2026-12-02)

- **Letter P audit (23 features — Page added trigger → Public sharing restrictions):** table in AZ_AUDIT Letter P. New this batch: **Property defaults** (Default value field in Property settings → `addRow` prefills every new row; template cells still win; `default` preserved by the vault sanitizer) and **Property visibility** for table views (Hide property in this view → `view.config.hiddenColumns`, colgroup/header/cells/footer all filter, unhide via View settings → Hidden properties; feed view already shipped `visibleColumns`). SHIPPED prior: covers, export (Markdown/PDF), fonts/layout, icons, links/backlinks, profile, private access. EXCLUDED: analytics (no telemetry by design), verification, participants/presence/permissions (multi-user D), Page added/Property edited triggers (automation AI). ENTERPRISE: page management, permission defaults, public sharing restrictions. EXTERNAL: integrations + publish-to-web. OWNER: presentation mode.
- **Two real bugs caught by the suite:** (1) the new `useMemo` sat after the detail-loaded early return → React error #310 (hook count mismatch) crashed every table — replaced with a plain computation; (2) the tbody cell loop was missed by the first `tableColumns` pass (it maps `(column, columnIndex)`) — footer was filtered but cells were not; the hide test’s cell-count assertion caught it.
- **Evidence:** typecheck 0/0, build 0, vitest **98/98**, E2E **147/147** (145 prior + 2 letter-p), security:audit 0.

## Batch 25 — A→Z sweep, Letter Q (2026-12-02)

- **Letter Q audit (4 features — Quick capture → Quip importer):** documentation-only batch, table in AZ_AUDIT Letter Q. Quick capture = SHIPPED-LOCAL (Ctrl+N new page, Inbox feed, task blocks — no cloud capture inbox), Quick find = SHIPPED prior (Letter K), Quick filters = OWNER (saved one-click filter chips — open design), Quip importer = IMPORT (importer family toward Z).
- **Evidence:** typecheck 0/0, build 0, vitest 98/98, E2E 147/147 (unchanged), security:audit 0.

## Batch 26 — A→Z sweep, Letter R (2026-12-02)

- **Letter R audit (13 features — Recent pages → Row page templates):** table in AZ_AUDIT Letter R. New this batch: **Recent pages** — sidebar “Recents” section (MRU via `localStorage['al-dafter-recents']`, top 5, deduped, trashed pages filtered, click opens; `noteRecent` hooks `openPage`). EXCLUDED = recurring templates + reminders (no background scheduler — automation class), request access (cloud). ENTERPRISE = restricted member, role-based access. EXTERNAL = required questions + response database (Notion Forms product). OWNER = relation + rollup (column types exist; cross-database engine = same single-source call as L6/M23). SHIPPED prior = rich text formatting, row page templates. SHIPPED-LOCAL = remove Notion branding (independent brand by construction).
- **Suite impact:** Recents rows use a dedicated `.recents-row` class — reusing `.page-tree-row` broke strict-mode selectors in letter-k/shell (caught in the full run, fixed, suite green).
- **Evidence:** typecheck 0/0, build 0, vitest **98/98**, E2E **148/148** (147 prior + 1 letter-r), security:audit 0.

## Batch 27 — A→Z sweep, Letter S (2026-12-02)

- **Letter S audit (35 features — SAML SSO → Synced blocks):** largest letter so far — table in AZ_AUDIT Letter S. **No new builds:** SHIPPED prior = sidebar, sidebar sections, slash commands, small text, sub-items, **synced blocks + synced-block updates** (the vault engine — cycle-safe root resolution, reference propagation, detach-on-delete — had unit tests in `tests/vault.test.ts` but no AZ row until now; this batch adds an e2e for the UI flow: convert → Copy reference → edit original propagates). SHIPPED-LOCAL = search filters (Title only/Favorites + provenance chips). ENTERPRISE = SAML, SCIM, seats/billing, compliance, sharing permissions, sidebar edit controls. EXTERNAL = scheduling, SDK, indexing/SEO/analytics/themes (Sites family), shareable forms. EXCLUDED = scheduled trigger, meeting-notes AI search, send email/notification/Slack, session management + share links (zero-login/account model), skill templates, skills, suggested edits, Show confirmation (automation confirm-step). OWNER = sprints, stacked/grouped charts (B-Q1), sub-grouping.
- **Evidence:** typecheck 0/0, build 0, vitest **98/98**, E2E **149/149** (148 prior + 1 letter-s), security:audit 0.

## Batch 28 — A→Z sweep, Letter T (2026-12-02)

- **Letter T audit (19 features — Tabbed view → Typeform embed):** table in AZ_AUDIT Letter T. New this batch: **Typeform embeds** — `form.typeform.com/to/{id}` URLs render as inline iframes in Web embed (provider chain now loom → map → miro → typeform → video → generic). SHIPPED prior: view tabs, table block, TOC, table/timeline views, templates (page + row), turn into, trash/restore. SHIPPED-LOCAL: template gallery (built-in picker), time zone support (device tz). ENTERPRISE = teamspaces. EXTERNAL = template marketplace. EXCLUDED = transcription summary (AI), two-step verification (zero-login). OWNER = tabs block, template buttons, two-way relations (relation engine). IMPORT = Trello importer.
- **Evidence:** typecheck 0/0, build 0, vitest **98/98**, E2E **150/150** (149 prior + 1 letter-t), security:audit 0.

## Batch 29 — A→Z sweep, Letter U (2026-12-02)

- **Letter U audit (1 feature):** documentation-only — User Group = ENTERPRISE (multi-user group/permission directory; D-class). Table in AZ_AUDIT Letter U.
- **Evidence:** typecheck 0/0, vitest 98/98, E2E 150/150 (unchanged), security:audit 0.

## Batch 30 — A→Z sweep, Letter V (2026-12-02)

- **Letter V audit (3 features):** documentation-only — View controls = SHIPPED prior (filters/sorts/group/layout toolbar), Version history = OWNER (revisions exist, snapshot timeline open), Video meeting join = EXTERNAL (meeting providers). Table in AZ_AUDIT Letter V.
- **Evidence:** typecheck 0/0, vitest 98/98, E2E 150/150 (unchanged), security:audit 0.

## Batch 31 — A→Z sweep, Letter W (2026-12-02)

- **Letter W audit (13 features — Web bookmark → Wrap cell content):** documentation-only batch, table in AZ_AUDIT Letter W. SHIPPED prior = workspace settings; SHIPPED-LOCAL = web bookmark (visual cards), wiki (the notebook is the wiki), workspace search (Ctrl+K full-text + filters). ENTERPRISE = workspace directory. EXTERNAL = Web Clipper. EXCLUDED = webhook actions, workers, workspace analytics (no telemetry), workspace switcher (one vault = one workspace). IMPORT = Word importer (importer family). OWNER = workspace export (single-page export ships), wrap cell content (needs cell-render redesign).
- **Evidence:** typecheck 0/0, vitest 98/98, E2E 150/150 (unchanged), security:audit 0.

## Batch 32 — A→Z sweep, Letters X and Y (2026-12-02)

- **Letters X and Y (0 features each):** the classified feature list contains no X or Y entries — recorded as empty sections in AZ_AUDIT. The A→Z sweep continues at Letter Z (ZIP/universal importer).
- **Evidence:** typecheck 0/0, vitest 98/98, E2E 150/150 (unchanged), security:audit 0.

## Batch 33 — A→Z sweep, Letter Z (2026-12-02)

- **Letter Z audit (1 feature — ZIP/universal importer):** the import-family target that Letters C/M/P/Q/R/T queued toward — **SHIPPED (33)**. New: `src/renderer/zip-import.ts` (EOCD scan → central directory → local headers; stored + `DecompressionStream('deflate-raw')`; unsupported methods skipped) + a ZIP branch in `importOne` (page-per-text-file, `__MACOSX`/dotfile/directory skips, 50 MB cap) + Settings import UI (`.zip` in accept list, dropzone copy, ZIP format button). e2e builds a real deflate ZIP in Node (`zlib.deflateRawSync` + hand-rolled headers) and asserts both imported pages render their content.
- **Evidence:** typecheck 0/0, build 0, vitest **98/98**, E2E **151/151** (150 prior + 1 letter-z), security:audit 0.
