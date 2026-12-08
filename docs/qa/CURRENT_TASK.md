# CURRENT_TASK.md — Phase 4A: Clean-Slate `BlockNote` Editor + Native Transparent Whiteboard + Permanent Legacy Deletion

> **Phase 3 APPROVED (`PASS` recorded in `docs/qa/QA_REPORT.md` at HEAD `4ca7a17`).**
> **Phase 4 is split into two focused, clean-context slices:**
> - **Phase 4A (THIS TASK):** Clean-slate `BlockNote` editor wired directly to Yjs + SQLite (NO legacy block adapters), fresh native transparent resizable Whiteboard inside BlockNote, permanent deletion of all obsolete legacy editor/whiteboard source files & dead CSS, unit tests + build + core editor/chrome E2E green.
> - **Phase 4B (NEXT, after Phase 4A QA):** Full Playwright E2E suite parity (all specs green), clean-slate `%TEMP%\al-dafter-review` seeded with all 37+ real live Notion pages from our sanitized CDP crawl + side-by-side visual diff against live Notion Desktop, `AGENTS.md` & `NOTION_BENCHMARK.md` update, final `package:win` + `packaged-smoke.mjs` + `package:ota` + `security:audit`.

## 0. Hard Rules & Guardrails (NEVER Violate)
- **Git Branch Rule:** Stay strictly on **`main`**. Local commits ONLY — **NO new git branch, NO `git push`**.
- **Strict Exclusions:** ZERO AI features (NEVER install `@blocknote/xl-ai` or add any AI slash/toolbar item!), ZERO auth/accounts, ZERO cloud/team features, ZERO secrets in Git.
- **Locked Intentional Upgrades (NEVER regress):**
  - 4 non-erasable core views (`Home | Graph | Library | Meetings`), all other pages/subpages/database rows cleanly deletable.
  - Cover banner height `clamp(320px, 40vh, 380px)` on desktop (`360px` at 900px viewport) + 47 authentic offline Notion covers.
  - Custom offline sidebar footer cleanly contained inside sidebar; invisible sidebar resize edge (zero blue bar); modals strictly above sidebar.
  - All Phase 2 Radix UI overlays & Phase 3 TanStack Table + `@tanstack/react-virtual` + `@dnd-kit` database engine remain 100% intact.
  - Gemini-style collapsed sidebar + peek drawer, fluid page width + working `Full width` toggle, dismissible empty page comment bar, bottom-centered `Get started with` returning cleanly when a page is emptied.
  - Inline `@` mentions, `[[` page links, backlinks, synced blocks, embedded databases, equations/KaTeX, chunked local assets (`asset:<sha256>`), and RTL `dir="auto"` must all work cleanly through SQLite + Yjs.
- **No Lint Claim:** There is no lint script in `package.json`; never claim lint passed.
- **Playwright E2E command (Windows, Node 24):**
  ```powershell
  $env:PLAYWRIGHT_BROWSERS_PATH="D:/playwright-browsers"
  npx -y node@24 ./node_modules/@playwright/test/cli.js test <spec-files> --workers=1
  ```

---

## 1. Install React 19-Compatible BlockNote Packages

Install production dependencies (already verified React 19 compatible: `0.57.1`, `peerDependencies: react ^18 || ^19`):
- `@blocknote/core`
- `@blocknote/react`
- `@blocknote/ariakit` (preferred over `@blocknote/mantine` to avoid heavy Mantine CSS resets clashing with our live Notion CSS tokens; if any sub-package is needed, verify `npm audit --audit-level=high` stays **0 high/critical**).

**NEVER** install `@blocknote/xl-ai` or any AI extension.

---

## 2. Clean-Slate BlockNote Architecture (`src/renderer/components/editor/`)

Build a clean, modular BlockNote editor under `src/renderer/components/editor/` with **ZERO legacy contenteditable adapters**:

### 2.1 `src/renderer/components/editor/schema.ts`
Create the AL-Dafter `BlockNoteSchema.create(...)` with:
- Standard BlockNote blocks: `paragraph`, `heading` (levels 1–3, plus clean handling for `heading4` as level 3 or custom), `bulletListItem`, `numberedListItem`, `checkListItem`, `quote`, `codeBlock`, `table`, `image`, `video`, `audio`, `file`, `divider`.
- Native custom blocks via `createReactBlockSpec`:
  1. **`whiteboard`** → renders `WhiteboardBlock` (Section 2.2 below).
  2. **`callout`** → icon (emoji/PageIcon) + Notion tinted callout container + inline editable content.
  3. **`toggle`** → interactive disclosure triangle + header + collapsible body text/children.
  4. **`equation`** → KaTeX formula editor & renderer (using existing `katex` + `src/shared/math.ts`).
  5. **`bookmark`** → clean Notion web bookmark card (URL, title, description).
  6. **`embed`** → clean safe embed/link card.
  7. **`toc`** → live Table of Contents generated dynamically from the document's headings.
  8. **`syncedBlock`** → synced block referencing shared block content through SQLite + Yjs.
  9. **`inlinePage`** → clickable child page reference card (`onOpenPage`).
  10. **`breadcrumb`** → ancestor breadcrumb strip (`onOpenPage`).
  11. **`columnList`** → multi-column Notion layout block.
- Custom inline content specs via `createReactInlineContentSpec`:
  - **`mention`** (`@` page/date mention chip — clickable to navigate via `onOpenPage`, indexed for backlinks!).
  - **`pageLink`** (`[[` internal page link chip — clickable to navigate via `onOpenPage`, indexed for backlinks!).

### 2.2 `src/renderer/components/editor/WhiteboardBlock.tsx`
Rebuild our **transparent, thin-bordered, freely resizable Notion-style Whiteboard** cleanly from scratch as a native BlockNote custom block (`createReactBlockSpec`):
- **Transparent canvas & frame:** inherits page background seamlessly in Light mode, Dark mode, and Center/Side Peek (NO opaque white/gray box).
- **Thin 1px hairline border** (`var(--border)`) with right, bottom, and bottom-right corner drag resize handles (`width` and `height` persisted cleanly in the whiteboard block props → SQLite `blocks.data` + Yjs).
- **Floating compact Notion toolbar:** Select, Pan, Pen, Rectangle, Ellipse, Line, Arrow, Text, Sticky Note, Eraser, Notion palette swatches, Zoom in/out/reset, Undo/Redo, Clear.
- **Data persistence:** serializes the `WhiteboardData` JSON (items, width, height, viewport) cleanly into BlockNote block props so edits persist atomically to SQLite + Yjs and reload with 100% fidelity.

### 2.3 `src/renderer/components/editor/blocknote-persistence.ts`
Clean, pure, unit-testable bidirectional mapping between BlockNote document blocks and AL-Dafter's `BlockRecord[]` (SQLite `blocks` table + Yjs `WorkspaceSnapshot` + MCP server):
- `blocksToBlockNote(blocks: BlockRecord[]): PartialBlock[]` — converts stored `BlockRecord[]` (including rich inline HTML links, bold/italic/underline/strike/code/colors, `@` mentions, `[[` page links, `whiteboard` JSON data, `equation`, `callout`, `toggle`, `image` with `asset:<sha256>`, `table`, `code`, etc.) into BlockNote blocks cleanly.
- `blockNoteToBlockRecords(bnBlocks: Block[], pageId: string): NewBlockInput[]` — converts BlockNote's document tree cleanly back to `BlockRecord` inputs with sanitized HTML content (preserving `<a data-page-id="...">` mention/link markup so **backlinks**, **GraphView**, **full-text search**, **MCP tools**, and **Yjs P2P sync** work without any legacy adapter!).
- Diff-aware debounced save + immediate flush on `al-dafter:flush-editors` (preserving pre-update backup and page-switch flush invariants!) and clean dirty-state reporting (`onDirtyChange`).
- Support `uploadAsset` (`assets.putChunk` → `asset:<sha256>`) as BlockNote's `uploadFile` + `resolveFileUrl` handler so pasted/dropped images store in the chunked local asset store (NEVER huge inline data URLs!).

### 2.4 `src/renderer/components/editor/BlockNoteWorkspaceEditor.tsx` & `Editor.tsx` Integration
- Mount `<BlockNoteView>` with AL-Dafter's Light/Dark theme (`data-color-scheme`), exact Notion font family (`--font-ui`, `--font-serif`, `--font-mono`), fluid page width (respecting per-page `fullWidth` & `smallText` & `locked` read-only mode), and RTL `dir="auto"`.
- Custom Notion-styled UI inside BlockNote:
  - **Slash menu (`/`)**: all AL-Dafter block types including Headings 1–3, Bulleted/Numbered/Checklist, Toggle, Callout, Quote, Code, Equation, Table, Image, Divider, **Whiteboard**, Bookmark, TOC, Subpage, Inline Database — **STRICTLY ZERO AI items**.
  - **Mention & Page Link menus (`@` and `[[`)**: live search over workspace pages, inserting native `mention` / `pageLink` inline chips that persist and populate backlinks & GraphView.
  - **Side menu (`+` and `⋮⋮`)**: drag-and-drop block reordering, block actions (Turn into, Color, Duplicate, Delete, Copy link, Comment).
  - **Formatting toolbar**: Bold, Italic, Underline, Strike, Code, Link, Text/Background Color, Inline Comment button (honoring `layout.inlineComments`).
