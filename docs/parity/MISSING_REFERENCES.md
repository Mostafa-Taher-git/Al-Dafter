# Missing references

Last updated: 2026-12-02 (Batch 1)

## Inventory result

The `/reference` directory (owner's screenshots and files of real Notion Desktop, named by
state) **is not present in this environment**. The path `/reference` does not exist, and a
filesystem-wide search found no directory or file set matching it (searched `/`, `/home`,
`/tmp`, `/code`, `/root`, `/var`; excluded `node_modules`, `.git`, and this repository).

Consequence: every Notion state that can only be learned from those images is listed below
as BLOCKED with the exact image needed. Nothing in this file was guessed or filled from
memory of what Notion "probably" looks like.

States that remain observable from the two permitted sources — public `notion.site` pages
rendered in headless Chromium (source 2) and measurements already recorded in
`NOTION_BENCHMARK.md` (repo doc, measured from live Notion) — are NOT listed here; they are
being captured into `.parity/ref/notion/` and the spec cards.

## States needed for Batch 1 (table and database rows) that are BLOCKED

Each row is skipped until the named reference exists in `/reference`.

| # | Exact state image needed | Why public pages cannot supply it |
|---|---|---|
| B1-01 | Text/number/URL/email/phone cell in edit mode inside a table row (inline input, caret, padding, focus ring) | Published pages are read-only; cells never enter edit mode |
| B1-02 | Status pill cell at rest in a table row (pill size, colours per status option, padding) — editor closed | Read-only pages do render status pills; if capture succeeds on a public page this item is dropped. Kept only for the editable-app styling variant (hover/active pill) |
| B1-03 | Select pill cell popover open (panel size, radius, shadow, option rows, hover on option, "Type a new option…" field, focus ring) | Editors cannot be opened on published pages |
| B1-04 | Multi-select pill cell popover open (multiple selected pills inside trigger, checkmarks, option creation) | Same |
| B1-05 | Status pill cell popover open (status option groups, colour dots, current selection check) | Same |
| B1-06 | Date cell popover open (calendar panel geometry, month header, Today/Clear footer, selected day, today ring, hover day) | Same |
| B1-07 | Checkbox cell hover and checked/unchecked states in a table row | Published pages render checkbox values but not the app's hover/active chrome; needs desktop image |
| B1-08 | Files & media, Person, Relation cell display and editor states | Not present on the public sample pages found; needs desktop image |
| B1-09 | Column header menu open (Edit property / Sort by / Filter by / Insert left·right / Hide / Duplicate / Delete — exact items, icons, panel width, radius, shadow, hover) | Clicking property headers on published pages does not open the menu (read-only) |
| B1-10 | Property type picker panel open (400 × 706.8125 px per benchmark; full item grid, search row, hover, scroll) | Only reachable through the header menu in the editor |
| B1-11 | Column resize in progress (cursor, active guide line colour/width, header highlight while dragging) | Resize not available on published pages; benchmark records only the passive hit area (5 × 36 px, `col-resize`) |
| B1-12 | Footer Calculate menu open (menu items: Count all … Range, hover, width, radius) | Footer may render read-only; the menu only opens in the editor |
| B1-13 | See the exact-state list below — **status: MISSING_REFERENCE** (no public capture possible; `/reference` absent) | Clicking a row on public pages mounts `.notion-peek-renderer` parked at x=1440 that never becomes visible headless; URL and DOM stay unchanged |
| B1-14 | Table row **selected / multi-selected** state (cell selection fill, row selection, selection toolbar over the table) | Selection interactions are editor-only |
| B1-15 | Row drag (six-dot handle on row hover, drop indicator line, cursor while dragging a row) | Drag is editor-only |
| B1-16 | Empty table state as shown in Notion Desktop (empty rows area + Calculate footer at rest + "New" hover) | Needs desktop image or an accessible public empty database (not found yet) |
| B1-17 | Table toolbar popover states that sit over rows: Filter (290 × 295 px), Sort (290 × 258 px) panels open with rule rows | Filter/Sort popovers are editor-only (benchmark records outer sizes only) |

