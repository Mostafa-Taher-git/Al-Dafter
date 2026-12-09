# CURRENT_TASK.md — Polish Pass D: Notion ZIP >200-Block Fix, Authentic Library, Sidebar↔Editor Drag & Drop, Two-Tier Notion Topbar & Split New-Tab Switcher

> **Stay strictly on `main` — local commits ONLY (Lead Architect will QA-verify all proof screenshots + real ZIP import and handle `git push` after QA passes!).**
> **NEVER commit temp pages, review vaults, screenshots, user ZIPs, API keys, or secrets to Git (`npm run security:audit` MUST pass 100%).**
> **Report directly back to Lead Architect thread `bbf5d9f7-69cb-4f29-b7c0-c32a1e50b553` via `t3_thread_send` when complete!**

---

## 0. Hard Rules & Guardrails
- **Git Rule:** Local commits on **`main`** ONLY. NO new branch, NO `git push`.
- **Exclusions:** ZERO AI features (NO `New chat`, NO `Ask AI`, NO AI buttons), ZERO auth/accounts (NO cloud `Shared` tab or cloud `Created by` accounts), ZERO cloud/team features, ZERO secrets or local user paths in Git.
- **Locked Upgrades (DO NOT regress):** 4 non-erasable core views (`Home | Graph | Library | Meetings`), 40vh cover banner, custom offline sidebar footer, invisible 1px sidebar resizer (mounted ONLY when expanded), transparent thin-bordered freely resizable BlockNote Whiteboard, Radix overlays, TanStack Table + `@tanstack/react-virtual` + `@dnd-kit`, BlockNote editor, floating outer-margin `PageOutlineRail`, native app zoom (`Ctrl+=`/`Ctrl+-`/`Ctrl+0`).
- **No Lint Claim:** There is no lint script in `package.json`.

---

## 1. Six Exact Features & Fixes Requested by the Owner

### Task 1 — Fix Notion ZIP Import `VaultError: Add no more than 200 blocks at once.` (`src/renderer/notion-import.ts` + `src/renderer/components/SettingsView.tsx` + `src/renderer/zip-import.ts`)
- **Root Cause:** `src/shared/data/vault.ts:371` rejects any `blocks:insert` batch with `> 200` blocks (`VaultError: Add no more than 200 blocks at once.`), while `src/renderer/notion-import.ts:144` calls `api.blocks.insert(pageId, blocks.slice(0, 5000))` in one shot! Real Notion exports routinely contain 800+ files and pages with >200 blocks.
- **Fixes:**
  1. Add a shared helper `insertBlocksChunked(pageId, blocks, chunkSize = 150)` (and use it in BOTH `src/renderer/notion-import.ts` AND single-file Markdown/HTML imports in `SettingsView.tsx`!) that inserts blocks sequentially in chunks of `<= 150` blocks, preserving exact block order (passing `afterId` of the last inserted block if needed, or appending sequentially since `insertBlocks` appends in order).
  2. Fix `notion-import.ts` robustness for large real Notion exports (800+ entries, 767+ `.md`, 32+ `.csv`, images, nested `.zip` parts, UTF-8/Arabic filenames):
     - Support nested `.zip` archives if an outer Notion export ZIP contains `ExportPart-*.zip` entries (flatten recursively with safety guard: max depth 2, max total uncompressed bytes 250 MB).
     - Key `pageIds` by normalized full entry path (`entry.name`) so two subpages with the same title in different folders never overwrite each other's blocks, while keeping title/filename lookup for resolving `[[links]]` and relative `.md`/`.html` links.
     - Deduplicate appended media blocks (never append duplicate image blocks for the same `asset:` reference or when the parsed blocks already contain an image block for that URL).
     - Guard `decodeURIComponent` with `try/catch` so malformed `%` sequences in filenames never throw and abort the import.
     - Ensure CSV database import parses numeric currency values cleanly, handles large row counts cleanly, and never aborts the entire ZIP if a single file has a parse quirk (collect non-fatal warnings and report them cleanly).
     - Respect `Vault` validation limits cleanly (e.g., truncate page titles to `<= 500` chars).
  3. Add unit tests in `tests/notion-import.test.ts` (and/or `tests/zip-import.test.ts`) covering:
     - Importing a synthetic Notion ZIP with a **350+ block page** (verifying chunked `blocks.insert` calls each `<= 150` blocks, zero `VaultError`, all 350+ blocks persisted in order!).
     - Duplicate-titled subpages in different folders, UTF-8 Arabic titles, malformed `%` filenames, CSV databases, media deduplication, and nested ZIP flattening.

