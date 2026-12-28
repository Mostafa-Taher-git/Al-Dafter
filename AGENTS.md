# AGENTS.md

## Project identity

AL-Dafter is a private, offline-first, local-first Notion-style personal workspace for Windows, Linux, Android, and HTTPS/PWA browsers. One person owns the workspace. The product deliberately has no accounts, authentication, cloud workspace, or AI features.

Core philosophy:

- Local data is authoritative and stays on the user's device.
- Sync is optional, direct, and end-to-end encrypted peer-to-peer.
- The interface should feel like Notion while preserving the exclusions below.
- Other AI agents may control the app through the local MCP server; that does not make AI an in-app feature.
- Ship only after typecheck, tests, build, security audit, and relevant E2E/package checks pass.

## Non-negotiable rules

- **NO AI features.** Never add AI chat, AI prompts, AI buttons, summarizers, agents, or model calls inside the app.
- **NO authentication or accounts.** Never add Sign In, Sign Up, Log Out, account switching, members, permissions, billing, or cloud user identity.
- **NO custom storage backend.** Do not add a self-hosted sync server, database API, or cloud workspace. Data remains local and syncs directly through Yjs/WebRTC.
- **Permanent emoji exclusion list (`src/shared/emoji-filter.ts`).** Never re-add excluded emojis/symbols blocked by `src/shared/emoji-filter.ts` into `IconPicker.tsx`, `emoji-shortcodes.ts`, BlockNote's aliased `@blocknote/core/emoji-data` (`src/renderer/components/blocknote-emoji-data.ts`), reactions, custom emojis, or vault/CRDT icon paths. `tests/emoji-filter.test.ts` permanently enforces this invariant.
- **NO secrets in Git.** Never commit or print GitHub tokens, Android keystores/passwords, pairing secrets, `.env` values, or user vault data.
- **NO silent data loss.** Do not replace the SQLite/IndexedDB abstraction with installation-directory storage. Do not apply an update before the pre-update backup succeeds.
- **NO unsigned assumptions at boundaries.** Validate manifests, paths, URLs, IPC payloads, and remote update metadata before use.
- **DO preserve existing linking.** Inline `@` mentions, `[[` links, backlinks, synced blocks, and database relations must keep working through the CRDT layer.
- **DO ask before destructive or external actions** unless the user has already authorized the specific release/push/publish operation.

## Tech stack and runtime matrix

| Area | Version / technology | Role |
| --- | --- | --- |
| Runtime | Node.js 24 required (E2E loader); CI uses Node 24 | Builds, tests, MCP, release scripts |
| Desktop shell | Electron `45.5.0` | Sandboxed renderer, context isolation, narrow preload IPC |
| UI | React `19.3.1`, TypeScript `5.9.3` | Renderer and shared contracts |
| Editor | BlockNote `0.57.1` (`@blocknote/core`, `@blocknote/react`, `@blocknote/ariakit`) | Inline block editor with a local schema; `@blocknote/xl-ai` is never installed |
| Overlays | Radix UI primitives | Dialogs, alert dialogs, popovers, dropdown menus, selects, tooltips |
| Database engine | TanStack Table `8.21.3`, TanStack Virtual `3.14.32`, dnd-kit `6.3.1` | Virtualized table rows, property-based board drag/drop |
| Build | Vite `8.3.8`, electron-vite `6.0.0` | Main/preload/renderer bundles |
| Desktop storage | `node:sqlite`, WAL, schema v13 | Pages, blocks, databases, rows, comments, settings, per-room CRDT state, binary BLOB local assets |
| Web/mobile storage | IndexedDB v4 plus localStorage recovery copy | Atomic multi-store persistence, backups, and binary `Uint8Array` local assets |
| Mobile | Capacitor `8.6.3`; Android min SDK 26, compile/target SDK 36 | Native Android wrapper and barcode scanner |
| CRDT | Yjs `13.6.33` | Shared maps, text, arrays, incremental updates |
| P2P transport | y-webrtc `10.3.0`, PeerJS `1.5.5` fallback | Public STUN/signaling discovery and direct WebRTC data channels |
| P2P crypto | AES-256-GCM; PBKDF2-SHA256, 100,000 iterations | Encrypted update envelopes derived from pairing secret + room ID |
| Native updates | electron-updater `6.8.11` | GitHub HTTPS release metadata and differential installer download |
| Packaging | electron-builder `26.18.0` | Windows NSIS/blockmap and Linux AppImage/deb |
| OTA | Service worker, Cache Storage, SHA-256 | Staged HTTPS web-bundle ZIP update and rollback |
| MCP | `@modelcontextprotocol/server` / client `2.4.0` | Local agent control surface |
| Tests | Vitest `5.1.2`, Playwright `1.65.1` | Unit/integration and Electron/browser E2E |

## Exact development and verification commands

Run from the repository root.

```bash
npm ci
npm run dev
npm run typecheck
npm test
npm run verify
npm run build
npm run build:mobile
npm run package:win -- --publish never
npm run package:linux -- --publish never
npm run package:ota
npm run security:audit
npm audit --audit-level=high
```

E2E:

```bash
npx playwright install chromium
npm run test:e2e -- --workers=1
```

If Chromium is installed in the project's custom Windows location:

```bash
PLAYWRIGHT_BROWSERS_PATH="D:/playwright-browsers" npm run test:e2e -- --workers=1
```

Node 24 is required to load the E2E suite: on Node 22 the `sanitize-html`/`entities`
ESM graph fails with `request for './Parser.js' is from a module not been linked`.
Where Node 24 is not the default, run the Playwright CLI with it directly:

```bash
PLAYWRIGHT_BROWSERS_PATH="D:/playwright-browsers" npx -y node@24 ./node_modules/@playwright/test/cli.js test --workers=1
```

The Electron launch helpers in `tests/e2e/*.spec.ts` clear `ELECTRON_RUN_AS_NODE`
before launching; agent shells often set it to `1`, which otherwise makes every
E2E test fail instantly with `Process failed to launch!`.

Packaged Windows smoke:

```bash
npm run package:win -- --publish never
node scripts/packaged-smoke.mjs
```

There is no separate lint script. Do not claim lint passed.

## Critical invariants and gotchas

Current release: v0.24.0 (2026-12-28). The sidebar has no Recents section; the four
protected nav views are Home, Graph, Library and Meetings. Page chrome follows the
transparent-whiteboard / taller-cover / dedicated hover-row / Center-Peek / Customize-layout
rules below.

### Layout and chrome (owner-corrected rules)

- **Page width is fluid, never a rigid 720px box.** The header and body use `width: 100%`
  with a responsive `max-width` (`min(100%, 1000px)` standard mode) and 56px horizontal
  padding, so the column grows and shrinks smoothly with the window at every
  desktop, tablet and mobile width without clipping or horizontal scroll. `720px` is a
  Notion measurement, not a layout constant; do not reintroduce it as a fixed column.
- **Full width is per page and persisted.** The `•••` → Appearance & layout → Full width
  switch must expand header, body, blocks and media to the full available viewport width
  and restore standard width when turned off.
- **The sidebar footer is our custom offline footer** (`Mostafa Taher ⌄ ? 2x2`): the
  dynamic workspace button with chevron and sync dot, a Help/shortcuts icon, and the
  Quick-actions 2x2 grid. It stays 44px high, responsive and free of cloud/auth/AI items.
  Do not replace it with a generic Notion Templates/Import/Trash/Help footer.
- **Four non-erasable core views:** `Home`, `Graph`, `Library` and `Meetings` live in the
  horizontal nav row, cannot be trashed or moved, and share the same polished, responsive
  styling. Every other page, nested subpage and database row stays cleanly deletable.
- **Sidebar header buttons never shrink or clip.** Inbox and New page are `flex: 0 0 29px`
  in the header and stay visible/clickable in expanded, collapsed/peek, RTL and narrow
  states; the Inbox popover is viewport-anchored in peek mode and closes on Escape.

### Page chrome upgrade (v0.8.0)

- **Whiteboard is transparent and freely resizable.** The canvas and frame inherit the page
  background in light/dark/peek; the 1px frame has right, bottom and corner drag handles
  that persist `width`/`height` in block data (SQLite + Yjs). The floating toolbar carries
  select/pan/pen/shapes/arrow/text/sticky/eraser, Notion palette swatches, zoom, undo/redo.
