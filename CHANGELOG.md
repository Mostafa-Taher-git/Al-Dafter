# AL-Dafter Changelog

## [0.31.0] - 2027-01-02

### Database & All 7 Views Polish (Full Group Panel, Board Inline Creation/Edit & Column Menu, List/Feed/Table/Gallery/Timeline Craft, Side Peek Discussions) & EX Table 1-Based Row Numbering

- **Full `Group` Panel Across Database Views (`DatabaseGroupPanel.tsx`, `database-dnd.ts`, `DatabaseView.tsx`, `styles.css`, `mobile.css`):**
  - Replaced the stub Group dropdown with a complete `Group` panel (and touch-friendly mobile bottom sheet) offering `Group by`, `Sort` (`Manual`, `Alphabetical`, `Reverse alphabetical`), `Hide empty groups` switch, `Color columns` switch, `Groups` header with blue `Hide all` / `Show all` bulk toggle, `dnd-kit` drag-reorderable group pills with row counts, and per-group `Eye`/`EyeOff` visibility toggles.
  - Persisted `groupSort`, `hideEmptyGroups`, `hiddenGroups`, and manual `boardColumns` order cleanly to SQLite + Yjs and wired them consistently across Board, Table, List, and Gallery views (reachable from both the toolbar `Group` button and Board column `•••` → `Edit groups`).
- **Board View Craft Polish (`DatabaseBoardView.tsx`, `DatabaseView.tsx`, `styles.css`, `mobile.css`):**
  - Reordered column header actions to `•••` before `+` with accent-tinted styling on colored columns, rounded `10px` tinted columns and card fills, bordered column-tinted `+ New page` slots, and a floating `[New group] [Done ↵]` creator bar directly beneath `+ New group`.
  - Streamlined the column `•••` menu to `Edit groups`, `Show/Hide aggregation`, `Hide group`, `Move to Trash` (inline confirmation), and a single-column vertical `Colors` list with `16px` rounded swatches and checkmark indicator.
  - Switched resting Board cards to clean static title text (with muted `New page` placeholder for untitled rows and direct click-to-open Side Peek), added immediate auto-focused inline `Type a name...` card creation (at top via header `+`, at bottom via `+ New page`), and added the hover `[✎ | •••]` pill switching to `[◫ | •••]` during inline editing (with `86px` mobile inline-end clearance and logical RTL margins so mobile/RTL pills never overlap card text).
- **List, Table, Gallery, Feed, Timeline, Calendar & Side Peek Polish (`DatabaseView.tsx`, `PageComments.tsx`, `Editor.tsx`, `DatabaseRowProperties.tsx`, `database-cells.tsx`, `styles.css`, `mobile.css`):**
  - **Side Peek Row `Discussions` & `Empty` Placeholders:** Database item pages opened in Side Peek, Center Peek, or Full Page now render muted `Empty` placeholders on empty Row Properties cells followed by a `Discussions` heading and clickable `[Avatar] Add a comment...` trigger above a hairline divider before the body (while keeping regular non-row pages clean at rest).
  - **List & Feed Views:** Replaced exposed raw trash icons with a clean hover-revealed `•••` action menu (`Open page`, `Open in side peek`, `Rename`, `Duplicate`, `Move to group…`, `Copy link`, `Delete`), fixed desktop `.list-row-properties` flex shrinking so Status/Select pills never truncate (preserving strict `30px` row height and static flex flow on mobile/RTL), and added subtle author + relative edit timestamp headers to Feed cards.
  - **Table, Gallery, Timeline & Calendar:** Added crisp top and bottom hairlines to Table column headers while preserving exact `36px` header height and AL-Dafter's signature blue top accent line on active view tabs across all 7 views; cleaned up empty Gallery previews and added inline Gallery card renaming (preserving exact `321px` / `264px` / `384px` card tracks); added icons + readable minimum widths (`76px`) and tooltips to Timeline bars and icons to Calendar `No date` chips.
- **EX Table 1-Based Row Numbering & Lossless Legacy Formula Migration (`ex-table-engine.ts`, `ExTableBlock.tsx`, `vault-helpers.ts`, `src/mcp/server.ts`):**
  - Switched EX Table row gutters, coordinates (`A1`, `B1`), AutoSum, quick formulas, row-add shifting, and default/blank sheet templates from 2-based (`2, 3, 4…`) to intuitive 1-based row numbering (`1, 2, 3…`).
  - Added an automatic, tokenizer-safe, idempotent migration (`rowBase: 1`) in `parseExTableData` that shifts legacy pre-`v0.31` 2-based formulas (`=C2*D2`, `=SUM('Sheet 1'!E2:E4)`, `=$C$5`) down by 1 row without touching string literals (`"E2"`), sheet names (`Sheet2!`), or new 1-based MCP payloads that already reference row 1.

## [0.30.0] - 2027-01-01

### Whiteboard Overhaul (Universal 8-Handle Resize, Smart Connected Arrows & Image Support), All 7 Database Views & Row Properties Panel, Zero-Lag Typing & Smart P2P Sleep, and Freeze-Free Large Obsidian/Notion Paste

- **Whiteboard Overhaul (`WhiteboardBlock.tsx`, `types.ts`, `vault-helpers.ts`, `styles.css`, `mobile.css`):**
  - **Universal 8-Direction Resize Handles:** Selecting any shape, text box, sticky note, image, or pen stroke reveals 8 resize handles (`nw`, `n`, `ne`, `e`, `se`, `s`, `sw`, `w`) with enlarged touch hit targets on mobile. Corner resizing text scales `fontSize` proportionally (`10..120px`), edge resizing adjusts wrap width, images lock aspect ratio by default (`Shift` frees ratio), pen strokes scale cleanly, and connected arrows recompute live.
  - **Smart Connected Arrows & Lines:** Arrows and lines snap start and end points (`startBinding` / `endBinding`) to `top`/`right`/`bottom`/`left` anchors of any shape, text, sticky note, or image with visual snap feedback. Dragging a connected arrow moves the arrow together with all currently bound elements; dragging either endpoint handle independently detaches or re-attaches just that tip or tail; `Detach` unlinks bindings cleanly; deleting any bound element clears stale references automatically.
  - **Images Inside Whiteboard & Zero Ghost Dots:** Added an `Image` tool (`I`) plus capture-phase `Ctrl+V` clipboard image paste (checking both `clipboardData.files` and `clipboardData.items`) storing images offline via `asset:<sha256>`. Guarded against accidental zero-size clicks/taps so clicking empty canvas with Pen/Shapes/Arrows never leaves stray ghost dots, and wrapped `setPointerCapture` safely.
- **Database Views Overhaul (All 7 Views) & Live Row Properties Panel (`DatabaseRowProperties.tsx`, `DatabaseView.tsx`, `DatabaseBoardView.tsx`, `Editor.tsx`, `App.tsx`, `vault.ts`, `local-api.ts`, `styles.css`, `mobile.css`):**
  - **Notion-Style Row Properties Panel in Side Peek, Center Peek & Full Page:** Added `DatabaseRowProperties` directly below a database item's title showing all row properties with live bi-directional editing (`al-dafter:database-updated`) and an inline `+ Add a property` creator (mobile sheet on touch, zero native `<select>`, RTL-aligned numbers).
  - **Live Real-Time Title Sync & Smooth Side Peek:** Renaming a database row page in Side Peek updates Table, Board, List, Gallery, Calendar, Timeline, and Feed views instantaneously (`al-dafter:page-title-live` + 240ms non-destructive debounced autosave) across both SQLite and IndexedDB v4 (`local-api.ts` bi-directional `pages.update` ↔ `databaseRows.update`). Side Peek auto-collapses the sidebar cleanly without multi-frame CSS width reflow, glides in via GPU-composited transform, and closes on the first `Escape` press even when focus is inside `.bn-editor` (still closing open menus/slash menus first).
  - **List View & All 7 Views Polish:** Scoped Favorites/Trash `.list-view` padding exclusively to `section.list-view` so Database List View aligns flush under the view tabs, moved `.list-row` action/delete buttons into flex flow (`position: static`) eliminating LTR/RTL overlap, added grouping & property-visibility filtering to List and Gallery, unified `.is-peek-active` blue highlights across all 7 views, auto-renamed default view tabs (e.g., `Table` → `List`) and auto-configured Board `groupBy` / Date columns when switching layouts, fixed `Add view → Feed` tab naming, added Calendar full borders + hover `+` cell add buttons, and wired Timeline's `Show table` toggle + `+ New page`.
  - **Trashed & Deleted Row Crash Guard:** Deleting or trashing a database row's page closes open Side/Center Peek immediately (`al-dafter:pages-removed`) with zero `Page <id> was not found.` toasts, and both SQLite `getDatabase()` and IndexedDB v4 `databaseDetailCurrent()` filter out trashed row pages (automatically restoring the row if the page is restored from Trash).
- **Zero-Lag Typing/Backspace & Smart Low-Power Background P2P Sync (`BlockNoteWorkspaceEditor.tsx`, `App.tsx`, `p2p-sync.ts`):**
  - Replaced synchronous per-keystroke `flushSync()` IPC calls during active typing with a `180ms` debounced durability flush (retaining immediate synchronous `flushSync(true)` on `beforeunload`, `pagehide`, `visibilitychange`, unmount, and close), patched ordinary block updates in-place instead of re-fetching full pages over IPC, and cached `emitHistoryState` so unchanged undo/redo booleans never flood DOM events.
  - Decoupled P2P snapshots from active typing via `al-dafter:typing-activity` (`1.5s` connected / `6s` offline debounce) and slowed idle background `pollTimer` (`15s`) and idle zero-peer `heartbeatTimer` (`30s`) while hidden in the system tray, keeping WebRTC signaling awake for instant mobile wake-up and immediate foreground catch-up.
- **Freeze-Free, Crash-Proof Large Obsidian & Notion Full-Page Paste (`markdown-paste.ts`, `BlockNoteWorkspaceEditor.tsx`):**
  - Replaced `O(N²)` `text.slice(i)` inline scanning with sticky `/y` regexes, constrained `parseDomTable` strictly to direct table rows (ignoring nested sub-tables, clamped to `500×50`), added `sanitizePasteBlocks` to guarantee strict BlockNote schema compliance (lifting children off void/leaf blocks, flattening nesting `> 5`, cleaning malformed links/tables), wrapped Notion & rich HTML paste branches in `try/catch`, and chunked pastes `> 40` blocks across `requestAnimationFrame` while pausing sync flushes so 300–900+ block Obsidian/Notion pages paste smoothly without freezing.

## [0.29.0] - 2026-12-31

### First-Party Image Block Overhaul (Copy, Download, Select-Only Floating Toolbar & 8-Direction Resize), Grip-Handle Subpage → Database Drag & Database Host Block Preservation

- **First-Party `ImageBlock` Overhaul (`ImageBlock.tsx`, `image-actions.ts`, `schema.ts`, `EditorFormattingToolbar.tsx`, `EditorContextMenu.tsx`, `block-menu-capabilities.ts`, `vault-helpers.ts`, `main/index.ts`, `preload/index.ts`, `styles.css`, `mobile.css`):**
  - **Native Copy Image (Inside AL-Dafter & External Apps):** Added trusted desktop `desktop:copy-image` IPC (`nativeImage` + `clipboard.write`) with Async Clipboard API (`ClipboardItem` PNG) fallback on Web/Mobile so copying an image from the selection toolbar, right-click context menu (`Copy image`), `⋮⋮` block grip menu, Fullscreen lightbox, or `Ctrl+C` writes a real PNG image to the OS clipboard for pasting both back into AL-Dafter and into external apps.
  - **Working Download Image & Filename Preservation:** Replaced BlockNote's broken default download button with `downloadMediaAsset` supporting `asset:<sha256>`, `local:`, `data:`, `blob:`, bundled `/covers/...`, and `http(s):` media, and fixed `vault-helpers.ts` so `data.name` is preserved on `image`, `video`, and `audio` blocks.
  - **Clean Select-Only Floating Image Toolbar:** Removed BlockNote's cryptic `A` rename and toggle-preview buttons and suppressed the redundant `.bn-formatting-toolbar` and stray full-width ProseMirror selection box on images. Selecting an image (click/tap, never hover — keeping it completely distinct from the `⋮⋮` block grip menu) reveals a clean, tooltipped 7-action toolbar (`Copy image`, `Download image`, `Full screen`, `Align`, `Caption`, `Replace`, `Delete`), portaled and clamped inside `.main-pane` / `.peek-content` cleanly above the image on desktop (flipping below at the top edge, hiding during resize/fullscreen, and never clipping into the sidebar on narrow images), and rendered as a single non-wrapping touch-safe row above the frame on mobile (`mobileSheet` `44px` `Align`/`Replace` popovers, zero accidental tap-downloads, and IME-safe caption scrolling).
  - **8-Direction Proportional Resize & Pixel-Width Persistence:** Added 4 corner (`nw`, `ne`, `sw`, `se`) and 4 edge (`n`, `s`, `e`, `w`) proportional resize handles with live dimension readout and fixed `vault-helpers.ts` clamping (`25..4000`) so resized pixel widths persist across reloads while legacy percentage widths (`25..100`) stay backwards-compatible.
- **Inline Subpage `⋮⋮` Grip-Handle Drag into Embedded Databases & IDB v4 Resurrection Fix (`BlockNoteWorkspaceEditor.tsx`, `page-drag.ts`):**
  - Published `startPageDrag` (with `skipPlainText: true`) on capture-phase `dragstart` from BlockNote's `[data-test="dragHandle"]` / `.bn-side-menu` when dragging an `inlinePage` block and ended `SideMenuExtension` drag state cleanly before removing the dropped block so dragging via the `⋮⋮` grip handle attaches the subpage as a database row and removes the inline block immediately with zero ghosts or dangling drag previews.
  - Filtered `deletedRef.current` in both `useBlockNotePersistence` reconciliation effects so stale `blocks` props during async IndexedDB v4 deletes can never resurrect a removed block under a fresh UUID.
- **Embedded Database Host Page Block Preservation (`Editor.tsx`, `BlockNoteWorkspaceEditor.tsx`):**
  - Removed the blind `index < 2` block-hiding filter on database host pages (limiting suppression strictly to the 4 exact seeded reference intro texts on starter pages) so creating a database via `/table view` (or any database slash command) preserves 100% of pre-existing user blocks above/below it cleanly across reloads, flushes pending edits, removes empty slash trigger paragraphs, and simplifies `+ Add block below database`.

## [0.28.0] - 2026-12-30

### Scroll-Safe Marquee Selection, Inline Subpage → Database Drag-and-Drop, Hierarchical Settings Page Pickers, EX Table Sheet Reordering, Link Color Preservation & MCP Upgrades

- **Scroll-Safe Marquee Multi-Block Selection (`Editor.tsx`, `BlockNoteWorkspaceEditor.tsx`):**
  - Anchored rubber-band marquee coordinates in scroll-container (`.main-scroll` / `.peek-content`) content space instead of viewport `clientY`, recomputed selection on both `pointermove` and `scroll` events, added smooth `requestAnimationFrame` edge auto-scrolling, clamped the visual marquee rectangle inside scroll bounds, and extended marquee initiation to widescreen `.main-scroll` outer margins. Top blocks scrolled above the viewport stay 100% selected for `Delete`, `Ctrl+C`, and `Ctrl+D`.
