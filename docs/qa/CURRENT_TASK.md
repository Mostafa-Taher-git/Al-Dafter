# CURRENT_TASK.md — Phase 3: Database Engine Upgrade (`TanStack Table` + `@tanstack/react-virtual` + `dnd-kit`)

> **Phase 2 APPROVED (`PASS` recorded in `docs/qa/QA_REPORT.md` at HEAD `b897fd8`).**
> **This spec is self-contained for a fresh Builder context on `main`.**

## 0. Hard Rules & Guardrails (NEVER Violate)
- **Git Branch Rule:** Stay strictly on **`main`**. Local commits ONLY — **NO new git branch, NO `git push`**.
- **Scope Rule:** Complete **Phase 3 ONLY** (Database Engine Upgrade). Do **NOT** start Phase 4 (`BlockNote` / Whiteboard rewrite / 37-page diff).
- **Strict Exclusions:** ZERO AI features, ZERO auth/accounts, ZERO cloud/team features, ZERO secrets in Git.
- **Locked Intentional Upgrades (NEVER regress):**
  - 4 non-erasable core views (`Home | Graph | Library | Meetings`), all other pages/subpages/database rows cleanly deletable.
  - Cover banner height `clamp(320px, 40vh, 380px)` on desktop (`360px` at 900px viewport).
  - Custom offline sidebar footer cleanly contained inside sidebar; invisible sidebar resize edge (zero blue bar); modals strictly above sidebar.
  - All Phase 2 Radix UI overlays/popovers/dialogs/selects/tooltips remain 100% Radix (zero native `<select>`, zero CSS `data-tooltip`).
  - Transparent freely resizable Whiteboard, Gemini-style collapsed sidebar + peek drawer, fluid page width + working `Full width` toggle, dismissible empty page comment bar.
- **No Lint Claim:** There is no lint script in `package.json`; never claim lint passed.
- **Playwright E2E command (Windows, Node 24):**
  ```powershell
  $env:PLAYWRIGHT_BROWSERS_PATH="D:/playwright-browsers"
  npx -y node@24 ./node_modules/@playwright/test/cli.js test --workers=1
  ```
- **Packaging output:** Build Windows installer directly into `release/` (`npm run package:win -- --publish never`) and verify with `node scripts/packaged-smoke.mjs`. Never create extra `release-*` / `out-*` directories at repo root.

---

## 1. Phase 3 Objectives & Packages

Install the following production dependencies (verify `npm audit --audit-level=high` remains **0 high/critical**):
- `@tanstack/react-table`
- `@tanstack/react-virtual`
- `@dnd-kit/core`
- `@dnd-kit/sortable`
- `@dnd-kit/utilities`

Cleanly modularize the database engine by extracting dedicated views/helpers under `src/renderer/components/database/` (reducing the 2,038-line `DatabaseView.tsx` monolith while preserving every existing contract, Radix menu, and E2E selector):
- `src/renderer/components/database/DatabaseTableView.tsx`
- `src/renderer/components/database/DatabaseBoardView.tsx`
- `src/renderer/components/database/database-dnd.ts` (pure, unit-testable helpers for Board grouping truth, cross-column drop assignment, and within-column card order / column reorder logic)

---

## 2. Detailed Requirements

### 2.1 Table View — Powered by `@tanstack/react-table` + `@tanstack/react-virtual`
Replace the hand-rolled HTML table state/rendering in `DatabaseView.tsx` with a real **`@tanstack/react-table`** instance (`useReactTable`, `getCoreRowModel`, `flexRender`, column sizing, row selection, column visibility, column ordering) paired with **`@tanstack/react-virtual`** (`useVirtualizer`):

1. **Real TanStack Table Column Model & Sizing:**
   - Build `ColumnDef<DatabaseRowRecord>[]` dynamically from `database.columns`, including the selection checkbox column, all visible property columns, and the trailing actions/+ property column.
   - Use TanStack Table's `columnSizing` / `onColumnSizingChange` (`columnResizeMode: 'onChange'`) wired to `api.databases.updateColumns` (persisted width on resize end, plus keyboard `ArrowLeft`/`ArrowRight` on `.column-resize-handle` preserved).
   - Use TanStack Table's `rowSelection` / `onRowSelectionChange` for the existing Bulk Edit bar (`Select all rows`, indeterminate checkbox, per-row selection checkboxes, bulk edit apply/clear).
   - Use TanStack Table's `columnVisibility` synced with `config.hiddenColumns` + `layoutConfig` visibility rules.
   - Support **drag-to-reorder table columns** using `@dnd-kit/core` + `@dnd-kit/sortable` (`horizontalListSortingStrategy`) on table column headers (with an activation distance like `distance: 6` so normal clicks still open `PropertyEditor`), persisting the reordered columns via `mutateColumns(...)` to SQLite + Yjs.
