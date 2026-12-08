# CURRENT_TASK.md — Final Polish Pass C: 7 User Fixes + Full Bug-Hunt, Performance Audit & 1:1 Notion Parity Proof (Pre-Push Gate)

> **User reviewed the open packaged app and approved pushing to GitHub ONCE all 7 items below + a full bug-hunt, performance benchmark, and 1:1 Notion parity proof pass 100% cleanly!**
> **Stay strictly on `main` — local commits ONLY (Lead Architect will run final verification & `git push origin main` once your proof passes QA). NEVER commit temp pages, review vaults, screenshots, or secrets to Git!**
> **Report directly back to Lead Architect thread `bbf5d9f7-69cb-4f29-b7c0-c32a1e50b553` via `t3_thread_send` when complete!**

---

## 0. Hard Rules & Guardrails
- **Git Rule:** Local commits on **`main`** ONLY. NO new branch, NO `git push` (Lead Architect will push after inspecting your proof!).
- **Zero Temp Data in Git:** NEVER commit `%TEMP%\al-dafter-review`, review screenshots, or personal pages to Git (`npm run security:audit` MUST pass 100%).
- **Exclusions:** ZERO AI features, ZERO auth/accounts, ZERO cloud/team features, ZERO secrets in Git.
- **Locked Upgrades:** 4 non-erasable core views (`Home | Graph | Library | Meetings`), 40vh cover banner, custom offline sidebar footer, transparent thin-bordered freely resizable Whiteboard, Radix overlays, TanStack Table + `@tanstack/react-virtual` + `@dnd-kit`, BlockNote editor.
- **No Lint Claim:** There is no lint script in `package.json`.

---

## 1. Seven Exact Fixes Requested by the User (With Exact Root Causes)

### Fix 1 — Remove Stray Resizable Line When Sidebar Is Collapsed (`src/renderer/components/Sidebar.tsx:764`)
- **Bug:** When the sidebar is collapsed (`collapsed === true`), `.sidebar-resizer` still renders at `left: width - 4` (~`236px`) as a vertical line cutting straight through the page/board, and can still be grabbed/dragged!
- **Fix:** Render `.sidebar-resizer` **ONLY when `!collapsed`** (`{!collapsed && !mobileOpen ? <div className="sidebar-resizer"... /> : null}`). Also ensure no stray border/divider remains in the main pane when collapsed. Add an E2E assertion verifying `.sidebar-resizer` has count `0` (or is unmounted) when sidebar is collapsed!

### Fix 2 — Remove Broken Images from `Unsplash` Cover Tab (`Editor.tsx:318-322`)
- **Bug:** Under Cover Picker → `Unsplash` → `CURATED · SPACE & NATURE`, all 12 images (`James Webb Telescope 1..4`, `NASA Archive 1..8`) rendered as broken `<img>` icons because `Editor.tsx:321` wrote `<img src={cover.value} />` instead of `coverUrl(cover.value)` — AND the user explicitly asked to **remove** those 12 `James Webb Telescope` / `NASA Archive` entries from that `Unsplash` section!
- **Fix:**
  - Remove the `CURATED · SPACE & NATURE` (`COVER_UNSPLASH` — `James Webb Telescope 1..4` & `NASA Archive 1..8`) block from the `Unsplash` tab (keep `James Webb` & `NASA Archive` cleanly in `Gallery` where they already load via `coverUrl(cover.value)`!).
  - Ensure EVERY `<img>` across ALL Cover Picker tabs (`Gallery`, `Unsplash`, etc.) uses `coverUrl(cover.value)` and loads with `naturalWidth > 0` (`brokenCount === 0`) in packaged `file://` Electron builds! Assert `brokenCount === 0` in E2E across BOTH `Gallery` and `Unsplash` tabs!

### Fix 3 — Remove Solid Color Swatches (`Black` → `Green`) from `COLOR & GRADIENT` (`src/renderer/components/page-chrome.tsx:52-55` & `Editor.tsx:287-299`)
- **User Request:** Remove the 6 flat solid swatches starting from Black through Green (`Black`, `Gray`, `White`, `Red`, `Blue`, `Green` — `COVER_SOLIDS`) from `Gallery` → `COLOR & GRADIENT`.
- **Fix:** Remove `COVER_SOLIDS` from `COLOR & GRADIENT` in `Editor.tsx` (and `page-chrome.tsx` if unused) so `COLOR & GRADIENT` begins cleanly with the gradients (`COVER_GRADIENTS`)! Update any unit/E2E test that previously counted `COVER_SOLIDS` swatches cleanly.

