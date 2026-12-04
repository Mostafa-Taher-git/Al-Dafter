# Notion Feature Inventory

Purpose: one entry per feature — what was studied, where the evidence lives, how the
feature works step by step, and one worked example. Updated as website study proceeds
letter by letter while batches are built.

- Created: 2026-12-02 (Batch 1/2 website-study pass)
- Scope of this pass: Batch 1 (table & database rows) and Batch 2 (gallery) features.
  Remaining letters/features are studied while later batches are built (see
  `SITE_COVERAGE.md` for the pending list).
- Source trust order (per scope correction): **1) `/reference` (owner's Notion Desktop
  images)** → **2) public `notion.site` rendered pages (exact computed styles)** →
  **3) Notion help articles / marketing videos & tours (behaviour and order)**.
  When sources disagree both are written here, the higher-trust source is followed, and
  the disagreement is flagged. Never-invent rule applies to every measurement.
- All assets are gitignored under `.parity/site/` (Rule 8) and never enter git.
- AI-only features are skipped (D7). Cloud/account features are marked OWNER_DECISION
  with a one-line local-only proposal; not built until confirmed.

Legend for **Worked example** status: `measured` = numbers captured from a live public
page; `planned` = implementation/comparison step still to run; `BLOCKED` = named missing
reference (see `MISSING_REFERENCES.md`).

**Evidence tags** (owner review 2026-12-02) — every behaviour note carries one:
`DOM` = computed style / `getBoundingClientRect` read by script; `PIXEL` = colour sampled
by script from a capture; `TEXT` = Notion help/article wording (behaviour & order only);
`VISION` = I looked at a frame/screenshot (identity/order only — **never** used for any
measurement, colour, size or timing); `REFERENCE` = owner's `/reference` image (none
available yet). Notes tagged `VISION` must be re-checked by script before the matching
feature is implemented; `PUBLIC-PAGE, PROVISIONAL` = measured on a read-only notion.site
page in headless dark theme — Notion Desktop edit mode may add controls (drag handle,
row checkbox, selection) and `/reference` wins on any conflict.

---

## Batch 1 — table & database rows

### 1. Table view (create, structure, view tab)

**Sources**
- https://www.notion.com/help/tables
- https://www.notion.com/help/intro-to-databases
- https://www.notion.com/help/views-filters-and-sorts
- https://www.notion.com/product/all-features (entries: Table view, Calculations,
  Wrap cell content, Database tables, View controls, Open pages in preview mode)
- Marketing video: https://www.youtube.com/watch?v=-izAC1eour4 (embed on /help/tables)
- Public page (exact styles): Recipes DB, see Worked example

**Assets** (`.parity/site/`)
- `help-tables/` — `full.png`, `media/img-*.png` (official screenshots), `summary.json`
- `help-tables/media/yt--izAC1eour4.mp4`, `help-tables/frames/yt--izAC1eour4/fine-0001…0876.jpg`
  (1 frame / 0.5 s), `sheet-01.jpg`, `sheet-02.jpg` (1 frame / 4 s, 6×10)
- `all-features/full.png` + `summary.json` (A–Z entry → help link map)

**How it works**
- Trigger (create): new page → *Get started with* → `•••` → **Table**; or type
  `/Table view` on any page; full-page vs inline (inline expands via `⤢` top-right).
- Add view to existing DB: `+` next to the database/view name → **Table** in the
  dropdown (view-type list: Table, Board, Timeline, Calendar, List, Gallery, Chart).
- Structure: view-tab pill row (grid icon + name) at top-left; `Filter` / `Sort` / `🔍`
  icons at top-right (public pages show them blue-tinted); column header row; data
  rows; footer calculation row (`COUNT`/`SUM`…) [TEXT].
- Each row is a page: click row (or the `OPEN` affordance) opens the row page (see
  §2 Peek). Empty state: placeholder **New page** row under the last row, `+` next to
  the right-most header adds a property, blue **New** button top-right creates a page.
- Row reorder: hover row → `⋮⋮` handle on the **left** appears → drag; column reorder:
  drag the header heading; column resize: drag the header edge (passive hit area
  5 × 36 px, `cursor: col-resize` per `NOTION_BENCHMARK.md`).
- Wrap text: click property header → property menu → **Wrap text**.
- View tab display: click view tab → `Display as` → Icon only / Text only / both
  (per-user, per-view); drag tabs to reorder; overflow `{#} more…`.
- Keyboard (from help/shortcut pages): none table-specific beyond standard
  `Enter` open, `Esc` close (verified against shortcuts article in Batch 4 pass).

**Evidence** — create/view-tab flow: [TEXT] help + [VISION] video order (not used for
measurements); structure/geometry below: [DOM]+[PIXEL] (both viewports; light theme
[DOM] re-measured 2026-12-02); header-menu item order: [DOM] probe; editor-only chrome:
BLOCKED B1-09/B1-10.

**Worked example** — Recipes public DB (measured 2026-12-02, dark, 1440×900):
view tab `Table` pill; header row h=36 (1 px hairline inside the box), cells
transparent, label 14/21 weight 400 `rgb(173,169,163)` (light: `rgb(125,122,117)`);
data row box h=38 (37 content + 1 px border); vertical hairlines
`1px solid rgba(255,255,243,.082)` dark / `rgba(42,28,0,.07)` light between cells; Name column 366 px, Tags 200, numeric 100, last column stretches;
footer row h=36 with `COUNT 2` / `SUM …` labels 10 px uppercase
`letter-spacing:1px` `rgb(125,122,117)` (`cursor: default`). Screenshots:
`.parity/ref/notion/recipes-01-rest.png` … `recipes-09-after-peek-close.png`,
measurements `.parity/ref/notion/recipes2-measured.json`. → AL-Dafter: `planned`
(spec card `docs/parity/specs/` + `DatabaseView.tsx` implementation, compare PNG).

---

### 2. Database rows — hover, Open button, row page (peek)

**Sources**
- https://www.notion.com/help/tables (bulk-edit checkbox, row drag)
- https://www.notion.com/help/views-filters-and-sorts → **Open pages in**
- Marketing video frames: `help-tables/frames/yt--izAC1eour4/sheet-01.jpg` (row → page
  open sequence, ~2:40–3:40), `help-galleries/frames/yt-RNkpc84wYn8/sheet-01.jpg`
- Public page: Recipes DB row hover / row click captures

**Assets**
- `.parity/ref/notion/recipes-02-row-hover.png`, `recipes2-02-row-hover.png`,
  `recipes2-08-peek.png`, `recipes-08-center-peek.png`, `recipes-peek-probe.png`
- `.parity/ref/notion/recipes2-measured.json` → `rowHover`, `peek` sections

