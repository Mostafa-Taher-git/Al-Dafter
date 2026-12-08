# CURRENT_TASK.md — User Visual QA Polish Pass B: Full Notion Database Parity (Board, Table, Gallery, View Settings & Property Visibility) + Final Packaging

> **Polish Pass A (`4af32c0`) APPROVED (`PASS` recorded in `docs/qa/QA_REPORT.md`).**
> **This is Polish Pass B — addressing EVERY remaining Notion Database screenshot the user shared (`Board`, `Table`, `Add property`, `Property visibility`, `View settings`, `Gallery`, `View menus`) plus 2 tiny slash-menu polish lines, full E2E verification, fresh packaging into `release/`, and re-seeding `%TEMP%\al-dafter-review`.**
> **Stay strictly on `main` — local commits ONLY (NO new branch, NO `git push`). Report directly back to Lead Architect thread `bbf5d9f7-69cb-4f29-b7c0-c32a1e50b553` via `t3_thread_send` when complete!**

## 0. Hard Rules & Guardrails
- **Git Rule:** Local commits on **`main`** ONLY. NO new branch, NO `git push`.
- **Exclusions:** ZERO AI features (NEVER add `AI Autofill`, `Summarize`, `Translate`, `Ask AI` in Add Property, View Settings, or anywhere!), ZERO auth/accounts, ZERO cloud/team features, ZERO secrets in Git.
- **Keep all existing engines & invariants intact:** TanStack Table + `@tanstack/react-virtual` + `@dnd-kit` Board/column drag, Radix UI overlays (zero native `<select>`, zero CSS `data-tooltip`), BlockNote + native transparent Whiteboard, 4 non-erasable core views, 40vh cover banner, custom offline sidebar footer, 1px sidebar resizer hairline.
- **No Lint Claim:** There is no lint script in `package.json`.

---

## 1. Quick Slash-Menu Polish from Pass A QA (5-Minute Fix)
In `src/renderer/components/editor/BlockNoteWorkspaceEditor.tsx` & `src/renderer/styles.css`:
1. Add crisp `lucide-react` icons to EVERY custom AL-Dafter slash-menu item (`Callout`, `Toggle`, `Heading 4`, `Whiteboard`, `Equation`, `Bookmark`, `Web embed`, `Table of contents`, `Synced block`, `Breadcrumb`, `Subpage`, `Inline database`, `Inline board`, `2/3/4/5 columns`) so every row aligns cleanly with BlockNote's built-in items!
2. Fix `.bn-suggestion-menu-item` row spacing (`height: auto; min-height: 40px; padding: 6px 8px;`) and subtitle clipping (`white-space: nowrap; overflow: hidden; text-overflow: ellipsis;` or clean `line-height: 1.35`) so 2-line descriptions like `"Code block with syntax highlighting"` never touch or overlap the item below (`Divider`)!

---

## 2. Board View — Full Notion Parity (Per User Screenshots 1, 5, 6, 7, 8)

### 2.1 Per-Column Color Picker & Full Board Column `•••` Menu (User Screenshot 1)
- In `DatabaseBoardView.tsx`, upgrade the Board column `•••` Radix popover menu to match Notion:
  - Top actions:
    - `Add card` / `New page`
    - `Edit groups` (opens Group/View settings)
    - `Hide aggregation` / `Show aggregation` (toggles showing/hiding the `.board-count` badge, persisted in `viewConfig.hideBoardCount`)
    - `Hide group` (hides this column key in `viewConfig.hiddenGroups: string[]`, with a subtle `Hidden groups (N)` chip at the right end of the board so hidden groups can be unhidden in 1 click!)
    - `Sort by name`
    - `Move to Trash` / `Delete group option` (when the group is a configured option on the select/status column, removes the option or deletes cards safely)
  - Separator + **`Colors`** section listing all **10 Notion colors** with colored square swatches and a `✓` checkmark on the active color:
    - `Default`, `Gray`, `Brown`, `Orange`, `Yellow`, `Green`, `Blue`, `Purple`, `Pink`, `Red`
  - Persist per-column color overrides in `viewConfig.columnColors: Record<string, string>` (saved to SQLite + Yjs!).
  - When `viewConfig.colorColumns !== false`, each board column dynamically applies the chosen color's Notion palette tokens (subtle tinted container background, subtle 1px tinted container border, colored header pill background/text, matching subtle card tint + 1px tinted card border, and matching tinted `+ New page` button text)! When `Color columns` is toggled OFF in View settings, columns render clean neutral surfaces (`Default`).