### Fix 4 — Fix `Add cover` (and Header Actions) Inside Center Peek & Side Peek (`Editor.tsx` + `RadixUI.tsx` + `App.tsx`)
- **Bug:** Clicking `Add cover` inside **Center Peek** (and Side Peek) does nothing / fails to open the cover picker or apply a cover!
- **Root Cause Investigation & Fix:**
  - Inspect why `Add cover` fails inside Center Peek (`NotionDialog` has `modal={true}` + `onPointerDownOutside` / `FocusScope` + `coverMenu` Radix `NotionPopover` portal interaction or `coverAnchor` / `z-index` collision, OR `Add cover` calls `onCoverSave` vs opening `coverMenu`).
  - Make `Add cover`, `Change cover`, `Add icon`, `Add comment`, and `Customize layout` work **100% cleanly inside BOTH Center Peek AND Side Peek** (clicking `Add cover` immediately adds a default bundled cover AND opens/allows `Change cover`, and every Radix popover inside Center Peek is interactive and layered strictly above `--z-modal` at `--z-menu: 500`!).
  - Add an E2E test in `tests/e2e/peek-parity.spec.ts` verifying clicking `Add cover` inside Center Peek AND Side Peek actually adds a cover and persists it!

### Fix 5 — Authentic Notion Gallery View Cards (`DatabaseView.tsx` + `styles.css` + vault preview text)
- **User Screenshot Reference (Notion Gallery View):**
  - Every Gallery card has a **tall upper preview canvas** (`height: 156px–176px` scaled by `Card size` Small/Medium/Large, elevated subtle surface `#262626` dark / `#f7f7f5` light):
    - When `cardPreview === 'cover'` and the row has a cover → shows crisp `object-fit: cover` cover image.
    - When `cardPreview === 'content'` (OR default when no cover is set and `cardPreview !== 'none'`) → shows a **real mini rendered text preview of the row page's body content** (clean muted 12px snippet of the page's first blocks, subtle fade at bottom, never blank/collapsed unless the page is empty — and still preserves the full preview box height so cards align evenly!).
    - When `cardPreview === 'none'` → compact card without preview area.
  - Floating top-right hover pill (`✎ | •••`) sits cleanly inside the top-right corner of the card preview area (`border-radius: 6px`, `background: var(--menu-bg)`, `1px solid var(--menu-border)`), NEVER overlapping the card footer title!
  - Crisp lower card footer (`padding: 10px 12px`, slightly darker footer strip in dark mode `#202020` / `#ffffff` in light) with `PageIcon` + bold title + real property pills.
  - Matching full-height **`+ New page`** ghost card (`min-height` matching sibling gallery cards, `1px solid var(--line)`, centered `+ New page`, subtle hover highlight).
  - Update `View settings` → `Card preview` options to include **`Page content`**, **`Page cover`**, and **`None`** (defaulting cleanly so Gallery looks unmistakably like Notion!).

### Fix 6 — Notion's Floating Right-Edge Page Outline / Table of Contents Indicator (`src/renderer/components/editor/PageOutlineRail.tsx`)
- **User Screenshots Reference (Notion Page Outline):**
  - On any page containing headings (`H1`, `H2`, `H3`, `H4`), render Notion's signature minimal floating vertical stack of thin horizontal tick bars (`—`) pinned cleanly on the right edge of the editor viewport (e.g., `position: fixed` or sticky right edge inside `.editor-shell`, centered vertically or upper-right at `top: 140px`, right `18px`, `z-index: 40`).
  - Each bar's width reflects heading depth (`H1: 16px`, `H2: 12px`, `H3: 9px`, `H4: 7px`), `height: 2px`, `border-radius: 2px`, muted gray (`var(--faint)`) at rest and crisp high-contrast (`var(--text)`) for the currently visible active heading (tracked via scroll / `IntersectionObserver`).
  - Hovering over the rail opens a sleek Notion floating popover (`background: var(--menu-bg); border: 1px solid var(--menu-border); border-radius: 10px; box-shadow: var(--menu-shadow); padding: 8px; width: 220px;`) listing every heading (indented by level, active heading highlighted Notion blue `#2383e2`, clean hover highlight on every row).
  - Clicking any heading smoothly scrolls straight to that heading block in BlockNote and focuses/highlights it cleanly!
  - Auto-hides cleanly when the page has 0 headings, when in mobile/narrow viewport (`< 960px`), or inside narrow Side/Center Peek.
  - Add E2E coverage verifying the outline rail renders tick bars for headings, reveals the heading popover on hover, and scrolls to a clicked heading!