## Not blocked (being captured from permitted sources)

- Table at rest, row hover, row "Open" button, cell hover — public `notion.site` table
  views (source 2). Measured 2026-12-02 on Recipes: row hover produces **no detectable
  row-background change** (pixel-sampled; band luminance equals rest) — the visible
  affordance is the `OPEN` pill at the title cell's right edge (65.3 × 20, bg
  `rgb(32,32,32)`, `aria-label="Open in side peek"`) plus the per-cell Copy button on
  non-title cells. If the owner's `/reference` shows an editor-only row-highlight,
  that variant joins the blocked list.
- Row open from a table: attempted on public pages 2026-12-02 (cell click, OPEN-pill
  click, direct `?p=` URL). The page mounts a transparent `.notion-overlay`
  (fixed 1440×900, z-index 999) and `.notion-peek-renderer` (720×900, absolute,
  `transition: .2s ease`, z-index 109) **but the renderer stays at x=1440 — the panel
  never becomes visible** (`.parity/ref/notion/recipes-peek-{probe,A,B}.png` show the
  table at rest). So the peek OPEN state remains blocked as B1-13; help text states
  Table default = Side peek on the right (trusted for behaviour/order only).

### B1-13 exact states still needed (MISSING_REFERENCE — do not probe public pages further)

Owner decision 2026-12-02: public peek probing is stopped. Each state below needs the
owner's `/reference` images (or an owner-recorded Desktop capture); until then the build
uses help text + `NOTION_BENCHMARK.md` geometry only and REVIEW.md marks the gap:

1. Table row hover in Desktop edit mode, **dark and light**, showing the drag handle, row
   checkbox and OPEN pill.
2. Side peek open, with the page properties area and the top bar (expand, close,
   previous/next).
3. Center peek open.
4. Full-page open of a row.
5. Each cell editor popover: Status, Select, Multi-select, Date, Person, Files, Relation.
6. Column header menu, Add property popover, footer Calculate menu.
  Full-page open — public pages (works).
- Header row geometry (36 px), body row height (37 px), resize hit area, column widths, Calculate footer at rest, pill chip geometry, theme tokens — `NOTION_BENCHMARK.md` measurements + public-page computed styles (source 2).

## What would unblock the table above

Attach the `/reference` image set (or drop the needed state images into `/reference/`
using the state names in the table). Each missing image is one skipped item; no
measurement will be invented to fill the gap.

## B2-1 — Gallery view states with no trustworthy source (2026-12-02)

Public-gallery search failed (no live public notion.site gallery DOM available;
all candidate links dead). Recorded from `/reference`-era benchmark: empty/new card
321×40, r10, pad 9/14/8, ring `rgba(255,255,235,.1) 0 0 0 1px`, settings vocabulary,
gallery → center peek default. Everything else below is blocked on a source:

1. **Gallery grid** — Notion Gallery view with `Card size: Medium`, default
   properties, at 1440×900 **and** 1280×800, dark + light: card width, column
   count, column gap, row gap, page padding. Needed to confirm the REFERENCE
   321 track + gap 16 (currently PROVISIONAL gap).
2. **Card with cover** — cover height/aspect at Medium, body padding, title font
   size/weight, property-row font size, card background + border/ring in **light**
   theme (dark ring is REFERENCE-measured; light colour is not).
3. **Card hover state** — hover ring/shadow/border on a gallery card, dark + light.
4. **Card size options** — exact geometry for Small / Medium / Large (widths,
   cover heights) as rendered at 1440×900.
5. **New-page slot label** — font size confirmed (14px is DERIVED/PROVISIONAL).

How to unblock: `/reference` Desktop screenshots of a Gallery view (edit mode,
dark+light, all three card sizes) or a public gallery page URL whose DOM can be
measured by script at both viewports.

## B3-1 — Modals/peeks states with no trustworthy source (2026-12-03)

Peek/Quick Find/settings numbers come from the `/reference`-era benchmark (implemented
+ tested). The following have **no measurable source** (Desktop-only UI; no public page,
no `/reference` images present):