**How it works**
- **Row hover (public page, measured) — PUBLIC-PAGE, PROVISIONAL:** no
  row-background change ([DOM] computed `rgba(0,0,0,0)` on row + wrapper, both themes;
  [PIXEL] band equals rest). What appears is the **`OPEN` pill** anchored at the
  **right edge of the title cell**: container **69.3 × 24, radius 6, bg
  `rgb(32,32,32)` dark / `rgb(255,255,255)` light, ring `0 0 0 1px var(--line)`**, inset
  **5 px** from the cell's right edge, top **6 px** in the 38 px row box ([DOM]+[PIXEL]);
  inner face **65.3 × 20, radius 4, bg `rgb(37,37,37)` dark / white light**, label
  **14 px** uppercase `rgb(173,169,163)` dark / `rgb(125,122,117)` light ([PIXEL];
  14 px also [DOM] in light run), `aria-label="Open in side peek"`. Cursor stays
  `text` ([DOM]). *Desktop edit mode may add drag handle / row checkbox /
  selection — `/reference`-only → B1-13 list items 1 and B1-14/B1-15; `/reference`
  wins on conflict.*
- **Cell hover (non-title, measured) — PUBLIC-PAGE, PROVISIONAL:** a
  `quickActionContainer` **28 × 24, bg `rgb(32,32,32)` dark / `rgb(255,255,255)` light,
  radius 6** ([DOM]+[PIXEL]) appears at **cell x + 4**, vertically top 6 px, holding a
  **Copy to Clipboard** button (`aria-label="Copy to Clipboard"`, icon
  `rgb(173,169,163)` dark [PIXEL]; light icon colour theme-analog `rgb(125,122,117)`
  — pending /reference).
- **Row open:** [TEXT] click title cell / `OPEN` pill / row → row page opens (help: default
  for Table layout is **Side peek** — "open pages on the right side of the database,
  the rest of the database view continues to be interactive on the left";
  Gallery/Calendar default = Center peek; Full page also available).
  **Public-page open state could not be captured headless** (verified 2026-12-02:
  the click mounts a transparent `.notion-overlay` (fixed 1440×900, z-index 999) and
  `.notion-peek-renderer` (720×900, absolute, `transition: 0.2s ease`, z-index 109)
  but the renderer stays parked at x=1440 — panel never slides in; later retries hit
  the host rate limit). Final open-state chrome is `/reference`-only → B1-13.
  Known geometry from benchmark: side peek 575.5 px + 12 px separator; center peek
  overlay `rgba(15,15,15,.8)` + modal 975×649 @ 88,72.
- **Row page contents** (official screenshot `help-database-properties/media/img-07.png`
  and video): page icon + title, property list under title (label left, value right —
  chips for Select/Status), `Add a comment`, backlinks chip; body blocks below.
- **Bulk edit (help) [TEXT]:** hover row → **checkbox appears next to it** (left); hover the
  Name header → select-all checkbox; then a menu edits properties for all selected
  rows. Public captures did **not** show a checkbox on hover (only `OPEN`) — editor
  visual is BLOCKED (B1-14).
- Close: `Esc` or the peek close control (`aria-label="Close panel"` exists in DOM).

**Worked example** — Recipes: hover `Smoothie #2` → `OPEN` pill at x 397.7–463
(Name cell ends 470); hover Calories cell → copy icon at cell x+4. Row click → peek
opens (`.notion-peek-renderer` + overlay) → `Esc` returns to table
(`recipes-09-after-peek-close.png` shows restored table). → AL-Dafter: `planned`
(row hover/OPEN per measurements; editor-only checkbox BLOCKED until `/reference`).

---

### 3. Cell editors (pill/popover) by property type

**Sources**
- https://www.notion.com/help/database-properties (value editing per type)
- Marketing video: `help-tables/frames/yt--izAC1eour4/sheet-01.jpg`, `sheet-02.jpg`
  (select option list with colour swatches, person profile popover, date picker)
- Official screenshots: `help-database-properties/media/img-07…10.png` (peek property
  list with Status/Effort chips), `help-intro-databases/media/img-05…09.png`
- Public page: Recipes (Tags multi-select empty, numeric cells, relation chips)

**Assets** — as listed above; measurements `recipes2-measured.json` → `cellHover*`.

**How it works** (trigger → result; menu items in order)
- **Text / Number / URL / Email / Phone:** click cell → inline input in cell (focus
  ring, `2px #2383e2` inset per benchmark) → type → `Enter` commits, `Esc` cancels.
  Numbers right-aligned; format options live in the property menu (currency,
  progress bar etc.).
- **Select / Multi-select:** click cell → popover: existing options as pills
  (colour assigned per option), text field to create ("type + Enter"), click toggles
  (multi: multiple, checkmarks), `•••` beside an option edits name/colour/delete,
  `⋮⋮` reorders. Random colour on create (help).
- **Status:** like select but grouped To-do / In-progress / Complete; option colours
  fixed by group.
- **Date:** click → date picker: month grid, `Today`, `Yesterday` shortcuts, `End date`
  toggle, `Include time`, `Remind`, `Date format & timezone`, `Clear`.
- **Checkbox:** click toggles in place; hover chrome `/reference` (B1-07).
- **Person / Files / Relation / Rollup:** dedicated popovers (person search+Enter;
  file upload/paste/drag; relation page search with `+`; rollup config) — public sample
  lacks some of these → B1-08 BLOCKED for exact editor chrome.
- **Formula:** property menu → Edit formula → formula editor dialog (property-name
  field, expression bar, functions/properties sidebar, Save) — see
  `help-database-properties/media/img-14.png`.
- Empty state: cells show placeholder `Empty` on hover only; editing shows caret.

**Worked example** — Recipes numeric cells: value right-aligned 14 px in cell;
hover shows copy button (§2). Select-pill resting size (20 px h, 4 r, `0 6px` pad,
`rgba(255,255,243,.082)` bg) from `NOTION_BENCHMARK.md`; popover panels BLOCKED
(B1-03…B1-06) until `/reference`. → AL-Dafter: `planned`.

---

### 4. Column header menu, resize, freeze

**Sources**
- https://www.notion.com/help/tables (resize, wrap, drag)
- https://www.notion.com/help/views-filters-and-sorts (**Freeze column**)
- https://www.notion.com/help/database-properties (Insert left/right, edit menu)
- Public page: Recipes header hover/click

**Assets** — `recipes-04-header-hover.png`, `recipes-07-header-menu.png`,
`recipes2-05-header-hover.png`, `recipes2-07-header-menu.png`,
`recipes2-measured.json` → `headerHover`, `headerMenu`.