2. **Row Virtualization (`@tanstack/react-virtual`):**
   - Attach `useVirtualizer` to the `.table-scroll` scroll container for flat/grouped table rows (`estimateSize: () => 36`, `overscan: 12`).
   - Render virtualized rows cleanly inside the semantic `<table className="data-table">` using spacer rows (`<tr className="table-virtual-spacer" aria-hidden="true">`) **ONLY when `paddingTop > 0` or `paddingBottom > 0`** (and keep `tbody tr:not(.table-new-row):not(.table-virtual-spacer)` clean; when all rows fit in the viewport/overscan — e.g. small tables — zero spacer rows are emitted so existing `tbody tr:not(.table-new-row)` count assertions stay 100% exact!).
   - Give `.table-scroll` a sensible bounded max-height when row count is large (e.g. `rows.length > 40`, `max-height: 70vh; overflow-y: auto;`) with **sticky `thead`** (`position: sticky; top: 0; z-index: 2; background: var(--bg);`) so large databases (100–500+ rows) smoothly virtualize and scroll at 60fps without bloating the DOM, while keeping small embedded tables naturally auto-sized with zero awkward scrollbars!
3. **Preserve 100% of Existing Table Features & Selectors:**
   - Exact CSS classes & DOM contract: `.data-table`, `th` (`height: 36px`, light-mode `background-color: rgb(255, 255, 255)`), `tbody tr[data-row-id]`, `data-parent-id`, `.is-subitem`, `.is-bulk-selected`, `td[data-column-id]`, `td.title-cell`, `.column-resize-handle`, `.table-new-row`, `tfoot` aggregations (`Aggregate <Col>`), frozen columns (`is-frozen` + sticky `left`), conditional row/cell colors, nested sub-item toggle & indentation, row quick actions (`Open` side peek + `Copy to Clipboard`), keyboard grid arrow navigation, and `PropertyEditor` Radix popover.

### 2.2 Board View — Powered by `@dnd-kit/core` + `@dnd-kit/sortable`
Replace all raw HTML5 `draggable` / `onDragStart` / `onDragOver` / `onDrop` / `draggedRowId` logic in `DatabaseView.tsx` with **`@dnd-kit`**:

1. **Real Property-Based Grouping ONLY (Zero Fake Columns / Zero Duplication):**
   - Never invent hardcoded `Not started / In progress / Done` columns.
   - Columns strictly derive from the configured `groupBy` property's options plus any non-empty values present in rows (plus empty bucket when relevant), preserving `normalizeViewConfig` truth.
   - Each row belongs to **strictly one** column matching its real cell value — never duplicated across columns.
   - Per-column counts (`.board-count`) reflect real counts (including `0`).
   - Clicking `+ New page` at the bottom of a column or `+` in a column header pre-assigns that column's value; clicking main `New` pre-fills the first option of the status/select property.
   - Cards display only real non-empty property pills (never render an unchecked checkbox as `false`).
2. **Smooth `@dnd-kit` Drag-and-Drop (Cross-Column + Within-Column Reordering + Keyboard):**
   - Wrap the Board in `<DndContext>` with `PointerSensor` (activation constraint `distance: 5`), `KeyboardSensor` (`sortableKeyboardCoordinates`), and a collision detection strategy (`closestCorners` / `pointerWithin` fallback) that reliably drops onto both populated and **empty** columns.
   - Make every `.board-column` a `useDroppable` container (`id: col:<columnKey>`) with a subtle Notion-style drop-target highlight (`is-drop-target`) when hovering with a card.
   - Wrap each column's cards in `<SortableContext items={columnRowIds} strategy={verticalListSortingStrategy}>` and make every `.board-card` a `useSortable` item (`data-row-id={row.id}`).
   - Render a crisp `<DragOverlay>` ghost card (subtle elevation shadow + slight tilt/scale, zero layout shift) while dragging, and style the source slot cleanly (`opacity: 0.35`, `is-dragging`).
   - **Cross-column drop:** persists the new group property value to SQLite + Yjs via `saveCell(row, groupColumn.id, targetColumn, row.revision)` and immediately refreshes column counts (with optimistic visual smoothness so there is zero snap-back flash).
   - **Within-column reorder:** persists card ordering (`config.cardOrder` per view in `viewConfig`, respected when no explicit sort overrides it) via `updateConfig(...)` so reordering cards within a column survives reload!
   - **Click vs Drag safety:** Clicking a card body still opens the row page; clicking inputs/buttons/Radix card menu inside a card never triggers drag; right-clicking a card still opens the Radix card context menu (`Open page`, `Open in side peek`, `Duplicate`, `Copy link`, `Delete card`).
   - Remove the obsolete `draggedRowId` state and HTML5 `draggable`/`onDragStart`/`onDragOver`/`onDrop` attributes from Board view.