1. **Confirm dialog geometry** — card width (440 px is PROVISIONAL), padding, radius,
   backdrop opacity (60 % dark is PROVISIONAL; walkthrough shows a dim but the exact
   value is unseeable), button height/radius, pale-danger tint alpha (derived from the
   app `--danger` token + its existing 14 % tint pattern — not a Notion measurement).
   Unblock: `/reference` screenshot of Notion's "Delete this property for everyone…"
   dialog, dark + light.
2. **Board-view default peek mode** — gallery=center (REFERENCE), table/timeline=side
   (REFERENCE); Notion's board card default is unsourced → AL-Dafter keeps its shipped
   side default. Unblock: one `/reference` screenshot of a Notion board card click.
3. **Side peek / Quick Find / Settings reference images for side-by-side compare** —
   geometry is test-asserted from the benchmark; no image exists to compose a compare.
   Unblock: `/reference` screenshots of Side Peek (page open), Quick Find (Ctrl+K),
   Settings shell, dark + light.

## B4-1 — `>` shortcut: help TEXT vs shipped behaviour (2026-12-03)

Current help (writing-and-editing + keyboard-shortcuts, captured today) states
`>` + space = toggle list and `"` + space = quote, consistently on both pages.
AL-Dafter previously implemented `>` = quote (no `/reference` image exists for the
typing moment). Implemented per help TEXT and `editor.spec.ts` updated — flagged so
the owner can re-confirm with one `/reference` screenshot of Notion typing `> `.

## B4-2 — Selection word-count menu (low priority)
RESOLVED (Batch 7): shipped BlockMenu footer + REFERENCE screenshot `image-search/notion-word-count-character-count-select-1.webp` (21notion) confirms the `N words, M characters` format — see specs/text-colors.md §D.

Help says the selection menu shows word/character counts. No reference for exact
placement/format → not implemented; needs one `/reference` screenshot of a
multi-block selection menu.

## B5-1 — No /reference screenshot of Notion's ••• → Appearance & layout panel
RESOLVED (Batch 7): REFERENCE screenshot `image-search/notion-page-menu-appearance-and-layout-s-3.png` (reddit r/Notion) shows the panel rows — ours match (specs/text-colors.md §E).

The customize-help article's figures are lazy-loaded/demo videos; the captured
page's image list contains only nav/decor assets. Batch-5 toggle rows are
therefore TEXT-evidenced only (menu membership from help copy) — no pixel
compare possible. One /reference Desktop screenshot of the open Appearance &
layout panel would enable the compare PNG.

## B5-2 — Unsplash cover search (deliberate, offline)

Help lists an Unsplash tab (online). AL-Dafter is offline-first → Gallery
(bundled) + Upload + Link only. Owner decision if an online provider is wanted.

## B5-3 — Table of contents toggle in Appearance
RESOLVED (Batch 7): ToC is a slash BLOCK in Notion (`image-search/notion-appearance-and-layout-menu-screen-1.png`, notiontour) — AL-Dafter ships `toc`; no Appearance toggle needed.

Listed in help ("font, small text, full width, table of contents, …") but the
article never describes what the toggle shows (floating outline? ToC block is
already shipped as a block) → not implemented; needs /reference behaviour shot.

## B5-4 — Inline comments display styles (Default / Minimal)

Database-page layout module (help TEXT) — database layout customization is not
in AL-Dafter's page menu → not implemented.

## B5-5 — Custom emoji workspace library

Help: upload icon → "Add to workspace Emoji library". Cloud/workspace feature →
OWNER_DECISION (local-only app).

## B5-6 — Foreground text color + ctrl+shift+H (repeat last color) — see B6-Q1

customize doc TEXT: highlight menu "A" dropdown colors text; ctrl+shift+H repeats
the last color. AL-Dafter's format toolbar has Bold/Italic/Underline/Strike/
Highlight/Link only — no foreground color feature at all → shortcut has nothing
to repeat. Exact palette never measured → question B6-Q1 in QUESTIONS.md
(needs one /reference screenshot of the open "A" dropdown).