### Fix 7 — Responsive Fluid Page Content Scaling + Native App Zoom (`Ctrl+=` / `Ctrl+-` / `Ctrl+0`) Like Notion & Obsidian
- **User Feedback:** *"why the Content of the page don't scale like notion or obsiden or any notbook"*
- **Fix BOTH scaling dimensions cleanly:**
  1. **Container-Aware Fluid Page Layout (`styles.css`):**
     - Enable `container-type: inline-size` on `.main-pane` / `.editor-shell` (and `.peek-pane`), and replace rigid fixed horizontal padding (`56px`) with smooth container-responsive `clamp()` padding (e.g., `padding-inline: clamp(20px, 7cqi, 96px)`) and smooth responsive width (`max-width: min(100%, 960px)` in standard mode, `100%` in `Full width`, scaling fluidly as the window, sidebar, or Side Peek resizes without cramped content or awkward clipping!).
     - Ensure embedded databases, BlockNote blocks, Whiteboards, tables, and covers scale fluidly with the container width at EVERY desktop/tablet/peek size!
  2. **Smooth App Zoom (`Ctrl+=` / `Ctrl+-` / `Ctrl+0` & `Ctrl+MouseWheel`) (`src/main/index.ts` + preload + renderer):**
     - Wire real Electron `webContents.setZoomFactor` (or `webFrame.setZoomFactor` in preload / IPC, clamped `0.6`–`2.0`, step `0.1`, persisted in local settings!) + keyboard shortcuts `Ctrl+=` / `Ctrl++` (Zoom In), `Ctrl+-` (Zoom Out), `Ctrl+0` (Reset Zoom to 100%) + `Ctrl+Wheel` zoom + subtle temporary zoom indicator pill (e.g. `110%`) — so zooming scales the entire workspace crisply just like Notion and Obsidian!

---

## 2. Full Bug-Hunt, Performance Testing & 1:1 Notion Parity Proof (Required!)

After implementing all 7 fixes above, perform a thorough, systematic QA & bug-hunt pass and **fix EVERY bug/issue you find**:
1. **1:1 Notion Parity Audit (with Proof Screenshots in `%TEMP%\al-dafter-final-proof\` — OUTSIDE Git!):**
   - Inspect and compare 1:1 against live Notion patterns across ALL key surfaces:
     - **Subpages & Hover UX:** creating subpages inside a page (`/subpage`, sidebar `+`, inline page cards), hovering subpage rows in sidebar & inside pages (icon, rename, delete, drag-reorder, Center Peek on parented `+`).
     - **BlockNote Editor:** typing, headings H1–H4, toggle, callout, checklists, code, tables, `@` mention, `[[` links, backlinks, synced blocks, slash menu, side menu `+`/`⋮⋮`, formatting toolbar, transparent resizable Whiteboard, Page Outline Rail.
     - **All 7 Database Views:** Table (130+ rows virtualized, sticky headers, 2-column Add property, Property visibility, bulk edit), Board (10 colors, pill headers, `+ New group`, `dnd-kit` drag), Gallery (preview cards + `+ New page`), List, Calendar, Timeline, Feed, View settings drawer.
     - **Page Chrome & Overlays:** Cover picker (Gallery without solids, Unsplash without broken images, Upload, Link), Center Peek & Side Peek (`Add cover` working!), Comments (inline bar + topbar `💬`), Home (borderless greeting + clickable emoji), Customize layout (`LayoutEditor`), Sidebar collapsed (ZERO stray resizer line!) & expanded (1px hairline), RTL Arabic (`الصلاة`), Light & Dark themes, App Zoom (`Ctrl+=`/`Ctrl+-`/`Ctrl+0`).
2. **Performance Benchmark Script (`%TEMP%\al-dafter-perf-report.json` — OUTSIDE Git!):**
   - Measure live in Electron against the built app:
     - Cold startup to interactive `.app-shell` (ms)
     - Page switch latency across normal & heavy (60+ block) pages (ms)
     - Typing/input responsiveness in BlockNote (ms)
     - 150-row virtualized Table render time, DOM node count (`renderedRows << 150`), and scroll FPS/frame time
     - Memory heap (`performance.memory` / Electron process working set) after navigating 20+ pages & databases (confirm no runaway leaks!)
   - Fix any performance bottleneck or memory/listener leak uncovered!
3. **Zero-Error Full Release Gates (ALL Must Pass 100%):**
   - `npm run typecheck` — 0 errors
   - `npm test` — 100% pass (add unit tests for zoom clamping, outline heading extraction, cover gallery integrity, gallery preview text extraction)
   - `npm run build` — clean
   - **FULL Playwright E2E suite (`--workers=1`)** — **100% pass, 0 skipped, 0 `console.error`, 0 `pageerror`, 0 UI error banners**
   - `npm run package:win -- --publish never` — fresh installer in `release/`
   - `node scripts/packaged-smoke.mjs` — pass
   - `npm run package:ota` — pass
   - `npm run security:audit` — **pass** (zero leaks, zero temp pages, zero personal paths in Git!)
   - `npm audit --audit-level=high` — 0 high/critical
4. **Update `AGENTS.md` & `NOTION_BENCHMARK.md`** with any newly shipped capabilities (Page Outline Rail, App Zoom, Gallery content previews, Cover gallery updates) and verified test/perf numbers.
5. **Commit cleanly on `main` (NO branch, NO `git push`, working tree 100% clean, ZERO temp files in Git!)** and send your full **Bug-Hunt, Performance & 1:1 Proof Report** (including exact commit SHA(s), every bug found & fixed, performance metrics, and paths to proof screenshots in `%TEMP%\al-dafter-final-proof\`) directly back to Lead Architect thread `bbf5d9f7-69cb-4f29-b7c0-c32a1e50b553` via `t3_thread_send`!
