# Notion Benchmark - AL-Dafter Parity Specification

Last updated: 2026-12-15 (v0.14.0, Pass Q/R Desktop & Mobile QA, Inbox & Locked-Page hardening)

## Scope and method

- Reference: the user's logged-in Notion web workspace in Qoder's built-in Browser.
- Product exclusions: no AI functionality and no authentication, account, membership, permission, or billing behavior.
- Method: live pointer/keyboard interaction plus `getComputedStyle`, DOM rectangles, accessibility snapshots, and screenshots.
- Browser viewport during the initial shell audit: `1151 × 793`, dark theme.
- Status legend: **Observed** = directly verified in Notion; **Pending** = still requires interaction or measurement; **AL-Dafter gap** = confirmed difference in our implementation.

## Final Gap & Defect Matrix

Detailed measurements and implementation notes follow in the sprint sections. This matrix is the final high-level audit against the live reference.

| Area | Notion reference | AL-Dafter status | Remaining difference |
|---|---|---|---|
| App shell | `270px` resizable sidebar, two-tier top bar (tab/nav strip + breadcrumb/actions bar), page tree, Quick Find | Verified | User-requested multi-tab strip and the second breadcrumb tier are intentionally retained |
| Page header | Icon/cover pickers, `40/48` title, font/small/full-width/lock controls | Verified | Licensed Notion fonts and complete icon library are not bundled |
| Writing canvas | Click empty space and type; Enter creates the next block; no Add block button or blue editing outline | Verified on BlockNote | Focus returns from an empty first block to the title with Backspace |
| Block shortcuts | Markdown conversion, slash menu, lists, to-dos, quotes, dividers, code, `Ctrl+D` duplicate, `Ctrl+Alt+T` toggles, `Ctrl+Enter` to-do | Verified | Notion's complete private block ecosystem is not replicated |
| Block action menu | BlockNote side menu and drag handle; AL-Dafter overlays (dialogs, menus, selects, popovers) are Radix on one z-index scale | Verified | The legacy 265px action menu with `Search actions…` was deleted with the old editor |
| Block types | Headings, toggles, callouts, code, tables, media, whiteboards, columns, synced blocks, inline pages | Verified | Rich bookmark metadata fetching and advanced image crop remain approximate |
| Handles and drag/drop | Six-dot handle, plus control, insertion indicator, vertical reorder | Verified in Electron | Live Notion indicator CSS was not observable through the Browser bridge |
| Columns | 2–5 fluid columns, `46px` gaps, resize line, cross-column moves | Verified | Notion's private layout engine is not reproduced |
| Selection and toolbar | BlockNote native selection and formatting toolbar (bold/italic/underline, colors, link, block type), no AI actions | Verified | The legacy custom action card and inline-reaction menu were removed with the old editor |
| Editor engine | BlockNote `0.57.1` with the AL-Dafter schema and no AI package | Verified | Notion's proprietary editor engine is not reproduced |
| Database properties | Names/types/options/widths, `36px` headers, `5px` resize hit area | Verified | Relation/Rollup aggregates and full Formula language remain limited |
| Database views | Table, Board, Gallery, List, Calendar, Timeline | Verified | Chart, Feed, Map, and Dashboard are not implemented |
| Calendar | Seven equal columns, `124px` cells, month navigation, weekends, No date | Verified | Drag-reschedule and multi-day event rendering remain limited |
| Peek modes | Side Peek, Center Peek, Full Page | Verified | Per-view default peek UI is limited to Calendar configuration |
| Themes | Measured dark/light tokens and popover/control states | Verified | Notion's licensed fonts and private motion curves are not bundled |
| Right-to-left | Mirrored shell, sidebar, gutter, block menus, cover actions, and side peek when the interface language is Arabic | Verified | Mirrored text alignment follows the interface direction; mixed-direction inline runs rely on `dir="auto"` |
| Sync and agents | Full/selected device sync, mobile web, MCP database/block/page control | Verified | Linux package verification is delegated to release CI |
| Exclusions | Notion AI, authentication, accounts, members, permissions, billing | Intentionally excluded | None; these must never be added |

## Phase 4 verification record (2026-12-08, v0.9.1)

Four upgrade phases landed on `main` (local commits only): live Notion CDP tokens and 47 offline covers, the complete Radix overlay migration, the TanStack Table + `@tanstack/react-virtual` + `@dnd-kit` database engine, and the clean-slate BlockNote editor with the native transparent Whiteboard.

- **Editor engine:** `@blocknote/core`, `@blocknote/react` and `@blocknote/ariakit` `0.57.1` replace the custom contenteditable editor. `BlockEditor.tsx`, `block-editor-interactions.ts`, `WhiteboardView.tsx`, `BlockExtras.tsx` and `editor-shared.tsx` are permanently deleted (Phase 4A net delta `-1,106` lines). `@blocknote/xl-ai` is not installed.
- **Heading typography:** `.blocknote-workspace` headings are H1 `30px`, H2 `24px`, H3 `20px`, H4 `16px` at `1.3` line-height / weight `600`, scaling to `26/21/18/14px` in Small text. E2E asserts H1 `>= 28px`.
- **Synced blocks:** the vault resolves the sync-group root and rewrites the root plus every copy in one transaction; copies normalize to `syncSourceId`/`syncOriginal` and refresh in the mounted editor through the page detail.
- **Live external updates:** P2P/MCP writes into an open, idle page reconcile the mounted BlockNote document in place (monotonic revision guard, editor round-trip adopted as the new baseline) without a page switch or reload.
- **Whiteboard:** native BlockNote block, transparent canvas, 1px frame, right/bottom/corner resize handles persisted to SQLite + Yjs, full floating toolbar.
- **Verification:** typecheck clean; `npm test` **139/139** (25 files); full Playwright E2E **158/158** (`--workers=1`, 0 skipped); `npm run build`, `npm run package:win -- --publish never`, `packaged-smoke.mjs`, `npm run package:ota`, `npm run security:audit` and `npm audit --audit-level=high` all pass.
- **Review vault:** `scripts/seed-review-vault.mjs` seeds a clean-slate vault from a sanitized Notion export (19 pages, 10 databases, 68 rows) and captures screenshots outside the repository for side-by-side visual review.

Remaining limitations after Phase 4:

- Only one embedded database renders per page (`pageDatabase` is the first database bound to the page); other databases stay reachable as standalone database views.
- Concurrent rich-text formatting of the same block can duplicate visible content because block HTML round-trips through sanitized HTML in `Y.Text`.
- Notion's licensed fonts, private block ecosystem and full icon library are not bundled.
- BlockNote owns the slash menu, side menu and formatting toolbar, so legacy AL-Dafter column-resize/delete controls, the inline reaction menu and the custom color panel were replaced by the BlockNote equivalents.
- Rich bookmark metadata fetching and advanced image crop remain approximate.

## Polish Pass Q, Pass R & Locked-Page / Inbox verification record (2026-12-15, v0.14.0)

Desktop QA fixes (Pass Q, `352a45a`), Pixel 5 Mobile QA fixes (Pass R, `689a2f7`), Inbox cleanup (`0ae189b`), and locked-page / batch-insert hardening:

- **Locked-page persistence & batch inserts:** empty locked pages no longer auto-seed `blocks:insert` on mount; `useBlockNotePersistence` skips `schedule`/`flushSync`/`run` when locked and breaks immediately on a failed insert; Sidebar→Editor drops guard `locked` before moving; `App.tsx` chunks `createPage`/`insertBlocks` in 150-block batches and cleans Electron IPC prefixes in `showError`.
- **Inbox cleanup:** Desktop & Mobile Inbox both provide `Mark all as read`, `Achieved all`, and per-item `Clear notification` (`×`), with Archive removed and Desktop filters simplified to `All` and `Unread only`.
- **Desktop & Mobile QA:** Code block searchable language picker + Copy (`ignoreMutation`), CSP-safe file download, structural block grip families, `/video` YouTube promotion, inline Date/Equation Save fix, Tabs rename/delete, 38-item searchable Mobile Insert sheet with safe insertion from Code blocks, `WorkspaceErrorBoundary`, Android Back popover/Search stack, desktop handle menu suppressed on mobile, opaque `.code-language-popover`, and sticky mobile DB Name column.
- **Verification:** `npm run typecheck` clean; `npm test` **211/211** (34 files); Playwright E2E **33/33** across affected suites (`--workers=1`, Node 24); `package:win`, `packaged-smoke.mjs` (MCP 24 tools, GUI, updater `0.14.0`, P2P), `package:ota` (206 assets), `security:audit`, and `npm audit --audit-level=high` pass.

## Polish Pass P verification record (2026-12-14, v0.13.0)

Tables, Text Tables & Databases polish across Desktop and Mobile (commits `9b58e0e` + `1a6dbf9`):

- **`Text Table` parity:** editable persisted `name` + `hideTitle` (SQLite + Yjs CRDT round-trip tested), portaled `•••` `Text table menu`, 1:1 aligned single-line `<tfoot>` `Calculate` footer (`Sum ⌄ 7.5`), `<colgroup>` + explicit table width eliminating dead trailing space past `+`, vertically centered checkboxes, suppression of BlockNote's `ProseMirror-selectednode` blue outer ring, portaled column/row menus, and typed interactive bulk-edit controls (`NotionSelect` for Checkbox/Select).
- **Embedded database `+` and `⋮⋮` gutter (desktop-only):** floats in the left page margin (`inset-inline-start: -52px`, keeping the embedded database title flush with `.database-toolbar`); `+` inserts/focuses a paragraph below in the host editor and `⋮⋮` opens the full database actions menu; hidden on mobile runtime (`html[data-mobile='true']`).
- **Simple BlockNote tables & database views:** dark/light themed `[data-content-type='table']` gridlines (`--line-strong` / `--panel`, never raw `#ddd`), overflow/alignment polish across all 7 database views (`Table`, `Board`, `Gallery`, `List`, `Feed`, `Calendar`, `Timeline`), and mobile-runtime-only (`html[data-mobile='true']`) touch scrolling, 36px tap targets, single-column gallery, and sticky first columns with zero narrow-desktop leakage.
- **Benchmarks (`9b58e0e`):** `bench:16k` PASS (startup `4,012ms`, sidebar `471` DOM nodes, page switch `730ms`, typing `1,891ms`, Library `508ms`, Search `662ms`, New Tab `555ms`, Graph `1,045ms`, heap `87MB`, SQLite `listPages 128ms` / `search 24ms`); `bench:32k` PASS (32,000 pages / 96,000 blocks: startup `6,158ms`, sidebar `474` DOM nodes, page switch `2,035ms`, typing `3,725ms`, Library `632ms`, Search `808ms`, New Tab `1,849ms`, Graph `2,037ms`, heap `131MB`, SQLite `listPages 308.5ms` / `search 42.8ms` / `backlinks 762ms` / `graphLinks 447.9ms`, integrity `ok`).
- **Verification:** `npm run typecheck` clean; `npm test` **210/210** (34 files); full Playwright E2E **245/245** (`--workers=1`, 0 skipped, including `tests/e2e/tables-databases-polish.spec.ts` 6/6); live Desktop (Dark/Light) and Pixel 5 (Android 11) Table + Board visual verification; `package:win`, packaged smoke, `package:ota`, `security:audit`, and `npm audit --audit-level=high` pass.

## Polish Pass O verification record (2026-12-14, v0.12.1)

Post-v0.12.0 audit round: Builder-style functional/non-functional audit plus a
deliberately different Lead audit (adversarial edge probes + stress shapes), a
new 32,000-page / 96,000-block benchmark (`npm run bench:32k`), and fixes for
everything both passes found.

- **Kind-change list format (Lead-found, fixed):** Turn into bulleted→numbered
  rendered Roman markers with a stale persisted format. Save-loop enrichment now
  re-attaches only on same-kind saves (sends `default` on kind change, normalized
  away), numbered rendering treats `default` as plain numbers, and
  `normalizeBlockData` scopes formats by family (bullet glyphs vs number formats).
- **Large-page typing freeze (Lead-found, fixed):** first keystroke on a
  5,000-block page blocked ~75s (quadratic: baseline/round-trip signature mismatch
  mass-dirtied every block → sync flush of all blocks → vault full-table scans per
  update, plus full-document reconcile). Fixes: per-block conversion cache keyed by
  content fingerprint, editor round-trip baseline adoption at mount, incremental
  per-block reconcile (full replace only on structural change), and SQL LIKE
  prefilter for synced-copy scans in `updateBlock`/`deleteBlock`. After: first
  char 436ms at 5,000 blocks, steady ~80ms/char; first-char scaling 250→2,000
  blocks is 55/62/105/183ms (was 568/1,645/5,657/23,014ms).
- **Layout Editor narrow topbar (owner screenshot, fixed):** below 760px the
  Cancel/Apply actions stack on their own row above the centered title/Preview
  (previously the absolute actions cluster overlapped the title), and the desktop
  panel-collapse toggle is hidden in the stacked layout. Rect-overlap specs at
  390 (mobile runtime) and 420 (desktop).
- **Embed-any-web + database menu + pill + platform** (v0.12.0) re-verified with
  adversarial edges: http embeds, mid-text paste exclusion, heading-block paste,
  offline bookmark fallback, standalone-DB menu gating, Merge CSV quoted/positional/
  empty variants, hidden-title Rename, pill position after virtualized scroll,
  two-peer sync round-trip for embed data/listFormat/database rebind
  (`tests/lead-audit-sync.test.ts`).
- **32,000-page benchmark (first run, post-fix baseline):** startup 6,199ms,
  sidebar 474 DOM nodes / 28 rows (bounded), page switch 1,980ms, typing
  3,581ms/30 chars, Library open 617ms, Search open 749ms, New Tab open 1,819ms,
  Graph open 2,025ms (400 nodes), SQLite listPages 278ms / search 42ms /
  backlinks 771ms / graphLinks 465ms, renderer heap 117MB — all thresholds PASS
  (limits scaled from the 16k tool; sidebar cap unchanged). Independent Lead
  stress at smaller scale agrees: 5,000-block page opens in ~3.7s with 5,000 DOM
  blocks and 43MB heap; 5,000-row database opens virtualized (33 rendered rows).
  Known perf debt: per-keystroke sync flush still scans candidate rows in SQL
  (LIKE prefilter, ~96k-row substring scan at 32k corpus ≈ 100ms/char typing);
  a generated `sync_source_id` column would remove it (schema change, deferred).