### 2.2 Authentic Notion Board Header, Card Hover & Clean Layout (User Screenshots 1, 5, 6, 7)
- **Column Header:** Replace the crude square dot (`.board-status-dot`) with a **Notion colored rounded pill badge** around the column label (e.g. brown `Car`, blue `Entertainment`, red `Food`, yellow `Home`, green `Investment`, green `Money` — clean neutral text for `No <prop>`), followed by the muted count (`1`, `0`), with `•••` and `+` revealed cleanly on column header hover!
- **Board Cards:**
  - Crisp `1px solid` subtle tinted border + `8px` radius + subtle hover background (`border-color` slightly brighter on hover, Notion blue `#2383e2` outline on focus/active).
  - **NEVER show an ugly dark box behind the hovered card title** and **NEVER let the floating hover action pill cover or obscure the card title text!**
  - Match Notion's clean floating card hover pill at top-right: compact **Edit (`✎`) + More (`•••`)** pill (with subtle solid surface + border + shadow; move Delete inside `•••` instead of putting a destructive trash icon right on top of the title; keep side-peek / open / duplicate / copy link / delete inside `•••` AND keep clicking the card body opening the page!). Preserve any existing E2E aria-labels (`Open in side peek`, `Card actions`) cleanly so E2E stays 100% green!

### 2.3 Inline `+ New group` Creator on Board (User Screenshot 8)
- Render a clean **`+ New group`** button to the right of the last board column (when grouped by a `select`/`status` column).
- Clicking `+ New group` reveals a sleek inline input (`placeholder="New group"`) with a blue **`Done ↵`** button (Enter commits, Escape cancels), which appends the new option to the grouping column via `mutateColumns(...)` and persists it immediately to SQLite + Yjs!

---