- **Direct Inline Subpage Drag-and-Drop into Embedded Databases (`blocks.tsx`, `BlockNoteWorkspaceEditor.tsx`, `DatabaseView.tsx`, `DatabaseBoardView.tsx`):**
  - Isolated `.inline-page-wrap` (`contentEditable={false}`) and stopped drag propagation so ProseMirror never hijacks or freezes when dragging an inline subpage card.
  - Switched Table & Board page-drop handlers to capture phase (`onDragOverCapture` / `onDropCapture`) with re-entrancy guards so cell `<input>` elements never swallow page drops as pasted UUID text, and wired race-free live block removal (`al-dafter:remove-editor-block` matching by `blockId` or `pageId`) with immediate flush and zero ghosts.
- **Trash / Delete / Back Navigation Discipline (`App.tsx`):**
  - Trashing or deleting the active page now switches strictly to the **immediately preceding open tab** (never opening an arbitrary unopened page), or falls back to the configured **Landing Page** (`Home` by default) when no open tabs remain.
  - Clicking `Back` in `Trash` / `Favorites` and closing the last open tab now return cleanly to the configured Landing Page.
- **Link Text Color Preservation (`styles.css`):**
  - Fixed `.bn-editor a` CSS rules that previously forced `var(--muted)` / `var(--text)` over user-selected inline (`[data-style-type='textColor']`) and block (`[data-text-color]`) colors; custom colors now paint cleanly on both link text and underlines (rest & hover, Dark & Light) and reset cleanly back to `Auto`/`Default`.
- **`EX Table` Sheet Tab Drag-and-Drop Reordering (`ExTableBlock.tsx`, `styles.css`, `mobile.css`):**
  - Added HTML5 drag-and-drop sheet tab reordering (with RTL-aware drop indicator line) plus `Move left` / `Move right` actions inside a native `.is-mobile-sheet`-enabled sheet menu (`44px` touch buttons on mobile), preserving all cross-sheet formulas and persisting order across reloads.
- **Hierarchical Searchable Settings Page Pickers & Reliable Overlay Dismissal (`WorkspacePagePicker.tsx`, `WorkspaceMoveToPopover.tsx`, `WorkspaceSelect.tsx`, `RadixUI.tsx`, `SettingsView.tsx`, `HomeSettingsPanel.tsx`, `electron.vite.config.ts`, `package.json`):**
  - Replaced flat page dropdowns in `Settings → General → Landing page`, `Settings → Home → Quick notes → Target page`, and `Settings → Home → My tasks → Source page` with a compact `280px` searchable, collapsed-by-default hierarchical **`Pages`** tree card (with caret expansion, instant search, and zero-leak locked-section filtering).
  - Deduplicated `@radix-ui/react-dismissable-layer` (`^1.2.3`) across all Radix primitives, portaled `WorkspaceSelect` into `ModalLayerContext`, and fixed `.mobile-sheet-backdrop` direct tap dismissal inside full-bleed mobile `WorkspaceDialog`s so clicking/tapping empty space or pressing `Escape` dismisses ONLY the open dropdown/picker without trapping the user or closing Settings.
- **Cover Picker `Album` & `Settings → General` Tray Spacing Polish (`Editor.tsx`, `SettingsView.tsx`, `styles.css`):**
  - Removed the redundant `.cover-album-remove` `×` button from Cover Picker's `Album` tab (rename/delete live in `Settings → Album`).
  - Separated `Minimize to tray` and `Quit AL-Dafter` into `.settings-tray-actions` so they sit cleanly below `Launch on system startup` without overlapping the divider border.
- **Local MCP Server Upgrades, Pause Toggle & UI Cleanup (`src/mcp/server.ts`, `src/shared/data/vault-helpers.ts`, `src/shared/types.ts`, `SettingsView.tsx`, `tests/mcp.test.ts`):**
  - Fixed `normalizeBlockData` so `textTable` (EX Table) blocks preserve structured multi-sheet payloads (JSON string, object, or top-level `{ name, activeSheetId, sheets, columns, rows }`) instead of silently stripping them, raised plain `table` row limits to 1,000, and expanded `al_dafter_create_database` / `al_dafter_update_database_columns` schemas to support all rich column metadata (`icon`, `optionColors`, `format`, `showAs`, `barColor`, `wrap`, etc.).
  - Added a local-only **`Allow local MCP access`** toggle (`app-settings.mcpEnabled`, default `true`) in `Settings → AL-Dafter MCP` that immediately pauses/resumes all external stdio MCP tool calls without editing client configs, and removed the hardcoded `Supported clients` grid in favor of universal stdio MCP guidance.

## [0.27.0] - 2026-12-29

### Home Customization Settings, Peek Chrome Overhaul, Graph Monograms, Color-Reset & Link/Turn-into Fixes

