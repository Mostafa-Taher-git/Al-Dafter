# CURRENT_TASK.md — Phase 2 (Part 2 / Completion): Finish Remaining Radix UI Migrations

**Phase:** 2 of 4 — Completion Slice (builds directly on verified checkpoint `b624980`, which completed `RadixUI.tsx`, `ConfirmDialog`, `MovePageDialog`, `SearchDialog`, `ShareDialog`, `SettingsView`, `Sidebar` nav tooltips, `LayoutEditor` menus, `HomeView`, `GraphView`, `SidebarPageMenu`, and `PageAppearanceMenu` with 172/172 E2E passing).
**Branch rule:** Stay strictly on `main`. Local commit ONLY — NO new branch, NO `git push`.
**Scope rule:** Finish 100% of the remaining Radix UI migrations below so zero hand-coded popovers/menus/dialogs remain (except toasts in `AppBanners.tsx` and caret-tracking `SlashMenu`/`MentionMenu` which Phase 4 replaces). Do NOT start Phase 3 (TanStack/dnd-kit) or Phase 4 (BlockNote) yet.

---

## Remaining Surfaces to Migrate to `RadixUI.tsx` (`NotionDialog` / `NotionPopover` / `NotionDropdownMenu`)

### 1. App Center Peek, Topbar & Sidebar Menus
- **`src/renderer/App.tsx`**: Center Peek (`peek?.mode === 'center'`) → `NotionDialog` (keep Side Peek docked non-modal; preserve `.center-peek-backdrop`, `.page-peek.center-peek`, modal-over-sidebar pointer blocking, and Escape dismissal).
- **`src/renderer/components/Topbar.tsx`**: `Private` popover (`private-popover`) and `•••` Page actions menu (`more-popover`) → `NotionPopover` (keep search input inside `more-popover` focusable & typeable, remove manual `pointerdown` / `Escape` listeners).
- **`src/renderer/components/Sidebar.tsx`**: Notebook/workspace menu (`sidebar-notebook-menu`), Help & shortcuts menu (`sidebar-help-menu`), Quick actions menu (`sidebar-quick-menu`), AND Inbox popover (`inbox-popover`) → `NotionPopover` (verify Inbox popover works cleanly in expanded, collapsed/peek, narrow, and RTL states; remove manual `pointerdown` / `Escape` / focus boilerplate).

### 2. Database Popovers, Menus & Cell Pickers
- **`src/renderer/components/DatabaseView.tsx`**:
  - Toolbar popovers: `view-menu`, `color-popover`, `filter-popover`, `sort-popover`, `group-popover`, `more-popover`, `subitems-popover`, `dependencies-popover`, `new-caret-menu` → `NotionPopover`.
  - Title & tab menus: `database-title-menu`, `database-icon-popover`, `view-tab-menu` + `Display as` submenu (supporting active-tab click AND right-click via virtual anchor or trigger) → `NotionPopover` / `NotionDropdownMenu`.
  - Column, card & row menus: `column-popover`, `board-card-menu` (Board & Gallery `•••` and right-click), `dependency-popover` → `NotionPopover` (portaled to `document.body`, collision-flipping near bottom/right edges!).
  - Remove the huge manual document `pointerdown` + `Escape` effect that Radix replaces (keeping Escape safe when nested `NotionSelect` or `ConfirmDialog` is open!).
- **`src/renderer/components/database-filters.tsx`**: `PropertyEditor` → `NotionPopover` with virtual anchor (`ConfirmDialog` for `Delete property` MUST keep working cleanly!).
- **`src/renderer/components/database-cells.tsx`**: `StatusSelectCell` (`status-select-popover`) & `DateCell` (`date-cell-popover`) → `NotionPopover` (remove manual `createPortal` + manual `getBoundingClientRect` + `pointerdown` boilerplate).

### 3. Editor, Cover, Icon, Media & Block Action Menus
- **`src/renderer/components/Editor.tsx`**:
  - `linkDialog` (`link-dialog`) & `imageLightbox` (`image-lightbox`) → `NotionDialog`.
  - Cover picker (`cover-menu`) → `NotionPopover` (all 47 authentic covers & tabs preserved; 40vh cover height locked).
  - Backlinks popover (`backlinks-popover`), `Templates` & `•••` empty-page menus → `NotionPopover`.
  - Floating format toolbar submenus (`format-type-menu`, `color-panel`, `reaction-picker`) → `NotionPopover` with `onOpenAutoFocus={(e) => e.preventDefault()}` so opening them NEVER clears the user's text selection!
- **`src/renderer/components/IconPicker.tsx`**: Main icon picker (`icon-picker`) + hand-button skin-tone popover (`icon-picker-skin-popover`) → `NotionPopover`.
- **`src/renderer/components/Reactions.tsx`**: Reaction picker (`reaction-picker`) → `NotionPopover`.
- **`src/renderer/components/BlockExtras.tsx`**: `image-block-menu` → `NotionPopover` / `NotionDropdownMenu`.
- **`src/renderer/components/editor-shared.tsx`**: `BlockMenu` (`⋮⋮` action menu + `Turn into` and `Color` submenus) → `NotionPopover` (keep `Search actions…` auto-focus, `265px` width, last-edited meta & counts intact; leave caret-tracking `SlashMenu`/`MentionMenu` untouched since Phase 4 replaces the editor with BlockNote).

---

## Verification & Acceptance Criteria

1. `npm run typecheck` — 0 errors.
2. `npm test` — all unit tests pass.
3. `npm run build` — clean build.
4. Add E2E assertions in `tests/e2e/notion-parity.spec.ts` (or `tests/e2e/radix-parity.spec.ts`) verifying that representative surfaces across **all groups** (Sidebar footer/Inbox, Topbar `•••`, Database toolbar/card/cell popovers, Editor Cover/IconPicker/Backlinks, Center Peek, ConfirmDialog, Sidebar nav Tooltips) mount inside `[data-radix-popper-content-wrapper]` or Radix Dialog portals on `document.body`, flip on viewport collision, dismiss cleanly on Escape, and emit **0 `console.error` / 0 `pageerror`**.
5. Full E2E suite passes: `PLAYWRIGHT_BROWSERS_PATH="D:/playwright-browsers" npm run test:e2e -- --workers=1`.
6. `npm run package:win -- --publish never` into `release/` + `node scripts/packaged-smoke.mjs` passes.
7. `npm run security:audit` passes + `npm audit --audit-level=high` reports 0 high/critical.
8. Commit locally on `main` (NO new branch, NO push) and report the commit SHA + verification results.