- **Cover is taller:** `clamp(320px, 40vh, 380px)` on desktop (owner-locked: 40vh, never shrink
  back to Notion's default height) and proportionally shorter on mobile, with `object-fit: cover`
  and vertical drag Reposition preserved. `tests/e2e/notion-parity.spec.ts` asserts the height.
  Cover picker tabs are Gallery (core colors + bundled Notion space photos + curated local covers),
  Upload, Link and Unsplash. Icon picker tabs are Emojis (skin tones + search), Icons (vector set +
  color palette) and Upload (custom image, Ctrl+V paste, Remove).
- **The above-title hover strip is a flow row, never absolute.** `Add icon`, `Add cover`,
  `Add comment`, `Customize layout` and the backlinks chip occupy their own height above the
  title in standard, full-width, center/side peek and RTL layouts.
- **Add inside page opens Center Peek.** Only a parented `+` opens a new subpage in Center
  Peek; a top-level New page still opens the full page. Peek header has ⤢ Expand, Add-to
  parent selector, Copy link, Favorite, •••, side/center switch and Close. Empty pages show
  only Database / Templates / Import / ••• — never Ask AI, transcription or cloud sharing.
- **Customize layout is per page and per database.** Full width, Small text, Page lock,
  Icon/Cover/Description visibility, property display mode/reorder/pin/visibility, and
  discussions/backlinks/subpages modules are persisted in `pages.layout_json` and in the
  database `viewConfig` so every row inherits schema rules. Rapid toggles merge into the
  freshest stored layout instead of overwriting each other.

### Targeted chrome fixes (v0.8.2)

- **Sidebar resize is invisible:** `.sidebar-resizer` has a transparent background and a
  neutral hairline only on hover; it never shows a blue bar. Every modal backdrop
  (Center Peek, settings, search, move dialog, confirm) sits above the sidebar, resizer and
  footer and disables their pointer events while open.
- **Footer is a text/vector badge inside the sidebar flex column** with no `<img>`, so no
  broken-image glyph can appear in packaged builds.
- **Customize layout opens the dedicated full-page Layout Editor** (top bar with Preview and
  Apply, draggable wireframe canvas, right Page settings), not a dropdown. The hover-strip
  button uses the Notion layout-grid glyph and ghost hover styling.
- **Cover Gallery contains only valid Color & Gradient and curated covers** — no texture or
  dark placeholder swatches. The emoji picker uses a hand-button skin-tone popover and a
  bottom category bar with section headers.
- **Get started with is bottom-centered** and returns when an emptied page's live DOM is
  blank. A one-way `hasLocalContent` latch must never keep the blank state hidden after
  clearing text; direct IndexedDB flushes refresh the shell's PageDetail.

### Master parity pass (v0.8.3)

- Renderer dropdowns use the `NotionSelect` shell, now built on **Radix Select**
  (`@radix-ui/react-select`, v0.9.1): portaled to `document.body`, collision-aware, fully
  keyboard-navigable, with option groups flattened from fragments. **No native `<select>`
  remains in the app**; the hidden-native-select shim was removed and E2E tests drive the
  Radix trigger and options directly.
- The text selection toolbar is one horizontal pill with separators and clamped placement;
  board columns/cards use tinted containers, hover-revealed header actions, a floating card
  action pill with peek and •••, tinted New page, and RTL-aware offsets.
- Empty page comment bars dismiss via ×, Escape or click-away and vanish when the last
  comment is removed. Notion ZIP import restores folder hierarchy, strips 32-hex UUIDs,
  resolves page links, uploads local media, imports CSV as databases, reports progress and
  preserves UTF-8/Arabic names.
- App icons come from a transparent master: all PNG corner pixels and every 32-bit ICO frame
  have alpha 0. `npm run icons` asserts this, and `tests/icons.test.ts` rechecks it.
- The canonical master is `assets/al-dafter-logo.png` (copied to `assets/al-dafter-logo-transparent.png`
  and `src/renderer/assets/`). `npm run icons` regenerates ICO/ICNS, public PWA/favicon,
  Android launcher/splash and all PNG sizes; the original handoff file is deleted after use.

### Database and layout truth pass (v0.9.0)

- **Boards group only by the configured property.** Never invent `Not started / In progress /
  Done` columns and never repeat a row in every column. Columns are the property's options plus
  values actually present in rows (plus an empty bucket); counts are per column (including 0);
  the tinted `+ New page` at the bottom of a column pre-assigns that column's value; the main
  `New` button pre-fills the first option of the database's status/select property; dragging a
  card writes the group value to SQLite and refreshes counts.
- `normalizeViewConfig` in `vault-helpers.ts` **preserves** the requested `groupBy`; the renderer
  validates it against real columns instead of overwriting it with `status`.
- **Database titles are inline-editable** (h1 full page, h2 embedded) and persist through
  `databases.update` (vault → IPC → preload → shared API → local API). The `•••` menu is the
  full Notion database menu (search, `Database · <ActiveView>` header, Turn into page, Edit icon,
  Favorites, Lock, Rename, Merge with CSV, View database / Open as page / new tab / side peek,
  Copy link, Duplicate and Move to flyouts, Edit title, confirmed Move to Trash, Last edited
  footer, trailing Edit layout / Hide title), and Hide title is actually honored.
- View tabs have a real view menu (click the active tab or right-click any tab): inline Rename,
  Display as (all view types), Lock/Unlock, Duplicate, Copy link to view, Open as full page and
  Delete, with at least one view always kept.
- Board cards show only real non-empty properties (an unchecked checkbox is never rendered as
  `false`); right-click opens the card menu (open, side peek, duplicate, copy link, delete).
- Gallery badges use real property values (no hardcoded `year`/`term`); no database-name
  special-casing for titles or descriptions.
- **Layout Editor uses the real database properties.** Heading is pinned first; other sections
  reorder by drag; Property group and Page discussions can be dropped into the side panel and
  moved back; `Structure` Tabbed renders panel modules as tabs while Simple stacks them;
  `Apply` persists to SQLite, `Cancel` discards the draft.
- `layout.propertyIcons`, `layout.inlineComments` and `layout.databaseTemplates` are wired to
  real UI (table property icons, selection-toolbar Comment, row-template menu items).
- Emoji use system color emoji fonts (`"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`) through `--font-emoji` (the broken HTML `NotoColorEmoji.ttf` stub was removed in `v0.15.2`, eliminating Chromium OTS warnings).

### Editor and live-sync truth pass (Phase 4)

- **BlockNote is the only editor.** `src/renderer/components/editor/` owns the schema, persistence bridge, custom blocks and the native transparent Whiteboard. The legacy `BlockEditor.tsx`, `block-editor-interactions.ts`, `WhiteboardView.tsx`, `BlockExtras.tsx` and `editor-shared.tsx` are permanently deleted; do not resurrect contenteditable adapters.
- **Authentic heading scale.** `.blocknote-workspace` headings are H1 `30px`, H2 `24px`, H3 `20px`, H4 `16px` at `line-height: 1.3` / weight `600`, with `24/18/14/10px` top margins; `.small-text` scales them to `26/21/18/14px`. Never reintroduce the flat `16px` inline-content override. `tests/e2e/blocknote-whiteboard.spec.ts` asserts H1 `>= 28px`.
- **Synced blocks are one group.** The vault's `updateBlock` resolves the sync root, rewrites content on the root and every copy in one transaction, and normalizes `syncSourceId`/`syncOriginal` (root stores no source id). The editor tags an inserted original with its own id; duplicated blocks become copies. The mounted editor refreshes sibling copies from the page detail; never add a second renderer-side propagation that would fight the vault's revision bumps.
- **External updates merge in place when idle.** `al-dafter:p2p-synced` refreshes the open page detail, and `BlockNoteWorkspaceEditor` reconciles the mounted document only when `!dirty`. The merge guard is monotonic: a fetched detail whose block revision is not newer than the local baseline is a normalized echo of our own save and is ignored. After replacing blocks it adopts the editor's exact round-trip as the baseline so it cannot write back normalization-only changes. Never reconcile mid-keystroke or overwrite a draft with an older snapshot.
- **Known limits to keep documented:** one embedded database renders per page (`pageDatabase` is the first database bound to the page); BlockNote's rich-text model round-trips through sanitized HTML, so concurrent rich-text formatting of the same block can still duplicate content.

### Final Polish Pass C (v0.9.1)

- **Collapsed sidebar has no resizer.** `.sidebar-resizer` mounts only while the sidebar is expanded (`!isMobile && !collapsed && !mobileOpen`); never leave a draggable hairline over the page when collapsed. `tests/e2e/shell.spec.ts` asserts count `0`.
- **Cover gallery integrity.** `Gallery → Color & Gradient` starts with `COVER_GRADIENTS`; the solid Black→Green swatches (`COVER_SOLIDS`) are permanently removed. The `Unsplash` tab does not repeat the James Webb/NASA block (those live in Gallery), and every cover thumbnail goes through `coverUrl(cover.value)` so no `<img>` is broken in packaged `file://` builds. `tests/e2e/ui-upgrade.spec.ts` polls `naturalWidth > 0` on both tabs.
- **Nested popovers inside modals stay in the dialog focus scope.** `NotionDialog` provides its content node through `ModalLayerContext`, and `NotionPopover` portals into it by default. Without that, Radix's focus scope pulls focus back and the popover closes instantly. Do not portal a popover out of its owning dialog.
- **Gallery cards are Notion Gallery.** Each card has a preview canvas: the row cover when `cardPreview === 'cover'` and a cover exists, otherwise real page-content preview lines from `gallery-preview.ts`; `cardPreview` is `Page cover` / `Page content` / `None`. A floating top-right `✎ | •••` pill sits inside the preview, the footer keeps icon + bold title + property pills, and the `+ New page` ghost card matches sibling height.
- **Page Outline Rail is sticky, not scrolled away.** `PageOutlineRail` is a zero-height sticky overlay at the top of `.blocknote-workspace` (before the editor) with H1–H4 tick widths `16/12/9/7px`, active-heading tracking, a hover popover, and click-to-scroll/focus. It auto-hides with no headings, viewport `< 960px`, or editor column `< 820px` (narrow peeks). Never move it back into normal flow or after the editor.
- **App zoom is one source of truth.** The preload owns the live factor (`webFrame.setZoomFactor`, clamped `0.6–2.0`, step `0.1`); `zoomFactor` persists in app settings and is restored exactly once after settings load. Never re-apply a persisted factor on every settings change: a late save response would overwrite a newer keypress. `Ctrl+=` / `Ctrl+-` / `Ctrl+0` / `Ctrl+Wheel` all route through the preload, with a temporary `zoom-indicator` pill. `Ctrl+Shift+0` stays a block-kind shortcut.
- **Fluid container-aware page width.** `.editor-page` is `container-type: inline-size` with `--editor-gutter: clamp(20px, 5.6cqi, 56px)`; header, body, comments, embedded databases and panels all read that gutter. Page width stays `min(100%, 1000px)` in standard mode and `100%` in Full width, so content scales with the window, sidebar and peek instead of a fixed `720px`/`56px` box.

### Polish Pass D (post-v0.9.1)

- **Large Notion ZIP imports are chunked and resilient.** `insertBlocksChunked()` (`src/renderer/notion-import.ts`, also used by single-file MD/HTML imports in `SettingsView.tsx`) inserts sequentially in chunks of at most 150 blocks, so the vault's 200-block `blocks:insert` limit can never abort an import. Nested `ExportPart-*.zip` entries flatten recursively (max depth 2, 250 MB uncompressed cap); `pageIds` are keyed by normalized full entry path (duplicate-titled subpages in different folders never clobber each other) with a title index kept for `[[links]]`; media image blocks are deduplicated per asset reference; `decodeURIComponent` is guarded; CSV currency/thousands values parse to numbers; per-file failures become non-fatal warnings; page titles clamp to 500 characters. `markdownToBlocks` no longer rejects documents above 500 blocks.
- **Two-tier Notion desktop top bar.** Row 1 (`topbar-tab-row`) holds the logo-only collapsed-sidebar trigger, `<` Back, `>` Forward, `↶` Undo, `↷` Redo, the open-tab tablist and `+` New Tab. Row 2 (`topbar-page-row`) holds the interactive breadcrumb trail, a quiet static `.topbar-section-label` (a non-interactive `<span>`; the old `private-badge` button/popover is gone), and the page actions (`Edited …`, Share, Copy link, Favorite, Comments, `•••`). Clicking a breadcrumb segment opens a Radix `NotionPopover` of that level's pages (section header for roots, first 8 + `N more`, nested hover submenus for pages with children).
- **`+` New Tab and `Ctrl+T` open the split switcher, not a blank page.** `NewTabDialog` shows `Open in new tab...`, `Aa Title only`, `In ⌄`, `+ Filter`, a pinned `New page` (↵) item, recency groups (`Today` / `Yesterday` / `Older`) with `— Parent / Path`, and a live right preview (`api.pages.get`, cached) with cover, icon, breadcrumb, title, sanitized block lines and Copy link / Open icons. `Ctrl+N` still creates a page directly.
- **Library is a Notion table with no drag-and-drop.** `LibraryView.tsx` renders a clean bold `Library` header (no 📚 emoji), a blue `New page` button, offline tabs (`All`, `Favorites`, each `sidebarGroups` section, `Meetings`, `Databases`), Filter/Sort/Search/View-options controls, a tri-state select-all checkbox, hover row checkboxes, the `{N} selected | Trash | •••` bulk pill (favorite, unfavorite, move to section, trash, clear), expandable subpage carets, hover `[◫ OPEN]`, and Section/Last-edited/Created columns. Rows are never draggable.
- **Sidebar ↔ editor drag and drop.** Sidebar rows are draggable (`application/x-al-dafter-page` payload in `page-drag.ts`): before/after drops show the 2px blue line and reorder via `pages.move(id, parentId, position)`, center drops nest (auto-expanding), section-header drops move to root and assign the `sidebarGroups` section, with cycle guards. Dragging a sidebar page into the open editor shows the blue inter-block line and on drop moves the page under the open page and inserts a real inline `page` block at the slot. Inline page blocks are draggable back to the sidebar (which moves the page and removes the old block) and show a Notion hover preview card (cover/icon, parent path, title, snippet).
- **Verification:** `npm run typecheck` clean; `npm test` **168/168** (29 files); full Playwright E2E **168/168** (`--workers=1`, 0 skipped); `npm run build`, `npm run package:win -- --publish never`, `packaged-smoke.mjs`, `npm run package:ota`, `npm run security:audit` and `npm audit --audit-level=high` all pass (10 moderate dev-chain advisories remain, no high/critical). Proof captures: `%TEMP%\al-dafter-pass-d-proof\`.

### Polish Pass E (post-v0.9.1)

- **Frameless two-tier shell.** `.workspace-column` owns Row 1 (`.topbar-tab-row`) across the full width right of the sidebar; `.workspace-body` below it holds `.main-pane` (Row 2 + `.main-scroll`) and the Side Peek. `.page-peek.side-peek` is `height: 100%`, never `100dvh`, so `.peek-header` starts below Row 1. Desktop (`>= 1100px`) keeps the sidebar visible beside the two panes; narrower viewports hide it.
- **Titlebar overlay clearance.** With `html.has-titlebar-overlay` the `144 x 40` Windows overlay controls own the far right of Row 1 (`padding-right: 144px`); in RTL that reservation moves to the sidebar header. Layout Editor reserves `152px` on `.layout-editor-topbar` (drag region, `no-drag` controls), the collapsed sidebar peek starts at `top: 44px`, and every centered/modal surface begins below 40px. Native fullscreen events from main toggle `html.is-fullscreen`, which releases the reservation (F11 is handled in main).
- **1,600-page performance.** Sidebar precomputes `childrenByParent` + `pageById` once, starts fully collapsed, expands only the open page's ancestors, caps each section at 25 roots (View all) and nested lists at 50, and keys rows by memoized components. Library virtualizes rows with `@tanstack/react-virtual`. New Tab windows each recency group to 50, breadcrumb menus to 8 + 50 and Graph draws at most 400 nodes unless searching. Single-page mutations patch `pages` in place instead of re-listing every page, and `backlinks()` uses one join instead of `listBlocks()` per page. Existing SQLite indexes already cover the hot queries.
- **Benchmark (1,600 pages, live Electron; BEFORE -> AFTER):** sidebar rows `1,588 -> 25`, sidebar DOM elements `30,344 -> 493`, page switch `1,686 -> 182 ms`, 30-char typing `6,748 -> 1,137 ms`, Library open `2,194 -> 428 ms`, New Tab open `1,497 -> 542 ms` (`1,604 -> 51` items), Search open `661 -> 72 ms`, Graph open `1,650 -> 275 ms`; vault `backlinks()` `294 -> 74 ms`, `listPages()` ~10 ms, `getPage()` 0.6 ms, `search()` 3.3 ms. Startup improved `5.2 -> 2.4 s` but disk cache affects that figure.
- **Wide-screen scaling.** Full width now applies to `.editor-header` and every capped child (`.editor-panel`, `.subpages`, bookmarks, description). Full-page `.database-view` is fluid (`max-width: 100%`, `clamp(24px, 4vw, 72px)` gutters); Home/Library/Meetings widen at `>= 1500px` and `>= 2000px`. Locked invariants stay: standard pages remain `min(100%, 1000px)`, covers `clamp(320px, 40vh, 380px)`, four core views, offline footer, no AI/auth/cloud.

### Polish Pass F (post-v0.9.1)

- **Custom Notion slash menu.** `SlashMenu.tsx` is the `suggestionMenuComponent` for `/`: canonical Notion names and sections (Basic blocks, Media, Database, Advanced blocks, Inline, Embeds, Turn into, Actions, Text color, Background color), markdown shortcuts, a sticky `Close menu esc` footer, and a floating visual preview wireframe for the highlighted item that flips left near the viewport edge. Offline only: no AI, Beta or connected cloud apps; "Mention a person" is intentionally absent.
- **Block parity.** Toggle blocks map back to `toggleHeading1..4` from `headingLevel`; collapsed toggles hide their child blocks and persist `collapsed`. `textColor` and `backgroundColor` round-trip on every text/list/quote/toggle/callout/synced block, and `normalizeBlockData` keeps both plus `tableJson`, `table`, `html`, `preview`, `code`, `labels`, `contents` and `active`. Tables preserve their full BlockNote content JSON (rich text, widths, header rows) with a rows fallback for old vaults. Columns are a real CSS grid and children's temporary `columnListId` is rewritten through the id map before insert.
- **Media and saves.** `uploadFile` only downsizes `image/*`; video, audio and files store raw bytes. The synchronous block flush stays on each change because `tests/e2e/editor-save.spec.ts` requires durability when the app closes immediately; the async save loop still batches at 350 ms. The window close handshake gives the editor up to 1.2 s to drain pending saves.
- **Text Table (`textTable`).** Excel-like block with typed columns (text, number, select, multi-select, checkbox, date, URL), add/rename/retype/resize/delete columns, add/duplicate/delete/reorder rows, filter/sort/search/column visibility, a Calculate footer (count, sum, average, min, max), and Tab/Shift+Tab/Enter/Arrow/Escape cell navigation. Everything lives in `blocks.data_json`; it never creates pages.
- **Extension-based import.** `Settings → Import` lists only `.md / .txt`, `.html`, `.csv / .tsv`, `.docx` and `.zip`, all functional offline. `docx-import.ts` reads the OOXML ZIP (`document.xml`, relationships, numbering, media) and emits native blocks: headings 1–4, formatted runs, bullet/number lists, tables and embedded images.
- **New native blocks/inline content:** HTML sandbox, Mermaid-lite flowchart renderer, Tabs with per-tab rich content, inline date/reminder and inline KaTeX equation, all persisted through `BlockKind`/SQLite/Yjs and HTML round-trips.

### Polish Pass G (post-v0.9.1)

- **Core view icons are shared everywhere.** `PageIcon` maps `home`, `network`, `book-open`, `calendar-days`, `trash-2`, `star` and `settings` to the same Lucide glyphs the Sidebar uses, so Row 1 tabs and Row 2 breadcrumbs never fall back to a generic document icon. Emoji tokens were replaced with vector tokens in the breadcrumb.
- **URL `Paste as` menu.** Pasting a standalone `http(s)` URL opens a floating menu (Mention / Embed video or Embed / Bookmark / URL; `↑`/`↓` + `Enter`, `Escape` keeps the plain URL). `Mention` produces the `webMention` inline chip (`site · underlined title`) with a hover preview card; `Embed` replaces the block with the embed block; `Bookmark` produces the metadata card; `URL` keeps a plain hyperlink.
- **SSRF-guarded `link:preview`.** Main validates `http(s)` only, rejects credentials, `localhost`/`*.local` and loopback/private/link-local/unspecified IPv4+IPv6 literals, resolves the hostname via `dns.lookup` and re-checks EVERY redirect hop (manual redirects, max 4), uses `credentials: omit`, a 4 s timeout and a 256 KB response cap. YouTube uses the oEmbed endpoint with a deterministic `i.ytimg.com` fallback. Any failure returns clean hostname/path metadata with no thrown error, so offline pastes stay silent. Browser mode returns the same fallback.
- **Persisted rich previews.** Resolved metadata is written into the `webMention` props and the bookmark/embed block data, so cards render richly offline after reload. The embed block gained persisted `width` (drag handles) and a hover pill (Open original / Copy link / Delete); direct video URLs render a native `<video>`.
- **CSP:** `frame-src https:` and `media-src https: blob:` allow embedded players and remote video while `script-src 'self'` and `object-src 'none'` stay locked down.
- **Lead audit addendum (4 visual fixes).** BlockNote's `Edit link` toolbar is suppressed while `Paste as` is open and plain links use Notion's muted underline; YouTube mentions and bookmarks carry a red `#ff0033` play badge with an `<img>` thumbnail that falls back to the branded badge on error; the embed player gets a scoped `Referer` header for YouTube/Vimeo in main (file:// origins otherwise render a blank player), `rel=0`/`dnt=1` params, hides its URL row once embedded (Edit URL lives in the hover pill), and has no focus outline at rest.
- **Verification:** `npm run typecheck` clean; `npm test` **185/185** (31 files); full Playwright E2E **186/186** (`--workers=1`, 0 skipped); `npm run build`, `npm run package:win -- --publish never`, `packaged-smoke.mjs`, `npm run package:ota`, `npm run security:audit` pass; `npm audit --audit-level=high` reports 0 high/critical (10 moderate dev-chain advisories remain).

### Polish Pass H (final v0.9.2 pre-release audit)

- **Side Peek header stays one line.** `.peek-header` is `nowrap` with non-shrinking buttons, and container queries (`<= 660px`, `<= 500px`) compact gaps, hide the "Open in full page" label and shorten `Add to` so `Side peek | Center peek | ×` never wrap at 1280 or 900 widths. E2E asserts every header control is <= 30px tall and inside the 44px header.
- **Slash menu Notion metrics.** 320px wide, 31px rows, 8px group padding, tabular shortcut numbers and the sticky `Close menu esc` footer.
- **Final 1:1 audit:** every upgraded area (slash menu + previews, Paste-as flows, Text Table, Board/Gallery/Table databases, two-tier topbar and core icons, Side Peek, Library, New Tab switcher, Sidebar DnD, Layout Editor, Comments, Home, extension import, sidebar resizer, 1920 fullscreen) was re-checked in dark mode and key views in light mode. The only remaining visual mismatches were the peek-header wrapping and the slash-menu metrics; both are fixed. Light theme surfaces for the slash menu, paste menu and Text Table are asserted opaque.
- **Lead audit addendum (5 visual fixes).** Callouts no longer inherit BlockNote's cream light surface in dark mode (all 10 colors are theme-adaptive tints with `--text`); KaTeX CSS is bundled and `.katex-mathml` is screen-reader-only (one visual tree), with the equation input shown only while editing; the toggle chevron is borderless at rest; Text Table select/multi-select values render as tinted Notion pills and the block never shows a blue focus ring; the `.docx` card reads "Rich documents as native blocks" and the dropzone is compact enough to show all five extension cards.
- **Verification:** `npm run typecheck` clean; `npm test` **185/185** (31 files); full Playwright E2E **186/186** (`--workers=1`, 0 skipped); `npm run build`, `npm run package:win -- --publish never`, `packaged-smoke.mjs`, `npm run package:ota`, `npm run security:audit` pass; `npm audit --audit-level=high` reports 0 high/critical (10 moderate dev-chain advisories remain).

### Polish Pass I (post-v0.9.2)

- **Customize layout has its own icon.** `LayoutTemplate` is used in the Topbar `•••`, the Side Peek `•••`, the DatabaseView title menu and the editor hover strip - never the `Palette` glyph that belongs to Appearance & layout.
- **Layout Editor matches Notion.** Under `has-titlebar-overlay` it starts at `top: 40px` so Row 1 and the native controls stay visible. The topbar centers the page icon + title over a searchable `Preview: <page> ⌄` picker, with Cancel and the split Apply button on the right. The body is a rounded card (`12px 12px 0 0`) holding the canvas, the collapsible panel and Page settings. The wireframe canvas is centered and capped at 620px (100% in Full width), live-updates for Structure (Tabbed shows the `📄 Content` tab strip), Page discussions visibility, Property icons, Full width and Inline comments (`Default / Minimal / Off`). Add-to-page and Add-to-panel are searchable popovers with blue drop-zone previews; creatable types are exactly Text, Number, Select, Multi-select, Date, Checkbox, URL and Files & media (no Person).
- **Search matches Notion.** Placeholder `Search in <workspace>...`, preview-pane and filter-bar toggles, `Aa Title only` / `In ⌄` / `+ Filter` (date edited, kind, favorites - no Created by), recency groups, and a rich cached right preview with cover, floating copy/open, overlapping icon, breadcrumb, title and miniature real blocks (headings, callouts, to-dos, lists, quotes, tables). The footer lists Ctrl+↵, Ctrl+L, ↵ and Esc plus the sort cycle; compact mode hides the preview. No AI, no "ask a question", no accounts.
- **YouTube embeds play in Electron.** The scoped `onBeforeSendHeaders` handler now sends `Referer: https://al-dafter.app/` (never a spoofed youtube.com referer, which triggers Error 152-4), strips `Origin: file:`/`null`, and the iframe uses `https://www.youtube.com/embed/<id>?rel=0&playsinline=1&origin=https://al-dafter.app` with `referrerPolicy="strict-origin-when-cross-origin"`. A live Electron check loads the real player with zero Error 152/153.

### Polish Pass J (v0.10.0, 16,000-page stress)

- **Bounded at 16k.** Sidebar caps (`5/5/3` roots, 5 nested, `View all`) keep the mounted tree at ~595 DOM nodes; New Tab precomputes parent paths once (`O(N·depth)` instead of `O(N²)`) and both New Tab and Search defer their query filtering; Library sorts with precomputed lowercase keys; the breadcrumb popover pages 50 at a time; Graph renders at most 400 nodes and skips the force layout above that.
- **Vault and IPC.** `graphLinks()` returns hierarchy plus only link-bearing block HTML (the graph never loads all blocks); `backlinks()` prefilters in SQL by the target page id; `search()` runs two bounded scans (title hits, then matching block pages) instead of a correlated subquery per page; `parseLayout` clones a shared default instead of normalizing `'{}'` 16k times; hot-path indexes cover `updated_at`, `(trashed_at, parent_id, position)` and `blocks(page_id)`. The synchronous save flush stays per-change because an existing durability test requires it.
- **16,000-page benchmark (live Electron, BEFORE -> AFTER):** startup `3.7 -> 2.7 s`; sidebar `106 rows / 1,877 nodes -> 40 / 595`; page switch `773 -> 175 ms`; typing `4,859 -> 4,465 ms` (durability flush retained); Library open `515 -> ~500 ms` (filter `238 -> 223`; unchanged within noise); Search open `160 -> 141 ms`; New Tab open `17,967 -> 564 ms` and typing `29,704 -> 264 ms`; breadcrumb `74 -> 55 ms` (`N more` `325 -> 303`); Graph `1,270 -> 482 ms` with `0 -> 400` rendered nodes; renderer JS heap `97 -> 64 MB`. Vault: `listPages` `205 -> 168 ms`, `search` `70 -> 25 ms` (Arabic `75 -> 23`), `backlinks` `560 -> 241 ms`, graph data load `~6,963 ms legacy N+1 -> graphLinks()` bounded query.

### Polish Pass K (mobile IME, v0.10.1 audit)

- **Soft-keyboard viewport.** `src/renderer/viewport.ts` tracks `visualViewport` and exposes `--vvh`, `--vv-top` and `--kb-inset` plus `html.is-ime-open`; Android WebView keeps `100dvh` at the pre-keyboard size, so fixed surfaces now size against the visible viewport. Search, New Tab, Move, Share, page/emoji pickers fill the above-keyboard area on mobile with scrollable results; IconPicker, cover and appearance menus are capped by `--vvh`.
- **Focus and toolbar.** `shouldAutoFocusInput()` stops pickers from summoning the keyboard on touch/narrow screens; BlockNote's formatting toolbar is hidden on mobile unless a real non-empty selection exists, and the caret scrolls into view when the IME resizes.
- **CRDT determinism and asset durability.** `snapshotFromDoc()` sorts every entity list (Y.Map order is client-local) and asset chunks now live in the root-level `assetChunks` map keyed `<assetId>:<index>`, so two peers uploading chunks of the same asset concurrently merge instead of one subtree being discarded (legacy nested chunks are still read). Covered by `tests/p2p-conflicts.test.ts` (concurrent offline edits, long offline drift with mid-upload reconnect, snapshot round-trip).
- **Verification:** `npm run typecheck` clean; `npm test` **195/195** (33 files); full Playwright E2E **192/192** (`--workers=1`, 0 skipped); `npm run bench:16k` all thresholds pass; `npm run package:win -- --publish never`, `packaged-smoke.mjs`, `npm run package:ota`, `npm run security:audit` pass; `npm audit --audit-level=high` reports 0 high/critical. The Android debug APK builds and installs on the Pixel 5 emulator; live device UI verification was blocked because the emulator was held by another device session.

### Polish Pass L (mobile-first, v0.11.0)

- **Mobile-first shell (`src/renderer/components/mobile/`, `mobile.css`).** Everything is scoped to `<= 760px`; desktop markup and CSS are unchanged. Hub views get the pill bar (workspace avatar menu, sidebar drawer trigger, Home/Graph/Library/Meetings/Inbox), page views get one 48px header row (back, drawer, title + section, tab counter, share, `•••`), and a floating bottom bar provides Search, the offline `Jump to page…` switcher and New page. No AI, accounts, upgrade or members entries exist.
- **Home hub.** Recents carousel (snap scrolling) plus the full workspace tree with section expanders, add-page buttons, per-row actions and `View more` pagination. The sidebar keeps no Recents section.
- **Editor toolbar.** An above-keyboard 44px toolbar (insert sheet, heading cycle, to-do/bullet/numbered toggles, bold/italic/underline/code, undo/redo, block actions, hide keyboard) where every control calls `preventDefault()` on mousedown so the keyboard never dismisses. The grouped block actions sheet offers insert, turn-into, colors, copy link, duplicate, move up/down, delete and comment, with a `Last edited · <profile>` footer and no AI.
- **Search.** On mobile it becomes a full visible-viewport sheet with the input docked at the bottom above the keyboard and a scrollable result list.
- **Databases.** Board columns snap horizontally at 84vw, the table pins its first column, and card menus include `Move to group…` for touch users.
- **Workspace Cover Album.** The cover picker's fourth tab is `Album` (replacing `Unsplash`): uploads and linked covers are auto-saved to `AppSettings.coverAlbum`, searchable, reusable in one click, removable, with the curated bundled covers underneath. `Settings → Workspace → Album` manages the entries (upload, paste, link, rename, sort, delete) through `WorkspaceAlbumPanel.tsx`. The album syncs over the same CRDT path as custom emojis (`normalizeCoverAlbumList`, root-level Yjs entity map, local-api meta, P2P snapshot), accepts only `asset:<64-hex>` or `http(s)` references, and deduplicates by cover value.
- **Verification:** `npm run typecheck` clean; `npm test` **197/197** (33 files); full Playwright E2E **198/198** (`--workers=1`, 0 skipped) including the new `mobile-shell.spec.ts` and the cover-album flow; `security:audit` and `npm audit --audit-level=high` pass; the Android debug APK builds.

### Polish Pass M (v0.11.0 chrome polish)

- **Get-started bar.** The blank-page bar is now seven circular icon buttons with Notion tooltips - Database, Meeting notes, Project plan, Weekly review, Import, Whiteboard, Form - with no Templates dropdown, Add comment or Customize layout. A `ResizeObserver` measures the real container width (RTL-safe `clientWidth`) and only the items that do not fit move into a circular `More get started options` popover; the row never clips or wraps.
- **Mobile chrome.** The hub pill bar and the 48px page header share one `MobileSidebarToggle` (AL-Dafter logo only, `Open sidebar`); the workspace avatar menu and both PanelLeft buttons are gone. Settings/Trash/Help live in the sidebar footer.
- **Mobile slash.** The `/` suggestion controller is not mounted at `<= 760px`, so `/` types literally and the mobile empty-paragraph placeholder reads `Enter text…`; `@` mentions and `[[` page links keep working. Desktop is unchanged.
- **QA follow-up.** The floating mobile bottom action bar is removed entirely (Search and New page stay in the sidebar); BlockNote's `.bn-side-menu` is hidden at `<= 760px` while the mobile toolbar's Insert block / Block actions remain; the native placeholder is reactive across the 760px breakpoint (the editor depends on the mobile flag) and the duplicate custom `::before` was deleted; the blank-page get-started bar is fixed-positioned fully on-screen (no `transform` leftover) and the desktop editor body is untouched.

### Polish Pass N (v0.12.0, owner bug round)

- **Per-type grip families.** The grip menu matches the owner-transcribed
  Notion families per block kind (bulleted List format, heading standard-only, web/video embed
  split Full screen vs Align, file family, page-block actions on the linked page). (The
  caret-block accent bar shipped here was removed in v0.12.2 by owner ruling — do not re-add
  a beside-the-block marker line on desktop or mobile.)
- **Multi-block reorder + list renumber.** Move to Top/Bottom/Up/Down persist (the save loop
  treats order changes as pending work and top moves anchor with `beforeId`); splitting a
  reformatted list item no longer breaks numbering (`listFormat` is re-attached from the stored
  record and inherited by split siblings, numbered labels follow live `data-index`).
- **Embed any web page.** Any pasted/committed http(s) link iframes directly (providers keep
  their embed URLs; direct files keep `<video>`). Electron strips `X-Frame-Options` and CSP
  `frame-ancestors` on sub-frame responses only, so framing-denying sites (GitHub, BBC) embed
  too; the app CSP allows http(s) frames/images/media for pasted links. Mention/Bookmark/URL
  resolve through the same SSRF-guarded preview, which now decodes HTML entities in meta
  values and parses HTML on error statuses. In the browser/PWA build sites may still refuse
  framing (their headers cannot be rewritten there).
- **Database title menu (FU1-C)** and the **selection pill** floating above the table top edge
  (bottom tracks the scroller top on scroll/resize) are landed; see the Database titles bullet.
  Move to Trash deletes the database after a confirm dialog (there is no database trash).
- **Block grip tooltip.** The drag handle shows "Drag to move, click to open menu" on
  hover/focus via a styled `::after` on the content side (logical insets, RTL-safe).
- **Platform-by-runtime.** Behaviour keys off `detectRuntimePlatform()` in `viewport.ts`
  (`data-platform`/`data-mobile` on `<html>`, applied in `main.tsx` before first paint):
  Capacitor native = mobile, Electron bridge = desktop, coarse-pointer web = mobile, with a
  `al-dafter:platform-override` localStorage seam for tests (`AL_DAFTER_PLATFORM` in
  `tests/e2e/helpers.ts`). No JS gate reads viewport width for platform anymore; `mobile.css`
  and the sidebar-drawer rules are scoped by `html[data-mobile='true']`, while genuinely
  responsive layout stays width-based. Desktop at 420/600px keeps the inline sidebar, slash
  menu and desktop placeholder; Android keeps the mobile shell at any orientation.
- **Large-page typing (Pass O audit fix).** `blockNoteToBlockRecordEntries` caches converted
  records by block id + content fingerprint (full sanitize/serialize only for changed blocks);
  the mount baseline adopts the editor round-trip form (preserving the stored `listFormat`,
  which has no BlockNote prop) so normalization-only deltas never mass-dirty every block on the
  first keystroke; reconcile patches only changed blocks in place and falls back to full
  `replaceBlocks` only on structural change; vault synced-copy scans (`updateBlock`,
  `deleteBlock`) prefilter by `syncSourceId` in SQL instead of loading every block. First
  keystroke on a 5,000-block page went from ~75s to ~0.4s. `listFormat` is family-scoped in
  `normalizeBlockData` (bullet glyphs vs number formats), so a Turn into kind change can never
  resurrect the old kind's marker.
- **Layout Editor narrow topbar.** Below 760px the actions row (Cancel left, Apply right)
  stacks above the centered title/Preview row instead of overlapping it, and the desktop
  panel-collapse toggle is hidden in the stacked layout.
- **Verification (v0.12.0/v0.12.1):** typecheck clean; `npm test` **206/206** (34 files); full
  Playwright E2E **239/239** (`--workers=1`, 0 skipped), including `block-embed-web`,
  `block-multimove`, `block-grip-tooltip`, `database-title-menu`,
  `database-selection-pill`, `platform-runtime` and `layout-editor-mobile`;
  `bench:16k` and the new `bench:32k` (32,000 pages / 96,000 blocks) all PASS;
  `package:win`, packaged smoke, `package:ota` (206 assets), `security:audit` pass;
  `npm audit --audit-level=high` 0 high/critical (10 moderate dev-chain advisories remain).
  Pixel 5 (Android 11 emulator) re-smoke: APK builds/installs, mobile shell renders,
  database row creation and the sidebar drawer work, Layout Editor topbar stacks correctly
  on-device, and no orphan standalone database appears.

### Polish Pass P (v0.13.0 — Tables, Text Tables & Databases, Desktop + Mobile)

- **`Text Table` rename, menu, aligned footer & zero blue ring.** `TextTableData` persists
  `name` (default `'Text Table'`, inline click-to-edit with Enter/blur commit, Escape cancel,
  `dir="auto"`) and `hideTitle` inside `data.table` JSON (SQLite + Yjs CRDT verified). Toolbar
  includes a portaled `•••` `Text table menu` (Rename, Show/Hide title, Add row/column, Clear
  filters & sort, Reset column widths, Delete table). `<tfoot>` includes a leading
  `text-table-select` cell and two trailing cells (`add-column`, `row-actions`) with a single-line
  `.text-table-calc-cell` flex layout so `Calculate` aligns 1:1 with every column header; `<colgroup>`
  + explicit `tableWidth` eliminates dead space past `+`; checkboxes are vertically centered;
  BlockNote's `ProseMirror-selectednode > ::after` blue inset ring is suppressed on `textTable`
  blocks; column/row menus are portaled `NotionPopover`s; bulk-selection property chips open
  typed editors (`NotionSelect` for Checkbox/Select, input for others) + `Apply`.
- **Embedded database `+` and `⋮⋮` gutter (desktop-only).** `.database-embedded-gutter` floats
  in the left page margin (`inset-inline-start: -52px`, matching `.bn-side-menu` while keeping
  the database `h2` flush with the toolbar) and reveals on `.database-view.is-embedded:hover` /
  `:focus-within`. `+` inserts/focuses a paragraph below in the host editor (accounting for the
  database-host first-two-blocks filter); `⋮⋮` opens the shared Database title menu anchored to
  the grip while `•••` continues to work identically. Hidden on `html[data-mobile='true']`.
- **Simple BlockNote tables & mobile-runtime database polish.** `.blocknote-workspace [data-content-type='table']`
  is themed via `--line-strong`, `--panel`, `--text`, and subtle blue selection tint (never raw
  `#ddd` in dark mode). Mobile-runtime-only (`html[data-mobile='true']` in `mobile.css`, no width
  gate) adds touch scrolling, 36px toolbar tap targets, single-column gallery, and sticky first
  columns without touching narrow desktop windows.
- **Verification (v0.13.0):** `npm run typecheck` clean; `npm test` **210/210** (34 files); full
  Playwright E2E **245/245** (`--workers=1`, 0 skipped, including 6 new tests in
  `tests/e2e/tables-databases-polish.spec.ts`); `bench:16k` and `bench:32k` all PASS; live Desktop
  (Dark + Light) and Pixel 5 (Android 11) Table + Board verification; `package:win`, packaged
  smoke, `package:ota`, `security:audit`, and `npm audit --audit-level=high` pass.

### Polish Pass Q, Pass R & Inbox / Locked-Page Hardening (v0.14.0)

- **Locked-page persistence safety & chunked batch inserts.** `useBlockNotePersistence` in
  `BlockNoteWorkspaceEditor.tsx` never auto-seeds an empty locked page, no-ops on `schedule` /
  `flushSync` / `run` when `locked`, avoids inserting untouched placeholder paragraphs on
  `beforeunload`/`visibilitychange`, and breaks immediately on a failed insert instead of retrying
  20 times. Sidebar→Editor drops check `locked` before moving or inserting. `App.tsx` chunks
  `insertBlocks` and `createPage` starter blocks in 150-block batches (`insertBlocksBatched`) and
  strips Electron IPC error prefixes in `showError`.
- **Desktop & Mobile Inbox cleanup.** Both Desktop (`Sidebar.tsx`) and Mobile (`MobileTopPills.tsx`)
  Inbox expose `Mark all as read` and `Achieved all` plus per-item `Clear notification` (`×`), with
  all Archive UI removed and Desktop Inbox filters simplified to `All` and `Unread only`.
- **Desktop QA (Pass Q) & Mobile QA (Pass R).** Searchable Code block language picker + Copy code
  with `ignoreMutation`, CSP-safe file Download, non-destructive structural block grip menus,
  `/video` YouTube promotion, inline Date/Equation chip Save fix, Tabs rename/delete fixes,
  categorized 38-item searchable Mobile Insert sheet with safe insertion from Code blocks,
  `WorkspaceErrorBoundary`, Android Back stack for popovers/Search, desktop handle menu gated off
  on mobile (fixing Text Table cell taps), opaque `.code-language-popover`, sticky mobile DB Name
  column (`nth-child(2)`), auto-scroll active DB view tab, and empty Gallery preview icon.
- **Verification (v0.14.0):** `npm run typecheck` clean; `npm test` **211/211** (34 files);
  Playwright E2E **33/33** across locked-page persistence, Desktop & Mobile Inbox, Pass Q/R,
  editor, mobile shell, Radix parity, tables/databases, and block menu families (`--workers=1`,
  Node 24); `package:win`, `packaged-smoke.mjs` (MCP 24 tools, GUI, updater `0.14.0`, P2P),
  `package:ota` (206 assets, 14,665,801 bytes), `security:audit`, and `npm audit --audit-level=high`
  pass.

### Storage and updates

- Electron calls `app.setPath('userData', getDataDir())` before opening the vault. The SQLite file is `userData/al-dafter-notion.sqlite`.
- `AL_DAFTER_DATA_DIR` is an absolute-path test/development override. Production defaults are `%APPDATA%/AL-Dafter`, `~/.local/share/AL-Dafter`, or macOS Application Support.
- Never write user data under `out/`, `release/`, `resources/app.asar`, or an OTA cache.
- `Vault.backup()` uses `VACUUM INTO` under `userData/backups/` with a timestamp and random suffix.
- Browser/mobile `localApi.backup()` flushes IndexedDB and writes a timestamped snapshot to the `backups` store, retaining the 10 newest backups.
- `UpdateManager.install()` locks concurrent installs, asks the renderer to flush editors and queued mutations, waits for acknowledgment, and only then awaits the SQLite backup before `quitAndInstall`. `autoInstallOnAppQuit` is disabled so installation cannot bypass the backup.
- OTA updates are staged, checksum-verified, and activated only after the client flushes edits and requests apply. A failed backup or checksum blocks activation.
- New uploads use the chunked asset API (`assets.putChunk/get/resolve/delete`) and `asset:<sha256>` references. Never embed new multi-megabyte data URLs in page/block records or localStorage backups.
- SQLite schema is v12: `pages.layout_json` stores Customize layout settings; asset chunks live in the v8 `assets` table. IndexedDB uses the v3 `assets` store. Yjs stores chunks in a per-asset map keyed by chunk index so concurrent uploads merge. Assembled bytes must match the SHA-256 ID before resolution; zero-byte assets are supported explicitly.

### CRDT and P2P

- `WorkspaceSnapshot` is the storage boundary; `src/shared/crdt.ts` maps it to/from Yjs.
- Home greeting, quick notes, and widget customization are part of the snapshot and sync through Yjs; other app settings stay local.
- Block and comment HTML is sanitized during snapshot normalization and browser/mobile writes before rendering.
- Local polling is serialized ahead of remote envelope application so an older in-flight snapshot cannot delete newly received remote entities.
- P2P state persistence is tracked for update flushing but must not emit `al-dafter:local-mutation`; otherwise CRDT saves feed back into the sync engine.
- Settings refreshes capture a mutation version and discard stale reads that overlap a newer local save.
- Block metadata and row cells use nested Yjs maps so concurrent keys merge instead of overwriting the whole object.
- Block HTML is stored in `Y.Text`. Concurrent plain-text edits merge; concurrent rich-text formatting of the same serialized HTML block can still duplicate visible content. Do not hide this limitation.
- In collapsed/peek mode the Inbox popover is viewport-anchored (not to the 0px sidebar) and closes on Escape; sidebar header buttons never shrink.
- BlockNote owns the block side menu, drag handle, slash menu and formatting toolbar; all AL-Dafter overlays around them (dialogs, popovers, selects, menus, tooltips) are Radix primitives portaled to `document.body` on the shared z-index scale. `Ctrl+D` duplicates the focused block, `Ctrl+Alt+T` expands/collapses every toggle and `Ctrl+Enter` checks the focused to-do; `Ctrl+K` over a selection opens the link dialog and otherwise opens Search.
- QR/text pairing codes contain `roomId` and `encryptionKey`. Never log them, send them to analytics, or include them in snapshots/releases.
- RTL support: when the interface language is `ar`, `html[dir='rtl']` mirrors the sidebar, gutter, block menus, cover actions, peek resizer, and popovers. Page content keeps its own reading direction via `dir="auto"`.
- Local mutations that finish during remote decryption are rebased from a pre-remote Yjs baseline before materialization. Do not replace this with a plain snapshot overwrite.
- Room initialization is per room. Switching rooms must drain in-flight envelope processing and restore the target room state.

- **EX Table & Clean Menus (v0.18.0):** `Text Table` is upgraded and user-facing renamed to `EX Table` (internal `BlockKind = 'textTable'`, CSP-safe multi-sheet formula engine in `src/renderer/components/editor/ex-table-engine.ts`, zero `eval`/`new Function`, cross-sheet rename rewriting, `/ex table` + `/text table` aliases). Block grip menus follow `src/renderer/components/editor/block-menu-capabilities.ts`; menus never render `Search actions...` boxes or `<kbd>`/`<small>` shortcut badges (all shortcuts live in `Settings → Help & shortcuts` alongside GitHub issue reporting). Destructive menu items distinguish recoverable `Move to Trash` from permanent `Delete` and turn red with a tinted red hover fill on hover. Wide desktop database tables pin `.data-table thead th.add-property-cell` sticky at `inset-inline-end: 0`, while mobile caps `title` width and opens Status/Multi-select pickers as `mobileSheet`. `Settings → Sidebar → Collapse sections on startup` (`sidebarSectionsCollapsedOnStartup`) syncs via `SyncedWorkspaceSettings` and collapses all sidebar sections on launch when enabled.
- **Calendar Events/Reminders, Offline Ringtones, EX Table Overhaul & Landscape/Tablet Mobile Sheets (v0.19.0):** `Meetings` opens an offline-first `CalendarEventModal` (`Event | Reminder`, recurrence projection, early alerts, full-screen/notification alert styles, `CalendarAlertOverlay`, optional BlockNote notes page, P2P CRDT sync) paired with 5 built-in Web Audio rings and `Settings → Ringtones` (`MAX_RINGTONE_SIZE = 512 KiB`, `MAX_CUSTOM_RINGTONES = 20`, pick-time MIME/size validation, P2P sync). `ExTableBlock.tsx` places workbook sheet tabs in a `0px`-jump bottom bar (`.ex-table-block .text-table-scroll { min-height: 232px; }`), keeps quick formula chips non-clobbering, stacks its toolbar into 2 rows at `<= 560px`, and suppresses `MobileEditorToolbar` while focused. All `.is-mobile-sheet` / `.mobile-sheet-backdrop` / touch rules live under `html[data-mobile='true']` in `mobile.css` (never trapped in `@media (max-width: 760px)`), `.calendar-composer-dialog` shrinks via `height: min(100dvh, var(--vvh, 100dvh))` without double-subtracting `--kb-inset` in `.cal-composer-footer`, sticky `.add-property-cell` sits at `z-index: 7` above frozen columns, and `p2p-sync.ts` guards offline signaling with `navigator.onLine` (dead `wss://signaling.yjs.dev` removed).
- **Security, Chunked State-Vector P2P, O(1) Incremental IDB, Full Backup/Restore, Missed & Native Alarms & Obsidian Import/Export (v0.20.0):** Password-locked sidebar sections are enforced across all 24 MCP tools (`src/mcp/server.ts`); `link-preview.ts` uses Node `net.BlockList` + full IPv6/IPv4-mapped hex checks + pinned-IP requests; Electron runs default-deny permission handlers, allowlisted embed anti-framing, sandboxed iframes, `handleTrusted` IPC origin checks, restricted `vault:show-backup`, and `javascript: false` PDF print windows; starter seed uses deterministic UUIDs (`seed.ts`). Native WebRTC (`webrtc-transport.ts`) + PeerJS share 16 KB chunked framing (`p2p-framing.ts`) with `bufferedAmount` backpressure, binary AES-256-GCM packets, encrypted `HELLO_SV`/`DELTA` catch-up, lazy-loaded `p2p-sync.ts`, adaptive typing debouncing, and optional local Signaling/STUN/TURN servers (`y-webrtc` removed). `local-api.ts` uses `O(changed)` `PendingDelta` writes without full `localStorage` dumps (`SANITIZE_CACHE_MAX = 50_000`). Full `.zip`/`.sqlite`/local backup & restore (`workspace-backup.ts`, `SettingsView.tsx`) always take a pre-restore safety backup first, and Android backup rules allow local device transfer while blocking cloud upload. `calendar.ts` surfaces missed alarms (`> 5m` up to 24h) with 7-day persisted fired keys, Desktop fires OS `Notification` (restoring tray on click), and Android schedules native alarms via `@capacitor/local-notifications`. `obsidian-paste.ts` + `notion-import.ts` + `obsidian-export.ts` power 2-pass Obsidian/Notion folder & ZIP import (original attachment formats in place, YAML frontmatter/aliases, preserved-case wikilinks, footnotes, partial tasks, ordered list start numbers) and full-vault Markdown ZIP export. Renderer-only Vite packages live in `devDependencies` and `npm audit` passes with **0 vulnerabilities**.

- **Notion 1:1 Database, Table, EX Table & Unified Menu Parity + Cross-Drive NSIS Fix (v0.21.0):** All block, embedded database, Database table row, and EX Table row grip menus (`⋮⋮`) anchor to the left of the grip in LTR (right in RTL, flipping on narrow screens), apply a translucent Notion blue highlight to the full target, suppress grip hover tooltips while open, and share one unified menu shell with blue submenu chevrons (`rgb(35, 131, 226)`). Menu `Rename` opens the distinct floating `[Icon | Title]` `NotionRenamePopover` (while direct title clicks remain inline); `Move to` / `Page in` use the searchable hierarchical `NotionMoveToPopover` tree (legacy `Move up / down / top / bottom` permanently removed). `NotionPropertyMenu` + `PropertyIconPicker` + `src/shared/property-format.ts` are shared across Databases and EX Tables (desktop flyouts + mobile inline bottom-sheet accordions; zero AI/permissions): monochrome icons, descriptions, Select/Multi-select/Status sort/drag/rename/10 Notion colors, Number 17 formats + decimals + live `Number`/`Bar`/`Ring` cells + BiDi-safe `dir="ltr"` isolation + formatted `Calculate` footers, and Date formats (`January 1, 2024` default). Table views provide desktop hover `+`/`⋮⋮`/checkbox row gutters, persisted vertical row drag-and-drop (`databaseRows.reorder`), sticky-Name mobile long-press menus, and `EX Table` custom icons + `252px` steady bottom sheet bar. `build/installer.nsh` overrides `customRemoveFiles` with a same-volume check so Windows NSIS updates succeed on non-`C:` drives.

- **Desktop Custom Drive Storage & Same-Drive Install/Updates (v0.22.0):** `src/shared/data/paths.ts` resolves `AL_DAFTER_DATA_DIR` > `storage-location.json` (`customDataDir`) > OS default for both Electron and the local MCP server, while `validateCustomDataDir` blocks drive roots, installation directories (preventing update data loss), and nested/self paths. `Settings → General` exposes Desktop-only (`!isMobile && storageInfo`) **Workspace data folder** migration (`Vault.backupTo()` WAL-free `VACUUM INTO` + `Vault.validateBackupFile()`, mandatory safety backup, original preserved) and **App installation folder** controls (including Linux AppImage in-app relocation via `src/main/linux-appimage.ts` to stable `AL-Dafter.AppImage` + `.desktop` sync on relocate & `appimage-filename-updated`, plus `scripts/install-linux.sh` shipped in Linux release artifacts). `build/installer.nsh` adds `customUnInstallCheck` alongside `customRemoveFiles` for seamless legacy pre-`v0.21.0` cross-drive Windows upgrades.

- **First-Party Codebase Naming Ownership & Encrypted P2P Peer Device Identification (v0.23.0):** Never name AL-Dafter source files, database files, TypeScript/React symbols, or CSS classes after third-party apps (comments, `.md` docs, factual external-format import UI, and narrow backwards-compatibility readers are fine). The vault database is `al-dafter.sqlite` (`LEGACY_DATABASE_FILE = 'al-dafter-notion.sqlite'` auto-migrates via `Vault.migrateLegacyDatabaseFile()` using `VACUUM INTO` + `PRAGMA integrity_check` + atomic rename + `backups/al-dafter-pre-rename-*.sqlite`). Bundled covers live under `/covers/gallery/` and `/covers/space/`, and `normalizeBundledCoverPath()` in `src/renderer/assets.tsx` (shared by `useAssetUrl`, `coverUrl`, and album thumbnails) remaps legacy `/covers/notion-gallery/` and `/covers/notion/` paths transparently; `blocknote-persistence.ts` still accepts legacy `notion-inline-date` spans alongside `ws-inline-date`. P2P sync exchanges `MSG_PEER_INFO` (`0x03`) strictly inside AES-256-GCM encryption (allowlisted coarse `{ kind, platform }` only, zero hostnames/IPs/hardware IDs, backwards-compatible with pre-`v0.23.0` peers) and `P2PSyncPanel.tsx` renders `"This device"` plus an individual card per connected peer with real icons (`Monitor`/`Smartphone`/`Globe2`/`Wifi`), `#1`/`#2` disambiguation, non-wrapping mobile headers, and RTL BiDi isolation.
- **Click-to-Open `Move to`, Instant Block Moves & Consolidated Single-Bar `EX Table` (v0.24.0):** `Move to` in block, database, and table row menus is strictly click-to-open (never hover-triggered), closing the parent menu and opening a standalone collapsed `Pages` card (`WorkspaceMoveToPopover`, with matching collapsed tree & lock badges in `MovePageDialog` and `shouldAutoFocusInput()` mobile guards). Locked-section pages refuse to expand, hide nested subpages from search, and trigger `onRequireUnlockPage` before accepting moves across all surfaces. Block `Move to` serializes live mounted blocks, inserts into the target page, immediately calls `editor.removeBlocks(...)`, and dispatches `al-dafter:flush-blocks` (zero ghost blocks). `EX Table` has ONE consolidated toolbar (`.ex-formula-bar` and `.ex-fn-chip` removed) with centered compact `[A2] [fx] [input]`, compact `"Search"`, container-query wrapping (`@container (max-width: 610px)` / `440px`, full-width open search row on narrow screens), and a blue `Σ` Radix dropdown (`SUM`/`AVG`/`MIN`/`MAX`/`COUNT`). Capture-phase ProseMirror shortcuts in `BlockNoteWorkspaceEditor.tsx` ignore `input, textarea, select` and require `Array.isArray(block.content)` for Backspace-to-title; `ExTableBlock` lets modifier shortcuts (`Ctrl+K` etc.) bubble while isolating plain editing keys, locks the formula-bar target cell on focus, and runs `normalizeExCellInput()` from `ex-table-engine.ts`.

### OTA and CI

- Update traffic is HTTPS GET-only. No analytics, telemetry, request bodies, device IDs, or machine binding are added.
- Remote OTA schema 2 fetches the current manifest through the public GitHub Contents API, downloads `web-bundle.zip` from the public `ota` branch mirror on `raw.githubusercontent.com`, verifies the manifest's SHA-256 and size, unpacks it, then verifies every contained asset again. The identical files are published on GitHub Releases; the API/mirror path is required for fresh browser CORS responses.
- The manifest endpoint is fixed to `api.github.com`; bundle hosts are allowlisted to `raw.githubusercontent.com`. Localhost is allowed only for local E2E servers.
- No Ed25519 keys, `PATCH_SIGNING_KEY`, or custom update-signing secrets are used. Android APK signing is separate and only for native releases.
- `.github/workflows/build.yml` builds all native platforms by default. A commit message containing `[ota-only]` skips Windows/Linux/Android and publishes only the web OTA artifacts. Both full and OTA-only releases mirror the verified manifest/ZIP/checksums to the public `ota` branch for browser CORS.
- Every release runs `scripts/security-audit.mjs` against tracked files and built artifacts. It rejects database files, userData/backups, secrets, private keys, pairing payloads, local user paths, and forbidden archive entries. Large files are scanned in overlapping chunks, and unsupported ZIP methods or unreadable artifacts fail closed.
- GitHub Secrets required for native releases: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. The GitHub token needs `workflow` scope to update Actions.
- The release tag guard prevents overwriting an already published version.

### Testing

- E2E failure hooks such as `AL_DAFTER_TEST_FAIL_ROW_UPDATE_ONCE` are test-only and must never become production behavior.
- Use stable selectors (`data-row-id`, roles, labels). Do not weaken assertions to make timing-dependent tests pass.
- Electron profiles may remain locked briefly on Windows; test cleanup must not hide assertion failures.
- Run the complete suite after changes to shared API, storage, sync, updater, or app-shell code.
- **Review vault:** `node scripts/seed-review-vault.mjs --source <sanitized-export.json> --target <dataDir> [--shots <dir>] [--whiteboard "Title A,Title B"]` wipes the target, clears the reference seed, and seeds pages, databases and rows through the real Electron API. The script must never contain workspace titles or personal paths: everything comes from the export at runtime. Screenshots must be written outside the repository.

## Definition of done

- Requested behavior is implemented without violating the exclusions.
- Typecheck and all tests pass.
- Build and relevant package/OTA smoke checks pass.
- `npm audit --audit-level=high` reports no unmitigated high/critical issues.
- `npm run security:audit` passes for tracked files and release artifacts.
- No secrets, user data, scratch screenshots, or generated release artifacts are staged.
- Documentation and `NOTION_BENCHMARK.md` reflect the verified result and any remaining limitation.