**How it works**
- Hover header cell ([DOM]+[PIXEL], both themes): the **inner wrapper of the hovered
  cell only** fills with the `--hover` token — dark `rgba(255,255,255,0.0549)`
  (renders `rgb(37,37,37)` over `#191919`), light `rgba(33,27,23,0.051)`; label
  `14/21 weight 400 rgb(173,169,163)` (light `rgb(125,122,117)`); other header cells
  stay transparent; no vertical hairlines in the header row ([PIXEL]).
- Click header → property menu [DOM]. **Public reduced menu (measured):** panel
  **220 × 65** at cell left edge (x 98 vs cell x 104), radius 10; items
  **Filter** (212 × 28), **Sort** (212 × 28), 16 px text `rgb(240,239,237)`, item
  radius 6 — Sort shows a submenu arrow (▸).
- **Editor menu (help) [TEXT] — order re-check by script required before implementing:** Edit property (name, type, wrap…), Sort by, Filter by,
  Insert left / Insert right, Freeze up to column / Unfreeze column, Hide, Duplicate,
  Delete — exact chrome BLOCKED (B1-09) until `/reference`.
- Resize: drag header edge (benchmark [DOM from /reference-era capture]: hit 5×36,
  `margin-inline-start:-3px`, `cursor:col-resize`, active bg 200 ms ease-out blue).
- Reorder: drag heading; or Properties panel `⋮⋮`.

**Worked example** — Recipes: hover `Tags` header → bg lightens, label stays
`rgb(173,169,163)`; click `Name` → 220×65 Filter/Sort panel (`recipes2-07`).
→ AL-Dafter: `planned` (public panel measured; full editor menu BLOCKED B1-09).

---

### 5. Footer Calculate (aggregations)

**Sources**
- https://www.notion.com/help/tables → *Calculations* (full option list)
- Public page: Recipes footer

**Assets** — `recipes-05-calculate-hover.png`, `recipes-06-calculate-menu.png`,
`recipes2-06-calculate-hover.png`, `recipes2-measured.json` → `calcHover`,
`recipes-structure.json` (footer row).

**How it works**
- Footer row (h=36) shows per-column calculate cells (`COUNT 2`, `SUM 752`…) [DOM];
  empty columns show **no** label ([DOM] 5 labels for 7 columns).
- Labels: 10 px/15, weight 500, uppercase, `letter-spacing:1px`, **right-aligned with
  11 px right inset** ([PIXEL]), `rgb(125,122,117)` dark / `rgb(161,158,153)` light
  ([DOM]), value after the label in `rgb(173,169,163)` dark / `rgb(125,122,117)` light
  ([PIXEL]+token), `cursor:default` at rest ([DOM]).
- Trigger (help) [TEXT]: click the **property** → menu → hover **Calculate** → submenu of
  options. Options: `Count all, Count values, Count unique values, Count empty,
  Count not empty, Percent empty, Percent not empty, Earliest date, Latest date,
  Date range` + for Number: `Sum, Average, Median, Min, Max, Range`.
- **Public pages do not open the menu on click (verified)** — the calculate menu is
  editor-only → menu chrome BLOCKED (B1-12) until `/reference`.

**Worked example** — Recipes: `COUNT 2` under Name, `SUM 752/67/93/14` under the four
number columns; hover `SUM` label → no visual change measured (cursor default).
→ AL-Dafter: `planned` (footer + labels measured; open menu BLOCKED).

---

### 6. View settings & "Open pages in" (peek modes)

**Sources**
- https://www.notion.com/help/views-filters-and-sorts
- Official screenshot: `help-intro-databases/media/img-09.png` (**View options** panel)
- https://www.notion.com/help/tables FAQ (side/center/full-page default question)
- Demo tour frames: `.parity/site/tour-roadmaps/tour-*.png` (row → side-peek usage)

**How it works**
- Open: settings/slider icon top-right of the database, or click the view name.
- **View options panel order [VISION — official screenshot; re-check by script/DOM
  before implementing; never used for measurements]:** view name row
  (with ℹ), **Layout ▸**, **Properties (n shown) ▸**, **Filter (n filters) ▸**,
  **Sort ▸**, **Group ▸**, **Automations ▸**, **Load limit ▸**,
  **Customize <db> (Change settings, add new features) ▸**, **Lock database**,
  **Copy link to view**.
- **Layout ▸** contains [VISION — video frames; re-check before implementing]: view type icons (Table/Board/Timeline/Calendar/List/Gallery/
  Chart), `Show vertical lines` toggle, `Wrap all columns` toggle,
  **Open pages in: Side peek / Center peek / Full page**, `Show page icon` toggle.
- Defaults (help) [TEXT]: **Table, Board, List, Timeline → Side peek; Gallery, Calendar →
  Center peek.** Side peek = right side, database stays interactive on the left;
  Center peek = modal over dimmed overlay (benchmark: overlay `rgba(15,15,15,.8)`,
  modal 975×649 at 88,72, bg `#202020`, radius 12, shadow
  `0 0 0 1px #373836, 0 4px 12px -2px rgba(25,25,25,.08)`); Full page = normal shell.
- Property visibility: `👁️` per property (Always show / Show when empty / Expanded /
  Always hide — from `Page view for:` panel screenshot `img-08…10.png`).

**Worked example** — Recipes table: row click opens split peek (see §2, probe
pending final side verification). → AL-Dafter: `planned`.

---

### 7. Filters, sorts, groups, search (view-level)

**Sources**
- https://www.notion.com/help/views-filters-and-sorts
- https://www.notion.com/help/guides/using-advanced-database-filters
- Video frames: `help-views-filters-sorts/frames/yt-Nx114VWepoI/*` (718 fine frames),
  `yt-EWoz404YIeU/*` (443), `vid-00…02` (filter/open_db_page/more_views mp4s),
  `sheet-*.jpg`
- Public page: header `Filter`/`Sort` icons (blue) on Recipes

**How it works**
- Filter: settings → **Filter** → pick property → operator/value rows; optional
  **Save for everyone** checkbox (else personal); **Add advanced filter** →
  AND/OR groups **nested up to 3 levels**; per-filter `•••` → `Add to advanced
  filter` / `Delete filter`.
- Sort: settings → **Sort** → property; multi-sort reordered by `⋮⋮`; `X` removes;
  per-type logic (text A–Z, number numeric, select by manual option order).
- Group: settings → **Group** → property; group header shows value + count; options:
  hide groups `👁️`, sort groups, **Hide empty groups**, **Remove grouping**;
  sub-group second level.
- Search: `🔍` top of database (enabled with ≥3 pages) filters rows live by title +
  property values.
- Public pages: `Filter`/`Sort` icons open reduced panels (captured as
  `recipes-06/07` for header menu; filter/sort panel full chrome = editor, BLOCKED
  family B1-09/B1-12 as applicable).