- **Verification:** typecheck clean; `npm test` **206/206** (34 files); full
  Playwright E2E **239/239** (`--workers=1`, 0 skipped); `bench:16k` and
  `bench:32k` all PASS; `package:win`, packaged smoke, `package:ota`,
  `security:audit` pass; `npm audit --audit-level=high` 0 high/critical.
  Pixel 5 (Android 11 emulator) re-smoke on the final build: mobile shell,
  Layout Editor topbar, database interaction and drawer verified on-device.

## Polish Pass L verification record (2026-12-11, v0.11.0)

Mobile-first experience (desktop unchanged):

- **Shell:** mobile pill bar on hub views (workspace avatar menu, `Open sidebar`, Home/Graph/Library/Meetings/Inbox), a single 48px page header (back, drawer, title + section, tab counter, share, `•••` bottom sheet), and a floating bottom bar (Search, `Jump to page…`, New page). Zero AI/account/upgrade items.
- **Home hub:** recents snap carousel + expandable workspace tree with add-page, row actions and pagination; no Recents in the sidebar.
- **Editor:** above-keyboard toolbar with insert sheet, heading cycle, list toggles, marks, undo/redo, grouped block actions sheet (turn into, colors, duplicate, move, delete, comment, `Last edited`) and hide-keyboard; mousedown is always prevented so the IME stays open.
- **Search:** full-viewport mobile sheet with a bottom-docked input and scrollable results.
- **Databases/Meetings:** 84vw snap board columns, sticky first table column, card `Move to group…`, centered mobile meetings empty state.
- **Workspace Cover Album:** the cover picker's `Album` tab (formerly `Unsplash`) auto-saves uploaded and linked covers, supports filtering, one-click reuse and removal, and keeps the curated covers below. `Settings → Workspace → Album` manages them (upload/paste/link, rename, sort, delete). Entries sync through the CRDT exactly like custom emojis, allow only `asset:<64-hex>`/http(s) references and deduplicate by cover value.
- **Verification:** `npm run typecheck` clean; `npm test` **197/197** (33 files); full Playwright E2E **198/198** (`--workers=1`, 0 skipped) including portrait, IME 390x380, landscape, light theme, Arabic RTL and the existing mobile contracts; `security:audit` and `npm audit --audit-level=high` pass; Android debug APK builds.

## Polish Pass K verification record (2026-12-11, v0.10.1)

Mobile IME, CRDT conflict convergence and final pre-release audit:

- **Mobile IME:** the visual viewport drives `--vvh`/`--vv-top`/`--kb-inset`; Search/New Tab/Move/Share/pickers fill the visible above-keyboard area with scrollable results, IconPicker and menus are capped, pickers no longer auto-focus on touch, and BlockNote's formatting toolbar only appears for a real selection with the caret kept in view.
- **CRDT audit:** converged snapshots are now deterministic (sorted entity lists); asset chunks moved to the root-level `assetChunks` map so concurrent/mid-upload peers merge instead of losing a subtree. New tests cover concurrent offline edits across pages, blocks, databases, comments, emoji, home and sidebar groups; long offline drift with assets/whiteboards/trash; and a full snapshot round-trip.
- **Verification:** `npm run typecheck` clean; `npm test` **195/195** (33 files); full Playwright E2E **192/192** (`--workers=1`, 0 skipped); `npm run bench:16k` all thresholds pass (startup 4,056 ms, sidebar 595 nodes, New Tab 555 ms, search 25 ms, backlinks 227 ms, graphLinks 70 ms); `npm run package:win -- --publish never`, `packaged-smoke.mjs`, `npm run package:ota`, `npm run security:audit` pass; `npm audit --audit-level=high` reports 0 high/critical.
- **Android:** debug APK builds and installs on the Pixel 5 emulator; live UI verification was blocked by an emulator session held by another agent.

## Polish Pass J verification record (2026-12-10, v0.10.0)

16,000-page stress benchmark and deep optimization:

| Metric | Before | After |
|---|---|---|
| Startup to interactive | 3,737 ms | 2,676 ms |
| Sidebar rows / DOM nodes | 106 / 1,877 | 40 / 595 |
| Page switch | 773 ms | 175 ms |
| Typing 30 chars | 4,859 ms | 4,465 ms |
| Library open | 515 ms | ~500 ms |
| Search open | 160 ms | 141 ms |
| New Tab open | 17,967 ms | 564 ms |
| New Tab typing | 29,704 ms | 264 ms |
| Breadcrumb open / N more | 74 / 325 ms | 55 / 303 ms |
| Graph open (nodes) | 1,270 ms (0) | 482 ms (400) |
| Renderer JS heap | 97 MB | 64 MB |
| `listPages()` | 205 ms | 168 ms |
| `search()` / Arabic | 70 / 75 ms | 25 / 23 ms |
| `backlinks()` | 560 ms | 241 ms |
| Graph data load | ~6,963 ms (N+1) | bounded `graphLinks()` |