### 2.3 Full Gallery / List / Calendar / Timeline / Feed Parity & Notion Database Polish
Audit and polish every database view & interaction so it feels unmistakably like native Notion:
- **Inline click-to-edit database titles** (`h1` full page, `h2` embedded, e.g., `Courses`) with smooth hover state and `databases.update` persistence; `•••` title menu (`View database`, `Edit title`, `Edit icon`, `Edit layout`, `Hide title` — with `Hide title` honored across all views).
- **View tabs & view menu:** active-tab click / right-click opens Radix view menu (`Rename`, `Display as` submenu for all 7 view types, `Lock/Unlock view`, `Duplicate view`, `Copy link to view`, `Open as full page`, `Delete view` keeping ≥1 view), plus `+` add-view popover grid with smooth hover transitions.
- **Board & Gallery cards:** tinted board containers, hover-revealed column header `+` / `•••`, floating card action pill (side peek + `•••`), RTL-aware offsets, real property pills only (zero hardcoded `year`/`term`, zero `false` checkboxes), smooth CSS hover/elevation transitions.
- **List, Calendar, Timeline, Feed views:** verify clean hover micro-interactions, row quick-actions, sub-items, conditional coloring, and zero layout/overflow glitches in both Light and Dark themes.
- **Dead code cleanup:** remove all obsolete custom HTML5 board drag handlers and replaced manual table-resize boilerplate so the database module is lean and clean.

---

## 3. Required Tests & Verification (ALL Must Pass Before Reporting Done)

1. **Unit tests (`npm test`):**
   - Add `tests/database-engine.test.ts` testing:
     - `database-dnd.ts` helpers: strict property-based board grouping (no fake columns, no row duplication, accurate zero-count columns), cross-column card move payload calculation, within-column card reorder persistence (`cardOrder`), and table column reorder logic.
   - All existing unit tests (111+) + new tests pass.
2. **Playwright E2E tests (`tests/e2e/`):**
   - Add `tests/e2e/database-engine.spec.ts` verifying live in Electron with **0 `console.error`, 0 `pageerror`, 0 UI error banners**:
     - **Table Engine (`@tanstack/react-table` + `@tanstack/react-virtual`):**
       - Seeds a database with **120+ rows**, verifies `@tanstack/react-virtual` virtualizes the rendered DOM (`renderedRows < 120`, smooth scrolling reveals bottom rows including row `#120`), verifies sticky `thead`, column resize persists across reload, and bulk-select + bulk-edit still works.
       - Verifies table column drag-to-reorder persists across reload.
     - **Board Engine (`@dnd-kit`):**
       - Verifies strict property-based grouping (only real property options/values, zero fake columns, zero duplicate cards, accurate per-column counts including `0`).
       - Drags a `.board-card` across columns via pointer drag (`mouse.move` with steps so `PointerSensor` activates), verifies `.board-count` updates immediately AND persists across full page reload.
       - Drags a `.board-card` to reorder within a column and verifies the new order persists across reload.
     - **Inline Database Title & View Menu Parity:**
       - Inline click-to-edit database title persists across reload; `Hide title` hides and restores cleanly; Gallery/Board cards never display `false` for unchecked checkboxes; right-click card menu & view-tab menu work cleanly.
   - Run the **full Playwright E2E suite** (`176+` + new tests) with `--workers=1` — **100% passing**.
3. **Full Build, Packaging & Security Verification:**
   - `npm run typecheck` (0 errors)
   - `npm test` (100% pass)
   - `npm run build` (clean)
   - Full Playwright E2E (`100%` pass)
   - `npm run package:win -- --publish never` (into `release/`)
   - `node scripts/packaged-smoke.mjs` (pass)
   - `npm run security:audit` (pass)
   - `npm audit --audit-level=high` (0 high/critical)
4. **Local Commit on `main` (NO push, NO new branch):**
   - Commit cleanly on `main` (1–2 clean commits if helpful, ending on a completely green working tree).
   - Report the exact commit SHA(s), files added/changed/deleted, and exact verification numbers back to Lead Architect.