**Worked example** — Recipes: Filter + Sort icons present (blue), footer SUM reacts to
visible rows in editor. → AL-Dafter: `planned` (Batch 1 scope: column-menu filter/sort
+ footer; full view-settings panel per spec).

---

### 8. Database properties (types & management)

**Sources**
- https://www.notion.com/help/database-properties
- https://www.notion.com/product/all-features (Database properties entry)
- Official screenshots: `help-database-properties/media/img-*.png`

**How it works**
- **21 types:** Text, Number, Select, Status, Multi-select, Date, Formula, Relation,
  Rollup, Person, Files & media, Checkbox, URL, Email, Phone, Created time,
  Created by, Last edited time, Last edited by, Button, ID, Place.
- Create: `Add property` / `+` right of last column / header menu →
  **Insert left / Insert right** → name + type picker (benchmark picker panel
  400 × 706.8 px — chrome BLOCKED B1-10).
- Manage: settings → **Edit properties** (search, New property, per-property edit:
  wrap, duplicate, delete); or click header → menu.
- Property visibility per view: `👁️` (§6).
- Limits: max **500 properties** per database (error toast when exceeded).
- Conditional color: slider icon → View settings → Conditional color → New color
  setting → property + rule + page background; Apply to: entire row or property only
  (table view). Available on Table/Calendar/Timeline/List/Board/Feed.

**Worked example** — Recipes columns: Name (title), Tags (multi-select), Calories/
Protein/Carbs/Fat (number, Σ icon), Ingredients (relation ↗) — 7 properties,
headers `Aa/☰/Σ/↗` type icons. → AL-Dafter: `planned`.

---

### 9. Relation & Rollup properties

**Sources**
- https://www.notion.com/help/relations-and-rollups
- https://www.notion.com/product/all-features (Relation, Rollup, Two-way relations)
- Video: `help-relations-rollups/media/yt-mWQyAkOFA_A.mp4` (201 s),
  `frames/yt-mWQyAkOFA_A/fine-0001…0402.jpg`, `sheet-01.jpg`
- Official screenshots: `help-relations-rollups/media/img-04.png` (Customers ↔ Items),
  `img-06.png` (Academy card)

**How it works**
- Relation cell renders related page titles as chips (with page icon); click opens a
  relation popover: search existing pages, `+` create new related page, remove chip.
- Config (editor): pick source database, allow relations to one/many, show on
  related DB (two-way), reciprocal property name.
- Rollup: pick relation → target property → calculate (count/sum/avg/show original…).
- Public sample: Recipes `Ingredients` column shows page-link chips with file icon —
  click-through opens the related page (captured in row-hover shots).

**Worked example** — Recipes `Ingredients`: chips `Protein Powder, Milk, Spinach,
Banana…` at 14 px with 18 px page icons. → AL-Dafter: `planned` (display measured;
editor config BLOCKED B1-08).

---

### 10. Formula property

**Sources**
- https://www.notion.com/help/formulas
- Official screenshot: `help-database-properties/media/img-14.png` (Edit formula dialog)
- all-features entries: Formula, Formula editor

**How it works**
- Property type Formula → **Edit formula** opens dialog: property name field,
  expression input (syntax-coloured), Insert/property & function sidebar, blue save.
- Formulas read other properties (`prop("Name")` / `Name` shorthand); date/number
  formats configurable.
- Public pages display computed values read-only.

**Worked example** — no formula column on Recipes; AL-Dafter: `planned` (editor dialog
BLOCKED for exact chrome; layout from official screenshot + video frames).

---

### 11. Full-page vs inline databases, lock, database ••• menu

**Sources**
- https://www.notion.com/help/intro-to-databases
- Official screenshots: `help-intro-databases/media/img-08.png` (••• menu),
  `img-04/06/07.png` (Projects DB states)
- https://www.notion.com/help/guides/full-page-vs-inline-databases (linked from
  all-features; captured in this pass's link map)

**How it works**
- Full-page DB: appears as its own sidebar page; inline DB lives inside a page —
  controls/menus **hidden until hover**; expand `⤢`/`⛶` top-right; convert by
  dragging into sidebar (subpage) → `⋮⋮` → *Turn into inline* (and reverse).
- Lock: `•••` → **Lock database** (first item, padlock icon) prevents property/value
  changes; unlock from same place.
- `•••` menu order (from screenshot): **Lock database, Copy link, Duplicate,
  Move to, Delete, Connections, Export, View analytics, Send as email,
  Move to trash**, plus Customize/property items — exact editor chrome partially
  BLOCKED (B1-09 family) until `/reference`.

**Worked example** — Recipes is a full-page DB (title + view tabs + rows).
→ AL-Dafter: `planned`.

---

### 12. Bulk row selection

**Sources** — https://www.notion.com/help/tables (*Bulk edit multiple rows*).

**How it works** — hover row → checkbox appears at row left; header Name hover →
select-all; selection toolbar edits properties for all selected rows; `Esc` clears.
**Public pages did not render the checkbox** (row hover showed only `OPEN`), so the
selection chrome is BLOCKED (B1-14) until `/reference`.

**Worked example** — BLOCKED. → AL-Dafter: `planned` after reference arrives.

---

**Evidence note for §7–§14:** behaviour notes in these entries are [TEXT] (help
articles) + [VISION] (video/contact-sheet order) unless a `recipes*-measured.json`
measurement is cited; [VISION] items are re-checked by script when their build batch
starts. No measurement in this file comes from a vision-only read.

## Batch 2 — gallery

### 13. Gallery view (create, cards, options)

**Sources**
- https://www.notion.com/help/galleries
- https://www.notion.com/help/views-filters-and-sorts (layout defaults)
- https://www.notion.com/product/all-features (Gallery view entry)
- Marketing video: https://www.youtube.com/watch?v=RNkpc84wYn8 (embed on /help/galleries)
- Official screenshots: `help-galleries/media/img-03.png` (Gallery views title),
  `img-05.png` (Charts card), illustrations `img-00…02`

**Assets** (regenerated after the 2026-12-02 22:01 workspace re-clone)
- `help-galleries/` — `full.png` (page capture), `summary.json` (text + media URLs),
  `media.json`, `media/yt-RNkpc84wYn8.mp4.webm` (386 s walkthrough),
  `yt-sheet.png` (1 frame/10 s, 6×7), `frames/f80,f95,f205,f300,f330.png`
  (full-res frames: card anatomy, layout panel, property visibility).

**How it works** (each note evidence-tagged)
- Create: page → `•••` → **Gallery**; or `/Gallery view`; add view: `+` → Gallery. [TEXT]
- Cards grid: each card = page; preview = **Page cover / Page content / Files &
  media property** (Layout → Card preview); **Fit image** on = letterbox, off = crop;
  hover image → **Reposition** drag. [TEXT]