- The benchmark vault (16,000 pages, 32,000 blocks, 20 databases incl. a 1,000-row one, Arabic + English titles, favorites) was seeded outside Git in `%TEMP%\al-dafter-bench-16k\` and deleted after the proof capture.
- **Verification:** `npm run typecheck` clean; `npm test` **185/185** (31 files); full Playwright E2E **188/188** (`--workers=1`, 0 skipped); `npm run build`, `npm run package:win -- --publish never`, `packaged-smoke.mjs`, `npm run package:ota`, `npm run security:audit` pass; `npm audit --audit-level=high` reports 0 high/critical (10 moderate dev-chain advisories remain).
- **Proof capture:** `%TEMP%\al-dafter-v0100-proof\05-16000-pages-benchmark.png`.

## Polish Pass I verification record (2026-12-10, v0.9.2)

Customize-layout icon, 1:1 Layout Editor, 1:1 Search and the YouTube Electron fix:

- **Layout Editor:** opens below Row 1 (window tabs + native controls remain visible), centered title/preview picker, card-framed canvas capped at 620px and centered on wide screens, live Structure/Tabbed strip, live Page discussions hide/show, live Property icons, live Full width expansion, `Default / Minimal / Off` inline comments, searchable Add-to-page and Add-to-panel popovers with drop previews and exactly eight creatable property types (no Person). Existing drag/reorder/persistence E2E stays green.
- **Search:** Notion placeholder, preview and filter toggles, title-only/location/date/kind/favorites filters (no Created by), recency groups, rich cached preview with cover, floating actions, icon, breadcrumb, title and miniature blocks/tables, footer shortcuts and sort cycle, compact preview-off mode. Zero AI and zero account UI.
- **YouTube:** scoped Referer `https://al-dafter.app/`, file Origin stripped, standard embed URL with `origin`, `playsinline` and `rel=0`; live Electron verification loads the real player with no Error 152-4 or 153.
- **Verification:** `npm run typecheck` clean; `npm test` **185/185** (31 files); full Playwright E2E **188/188** (`--workers=1`, 0 skipped); `npm run build`, `npm run package:win -- --publish never`, `packaged-smoke.mjs`, `npm run package:ota`, `npm run security:audit` pass; `npm audit --audit-level=high` reports 0 high/critical (10 moderate dev-chain advisories remain).
- **Proof captures:** `%TEMP%\al-dafter-v0100-proof\` (customize-layout icon, layout editor parity, search split preview + compact, live YouTube embed).

## Final Polish Pass H verification record (2026-12-09, pre-v0.9.2 audit)

Strict 1:1 re-check of every upgraded area before the release:

- **Found and fixed:** (1) the Side Peek header could wrap `Add to` / `Side peek` / `Center peek` onto two lines at narrow peek widths at 1280 - now a single 44px row with nowrap controls and container-query compaction; (2) the slash menu was slightly off Notion's metrics (304px/29px rows) - now 320px/31px with 8px group spacing, tabular shortcut alignment and the sticky `Close menu esc` footer.
- **Lead audit addendum (5 more fixed):** (3) dark-mode callouts inherited a cream light surface - all 10 colors are now theme-adaptive tints over `--bg` with `--text`; (4) KaTeX rendered its MathML copy visibly - KaTeX CSS is bundled and `.katex-mathml` is sr-only, and the equation input appears only while editing; (5) the toggle chevron showed a gray box at rest - now borderless with a hover tint; (6) Text Table select/multi-select values are tinted Notion pills and the block has no blue focus ring; (7) the `.docx` card says "Rich documents as native blocks" and the compact dropzone keeps all five extension cards visible.
- **Verified clean:** all slash blocks insert/edit/reload, Paste-as Mention/Embed/Bookmark/URL in both themes and after reload, Text Table navigation/Calculate/zero page records, Board/Gallery/Table databases and view settings (no AI), two-tier topbar and distinct core-view icons, breadcrumbs with flush-left scrollable popover and unclipped submenus, Side Peek geometry and overlay clearance (LTR/RTL/F11), Library (no DnD), New Tab split switcher, Sidebar DnD, Layout Editor, Comments, Home, extension import, invisible sidebar resizer, and 1920 fullscreen in light mode.
- **Verification:** `npm run typecheck` clean; `npm test` **185/185** (31 files); full Playwright E2E **186/186** (`--workers=1`, 0 skipped); `npm run build`, `npm run package:win -- --publish never`, `packaged-smoke.mjs`, `npm run package:ota`, `npm run security:audit` pass; `npm audit --audit-level=high` reports 0 high/critical (10 moderate dev-chain advisories remain).
- **Proof pack:** `%TEMP%\al-dafter-v092-final-audit\` (01 slash menu + preview, 02 blocks showcase dark, 02b blocks showcase light, 03 text table, 04 URL paste mention/embed/bookmark, 05 board database, 06 topbar icons + side peek, 07 library + new tab, 08 import extensions, 09 1920 light theme, plus before-02/03/08 from the Pass F pack).

## Final Polish Pass G verification record (2026-12-09, v0.9.1)

Core-view icons and the Notion URL `Paste as` menu:

- **Icons:** Home, Graph, Library and Meetings render their real sidebar glyphs in Row 1 tabs and Row 2 breadcrumbs (no generic document icon); Favorites, Trash, Settings and Database keep theirs. E2E asserts four distinct non-`file-text` icons that match between tab and crumb.
- **Lead audit addendum (4 fixed):** the `Edit link` toolbar no longer overlaps `Paste as` (plain links use the muted Notion underline), YouTube mention/bookmark thumbnails render with a red play badge and an error fallback, and the embed player sends a scoped Referer for YouTube/Vimeo, uses `rel=0`, hides its URL row once embedded and drops the blue focus ring.
- **Paste as:** standalone URL pastes open Mention / Embed (video) / Bookmark / URL with keyboard navigation and Escape. Mention produces a persisted `webMention` chip with a hover preview card; Embed produces a resizable player with hover actions; Bookmark produces a metadata card; URL keeps a hyperlink. Each mode is covered by a live Electron E2E with reload persistence and zero console errors.
- **Metadata:** SSRF-guarded `link:preview` (scheme, credentials, hostname + resolved IP per redirect, 4 s timeout, 256 KB cap, `credentials: omit`) with YouTube oEmbed and deterministic offline fallback; unit tests cover private ranges, `file:`/`javascript:`, YouTube ids, sanitizers and the webMention HTML round-trip.
- **Verification:** `npm run typecheck` clean; `npm test` **185/185** (31 files); full Playwright E2E **183/183** (`--workers=1`, 0 skipped); `npm run build`, `npm run package:win -- --publish never`, `packaged-smoke.mjs`, `npm run package:ota`, `npm run security:audit` pass; `npm audit --audit-level=high` reports 0 high/critical (10 moderate dev-chain advisories remain).
- **Proof captures:** `%TEMP%\al-dafter-pass-g-proof\` (core view tab icons, Paste as menu, mention + hover card, embed + bookmark + plain URL).

## Final Polish Pass F verification record (2026-12-09, v0.9.1)

Slash-menu previews, full block parity and fixes, the Excel-like Text Table, and extension-based import:

- **Slash menu:** custom `NotionSlashMenu` with canonical Notion names/sections, markdown shortcuts, sticky `Close menu esc`, and floating hover/keyboard preview wireframes (auto-flipping at the viewport edge). Zero AI, Beta, connected cloud apps or invented items.
- **Block fixes:** toggle headings persist as `toggleHeading1..4`; collapsed toggles hide children across reloads; text/background colors round-trip on every text block; columns are a real grid with `columnListId` mapped to persisted ids; callout icons/colors are editable; tables keep rich text/widths/header rows; media uploads only downscale images; HTML/Mermaid/Tabs/date/inline equation blocks persist.
- **Text Table:** typed columns, column/row management, filter/sort/search/visibility, Calculate footer, Excel keyboard navigation, stored entirely in the block JSON with zero page records.
- **Import:** extension-only cards (`.md/.txt`, `.html`, `.csv/.tsv`, `.docx`, `.zip`), a real offline DOCX importer producing native blocks, and no disabled "Not available yet" placeholders.
- **Verification:** `npm run typecheck` clean; `npm test` **175/175** (30 files); full Playwright E2E **177/177** (`--workers=1`, 0 skipped); `npm run build`, `npm run package:win -- --publish never`, `packaged-smoke.mjs`, `npm run package:ota`, `npm run security:audit` pass; `npm audit --audit-level=high` reports 0 high/critical (10 moderate dev-chain advisories remain).
- **Proof captures:** `%TEMP%\al-dafter-pass-f-proof\` (slash hover preview, Text Table with Calculate Sum, all blocks working, extension import panel).

## Final Polish Pass E verification record (2026-12-09, v0.9.1)

Frameless topbar overlay audit, 1,600-page performance pass, and full-screen scaling:

- **Side Peek and the titlebar overlay:** the shell right of the sidebar is now `.workspace-column`; Row 1 spans above both the main pane and Side Peek, so the Windows `144 x 40` overlay controls never cover `.peek-header`. Side Peek is `height: 100%`, starts below Row 1, and the sidebar stays visible beside it at desktop widths (verified by E2E geometry plus proof capture).
- **Overlay audit:** Layout Editor top bar reserves `152px` for the controls (draggable bar, no-drag buttons), collapsed sidebar peek starts at `44px`, RTL moves the reservation to the sidebar header, and native fullscreen toggles `html.is-fullscreen` so the reservation collapses when Windows hides the controls. Center Peek, Settings, Search, Share, New Tab, Comments, view-settings and toasts all start below the overlay zone.
- **1,600-page benchmark (live Electron, before -> after):** sidebar rows `1,588 -> 25` and DOM elements `30,344 -> 493`; page switch `1,686 -> 182 ms`; typing `6,748 -> 1,137 ms`; Library open `2,194 -> 428 ms`; New Tab `1,497 -> 542 ms` with `1,604 -> 51` rendered items; Search `661 -> 72 ms`; Graph `1,650 -> 275 ms`. Vault: `backlinks()` `294 -> 74 ms` (single join), `listPages()` ~10 ms, `getPage()` 0.6 ms, `search()` 3.3 ms on 1,600 pages + 5,000 blocks.
- **Optimizations:** O(1) `childrenByParent`/`pageById` maps, collapsed-by-default capped sidebar, virtualized Library, windowed New Tab/breadcrumbs, 400-node Graph render cap, in-place `pages` patching for single-page mutations, memoized view components.
- **Wide screens:** full-width header and panels align with the body; full-page databases are fluid; Home/Library/Meetings scale at 1920 and 2560 widths. Standard pages keep the fluid `min(100%, 1000px)` column and the 40vh cover.
- **Verification:** `npm run typecheck` clean; `npm test` **169/169** (29 files); full Playwright E2E **173/173** (`--workers=1`, 0 skipped); `npm run build`, `npm run package:win -- --publish never`, `packaged-smoke.mjs`, `npm run package:ota`, `npm run security:audit` pass; `npm audit --audit-level=high` reports 0 high/critical (10 moderate dev-chain advisories remain).
- **Proof captures:** `%TEMP%\al-dafter-pass-e-proof\` (Side Peek below topbar, Layout Editor clearance, 1920 full-width page, 1920 database, 1920 sidebar+page+peek, 1,600-page Library/sidebar).

## Final Polish Pass D verification record (2026-12-09, v0.9.1)

Six owner-requested features plus the full release-gate pass:

- **Notion ZIP import above 200 blocks:** the importer inserts blocks in sequential chunks of at most 150 (`insertBlocksChunked`), shared with single-file Markdown/HTML imports. Hardened for real 800+ entry exports: nested `ExportPart-*.zip` flattening (depth 2, 250 MB cap), path-keyed page ids so duplicate-titled subpages stay separate, deduplicated media image blocks, guarded percent-decoding, currency/number CSV cells, non-fatal per-file warnings, 500-character title clamps. Unit and E2E tests import a synthetic 360-block page with zero `VaultError`.
- **Library:** authentic Notion table with a clean bold `Library` heading (no 📚 emoji), blue `New page`, offline filter tabs (`All`, `Favorites`, sidebar sections, `Meetings`, `Databases`; no `Shared`/`Skills`/AI), Filter/Sort/Search/View-options, tri-state select-all, hover row checkboxes, and the `{N} selected | Trash | •••` bulk pill. Rows are deliberately not draggable.
- **Cross-surface drag and drop:** Sidebar rows reorder (blue 2px line), nest (blue ring, auto-expand) or move into a section header with cycle guards; dragging a page into the open editor inserts a real inline subpage block at the blue inter-block line; inline subpage blocks drag back to the Sidebar (moving the page and deleting the old block) and show a hover preview card. `pages.move` gained an optional position for sibling ordering.
- **Static section label:** the clickable `🔒 Private ⌄` badge/popover is replaced by a quiet non-interactive `.topbar-section-label` span showing the page's real sidebar section (resolved through its root ancestor).
- **Two-tier top bar:** Row 1 is logo-only when collapsed, then Back/Forward/Undo/Redo, the tablist and `+`; Row 2 is the breadcrumb trail with Radix hierarchy popovers (section header, `N more`, nested hover submenus) plus the page actions. RTL and narrow widths stay overflow-free.
- **Split New Tab switcher:** `+` and `Ctrl+T` open `Open in new tab...` with `Aa Title only`, `In ⌄`, `+ Filter`, pinned `New page` (↵), recency groups with parent paths, and a live cached right-side preview card. No AI, chat or cloud-account UI.
- **Verification:** `npm run typecheck` clean; `npm test` **168/168** (29 files); full Playwright E2E **168/168** (`--workers=1`, 0 skipped, 0 console errors); `npm run build`, `npm run package:win -- --publish never`, `packaged-smoke.mjs`, `npm run package:ota`, `npm run security:audit` pass; `npm audit --audit-level=high` reports 0 high/critical (10 moderate electron-builder/Capacitor dev-chain advisories remain).
- **Proof captures:** `%TEMP%\al-dafter-pass-d-proof\` (two-tier topbar, collapsed logo-only trigger, nested breadcrumb submenu, New Tab split preview, Library select-all, sidebar↔editor drag proof).

## Final Polish Pass C verification record (2026-12-09, v0.9.1)

Seven owner-reported fixes plus the full bug-hunt/perf/parity pass:

- **Collapsed sidebar:** `.sidebar-resizer` is unmounted while the sidebar is collapsed (`!collapsed && !mobileOpen`), so no stray draggable hairline crosses the page; E2E asserts count `0`.
- **Cover Gallery:** `Color & Gradient` starts with the gradients (the Black→Green solids are gone), the `Unsplash` tab no longer repeats the James Webb/NASA block, and every thumbnail goes through `coverUrl()`; E2E polls `naturalWidth > 0` (`brokenCount === 0`) on both tabs in the packaged `file://` build.
- **Center/Side Peek header actions:** nested popovers portal into the owning dialog's content node (`ModalLayerContext`), so `Add cover`, `Change cover`, `Add icon`, `Add comment` and `Customize layout` all work inside both peek modes and the cover persists. E2E covers Center Peek → Side Peek → reopen.
- **Gallery view:** Notion-style cards with a 156–176px preview canvas (row cover, otherwise a real page-content snippet), a floating top-right `✎ | •••` pill, icon + bold title + property pills in the footer, a matching full-height `+ New page` ghost card, and `Page cover` / `Page content` / `None` in View settings → Card preview.
- **Page Outline Rail:** sticky right-edge tick stack for H1–H4 (widths `16/12/9/7px`), active-heading tracking, hover popover with indented headings, click-to-scroll/focus, auto-hide with no headings, `<960px` viewport or `<820px` editor column. Fixed during the bug-hunt: the rail originally scrolled away with the page (`position: absolute`); it is now a zero-height sticky overlay before the editor. E2E covers ticks, popover, jump and auto-hide.
- **Fluid layout + app zoom:** `.editor-page` is a `container-type: inline-size` container with `--editor-gutter: clamp(20px, 5.6cqi, 56px)` shared by header, body, comments, embedded databases and panels. App zoom is `60%–200%` in exact 10% steps via `Ctrl+=` / `Ctrl+-` / `Ctrl+0` / `Ctrl+Wheel`, persisted as `zoomFactor`, restored once at launch, with a temporary indicator pill. Fixed during the bug-hunt: a late settings-save response could re-apply the previous factor over a newer keypress; the preload is now the single live source of truth.
- **Verification:** `npm run typecheck` clean; `npm test` **153/153** (28 files); full Playwright E2E **163/163** (`--workers=1`, 0 skipped); `npm run build`, `npm run package:win -- --publish never`, `packaged-smoke.mjs`, `npm run package:ota`, `npm run security:audit` and `npm audit --audit-level=high` all pass (10 moderate electron-builder/Capacitor dev-chain advisories remain, no high/critical).
- **Performance benchmark (live Electron, `%TEMP%\al-dafter-perf-report.json`):** cold startup to interactive `.app-shell` **1,978ms**; page switch **169ms** median normal / **197ms** heavy 60-block; BlockNote typing **14.7ms/char** round-trip; 150-row Table first render **363ms** with **28 DOM rows** (virtualized) and scroll frames averaging **76.9ms** against a **40.9ms** idle rAF baseline in the throttled automation window; renderer JS heap **42.6MB → 42.6MB (0MB growth)** across **26** page/database navigations with a **696MB** total working set.
- **Proof captures:** `%TEMP%\al-dafter-final-proof\` (collapsed sidebar, Gallery/Unsplash cover tabs, Center Peek cover menu + applied cover, Gallery content-preview cards, outline rail + hover popover, subpage hover, 120% zoom).

## v0.9.0 verification record (2026-12-06)

- Board views group strictly by the configured property (real options/values, accurate counts, no fake columns, no card repetition); `+ New page` pre-assigns the column value and drag-and-drop persists it.
- Database titles are inline-editable on full and embedded databases and persist through `databases.update`; the title `•••` menu (View database / Edit title / Edit layout / Hide title) works and Hide title is honored.
- Board cards show only real non-empty properties, gain a right-click card menu (open, side peek, duplicate, copy link, delete); gallery badges use real values.
- Layout Editor previews the real database properties; sections reorder, Property group/Page discussions move into the side panel, Structure Simple/Tabbed changes rendering, Apply persists and Cancel discards; Property icons, Inline comments and Database templates toggles are wired to real UI.
- Bundled Noto Color Emoji (consistent emoji on every platform) and offline space covers in the Cover Gallery.
- `npm run typecheck` clean; `npm test` **103/103** unit + integration tests pass; `npx playwright test --workers=1` **169/169** E2E tests pass; `npm run security:audit` passes; Windows NSIS/blockmap and OTA bundle build; packaged smoke passes.
- `npm audit --audit-level=high` reports no high/critical findings; 10 moderate advisories remain in the electron-builder/Capacitor CLI development chain with no non-breaking upstream fix.

## v0.6.0 verification record (2026-12-02)

- `npm run typecheck` clean; `npm test` **82/82** unit + integration tests pass across 16 files.
- `npx playwright test --workers=1` **82/82** end-to-end tests pass, including the block action menu, slash menu, gutter order, breadcrumb block, column moves, whiteboards, multi-select action card, inline sub-pages, page `•••` menu, responsive overflow, and Arabic RTL mirroring.
- Block action menu now portals into `document.body` (never clipped by the page column) and focuses `Search actions…` on open; clicking `Turn into` or `Color` focuses the first submenu row, `ArrowDown` walks the submenu, and `Escape` restores focus to the handle. The multi-select action card keeps the measured `224 × 187px` outer / `192 × 155px` panel geometry.
- New pages are created with an empty title (the UI falls back to `Untitled` for display), matching Notion's fresh-page behavior; the vault no longer rewrites blank titles.
- Desktop (1440×900, 1280×800) and mobile (390×844, 412×915, touch-emulated) screenshots show zero root horizontal overflow and no clipped panels; mobile menus render as scrollable bottom sheets.
- `npm run build`, `npm run package:win -- --publish never`, `npm run package:ota`, and `node scripts/packaged-smoke.mjs` all pass (MCP 24 tools, GUI loads without errors, updater enabled for 0.6.0, P2P encrypted room initialized).
- `npm audit --audit-level=high` reports 0 vulnerabilities; `npm run security:audit` passes on tracked files and release artifacts.
- Remaining limitations are unchanged from the matrix above: Notion's private block ecosystem, licensed fonts, private motion curves, and the excluded AI/auth/team surfaces are not reproduced.

## Sprint 1 — App shell, resizable sidebar, page tree, and top header

### Shell and layout — Observed

| Property | Notion value |
|---|---|
| Body background | `rgb(25, 25, 25)` / `#191919` |
| Body overflow | `hidden` |
| Main background | `rgb(25, 25, 25)` / `#191919` |
| Main text color | `rgb(240, 239, 237)` / `#F0EFEF` |
| Main font stack | `ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI Variable Display", "Segoe UI", Helvetica, "Apple Color Emoji", "Noto Sans Arabic", "Noto Sans Hebrew", Arial, sans-serif, "Segoe UI Emoji", "Segoe UI Symbol"` |
| Main font size / line height | `16px` / `24px` |
| Sidebar width | `270px` |
| Sidebar background | `rgb(32, 32, 32)` / `#202020` |
| Sidebar position | `relative` |
| Sidebar transition | `width 0.2s` |
| Main origin | `x: 270px`, `y: 44px` |
| Main size at reference viewport | `881 × 749px` |
| Scrollbar thumb color | `color(srgb 0.631373 0.619608 0.6 / 0.5)` with transparent track |
| Sidebar resize separator | `12px` wide, full viewport height, `cursor: col-resize`, transparent background |

### Sidebar structure — Observed

- Top utility row: sidebar toggle, Inbox, New page, and Search.
- Search field placeholder: `Search or ask`; keyboard hint: `Ctrl+K`.
- Sidebar navigation tabs: Home, plus two excluded product areas.
- Home panel contains New page, Library, Upcoming events, Shared, and Private.
- Private tree at the reference moment:
  - Sample parent page (expanded)
    - Sample child A
    - Sample database (selected)
    - Sample child B
    - Sample child C
  - Sample page A
  - Sample page B
  - Sample page C
  - Sample note
  - Sample mobile page
- Tree semantics: `role="tree"`, `aria-orientation="vertical"`; pages are `treeitem`s with levels 1 and 2.
- Page rows reveal an `Add a page` control and `Delete, duplicate, and more…` control on hover.
- Sidebar footer: Customize sidebar, workspace switcher, help, and Library/Trash/more.
- Workspace switcher label at reference moment: `<personal workspace name redacted>`.
- Bottom switcher measured at `x: 8px`, `y: 757.5px`, `194 × 28px`.

### Top header — Observed

- Header height: `44px`.
- Breadcrumb on the Sample database database: `🏡 Sample parent page / 🍗 Sample database`.
- Right controls: Share, Copy link, Favorite, Actions.
- Actions menu previously observed on a normal page:
  - Copy link
  - Copy page contents
  - Duplicate
  - Move to
  - Version history
  - Updates & analytics
  - Appearance & layout
  - Excluded AI action
  - Suggest edits
  - Notify me / Mentions
  - Lock page
  - Move to Trash
  - More