## 3. Right-Side `View settings` Slide-Out Panel (User Screenshot 1 Right Side)
- Upgrade the Database `View settings` (`SlidersHorizontal` icon / `Edit view` from view tab menu) so it opens a sleek **Notion-style right-side settings panel** (or clean wide Radix popover/drawer that doesn't block viewing the database):
  - Top header with view title + close (`×`) + inline **View name** input (`aria-label="View name"`).
  - **Layout 3-column icon grid** (`Table`, `Board`, `Timeline`, `Calendar`, `List`, `Gallery`, `Feed`) with active blue border highlight.
  - Clean Notion toggles (persisted per view in `viewConfig`):
    - **`Show page icon`** (toggles row icons on/off cleanly across Table/Board/Gallery/List!)
    - **`Wrap all content`** (toggles cell/card text wrapping)
    - **`Color columns`** (for Board view — toggles tinted column backgrounds/borders on/off!)
  - Quick navigation rows:
    - **`Group by >`** (select grouping property)
    - **`Open pages in >`** (`Side peek` / `Center peek` / `Full page` — honored when clicking rows/cards!)
    - **`Card preview >`** (`None` / `Page cover` — for Board & Gallery!)
    - **`Card size >`** (`Small` / `Medium` / `Large` — for Board & Gallery!)
    - **`Property visibility >`** (opens the Property Visibility panel — Section 4.3 below!)
    - **`Conditional color >`** (keeps existing Conditional Color rules accessible and working!)
  - **STRICTLY ZERO AI items anywhere.**

---

## 4. Table View, Add Property (`+`) & Property Visibility Panel (User Screenshots 2, 3, 4)

### 4.1 Crisp Notion Table Visuals (User Screenshot 2)
- **Clean Row Hover Gutter:** Keep row selection checkboxes subtle/hidden at rest and reveal cleanly on row hover (or when any row is selected / checked!). Keep `input[type="checkbox"]` accessible for Playwright bulk-edit tests (`opacity: 0` at rest → `opacity: 1` on `tr:hover, tr:focus-within, tr.is-bulk-selected, .has-bulk-selection`, NEVER `display: none` so keyboard & E2E clicking works seamlessly!).
- **Title Cell Hover `OPEN` Pill:** Style `.row-quick-open` cleanly like Notion's `[◫ OPEN]` compact bordered pill on the right edge of the title cell on row hover (with smooth fade/no overlap).
- **Remove Clunky Permanent Dropdown Chevrons (`▾`) on Cells at Rest:**
  - In `database-cells.tsx` / `styles.css`, hide the `ChevronDown` arrow inside Select/Status cells at rest so pills (`Investment`, `Money`, `Car`, `Home`, `fun`) render cleanly like Notion's colored pill badges — reveal subtle hover state only on cell hover/focus!
  - Right-align `number` column cells cleanly (`text-align: right; font-variant-numeric: tabular-nums;`).
- **Clean Notion Footer Aggregations (`tfoot`):**
  - Hide empty `"Calculate ⌄"` labels at rest (`opacity: 0` at rest → `opacity: 1` on `td.footer-calc:hover, td.footer-calc:focus-within`) so empty columns stay whisper-clean like Notion, while active aggregations stay always visible in clean Notion format (`SUM -$974,040.00`, muted uppercase label + value)!

### 4.2 Notion-Style 2-Column Add Property (`+`) Popover (User Screenshot 3)
- Upgrade `PropertyEditor` (when adding a new property via the table `+` column header button) to match Notion's clean 2-column picker:
  - Top input with property icon + `placeholder="Type property name..."`
  - Clean `Select type` header with search filter + **2-column icon grid**:
    - Column 1: `Text`, `Select`, `Status`, `Checkbox`, `Phone`, `Relation`, `Formula`, `ID`, `Created time`
    - Column 2: `Number`, `Multi-select`, `Date`, `Files & media`, `URL`, `Email`, `Rollup`, `Last edited time`
  - **STRICTLY ZERO AI Autofill / Summarize / Translate rows!**
  - Clicking a type immediately creates/configures the property cleanly (preserving existing `PropertyEditor` edit-existing-column controls: Rename, Type, Options, Default, Freeze up to column, Hide in view, Delete property so all existing E2E tests stay 100% green!).

### 4.3 Property Visibility Panel (`Show or hide properties`, User Screenshot 4)
- Add a dedicated **`Property visibility`** view inside the Database right-side panel (accessible via a `•••` button next to table `+` with tooltip `"Show or hide properties"` AND from `View settings`!):
  - Search input (`placeholder="Search for a property..."`)
  - **`Shown in table`** header + **`Hide all`** action: lists visible columns with `⋮⋮` drag handle, property icon, column name, and clickable **Eye (`👁`)** hide button.
  - **`Hidden in table`** header + **`Show all`** action: lists hidden columns with muted styling and clickable **Eye-off** show button.
  - Persists cleanly via `updateConfig({ hiddenColumns })` and column reordering via `mutateColumns(...)`.

---

## 5. Gallery View & View Tab Menus Polish (User Screenshots 16, 17)
- Polish `.view-tab` pills (rounded pill background on active tab, crisp icon + label, clean hover state), `.view-tab-menu` (`Rename`, `Display as >`, `Edit view`, `Copy link to view`, `Duplicate view`, `Lock view`, `Delete view`), and `.view-menu` (`+ Add a new view` crisp icon grid).
- Polish `.gallery-card` & `.gallery-new-card` borders (`1px solid var(--line)`), subtle hover elevation, clean cover/preview proportion, status dot pill, and non-overlapping floating hover `✎` + `•••` actions.

---

## 6. Final Verification, Re-Seeding & Packaging (ALL Must Pass!)

1. **Unit tests (`npm test`):**
   - Add unit tests in `tests/database-engine.test.ts` covering per-column board color persistence/resolution, hidden groups, and `+ New group` option creation.
   - All unit tests pass (`100%`).
2. **Playwright E2E (`tests/e2e/database-engine.spec.ts` + FULL suite):**
   - Add E2E assertions in `tests/e2e/database-engine.spec.ts` verifying:
     - Changing a Board column's color via the column `•••` → `Colors` menu updates the column tint and persists across reload!
     - Adding a new Board group via `+ New group` → `Done` adds the column and persists across reload!
     - Opening `Property visibility` hides/shows a table column and persists across reload!
     - Table cells show zero always-visible dropdown chevrons at rest and empty `Calculate` footers stay clean at rest!
   - Run the **ENTIRE Playwright E2E suite** (`PLAYWRIGHT_BROWSERS_PATH="D:/playwright-browsers" npx -y node@24 ./node_modules/@playwright/test/cli.js test --workers=1`) — **100% passing, 0 skipped, 0 `console.error`, 0 `pageerror`, 0 UI error banners!**
3. **Full Build, Packaging & Security Gates:**
   - `npm run typecheck` (0 errors)
   - `npm test` (100% pass)
   - `npm run build` (clean)
   - Full Playwright E2E (100% pass)
   - `npm run package:win -- --publish never` (fresh `release/AL-Dafter-Setup-0.9.1.exe` + `release/win-unpacked/AL-Dafter.exe`)
   - `node scripts/packaged-smoke.mjs` (pass)
   - `npm run package:ota` (pass)
   - `npm run security:audit` (pass)
   - `npm audit --audit-level=high` (0 high/critical)
4. **Re-Seed Clean-Slate `%TEMP%\al-dafter-review`** using `scripts/seed-review-vault.mjs --source "%USERPROFILE%\.t3\userdata\providers\antigravity\ac0a3dfd6dddb20962cecff6ee5fe65e19d3923be20e52c5ab52ff877f7e4c32\antigravity-acp\brain\3b8678f2-9277-4c52-b741-2d1a7a7bd9fc\scratch\notion-cdp\workspace-export-full.json" --target "%TEMP%\al-dafter-review"` so the review vault reflects the fresh build!
5. **Local Commit on `main` (NO branch, NO push, clean working tree)** and send your full report directly back to Lead Architect thread `bbf5d9f7-69cb-4f29-b7c0-c32a1e50b553` via `t3_thread_send`!