- Card size: Layout → **Card size** (Small / Medium / Large — size thumbnails in the
  options panel). [TEXT + VISION: panel + reflow order in walkthrough]
- Rearrange: drag-and-drop cards (hold, move left/right/up/down). [TEXT]
- Card content: page icon + title under image; properties stacked in
  **Property visibility** order (`👁️` toggle, `⋮⋮` drag order); hide **Name** for
  pure mood-board look. Select/status-type values render as pills, text values as
  plain muted rows. [TEXT for menu behaviour; VISION for pill/plain split + stacking
  — layout identity only, no numbers]
- Cards open **center peek** by default; `Layout → Open pages in` can switch to
  Full page. [REFERENCE: `/reference`-era benchmark "Gallery opens Center peek by
  default"; TEXT for the setting]
- Click anywhere on a card opens the page (title/props on card are display-only). [TEXT/VISION]
- New-page slot: compact 40px bar `＋ New page` with card chrome. [REFERENCE: empty
  card 321×40, r10, pad 9/14/8, ring `rgba(255,255,235,.1)`]
- Card width track 321px fixed (auto-fill), radius 10px, dark-theme 1px ring. [REFERENCE]

**Worked example** — walkthrough sequence (`yt-sheet.png`, `frames/f80…f330.png`):
`People Directory` gallery (cover cards, name + pill location + muted text props) →
click card → `Valentino Rossi` page in center peek → inline property edit →
delete-property confirm dialog → Layout panel (Card preview / Fit image / Card size)
→ property visibility toggles → colour-card grid → filters/sort/group menus.
→ AL-Dafter: **implemented this batch** — `tests/e2e/gallery-parity.spec.ts`
(3 tests, geometry per `specs/gallery-view.md`); compare PNGs
`/out/compare/batch2-gallery{,-dark}.png`. Card-size effect dimensions, hover,
cover ratio, light ring colour remain `BLOCKED` — `MISSING_REFERENCES.md` B2-1
(no live public gallery page exists to measure; see SITE_COVERAGE failed list).

---

### 14. Gallery-specific properties & options (support)

**Sources** — same as §13.

**How it works**
- Card preview can bind any Files & media property (menu lists their names). [TEXT]
- `Properties` menu inside gallery switches shown properties incl. Name. [TEXT]
- Card props render read-only (editors live in the opened page). [TEXT + VISION]

**Worked example** — implemented (§13); pill vs plain-row split covered by
`gallery-parity.spec.ts`.

---

## OWNER_DECISION (studied, not built until confirmed)

| Feature | Studied at | One-line local-only proposal |
|---|---|---|
| Share / invite panel (Can view·comment·edit, Publish) | `help-database-properties/media/img-12.png`, product pages | omit entirely (D7) — keep local export instead |
| Accounts / login / workspaces | product pages footers | not applicable — 100 % local (D6) |
| Teamspaces, permissions, analytics, `View analytics` | `•••` menu screenshot | omit (D7); local read stats could be a PROPOSALS.md item |
| Database automations / buttons property | all-features, View options panel | local scripted actions via PROPOSALS.md only |
| Database sync / synced databases | all-features | never (D6 local-only) |
| Enterprise search / AI features / Notetaker | product-demos tours, all-features | skipped (D7) — tours marked AI-only were not run |
| Notion Calendar / Mail (separate products) | product pages | out of scope; local reminders → PROPOSALS.md |
| Comments & mentions | all-features, help link map | Batch 5 scope; local-only comments proposal in PROPOSALS.md |
| Forms | /product/forms (pending capture) | OWNER_DECISION — local form data → PROPOSALS.md |

---

## Feature → batch map (build order)

- **Batch 1:** §1–§12 (table rows, cells, header, footer, peek, properties, filters).
- **Batch 2:** §13–§14 (gallery).
- **Batch 3:** center peek modal geometry, Quick Find, settings shell, confirm dialogs
  (dialog pattern seen in gallery video delete-confirm).
- **Batch 4:** typing/shortcuts (keyboard-shortcuts help article pending).
- **Batch 5:** page chrome (cover/icon/properties/comments/gutter…).
- **Batch 6:** sidebar+shell polish, board/list/calendar, remaining offline features.

---

## Batch 3 — modals & peeks

### 15. Side/Center peek over an open page (substrate)

**Sources** — NOTION_BENCHMARK.md L460–461 (REFERENCE: 50 %/575.5 split, 12 px
separator, sidebar collapse; center 975×649 @88,72, r12, backdrop `rgba(15,15,15,.8)`);
gallery walkthrough frames `c145/c155/c165.png` (VISION: peek sits over the page,
page behind stays visible); help FAQ "Open pages in" (TEXT).

**How it works** — clicking a table row / board card / gallery card opens the row's
page in the configured peek (default: gallery center, others side) **without
navigating away**: both editors stay mounted, edits in the peek save to the peeked
page only, Escape closes the peek, "Open in full page" navigates. [behaviour, locked
by `peek-parity.spec.ts`]

**Worked example** — implemented (Batch 3): `detail`/`peekDetail` split +
`bindEditorHandlers(target)`. Compare: `/out/compare/batch3-center-peek.png`.

### 16. Delete-property confirm dialog

**Sources** — walkthrough t=195 s frame `c195.png` (VISION arrangement; TEXT copy).

**How it works** — Property settings → Delete property → centered alertdialog:
`Delete this property for everyone on <database name>?`, stacked full-width buttons,
pale-red Delete on top, bordered Cancel below; Cancel/Escape/backdrop-click aborts,
Delete removes the column for everyone. [TEXT copy + VISION arrangement]

**Worked example** — implemented (Batch 3): `ConfirmDialog.tsx`, wired in
`database-filters.tsx`; geometry/colour PROVISIONAL → B3-1. Compare:
`/out/compare/batch3-confirm.png`.

### 17. Quick Find (Ctrl+K) and Settings shell — verified this batch

**Sources** — NOTION_BENCHMARK L508/520/531 + L742 (REFERENCE).

**How it works** — Quick Find: 1006×700 r20 dialog, focused combobox, arrow-key
active-descendant results, Escape closes. Settings: `min(82vh,720px)` modal, locks
background + sidebar resizer, internal scroll. [REFERENCE, asserted in
`shell.spec.ts` / `peek-parity.spec.ts`] → status: no change needed this batch.

### 18. Typing & blocks (Batch 4, 2026-12-03)

**Sources** — help/writing-and-editing-basics + help/keyboard-shortcuts (TEXT,
captured under `.parity/site/help-*`); shipped E2E baseline.

**How it works** — line-start markdown (`* - +`, `1. a. i.`, `[]`, `#`, `>`, `"`,
`---`), inline `**b** *i* \`c\` ~s~` while typing, Enter/Shift+Enter/Backspace-merge/Tab,
Esc/Ctrl+A block selection with Shift+arrows + delete-selection, Ctrl+Shift+0..8,
slash `/h1`, `/turn`, `/color`, `/delete`, `/duplicate`. [behaviour, locked by
`typing-parity.spec.ts` + `editor.spec.ts`]

**Worked example** — implemented; spec card `docs/parity/specs/typing-blocks.md`
(conflicts + not-implemented listed there).

### 19. Page chrome (Batch 5, 2026-12-03)

**Sources** — help/customize-and-style-your-content + help/comments-mentions-and-
reminders (TEXT, captured under `.parity/site/help-customize`, `help-comments`).

**How it works** — ••• → Appearance & layout: font styles, small text, full width,
**Page discussions** (NEW — hides the comments section, persisted), **Show
backlinks** (NEW — hides the backlinks chip, persisted), Lock page. Icons
(emoji/icon/upload tabs, shuffle, remove), covers (gallery/upload/link/remove),
comments (reply/edit/delete/resolve), backlinks chip + popover, subpages via
`/page` (mention ≠ subpage), ctrl+shift+M → comment composer. [behaviour, locked
by `tests/e2e/page-chrome.spec.ts` + existing editor/v050 specs]

**Worked example** — implemented; spec card `docs/parity/specs/page-chrome.md`
(gaps B5-1…B5-6 listed there).

### 20. Batch 6 — sidebar/shell + database views sweep + :emoji (2026-12-03)

**Sources** — help/create-a-database (TEXT, `.parity/site/help-create-db`),
help/customize-and-style-your-content (`:emoji` line), help/galleries (Batch 2).

**How it works**
- **Database views** (board/list/gallery/calendar/timeline + table): create via
  `/database` or `+` next to the view name; per-view filters/sorts/grouping;
  property editor; row → page OPEN (side/center/full); templates. [behaviour,
  14 tests in `tests/e2e/database.spec.ts` + gallery track tests from Batch 2]
- **Sidebar/shell**: tree, favorites, trash, Quick Find, settings, RTL, collapse
  — covered by `shell.spec.ts` + `v050.spec.ts` (no new TEXT-backed gaps found
  this batch; D8 multi-tab strip remains untouched by owner instruction).
- **Inline `:emoji`** (NEW): `:name` autocomplete inserts the glyph
  (`emoji-shortcodes.ts`; help examples `:fire` `:clapping` tested in
  `typing-parity.spec.ts`).
- **Foreground text color + ctrl+shift+H**: BLOCKED on palette reference →
  QUESTIONS B6-Q1 (no guessing).

**Worked example** — implemented; evidence in REVIEW Batch 6.

### 21. Text/background colors + reference resolutions (Batch 7, 2026-12-03)

**Sources** — web REFERENCE screenshots (user-directed): color-schemes figure
(palette, PIL-measured), selection-toolbar color panel figure (structure),
appearance-panel crop, word-count menu, ToC slash entry — URLs and method in
`docs/parity/specs/text-colors.md`; help TEXT (customize doc) for the "A" dropdown
and `ctrl+shift+H`.

**How it works** — selection toolbar **Color (A)** opens a panel with Recently
used / Text color (9 measured hues, theme-aware) / Background color (9 measured);
text → `<font color>`, background → `background-color` spans (sanitizer
allow-lists hex `font[color]`); `ctrl+shift+H` repeats the last color on the
selection. Word-count footer, Appearance rows, ToC block: confirmed by reference
images (previously shipped) — B4-2/B5-1/B5-3/B6-Q1 closed. [behaviour, locked by
`tests/e2e/color-parity.spec.ts` + `v050.spec.ts`]

**Worked example** — implemented; spec card `docs/parity/specs/text-colors.md`.

## §22 — A→Z sweep, Letter A (batch 8)

| # | Feature | Note | Reference | Status |
|---|---------|------|-----------|--------|
| 1 | Account settings — profile photo | Local asset upload → ProfileAvatar everywhere | help/account-settings#change-your-profile-photo | **SHIPPED** (e2e appearance-week) |
| 2 | Account settings — Use system setting | theme `system` + prefers-color-scheme listener; Ctrl+Shift+L → explicit | help/account-settings#customize-appearance-on-desktop | **SHIPPED** (e2e) |
| 3 | Account settings — Start week on Monday | picker/calendar/meetings grids + weekday headers | help/account-settings#start-your-calendar-week-on-monday | **SHIPPED** (e2e) |
| 4 | Account settings — high contrast / time zone / startup | palette missing (A-Q2) / scope (A-Q3/Q4) | help page | BLOCKED/QUESTION |
| 5 | Account settings — cloud account items | email, password, 2FA, passkeys, delete account, sessions, analytics opt-out | help page | EXCLUDED (local-by-design, documented in settings) |
| 6 | Agent*/AI* (24 features in A) | | | EXCLUDED-AI |
| 7 | API / rate limits / webhooks | local API + MCP shipped; cloud API external | | SHIPPED-LOCAL / EXTERNAL |
| 8 | Archive pages | trash + restore | | SHIPPED |
| 9 | Audit log / Automation conditions / Availability / Anonymous responses / Asana importer | enterprise, owner, external, import scopes | | ENTERPRISE/OWNER/EXTERNAL/IMPORT |

Corpus + full per-feature table: `docs/parity/AZ_AUDIT.md` (326 features; B–Z pending per-letter processing).

## §23 — A→Z sweep, Letter B (batch 9)

| # | Feature | Note | Reference | Status |
|---|---------|------|-----------|--------|
| 1 | Bulk Editor | checkbox multi-select + select-all + bulk property bar (text/number/status/select/date/checkbox) | help/tables#bulk-edit-multiple-rows | **SHIPPED** (e2e bulk-edit.spec) |
| 2 | Backlinks / Basic blocks / Block action / Block DnD / Block styling / Board / Breadcrumb | pre-existing | various help pages | SHIPPED (evidence in AZ_AUDIT) |
| 3 | Backups | local backup button (api.backup) | help/back-up-your-data | SHIPPED-LOCAL |
| 4 | Bar charts; Button actions/block/property/trigger | scope questions B-Q1/B-Q2 | help/charts, help/buttons | OWNER |
| 5 | Booking links | separate product | help/availability… | EXTERNAL |

## §24 — A→Z sweep, Letter C (batch 10)

| # | Feature | Note | Reference | Status |
|---|---------|------|-----------|--------|
| 1 | Conditional color | View-settings rules → row/property tint; measured palette; all list views tinted | help/database-properties#conditional-color | **SHIPPED** (e2e conditional-color.spec) |
| 2 | Calculations / Calendar view / Code / Column / Comments+resolution / Copy link to block / CSV import / Custom emoji | pre-existing | various | SHIPPED (AZ_AUDIT evidence) |
| 3 | Contrast support | blocked on palette | help/account-settings | BLOCKED (A-Q2) |
| 4 | Charts ×2, forms logic, Custom HTML block | scope questions B-Q1 / C-Q1 | help/charts, releases | OWNER |
| 5 | Calendar app ×2, domains, connections marketplace, consultants | separate products | | EXTERNAL |
| 6 | Teamspaces ×4, Confluence import, AI ×2 | | | ENTERPRISE/IMPORT/AI |

## §25 — A→Z sweep, Letter D (batch 11)

| # | Feature | Note | Reference | Status |
|---|---------|------|-----------|--------|
| 1 | Database export to CSV | More → Export view as CSV; buildViewCsv unit + e2e wiring | help/export-your-content | **SHIPPED** (csv-export.test + dev-csv e2e) |
| 2 | Duplicate view | Add view → Duplicate current view (config copy, persisted) | help/views-filters-and-sorts | **SHIPPED** (e2e) |
| 3 | Developer Mode | settings toggle + page-ID dev bar + Copy block ID | help/turn-on-developer-mode | **SHIPPED** (e2e) |
| 4 | Dependencies + sub-items | full capture; sizable feature (enable/display/date-shift) | help/tasks-and-dependencies | GAP-PLANNED batch 12 |
| 5 | Define variables (formulas) | engine scope question | help/new-formulas | QUESTION D-Q1 |
| 6 | Dark mode, properties, search, tables, templates, view operators, perf, duplicate page | pre-existing | various | SHIPPED |
| 7 | Dashboards ×2, automations, donut | B-Q1 family | | OWNER |
| 8 | Calendar events, sync, desktop ×2, domains, public pages | separate products | | EXTERNAL |
| 9 | DLP/residency/retention/enrollment | | | ENTERPRISE |

## §26 — A→Z sweep, Letter E (batch 12)

| Feature | Status | Evidence |
|---|---|---|
| Emoji reactions | Implemented | Reactions.tsx, reactions.spec 2/2, schema v10, normalizeBlockData whitelist |
| Email notifications | Out (local-only) | cloud |
| Embeds | Shipped B6 | editor.spec |
| Enterprise key management | Out (enterprise) | |
| Enterprise search | Out (AI/cloud) | |
| Equation block | Shipped B5 | editor.spec |
| Event notifications | External | Notion Calendar |
| Evernote importer | Import | |
| Edit pages | Shipped B9 | Bulk Editor |
| Edit property | Out (AI) | automation action |
| Export restrictions | Out (enterprise) | |

## §27 — Sub-items & dependencies (batch 13)

| Feature | Status | Evidence |
|---|---|---|
| Sub-items | Implemented | subitems.ts, dependencies.spec 3/3 + subitems.test 12/12; display/filter/advanced settings, nesting + badge + cascade delete |
| Dependencies | Implemented | shift modes (overlap/maintain/never) + avoid weekends, row dependency picker, automatic date shifting |

## §28 — A→Z sweep, Letter F (batch 14)

| Feature | Status | Evidence |
|---|---|---|
| Favorites | Shipped | sidebar section, page menu; editor-save/shell specs |
| Feed view | Implemented | feed view type + stacked cards + Property visibility; letter-f.spec 3/3 |
| Figma embed | Shipped (generic embed) | editor.spec |
| File and image chat | Out (AI) | |
| File uploads | Shipped | image/audio/file blocks; editor.spec |
| Find in page | Implemented | Ctrl/Cmd+F bar, count, next/prev, CSS highlights; letter-f.spec |
| Form builder | Owner F-Q1 | help-forms captured |
| Form customization | Owner F-Q1 | |
| Form notifications | Owner F-Q1 | |
| Form questions | Owner F-Q1 | |
| Forms on sites | External + F-Q1 | Notion Sites |
| Formula | Question D-Q1 | placeholder; engine scope open |
| Formula editor | Question D-Q1 | |
| Freeze columns | Implemented | Freeze up to column / Unfreeze; sticky prefix; letter-f.spec |
| Full-page database | Shipped | App database pages |
| Full-width pages | Shipped | appearance switch; editor.spec:197 |

## §29 — A→Z sweep, Letter G (batch 15)

| Feature | Status | Evidence |
|---|---|---|
| Gallery view | Shipped | gallery-parity.spec (B2) |
| Generic embed block | Shipped | editor.spec embed |
| Google Docs importer | Import | Settings → Import family; doc/docx/pdf deferred |
| Google Drive embed | Shipped (generic embed) | editor.spec |
| Guest | Out (cloud) | local single-user |
| Guest invites | Out (cloud) | |
| Guest management controls | Out (cloud) | workspace admin |

## §30 — A→Z sweep, Letter H (batch 16)

| Feature | Status | Evidence |
|---|---|---|
| Help | Shipped | sidebar Help and shortcuts menu; shell.spec:165 |
| HIPAA compliance | Enterprise | |
| HTML import | Shipped | Settings → Import html; settings.spec HTML import test |

## §31 — A→Z sweep, Letter I (batch 17)

| Feature | Status | Evidence |
|---|---|---|
| Icon picker | Shipped | IconPicker.tsx; editor.spec:97 |
| Image editing and captions | Shipped | crop/alt/mask/download + caption; letter-i.spec crop test; schema keeps full asset |
| Inbox | Shipped-local | toast→inbox push (cap 100), filters/archive/restore/badge; letter-i.spec inbox test |
| Inbox management with Notion Agent | Excluded-AI | |
| Inline comments | Shipped | anchor_json schema v11, CSS highlight, click-to-flash; letter-i.spec comment test |
| Inline database | Shipped | `.database-view.is-embedded`; letter-i.spec get-started test |
| Insert blocks | Owner | get-started shortcuts (Templates/Database) e2e'd; automations family = owner |
| Integration directory | Excluded | notion.com/connections = cloud |
| Internal integrations | Shipped-local | API-key connections surface |
| Invite controls | Enterprise | |
| IP address restrictions | Enterprise | |

## §32 — A→Z sweep, Letter J (batch 18)

No features (0 entries begin with **J** in the 326-feature list). Docs-only merge step.

## §33 — A→Z sweep, Letter K (batch 19)

**Keyboard shortcuts** (1 feature, all-features K index 1) — help/keyboard-shortcuts
text implemented as the local Electron binding set; see AZ_AUDIT Letter K for the
item-by-item table (19 new bindings this batch, exclusions: new window, OS emoji
picker, zoom persistence, page-kind 9, destination picker, browser tab strip).

## §34 — A→Z sweep, Letter L (batch 20)

**Legal hold → Loom embed** (14 features, all-features L index 1–14): Library
special view, per-view locking (filters/sorts/config frozen until unlocked), and
Loom share links embedding as inline iframes — new this batch; EXCLUDED =
Legal hold / Login methods / Live collaboration (cloud, admin, multi-user,
zero-login vault); OWNER = Line charts (B-Q1), Linked view of data source
(single-source design), Localization (EN UI, AR/RTL-ready); SHIPPED prior =
Link previews, Link to page block, List view, Live database data, Locking
(page lock). Details: AZ_AUDIT Letter L.

## §35 — A→Z sweep, Letter M (batch 21)

**Map embed → Multiple calendars** (24 features, M index 1–24): Google Maps and
Miro embeds shipped as Web embed providers this batch; Markdown import/export and
shortcuts, media blocks, mentions, move page, and multi-block selection are
SHIPPED prior; local MCP server SHIPPED-LOCAL; EXCLUDED = meeting
recording/detection/transcription, Members, MFA; EXTERNAL = MCP connections +
Mobile apps/push/share/widgets; IMPORT = Monday.com importer; OWNER = Map view,
Mermaid, Multi-source databases, Multiple calendars. Details: AZ_AUDIT Letter M.

## §36 — A→Z sweep, Letter N (batch 22)

**Navigation → Number format options** (13 features, N index 1–13): Number
format options shipped (percent/currency display + raw-edit-on-focus, format
persisted through the vault column sanitizer); SHIPPED prior = Nested pages,
Notifications, Notification settings; SHIPPED-LOCAL = No training on your data;
EXTERNAL = Navigation (Sites header), Notion Calendar, Notion CLI, Notion Sites;
ENTERPRISE = Network control; EXCLUDED = Notion Agent / Agents app; OWNER =
Number charts (B-Q1). Details: AZ_AUDIT Letter N.

## §37 — A→Z sweep, Letter O (batch 23)

**OAuth for public integrations → Owners** (6 features, O index 1–6): all
documentation decisions — SHIPPED-LOCAL = Offline access (local vault) and
Open page/form/URL (internal links + openExternal), SHIPPED prior = preview
modes (side/center peek), EXTERNAL = OAuth integrations, ENTERPRISE = Open
access + Owners. Details: AZ_AUDIT Letter O.

## §38 — A→Z sweep, Letter P (batch 24)

**Page added trigger → Public sharing restrictions** (23 features, P index 1–23):
Property defaults and table Property visibility shipped this batch; SHIPPED
prior = covers, export, fonts/layout, icons, page links/backlinks, profile,
private access; EXCLUDED = analytics, verification, participants, presence,
permissions, automation triggers; ENTERPRISE = page management, permission
defaults, public sharing restrictions; EXTERNAL = integrations + publishing;
OWNER = presentation mode. Details: AZ_AUDIT Letter P.

## §39 — A→Z sweep, Letter Q (batch 25)

**Quick capture → Quip importer** (4 features, Q index 1–4): Quick capture =
SHIPPED-LOCAL (Ctrl+N + Inbox), Quick find = SHIPPED prior, Quick filters =
OWNER (saved filter chips), Quip importer = IMPORT. Details: AZ_AUDIT Letter Q.

## §40 — A→Z sweep, Letter R (batch 26)

**Recent pages → Row page templates** (13 features, R index 1–13): Recent pages
shipped (sidebar MRU, localStorage); SHIPPED prior = rich text formatting, row
page templates; SHIPPED-LOCAL = remove Notion branding; EXCLUDED = recurring
templates, reminders, request access; ENTERPRISE = restricted member,
role-based access; EXTERNAL = required questions, response database (Forms);
OWNER = relation, rollup (need the relation engine). Details: AZ_AUDIT Letter R.

## §41 — A→Z sweep, Letter S (batch 27)

**SAML SSO → Synced blocks** (35 features, S index 1–35): synced blocks +
updates confirmed SHIPPED (vault engine + new e2e), search filters
SHIPPED-LOCAL, sidebar/sections/slash/small-text/sub-items SHIPPED prior;
ENTERPRISE = SAML/SCIM/billing/compliance/sharing/sidebar-admin; EXTERNAL =
scheduling, SDK, Sites family, forms; EXCLUDED = automation triggers/actions,
AI search/skills, session+share links, suggested edits, Show confirmation;
OWNER = sprints, charts (B-Q1), sub-grouping. Details: AZ_AUDIT Letter S.

## §42 — A→Z sweep, Letter T (batch 28)

**Tabbed view → Typeform embed** (19 features, T index 1–19): Typeform embeds
shipped (iframe provider); SHIPPED prior = view tabs, table block, TOC,
table/timeline views, templates, turn into, trash/restore; SHIPPED-LOCAL =
template gallery, device-timezone scheduling; ENTERPRISE = teamspaces;
EXTERNAL = marketplace; EXCLUDED = transcription summary, two-step
verification; OWNER = tabs block, template buttons, two-way relations;
IMPORT = Trello importer. Details: AZ_AUDIT Letter T.

## §43 — A→Z sweep, Letter U (batch 29)

**User Group** (1 feature, U index 1): ENTERPRISE (multi-user permission
groups). Details: AZ_AUDIT Letter U.

## §44 — A→Z sweep, Letter V (batch 30)

**Version history → View controls** (3 features, V index 1–3): View controls =
SHIPPED prior; Version history = OWNER; Video meeting join = EXTERNAL.
Details: AZ_AUDIT Letter V.

## §45 — A→Z sweep, Letter W (batch 31)

**Web bookmark → Wrap cell content** (13 features, W index 1–13): SHIPPED-LOCAL
= web bookmark, wiki, workspace search; SHIPPED prior = workspace settings;
ENTERPRISE = workspace directory; EXTERNAL = Web Clipper; EXCLUDED = webhooks,
workers, analytics, workspace switcher; IMPORT = Word importer; OWNER =
workspace export, wrap cell content. Details: AZ_AUDIT Letter W.

## §46 — A→Z sweep, Letters X and Y (batch 32)

**X (0 features) and Y (0 features):** no classified entries — empty sections
recorded in AZ_AUDIT; the sweep continues at Letter Z.

## §47 — A→Z sweep, Letter Z (batch 33)

**ZIP/universal importer** (1 feature, Z index 1): SHIPPED — renderer-side ZIP
parsing (stored + deflate-raw, no library) feeding the existing Markdown/text
import path; Settings gains `.zip` acceptance and a ZIP format button.
Details: AZ_AUDIT Letter Z.