- Footer inside the Actions menu showed last-edited timestamp and word count.
- Resolved in AL-Dafter: the Actions menu now includes appearance/font/width controls, lock, duplicate/move/export actions, and supporting interactions; exact private Notion menu chrome is not bundled.

### Search — Observed

- `Ctrl+K` opens `dialog "Search Notion"` with a focused combobox.
- Placeholder: `Search or ask a question in <personal workspace name redacted>…`.
- Search updates instantly; typing `quick` produced Sample note and its Sub Page result.
- Arrow keys keep DOM focus on the combobox and update `aria-activedescendant`; the active result moved from Sample note to Sub Page.
- Enter opened the selected result in the current tab.
- Footer hint: `Ctrl+Enter` — Open in new tab.
- Popup geometry at reference viewport: `1006 × 700px`, `x: 72.5px`, `y: 71.359375px`.
- Popup background: `rgba(32, 32, 32, 0.9)`.
- Popup radius: `20px`.
- Popup shadow: `rgb(56, 56, 54) 0 0 0 1px, rgba(25,25,25,.64) 0 24px 48px 0, rgba(25,25,25,.56) 0 4px 12px 0`.
- Combobox: `16px / 24px`, transparent background, no border, `866 × 24px`.
- Results list: `600px` wide, `295.40625px` high, padding `0 10px`, radius `10px`.
- Result row: `36px` high, `572px` wide, `16px / 24px`.
- The underlying app is visually dimmed by a full-viewport search snapshot layer; the dialog itself remains crisp.

### Collapse, peek, and resize — Observed

- Collapse button changes sidebar container width from `270px` to `0px`; main expands from `x: 270px / 881px` to `x: 0px / 1151px`.
- Collapsed top-left control tooltip: `Lock sidebar open`, shortcut `Ctrl+\`.
- Hovering the collapsed top-left control opens a temporary sidebar overlay without resizing main.
  - Overlay child: `270px` wide, `x: 0px`, `y: 59px`, height `702px`.
  - Hidden state: `x: -250px`, `opacity: 0`.
  - Visible state: `x: 0px`, `opacity: 1`.
  - Transition: `width .2s, opacity .2s, transform .2s`.
  - Container inset border: `rgb(44,44,43) -1px 0 0 0 inset`.
- Resize separator: `12px` wide, full height, `cursor: col-resize`.
- Pointer drag resized sidebar to `474px`; a farther drag reached `600px`.
- `aria-valuenow`: `0` at `270px`, `100` at `600px`.
- Keyboard resize works when separator is focused: ArrowLeft/ArrowRight adjust width; End is ignored.
- Sidebar CSS has no explicit min/max width; observed interactive bounds are `270–600px`.
- Default width restored to `270px` with separator keyboard controls.

### Page tree nesting and favorites — Observed

- Created and later inspected an isolated three-level chain:
  - `ALD Audit Parent` — level 1
  - `ALD Audit Child` — level 2
  - `ALD Audit Grandchild` — level 3
- Tree rows: `30px` high, `239px` wide, `x: 8px`, radius `6px`.
- Row inner typography: `14px / 21px`; text color `rgb(188,186,182)` on the nested row.
- Indentation is padding-inline-start, not row x-offset:
  - Level 1: `8px`
  - Level 2: `16px`
  - Level 3: `24px`
- Expand/collapse arrow hit area: `20 × 20px`, `cursor: pointer`, visible on row hover, hidden otherwise.
- Collapsing a parent removes all descendants from the accessibility tree; re-expanding restores the direct child. Child branch expansion is independent.
- Hover controls: `Open`/`Close`, `Add a page inside`, `Delete, duplicate, and more…`.
- Quick-add on a nested row creates the child in Side Peek while the parent remains the main page.
- Sidebar context menu items:
  - Remove from Favorites / Add to Favorites
  - Copy link
  - Duplicate
  - Rename (`Ctrl+Shift+R`)
  - Move to (`Ctrl+Shift+P`)
  - Move to Trash
  - Open in new tab (`Ctrl+Shift+Enter`)
  - Open in side peek (`Alt+Click`)
- Context menu visual panel: `265px` wide, radius `10px`, background `rgb(37,37,37)`.
- Context menu shadow: `rgb(56,56,54) 0 0 0 1px, rgba(25,25,25,.2) 0 14px 28px -6px, rgba(25,25,25,.118) 0 2px 4px -1px`.
- Menu item: `28px` high, `16px / 24px`, radius `6px`.
- Favoriting Sample database immediately inserted an expanded `Favorites` section between Upcoming events and Shared; Sample database appeared as a level-1 treeitem. Unfavoriting removed the section.
- Nested breadcrumb showed parent as a link and current page as a button: `ALD Audit Parent / ALD Audit Child`.

### Top header measurements — Observed

- Header: `44px` high, `881px` wide at `x: 270px`.
- Breadcrumb current item and action labels: `14px / 16.8px`.
- Edited label color: `rgb(125,122,117)`.
- Share/Copy link/Favorite/Actions text color: `rgb(240,239,237)`.
- Undo/redo keyboard behavior verified on a scratch block:
  - `Ctrl+Z` restored the empty block.
  - `Ctrl+Shift+Z` restored `Undo redo sample`.
- No persistently visible labeled Undo/Redo buttons were found in the reference top bar.

## Sprint 2 — Page cover, icon, title UX, and page settings

### Header controls — Observed

- On a normal page without cover/icon, hovering the title reveals `Add icon`, `Add cover`, and `Add comment`.
- Controls: `28px` high, `14px / 16.8px`, color `rgb(125,122,117)`, transparent background, radius `6px`, horizontal padding `8px`.
- Reveal transition: `opacity .1s`; hidden state is `opacity: 0` but remains in layout.
- Measured widths: Add icon `91.34375px`, Add cover `98.921875px`, Add comment `124.140625px`.
- Title is a rich-text `textbox` with `aria-roledescription="page title"`; empty placeholder is `New page`.

### Icon picker — Observed

- Opening `Add icon` immediately assigned a random emoji on the reference page; `Remove` became available.
- Picker tabs: Emoji, Icons, Upload.
- Controls: Filter input, Random, Remove.
- Emoji categories: Recent, People & Body, Animals & Nature, Food & Drink, Activities, Travel & Places, Objects, Symbols, Flags, Custom, Add.
- Panel: `408 × 390px`, radius `10px`, background `rgb(37,37,37)`.
- Panel shadow: `rgb(56,56,54) 0 0 0 1px, rgba(25,25,25,.2) 0 14px 28px -6px, rgba(25,25,25,.118) 0 2px 4px -1px`.
- Filter input: `14px / 20px`, `288 × 20px`; focused wrapper has a `#2383e2` 1px inset/outline.
- Emoji grid: `393px` content width; cells `32 × 32px`, radius `4px`, font `24px / 36px`, hover background `rgba(255,255,255,.0549)`.
- Typing `rocket` filtered to Rocket plus astronaut variants; selecting Rocket updated the page and breadcrumb.
- Applied page icon measured `78 × 78px`; with no cover it sat at `x: 374px`, `y: 140px`, while the title began at `x: 366px`, `y: 156px`.
- Remove returned the page to no icon.

### Cover — Observed

- Cover picker dialog: `540 × 485px`, radius `10px`, background `rgb(37,37,37)`, same measured popover shadow.
- Tabs: Gallery, Upload, Link, Unsplash; Remove action at the top right.
- Gallery includes Color & Gradient, Textures, Nature, Animals, Art, and artist collections.
- Cover image spans the full main width (`881px` at the reference viewport).
- Cover height is `30vh`, capped at `280px`; at `793px` viewport height it measured `237.890625px`.
- Image uses `object-fit: cover`; default reference position was `50% 80%`.
- Hover action bar: Change, Reposition, Download.
  - Change/Reposition: `24px` high, `14px / 16.8px`, color `rgb(142,139,134)`, radius `4px`.
  - Change width `52.46875px`; Reposition width `67.984375px`; Download hit area `24 × 24px`.
- Reposition mode changes the wrapper cursor to `ns-resize`, displays `Drag image to reposition`, and exposes Save/Cancel position controls.
- Dragging downward changed object position from `center 80%` to `center 70.51%`; Save persisted it.
- Remove in the cover gallery removed the cover and restored `Add cover`.

### Title focus flow — Observed

- On a page with an empty first block, Enter in the title moved the editor's `aria-activedescendant` to that block with caret offset `0`.
- Backspace at the start of that empty first block moved `aria-activedescendant` back to the page title with the caret at the title end.
- The empty block was removed and the blank-page Get started state returned.

### Typography and layout — Observed

Default page at reference viewport:

| Element | Font | Size / line height | Weight | Geometry |
|---|---|---|---|---|
| Title | `ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI Variable Display", "Segoe UI", Helvetica, …` | `40px / 48px` | `700` | `689 × 48px`, `x:366`, `y:156`, padding `0 8px` |
| Body | Same sans stack | `16px / 24px` | `400` | editable leaf `662 × 28px`, `x:372`, padding `2px` |
| Text block wrapper | Same | `16px / 24px` | `400` | max-width `674px`, padding `6px` |
| Page content | Same | `16px / 24px` | `400` | `689px` wide, `x:366` |

Font styles:

| Style | Body | Title |
|---|---|---|
| Default | Sans stack, `16px / 24px` | Sans stack, `40px / 48px` |
| Serif | `Lyon-Text, Georgia, ui-serif, serif`, `17px / 27.2px` | Same serif stack, `40px / 48px` |
| Mono | `iawriter-mono, Nitti, Menlo, Courier, monospace`, `15px / 24px` | Same mono stack, `40px / 48px` |

Small text:

| Style | Body | Title |
|---|---|---|
| Default | `14px / 21px` | `32px / 38.4px` |
| Mono | `14px / 22.4px` | `32px / 38.4px` |

Full width:

- Toggling Full width changed the layout class from `layout` to `layout-wide`.
- Text/page-content geometry remained `689px` at this viewport; the setting is intended to widen media/database blocks rather than the text measure.
- Main remained `881px` wide at `x:270`.

### Appearance submenu — Observed

- Panel: `300 × 287.8125px`, radius `10px`, background `rgb(37,37,37)`, standard measured popover shadow.
- Font style choices: Default, Serif, Mono; each preview tile is `92 × 61px`, radius `4px`.
- Selected font tile text color `rgb(39,131,222)` / `#2782de`.
- Appearance rows: Small text, Full width, Table of contents, Page discussions, Inline comments.
- Small text and Full width use switches.

### Lock page — Observed

- Locking converted the title and body from editable textboxes into a static heading/text.
- While locked, Appearance & layout and Move to Trash were disabled with the description `This page must be unlocked first`.
- Unlocking restored `contenteditable="true"` and the textboxes.

### Pending

- AL-Dafter audit and implementation for all Sprint 2 behavior.
- Exact wide-block geometry difference between `layout` and `layout-wide` should be measured with an image/database in a later block/database sprint.

## Sprint 3 — Block editor core, typing, shortcuts, slash menu, and block types

### Prior live observations

- Slash menu categories observed: Basic blocks, Media, Database.
- Basic commands observed: Text, Heading 1–4, Bulleted list, Numbered list, To-do list, Toggle list, Page, Callout, Quote, Table, Divider, Link to page.
- Media commands observed: Image, Video, Audio, Code, File, Web bookmark.
- Database commands observed: Table view, Board view.
- Slash menu footer: `Close menu` with `esc`.
- Block action menu previously observed on a bookmark:
  - Turn into mention
  - Color
  - Caption
  - Copy link to original
  - Copy link to block
  - Duplicate
  - Move to
  - Delete
  - Comment
  - Suggest edits
  - Excluded AI action
  - Last edited metadata
- Sample note reference page contained headings, paragraphs, checklist items, a sub-page link, and rich web bookmarks.

### Slash menu measurements — Observed

- Placeholder in the active block: `Type to search`.
- Panel: `324 × 317.1875px`, max-height `317.2px`, radius `10px`, background `rgb(37,37,37)`, overflow hidden.
- Panel shadow: `rgb(56,56,54) 0 0 0 1px, rgba(25,25,25,.2) 0 14px 28px -6px, rgba(25,25,25,.118) 0 2px 4px -1px`.
- Option rows: `32px` high, `16px / 24px`, radius `6px`; selected/hover background `rgba(255,255,255,.0549)`.
- Category headers observed: Suggested, Basic blocks, Media, Database; filtered state uses `Filtered results`.
- Footer: `Close menu` with `esc`.
- Filtering `/head` also exposes Toggle heading 1–4 and `Turn into` variants.
- ArrowDown keeps focus in the editor and changes the selected result; Enter selects it.
- Empty block placeholder: `Press / to insert blocks`.

### Core text blocks — Observed

All text leaves use `padding: 2px`; text block wrappers are `674px` wide with `0px` block padding.

| Block | Font size / line height | Weight | Wrapper height in sample |
|---|---|---|---|
| Paragraph | `16px / 24px` | `400` | `40px` |
| Heading 1 | `30px / 39px` | `600` | `79px` |
| Heading 2 | `24px / 31.2px` | `600` | `67.1875px` |
| Heading 3 | `20px / 26px` | `600` | `58px` |
| Heading 4 | `18px / 23.4px` | `600` | `51.390625px` |

### Lists and toggle — Observed

- Bulleted and numbered leaves: `16px / 24px`, padding `2px 0 2px 6px`.
- Nested list block width measured `636px`; indented leaf `598px` wide at `x:430` versus base content `x:372`.
- Numbered sequence is automatic; empty list item exits to normal text.
- Toggle arrow hit area: `24 × 24px`, radius `4px`.
- Toggle arrow SVG: `.8em`, opacity `.5`, `transform .2s ease-out`; collapsed rotation `-90deg`, expanded `0deg`.
- Toggle leaf: `16px / 24px`, padding `2px 0 2px 6px`.
- Empty expanded toggle shows `Empty toggle. Click or drop blocks inside.`
- Toggle headings 1–4 are separate slash commands.

### Callout, quote, and code — Observed

