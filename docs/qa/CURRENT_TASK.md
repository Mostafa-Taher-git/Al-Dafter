# CURRENT_TASK.md — Phase 2 (FINAL Slice — Editor Radix Migration & Full Phase 2 Verification)

**Context Reset Note:** Fresh provider session (`freshContext: true`) on `main` (current HEAD: `6151a9b`).
**Lead Architect / QA Thread ID:** `bbf5d9f7-69cb-4f29-b7c0-c32a1e50b553` — once done, ping this thread directly via `t3_thread_send` with the commit SHA and verification summary!
**Branch rule:** Stay strictly on `main`. Local commit ONLY — NO new branch, NO `git push`.
**Guardrails:** Follow `AGENTS.md` strictly (zero AI, zero auth/accounts, zero cloud backend, preserve 4 non-erasable core views `Home | Graph | Library | Meetings`, keep cover height locked at `clamp(320px, 40vh, 380px)`, keep transparent logo, keep fluid width + Full width toggle, keep custom offline sidebar footer, keep transparent resizable whiteboard, zero native `<select>` elements). Do NOT start Phase 3 (TanStack/dnd-kit) or Phase 4 (BlockNote) yet.

---

## Already Completed in Phase 2 (`b624980`, `c8d10e7`, `6fda10e`, `8f724de`, `6151a9b`)
- Shared Radix primitives in `src/renderer/components/RadixUI.tsx` (`NotionDialog`, `NotionAlertDialog`, `NotionPopover`, `NotionDropdownMenu`, `NotionTooltip`, `useRovingMenuFocus`) + z-index scale in `src/renderer/styles.css`.
- 100% of Modals/AlertDialogs (`ConfirmDialog`, `MovePageDialog`, `SearchDialog`, `ShareDialog`, `SettingsView`, `Center Peek`), Tooltips (`Home`, `Graph`, `Library`, `Meetings`), `Sidebar` (footer menus + Inbox + `SidebarPageMenu`), `Topbar`, `PageAppearanceMenu`, `LayoutEditor` menus, `HomeView`, `GraphView`, and 100% of `DatabaseView`, `database-filters`, and `database-cells` are migrated & verified green.

---

## Exact Scope of THIS Final Phase 2 Slice (5 Files + CSS + E2E)

Migrate the final remaining hand-coded overlays in the Editor family to `RadixUI.tsx`:

1. **`src/renderer/components/Editor.tsx`**:
   - **`linkDialog` (`link-dialog`) & `imageLightbox` (`image-lightbox`)** → `NotionDialog` (portaled modal dialog, Escape & backdrop dismissal).
   - **Cover picker (`cover-menu`)** → `NotionPopover` (portaled to `document.body`, viewport collision-aware, all 47 authentic covers & Gallery/Upload/Link/Unsplash tabs preserved; remove the manual `coverMenu` document `pointerdown`/`Escape` effect; keep cover banner height locked at `clamp(320px, 40vh, 380px)`!).
   - **Backlinks popover (`backlinks-popover`)** → `NotionPopover`.
   - **Empty page `Templates` & `•••` (`get-started-menu`)** → `NotionPopover`.
   - **Floating text selection toolbar submenus (`format-type-menu`, `color-panel`, `reaction-picker`)** → `NotionPopover` with `onOpenAutoFocus={(event) => event.preventDefault()}` and `onCloseAutoFocus={(event) => event.preventDefault()}` so opening/closing them **NEVER clears the user's text selection**!
2. **`src/renderer/components/IconPicker.tsx`**:
   - Main icon picker (`icon-picker`) → `NotionPopover` (portaled, collision-aware, Emojis/Icons/Upload tabs & search intact).
   - Hand-button skin-tone popover (`icon-picker-skin-popover`) → `NotionPopover` (portaled cleanly above `icon-picker`).
   - Remove redundant manual `pointerdown`/`Escape` dismissal code.
3. **`src/renderer/components/Reactions.tsx`**:
   - Reaction picker (`reaction-picker`) → `NotionPopover` (keep `onOpenAutoFocus={(e) => e.preventDefault()}` when triggered from selection toolbar!).
4. **`src/renderer/components/BlockExtras.tsx`**:
   - Image action menu (`image-block-menu`) → `NotionPopover`.
5. **`src/renderer/components/editor-shared.tsx`** (and `BlockEditor.tsx` if needed):
   - **`BlockMenu` (`⋮⋮` action menu, including `Turn into` and `Color` submenus)** → `NotionPopover` with virtual anchor (keep `Search actions…` auto-focus, `265px` width, last-edited meta + word/char counts, and `Turn into`/`Color` submenus working smoothly!).
   - **Leave caret-tracking `SlashMenu` / `MentionMenu` untouched** (Phase 4 replaces the editor with BlockNote; do not risk breaking typing focus).
6. **CSS cleanup (`src/renderer/styles.css`):**
   - Ensure migrated popovers inside `[data-radix-popper-content-wrapper]` don't conflict with old `position: absolute; top: ...; left: ...;` rules.
   - Verify Light & Dark mode tokens (`--menu-bg`, `--menu-shadow`) apply cleanly on every migrated popover/dialog.

---

## Final Phase 2 Verification & Acceptance Criteria (Full Gate!)

1. Add a focused E2E test (e.g. in `tests/e2e/notion-parity.spec.ts` or `tests/e2e/radix-parity.spec.ts`) verifying **zero `console.error` / zero `pageerror`** and confirming real Radix portaling (`[data-radix-popper-content-wrapper]` / Radix Dialog portals on `document.body`), collision awareness, and Escape dismissal across representative surfaces from **every family**:
   - Sidebar nav Tooltip + Inbox / footer menu
   - Topbar `•••` menu
   - Database toolbar popover + card menu + status cell picker
   - Editor Cover picker + Icon picker + Block action menu
   - Modal-over-sidebar layering (`SettingsView` / `ConfirmDialog` / `Center Peek`)
2. `npm run typecheck` — 0 errors.
3. `npm test` — all unit tests pass.
4. `npm run build` — clean build.
5. **Full E2E suite** (`PLAYWRIGHT_BROWSERS_PATH="D:/playwright-browsers" npx -y node@24 ./node_modules/@playwright/test/cli.js test --workers=1`) — 100% pass, 0 `console.error`, 0 `pageerror`.
6. `npm run package:win -- --publish never` into `release/` + `node scripts/packaged-smoke.mjs` passes.
7. `npm run security:audit` passes + `npm audit --audit-level=high` reports 0 high/critical.
8. Commit locally on `main` (NO new branch, NO push) and ping Lead Architect thread `bbf5d9f7-69cb-4f29-b7c0-c32a1e50b553` with the commit SHA and full verification summary.