### Task 2 — Authentic Notion `Library` Page (No Emoji, Select-All + Bulk Actions + Filters, NO Drag-and-Drop!) (`src/renderer/components/LibraryView.tsx` + `src/renderer/components/Overlays.tsx` + `src/renderer/App.tsx` + `src/renderer/styles.css`)
- **Owner Requirements:**
  1. **Remove the 📚 emoji** from the Library header AND topbar/tab where appropriate (owner: *"remove the emoje Library from the Library page i dont want it"* — use a clean bold `Library` heading with NO large 📚 icon!).
  2. **Header:** Clean bold `Library` title on the left + blue **`New page`** button on the right (creates a new page and opens it).
  3. **Filter Tabs & Toolbar Row:**
     - Offline local-first filter tabs matching Notion's pill tabs (ZERO cloud `Shared`, ZERO `Skills`, ZERO AI):
       - **`All`** (or **`Recents`**, default)
       - **`Favorites`**
       - Per-section filter tabs from `settings.sidebarGroups` (e.g. **`Private`**, plus any user-created sidebar sections like `work`!)
       - **`Meetings`** (pages under Meetings / meeting notes if present)
       - **`Databases`** (databases in the workspace)
     - Right side of the filter row: compact Notion icon buttons for **Filter** (popover: filter by section, Favorites, Has subpages), **Sort** (Last edited newest/oldest, Title A–Z/Z–A, Created), **Search** (inline expanding search input), and **View options** (toggle optional columns like Section/Source, Last edited, Created).
  4. **Select-All & Multi-Select Bulk Action Bar:**
     - Leftmost checkbox column with a **header Select-All checkbox** (supports unchecked, indeterminate `–` when partially selected, and checked `✓` when all visible rows are selected).
     - Row checkboxes appear on hover and stay visible on all rows whenever `selectedIds.size > 0`.
     - Whenever `selectedIds.size > 0`, show Notion's compact selection pill toolbar: **`{N} selected | 🗑 Trash | •••`** (where `•••` Radix menu offers: `Add to favorites`, `Remove from favorites`, `Move to section…`, `Clear selection`, and `Trash` moves all selected non-protected pages to Trash with toast feedback!).
  5. **Notion Table Rows:**
     - Columns: **`Page name`** (with `▸`/`▾` expand chevron for pages that have subpages, `PageIcon`, title, and hover **`[◫ OPEN]`** button), **`Source`** / **`Section`** (showing parent page icon+title or section name like `Private`), **`Last edited time`** (relative time like `Just now`, `3d ago`, `May 29`).
     - **STRICTLY NO drag-and-drop inside the `Library` page** (owner explicitly requested: *"but the drag and drop not in the Library page"*).