- Callout visual container: `658px` wide in the sample, background `rgb(56,56,54)` / `#383836`, radius `10px`, padding `12px`; icon hit area `24 × 24px`; text leaf `16px / 24px` with `8px` padding.
- Quote inner container: `3px solid rgb(240,239,237)` left border, padding `0 14px`; text leaf `16px / 24px`, padding `0 8px`.
- Code visual container: background `rgba(252,252,252,.03)`, radius `10px`, padding `24px 22px`; inner code area padding `12px 0`.
- Code leaf: `SFMono-Regular, Menlo, Consolas, "PT Mono", "Liberation Mono", Courier, monospace`, `13.6px / 20.4px`, `white-space: pre`, `tab-size: 2`.
- Code hover controls: language dropdown (`80.234375 × 24px`), Copy (`24 × 24px`), Wrap code (`24 × 24px`), block actions (`24 × 24px`).

### Pending reference details

- Exact divider geometry and rich bookmark preview metadata.
- Notion's Space-key Markdown shortcut could not be triggered reliably through the Browser key bridge; AL-Dafter behavior is covered directly by E2E.

## Sprint 3 — AL-Dafter audit, implementation, and verification

### Confirmed gaps found

- Heading sizes/weights/margins did not match the current Notion reference.
- Toggle headings were missing; toggle arrow sizing/animation and empty state differed.
- Callout, quote, and code containers used generic panel styling instead of the measured Notion styles.
- Code blocks lacked language, Copy, Wrap, and Tab indentation.
- Slash menu was a flat `270px` list without categories, descriptions, shortcuts, toggle headings, or database commands.
- Markdown handling expected a trailing space before the Space key event, so shortcuts did not convert reliably.
- Image blocks lacked alignment, width controls, and link input.
- Bookmark cards were narrower and used generic borders/radii.

### Implemented in AL-Dafter

- Heading 1–4 now use `30/39`, `24/31.2`, `20/26`, and `18/23.4` with weight `600` and reference spacing.
- Added Toggle heading 1–4 block kinds, persisted collapsed state, nested-block handling, and `24px` arrow hit areas with `.2s` rotation.
- Callout uses `#383836`, `10px` radius, `12px` padding, `24px` icon control, and `8px` text padding; icon can be changed.
- Quote uses a `3px` text-colored left border and `14px` container / `8px` leaf padding.
- Code uses the measured font stack, `13.6px / 20.4px`, `10px` container radius, `24px 22px` padding, language selector, Copy, Wrap, and Tab indentation.
- Slash menu now uses the measured `324px` / `317px` panel, category headers, descriptions, shortcuts, toggle headings, Page, Table view, and Board view commands.
- Empty block placeholder is now `Press / to insert blocks`.
- Markdown shortcuts now trigger on the Space key event for headings, toggle headings, lists, to-do, quote, divider, and code fences.
- Image blocks support upload or link input, captions, left/center/right alignment, and 50/75/100% widths.
- Bookmark cards now use the reference width, `#383836` border, and `10px` radius.

### Verified in AL-Dafter

- Focused E2E covers heading metrics, list indentation/exit, quote border, toggle nesting/collapse, code language/wrap/Tab, slash positioning, graph links, image alignment/size, whiteboards, and board creation from `/board`.
- Unit coverage persists toggle-heading, callout, code, and image layout settings.
- Browser visual check confirmed the categorized slash panel and clean renderer console.
- Independent review fixes passed: slash keyboard ordering now keeps Text first for bare `/`, prioritizes Board view for `/board`, and retains the Table block for `/table`; partial structured-data edits merge with the latest pending/server state; left/right image alignment matches the controls; Shift+Tab and Escape leave the code editor without trapping focus.
- Final Sprint 3 regression run: `33` unit/integration tests and all `38` end-to-end tests passed on 2026-11-28.

### Remaining Sprint 3 differences

- Rich bookmark previews still depend on manually entered content rather than fetched metadata.
- Divider styling and advanced image crop behavior remain approximate.
- Notion's full icon/emoji library and custom block types are not replicated.

## Sprint 4 — Handles, drag/drop, columns, selection, and floating toolbar

### Live Notion reference measurements — 2026-11-28

- Reference viewport: `1151 × 793px`; sidebar `270px`; main starts at `x: 270px` and is `881px` wide. All measurements below came from a disposable scratch page; no existing user page was modified.
- Block controls are mounted only while a block is hovered. Moving to the page title removes the handle/add controls from the DOM.
- Add-below control: `24 × 24px`, `4px` radius, transparent background, `20 × 20px` plus icon, `pointer` cursor. At the reference position it was `x: 314px`, `y: 229px`.
- Six-dot drag handle: `18 × 24px`, `4px` radius, transparent background, `20 × 20px` icon, `grab` cursor. It was `x: 338px`, `y: 229px`, immediately after the plus control.
- Both controls use tertiary icon color `rgb(125,122,117)`, `background 0.02s ease-in`, and hover/focus background `rgba(255,255,255,0.054902)`. The handle label is “Drag to move, click to open menu”; the plus label is “Click to add below. Alt-click to add a block above”.
- `Ctrl+Shift+ArrowDown` moves the focused block below the next sibling and keeps focus on the moved block. `Ctrl+Shift+ArrowUp` is the inverse interaction; both directions are implemented and verified in AL-Dafter.
- The Browser bridge could activate the handle but its synthetic drag did not reorder Notion blocks, so the transient vertical drop indicator was not directly measurable. This remains an explicit verification gap rather than an invented measurement.
- Two-column list: `674 × 64px`; each column `314 × 40px`; gap `46px`. Columns are flex items with `min-width: 0`, `flex: 0 1 auto`, transparent background, and no border/padding.
- Three-column list: `674 × 64px`; each column `193.984375 × 40px`; both gaps remain `46px`. This confirms fixed gaps with equal fluid column widths.
- Column resize affordance: `46px` fixed-width gap wrapper; centered `4px` line at `inset-inline-start: 21px`; line color `rgba(255,255,235,0.1)`; wrapper `opacity: 0` at rest and `opacity 200ms ease-out` for reveal. The active interaction uses a column-resize cursor.
- Slash `/columns` offers 2, 3, 4, and 5 columns, plus matching “Turn into” commands.
- Keyboard multi-block selection works from a block start with `Shift+ArrowDown`; the native selection covers full text in each selected block. `::selection` is `rgba(35,131,226,0.28)` with text `rgb(240,239,237)`.
- Multi-select shortcuts verified on the same preserved range: `Ctrl+B` applies `font-weight: 600`, `Ctrl+Shift+S` adds `line-through`, and `Ctrl+E` applies inline code. `Ctrl+D` duplicates all selected blocks immediately after the selection in original order.
- Multi-select action card measured with Notion AI present: outer `224 × 349px` with `16px` transparent padding; inner panel `192 × 317px`, `#252525`, `14px` radius, `8px` padding, and shadow `0 0 0 1px #383836, 0 14px 28px -6px rgba(25,25,25,.2), 0 2px 4px -1px rgba(25,25,25,.118)`.
- Non-AI toolbar core: Normal Text row `176 × 28px`; formatting buttons `32 × 28px` with `4px` row gaps; Clear format `28 × 28px`; Comment row `108 × 28px`; separators `160 × 1px` with `rgba(255,255,243,.082)`. Buttons use `14px / 16.8px`, `6px` radius, and the same white `0.054902` hover/focus background with `0.02s` transition. Removing the measured AI sections yields a derived core panel height of `155px` and outer height of `187px`.
- Block handle menu measured with Notion AI present: `265 × 429.40625px`, `#252525`, `10px` radius, same panel shadow; search wrapper `241 × 28px`, `6px` radius, `rgba(252,252,252,.03)`, and `#2383e2` 1px inset/outset focus ring; action rows `257 × 28px`, `6px` radius, `16px / 24px`. AL-Dafter must omit Ask AI and Skills.
- Strict exclusions remain enforced: no Notion AI controls, AI skills, authentication, account, or collaboration UI will be copied.

### Prior AL-Dafter implementation context

- AL-Dafter now uses a Notion-style hover handle plus add-below control and a combined block action menu.
- This was visually checked at `1440 × 900`; no renderer console errors remained.

### Implemented in AL-Dafter

- Added persisted `columnList` blocks with 2–5 fluid columns, fixed `46px` gaps, centered `4px` resize lines, pointer and keyboard resizing, add/delete column controls, and slash `/columns` commands.
- Column children remain ordinary block records with `columnListId` / `columnId` metadata, so autosave, revisions, MCP access, duplication, and mobile APIs continue to use the existing block model.
- Extended block moves with optional `beforeId` and structured-data updates in one SQLite transaction. Desktop IPC, mobile HTTP, preload, shared API, and renderer orchestration all carry the same options.
- Handle and plus controls now use the measured `24 × 24px` / `18 × 24px` geometry, `20px` icons, `4px` radii, exact labels, hover/focus background, and horizontal placement.
- Added vertical drag/drop with before/after insertion indicators, cross-column moves, far-edge column creation, and `Ctrl+Shift+ArrowUp/Down` movement that keeps focus on the moved block.
- Added multi-block selection detection, selection-preserving formatting, bulk duplicate/delete, bulk block-type changes, and `Ctrl+B`, `Ctrl+I`, `Ctrl+U`, `Ctrl+Shift+S`, and `Ctrl+E` shortcuts.
- Replaced the generic formatting strip with the measured non-AI action card: `224 × 187px` outer card, `192 × 155px` panel, `#252525`, `14px` radius, Notion shadow, `28px` controls, separators, block-type menu, formatting rows, Comment, Duplicate, and Delete.
- Added safe `<strike>` sanitization support and MCP `columnList` block-kind support. No AI or account UI was added.
- Independent-review hardening: orphaned column children fall back to top-level rendering; structural writes use fresh revisions; single-range inline formatting wraps only the selected text; column mutations are serialized; failed far-edge moves roll back; locked pages hide column controls; columns stack at mobile widths; block menus provide touch-accessible Move to column actions; keyboard movement awaits persistence before restoring focus; the `18px` visual handle has a `24px` hit target.

### Verified in AL-Dafter

- Focused Electron E2E coverage passes for column creation/editing/resizing/deletion, exact `674px` list / `46px` gap geometry, cross-column and far-edge drag/drop, handle geometry and menus, keyboard reordering, visible drop indicators, multi-block formatting shortcuts, bulk duplicate/transform/delete, partial-range inline code, touch-accessible column moves, mobile stacking, lock behavior, orphan recovery, and exact toolbar geometry.
- Independent review found three high-severity edge cases; all were fixed and a fresh read-only re-review reported no remaining Critical/High blockers.
- Final verification on 2026-11-28: typecheck and production build passed, `34` unit/integration tests passed, and all `42` end-to-end tests passed.

### Remaining Sprint 4 differences

- Notion's transient live drop-indicator CSS could not be captured through the Browser bridge; AL-Dafter uses a `3px #2383e2` insertion line and verifies its behavior in Electron.
- Multi-block formatting applies to whole selected blocks; arbitrary partial text ranges spanning multiple blocks still need refinement for exact Notion selection semantics.
- Column resizing is persisted as relative widths; Notion's licensed fonts and private layout engine are not reproduced.

## Sprint 5 — Databases, peek modes, and themes

### Live Notion reference measurements — 2026-11-29

- Reference viewport: `1151 × 793px`, sidebar `270px`, main `881px` starting at `x: 270px`. Measurements came from a disposable empty database and its row page; the scratch database was trashed afterward and Notion was returned to Sample parent page.
- Empty database table: view starts at `y: 166.390625px`; table content `x: 374px`, width `681px`; header row `36px`; empty/data rows `37px`; default Name column `280px`; added Select column `200px`; header background `#191919`; cell text `14px`, secondary header color `rgb(173,169,163)`; property focus uses a `2px #2383e2` inset overlay at `7%` blue.
- Column resize affordance is a `5 × 36px` hit area with `margin-inline-start: -3px`, `margin-top: -1px`, `cursor: col-resize`, transparent background, and `background 200ms ease-out` to blue while active.
- Property-type picker: `400 × 706.8125px` panel, `10px` radius, `#252525`; search row `28px`; type cells include Text, Number, Select, Multi-select, Status, Date, Person, Files & media, Checkbox, URL, Phone, Email, Relation, Rollup, Formula, Button, ID, Place, Created time, Last edited time, Created by, and Last edited by. AI Autofill, AI Skills, and account/collaboration controls are excluded from AL-Dafter.
- Select options are created from an inline `Type a new option…` field. Assigned Select chip: `20px` height, `4px` radius, `0 6px` padding, `14px / 16.8px`, background `rgba(255,255,243,.082)`.
- List view: content `x: 374px`, width `658px`; item row `30px` with `1px` vertical margins; page icon `22 × 22px`; title `500 14px / 21px`; inline properties align to the row’s trailing edge.
- Calendar view: content `x: 375px`, width `657px`; weekday header `24px`; seven equal columns `93.84375px`; week row `124px`; cell background `#202020`; `1px #383836` right/bottom borders; day numbers `14px / 24px`; today uses `#e56458` with a `24 × 24px` circle. Calendar creation automatically adds a Date property when none exists.
- Side Peek: sidebar collapses; main and peek split `575.5px / 575.5px` at the reference width; peek starts at `x: 575.5px`; separator `12px`; peek title `700 32px / 38.4px`.
- Center Peek: full-viewport overlay `rgba(15,15,15,.8)`; modal `975 × 649px` at `x: 88px`, `y: 72px`; background `#202020`; `12px` radius; shadow `0 0 0 1px #383836, 0 4px 12px -2px rgba(25,25,25,.08)`.
- Full Page uses the normal page shell with no peek overlay.
- Light theme tokens: primary `#fff`, secondary `#f9f8f7`, tertiary `#f0efed`, text `#2c2c2b`, secondary text `#7d7a75`, tertiary text `#a19e99`, border `#e6e5e3`, strong border `#d4d3cf`, interactive hover `#211b170d`, tertiary chip `#2a1c0012`.
- Restored dark theme tokens: primary `#191919`, secondary `#202020`, tertiary `#383836`, text `#f0efed`, secondary text `#ada9a3`, tertiary text `#7d7a75`, border `#383836`, strong border `#5f5e59`, interactive hover `#ffffff0e`, tertiary chip `#fffff315`, accent border `#2783de`.
- Seamless writing reference: no Add block button exists; clicking the empty-page text region focuses the editor root; typing creates text immediately; Enter continues with an empty block; focused contenteditable has `outline: none` and `box-shadow: none`.

