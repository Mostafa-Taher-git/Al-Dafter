# QA_REPORT.md — AL-Dafter Strict Ground-Truth QA/QC Log

## Phase 1 — Live Notion CDP Extraction, Quick Bug Fixes & Real `Customize layout`

### Attempt 1 — Commit `53be4ea` — **VERDICT: `FAIL` (2 concrete live bugs found)**

#### Verified Passing Live in Electron (`out/main/index.js`, 0 `console.error`, 0 `pageerror`, 0 UI error banners):
- Embedded database horizontal alignment on `Student Graphic`: `titleLeft=406`, `dbLeft=406`, `diffPx=0` (pixel-aligned).
- `+` Add view menu: dead `New data source` removed; Escape closes cleanly.
- `New ▾` split-button caret: opens real menu (`New page`, `Save first row as template`) without silently adding a row; Escape closes cleanly.
- Gallery view (`All courses`): hover action pill + right-click context menu (`Open page`, `Open in side peek`, `Duplicate`, `Copy link`, `Delete card`); Escape closes cleanly.
- `LayoutEditor` top-left visual overlap: 100% resolved (`switchesAtOrigin=0`).
- `LayoutEditor` section inspectors (`Heading`, `Property group`, `Page discussions`, `Content`), `+ Add to panel` one-click picker, and `Cancel` work cleanly.
- Cover banner height locked at `360px` (`40vh` on 900px viewport).
- Authentic Cover Gallery: all 47 offline Notion covers load (`brokenCount=0`) across all 8 sections (`Color & Gradient` + 7 authentic sets).
- Light theme popovers: `.cover-menu` background is crisp white `rgb(255, 255, 255)` (no dark `#252525` slabs).
- Repository root cleaned of stale `out-*` / `test-results-*` / `rel08*` / `release-09*` folders; `release/AL-Dafter-Setup-0.9.1.exe` built cleanly directly into `release/`.

#### Concrete Defects Causing `FAIL` (Must Fix Before Phase 2):
1. **Raw UUIDs shown in `LayoutEditor` `Preview:` dropdown (`src/renderer/components/NotionSelect.tsx:26` & `src/renderer/components/LayoutEditor.tsx:370`):**
   - **Observed live:** Opening `Preview:` in `LayoutEditor` on `Student Graphic` shows `"row:fe081be3-e570-430d-8106-a1f4f00edd92"`, `"row:ae7f71b0-b220-4c5d-a6a3-f99cc28d4fb6"`, etc. instead of `"Calculus I (row)"`, `"Creative Writing... (row)"`.
   - **Root cause:** In `LayoutEditor.tsx:370`, `{String(...)} (row)` creates an array of two JSX children (`["Calculus I", " (row)"]`). In `NotionSelect.tsx:26`, `typeof props.children === 'string'` evaluates to `false` for arrays and falls back to `value` (`row:<uuid>`).
   - **Required fix:**
     - Fix `readOptions` in `src/renderer/components/NotionSelect.tsx` to join string/number array children cleanly (`Array.isArray(props.children) ? props.children.filter((c) => typeof c === 'string' || typeof c === 'number').join('') : ...`).
     - In `src/renderer/components/LayoutEditor.tsx`, also pass a single string label for each row option AND when `database && rows.length > 0` loads while `previewId === page.id`, default `previewId` to the first row (`row:${rows[0].id}`) so `Property group` immediately previews real non-empty cell values (e.g. `Calculus I`, `2023`, `Fall`, `64`) without manual dropdown switching.

2. **Pressing `Escape` to close a `NotionSelect` menu inside `LayoutEditor` closes the ENTIRE `LayoutEditor` (`src/renderer/components/LayoutEditor.tsx:105-116`, `src/renderer/components/DatabaseView.tsx:162-167`, `src/renderer/components/NotionSelect.tsx:60-66`):**
   - **Observed live:** Opening the `Preview:` Radix Select inside `LayoutEditor` and pressing `Escape` closes the dropdown AND immediately discards & closes the entire `LayoutEditor` dialog (`escapeClosedEntireLayoutEditor: true`).
   - **Root cause:** Radix Select closes & unmounts `.notion-select-menu` during its own `Escape` handler BEFORE the event bubbles to `document`'s `keydown` listener, so `document.querySelector('.notion-select-menu')` is already `null`.
   - **Required fix:**
     - In `src/renderer/components/LayoutEditor.tsx` and `src/renderer/components/DatabaseView.tsx`, check `if (event.defaultPrevented) return;` in the `Escape` listener (Radix calls `event.preventDefault()` on Escape), AND in `src/renderer/components/NotionSelect.tsx`, add `onEscapeKeyDown={(event) => event.stopPropagation()}` on `<Select.Content>` (or guard with a capture/timestamp check) so pressing `Escape` inside ANY `NotionSelect` ONLY closes the select menu and NEVER closes `LayoutEditor` or parent popovers.
     - Add an E2E assertion in `tests/e2e/notion-parity.spec.ts` verifying: (a) `LayoutEditor` `Preview:` shows human-readable row titles (no `row:` UUID strings) and live non-empty property values on open, and (b) pressing `Escape` while a `NotionSelect` menu is open inside `LayoutEditor` closes only the select menu and keeps `LayoutEditor` open.