### Task 3 — Notion-Style Drag & Drop Between Sidebar & Open Page Editor (`src/renderer/components/Sidebar.tsx` + `src/renderer/components/editor/blocks.tsx` + `src/renderer/components/editor/BlockNoteWorkspaceEditor.tsx` + `src/renderer/App.tsx` + `src/renderer/styles.css`)
- **Owner Requirements (Matching Notion Desktop Workflow):**
  1. **Sidebar Page Tree Drag & Drop:**
     - Every non-protected page row in `Sidebar.tsx` (`PageTree`) is draggable (using clean HTML5 drag with custom `application/x-al-dafter-page` payload containing `{ pageId, source: 'sidebar' }` — or pointer DnD that cleanly crosses from Sidebar into BlockNote!).
     - Dragging a page within the Sidebar supports:
       - **Drop before/after a sibling row** (shows crisp Notion blue 2px horizontal insertion line `::before` / `::after`) → reorders / moves to that parent + position.
       - **Drop onto the middle of a page row** (shows subtle blue highlight ring) → nests the dragged page as a child of the target page (`pages.move(draggedId, targetId)`), auto-expanding the target!
       - **Drop onto a Sidebar section header** (e.g. `Private`, `work`, `Other pages`) → moves the page to root (`parentId = null`) and assigns it to that sidebar section (`sidebarGroups`).
       - Always guard against invalid drops (dropping a page onto itself or any of its own descendants).
  2. **Drag FROM Sidebar → INTO Open Page Editor Canvas:**
     - Dragging a page row from the Sidebar over the open `.blocknote-workspace` / `.editor-body` shows a crisp **Notion blue horizontal drop indicator line** between blocks!
     - Dropping it into the open page:
       - Moves the dragged page under the open page (`pages.move(draggedId, openPageId)` — skipping move if `draggedId === openPageId` or cycle).
       - Inserts a real inline `page` block (`{ kind: 'page', data: { pageId: draggedId } }`) right at the drop target position in the open page!
       - Refreshes the sidebar tree and open page cleanly so both SQLite and Yjs stay in sync!
  3. **Drag FROM Open Page Editor (Inline Subpage Block) → BACK INTO Sidebar:**
     - Inline `page` blocks (`PageBlock` in `src/renderer/components/editor/blocks.tsx`) are draggable (`draggable={true}`, payload `{ pageId, source: 'editor', sourcePageId, sourceBlockId }`) AND also show a sleek **Notion hover preview card** on hover (mini cover/icon, parent breadcrumb, page title, snippet)!
     - Dragging an inline `page` block from the editor over the Sidebar shows the exact same crisp Notion blue drop indicator line (e.g. between `Projects` and `Work`, or onto a page or section header!).
     - Dropping it into the Sidebar:
       - Moves the page (`pages.move(pageId, targetParentId)` + updates sidebar section/order).
       - Removes the old inline `page` block from `sourcePageId` (so the page cleanly relocates out of the old page into the Sidebar, matching Notion's exact behavior!).
  4. **Explicitly NOT in `Library`:** Ensure `Library` rows have zero drag handles and are not draggable.

### Task 4 — Topbar Section Badge Must Be a Static Label (Not a Button) (`src/renderer/components/Topbar.tsx` + `src/renderer/styles.css`)
- **Bug:** Next to the page title in the topbar, `🔒 Private ⌄` is currently a clickable button opening a `"Private page / Stored on this device"` popover.
- **Fix:**
  - Remove the clickable `private-badge` button and `private-popover` completely!
  - Render a quiet, non-interactive **static label** (`<span className="topbar-section-label">`) displaying the **actual sidebar section** the current page belongs to (e.g. `Private`, `work`, or custom section name from `settings.sidebarGroups`, falling back to `Private` — resolved via root ancestor page if it's a nested subpage!).
  - No chevron `⌄`, no button role, no hover fill, no click popover!

### Task 5 — Notion Desktop Two-Tier Top Bar + Interactive Breadcrumb Popovers + Keep Undo/Redo + Logo-Only Collapsed Trigger (`src/renderer/components/Topbar.tsx` + `src/renderer/App.tsx` + `src/renderer/styles.css`)
- **Owner Requirements (Exact Two-Tier Notion Desktop Layout):**
  1. **Row 1 — Top Tab & Navigation Bar (at the VERY TOP of `.main-pane`, aligned with the sidebar top header!):**
     - Leftmost (ONLY when sidebar is collapsed or mobile drawer closed): **ONLY our custom AL-Dafter Logo button** (`topbar-sidebar-toggle`, hovering opens peek / clicking expands sidebar — DO NOT add extra sidebar-toggle, inbox, or compose icons next to it!).
     - Immediately next to it (always visible, whether sidebar is open or collapsed): **`<` Back, `>` Forward, `↶` Undo, `↷` Redo**! (Owner explicitly wants Undo & Redo kept right next to Back & Forward!)
     - Next: the **Open Tabs list** (`role="tablist"`, sleek Notion desktop tabs with subtle vertical divider and active tab highlight + close `×` on hover/active), followed immediately by **`+` New Tab button**!
  2. **Row 2 — Page Breadcrumb & Actions Bar (directly BELOW the Tab Bar!):**
     - Left side:
       - Full ancestor **Interactive Breadcrumb Path** (`Parent / Subpage / Current Page`) with `PageIcon` + title for each segment!
       - **Clicking ANY breadcrumb segment** opens a **Radix `NotionPopover` Breadcrumb Hierarchy Menu**:
         - For a root page: shows the section name header (e.g. `Private`) + sibling root pages in that section (showing first ~8 + `N more` button to expand all).
         - For a nested page: shows sibling pages under that parent.
         - Any item in the menu that has subpages displays a right chevron `>` — hovering or clicking it opens a **nested submenu** listing its child pages (and recursively for deeper children!), clicking any page navigates straight to it!
       - Next to a root page breadcrumb, show the quiet static section label from Task 4 (e.g. `🔒 Private` / `work`).
     - Right side: `Edited ...` timestamp, Share/Export button, Copy link, Favorite star, Comments `💬`, and `•••` Page actions menu (all existing controls & `aria-label`s preserved cleanly!).
     - Ensure RTL (`html[dir='rtl']`) and narrow/mobile widths stay overflow-free!

### Task 6 — Split `"Open in new tab..."` Command Modal With Live Preview When Clicking `+` New Tab (`src/renderer/components/Overlays.tsx` / `NewTabDialog.tsx` + `src/renderer/App.tsx` + `src/renderer/styles.css`)
- **Owner Requirements:**
  - Clicking the **`+` New Tab button** in the top tab bar (or pressing `Ctrl+T`) opens Notion's sleek **Split Quick-Open Modal** (`Open in new tab...`) — instead of immediately creating an empty `Untitled` page!
  - **Top bar:** Search icon + input with placeholder **`Open in new tab...`**, right-side toggle button to show/hide the right preview pane, and close `×`.
  - **Filter bar:** `Aa Title only`, `In ⌄` (Radix popover to filter by sidebar section or parent page), and `+ Filter` (Favorites / Pages / Databases). **ZERO AI, ZERO `New chat`, ZERO cloud multi-user filters!**
  - **Left Results Column:**
    - Pinned top option (when query is empty or matches "new page"): **`New page`** (`↵` hint) → creates a brand-new page and opens it in a new tab!
    - Recency-grouped workspace pages & databases (**`Today`**, **`Yesterday`**, **`Older`**): icon + title + muted `— Parent / Path` breadcrumb!
    - Hovering or pressing `ArrowUp` / `ArrowDown` updates the active preview item; `Enter` opens the highlighted item in a **new tab** (or creates a new page if `New page` is selected); `Ctrl+L` copies its local link; `Esc` closes the modal.
  - **Right Live Preview Column:**
    - When **`New page`** is active: crisp dark/light Notion card showing new-page icon, `Workspace / Create new page`, bold **`Create a new page`**, subtitle `"Create a new page in this local workspace"`, and subtle wireframe lines.
    - When any **existing page or database** is active: fetches live preview (`api.pages.get(id)`) with lightweight cache and renders a crisp mini page preview card — cover banner (if set), page icon, parent breadcrumb, bold title, rendered preview lines of its real blocks (headings, paragraphs, checklists, callouts — sanitized, zero XSS), and floating top-right `Copy link` + `Open in new tab` icon buttons!
  - **Footer shortcut bar:** `↵ Open in new tab` · `Ctrl+L Copy link` · `Ctrl+K Search` · `Esc Close`.
  - Note: Check existing E2E tests (`shell.spec.ts`, etc.) that click `.workspace-tab-add` expecting a new page tab — update those tests cleanly (e.g., clicking `+` opens the New Tab switcher, pressing `Enter` or clicking `New page` creates the new tab!) AND add dedicated E2E coverage for the New Tab modal + live preview!

---

## 2. Verification, Proof & Clean Commit Gates (ALL Mandatory!)

1. **Test Suite:**
   - `npm run typecheck` — 0 errors
   - `npm test` — 100% pass (add unit tests for chunked >200-block Notion ZIP import, duplicate-titled subpages, Library filter/select-all helpers, and breadcrumb hierarchy helpers)
   - `npm run build` — clean
   - **FULL Playwright E2E (`--workers=1`)** — **100% pass, 0 skipped, 0 `console.error`, 0 `pageerror`, 0 UI error banners!** Add dedicated E2E tests covering:
     - Notion ZIP import with a >250-block page (succeeds with 0 `VaultError`!)
     - Library page: NO emoji, select-all + bulk Trash/actions, filter tabs, NO drag handles
     - Cross-surface Drag & Drop: Sidebar → Editor (creates subpage + inline block) AND Editor subpage block → Sidebar (relocates page + removes old inline block)
     - Two-tier Topbar: Row 1 has Logo-only (when collapsed) + Back/Forward/Undo/Redo + Tabs + `+`; Row 2 has interactive Breadcrumb hierarchy popover + nested submenu + static non-button section label
     - New Tab (`+`) modal: `Open in new tab...`, `New page` item (zero `New chat`/AI), live right-side preview card, opening existing page in a new tab!
2. **Proof Screenshots in `%TEMP%\al-dafter-pass-d-proof\` (STRICTLY OUTSIDE Git!):**
   - `01-topbar-two-tier-expanded.png` (Row 1 tabs + `< > ↶ ↷` + `+`; Row 2 breadcrumb + static section label + actions)
   - `02-topbar-collapsed-logo-only.png` (collapsed sidebar showing ONLY our AL-Dafter logo + `< > ↶ ↷` + tabs)
   - `03-breadcrumb-hierarchy-submenu.png` (clicked breadcrumb popover with nested child submenu open!)
   - `04-new-tab-modal-preview.png` (`+` New tab split modal with live right-side page preview!)
   - `05-library-select-all-filters.png` (Library page with NO emoji, filter tabs, Select-All checked, bulk action pill, clean columns!)
   - `06-dnd-sidebar-to-editor-and-back.png` (inline subpage block + hover preview / drag-and-drop proof!)
3. **Packaging & Security Gates:**
   - Stop any running `AL-Dafter` / `electron` processes before packaging.
   - `npm run package:win -- --publish never` — fresh installer in `release/`
   - `node scripts/packaged-smoke.mjs` — pass
   - `npm run package:ota` — pass
   - `npm run security:audit` — **pass** (ZERO secrets, ZERO temp files, ZERO ZIPs in Git!)
   - `npm audit --audit-level=high` — 0 high/critical
4. **Update `AGENTS.md` & `NOTION_BENCHMARK.md`** with Pass D invariants (chunked ZIP import, two-tier Notion topbar, static section label, split New Tab switcher, Notion Library table without DnD, Sidebar↔Editor drag-and-drop).
5. **Commit cleanly on `main` (NO branch, NO `git push`, working tree 100% clean!)** and report directly back to Lead Architect thread `bbf5d9f7-69cb-4f29-b7c0-c32a1e50b553` via `t3_thread_send` with exact commit SHA(s), gate results, and proof paths.