### Prior AL-Dafter implementation context

- Saved Table/Board/Gallery views and per-view property filters already existed.
- Database property types were limited to Text, Status, Date, Number, and Checkbox.
- List/Calendar views, Side/Center Peek, Full Page peek selection, and exact database/theme micro-interactions were missing.

### Implemented in AL-Dafter

- Expanded database properties to Text, Number, Select, Multi-select, Status, Date, Person, Files & media, Checkbox, URL, Phone, Email, Relation, Rollup, Formula, Button, ID, Place, Created time, Last edited time, Created by, and Last edited by. Property names, types, options, and widths persist through desktop IPC, mobile HTTP, and MCP.
- Added a property editor with type/options/width controls and transactional property deletion that removes orphaned cell values.
- Table headers now use measured `36px` geometry, `14px` property labels, `5 × 36px` resize hit areas, pointer and keyboard resizing, and persisted widths.
- Added List view with `30px` rows, `22px` icons, `14px / 21px` titles, and trailing inline properties.
- Added Calendar view with weekday headers, `124px` cells, `#383836` grid lines, month navigation, weekend toggling, dated row chips, No date grouping, and automatic Date-property creation.
- Added editable Side Peek and Center Peek plus Full Page navigation for database rows. Side Peek uses a resizable split layout; Center Peek uses the measured `975 × 649px`, `12px`-radius modal and dimmed backdrop.
- Updated global dark/light tokens to the measured Notion palette and added theme-aware database, calendar, property editor, and peek styling.
- Removed the explicit page Add block button and block-editor focus outline. Clicking blank page canvas now focuses or creates a text block, with Enter continuing naturally.
- Independent-review hardening: database timestamps advance monotonically; property deletion increments row revisions and clears removed values; stale row writes cannot resurrect deleted properties; schemas over 50 properties are rejected; dirty Peek titles commit on cleanup; blank editing is constrained to Peek bounds; view/column mutations are serialized; light property-editor contrast and mobile positioning are corrected.

### Verified in AL-Dafter

- Typecheck and `36` unit/integration tests pass.
- Focused Electron E2E passes for property creation/editing/resizing, light/dark database styling, List/Calendar geometry and date creation, editable Side/Center Peek and Full Page, and seamless click-to-type writing.
- Independent re-review confirmed all Sprint 5 hardening fixes and reported no remaining Critical/High blockers.
- Final current-tree regression on 2026-11-29: production build/typecheck passed, `36` unit/integration tests passed, and all `46` end-to-end tests passed.

### Remaining Sprint 5 differences

- Relation and Rollup are persisted property types but do not yet compute cross-database relationships or aggregates.
- Formula currently supports a stored display value rather than Notion's full expression language.
- Person/Created by/Last edited by use local single-user values because authentication and accounts are intentionally excluded.
- Files & media stores links/data references but does not yet provide Notion's full upload manager.

## Sprint 1 — AL-Dafter audit, implementation, and verification

### Confirmed gaps found

- Sidebar was fixed at `248px`; Notion default is `270px` with `270–600px` interactive resizing.
- Collapsed sidebar disappeared completely; Notion keeps a `0px` container and opens a `270px` temporary peek overlay.
- Sidebar typography and spacing were smaller than the reference.
- Favorites was a navigation button rather than a dynamic sidebar section.
- Sidebar rows exposed only quick-add and Trash; Notion uses quick-add plus a combined actions menu.
- Quick Find was `900px` wide with an `8px` radius; Notion uses up to `1006px`, `20px` radius, and active-descendant keyboard selection.
- Breadcrumb parent was plain text instead of a navigation link.
- Side peek is not implemented; this remains a Sprint 5 dependency.

### Implemented in AL-Dafter

- Sidebar default width is now `270px`; pointer and keyboard resizing support `270–600px` and persist `sidebarWidth` in settings.
- Added a `12px` `col-resize` separator with ARIA range values.
- Collapsed sidebar now has a `0px` layout footprint and a `270px` hover/focus peek overlay with the measured `.2s` transitions.
- Updated sidebar search, navigation, section headings, tree rows, arrows, and hover action hit areas to the measured Notion sizes.
- Added a dynamic Favorites section that mirrors the Private tree without removing the original page.
- Added a keyboard-accessible sidebar page menu: Favorite, Copy link, Duplicate, Rename, Move to, Move to Trash.
- Quick Find now uses the measured `1006px / 700px / 20px` popup geometry and shadow, `16px` search input, active-descendant result semantics, and larger result rows.
- Breadcrumb parents are now clickable.
- Top bar height is `44px`; breadcrumbs and action labels use `14px / 16.8px`.

### Verified in AL-Dafter