### Attempt 2 — Commit `bcb9f45` — **VERDICT: `PASS`**

#### Live Re-Verification in Electron (`out/main/index.js`, 0 `console.error`, 0 `pageerror`, 0 UI error banners):
- `LayoutEditor` `Preview:` auto-selects `"Calculus I (row)"` on open; `hasRawRowUuid: false`; `previewRowOptions` lists all 4 human-readable row titles (`Calculus I (row)`, `Creative Writing: Intro Fiction & Poetry (row)`, `Intro to Computer Programming (row)`, `Untitled (row)`).
- `Property group` immediately displays live non-empty cell values on open (`Course: Calculus I`, `Year: 2023`, `Term: Fall`, `Progress: 64`).
- Pressing `Escape` while the Radix `Preview:` dropdown is open closes ONLY `.notion-select-menu` and keeps `LayoutEditor` open (`escapeClosedDropdownOnly: true`).
- All Phase 1 checks remain green: `studentGraphicAlignment` (`diffPx: 0`), `addViewMenu` (no dead `New data source`), `newCaretMenu` (opens real menu without adding a row), `galleryContextMenu` (hover pill + right-click menu), `layoutTopLeft` (`switchesAtOrigin: 0`), `coverHeight: 360` (`40vh`), `coverGallery` (47/47 authentic Notion covers loaded, `brokenCount: 0`), `lightModePopover` (`rgb(255, 255, 255)`), `release/` built cleanly.
- Builder verification confirmed: `typecheck` 0 errors, `111/111` unit tests, targeted E2E `27/27` passed (full suite `172/172` on `53be4ea`), `package:win` into `release/`, `packaged-smoke.mjs` passed, `security:audit` passed.

**Phase 1 APPROVED. Advancing to Phase 2 (Complete Radix UI Migration).**

---

## Phase 2 — Complete Radix UI Migration

### Attempt 1 — Commits `b624980`, `c8d10e7`, `6fda10e`, `8f724de`, `6151a9b`, `b897fd8` — **VERDICT: `PASS`**

#### Static & Architectural Audit (`HEAD b897fd8`):
- All 6 Radix primitives installed in `package.json`: `@radix-ui/react-alert-dialog`, `@radix-ui/react-dialog`, `@radix-ui/react-dropdown-menu`, `@radix-ui/react-popover`, `@radix-ui/react-select`, `@radix-ui/react-tooltip`.
- Shared Radix shell in `src/renderer/components/RadixUI.tsx` (`NotionDialog`, `NotionAlertDialog`, `NotionPopover`, `NotionDropdownMenu`, `NotionTooltip`, `useRovingMenuFocus`) backed by a unified CSS z-index scale (`--z-sidebar: 90`, `--z-modal: 300`, `--z-layout-editor: 310`, `--z-alert: 400`, `--z-menu: 500`, `--z-tooltip: 650`, `--z-toast: 700`).
- Zero native `<select>` elements anywhere in `src/renderer/`.
- Zero CSS `data-tooltip` pseudo-element hacks anywhere in `src/renderer/` (`Home | Graph | Library | Meetings` use real `NotionTooltip`).
- Manual `createPortal` calls remain ONLY in `AppBanners.tsx` (toast notification) and `editor-shared.tsx` (caret-tracking `SlashMenu` / `MentionMenu`, scheduled for Phase 4 BlockNote).

#### Live Electron Ground-Truth Verification (`out/main/index.js`, 0 `console.error`, 0 `pageerror`, 0 UI error banners):
- `nativeSelectCount: 0` in live DOM.
- Sidebar nav tooltip (`Home`), `Inbox` popover, sidebar footer Quick-actions popover, Database `Filter` popover, Database Board/Gallery card `•••` menu, Topbar `•••` page actions menu, Page `Cover` picker popover, and `IconPicker` popover ALL verified live: `found: true`, rendered inside `[data-radix-popper-content-wrapper]` as direct child of `document.body` (`inPopper: true`, `inBody: true`, `zIndex: "500"`).
- `Settings` modal verified live: `open: true`, `backdropZ: 300`, `modalZ: 301` (strictly above sidebar with backdrop blur), `Escape` closes cleanly (`settingsEscClosed: true`).
- Guardrails preserved: cover height `360px` (`40vh` on 900px viewport), 4 non-erasable core views (`Home | Graph | Library | Meetings`), custom offline sidebar footer intact, invisible sidebar resizer edge, zero AI/auth/cloud items.
- Visually inspected live screenshots (`01-db-card-radix.png`, `02-icon-picker-radix.png`, `03-settings-radix.png`): crisp borders, collision-aware placement, zero clipping or z-index leaks.
- Verification confirmed: `typecheck` 0 errors, `111/111` unit tests, `npm run build` clean, **`176/176` full Playwright E2E** (including 4 new tests in `tests/e2e/radix-parity.spec.ts`), `package:win` into `release/` + `packaged-smoke.mjs` passed, `security:audit` passed, `npm audit --audit-level=high` 0 high/critical.

**Phase 2 APPROVED. Advancing to Phase 3 (Database Engine Upgrade — TanStack Table + `@tanstack/react-virtual` + `dnd-kit`).**