- **`Settings → Home` Customization Page & Flexible `HomeView` (`HomeSettingsPanel.tsx`, `HomeView.tsx`, `home-settings.ts`, `SettingsView.tsx`, `crdt.ts`, `vault.ts`, `local-api.ts`):**
  - Added a dedicated **`Settings → Home`** section (also reachable from Home's `Customize → Home settings…`) with CRDT-synced customization for all 4 Home widgets using Radix `WorkspaceSelect` (zero native `<select>`):
    - **Recently visited & Favorites:** switch between `Cards` (with optional `Show page covers`), `Compact`, and `List` layouts, configure sort order (`Most recently visited` / `Workspace order`, `Last edited`, `Title A–Z`), and adjust max item counts (expanding recent visit memory to 32 pages).
    - **Quick notes auto-archive:** configure timed archival (`Off`, `24h`, `3d`, `7d`, `30d`) to either an auto-created **`Quick Notes Archive`** page or any unlocked target page, plus on-demand **`Archive now`** from both Home and Settings (writes formatted timestamped blocks first before clearing the draft).
    - **My tasks sources & layouts:** pull tasks from `All tasks (databases & checklists)`, `Databases only`, `Page checklists only`, `Specific page`, or `Specific database` via fast indexed `blocks.listByKind`, display as `List`, `Compact`, or `Grouped by source`, toggle `Show completed tasks`, and toggle checklist checkboxes directly from Home with full reload persistence and strict zero-leak locked-section filtering.
- **Peek Chrome Overhaul & Topbar Cleanup (`PeekHeader.tsx`, `Topbar.tsx`, `App.tsx`, `DatabaseTableView.tsx`):**
  - Removed the `Open graph view` button from regular page topbars (kept on core hub views).
  - Rebuilt Side Peek & Center Peek headers: auto-collapses the desktop sidebar when Side Peek opens (restoring cleanly on close/center-switch if untouched), shows `Add to [Parent ▾]` only on newly created subpages with a collapsible zero-leak **`Pages`** tree card, reveals Peek mode switcher (`Side peek`, `Center peek`, `Full page`, `New tab`, `Edit view default`) and sibling row navigation (`⌃`/`⌄` + `Alt+K`/`Alt+J`) cleanly on hover (always visible on mobile touch), highlights the active peeked database table row in blue, removes the lock glyph next to `Share`, and enforces layered `Escape` on mobile Peek sheets.
- **Graph View Section Monograms & Reliable Node Clicks (`GraphView.tsx`, `graph-monogram.test.ts`):**
  - Replaced the file icon inside Section nodes with crisp 1–3 letter uppercase initials (stripping Arabic definite article `"ال"` on multi-word Arabic names and joining with thin spaces).
  - Deferred `<svg>` pointer capture until actual drag (`>= 5px`) so clicking page nodes opens them reliably on every click without firing after drags.
- **Authoritative Color & Block Data Reset Persistence (`vault.ts`, `vault-helpers.ts`, `local-api.ts`, `blocknote-persistence.ts`, `BlockNoteWorkspaceEditor.tsx`):**
  - Fixed `vault.updateBlock` so resetting block or inline text/background colors (or alignment/callout/list props) back to `Default` authoritatively removes stale keys from SQLite instead of resurrecting them from prior `data_json`, normalized `'default'` color values away cleanly, fixed synced-block placement resurrection, and enabled synchronous unmount `flushSync(true)` on Web/Mobile IndexedDB v4.
- **`Turn into → Page` Fix, Link Toolbar (`Open in browser`), Direct Link Clicks & Zero-Lag Link/Peek Flows (`EditorLinkToolbar.tsx`, `BlockNoteWorkspaceEditor.tsx`, `blocks.tsx`, `block-transforms.ts`, `App.tsx`, `main/index.ts`):**
  - Fixed `Turn into → Page` to read the live block text as the new child page title (never `"Untitled"`), migrate nested child blocks, refresh pages immediately, swap via clean insert+remove on the atomic `inlinePage` block, and open cleanly on click; removed `Page in` and `Divider` from `Turn into`.
  - Replaced BlockNote's broken `"Open in new tab"` button with a custom `EditorLinkToolbar` featuring **`Open in browser`** (`api.openExternal`, including `mailto:`) / **`Open page`** (for `#page=` links) plus **`Copy link`**, and enabled direct left-clicking links in `.bn-editor` to open them without hijacking drag selections.
  - Eliminated link-insert and Peek lag by making `convertLinkBlockDisplay` 0ms instant (optimistic insert + background preview enrichment) and isolating `peekEpoch` from `editorEpoch` so opening/navigating Peek or `/page` never unmounts/remounts the background editor.
- **Right-Click `Display as` Fit & Fullscreen PDF `Exit full screen` / `Download` Fixes (`EditorContextMenu.tsx`, `DocumentFileBlock.tsx`, `styles.css`):**
  - Stacked the `Display as` label above a 4-column pill grid so all 4 buttons fit inside `.editor-context-menu` with `0px` overflow.
  - Enforced `-webkit-app-region: no-drag` across fullscreen modals and underlying titlebar drag strips, isolated portal click/mousedown bubbling, added CSP-safe `decodeDataUrlBytes` fallback for legacy `data:` downloads, and surfaced download confirmation notices inside the fullscreen viewer header.

## [0.26.0] - 2026-12-29

### Deep Reliability, Power Features, Whiteboard Precision, Layout & Search Polish, and Strict Zero-Leak Locked Sections

- **Whiteboard Precision, Live Typing, Arrows/Lines & Auto-Contrast (`WhiteboardBlock.tsx`, `vault-helpers.ts`, `styles.css`):**
  - Fixed coordinate alignment (`toWorld()` now projects directly from `svg.getBoundingClientRect()` instead of `getScreenCTM()`, eliminating placement shifts across zoom levels, DPI scaling, and RTL).
  - Eliminated doubled/mirrored text while editing text boxes and sticky notes by suppressing SVG `<text>` during active `<textarea>` editing and matching live font size, line height, and padding (`0px` visual jump on commit).
  - Fixed a critical Line/Arrow rendering bug where shafts rendered with zero length, added `line` to strict `normalizeBlockData` validation (eliminating false `"Whiteboard element shape is invalid"` toasts), added 14px transparent hit targets + Shift 45° angle snapping, enabled live color recoloring mid-edit without resetting text, upgraded sticky-note ink to exact WCAG 2.1 sRGB auto-contrast (`#191919` on Yellow/Orange/light colors, `#ffffff` on Red/Blue/Dark), added adaptive default ink for Dark theme, and cleared the mobile `"Reset"` button from the `24×24` corner resize handle.
- **Database Inline `•••` Title Menu vs Block Grip `⋮⋮` Menu & Drag-and-Drop Page Attachment (`DatabaseView.tsx`, `DatabaseBoardView.tsx`, `vault.ts`, `local-api.ts`):**
  - Split embedded database menus cleanly: clicking the inline `•••` button beside an embedded database title now opens a compact 4-item menu (`View database`, `Edit title`, `Edit icon`, `Hide title` — zero `Edit layout` or block clutter) without blue-highlighting the entire database; the left `⋮⋮` block grip retains the full database block menu and full-block blue selection highlight.
  - Added `databaseRows.attachPage` so dragging any Sidebar page onto a Database (or directly into any Board column) converts/attaches it as a row while preserving 100% of its blocks and subpages (updating properties in place on re-drops without duplicating rows).
- **Layout Editor (`Customize layout`) Overhaul (`LayoutEditor.tsx`, `Editor.tsx`, `page-chrome.tsx`, `styles.css`):**
  - Changed default apply scope from `Apply to all pages` to **`Apply to this page only`** (listed first in the apply dropdown) and fixed `Editor.tsx` / `LayoutEditor.tsx` layout precedence so page-only changes (including `Property icons` and `Database templates` on database host pages) take immediate effect and persist.
  - Fixed the `Full width` left-shift bug: `.layout-section` cards now span `100%` of `.layout-wireframe` and expand symmetrically across the canvas (`540px` → full width) when toggled.
  - Added preview cover banner, page icon preview, glowing blue drop-preview slots for `Add to page` / `Add to panel` popovers, expanded inline `Backlinks` mode, and tightened mobile topbar spacing.
- **Search (`Ctrl+K`) & New Tab (`Ctrl+T`) Highlight Preview Pane Polish (`Overlays.tsx`, `NewTabDialog.tsx`, `styles.css`, `mobile.css`):**
  - Highlight pane toggle now turns signature Notion blue when active with a `WorkspaceTooltip` (`Hide highlight pane` ↔ `Show highlight pane`), shrinks the dialog smoothly to compact single-column width (`.is-compact`) when closed, renders a sleek rounded preview card with top-right Copy link & Open actions (with or without a cover), and enforces zero horizontal scrollbars across long unbroken content and Arabic RTL.
- **100% Zero-Leak Locked Private Sections (`Overlays.tsx`, `NewTabDialog.tsx`, `MovePageDialog.tsx`, `WorkspaceMoveToPopover.tsx`, `BlockNoteWorkspaceEditor.tsx`, `Topbar.tsx`, `page-chrome.tsx`, `App.tsx`, `section-lock.ts`):**
  - Hardened `isSectionUnlocked` to fail closed and enforced strict zero-leak filtering across all 11 surfaces while a section is locked: Search (`Ctrl+K`), New Tab (`Ctrl+T`), Home, Library, Graph, Meetings, Trash & Trash Search, Backlinks, `Move to` (`MovePageDialog` & `WorkspaceMoveToPopover`), `/Link to page` & `/Mention a page` pickers, `@`/`[[` menus, Breadcrumb popovers, `LayoutEditor` preview picker, and Peek `Add to` menu — until unlocked with the section password from the Sidebar.
- **Editor Reliability, `EX Table`, Graph View, Synced Blocks, P2P Sync & Multi-Tab Memory (`BlockNoteWorkspaceEditor.tsx`, `ExTableBlock.tsx`, `GraphView.tsx`, `p2p-sync.ts`, `peerjs-transport.ts`, `ringtone-audio.ts`, `App.tsx`):**
  - Fixed `/synced` block creation on fresh pages so new synced blocks persist immediately to SQLite without sending transient BlockNote IDs as `syncSourceId`.
  - Switched editor `Ctrl+Z`/`Ctrl+Y` and Topbar Undo/Redo buttons to ProseMirror-native history with zero false `"changed in another window"` conflict toasts, fixed fullscreen viewer/embed close-button titlebar clearance + layered `Escape`, added marquee multi-block selection, `/icon` & `/emoji` full `IconPicker` with `inlineIcon` chips, URL Link Display Switcher (`URL` / `Mention` / `Bookmark` / `Embed`), structured Notion HTML paste, auto-resizing multi-line page titles, and Sidebar right-click menus.
  - Fixed `EX Table` invisible text carets/selections, eliminated auto-selecting `A2` on page open, highlighted the entire `EX Table` block on grip menu open, and added title & per-sheet icon support.
  - Overhauled Graph View with persisted settings (`graphSettings`), unlocked Section hub nodes, hover neighbor dimming, and auto-sleeping physics; upgraded Calendar alarms to continuous looping Web Audio chimes (`fullscreen_long` default); hardened PeerJS full-mesh P2P sync with deduplication, ephemeral anonymous peer tags, heartbeat liveness, and strict revision bumps for single-character edits.
  - Verified automatic background tab hibernation (only the active tab mounts an editor) and added race-free bounded LRU per-tab scroll position restoration (max 32 tabs).

## [0.25.1] - 2026-12-28

### Straight-Line Outdented Table Gutters (Database Table, `EX Table` & `Library`)
- **Zero-Gap Table Alignment Across All Views (`DatabaseTableView.tsx`, `ExTableBlock.tsx`, `styles.css`, `db-table-parity.spec.ts`):**
  - Eliminated the `68px` dead start-side gap across Desktop Database tables (embedded, full-page, and Full width), `EX Table`, and `Library`: row hover controls (`+ ⋮⋮ □`) now sit cleanly inside a `60px` outdented start-margin gutter (`32px` on `Library`, mirrored in Arabic RTL and safely disabled in narrow `< 840px` windows, Side Peek, and Mobile).
  - Column 1 (`Aa Name` in Database Table, `#` in `EX Table`, `Page name` in `Library`), row content, grouped table headers, and `+ New page` now align straight down in a `0px`-delta vertical line beneath the title and active view/sheet tab.
  - Set trailing utility `<col>` elements to `width: auto` so narrow tables never proportionally stretch the `60px` gutter column, and scoped Database open-menu `.is-menu-selected` blue highlights and row-drag drop lines so they never bleed into the empty start margin.
  - Made `Library` header `Select all` checkbox hover-revealed on desktop (softly visible on mobile touchscreens) to match Database and `EX Table`.

## [0.25.0] - 2026-12-28

### Database UI Polish, Frameless `EX Table` Redesign, Collapsible Toolbars & Evergreen Docs
- **Fixed `View settings → LAYOUT` Icons & Popover Specificity (`styles.css`, `database-shared.tsx`, `DatabaseView.tsx`, `mobile.css`):**
  - Wrapped base `.database-popover button:not(...)` defaults in `:where(...)` so specialized controls (`View settings → LAYOUT` cards, `Hide all`/`Show all`, and property visibility buttons) are never crushed by selector specificity.
  - All 7 layout cards (`Table`, `Board`, `Timeline`, `Calendar`, `List`, `Gallery`, `Feed`) now render full-size `18×18` SVGs inside `58px` bordered cards with blue active highlights, a distinct `ChartGantt` icon for `Timeline`, and clean click-open focus without flashing an outline on the close `×` button.
- **Clean Frameless Database Tables, Hover Select-All Checkbox, Blue Active View Tabs & Toolbar Minimize (`DatabaseView.tsx`, `DatabaseTableView.tsx`, `database-shared.tsx`, `styles.css`, `mobile.css`):**
  - Applied the signature blue top accent line (`border-top: 2px solid var(--blue)`) to active Database view tabs across all views.
  - Hid the desktop header `Select all rows` checkbox at rest (`opacity: 0`), revealing cleanly on header hover, keyboard focus, or active/indeterminate selection while keeping touch reachability on mobile.
  - Removed empty left-gutter borders on `.table-select-cell`, aligned `+ New page` flush under the first column (`Aa Name`), eliminated the stray bottom `tfoot` hairline, and prevented row selection highlights from bleeding into the left gutter.
  - Added hover-revealed `»` Minimize / `«` Expand toolbar toggle (collapsing actions cleanly to `«` + `View settings`, persisted per view in `viewConfig.toolbarMinimized`, mirrored in Arabic RTL, and touch-visible with clean wrap/in-flow mobile search), plus a desktop `Open as full page` (`Maximize2`) icon button on embedded databases.
- **Frameless `EX Table` Redesign & Persisted Minimize Toggle (`ExTableBlock.tsx`, `ex-table-engine.ts`, `styles.css`, `mobile.css`):**
  - Removed the outer box frame/border/shadow on `.ex-table-block`, scoped BlockNote's generic `.bn-editor table` borders/padding/alignment with `:not(.ex-table):not(.text-table)` so native BlockNote simple tables stay intact while `EX Table` sits frameless directly on the page with centered row numbers, opaque frozen/mobile-sticky headers, hover-revealed header Select-All checkbox, `0px` bottom-bar jump between sheets, and the blue top accent line on active sheet tabs.
  - Added hover-revealed `»` Minimize / `«` Expand toolbar toggle (persisted as `toolbarMinimized` in block JSON), keeping `1024px` desktop on one row and `360px` mobile zero-clipping.
- **Evergreen Engineering & User Documentation (`AGENTS.md`, `README.md`, `docs/ARCHITECTURE.md`, `docs/DEVELOPER_GUIDE.md`):**
  - Replaced hardcoded version numbers in `README.md` with a live GitHub Releases badge and latest-release link; refactored `AGENTS.md`, `docs/ARCHITECTURE.md`, and `docs/DEVELOPER_GUIDE.md` into clean, accurate, evergreen references without stale version churn.

## [0.24.0] - 2026-12-28

### Click-to-Open Standalone `Move to` Card, Instant Block Moves & Consolidated Single-Bar `EX Table`
- **Click-to-Open `Move to` Card, Collapsed `Pages` Tree & Locked-Section Enforcement (`WorkspaceMoveToPopover.tsx`, `MovePageDialog.tsx`, `BlockNoteWorkspaceEditor.tsx`, `DatabaseView.tsx`, `DatabaseTableView.tsx`, `DatabaseRowMenu.tsx`, `Topbar.tsx`, `Sidebar.tsx`):**
  - Removed hover-triggered `Move to` flyouts across block grip menus, database menus, and database table row menus: clicking **Move to** now closes the parent menu and opens a standalone floating **Move page to…** card (`Pages` header, top-level pages collapsed with `>` expand carets by default, `44px` mobile touch rows, and no uninvited mobile keyboard auto-focus).
  - Enforced password-locked section protection across every `Move to` surface (block, database, table row, topbar, and sidebar): locked pages display a lock icon, refuse to expand or accept moved items until unlocked via password, and never leak nested subpages in search results while locked.
  - Fixed block **Move to** lag/ghost blocks: single-block and multi-block moves serialize live mounted blocks, insert atomically into the destination page, immediately remove the moved blocks from the live BlockNote editor (`0ms`), and flush persistence cleanly.
- **Consolidated Single-Bar `EX Table` Toolbar, Blue `Σ` Formula Dropdown, Compact `Search` & Formula-Editing Fixes (`ExTableBlock.tsx`, `ex-table-engine.ts`, `BlockNoteWorkspaceEditor.tsx`, `styles.css`, `mobile.css`):**
  - Removed the separate second `.ex-formula-bar` row and inline formula chips, moving a compact `[A2] [fx] [input]` bar into the center of the single top toolbar with container-aware wrapping on narrow screens/portrait phones (`0px` overflow even when Search is open at `360px`).
  - Upgraded the blue `Σ` button into a Radix formula dropdown (`SUM`, `AVG`, `MIN`, `MAX`, `COUNT`, with `44px` mobile bottom-sheet rows) and compacted the search input to a short `"Search"` placeholder.
  - Fixed two formula-editing bugs: stopped BlockNote's capture-phase `Backspace` handler from hijacking focus to `.editor-title` when editing an `EX Table` at block #0 (while letting global shortcuts like `Ctrl+K` bubble normally), locked the formula-bar target cell across clicks, and added `normalizeExCellInput` so highlighting over `=` and typing a formula or function call still evaluates as a formula without misclassifying plain names or dates.

## [0.23.0] - 2026-12-28

### First-Party AL-Dafter Codebase Ownership & Encrypted P2P Peer Device Identification
- **SQLite Vault Filename & Crash-Safe Legacy Migration (`src/shared/data/paths.ts`, `src/shared/data/vault.ts`, `src/main/index.ts`):**
  - Renamed the SQLite database file from `al-dafter-notion.sqlite` to `al-dafter.sqlite`.
  - Added automatic, crash-safe `Vault.migrateLegacyDatabaseFile()` on startup: existing pre-`v0.23.0` vaults replay any pending `-wal`, write a clean copy via `VACUUM INTO`, verify `PRAGMA integrity_check === 'ok'`, atomically rename into `al-dafter.sqlite`, archive a safety backup in `backups/al-dafter-pre-rename-<stamp>.sqlite`, and remove the legacy file with zero data loss.
- **First-Party Component, Module, Asset & CSS Ownership Refactor:**
  - Renamed 18 tracked files and asset folders to first-party AL-Dafter names (`WorkspaceSelect`, `WorkspaceMoveToPopover`, `WorkspaceRenamePopover`, `PropertyMenu`, `EditorFormattingToolbar`, `markdown-paste`, `markdown-export`, `workspace-import`, `workspace-import-shared`, `covers/gallery/`, `covers/space/`, and unit/E2E test specs) and refactored internal TypeScript symbols and `.ws-*` CSS classes across the codebase while preserving developer comments, documentation, and factual external-format import labels.
  - Added canonical legacy cover path normalization (`normalizeBundledCoverPath` in `src/renderer/assets.tsx`, shared by `useAssetUrl`, `coverUrl`, and album views) and legacy `notion-inline-date` HTML span acceptance in `blocknote-persistence.ts`, so pre-`v0.23.0` saved covers and inline dates continue rendering seamlessly without modifying user data.
- **Encrypted P2P Peer Device Identification (`src/shared/types.ts`, `src/renderer/p2p-sync.ts`, `src/renderer/components/P2PSyncPanel.tsx`, `src/renderer/styles.css`):**
  - Added `MSG_PEER_INFO` (`0x03`) transmitted strictly inside the existing AES-256-GCM encrypted WebRTC DataChannel immediately after `MSG_HELLO_SV`, sharing only allowlisted coarse `{ kind, platform }` metadata (`desktop`/`mobile`/`web` + `Windows`/`Linux`/`macOS`/`Android`/`iOS`/`Web browser`; zero hostnames, IPs, or hardware IDs) and remaining 100% backwards-compatible with pre-`v0.23.0` peers.
  - Upgraded **Settings → Sync & devices → Connected devices** so `"This device"` displays its real icon and coarse platform label, and every connected remote peer renders as an individual device card (`Desktop · Windows`, `Desktop · Linux`, `Mobile · Android`, `Web browser`, or `Paired device` with `#1`/`#2` disambiguation when multiple identical device types connect), with inline non-wrapping mobile card headers and RTL BiDi isolation.

## [0.22.0] - 2026-12-28

### Desktop Custom Drive / Folder Storage & Same-Drive Installation/Updates (Windows & Linux)
- **Custom Workspace Data Location on Windows & Linux (`src/shared/data/paths.ts`, `src/shared/data/vault.ts`, `src/main/index.ts`, `src/preload/index.ts`, `SettingsView.tsx`):**
  - Added **Settings → General → Storage & installation** (Desktop-only, strictly hidden on Mobile/Android) allowing Windows and Linux users to move their workspace SQLite vault (`al-dafter-notion.sqlite`), binary attachments, and `backups/` to ANY drive or folder outside the installation directory so system drives (`C:\` / `/`) stay free.
  - Atomic `storage-location.json` bootstrap resolution keeps both the Desktop app and the local MCP server aligned on the chosen drive (`AL_DAFTER_DATA_DIR` remains highest priority for tests/overrides), enforces strict boundary validation (rejecting drive roots, installation directories, and nested/self paths), flushes editors, takes a mandatory pre-migration safety backup, writes a WAL-free copy via `Vault.backupTo()` (`VACUUM INTO`) + `Vault.validateBackupFile()`, preserves the previous folder intact as a fallback, and restarts cleanly into the new location (with **Reset to default** support).
- **Linux Custom-Drive App Install & Same-Drive Auto-Updates (`src/main/linux-appimage.ts`, `src/main/update-manager.ts`, `scripts/install-linux.sh`, `.github/workflows/build.yml`):**
  - Added in-app **Move app to another drive…** when running as a Linux AppImage: installs `AL-Dafter.AppImage` onto any chosen drive/mount, creates/updates `~/.local/share/applications/al-dafter.desktop` + hicolor icon, and relaunches from the new drive so all future `electron-updater` updates happen in place on that same drive.
  - Added `appimage-filename-updated` listener in `UpdateManager` so versioned AppImages keep their desktop launcher synced after auto-updates, and shipped `scripts/install-linux.sh` in Linux release artifacts for interactive or CLI (`--dir`, `--data-dir`) custom-drive installation.
- **Windows Legacy Cross-Drive Upgrade Recovery (`build/installer.nsh`):**
  - Added `customUnInstallCheck` alongside `customRemoveFiles` so upgrading over pre-`v0.21.0` installations located on non-`C:` drives recovers automatically if the legacy uninstaller fails strictly due to the cross-drive rename bug while `AL-Dafter.exe` is unlocked.

## [0.21.0] - 2026-12-28

### Notion 1:1 Database, Table, EX Table & Unified Menu Parity Overhaul + Cross-Drive Windows NSIS Update Fix
- **Unified Grip Menus, Left-of-Grip Anchoring, Blue Selection Highlight & Signature Blue Chevrons (`BlockNoteWorkspaceEditor.tsx`, `DatabaseView.tsx`, `DatabaseRowMenu.tsx`, `ExTableBlock.tsx`, `RadixUI.tsx`, `styles.css`, `mobile.css`):**
  - Clicking `⋮⋮` on blocks, embedded databases, Database table rows, and EX Table rows now anchors flush to the **left of the grip dots** in LTR (mirrored to the right in Arabic RTL, auto-flipping gracefully on narrow viewports) and highlights the entire target element in translucent Notion blue.
  - Standardized all block, database, row, EX Table, and property menus onto one unified Notion menu shell with signature blue submenu chevrons (`rgb(35, 131, 226)`), neutral-at-rest → red-on-hover destructive items, RTL logical alignment, stacked `Last edited` footers, and automatic grip-tooltip suppression while any menu is open.
- **Distinct Floating `Rename` Popover & Hierarchical `Move to` Tree (`NotionRenamePopover.tsx`, `NotionMoveToPopover.tsx`):**
  - Direct clicks on Database or EX Table titles continue inline editing; clicking **`Rename`** from any Database, EX Table, or inline Page menu opens Notion's compact floating `[Clickable Icon button | Selected Title input]` bar (lifting automatically above mobile IME keyboards in Mode A & B) and supports persisted custom icons on EX Tables.
  - Replaced legacy `Within this page (Top / Up / Down / Bottom)` and flat move menus with Notion's searchable, expandable `Move page to...` tree (`Suggested`, nested subpage carets, page icons, lock badges, `dir="auto"` BiDi search, and `44px` mobile touch rows).
- **Shared 1:1 Notion Column Property Menu across Databases & EX Tables (`NotionPropertyMenu.tsx`, `PropertyIconPicker.tsx`, `property-format.ts`, `database-cells.tsx`, `database-query.ts`, `vault-helpers.ts`, `ex-table-engine.ts`):**
  - Built one shared Column Property Menu for both Databases and EX Tables (hover-intent desktop flyouts + inline mobile bottom-sheet accordions, strictly zero AI or account/permission UI): monochrome categorized Property Icon Picker (`Icon` | `Remove`, `Filter...`, randomizer, 5 categories, enforcing `emoji-filter.ts`), inline rename, and `ⓘ` description toggle.
  - **Select / Multi-select / Status:** `Sort` (`Manual` / `Alphabetical` / `Reverse alphabetical`), `Type a new option...`, draggable options, option rename propagating across cells, delete, and all 10 Notion pill colors.
  - **Number & EX Table numeric types:** 17 Notion number/currency formats (including USD `-$1,000,000.00`, EGP, SAR, EUR, Percent), `Decimal places`, visual `Show as` (`Number` | `Bar` | `Ring`) with Color, Divide by, Show number, BiDi-safe `dir="ltr"` negative currency isolation, stacked mobile Bar layout, and formatted footer `Calculate` aggregations.
  - **Date & Column Operations:** `Full date` (`January 1, 2024`), `MDY`, `DMY`, `YMD`, `Relative`, `12h`/`24h` time format, `Change type`, `Filter`, `Sort`, `Group`, `Calculate`, `Freeze`, `Hide`, `Wrap content`, `Insert left`, `Insert right`, `Duplicate property`, and confirmed `Delete property`.
- **Table Row Hover Gutter, Vertical Row Drag-and-Drop & Row Page Menu (`DatabaseTableView.tsx`, `DatabaseRowMenu.tsx`, `ExTableBlock.tsx`, `vault.ts`, `local-api.ts`, `main/index.ts`, `preload/index.ts`):**
  - Added desktop hover `+` / `⋮⋮` / checkbox row gutters, vertical row drag-and-drop reordering persisted via `databaseRows.reorder` across SQLite, IndexedDB, and IPC, sticky `Name` cell mobile long-press menu + trailing `•••`, and matching EX Table row gutter UX.
- **Permanent Cross-Drive Windows NSIS Update Fix (`build/installer.nsh`, `electron-builder.yml`):**
  - Added custom `customRemoveFiles` NSIS macro performing a same-volume lock check inside `$INSTDIR` before recursive removal, fixing *"AL-Dafter cannot be closed"* failures when updating installations located on non-`C:` drives (e.g., `T:\APPS\AL-Dafter`).

## [0.20.0] - 2026-12-27

### Security Hardening, Chunked State-Vector P2P Sync, Zero-Lag Incremental Storage, Full Backup/Restore, Missed & Native Alarms, Obsidian Vault Import/Export & Slim Packaging
- **Security & Privacy Hardening (`src/mcp/server.ts`, `src/main/index.ts`, `src/main/link-preview.ts`, `src/shared/link-preview.ts`, `src/shared/data/seed.ts`, `SectionLockDialogs.tsx`, `Editor.tsx`, `blocks.tsx`):**
  - Enforced password-locked section protection across all 24 local MCP server tools (filtering list/search results and blocking reads/writes/deletes on locked pages, descendants, blocks, databases, rows, and comments) and clarified UI/MCP lock copy vs OS disk encryption.
  - Hardened link preview SSRF protection with full 8-group IPv6 + WHATWG hex IPv4-mapped (`::ffff:7f00:1`) / NAT64 / 6to4 / Teredo blocking, Node `net.BlockList`, and pinned-IP single-lookup `http`/`https` requests.
  - Added default-deny Electron permission request/check handlers, restricted anti-framing header stripping strictly to allowlisted embed hosts, sandboxed embed `<iframe>`s, enforced trusted-origin IPC sender verification (`handleTrusted`), restricted `vault:show-backup` inside `userData/backups`, and set `javascript: false` on hidden PDF print windows.
  - Replaced personal-looking demo pages with a clean neutral starter workspace using deterministic SHA-256 UUIDs so freshly paired devices merge 1:1 with zero duplicate starter pages, and added `"semver": "^7.8.6"` override for **`npm audit` = 0 vulnerabilities**.
- **Chunked State-Vector P2P Sync & Relay Configuration (`p2p-framing.ts`, `webrtc-transport.ts`, `peerjs-transport.ts`, `p2p-crypto.ts`, `p2p-sync.ts`, `P2PSyncPanel.tsx`, `App.tsx`, `tests/e2e/local-signaling.ts`):**
  - Replaced unchunked `y-webrtc` wire-doc snapshots with a native WebRTC DataChannel mesh (`webrtc-transport.ts`) + shared 16 KB binary chunking (`p2p-framing.ts`) with `bufferedAmount` backpressure, binary AES-256-GCM packets, and encrypted `HELLO_SV` → `DELTA` state-vector handshakes (eliminating 256 KB SCTP rejections, wire-doc bloat, and missed offline edits on reconnect).
  - Lazy-loaded `p2p-sync.ts` (`vendor-sync`) only when paired, added adaptive typing debouncing (900 ms connected / 5000 ms offline) with `flushLocalNow()` on close/background/update, added collapsible local-device Signaling & STUN/TURN server settings plus a `> 16 MB` local-only attachment notice, and verified multi-Electron WebRTC E2E sync (`tests/e2e/sync.spec.ts`) over a zero-dep local signaling server.
- **Zero-Lag Incremental `O(1)` IndexedDB Persistence (`src/renderer/local-api.ts`, `src/shared/content.ts`):**
  - Rewrote IndexedDB v4 persistence from full-store rewrites + full `localStorage` dumps to an `O(changed)` dirty-record delta queue (`PendingDelta`) with `O(1)` lookup indices (`< 60 ms` incremental writes at 20,000 blocks) and raised `SANITIZE_CACHE_MAX` from 10k to 50k.
- **Full Workspace Backup, Export & Restore + Safe Android Backup Rules (`workspace-backup.ts`, `vault.ts`, `main/index.ts`, `local-api.ts`, `SettingsView.tsx`, `android/.../xml/backup_rules.xml`, `data_extraction_rules.xml`):**
  - Added portable full-workspace `.zip` export (packing all binary attachments including `> 16 MB` files while stripping device P2P pairing credentials) and SHA-256-verified `.zip` / Desktop `.sqlite` / local snapshot restore UI in **Settings → General**, always taking a mandatory pre-restore safety backup first.
  - Enabled privacy-preserving Android local device-to-device cable transfer rules while strictly blocking Google Drive cloud backup.
- **Missed Alarms, Desktop OS Notifications & Native Android Alarms (`src/shared/calendar.ts`, `CalendarAlertOverlay.tsx`, `native-notifications.ts`, `App.tsx`, `main/index.ts`, `AndroidManifest.xml`):**
  - Added missed-alarm detection (`> 5 min` up to 24h) with persistent 7-day fired-key tracking and queued missed-alert surfacing (so closed-app and sleep-wakeup reminders are never silently dropped).
  - Added Desktop main-process OS `Notification` support (clicking focuses AL-Dafter from the system tray and opens Meetings) and installed `@capacitor/local-notifications` with Android notification/exact-alarm permissions (`POST_NOTIFICATIONS`, `SCHEDULE_EXACT_ALARM`, `USE_EXACT_ALARM`, `RECEIVE_BOOT_COMPLETED`) so reminders fire natively when AL-Dafter is closed.
- **Obsidian-Grade Markdown Vault Import & Export (`obsidian-paste.ts`, `notion-import.ts`, `obsidian-export.ts`, `page-format.ts`, `SettingsView.tsx`, `main/index.ts`):**
  - Upgraded `.md` / `.zip` / folder import to a 2-pass Obsidian-aware pipeline: Desktop direct folder picker (`import:pick-folder`), folder-as-parent-page hierarchy, YAML frontmatter properties & aliases, preserved-case `[[wikilinks]]`, original-format in-place attachment embeds (`![[image.png]]`, `![[doc.pdf]]`, `![[audio.mp3]]`), callouts, `==highlights==`, hidden `%%comments%%`, footnotes, partial tasks (`- [/]`, `- [-]`), ordered list start numbers, rich import summary, and full-vault Obsidian Markdown `.zip` export.
- **Packaging Slimming, Stability & Documentation (`package.json`, `electron-builder.yml`, `tests/e2e/block-handle-menu.spec.ts`, `assets/CREDITS.md`, `README.md`, `docs/ARCHITECTURE.md`):**
  - Moved Vite-bundled renderer-only packages to `devDependencies`, removed unused `y-webrtc`, excluded `@capacitor/**` from desktop `app.asar`, hardened `block-handle-menu.spec.ts`, added `assets/CREDITS.md`, and refreshed architecture/README docs.

## [0.19.0] - 2026-12-25

### Offline Calendar Events & Reminders, Built-in & Custom Ringtones, EX Table UI/UX Overhaul & Deep Desktop/Mobile QA Hardening
- **Offline Calendar Event & Reminder System (`MeetingsView.tsx`, `CalendarEventModal.tsx`, `CalendarAlertOverlay.tsx`, `src/shared/calendar.ts`, `crdt.ts`, `vault.ts`, `local-api.ts`, `p2p-sync.ts`):**
  - Upgraded `Meetings` so **New event**, **New reminder**, and **Add for this day** launch an offline-first Calendar Event / Reminder composer (`Event | Reminder` segmented switch, full `IconPicker` respecting `emoji-filter.ts`, color swatches, All-day toggle, Start/End dates & times, Location, Early alert presets + Custom `N minutes/hours/days before`, Repeat `Don't repeat` / `Every N day|week|month|year` with live recurrence projection across the 42-day calendar grid, Alert style `Notification` / `Full screen: short sound` / `Full screen: long sound`, Ringtone picker + Play/Stop preview, Notes + optional `Create & open full notes page` BlockNote link, Video conference URL, local vault Attachments, offline participant tags, and searchable Timezone sub-view).
  - Added Reminder completion checkboxes, live offline alert polling + `CalendarAlertOverlay` (`Dismiss`, `Snooze 5 min`, `Open notes`), compact above-the-fold mobile Meetings layout, explicit `en-US` day `aria-label`s, `dir="auto"` BiDi handling, `44×44px` mobile month arrows, and full Yjs/WebRTC P2P CRDT sync (zero accounts, zero cloud, zero AI).
- **Compact Built-in Rings & `Settings → Ringtones` (`WorkspaceRingtonePanel.tsx`, `ringtone-audio.ts`, `ringtone-context.tsx`, `SettingsView.tsx`, `asset-limits.ts`):**
  - Added 5 compact offline Web Audio synthesized rings (`Soft Chime`, `Crystal Drops`, `Warm Marimba`, `Calm Pulse`, `Classic Bell`) plus `Silent`.
  - Added **Settings → Ringtones** (sibling of `Emoji` and `Album`) supporting custom `MP3`/`WAV`/`OGG`/`M4A`/`WebM` uploads with immediate pick-time MIME/extension & size validation, strict `512 KiB` per-file size cap (`MAX_RINGTONE_SIZE`) and `20` custom ringtone limit (`MAX_CUSTOM_RINGTONES`), Play/Stop preview, Set default, Rename, Delete, uniform mobile 2-row cards, and P2P sync.
- **EX Table UI & Spreadsheet UX Overhaul (`ExTableBlock.tsx`, `ex-table-engine.ts`, `SlashMenu.tsx`, `MobileEditorToolbar.tsx`, `styles.css`, `mobile.css`):**
  - Renamed `TextTableBlock.tsx` → `ExTableBlock.tsx` and fixed `/ex table` SlashMenu hover preview.
  - Moved sheet tabs to a spreadsheet-style bottom bar (`.ex-bottom-bar`) with `min-height: 232px` on `.text-table-scroll` for `0px` vertical jump across sheet switches, added active column & active row tinting (`is-active-col`, `is-active-row`), safe non-clobbering quick formula chips (`SUM`, `AVG`, `MIN`, `MAX`, `COUNT` append a summary row instead of overwriting occupied cells or emitting `#CIRC!`), Enter-on-last-row auto-append, multi-cell TSV paste, column menu quick sort/insert, quiet footer `Calculate` triggers, clean empty rows without fake `'0'`/`'0.00'` placeholders, 2-row responsive toolbar on narrow/portrait widths (`<= 560px`), and suppressed `MobileEditorToolbar` while editing inside EX Tables or Databases.
- **Deep Desktop & Mobile QA Hardening (`DatabaseView.tsx`, `DatabaseTableView.tsx`, `database-csv.ts`, `database-cells.tsx`, `database-filters.tsx`, `p2p-sync.ts`, `NewTabDialog.tsx`, `Topbar.tsx`, `AppBanners.tsx`, `App.tsx`, `styles.css`, `mobile.css`):**
  - **Desktop:** Raised sticky `.add-property-cell` stacking (`z-index: 7`) above frozen columns so `+`/`...` remain clickable at `480px`, added UTF-8/BOM header-aware CSV merging (`database-csv.ts`) so Arabic/foreign headers map by name without importing as rows, and removed trailing empty dashes on root items in `NewTabDialog`.
  - **Mobile:** Moved `.is-mobile-sheet`, `.mobile-sheet-backdrop`, `.property-editor`, `.sidebar-popover` sheets, and `44px` touch rules out of `@media (max-width: 760px)` into `html[data-mobile='true']` so landscape phones and tablets render proper bottom sheets, upgraded `DateCell` and `PropertyEditor` to native mobile sheets while preserving Desktop Radix poppers, fixed Calendar Composer IME Mode B double `--kb-inset` subtraction, enforced nested dialog precedence on Android Back, guarded `<pre>` code blocks from sidebar edge-swipe, contained mixed Arabic/English BiDi breadcrumbs via `.breadcrumb-title`, removed dead `wss://signaling.yjs.dev` + added offline WebSocket guard in `p2p-sync.ts`, and auto-scrolled Timeline to Today.

## [0.18.0] - 2026-12-23

### EX Table Multi-Sheet Engine, Obsidian Paste & BiDi, Unified Clean Menus, Database UI Polish & Collapse Sections on Startup
- **Multi-Sheet `EX Table` (Upgraded from `Text Table`, `ex-table-engine.ts`, `TextTableBlock.tsx`):**
  - Renamed user-facing `Text Table` to **`EX Table`** (preserving internal `textTable` block kind, backwards-compatible v1→v2 migration, and `/ex table`, `/text table`, `/excel` aliases).
  - Built a pure CSP-safe recursive-descent spreadsheet formula & multi-sheet workbook engine (zero `eval`/`new Function`) supporting Excel column coordinates (`A–Z`, rows `2+`), cross-sheet references (`=SUM('Sheet 1'!E2:E4)`, `AVERAGE`, `MIN`, `MAX`, `COUNT`, `COUNTA`, `COUNTIF`, `SUMIF`, `IF`, `ROUND`, `ABS`, `FLOOR`, `CEIL`, `CONCAT`, `LEN`, `UPPER`, `LOWER`, `AND`, `OR`, `NOT`), automatic cross-sheet formula reference rewriting on double-click sheet rename (zero `#REF!`), and formula auto-shift on row creation.
  - Added multi-sheet tab strip (`Sheet 1`, `Summary`, `+ Add sheet`, sheet options menu), live `fx` Formula Bar, `Σ` AutoSum, Status/Select/Multi-select Radix pickers (native mobile sheets on touch), Search/Filter/Sort/Columns, and floating bulk selection pill without creating pages.
- **Obsidian Markdown Copy/Paste, Right-Click Context Menu & Mixed Arabic/English BiDi (`obsidian-paste.ts`, `EditorContextMenu.tsx`, `bidi.ts`, `code-languages.ts`, `blocknote-persistence.ts`):**
  - Added full Obsidian-flavor Markdown paste support (callouts `> [!note]`, wikilinks `[[Page]]`, LaTeX `$$` blocks, Mermaid/Dataview/code blocks with crash-proof language normalization, HTML/tables/toggles, hidden `%%comments%%`), pasting onto blank New Page titles, and batched SQLite/IndexedDB block inserts (`blocks.insert` batching) for fast large pastes.
  - Added a themed right-click `EditorContextMenu` (`Cut`, `Copy`, `Paste`, `Paste as plain text`, `Select All`, and per-block `Auto / LTR / RTL` direction toggle) and an Obsidian-grade BiDi resolution engine keeping code blocks LTR and persisting explicit direction overrides.
  - Fixed a `DatabaseView` Timeline view-switch race (`viewMutationSeqRef`).
- **Unified Per-Block-Family Menus, Gutter Alignment & Help/GitHub Reporting (`block-menu-capabilities.ts`, `BlockNoteWorkspaceEditor.tsx`, `DatabaseView.tsx`, `Topbar.tsx`, `SidebarPageMenu.tsx`, `SettingsView.tsx`, `Sidebar.tsx`):**
  - Introduced an explicit per-block capability matrix so every block family only displays valid actions.
  - Removed `Search actions...` inputs and all `<kbd>`/`<small>`/broken `⇧` shortcut badges from all menus; consolidated all shortcuts into **Help & shortcuts** (4 sections: Navigation, Editing & blocks, Formatting & EX Table, Appearance & view) and added **Report an issue** + **Open GitHub** links in both Settings and the Sidebar `?` menu.
  - Standardized recoverable **Move to Trash** vs permanent **Delete** labels and confirmations, and unified neutral-at-rest → red-on-hover (`#e16259` + 13% red fill) destructive styling across all menus.
  - Added live first-line gutter measurement middleware aligning `+` and `⋮⋮` within `≤ 1px` across H1–H4, paragraphs, lists, to-dos, toggles, callouts, code blocks, and EX Tables, and unified the embedded database grip tooltip to `"Drag to move, click to open menu"`.
- **Database Table Geometry, Popovers, Full `IconPicker` & Mobile Touch Polish (`DatabaseView.tsx`, `DatabaseTableView.tsx`, `database-cells.tsx`, `database-filters.tsx`, `PropertyVisibilityPanel.tsx`, `RadixUI.tsx`, `styles.css`, `mobile.css`):**
  - Pinned `+ Add property` and `... Show or hide properties` sticky at the right edge of wide desktop tables (0px drift across `480px–2560px`), wired Database `Edit icon` to the full `IconPicker` (Emojis / Icons / Upload + search + Remove), removed `Edit layout` from the database menu, moved `Hide title` directly beneath `Delete`, suppressed `"No rows match the current filters."` on empty unfiltered databases, fixed `PropertyEditor` `X` overlap, added `X` close to `PropertyVisibilityPanel`, and bounded Radix popovers to `--radix-popover-content-available-height` with topbar clearance (`top >= 86px` at 720p).
  - Upgraded **Status** & **Multi-select** cells with tinted Dark/Light pills, indicator dots, descender clearance, pill picker (excluding `multiSelect` from floating Copy overlay), native mobile bottom sheets for Status/Select/Multi-select pickers, inline mobile `Duplicate`/`Move to` submenus inside the Database bottom sheet, matched mobile `title` column width (`168px`) with zero `"New page"` sticky bleed, and guarded mobile sidebar drawer `Escape` handling against open nested popovers.
- **Collapse Sections on Startup (`SettingsView.tsx`, `Sidebar.tsx`, `types.ts`, `crdt.ts`, `app-defaults.ts`):**
  - Added **Collapse sections on startup** under `Settings → Sidebar` (with live `SidebarPreview` update and P2P/CRDT sync via `SyncedWorkspaceSettings.sidebarSectionsCollapsedOnStartup`). When enabled, all sidebar sections (`Favorites`, `Private`, custom sections, password-locked sections, and `Other pages`) start cleanly collapsed on launch (LTR & RTL chevrons) while remaining freely expandable during the session and auto-expanding when creating a page with `+`.

## [0.17.0] - 2026-12-22

### Desktop System Tray Background Sync, Strict Landing Page Startup, Real Android Keyboard Fix & Offline Emoji Name Search
- **Desktop Background Mode & System Tray (`src/main/index.ts`, `src/preload/index.ts`, `SettingsView.tsx`, `p2p-sync.ts`):**
  - Added a native Windows/Linux **System Tray** icon with live P2P sync status (`Connected`, `Syncing`, `Listening`, `Local only`), single-click/double-click restore, **Keep running in background** toggle (enabled by default on desktop), **Launch on system startup** (`--background` silent tray start), and **Quit AL-Dafter**.
  - Closing the desktop window now flushes pending edits and hides to the system tray with `backgroundThrottling: false`, OS `powerMonitor` sleep/wake reconnection, and a desktop-only 60s background signaling keepalive (guarded off on backgrounded mobile/web tabs to preserve battery), so changes from paired phones/tablets are caught instantly.
  - Added unified `onBeforeClose` flush orchestration in `App.tsx` and moved SQLite `vault.close()` from `before-quit` to `will-quit` so still-focused pending page title edits, block edits, and settings are guaranteed persisted on both window close and Quit.
  - Added **Background & startup** controls under Desktop `Settings → General` (gracefully disabled when a Linux desktop lacks a tray host; hidden on mobile).
- **Strict Landing Page Startup & Cross-Device Sync (`App.tsx`, `crdt.ts`, `types.ts`, `SettingsView.tsx`):**
  - Removed the legacy `firstUnlocked` startup fallback so cold boot and reload on both Desktop and Mobile strictly open **Home** by default (or the exact unlocked custom landing page chosen in `Settings → General`), never an arbitrary user-created page.
  - Synced `landingPageId` (including explicit `null` for `Home`) through `SyncedWorkspaceSettings` in Yjs CRDT snapshots across Desktop and Mobile, excluded hidden database row pages from the Landing page dropdown, and stripped raw `icon:`/`asset:` prefixes from option labels.
- **Real Android Soft-Keyboard (`adjustResize`) Fix & Mobile Polish (`viewport.ts`, `MainActivity.java`, `mobile.css`, `local-api.ts`, `MobileEditorToolbar.tsx`):**
  - Fixed double-subtracted keyboard inset on real Android devices (`adjustResize` + `MainActivity` IME padding) that pushed `.mobile-editor-toolbar` hundreds of pixels above the keyboard: `--kb-inset` now strictly represents layout-viewport overlap (`0px` on Android `adjustResize`, exact keyboard height on visualViewport-only iOS/PWA), while `--kb-height` and `html.is-ime-open` track full keyboard state via a unified `subscribeImeOpen` source and a new native Android `WindowInsetsCompat.Type.ime()` bridge in `MainActivity.java`.
  - Added debounced caret scroll-into-view on IME open, tightened mobile topbar breadcrumb alignment, added explicit `QuotaExceededError` handling in IndexedDB `persist()`, flipped the RTL Settings mobile nav close arrow, and preferred public `editor.undo()`/`editor.redo()` in `MobileEditorToolbar`.
- **Offline Emoji Search by Name & Security Dependency Upgrade (`IconPicker.tsx`, `emoji-search.ts`, `package.json`):**
  - Fixed emoji search in `IconPicker` to search across all bundled offline Unicode emojis (English & Arabic CLDR names/tags + `EMOJI_SHORTCODES`) with whole-word/prefix ranking, memoized lookup, in-flight loading state, and permanent `src/shared/emoji-filter.ts` enforcement.
  - Upgraded `sanitize-html` to `2.19.0` and added `"domutils": "^4.1.2"` override so `npm audit --audit-level=high` passes with **0 high / 0 critical** advisories.

## [0.16.0] - 2026-12-22

### Offline Pro Document & Creative File Viewers (PDF, Microsoft Office, Adobe), Discussions Sidebar, Binary BLOB Asset Storage & Native Mobile Touch Upgrade
- **Binary BLOB Asset Storage & Separated Sync Limits (SQLite v13 + IndexedDB v4):**
  - Migrated local attachment chunks from Base64 JSON to raw binary `BLOB` rows in SQLite `asset_chunks` (`src/shared/data/vault-migrate.ts`, `vault.ts`) and binary `Uint8Array` stores in IndexedDB v4 (`src/renderer/local-api.ts`), preserving atomic single-file `VACUUM INTO` backups and boosting upload speed with 6-worker bounded concurrency (`src/renderer/assets.tsx`).
  - Separated attachment ceilings (`100 MiB` local vault), per-format preview RAM ceilings, and `16 MiB` P2P auto-sync ceiling while explicitly preserving oversized `> 16 MiB` local files across CRDT snapshots (`src/shared/asset-limits.ts`, `src/shared/crdt.ts`).
  - Added magic-byte file signature inspection (`src/shared/file-signatures.ts`) and strictly allowlisted Desktop `Open in system app` IPC (`assets:open-in-app`, blocking executables/scripts/HTML and auto-cleaning `%TEMP%/al-dafter-preview` on startup/quit).
- **Unified 3-Mode Pro File Block & Lazy Offline Document Viewers (`Compact` · `Card` · `Inline View` + Full Screen):**
  - **PDF & Illustrator (`.pdf`, `.ai`):** Offline `pdfjs-dist/legacy` canvas + selectable Text Layer, multi-page `Ctrl+F` occurrence search with active-match highlighting, page thumbnails, rotate/zoom/fit, last-page memory, 4-color **Notes & Highlights** drawer, **Send quote to page** with clickable `#page=&block=&pdfPage=` deep-link citations, and accessible Fullscreen modal with focus trapping.
  - **Microsoft Office (`.docx`, `.xlsx`, `.csv`, `.tsv`, `.pptx`):** Offline zero-cloud OOXML parsers (`src/shared/office-parsers.ts`) with ZIP-bomb and XML entity guards, paginated Word preview (+ **Import as editable blocks**), multi-sheet Excel/CSV table viewer (+ **Convert sheet to AL-Dafter Database** with type inference and 500-row notice), and PowerPoint slide deck viewer with filmstrip & speaker notes.
  - **Adobe Creative & Desktop Linked Local Files (`.psd`, `.psb`, `.xd`, `.indd`, `.eps`, `.aep`, `.prproj`, `.svg`):** Header-first PSD RAM safety guard (`> 128 MiB` RGBA), O(1) embedded 8BIM/XMP thumbnail extraction (`src/shared/adobe-parsers.ts`), `ag-psd` composite + Layers inspector, Adobe XD preview + toggleable Artboards drawer, sanitized `SafeSvgViewer`, OS canvas drag-and-drop enrichment, and Desktop **Link local file** + missing-file **Relink** workflow.
- **Native Mobile Touch Gestures, Multi-Orientation Shell & UX Overhaul:**
  - Added reusable multi-touch gesture engine (`src/renderer/hooks/useTouchGestures.ts`) wiring 2-finger pinch-to-zoom, double-tap zoom, unclipped 2D pan, and LTR/RTL horizontal swipe across PDF, PPTX, PSD, Adobe, SVG, Whiteboard, and Graph views.
  - Added LTR/RTL edge-swipe sidebar drawer opening/closing (`App.tsx`), interactive swipe-down-to-dismiss on all `NotionPopover mobileSheet` dialogs (`RadixUI.tsx`), layered Android Back / Escape closing for viewer side drawers, and dynamic Light/Dark Android status & navigation bars (`MainActivity.java`).
  - Scoped mobile chrome/drawer/`MobileEditorToolbar` to `html[data-mobile='true']` across portrait phones, landscape phones (`844×390`), and tablets (`768×1024`, `1024×768`); anchored `MobileEditorToolbar` above soft keyboard (`--kb-inset`); fixed Arabic RTL sidebar & Settings nav drawers; bumped touch targets to `>= 44×44px`; exposed hover-only actions on touch; guarded `autoFocus` across pickers/panels; converted Database, Graph, Discussions, and Layout Editor popovers to mobile sheets; and hid desktop-only clutter (`AL-Dafter MCP`, floating formatting toolbar, duplicate Meetings CTA, clipped `360px` Inbox label).
- **Discussions Popover & Right Sidebar, Sidebar Settings & Help & Shortcuts:**
  - Resolving a comment immediately clears/decrements the topbar Comments badge; clicking Comments opens the **Discussions** popover; **See all** opens the docked right-hand **Discussions** sidebar (`Ctrl+Shift+\`, filters, notification bell, inline composer).
  - Modernized Sidebar settings with Locked pages toggle and live side-by-side preview, moved Help & shortcuts to a dedicated Settings page, refined hover-intent submenus, and updated `plist` override (`^5.0.1`) for clean `npm audit --audit-level=high`.

## [0.15.2] - 2026-12-19

### Android 11 WebView Boot Fix, Mobile Block Persistence & Revision Parity, Block Menu Cleanup & Desktop/Mobile QA Hardening
- **Android 11 / Chrome 83 WebView Boot Fix (`src/renderer/public/polyfills.js`):**
  - Moved runtime polyfills (`Object.hasOwn`, `Object.groupBy`, `Array`/`String`/`TypedArray.prototype.at`, `String.prototype.replaceAll`, `Array.prototype.findLast`/`findLastIndex`/`toReversed`/`toSorted`/`toSpliced`/`with`, `WeakRef`, `replaceChildren`, `crypto.randomUUID`, cycle-safe `structuredClone`, `Promise.withResolvers`, `Promise.any`) into a pure-ES5 synchronous classic script loaded in `<head>` strictly before ES module chunks, fixing cold-launch black screens on Android 11 / Chrome 83 WebViews after vendor chunk splitting.
  - Added a CSP-safe 12-second startup boot watchdog so module boot failures show an actionable recovery card with Reload instead of a silent black screen.
- **Mobile Block Persistence, IndexedDB Parity & Conflict-Loop Fix:**
  - Brought `src/renderer/local-api.ts` into full parity with desktop SQLite `vault.ts`: `insertBlocksInside` honors `afterId` splicing, `blocks.move` supports `beforeId` and `expectedRevision` without bumping `revision` on pure position reorders, and `initializeLocalApi()` / `p2p.snapshot()` now hydrate `workspaceSettings` (`sidebarGroups`, page-to-section assignments, and section password locks) across Mobile/Web restarts.
  - Fixed `BlockNoteWorkspaceEditor.tsx` to preserve the returned revision after insert+save, splice newly inserted blocks into `baselineRef` at their real `afterId` position, stop the 20-pass loop immediately on `CONFLICT:`, preserve `idMapRef` across in-place reconciles so locally inserted Code, Equation, and Whiteboard blocks never save against temporary BlockNote IDs, and serialize empty code blocks as `''`.
  - Deduplicated repeated unarchived Inbox notifications in `App.tsx`, prevented `MobileBlockActionsSheet` (`•••`) from blurring the focused editor on tap, and prevented `MobileEditorToolbar`'s Insert sheet from stealing focus away from newly inserted Equation/Code blocks.
- **Block Grip Menu, Sidebar Footer & Desktop/Mobile QA Polish:**
  - Removed the `Search actions…` box from the block grip menu, disabled `Turn into` and `Color` on `inlinePage` blocks, restricted media block color pickers to background colors only, removed broken `Align`/`Full screen` actions from `audio` blocks, fixed multi-block and equation `Turn into`, fixed `Turn into` checkmark alignment, and standardized block menu icons to uniform `lucide-react` SVGs.
  - Removed `Updates` from the sidebar footer's workspace menu (`Notebook menu`) and replaced the workspace footer chevron with `ChevronsUpDown`.
  - Fixed Desktop multi-resolution & zoom QA issues: preserved top-level `filterGroup`/`filters`/`sorts` in `normalizeViews` fallback, capped `.cover-menu`/`.icon-picker` heights against `--radix-popover-content-available-height` at narrow/short viewports, fixed `.get-started` positioning across desktop narrow and mobile landscape/IME viewports, hid locked items from unfiltered `Ctrl+T` Recents, added `hashchange` section-lock routing, fixed `Search`/`New Tab` modal bounds at 150% zoom, added hover submenu parity on Database view tabs, anchored mobile cover actions inside the bottom corner (LTR + RTL), and removed the corrupted `NotoColorEmoji.ttf` stub to eliminate OTS font warnings.

## [0.15.1] - 2026-12-19

### P2P Sync & PeerJS Reliability, Popover Scrollbar Dragging, Database Query Correctness & Renderer Bundle Splitting
- **P2P Sync & PeerJS Fallback Fixes:**
  - Fixed `P2PSyncEngine` PeerJS fallback (`src/renderer/p2p-sync.ts`) marking peers green (`synced`) without publishing existing local state when `y-webrtc` signaling servers were unreachable; peers now immediately poll local state and publish the full encrypted snapshot (including password-locked sidebar sections) on PeerJS connect, reschedule fallback if `y-webrtc` peers drop to zero, batch chunked envelopes atomically, and sync/reconnect on mobile foreground resume (`visibilitychange`).
  - Hardened `PeerJsRoomTransport` (`src/renderer/peerjs-transport.ts`) with STUN `iceServers`, `Blob`/`ArrayBufferView` decoding (preventing silent drops on Android WebView), retry on all client errors with a 12-second connect timeout, open-only peer counting, and backpressure-aware frame queuing for large snapshots.
  - Added `coverAlbum` to desktop SQLite `getWorkspaceSnapshot()` and `applyWorkspaceSnapshot()` (`src/shared/data/vault.ts`) for full parity with IndexedDB, and scheduled retry in `App.tsx`'s `refreshSettings()` if a remote sync lands during an in-flight local settings save.
- **Popover Scrollbar Dragging & Portal Event Isolation:**
  - Stopped React synthetic `onPointerDown` bubbling across Radix portal boundaries (`RadixUI.tsx`, `NotionSelect.tsx`, `Editor.tsx`, `PageComments.tsx`, `DatabaseBoardView.tsx`), fixing scrollbar dragging and empty-space clicks inside Cover Gallery, Icon Picker, and other popovers so they never steal focus or dismiss unexpectedly.
  - Pinned `.cover-menu-tabs` above `.cover-menu-body`, fixed ARIA `tablist` structure, and upgraded popover scrollbars to grab-friendly 10px tracks (`styles.css`).
- **Database Query Engine Correctness (`src/shared/database-query.ts`):**
  - Strictly parsed finite numbers in numeric comparisons (`greaterThan`, `lessThan`, `greaterOrEqual`, `lessOrEqual`) and numeric aggregations so `null`, blank, whitespace, boolean, and non-numeric cells are excluded while `0` remains valid.
  - Returned `null` from `compareDates` for invalid/missing dates so inclusive date filters (`onOrBefore`, `onOrAfter`) never match undated rows while `isEmpty` stays intact.
  - Replaced `Math.min(...values)` / `Math.max(...values)` spreads with single-pass O(N) bounds loops across numeric and date aggregations, eliminating call-stack overflows on 200,000+ rows.
  - Made checkbox `is` and `isNot` filters strict logical complements across `true`, `false`, `null`, and `undefined`.
  - Separated empty-value grouping from literal `'__empty__'` / `'empty'` cell text with a collision-free `EMPTY_GROUP_KEY`, unified whitespace-only cell emptiness (`isEmptyCell`) across filters, sorting, and aggregations, and fixed single-day `dateRange` pluralization (`1 day` vs `N days`).
- **Renderer Bundle Splitting, Architecture & Test Stabilization:**
  - Configured vendor chunk splitting in `electron.vite.config.ts` (while preserving lazy BlockNote locale chunks) and lazy-loaded `DatabaseView`, `LayoutEditor`, `LibraryView`, `GraphView`, `MeetingsView`, and `P2PSyncPanel`, cutting the main entry chunk by 82% (`6.79 MB` → `1.23 MB`).
  - Extracted `useWorkspaceZoom` (`src/renderer/hooks/useWorkspaceZoom.ts`) from `App.tsx` and replaced fixed `waitForTimeout` sleeps in `tests/e2e/mobile-ime.spec.ts` with condition-based assertions plus an Arabic IME composition/reload persistence test.

## [0.15.0] - 2026-12-19

### Dedicated Sections & Password Locks, Slim Formatting Toolbar, O(1) Sync Engine & Full Desktop/Mobile Hardening
- **Dedicated `Sections` Tab & Password-Locked Sections (CRDT-Synced):**
  - Moved sidebar section management into its own dedicated Settings → **`Sections`** tab (`SettingsView.tsx`, removed from `Sidebar`).
  - Enforced **single-section exclusivity** with fail-closed priority (`dedupeSidebarGroups` in `src/shared/section-lock.ts`): a page belongs to at most one section, checking a page into a section atomically removes it from all other sections (`In <Section>` hint), and locked sections always take priority over unlocked sections.
  - Added PBKDF2-SHA256 (`100,000` iterations, random 16-byte salt, optional hint, zero plaintext storage) per-section password locks (`SectionPasswordDialog`, `SectionUnlockDialog`) with zero-bypass enforcement across Sidebar, Favorites, Home (`Recently visited`, `Favorites`, `My tasks`), Graph, Meetings, Library, Search (`Ctrl+K` — redacts DB descriptions, hides locked DB rows, blocks secret body-text oracle), New Tab (`Ctrl+T` — hides locked DB rows, redacts parent paths), inline page blocks (disabled dragging + password-gated grip menu actions), drag-and-drop (`relocateEditorPage`, `dropSidebarPageIntoEditor`), `@`/`[[` suggestions, and tab strips (stale locked tabs immediately pruned on lock).
  - Stored sections, page memberships, and section password locks in three flat top-level Yjs `Y.Map`s (`sidebarGroups`, `sidebarGroupPages`, `sectionLocks`) so pairing a fresh device into an existing room never overwrites existing sections or password locks under any `clientID` order.
- **Slim Floating Formatting Toolbar & Alignment Persistence:**
  - Replaced BlockNote's overflowing formatting toolbar with a custom 36px slim `NotionFormattingToolbar` featuring zero scrollbars, vertical dividers, a single **Alignment** dropdown, a **`⋮` More formatting** dropdown (`Indent`, `Outdent`, `Clear formatting`), and container-aware responsive overflow.
  - Persisted `textAlignment` (`center` | `right` | `justify`) in `normalizeBlockData` (`src/shared/data/vault-helpers.ts`) so block alignment survives reloads and syncs across devices.
  - Suppressed empty floating formatting/link toolbars when selecting non-text custom blocks (`inlinePage`, etc.) and anchored `.inline-page-hover-card` cleanly below hovered inline page links.
- **Sync Performance & Dual-Storage Parity:**
  - Added O(1) `changeToken()` (`PRAGMA data_version` + `writeSeq`), bulk `getWorkspaceSnapshot()` (5–8× faster), CRDT `equal()` + bounded `sanitizeContent` cache, reducing idle 1s sync polling from `887.7 ms` to `0.0185 ms`.
  - Added shared dual-storage contract tests (`tests/storage-contract.test.ts`) verifying SQLite (`vault.ts`) and IndexedDB (`local-api.ts`) parity.
- **Comments, Emoji Exclusion & Accessibility:**
  - Fixed comment `•••` dropdown double-toggle, made the comment composer closeable even when threads exist, ensured dismissed empty comments stay dismissed across navigation, and cascaded parent comment deletes to child replies in UI state (`PageComments.tsx`).
  - Added permanent emoji exclusion policy (`src/shared/emoji-filter.ts`, aliased `@blocknote/core/emoji-data`, enforced by `tests/emoji-filter.test.ts`).
  - Fixed ARIA `role="tablist"` children in `IconPicker.tsx` (both top tabs and bottom emoji category bar).
- **Mobile & Pixel 5 Hardening (Phase 2):**
  - Flushed BlockNote edits immediately to IndexedDB on `compositionend` and `focusout` for reliable Android IME persistence.
  - Added a quick **Alignment** cycle button to `MobileEditorToolbar.tsx`, renamed the mobile page-switcher trigger aria-label to `Open pages`, isolated LTR strings inside Arabic RTL layouts with `unicode-bidi: plaintext`, and added `data-settings-section` + `aria-label` attributes on Settings navigation items.

## [0.14.0] - 2026-12-15

### Desktop & Mobile QA Hardening, Inbox Cleanup & Locked-Page Safety (Pass Q & Pass R)
- **Locked-Page & Batch-Insert Fixes (from real-vault Inbox error audit):**
  - Fixed empty locked pages calling `blocks:insert` on mount (auto-seed effect in `BlockNoteWorkspaceEditor.tsx` now skips locked pages and seeds cleanly upon unlock).
  - Hardened `useBlockNotePersistence` (`schedule`, `flushSync`, `run`) to no-op on locked pages, avoid inserting untouched empty placeholder paragraphs on `visibilitychange`/`beforeunload`, and break immediately on a failed insert instead of retrying up to 20 times in a tight loop.
  - Guarded Sidebar → Editor page drops (`onDragOverCapture`, `onDropCapture`, `dropSidebarPageIntoEditor`) so dropping onto a locked page never moves the page before failing.
  - Added 150-block chunking (`insertBlocksBatched`) in `App.tsx` (`createPage`, `insertBlocks`) so batches above 200 blocks never hit `VaultError: Add no more than 200 blocks at once.`
  - Stripped raw Electron IPC prefixes (`Error invoking remote method '...': VaultError: ...`) in `showError` so toasts and Inbox items display clean, human-readable messages.
- **Desktop & Mobile Inbox Cleanup:**
  - Added **`Mark all as read`** and **`Achieved all`** bulk actions to both Desktop Inbox (`Sidebar.tsx`) and Mobile Inbox (`MobileTopPills.tsx`), and removed all Archive UI (`Archive read`, `Archive all`, `Archived` filter, per-item archive/restore) in favor of per-item **Clear notification** (`×`).
  - Simplified Desktop Inbox filters to **`All`** and **`Unread only`** (removing the redundant `Unread and read` and `Archived` options).
- **Desktop QA Polish (Pass Q):**
  - Searchable Code block language picker popover + working `Copy` / `Copied` button (`ignoreMutation` keeps the header decoupled from ProseMirror's DOMObserver; zero native `<select>`).
  - Hardened media/file `Download` to avoid CSP violations on cross-origin URLs, restored non-destructive grip families for structural blocks (`Bookmark`, `Equation`, `Text Table`, `HTML`, `Mermaid`, `Tabs`), fixed Text Table search Escape, `/video` YouTube/Vimeo/Loom promotion, inline Date/Equation chip Save (`type` preserved in `updateInlineContent`), Tabs rename/delete, and slash `/Duplicate` ID stripping.
- **Mobile QA Polish (Pass R — Pixel 5 verified):**
  - Upgraded the Mobile Editor Toolbar Insert sheet to a full categorized, searchable 38-item block picker; sheet dismisses before inserting and uses `insertBlocks` below so inserting structural blocks (such as `Text Table`) from inside a `Code` block never blanks the screen.
  - Added `WorkspaceErrorBoundary`, wired Android hardware Back to close open popovers/Search before navigating history, gated desktop `NotionBlockHandleMenu` off on mobile (fixing mobile `Text Table` cell taps), made `.code-language-popover` opaque, pinned sticky Name columns (`nth-child(2)`) in mobile DB/Text Tables, auto-scrolled active DB view tabs into view, and added an empty Gallery preview icon.
- **Verification:** `npm run typecheck` clean; `npm test` **211/211** (34 files); targeted Playwright E2E **33/33** (`--workers=1`, Node 24, covering locked-page persistence, Desktop & Mobile Inbox, Pass Q/R, editor, mobile shell, Radix parity, tables/databases, block menu families); `npm run build`, `package:win` (`AL-Dafter-Setup-0.14.0.exe`), `packaged-smoke.mjs` (MCP 24 tools, GUI, updater `0.14.0`, P2P), `package:ota` (206 assets, 14,665,801 bytes), `security:audit`, and `npm audit --audit-level=high` green.

## [0.13.0] - 2026-12-14

### Tables, Text Tables & Databases Polish (Desktop & Mobile — Pass P)
- **`Text Table` Rename, Menu, Footer Alignment & Polish:**
  - Persisted editable `name` (default `"Text Table"`) and `hideTitle` in `TextTableData` (SQLite + Yjs CRDT round-trip verified). Click the title to rename inline (`Enter`/blur commits, `Escape` cancels, `dir="auto"`).
  - Added a toolbar `•••` **`Text table menu`** (`NotionPopover`) with Rename, Show/Hide title, Add row, Add column, Clear filters & sort, Reset column widths, and Delete table.
  - Fixed shifted `<tfoot>` `Calculate` cells (`Cal` was clipped inside the checkbox column) with a matching leading select cell, exact `<colgroup>` + explicit table width (eliminating dead trailing space past `+`), single-line `Sum ⌄ 7.5` flex layout, seamless toolbar-to-table seam, and vertically centered checkboxes.
  - Suppressed BlockNote's `ProseMirror-selectednode > ::after` blue outer ring around `.text-table-block`.
  - Migrated column and row menus to portaled `NotionPopover`s so they never clip inside `.text-table-scroll` and dismiss cleanly on Escape/click-outside.
  - Upgraded Text Table bulk-selection chips into interactive typed bulk-edit controls (`NotionSelect` for Checkbox & Select columns, date/text input for others, plus Apply).
- **Embedded Database `+` and `⋮⋮` Left-Margin Gutter (Desktop):**
  - Added a desktop-only Notion `+` and 3×3-dot `⋮⋮` hover gutter floating in the left page margin beside embedded databases (matching BlockNote's `.bn-side-menu` geometry while keeping the database title flush with the table).
  - `+` inserts and focuses a new paragraph block below in the host editor; `⋮⋮` opens the full Database actions menu anchored to the grip (keeping `•••` working identically). Cleanly hidden on the mobile runtime (`html[data-mobile='true']`).
- **Simple BlockNote Tables & Database Views (Desktop + Mobile):**
  - Themed BlockNote `[data-content-type='table']` blocks for Dark and Light themes (`--line-strong`, `--panel` headers, `--text`, subtle blue selection tint, touch scrolling) — eliminating hardcoded `#ddd` light-mode gridlines on dark theme.
  - Audited all 7 database views (`Table`, `Board`, `Gallery`, `List`, `Feed`, `Calendar`, `Timeline`) for overflow guards and checkbox vertical alignment; added mobile-runtime-only (`html[data-mobile='true']`) touch scrolling, 36px tap targets, single-column gallery, and sticky first columns without affecting narrow desktop windows.
- **Verification:** `npm run typecheck` clean; `npm test` **210/210** (34 files); full Playwright E2E **245/245** (`--workers=1`, 0 skipped, including 6 new tests in `tests/e2e/tables-databases-polish.spec.ts`); `bench:16k` and `bench:32k` all PASS; live Desktop (Dark/Light) and Pixel 5 (Android 11) visual verification; `package:win`, packaged smoke, `package:ota`, `security:audit`, and `npm audit --audit-level=high` green.

## [0.12.2] - 2026-12-14

### Editor Cleanup
- Removed the blue active-block marker bar beside the caret block across desktop and mobile per owner preference, with a permanent regression guard in `tests/e2e/block-menu-families.spec.ts`.

## [0.12.1] - 2026-12-14

### Scalability, Audit Fixes & 32,000-Page Benchmark (Pass O)
- **Large-Page Typing Fix:** Fixed quadratic first-keystroke freeze on 5,000-block pages (`~75s → 436ms`, steady `~80ms/char`) via per-block conversion fingerprint caching, mount baseline round-trip adoption (preserving `listFormat`), incremental per-block reconciliation, and SQL `LIKE` prefiltering for synced-copy scans.
- **List Format Family Scoping:** Fixed Turn-into bulleted→numbered inheriting stale list formats by scoping `listFormat` by family and resetting on kind change.
- **Mobile Layout Editor Topbar:** Stacked Cancel/Apply actions cleanly above the centered title/Preview below `760px` with zero overlap.
- **32,000-Page / 96,000-Block Benchmark:** Added permanent `npm run bench:32k` benchmark and expanded CRDT sync round-trip coverage (`tests/lead-audit-sync.test.ts`).

## [0.12.0] - 2026-12-12

### Universal Web Embed, Database Title Menu, Multi-Block Move & Runtime Platform Separation (Pass N)
- **Universal Web Embed:** Any pasted `http(s)://` URL iframes directly (Electron strips `X-Frame-Options` / `frame-ancestors` on sub-frame responses only); hardened SSRF-guarded Mention/Bookmark/URL previews with HTML entity decoding.
- **Full Database Title Menu & Floating Selection Pill:** Added searchable Notion `•••` Database title menu (Turn into page, Edit icon, Favorites, Lock, Rename, Merge CSV, Duplicate/Move flyouts, Edit layout, Hide/Show title, confirmed Delete) and floating row selection pill tracked above the table scroller.
- **Per-Type Block Grip Families & Multi-Block Reorder:** Aligned block grip menus per block kind, added RTL-safe grip/plus hover tooltips, and fixed multi-block Move to Top/Bottom/Up/Down persistence and list renumbering.
- **Platform-by-Runtime Separation:** Keyed mobile vs desktop chrome off `detectRuntimePlatform()` (`data-mobile="true"|"false"`) rather than viewport width alone — narrow desktop windows stay Desktop; Android/mobile stays Mobile at any orientation.

## [0.11.0] - 2026-12-11

### Mobile-First Experience (Android / <= 760px) & Workspace Cover Album
- **Dedicated Mobile-First Shell (`<= 760px`, Desktop untouched):**
  - **Mobile Top Pill Navigation Bar & Signature HomeView:** Circular workspace avatar menu (local workspace status, P2P Sync, Settings, Trash, Help — zero AI/account/billing items), sidebar drawer trigger, and pill navigation for the 4 protected core views (`Home`, `Graph`, `Library`, `Meetings`) plus a local `Inbox` bottom sheet, while preserving AL-Dafter's signature customizable `HomeView` (greeting, Home icon, quick actions, tasks, quick notes, favorites, recents) with clean mobile padding.
  - **Single-Row 48px Mobile Page Header & Floating Bottom Bar:** Replaced desktop's stacked 2-tier topbar on mobile pages with a clean single-row header (`<` Back, drawer trigger, title + section subtitle, compact tab-count pill, Share, `•••` bottom sheet) and a thumb-reachable floating bottom bar (`Search` · `Jump to page…` · `New page`, zero AI) that automatically hides while typing (Chrome 83 WebView compatible, zero `:has()` dependency).
  - **Above-Keyboard Mobile Editor Toolbar & Grouped Block `Actions` Sheet:** Fixed 44px touch editing bar docked flush above the Android soft keyboard with scrollable formatting controls (`+` Insert block sheet, `H` cycle heading, To-do, Bulleted/Numbered list, Bold/Italic/Underline/Code, Undo/Redo) and pinned right controls (`•••` Block Actions Sheet and Hide keyboard) using `onMouseDown` + `onPointerDown` focus preservation. The grouped rounded-card `Actions` sheet adds `Insert below`, `Turn into`, 10 Notion color swatches, `Copy link to block`, `Duplicate`, touch-friendly `Move up`/`Move down`, `Delete`, and `Comment`.
  - **Full-Screen Bottom-Input Mobile Search & Touch Databases:** Full visible-viewport Search sheet with bold top header, scrollable 48px result rows, and the search input + filter controls docked at the bottom directly above the keyboard. Board views use 84vw horizontal snap columns + `Move to group…` in the card menu; Table views use RTL-safe sticky first columns (`inset-inline-start: 0`); Meetings renders a centered offline empty state.
- **Workspace Cover Album (Reusable Covers + P2P CRDT Sync):**
  - Renamed the Cover Picker's 4th tab from `Unsplash` to **`Album`** (`Gallery` · `Upload` · `Link` · `Album`). Uploading a cover or adding one from a link automatically saves (deduplicated) into **Saved covers** for 1-click reuse across any page, alongside searchable **Curated** offline covers.
  - Added **`Settings → Workspace → Album`** (`WorkspaceAlbumPanel.tsx`) right under `Emoji` with cover thumbnails, search, sortable date added, `Add cover` (upload, `Ctrl+V` paste, or link URL), rename, and delete.
  - Synced `coverAlbum` across Windows, Linux, Android, and Web via Yjs CRDT (`src/shared/crdt.ts`) with strict `asset:<64-hex>` / `http(s)://` validation and unit + E2E coverage.
- **Verification:** `npm run typecheck` clean, `npm test` 197/197 (33 files), full Playwright E2E 198/198 (0 skipped, including new `tests/e2e/mobile-shell.spec.ts` across Portrait/IME/Landscape/Light/Dark/RTL and Cover Album E2E), live Pixel 5 + Gboard visual verification, and `npm run security:audit` pass.

## [0.10.2] - 2026-12-11

### Android Soft-Keyboard (IME) Fixes & CRDT Convergence Hardening
- **Android Single-Pass IME & System-Bar Insets:** Disabled Capacitor 8's competing `SystemBars` inset listener (`insetsHandling: 'disable'` in `capacitor.config.ts`) and unified `systemBars | displayCutout | ime` padding into a single `DecorView` listener in `MainActivity.java` that zeroes handled insets downstream rather than returning `CONSUMED`. Eliminates double-subtraction of keyboard height that previously collapsed the WebView above Android soft keyboards and caused blank voids on Samsung/Pixel phones.
- **Mobile IME Viewport, Sheets & Dialogs:** Added `visualViewport` + baseline-height tracking (`src/renderer/viewport.ts` exposing `--vvh`, `--vv-top`, `--kb-inset`, and `html.is-ime-open`). Prevented Radix mobile bottom sheets (`IconPicker`, `CoverPicker`, `•••`) from auto-focusing filter inputs on touch devices, fixed `.search-content` CSS cascade order so mobile search results stay full-width, gave mobile `Search` and `New Tab` dialogs explicit `--vvh` height while hiding desktop shortcut footers, and pinned BlockNote's formatting toolbar on mobile strictly to non-empty text selections (scoped per editor instance so Side Peek works independently) while keeping the active caret scrolled into view.
- **Deterministic P2P CRDT Convergence & Chunk GC:** Sorted all entity arrays in `snapshotFromDoc` for byte-identical convergence across peers, moved asset chunks to root-level `assetChunks` keyed `${assetId}:${index}` (preventing mid-upload concurrent nested-map overwrite loss while keeping legacy fallback reads), and added garbage collection for deleted assets' chunk entries.
- **Verification & Test Expansion:** Expanded unit/integration suite (`tests/viewport.test.ts`, `tests/p2p-conflicts.test.ts` — 197/197 tests) and E2E coverage (`tests/e2e/mobile-ime.spec.ts`), verified live on Android Pixel 5 with Gboard open, and confirmed 16k-page benchmark (`npm run bench:16k`) and security audits pass.

## [0.10.1] - 2026-12-10

### Custom Emojis, Mobile Polish & Complete P2P CRDT Sync
- **Workspace Custom Emojis:** Added Notion-style `Settings → Workspace → Emoji` management panel (searchable table with Image / Name / sortable Date added, Rename & Delete, and blue `Add emoji` uploader) plus the `Custom` section and quick `+` uploader in `IconPicker` — usable on pages, databases, callouts, and comment reactions and synced across all devices via Yjs CRDT.
- **Complete P2P CRDT & Asset Sync:** Fixed `databaseFromMap` so database columns/options/widths/formats survive Yjs CRDT sync; synced comment emoji reactions and inline selection anchors (with live `al-dafter:p2p-synced` reload); synced workspace settings (`sidebarGroups`, `workspaceName`, `workspaceIcon`, `profileName`, `profileAvatar`, `sidebarTabs`); fixed multi-chunk asset upload validation so partial uploads never fail checksum verification; added `<= 32 KB` chunked AES-256-GCM envelopes and PeerJS binary framing so multi-megabyte cover images, photos, and custom emojis transfer reliably across WebRTC data channels; added `databases.update` to local mutation notifications.
- **Android & Mobile UI Overhaul:** Added native Android `WindowInsetsCompat` padding (`systemBars | displayCutout | ime`) and dark `#191919` system bars with crisp light status-bar icons; added graceful Android Back button dismissal for open sheets, modals, sidebar drawer, and page history; migrated mobile `•••` Page actions, `Appearance & layout`, `IconPicker`, `CoverPicker`, and database `•••` menus to true viewport-anchored Radix Dialog bottom sheets (fixing the non-opening mobile `•••` button); removed `Customize layout` from the above-title page header strip on both desktop and mobile (kept inside `•••` Page actions); added Chrome 83+ / Android 10–11 WebView compatibility (`target: 'chrome83'`, ES2021–2023 polyfills, explicit `top/right/bottom/left: 0` cover/backdrop geometry, `100vh` fallbacks).
- **Editor Title Scroll Fix:** Prevented page and database title inputs from scrolling vertically and clipping glyphs on mouse wheel scroll.

## [0.10.0] - 2026-12-10

### Major Architecture & Editor Upgrades
- **BlockNote Editor & Notion `/` Slash Menu:** Clean-slate BlockNote editor (`0.57.1`) with custom Notion slash menu, canonical block names/sections, markdown shortcuts, `Close menu esc` footer, floating visual hover preview cards, authentic heading scale (`30/24/20/16px`), synced-block propagation, idle external-update reconciliation, and sticky outer-margin **Page Outline Rail**.
- **Full Block Parity & Fixes:** Toggle headings 1–4 + collapsed-children persistence, block `textColor`/`backgroundColor` round-trip, genuine CSS Grid 2–5 columns surviving reload, interactive Callout emoji & 10-color pickers with dark/light contrast, bundled offline KaTeX math (`Block equation` + `Inline equation`), offline Mermaid flowcharts, `Tabs`, sandboxed `HTML`, rich simple tables, raw Video/Audio/File uploads, and live dark-mode `BlockNoteView` theme sync.
- **Excel-like `Text Table` Block:** First-class inline table block with typed columns (`Text`, `Number`, `Select`, `Multi-select`, `Checkbox`, `Date`, `URL`), tinted Select pills, Sort/Filter/Search, `Calculate` footer (`Count`, `Sum`, `Average`, `Min`, `Max`), keyboard cell navigation, and **zero workspace pages created** for rows.
- **URL `"Paste as"` Menu:** Pasting any `http(s)://` URL opens a floating `Paste as` popover (`Mention` with hover preview card + YouTube badge, resizable `Embed video`/`Embed` with Electron `Referer` fix resolving YouTube `Error 152-4`, horizontal `Bookmark` card, or plain muted-underline `URL`), backed by an SSRF-guarded, offline-graceful `link:preview` IPC handler.
- **Database Engine Upgrade:** Migrated Table view to TanStack Table + TanStack Virtual (`1,000+` rows virtualized) and Board view to `@dnd-kit` with 10 Notion column colors, inline `+ New group`, wide View Settings panel (zero AI), hover gutter checkboxes, `[◫ OPEN]`, 2-column Add property picker, Property visibility panel, and Notion Gallery preview canvas.

### Shell, Modals, Import & Performance
- **Frameless Two-Tier Notion Shell & Side Peek:** `titleBarStyle: 'hidden'` + theme-synced `titleBarOverlay`, Row 1 spanning full width above main pane and Side Peek (single-line `.peek-header` below Row 1, desktop Sidebar coexistence, `F11` fullscreen clearance), exact sidebar icons across Row 1 tabs and Row 2 breadcrumbs for `Home`, `Graph`, `Library`, and `Meetings`, scrollable breadcrumb popovers with flush-left icons and portaled submenus, and static section labels omitted on ungrouped pages.
- **1:1 Notion `Customize layout` Editor & `Search` (`Ctrl+K`) / `New Tab` (`Ctrl+T`):** Dedicated `Customize layout` icon, Layout Editor framed below Row 1 with centered responsive canvas and live reactive toggles (`Simple`/`Tabbed`, `Page discussions`, `Property icons`, `Full width`, `Inline comments`, `Database templates`), translucent `+ Add to panel` pill, split-preview + compact-mode `Search` (`Ctrl+K`) with opaque surface and miniature page/block previews, emoji-free virtualized `Library` table with Select-All and bulk actions (no DnD), and cross-surface Sidebar ↔ Editor drag-and-drop.
- **Extension-Based Offline Import:** Chunked Notion ZIP importer (`<= 150` blocks/batch, nested `ExportPart` ZIPs, path-keyed pages — verified on 817-entry / 1,423-page export), real offline `.docx` XML/media importer, and clean extension-only UI (`.md/.txt`, `.html`, `.csv/.tsv`, `.docx`, `.zip`) with zero disabled placeholders.
- **16,000-Page Scalability & Non-Functional Hardening:** Added permanent `npm run bench:16k` benchmark (`16,000` pages / `32,000` blocks / `20` DBs: New Tab open `17,967 → 540 ms`, New Tab typing `29,704 → 264 ms`, Sidebar DOM `1,877 → 595`, SQLite `search()` `70 → 25 ms`, `PRAGMA integrity_check = ok`) and permanent soak/resilience/security E2E suite (`tests/e2e/soak.spec.ts`).
- **MCP Agent Server (`v0.10.0`):** Updated all 24 stdio MCP tools to support all 36 block kinds (including `textTable`, `mermaid`, `tabs`, `htmlEmbed`, `syncedBlock`, `breadcrumb`, `page`), added `limit`/`offset` pagination to `al_dafter_list_pages` and optional `position` to `al_dafter_move_page`, and added [docs/MCP_GUIDE.md](docs/MCP_GUIDE.md).

## [0.9.1] - 2026-12-06

- Migrated the shared `NotionSelect` dropdown shell to **Radix Select** (`@radix-ui/react-select`): portaled, collision-aware, fully keyboard accessible, and the last native `<select>` (including its hidden shim) is gone from the app.
- Fixed option groups nested in fragments being silently dropped from dropdown menus.
- Restored the owner-locked taller cover banner: `clamp(320px, 40vh, 380px)` on desktop (with proportional mobile heights), asserted in E2E so it cannot shrink back.
- Cleaned the Cover Gallery to core solid colors (Black, Gray, White, Red, Blue, Green) plus the bundled offline Notion space photos and curated local covers; removed the improvised gradient swatches.
- Fixed the Inbox popover geometry: it was anchored to the 29px Inbox button and inherited `bottom: 40px`, collapsing to an 8px box. It is now anchored to the sidebar with a proper content height (and still viewport-anchored in collapsed/peek mode).
- The bundled Noto Color Emoji font is wired through `--font-emoji` for page icons, callouts, reactions and the icon picker.
- Verification: typecheck clean, 103/103 unit tests, 170/170 E2E tests, Windows NSIS + blockmap, OTA bundle (134 assets), packaged smoke and `npm run security:audit` pass; `npm audit --audit-level=high` reports no high/critical findings.

## [0.9.0] - 2026-12-06

- Board views now group strictly by the configured property: no invented Not started/In progress/Done columns, no card repeated across columns, per-column counts (including 0), tinted per-column `+ New page` that pre-assigns the column value, and drag-and-drop that writes the value to SQLite. The vault no longer overwrites `groupBy` with `status`.
- Database titles edit inline (full page and embedded), persist through a new `databases.update` API, and the `•••` menu (View database / Edit title / Edit icon / Edit layout / Hide title) now honors Hide title. Board cards show only real non-empty properties and gain a right-click card menu (open, side peek, duplicate, copy link, delete). Gallery badges use real values instead of hardcoded year/term.
- View tabs gain the real Notion view menu: inline Rename, Display as (all 7 view types), Lock/Unlock, Duplicate, Copy link to view, Open as full page and Delete (the last view is protected), opened by clicking the active tab or right-clicking any tab.
- Layout Editor now previews the real database properties; sections reorder by drag, Property group and Page discussions can move into the side panel, and Structure (Simple/Tabbed) is rendered on the page. `propertyIcons`, `inlineComments` and `databaseTemplates` toggles are wired to real UI. Apply persists to SQLite; Cancel discards.
- Bundled Noto Color Emoji for crisp, consistent emoji across Windows, Linux, Android and macOS, and added offline Notion-style space covers to the Cover Gallery.
- Added behavioral E2E coverage for title editing persistence, board grouping without duplication, per-column creation, card duplication, real Layout Editor properties with Cancel/Apply, offline cover thumbnails, and page deletion vs the four protected views.
- Verification: typecheck clean, 103/103 unit tests, 169/169 E2E tests, `npm run security:audit` and packaging pass. `npm audit --audit-level=high` reports no high/critical findings; 10 moderate advisories remain in the electron-builder/Capacitor CLI development chain with no non-breaking upstream fix.

## [0.8.4] - 2026-12-05

- Replaced the legacy dark-square logo everywhere with the new transparent Arabic quill notebook master (`assets/al-dafter-logo.png`), removing the handoff file after regeneration.
- Regenerated all desktop PNGs, 7-layer ICO, ICNS, public PWA/favicon icons, Android launcher/foreground/round/splash assets, and refreshed Capacitor web assets; Electron Builder now declares the macOS ICNS.
- Added favicon links, extended alpha assertions to public/PWA/ICNS frames, and visually verified the logo in light/dark themes.

## [0.8.3] - 2026-12-05

- Replaced every visible native dropdown with a shared portaled Notion-style menu (keyboard navigation, checkmarks, viewport flipping) while keeping hidden native semantics for automation.
- Rebuilt the floating selection toolbar as a single horizontal pill and tuned Board/Gallery/Table parity (tinted columns, hover header actions, card peek/menu pill, RTL offsets).
- Added dismissible empty comment bar (× / Escape / click-away / auto-hide at zero comments) and a Notion export importer with hierarchy, UUID stripping, link resolution, media upload, CSV databases, progress and UTF-8/Arabic support.
- Regenerated all app icons from a transparent master; PNG corners and every ICO frame assert alpha 0. Added keyboard shortcut settings and icon/importer tests.

## [0.8.2] - 2026-12-05

- Removed the blue sidebar resize line (invisible hit area with neutral hover hairline) and raised every modal backdrop above the sidebar, resizer and footer, blocking interaction while a modal is open.
- Contained the offline sidebar footer inside the sidebar with no broken image icon.
- Replaced the Customize layout dropdown with Notion's dedicated full-page Layout Editor (top action bar, draggable wireframe canvas, Add to panel, right Page settings with Structure and Options), using a ghost layout-grid hover button.
- Cleaned the Cover Gallery to valid Color & Gradient and curated covers; replaced the emoji skin-tone select with a hand popover and docked categories in a bottom bar.
- Bottom-centered Get started with and fixed the empty-page clear/save path: live blank-state tracking, fresh revision for empty drafts and PageDetail refresh after direct IndexedDB flushes.

## [0.8.1] - 2026-12-05

- Applied the Customize layout `Hide when empty` property rule in database table cells (in addition to List / Pinned / Hidden modes, pinning and reordering).

## [0.8.0] - 2026-12-05

- Upgraded the Whiteboard to a transparent, 1px-framed, freely resizable canvas with right/bottom/corner drag handles, a floating Notion-style toolbar (select, pan, pen, shapes, arrow, text, sticky, eraser, palette, zoom, undo/redo) and persisted frame size.
- Taller page cover (280–300px desktop, proportional mobile) with working Reposition; cover Gallery/Upload/Link/Unsplash tabs with gradients, textures, local and curated images; 3-tab Emojis/Icons/Upload icon picker with skin tones, search, vector palette, paste and Remove.
- Moved the above-title hover actions into a dedicated flow row so they never overlap the page title in any view or RTL layout; added Customize layout to that row and to the page ••• menu.
- Add inside page now creates a linked subpage and opens Center Peek with Expand, Add-to parent, Copy link, Favorite, ••• and Side/Center switch; empty pages show only Database / Templates / Import / •••.
- Added the full Customize layout panel (typography, Full width, Small text, lock, header visibility, property mode/order/visibility/pinning, discussions, backlinks, subpages), persisted per page in SQLite schema v12 and per database in viewConfig so all rows inherit it.
- Added five E2E tests for the upgrade; updated schema expectations and older chrome assertions to the new contracts.

## [0.7.7] - 2026-12-05

- Removed the last dead Recents state from `App.tsx` (MRU is now local-only) and orphaned footer-link CSS.
- `AGENTS.md` records the current release and the final layout/footer/nav rules; the master plan's 720px value is marked as a Notion measurement only.
- CI actions upgraded to checkout@v6, setup-node@v6 and setup-java@v6 to remove the Node 20 deprecation warnings.

## [0.7.6] - 2026-12-04

- Removed the `Recents` section from the sidebar (owner request). Recent-page tracking stays internal; navigation uses the page tree.
- Updated the Letter-R E2E test to assert no Recents UI while all pages remain navigable.

## [0.7.5] - 2026-12-04

- Publish the SHA-256 web OTA bundle to the public `ota` branch (v0.7.5 folder plus root `ota-manifest.json`), so the laptop updater can find and verify this release. Earlier releases shipped the bundle as a GitHub Release asset but the OTA branch manifest still pointed at v0.5.0.
- No runtime or UI changes.

## [0.7.4] - 2026-12-04

- Restored the custom offline sidebar footer (`Mostafa Taher ⌄ ? 2x2`): workspace button with name/chevron/sync dot, Help/shortcuts icon and Quick-actions 2x2 grid.
- `Library` is confirmed as the fourth protected core view in the horizontal nav row (`Home | Graph | Library | Meetings`); all four are non-erasable and share the same polished, responsive styling. Other pages, subpages and rows remain deletable.
- `AGENTS.md`, `NOTION_BENCHMARK.md` and E2E tests updated for both rulings.

## [0.7.3] - 2026-12-04

- Fix the Android CI init-script path: the workflow runs inside `android/`, so the flag is `-I ci-init.gradle` (v0.7.2 passed `android/ci-init.gradle`, which resolved to `android/android/`).
- No runtime or UI changes.

## [0.7.2] - 2026-12-04

- Android CI: added `android/ci-init.gradle` (forces Maven Central through Google's mirror for plugin, buildscript and project repositories) and a `pluginManagement` mirror in `settings.gradle`; the release APK step now runs with `-I android/ci-init.gradle`. This removes the recurring HTTP 429 from `repo.maven.apache.org` that blocked v0.7.0/v0.7.1 packaging.
- No runtime or UI changes.

## [0.7.1] - 2026-12-04

- Footer links shrink with ellipsis and the settings gear keeps `margin-left: auto`, so the Notion-style footer never overflows the 270px sidebar on Linux font metrics (v0.7.0 CI footer geometry failure).
- Footer E2E re-verified on Windows; full suite re-run before tagging.

## [0.7.0] - 2026-12-04

### A-to-Z Notion feature sweep (merged from the cloud workspace)

- 90-commit sweep covering all 326 entries on Notion's all-features index: Library view, locked views, Loom/Maps/Miro/Typeform embeds, number formats, property defaults and per-view visibility, recent pages, synced blocks, ZIP/universal importer, sub-items, reactions, find-in-page, CSV export, bulk edit, dependencies, gallery/table/peek/typing parity and the A–Z audit documents.
- 151 E2E tests across the merged suites; 98 unit tests.

### Owner corrections

- **Fluid page width**: header, body and blocks use `width: 100%` with a responsive `max-width` (1000px standard) and fixed 56px gutters; the Full width switch expands to the full viewport and persists per page. The rigid 720px column rule is removed.
- **Notion-style sidebar footer**: icon-only workspace switcher plus `Templates`, `Import`, `Trash`, `Help` and a Settings gear. The old hardcoded `Mostafa Taher ⌄ ? 2x2` footer is gone.
- **Sidebar header buttons**: Inbox and New page keep `flex: 0 0 29px`, never clip in peek/RTL/narrow states; the peek Inbox popover is viewport-anchored and closes on Escape.
- `AGENTS.md` now documents these corrections so they cannot regress.

## [0.6.2] - 2026-12-02

### Sidebar fix
- Inbox and New page buttons cannot be squished in the sidebar header (`flex: 0 0 29px`, non-shrinking wrapper).
- Inbox popover in collapsed/peek mode is anchored to the viewport instead of the zero-width sidebar, so it no longer renders off-screen or clipped (RTL anchored from the right).
- Escape now closes the Inbox popover, matching Notion's popover dismissal.
- E2E regression test covers both buttons and the popover in collapsed peek mode.

## [0.6.1] - 2026-12-02

### Verification and release

- E2E launch helpers in `tests/e2e/*.spec.ts` now clear `ELECTRON_RUN_AS_NODE` before starting Electron. Agent shells that set it to `1` previously made every E2E test fail with `Process failed to launch!`.
- `AGENTS.md` documents the Node 24 requirement for the Playwright loader (`sanitize-html`/`entities` fails to link under Node 22) and the exact CLI command to use when Node 24 is not the default.
- Full 82-test E2E suite verified green under Node 24 with Playwright browsers at `D:/playwright-browsers`; unit suite remains 82/82.

## [0.6.0] - 2026-12-02

### Notion page parity (desktop)

- **Block action menu**: `⋮⋮` handle click now opens a portaled 265×437px panel with `Search actions…`, a `Text` section, expandable `Turn into` and `Color` submenus, `Copy link`/`Duplicate`/`Move to`/`Comment`/`Delete` actions, and last-edited meta (avatar, name, timestamp) with word & character counts. The panel is mounted into `document.body` so it is never clipped by the page column, and the search field takes focus on open, matching Notion.
- **Slash menu**: `+`/trigger opens a 317px portaled panel with `Close menu esc` footer, database view, column, and link-to-page groups.
- **Gutter**: `+` (add below) on the left, `⋮⋮` (drag/move menu) on the right at all `block-tools` sites, `left: -52px`.
- **Breadcrumb block**: new `breadcrumb` block kind rendering the page ancestor path, added to `BLOCK_GROUPS`, `BlockKind`, and CRDT normalization.
- **Block footer**: renamed items to `Copy link` and `Move to`.
- **Multi-select action card**: keeps the measured Notion geometry (`224 × 187px` outer card, `192 × 155px` panel, `#252525`, `14px` radius, `28px` controls).
- **Cover actions**: `Change | Reposition | download` pill styling on cover hover.
- **Page `•••` menu**: `.more-popover` width set to 237px.
- **Database popovers**: Filter 290px width; Sort max-height 258px.
- **RTL (Arabic)**: `html[dir='rtl']` mirrors the sidebar, gutter, block menus, cover actions, peek resizer, and popovers. Page content keeps its own direction via `dir="auto"`.
- **Mobile sheets**: `.more-popover`, `.block-action-menu`, `.block-submenu`, block color swatches, and submenu back buttons restyled as mobile bottom sheets at `≤760px`.

### Tests

- E2E: gutter order (`+` left / `⋮⋮` right), action menu (265px, search focus, `Turn into` submenu focus + keyboard traversal, meta footer), slash menu (317px, `Close menu esc`), breadcrumb insertion via action search, responsive no-horizontal-overflow at 1440/1024/720/390, and Arabic RTL mirroring with no overflow.
- E2E: updated the block-handle, column-move, whiteboard, multi-select, inline sub-page, and page `•••` menu assertions to the portaled Notion-parity menus (search field focused on open, `Turn into`/`Color` submenus, `Move to` → `Column N`).
- Unit: breadcrumb block round-trips through CRDT snapshot; breadcrumb blocks persist through `insertBlocks` and `importPage`.
- All 82 unit tests (16 files) and all 82 E2E tests pass; typecheck clean.

### Cleanup

- Removed `scripts/_audit-*.mjs` audit artifacts and `.workbuddy-ai/` directory.
- `out-*/` and `out-backup/` build artifacts gitignored.
- Isolated test instance runs under `AL_DAFTER_DATA_DIR=%TEMP%\al-dafter-review` (never production `userData`).

### Build & release

- Bumped `0.5.0` → `0.6.0`; updated `package.json`, service worker cache name, Android `versionCode`/`versionName` (`6000`).
- Production build, OTA manifest (123 verified assets), and MCP build all pass.
- Windows packaging (`AL-Dafter-Setup-0.6.0.exe` + blockmap) and the OTA ZIP bundle (123 assets, 4,572,383 bytes) build cleanly.
- Packaged smoke test passes: MCP 24 tools/status ok, GUI editor loads without errors, updater enabled for 0.6.0, P2P encrypted room initialized.
- Security audit (`scripts/security-audit.mjs`) passes on tracked files and release artifacts.
- `npm audit --audit-level=high` reports **0 vulnerabilities** (dev-only transitive `tar` overridden to `^8.0.5`).
- Desktop (1440×900, 1280×800) and mobile (390×844, 412×915 with touch emulation) screenshots captured: zero root horizontal overflow, no clipped panels.

### Exclusions preserved

- No AI features, authentication/accounts, custom sync backend, or cloud team/enterprise features.
- Local-first SQLite/IndexedDB storage, Yjs/WebRTC P2P sync with QR/text pairing, and SHA-256 OTA updater all intact.