- Reference viewport `1151 × 793`: sidebar `270px`, main `x: 270px`, resizer `12px`.
- Pointer resize from `280px` to `430px` passed.
- `Ctrl+\` collapse produced sidebar width `0` and main `x: 0`; pointer hover opened the peek overlay; click restored `430px`.
- Favorite/unfavorite dynamically added/removed the Favorites section.
- Sidebar menu initial focus, ArrowDown navigation, and Escape dismissal passed.
- Quick Find measured `1006 × 700px`, radius `20px`, and the exact Notion shadow; filtering and active-descendant semantics passed.
- No renderer console errors in the visual check.
- Focused E2E coverage added in `tests/e2e/app.spec.ts`.
- Final Sprint 1 regression run: `31` unit/integration tests and `35` end-to-end tests passed.
- Also fixed an intermittent database field-merge race found by the full suite: saving a dirty title now merges against the latest row and preserves remotely updated Status cells; the conflict test passed three repeated runs and the full suite.

### Remaining Sprint 1 differences

- AL-Dafter intentionally retains the user-requested multi-page tab strip; Notion's reference shell does not have it.
- Side Peek behavior is deferred to Sprint 5.
- Search filter controls and preview styling are close but not yet pixel-identical.
- Sidebar row width differs slightly because AL-Dafter reserves space for its scrollbar and tab/navigation controls.

## Sprint 2 — AL-Dafter audit, implementation, and verification

### Confirmed gaps found

- Page icons were mandatory and the picker was a small static emoji grid with no filter/remove flow.
- Covers were fixed at `180px`, used a slider for repositioning, and lacked Gallery/Upload/Link tabs.
- Title/body typography did not support Serif or Mono.
- Small text, Full width, and Lock page did not exist.
- Backspace on an empty first block deleted it without returning focus to the title.
- Page appearance changes could race pending block autosaves and render stale empty content when locking.

### Implemented in AL-Dafter

- Schema v6 adds persisted `fontStyle`, `smallText`, `fullWidth`, and `locked` page fields; MCP can update them.
- New pages start without an icon; icons can be added, filtered, randomized, changed, and removed.
- Icon picker now uses the measured `408 × 390px` panel, `32px` cells, search field, Random, and Remove.
- Covers now use `30vh` with `280px` cap, full-width cropping, top-right Change/Reposition/Download actions, and drag-to-reposition with Save/Cancel.
- Cover picker has Gallery, Upload, and Link tabs plus Remove; upload supports images up to 5 MB.
- Header actions use the measured `14px / 16.8px` style and hover reveal.
- Title uses `40px / 48px`; Default body `16px / 24px`, Serif `17px / 27.2px`, Mono `15px / 24px`.
- Small text uses `14px` body and `32px / 38.4px` title.
- Full width applies the `layout-wide` behavior to media/whiteboard/table/embed blocks while retaining the text measure.
- Appearance & layout submenu supports Default/Serif/Mono, Small text, and Full width.
- Lock page renders static title/blocks, hides editing controls, and disables Appearance & layout.
- Backspace on an empty first block now removes it and returns focus to the title.
- Appearance/lock changes flush and refresh pending block edits before changing page state.

### Verified in AL-Dafter

- Icon add/filter/remove flow passed; icon hit area measured `78 × 78px`.
- Cover measured `881 × 237.890625px` at the reference viewport.
- Drag reposition changed the saved background position; Upload and Remove flows passed.
- Title Enter/Backspace focus flow passed.
- Serif measured `17px / 27.2px`; Mono `15px / 24px`; Small text `14px / 22.4px`; title `32px / 38.4px`.
- Full width class persisted; Lock/Unlock preserved `Body sample` and persisted settings.
- Added schema/unit coverage and a focused end-to-end test.
- Final Sprint 2 regression run: `32` unit/integration tests and `36` end-to-end tests passed.

### Remaining Sprint 2 differences

- Icon picker does not yet support custom icon upload or Notion's full icon library.
- Full-width text geometry matches the reference; wide-block geometry still needs image/database-specific verification.
- Lock is enforced in the renderer; external MCP writes are not yet blocked by lock state.
- Serif/Mono use fallback font stacks rather than Notion's licensed `Lyon-Text` and `iawriter-mono` fonts.

## Phase 2 — advanced Notion parity reference (2026-11-29)

### Scope and cleanup

- Explored the logged-in Notion web app on disposable scratch content only. No Notion AI, authentication, account, member, permission, billing, or collaboration action was invoked.
- The Phase 2 scratch page `<scratch id redacted>` was moved to Trash after exploration. Restore and read-only Trash preview were verified; the page remains in Trash for the normal retention period.
- Notion was returned to Sample parent page. The temporary `notion-phase2-snapshot.txt` accessibility dump was removed.
- Exact live measurements below supplement the official [keyboard shortcuts](https://www.notion.com/help/keyboard-shortcuts), [writing and editing](https://www.notion.com/help/writing-and-editing-basics), [math equations](https://www.notion.com/help/math-equations), [synced blocks](https://www.notion.com/help/synced-blocks), [links and backlinks](https://www.notion.com/help/create-links-and-backlinks), [database views](https://www.notion.com/help/views-filters-and-sorts), [table view](https://www.notion.com/help/tables), [gallery view](https://www.notion.com/help/galleries), [timeline view](https://www.notion.com/help/timelines), and [database templates](https://www.notion.com/help/database-templates) references.

### Advanced blocks and typography

- Toggle headings render in `.notion-header-block`. A toggle H1 used an `H2` element with `aria-roledescription="heading level 1"`, `font-weight: 600`, `font-size: 30px`, and `line-height: 39px`.
- Toggle arrow hit area is `24 × 24px` with `4px` radius. Its SVG uses `transform .2s ease-out`; closed is `rotateZ(-90deg)` and open is `rotateZ(0deg)`. Accessible labels are `Open` and `Close`.
- Empty toggle placeholder is `Empty toggle. Click or drop blocks inside.` Keyboard documentation uses `Ctrl+Alt+T` to expand/coll all toggles in a toggle list.
- Block equations use a `Equation (LaTeX)` input, live KaTeX preview above the source, syntax-token spans, and `display="block"`. Measured KaTeX font was `19.36px / 23.232px KaTeX_Main, "Times New Roman", serif`.
- Invalid `\invalid{` removed the preview and displayed `KaTeX parse error: Undefined control sequence: \invalid at position 1: \̲i̲n̲v̲a̲l̲i̲d{`. The saved block uses a `620 × 32px` error surface at the reference width, `4px 8px` padding, dark background `rgb(80, 44, 41)`, and normal `16px / 24px` text.
- Inline equations are created with `$$equation$$`, `Ctrl+Shift+E`, or the `√x` formatting action. Clicking an existing inline equation opens the live input; arrow navigation can open and close it. Copying inline LaTeX yields source code. A single-dollar synthetic-keyboard test consumed the delimiters but did not reliably render, so the documented `$$` and shortcut paths are the acceptance target.
- TOC block has `8px` padding, transparent background, no border, and `16px / 24px` links in tertiary text `rgb(125, 122, 117)`. Measured rows were `704 × 30.1875px` with no padding/margin. Entries are stable block anchors such as `#<block-id>` and include the page title plus heading blocks.
- Synced blocks render as `.notion-transclusion_container-block` with no permanent border in the idle state. Empty content occupies one `40px` text row. Hover exposes `Editing original`, drag, and add-below controls. Official behavior requires one editable original, copy/reference propagation, `Unsync`, and `Unsync all`; source deletion and >10-copy deletion have destructive edge cases that AL-Dafter must handle explicitly.
- Five-column layout at a `720px` page measure uses five `107.1875px` columns and four fixed `46px` spacer elements. Columns use `flex: 0 0 auto`, `min-width: 0`, and `12px 0` vertical padding. The slash menu offers 2, 3, 4, and 5 columns.
- Media slash results are Image, Video, Audio, Code, File, and Web bookmark. A bookmark starts with `Paste in https://…`, `Create bookmark`, and `Create a visual bookmark from a link.`
- Created bookmark card: outer block `720 × 172px` with `8px` padding; inner link `704 × 156px`, `10px` radius, `1px solid rgb(56, 56, 54)`, dark translucent background `color(srgb 1 1 1 / .054902)`. Preview image measured `184.40625 × 154px`; favicon `21.296875 × 21.296875px`.
- Quote default is `16px / 24px`. The block action menu exposes `Quote size → Default | Large`. Large quote measured `19.2px / 28.8px`, `8px` padding, and a `3px` inline-start border with `14px` inline padding.
- File, audio, video, and image upload UI was identified but no arbitrary local file was uploaded. Their empty-state and upload-manager parity remains an implementation verification item.

### Inline editing, clipboard, history, and navigation

- `@` opens a mention menu containing date/reminder actions plus page results with icon, title, and parent context. Account/member invitation results are intentionally excluded from AL-Dafter.
- `[[` opens the page-link menu first, including `Add new sub-page` and `Add new page in…`. Selecting Sample parent page created a canonical `.notion-page-mention-token` anchor with text `Sample parent page`, measured `138.046875 × 21px`, normal text color, transparent background, and no padding.
- Page mentions update their displayed title when the target page is renamed. `Link to page` blocks affect sidebar hierarchy; inline `@` and `[[` mentions do not.
- Live `Ctrl+Z` removed the inserted mention and left `@`; `Ctrl+Shift+Z` restored `Sample parent page`, confirming the expected undo/redo path.
- Official multi-block behavior: `Esc` selects the current block; `Ctrl+A` once selects that block; Shift+Up/Down expands selection; `Ctrl+D` duplicates; `Ctrl+/` edits selected blocks; `Ctrl+Shift+Arrow` moves selected blocks. Desktop margin drag selects whole/multiple blocks, while in-block drag supports partial rich text across paragraphs, lists, and callouts.
- Rich clipboard acceptance target: internal block payload first, then sanitized HTML and plain-text fallback; preserve inline formatting, lists, checklists, links, mentions, math source, media references, and multi-block order. Cut/delete/duplicate/move must be atomic and undoable.
- Navigation shortcuts: `Ctrl+P/K` search/jump, `Ctrl+L` copy page URL, `Ctrl+[` back, `Ctrl+]` forward, `Ctrl+N` new page, `Ctrl+T` new tab, `Ctrl+Shift+T` reopen closed tab, `Ctrl+Shift+L` theme toggle, and `Ctrl+K/J` previous/next database row while in Peek.

### Page lifecycle, Trash, import, and export

- Lock page removes all `contenteditable=true` nodes, disables New page, and exposes `Locked` plus `Re-lock`. Notion offers `Unlock for me` and `Unlock for everyone`; AL-Dafter is single-user and will expose one explicit unlock action. Lock must be enforced in Vault mutation methods, not only the renderer.
- Page Actions contains Copy link, Copy page contents, Duplicate, Move to, Version history, Appearance & layout, Lock page, Move to Trash, and More. AI/collaboration entries were not used.
- More contains Undo, Import, Export, and Open in Windows app. Export dialog offers `PDF`, `HTML`, and `Markdown & CSV`; controls include Database views, Page content, Include subpages, and Create folders for subpages.
- Import supports drag/drop ZIP, CSV, PDF, text, Markdown, HTML, DOCX, and EPUB. ZIP converts each contained file into its own page and accepts up to 5 GB. No import file was submitted.
- Trash has `Search pages in Trash`, Last edited by, In, and Teamspaces filters. Search is applied with Enter. Each row exposes Restore page and Permanently delete; footer states `Once a page has been in Trash for 30 days, it will be automatically deleted`.
- Trashed page preview is read-only and shows mover/time, permanent-deletion countdown, Restore page, Permanently delete, and the saved content. Restoring the Phase 2 scratch page returned it to the sidebar; it was subsequently trashed again.
- Backlinks appear above the title only when present. Sample parent page showed `1 backlink`; the popup was `500 × 69.1875px`, heading `Linked to this page` at `12px / 16px`, and a source-page link with a block anchor. Backlinks must be generated from canonical mention/link indexes, not title text alone.

### Databases and keyboard grid

- Inline Table creation exposes `Name`, `Add property`, `New page`; table header is `36px`, body rows `37px`, and the inline view uses `0px 96px 15px` outer padding at the reference width.
- View settings include Layout, Property visibility, Filter, Sort, Group, Conditional color, Copy link to view, Edit properties, Lock database, and More settings. Inline database controls appear on hover.
- Add view offers Table, Board, Gallery, List, Chart, Dashboard, Timeline, Feed, Map, Calendar, Form, and New data source. Phase 2 implements Gallery and Timeline; AI/automation/form/dashboard extras are out of scope.
- Filter builder starts with `Filter by…` and `Add advanced filter`. Advanced filters create rule groups with property/operator/value controls and support nested AND/OR groups up to three layers.
- Sort builder uses `Sort by…`, direction (`Sort A → Z` observed), remove-rule, and delete-sort actions. Multiple sorts are reordered by drag handles and evaluated in order.
- Group supports property grouping, subgrouping, manual/alphabetical/ascending group order, hidden groups, and hide-empty-groups.
- Table calculations are per column: Count all, Count values, Count unique values, Count empty, Count not empty, Percent empty, Percent not empty, Earliest date, Latest date, Date range, plus Sum, Average, Median, Min, Max, and Range for Number properties. Calculations operate on the filtered result set.
- Row templates are created from the New dropdown via `+ New template`. A template stores property defaults and full page content; new rows copy that content and remain independently editable. Repeating/nested template scheduling is outside the requested v0.2.0 local scope.
- Gallery empty card measured `321 × 40px`, `10px` radius, `9px 14px 8px` padding, and a `1px` inset-like shadow `rgba(255,255,235,.1) 0 0 0 1px`. Gallery settings expose Page content/Page cover/Files & media preview, Medium card size, Fit media, and Compact/List card layout. Gallery opens Center peek by default.
- Timeline automatically added a Date property when none existed. It rendered an eight-month horizontal canvas of `9151px`, a `32px` month-header row, `28px` day cells inside `40px` day columns, `36px` item rows, `Month`, `Today`, and `Manage in Calendar`. Timeline opens Side peek by default and supports Show table, Show timeline by Date, load limit, date-range resizing, and timeframe changes.
- Keyboard grid acceptance target: arrow-key roving focus across rows/columns, Enter to edit/open, Escape to return to the grid, Tab/Shift+Tab traversal, `Ctrl+R` fill right, `Ctrl+D` fill down for multi-cell selection, and `Ctrl+/` bulk row actions. Full synthetic grid navigation was not separately live-verified.

### Phase 2 AL-Dafter audit targets

- Advanced blocks: add KaTeX inline/block rendering, stable TOC anchors, validated quote variants, typed bookmark/file/media views, synced-block source/reference integrity, and transactional 3–5 column membership repair.
- Inline/clipboard/history: canonical mention anchors, backlink index, internal rich clipboard MIME, atomic multi-block operations, coalesced inverse-operation journal, and full undo/redo including deleted IDs and positions.
- Page lifecycle: Trash-inclusive search, read-only Trashed preview, root-only Trash listing, restore, permanent delete/empty Trash with referential cleanup, Vault-enforced lock, lossless block serializers/parsers, HTML/PDF export, and atomic Markdown/HTML import.
- Databases: persisted Timeline, nested filter AST and evaluator, ordered multi-sort, generic grouping/subgrouping, typed aggregations, row templates, and keyboard grid navigation. Preserve per-view settings and serialized mutation semantics from Sprint 5.
- Highest-risk integrity seams: synced-source deletion/cycles, column membership, atomic block batches, Trash/database-row links, stale mention indexes, large media versus the mobile `1 MB` request limit, and concurrent whole-view writes.

### Pinned sidebar footer — live reference and AL-Dafter implementation

- Reference footer is a fixed `44px`-high flex row with `padding: 0 8px`, `gap: 2px`, `flex-shrink: 0`, and a `1px` top divider. It does not grow or wrap when the sidebar narrows.
- **Owner ruling (2026-12-04, final):** the sidebar footer is our custom offline footer
  `Mostafa Taher ⌄ ? 2x2` — dynamic workspace name with chevron and sync dot, Help/shortcuts
  icon, and Quick-actions 2x2 grid. The generic Templates/Import/Trash/Help footer was reverted.
- The footer is a fixed `44px` row with `padding: 0 8px`, `gap: 2px`, `flex-shrink: 0`, and a `1px` divider. The workspace title truncates with ellipsis at the `270px` minimum; the two icon buttons stay `28 × 28px` and never clip.
- Light colours: divider `rgb(240, 239, 237)`, title `rgb(95, 94, 89)`, icons `rgb(125, 122, 117)`. Dark: divider `rgb(44, 44, 43)`, title `rgb(188, 186, 182)`, icons `rgb(173, 169, 163)`.
- Footer popovers open upward with a `4px` gap from the trigger, `10px` surface radius, `6px` item radius, and `28px` menu rows. The Help surface measured `260 × 291.40625px` at minimum sidebar width and ended at the Help trigger's top edge. The Library/Trash/more surface measured `240 × 181px` at `293px` sidebar width. The workspace menu surface is `284px` wide.
- AL-Dafter now uses the same `44px` footer geometry, `22px` workspace icon, `28px` desktop icon targets, exact light/dark footer colors, and ellipsis truncation. The old stacked Customize/Trash/settings/profile rows were removed.
- Workspace name opens offline Notebook settings, Customize sidebar, and Updates. Help opens local shortcuts, current update status, Check for updates, Update settings, and Export & backup. The grid icon opens Templates, Import, Export, and Trash; Templates creates Blank, Meeting notes, Reading list, or Weekly plan pages locally.
- No Sign In, Sign Up, Log Out, account switching, member, permission, billing, collaboration, or Notion AI action was added. Footer menus explicitly remain local and account-free.
- Focused Electron verification passed at `1151 × 793` with `270px` and `430px` sidebars, light/dark themes, long-title truncation, non-overlapping icon targets, upward popover geometry, keyboard focus/Escape behavior, all quick actions, template creation, and a `390px` mobile-width popover bound check.
- Advanced database verification also passed for nested filters, ordered multi-sort, grouping, aggregations, Timeline, roving grid focus, and the full row-template save/reuse/delete lifecycle. Database toolbar popovers are now mutually exclusive so one surface cannot intercept another control.

## Serverless end-to-end-encrypted P2P sync — 2026-11-29

- Replaced the old LAN host/device-token sync path with a login-free room model. A device generates a 16-byte room ID and 32-byte encryption key; the copyable `ADP2P1.<roomId>.<encryptionKey>` code and QR contain both. Credentials are stored locally and are never included in workspace snapshots.
- The existing Settings sync layout is preserved: status card, QR pairing card, text pairing field, connected-device cards, reconnect/force-sync, and unpair/reset controls. Mobile uses the official Capacitor barcode scanner; desktop accepts a pasted code or QR image. No Sign In, Sign Up, Log Out, account switching, member, permission, billing, or Notion AI UI was added.
- `Y.Doc` is the canonical CRDT bridge. Pages and block content use shared maps and `Y.Text`; block metadata, database definitions, column order, row cells, and comments use nested CRDT maps/arrays. Local snapshot diffs use common-prefix/suffix text edits so concurrent offline character edits merge instead of overwriting whole blocks.
- Incremental Yjs updates are persisted in SQLite schema v7 `sync_docs(room_id, state, updated_at)` on Electron. The Android and web adapters persist the same snapshot and CRDT state in IndexedDB with a synchronous localStorage recovery copy. A fresh-runtime persistence test verifies pages, blocks, indentation, and sync state survive restart; a browser E2E test confirms the app boots and persists with zero `/api/` requests.
- Every local Yjs update is encrypted with AES-256-GCM using a PBKDF2-SHA256 key derived from the pairing secret and room ID (100,000 iterations). Only encrypted envelopes enter the WebRTC wire document. y-webrtc also receives the room secret to encrypt signaling and BroadcastChannel traffic.
- Primary transport is `y-webrtc` with public STUN and public signaling relays. Live relay probes on 2026-11-29 found `signaling.yjs.dev` unavailable and the EU relay returning 503, so AL-Dafter automatically starts a PeerJS public-cloud signaling fallback after two seconds without y-webrtc peers. The fallback uses the same encrypted Yjs envelopes and direct WebRTC data channels; no custom signaling or storage server is deployed or required.
- PeerJS uses an alphanumeric room-derived host ID with host election/retry. The host relays encrypted envelopes between paired devices; content remains end-to-end encrypted and is never stored by the signaling service. Local-network WebRTC host candidates are used when available.
- The sidebar footer shows a subtle live sync dot; Settings shows `Synced • N peers online`, `Waiting for peers`, `Offline`, `Syncing…`, or an error state with Reconnect, Force sync, and Unpair actions.
- Existing inline `@` / `[[` links, backlinks, synced blocks, database relations, and page models are unchanged. They continue to use the same IDs and content underneath the CRDT layer.
- Independent-review hardening adds per-room initialization, in-flight room-switch draining, baseline-diff merging for local mutations that finish during remote decryption, sticky decryption-error status, atomic IndexedDB multi-store persistence, nested block-metadata maps, host-only PeerJS relay without client echo loops, repeated-OTA-rollback protection, and a CI guard against republishing an existing version tag. Regression tests cover room restoration, wrong-key isolation, queued local/remote merges, three-peer host relay, concurrent metadata keys, and rollback behavior.
- Known limitation: block HTML is synchronized as `Y.Text`. Concurrent plain-text edits merge correctly, but simultaneous rich-text formatting changes to the same serialized HTML block can duplicate visible content. Structured rich-text CRDT modeling is not part of this release.
- Verification passed: pairing-code round trips, AES-GCM wrong-key isolation, two offline peers merging the same block and different database cells, SQLite snapshot materialization/state persistence, IndexedDB restart persistence, and a real two-Electron-peer WebRTC test that created a page on one peer, synced its block content, then synced an edit back to the first peer.
- References: [Yjs document updates](https://docs.yjs.dev/api/document-updates), [y-webrtc](https://github.com/yjs/y-webrtc), [PeerJS](https://peerjs.com/docs/), [Capacitor Barcode Scanner](https://capacitorjs.com/docs/apis/barcode-scanner), and [Capacitor security guidance](https://capacitorjs.com/docs/guides/security).

## Gemini-style sidebar toggle and update guardrails — 2026-11-30

- Removed the AL-Dafter logo from the page header next to the page icon/title. The expanded sidebar header now shows only the collapse icon and existing sidebar actions.
- When collapsed, the far-left top-bar trigger shows the AL-Dafter logo at rest and swaps to the open-sidebar icon on hover or keyboard focus with the tooltip `Open sidebar • Ctrl+\`. Touch devices show the open-sidebar icon directly. The trigger is `32 × 32px` on desktop and `44 × 44px` on mobile.
- Added E2E assertions for the resting logo, hover swap, removal of the header logo, expanded collapse-only header, light/dark themes, and mobile backdrop behavior.
- Added staged remote web OTA schema 2: HTTPS GitHub manifest → checksummed `web-bundle.zip` → per-asset SHA-256 verification → staged cache → timestamped IndexedDB backup/edit flush → explicit apply. The previous bundle remains available for rollback.
- Native installation now requires a successful timestamped SQLite backup immediately before `quitAndInstall`; automatic install-on-quit is disabled so it cannot bypass the backup.
- Update traffic remains read-only HTTPS GET with no analytics, telemetry, request bodies, device identifiers, signing keys, or machine binding.
- Added `AGENTS.md`, `CLAUDE.md`, `docs/ARCHITECTURE.md`, `docs/DEVELOPER_GUIDE.md`, and a rewritten root `README.md` with exact commands, architecture diagrams, file maps, and release recipes.
- Native Electron/Capacitor v0.2.0 binaries do not contain the new web-OTA client. The lightweight bundle updates HTTPS/PWA clients; already-installed native v0.2.0 apps require a native installer for native code changes.
- v0.2.5 candidate verification passed: `59` unit/integration tests, `58` end-to-end tests (`55` Electron plus `3` web OTA), zero known high/critical dependency vulnerabilities, Android Capacitor sync, Windows NSIS packaging, packaged MCP/GUI/updater/P2P smoke, and a compressed OTA bundle with `123` verified assets.
- GitHub release assets are public but do not send browser CORS headers, and raw branch URLs are CDN-cached. OTA-only CI publishes the identical manifest/ZIP/checksums to the GitHub Release and `ota` branch; clients fetch the fresh manifest through the public GitHub Contents API and download the immutable versioned ZIP from `raw.githubusercontent.com`, with no tokens or custom secrets.

## v0.3.0 live Desktop/Browser parity and public-release audit — 2026-11-30

- Inspected the running Notion Desktop app (`Notion.exe` 45.3.1 shell, app package 7.44.1) and the logged-in Notion browser workspace. Desktop screenshots confirmed the cover banner, overlapping page icon, title hierarchy, and hover-revealed `Change` / `Reposition` controls.
- Browser computed styles measured the icon picker at `408 × 192px` in Upload mode, `10px` radius, Notion's layered popover shadow, three `28px` tabs (`Emoji`, `Icons`, `Upload`), `Remove`, search, random, skin-tone, category, vector-icon, and color controls. A normal no-cover page used a `78 × 78px` icon, `96px` top margin, `40px / 48px` title, and a `40px` icon-to-title gap.
- Rebuilt AL-Dafter's page header geometry to match those relationships: no-cover icons align with the content column; cover icons overlap the cover boundary by half their height; hover controls fade in without layout jumps. The icon picker now has all three tabs, vector tint colors, recent emoji, skin tones, custom upload, and image URLs.
- Added chunked local assets (`asset:<sha256>`) in SQLite schema v8, IndexedDB v3, and Yjs maps. Uploads are downscaled when possible, split into 24 KiB chunks, encrypted by the existing P2P layer, reassembled locally, and kept out of localStorage recovery backups.
- Rebuilt Home as a live dashboard with editable greeting, autosaving quick notes, recent pages, database-backed tasks, favorites, widget visibility, and reordering. Settings now covers every section without an Account label, restores failed profile/workspace drafts, subscribes to update status, handles install errors, fixes mobile navigation focus/inert behavior, preserves CSV identifiers, and rejects oversized Markdown imports instead of truncating them.
- Preserved intentional custom designs: no logo beside the page title; Gemini-style resting-logo/open-icon trigger; floating rounded sidebar peek with grace delay; Graph view; QR/text pairing UI; inline `@` / `[[` links; no AI; no authentication/accounts. The custom offline footer is retained (owner's final ruling).
- Public-repository remediation removed personal defaults, private workspace names/IDs, personal seed notes, credential-like seed text, and personal/third-party cover artwork. Generic generated covers and demo content replace them. `.gitignore` now blocks databases, userData, backups, keys, environment files, archives, APKs, captures, and local media.
- Added `scripts/security-audit.mjs` and CI gates for tracked files plus Windows/Linux/Android/OTA artifacts. The audit rejects database magic bytes, forbidden paths, token/private-key/pairing payloads, Android secret assignments, and local user paths without printing secret values. Large artifacts are scanned in overlapping chunks; unsupported ZIP methods fail closed.
- Release-blocking review fixes serialized P2P polling, removed a CRDT persistence feedback loop, added renderer flush acknowledgment before native backups, bounded hostile asset chunk indexes, verified asset SHA-256 hashes, sanitized browser/mobile HTML, made Home saves atomic and synchronized, prevented stale settings reads and sidebar save echoes from overwriting newer local state, and repaired artifact-audit gates.

## Release status — 2026-11-30

- The previous lightweight release was [AL-Dafter v0.2.5 OTA](https://github.com/Mostafa-Taher-git/Al-Dafter/releases/tag/v0.2.5) at `de96213`, containing only `web-bundle.zip`, `ota-manifest.json`, and `SHA256SUMS`. The [OTA-only CI run](https://github.com/Mostafa-Taher-git/Al-Dafter/actions/runs/46330693814) passed while Windows/Linux/Android jobs were skipped.
- Live verification fetched the v0.2.5 manifest through the public GitHub Contents API, downloaded the immutable ZIP from the public `ota` branch, verified its SHA-256, installed it in Chromium, and loaded the AL-Dafter app shell without page errors.
- The previous full native release was [AL-Dafter v0.2.0](https://github.com/Mostafa-Taher-git/Al-Dafter/releases/tag/v0.2.0) at `ccd1cb6`, with Windows installer/blockmap, Linux AppImage/deb, signed Android APK, web OTA bundle, update metadata, and checksums.
- The unified [Build AL-Dafter run](https://github.com/Mostafa-Taher-git/Al-Dafter/actions/runs/46319581863) passed every job: prepare, Windows, Linux, Android, web OTA, and release. Windows/Linux E2E and the packaged Windows smoke test passed in CI.
- Local verification passed: `55` unit/integration tests, `57` end-to-end tests (`55` Electron plus `2` web OTA), production audit with zero known vulnerabilities, Android Capacitor sync, Windows NSIS packaging, and the packaged Windows smoke test covering `24` MCP tools, GUI startup, updater support, and encrypted P2P room initialization.
- Linux AppImage/deb packaging was verified on the GitHub Ubuntu runner because the Windows host does not provide `mksquashfs`.
- Local v0.3.0/v0.3.1 verification passed: `75` unit/integration tests, `63` end-to-end tests (`60` Electron plus `3` web OTA), typecheck/build, Android Capacitor sync, Windows NSIS packaging, packaged MCP/GUI/updater/P2P smoke, zero known high/critical dependency vulnerabilities, and zero-leak audits for the tracked tree, Windows artifacts, and OTA bundle. Windows packaging now excludes dependency coverage/source-map artifacts.
- Linux AppImage/deb packaging and the complete v0.3.0 release matrix are verified by GitHub Actions after the final push.
- [AL-Dafter v0.3.0](https://github.com/Mostafa-Taher-git/Al-Dafter/releases/tag/v0.3.0) was published at `c2e58fe`; the [full matrix run](https://github.com/Mostafa-Taher-git/Al-Dafter/actions/runs/46422605991) passed prepare, Windows, Linux, Android, web OTA, and release. Assets include the Windows installer/blockmap, Linux AppImage/deb, signed Android APK, `web-bundle.zip`, `ota-manifest.json`, update metadata, and `SHA256SUMS`.
- The v0.3.0 public OTA manifest and immutable ZIP were fetched through the GitHub Contents API/raw branch, and the downloaded release bundle matched both the manifest SHA-256 and `SHA256SUMS`.
- [AL-Dafter v0.3.1](https://github.com/Mostafa-Taher-git/Al-Dafter/releases/tag/v0.3.1) was published at `6e3d077`; the [patch matrix run](https://github.com/Mostafa-Taher-git/Al-Dafter/actions/runs/46429432403) passed every job. It contains the final sidebar resize save-token fix and the same complete Windows/Linux/Android/OTA asset set.
- The v0.3.1 public OTA ZIP returned HTTP 200 with `Access-Control-Allow-Origin: *`; the downloaded bundle matched the manifest SHA-256, size, and `SHA256SUMS`. `latest-linux.yml` confirms an embedded AppImage blockmap (`blockMapSize: 119615`).

## Change log

- 2026-11-28: Created benchmark and recorded initial shell/sidebar/header measurements plus prior live observations.
- 2026-11-28: Completed Sprint 1 live exploration, documented exact behavior/styles, implemented shell/sidebar/search/header parity, and added focused browser verification.
- 2026-11-28: Completed Sprint 2 live exploration and implemented page icon, cover, title focus, font/layout, and lock parity with schema v6 persistence.
- 2026-11-28: Completed Sprint 3 live exploration and implemented core block typography, shortcuts, slash categories, toggle headings, code controls, and image layout parity.
- 2026-11-28: Completed Sprint 4 live exploration, implemented handles/drag-and-drop/columns/multi-block selection/floating toolbar parity, hardened review findings, and verified `34` unit plus `42` end-to-end tests.
- 2026-11-29: Completed Sprint 5 live exploration, implemented database properties/resizing, List/Calendar, editable peek modes, theme parity, and seamless click-to-type writing; added the final Gap & Defect Matrix and hardened concurrency/mobile/accessibility findings.
- 2026-11-29: Implemented Phase 2 advanced blocks, clipboard/history, Trash/lock/import/export/backlinks, advanced database query views and row templates; rebuilt the pinned sidebar footer from live light/dark and minimum-width measurements with offline-only popovers and quick actions.
- 2026-11-29: Added serverless Yjs/WebRTC sync with AES-GCM room encryption, SQLite/IndexedDB persistence, QR/text pairing, live peer status, PeerJS relay fallback, and the unified Windows/Linux/Android/OTA release workflow.
- 2026-11-30: Hardened P2P room restoration, local/remote mutation merging, atomic IndexedDB persistence, PeerJS relay, OTA rollback, and CI publishing; passed the full matrix and published AL-Dafter v0.2.0 for Windows, Linux, Android, and web OTA.
- 2026-11-30: Implemented the Gemini-style collapsed sidebar logo/open-icon toggle, staged checksummed ZIP web OTA with pre-activation flush/backup, native pre-install SQLite backups, OTA-only CI releases, and comprehensive agent/developer documentation.
- 2026-11-30: Published v0.2.5 OTA through the public GitHub Contents API plus immutable `ota` branch ZIP mirror, verified CORS and SHA-256 end to end, and confirmed a live Chromium install from the published bundle.
- 2026-11-30: Completed the v0.3.0 Desktop/Browser parity overhaul: floating sidebar peek, exact icon/cover geometry, three-tab icon picker, chunked local assets, live Home widgets, Settings repairs, zero-leak repository remediation, and release-artifact security gates.
- 2026-11-30: Published v0.3.0 for Windows, Linux, Android, and web OTA, then published v0.3.1 with the final independent-review sidebar resize fix and verified its complete release matrix and OTA mirror.
- 2026-12-01: v0.5.0 interactive Notion-parity overhaul. Sidebar top now matches the live browser reference: 20px AL-Dafter logo + collapse on the left, offline Inbox + compose on the right, a rounded `Search` pill with `Ctrl K`, and a horizontal `Home | Graph | Meetings` nav row. Added an offline **Meetings** hub (month calendar + meeting-note pages, zero AI). Fixed new-page flow (empty block now sits immediately below the H1 and title Enter focuses it), comments/composer vs editor-block vertical flow (no overlap), and cover hover actions (moved beside, never over, the page icon). Gutter `+` now inserts below and auto-opens the slash menu (Alt+click inserts above), the six-dot handle menu adds `Copy link to block` alongside Turn into/Color/Comment/Move/Delete, and drag reorder/column drop is preserved. Recent emojis reject `asset:`/vector refs and the picker is overflow-hidden. Database view `+` opens a Notion `Add a new view` grid (Table/Board/Gallery/List/Calendar/Timeline) that adds live views; tables use full-bleed hairlines, subtle `Calculate`, clean status pills and a split `New | ▾`; embedded databases expand to the wide canvas. Added 9 v0.5 E2E tests and verified 1280×800 + 1440×900 screenshots with zero root overflow at 1440/1024/720.
- 2026-11-30: v0.4.1 visual-verification pass (vision-enabled). Confirmed live Notion Desktop cover+icon geometry. Fixed page cover rendering blank because `coverUrl`/`useAssetUrl` returned root-relative `/covers/…` that Electron resolved against `file:///D:/`; both now emit absolute renderer URLs. Added Notion Color & Gradient solid/gradient cover swatches alongside Upload/Link. Centered the page measure at the measured `689px` content and increased cover icon→title spacing. Date and status popovers now portal to `document.body` with viewport-clamped fixed positioning so `.table-scroll` cannot clip them. Verified bottom-center toast above the Settings modal. Screenshots at 1280×800 and 1366×768 inspected across Home, page cover+icon, icon picker, cover gallery, `•••` menu, inline subpage hover preview, database table/status/date, Settings, and toast.
- 2026-11-30: v0.4.0 repair pass (1:1 live-Notion page mirror, no invented UI). Fixed app-viewport bottom cutoff + sidebar-footer overflow (locked 100vh shell, `min-height:0`); toasts render in a top-level portal at bottom-center with highest z-index; removed literal `{name}` (Home interpolates local profile name); removed `Delete or move database...` so every page incl. starter pages + pages with inline databases/subpages trashes/deletes with cascade; Settings modal locks background + resize splitter, `height:min(82vh,720px)`, independent internal scroll, invented CONNECTIONS `Emoji` tab removed; database toolbar unclipped, `min-width:120px` incl. `Done`/`Calculate`, horizontal scroll; date cells blank when unset + `Nov 30, 2026` + clean calendar popover; select/status cells are clean pills (no native `<select>` arrows) + Notion option picker + option creation; exact page customization menu (Font / Small text / Full width / Lock page / Copy link / Duplicate / Undo / Import / Export / Move to Trash); 3-tab icon picker `Emojis`|`Icons`|`Custom` + `Remove` + `Random` + skin-tone + search; Notion cover Gallery incl. Color & Gradient + curated + Upload + Link + vertical `Reposition`; unified single document scroll for cover + icon + title + blocks with pinned 44px topbar; removed fake `Subpages` box; added inline `page` block kind (`/page` or `+`, drag-reorderable) + hover Page Preview card; NO Notion AI, NO auth/accounts, local-first, serverless E2E-encrypted Yjs+WebRTC P2P QR/text pairing preserved.