- Keep `Editor.tsx` page chrome 100% intact and clean:
  - Taller cover banner (`clamp(320px, 40vh, 380px)`), 47 authentic offline covers, vertical Reposition drag.
  - Icon picker (Radix popover), above-title flow hover strip (`Add icon`, `Add cover`, `Add comment`, `Customize layout`, backlinks chip).
  - Editable page title (`Enter` moves focus seamlessly into the BlockNote editor!).
  - Page properties, `PageComments`, `Backlinks`, subpages list, embedded `DatabaseView`, and bottom-centered `Get started with` (returns cleanly when the BlockNote document is emptied!).

---

## 3. Permanent Dead-Code Deletion (Mandatory in Phase 4A)

Permanently delete all obsolete legacy custom editor & whiteboard files:
- **DELETE** `src/renderer/components/BlockEditor.tsx`
- **DELETE** `src/renderer/components/block-editor-interactions.ts`
- **DELETE** `src/renderer/components/WhiteboardView.tsx`
- **DELETE** `src/renderer/components/BlockExtras.tsx`
- Extract ONLY still-used page-chrome pieces from `src/renderer/components/editor-shared.tsx` (cover gallery constants, templates, `Backlinks`, `EditorProps`, etc.) into a clean `src/renderer/components/page-chrome.tsx` and **DELETE** `src/renderer/components/editor-shared.tsx`!
- Remove obsolete legacy contenteditable/whiteboard CSS rules from `src/renderer/styles.css` and add crisp Notion-matched BlockNote overrides (transparent background, hairline whiteboard frame, Notion heading/list/callout/code spacing, light/dark token parity, z-index integration with `--z-menu: 500`).
- Verify zero dead imports anywhere in `src/` or `tests/`.

---

## 4. Phase 4A Verification Requirements (ALL Must Pass)

1. **New Unit Tests (`tests/blocknote-editor.test.ts`):**
   - Test `blocksToBlockNote` ↔ `blockNoteToBlockRecords` round-trips for headings, paragraphs with bold/italic/links, checklists, bulleted/numbered lists, callouts, toggles, code blocks, equations, tables, whiteboard (strokes + shapes + width/height), `@` mentions & `[[` page links (backlink preservation), and HTML sanitization.
2. **Core Verification Commands:**
   - `npm run typecheck` — **0 errors**
   - `npm test` — **100% pass** (130+ existing + new `blocknote-editor.test.ts`)
   - `npm run build` — **clean** (electron-vite + OTA + MCP)
3. **Core Targeted Playwright E2E (Node 24, `--workers=1`, 0 `console.error`, 0 `pageerror`, 0 UI error banners):**
   - Update & pass these core specs against BlockNote (plus add `tests/e2e/blocknote-whiteboard.spec.ts` verifying BlockNote editing, slash menu with zero AI items, `@` mention + `[[` link backlinks, native transparent resizable Whiteboard drawing + resize persistence across reload, and `Get started with` returning when emptied):
     - `tests/e2e/blocknote-whiteboard.spec.ts` (new)
     - `tests/e2e/page-chrome.spec.ts`
     - `tests/e2e/radix-parity.spec.ts`
     - `tests/e2e/database-engine.spec.ts`
     - `tests/e2e/editor-save.spec.ts`
     - `tests/e2e/peek-parity.spec.ts`
     - `tests/e2e/notion-parity.spec.ts`
   *(Remaining legacy-selector E2E specs will be updated & run in full in Phase 4B right after Phase 4A QA passes!)*
4. **Security & Audit:**
   - `npm run security:audit` — pass
   - `npm audit --audit-level=high` — **0 high/critical**
5. **Local Commit on `main` (NO branch, NO push):**
   - Commit cleanly on `main` (working tree clean) and report exact commit SHA(s), deleted legacy files, new BlockNote/Whiteboard files, and exact test results back to Lead Architect.
