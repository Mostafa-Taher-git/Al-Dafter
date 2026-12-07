# CURRENT_TASK.md — Phase 2: Complete Radix UI Migration

**Phase:** 2 of 4 (STRICTLY scoped to Phase 2 — do NOT start Phase 3 TanStack Table/dnd-kit or Phase 4 BlockNote yet)
**Branch rule:** Stay strictly on the current branch (`main`). Local commit ONLY — do NOT create a new branch and do NOT `git push`.
**Guardrails:** Follow `AGENTS.md` strictly (zero AI, zero auth/accounts, zero cloud backend, preserve 4 non-erasable core views `Home | Graph | Library | Meetings`, keep cover height locked at `clamp(320px, 40vh, 380px)`, keep transparent logo, keep fluid width + Full width toggle, keep custom offline sidebar footer, keep transparent resizable whiteboard, preserve RTL `html[dir='rtl']` mirroring, zero native `<select>` elements).

---

## Phase 2 Goal

Replace **every remaining hand-coded popover, dropdown menu, context menu, dialog/modal, alert dialog, and CSS-hack tooltip** across the renderer with real **Radix UI** primitives (`portaled to document.body`, proper z-index layering, collision-aware flipping/shifting, full keyboard navigation, focus trapping/restoration, Escape ownership, and clean Light/Dark theme tokens `--menu-bg` / `--menu-shadow`).

No fake wrappers or leftover hand-rolled positioning/click-away listeners where Radix owns dismissal & positioning!

---

## 1. Install Official Radix UI Primitives

Install these `@radix-ui/*` packages in `package.json` (`dependencies`):
- `@radix-ui/react-popover`
- `@radix-ui/react-dropdown-menu`
- `@radix-ui/react-dialog`
- `@radix-ui/react-alert-dialog`
- `@radix-ui/react-tooltip`
- (`@radix-ui/react-select` is already installed and powering `NotionSelect.tsx`.)

Run `npm audit --audit-level=high` after installing to verify zero high/critical vulnerabilities.

---

## 2. Create Shared Radix UI Shell Primitives & Z-Index Discipline

Create a clean shared primitives module (e.g. `src/renderer/components/RadixUI.tsx` or `src/renderer/components/ui/`):
- **`NotionDialog`**: Wraps `@radix-ui/react-dialog` (`Root`, `Portal`, `Overlay`, `Content`, `Title`, `Description`, `Close`) with proper backdrop click-away, Escape handling, focus trap, and accessible `role="dialog"` / `aria-modal="true"`.
- **`NotionAlertDialog`**: Wraps `@radix-ui/react-alert-dialog` for destructive confirmations (`role="alertdialog"`).
- **`NotionPopover`**: Wraps `@radix-ui/react-popover` (`Root`, `Trigger`, `Anchor`, `Portal`, `Content` with `collisionPadding={8}`, `sideOffset={4}`, `avoidCollisions`). Supports both trigger-bound and virtual/element-anchored positioning (`Popover.Anchor` with `{ getBoundingClientRect }` virtualRef for right-click / cursor-anchored popovers!).
- **`NotionDropdownMenu`**: Wraps `@radix-ui/react-dropdown-menu` (`Root`, `Trigger`, `Portal`, `Content`, `Item`, `Sub`, `SubTrigger`, `SubContent`, `Separator`) with full arrow-key navigation, typeahead, collision flipping, and `role="menu"` / `role="menuitem"`.
- **`NotionTooltip`**: Wraps `@radix-ui/react-tooltip` (`Provider` at app root with `delayDuration={300}`, `Root`, `Trigger`, `Portal`, `Content` with `collisionPadding={8}`).

### Strict Z-Index Scale (`src/renderer/styles.css`)
Establish explicit CSS custom properties so overlays NEVER fight or slip behind sidebars/modals:
- Sidebar / sticky headers: `< 100`
- Modals & Center Peek (`Dialog.Overlay` / `Dialog.Content`): `300`
- Full-page `LayoutEditor`: `310`
- Destructive `ConfirmDialog` (`AlertDialog`): `400` (must sit above `Settings`, `PropertyEditor`, `LayoutEditor`, and `Center Peek`)
- Portaled Popovers & Menus (`Popover.Content`, `DropdownMenu.Content`, `NotionSelect`): `500–600` (must sit above modals & `LayoutEditor` when opened inside them!)
- Portaled Tooltips (`Tooltip.Content`): `650`
- Toasts (`AppBanners.tsx`): `700`

Every Radix modal backdrop MUST keep modals strictly above the sidebar, sidebar resizer, and sidebar footer (with pointer events disabled on background chrome while open).

---

## 3. Complete Surface-by-Surface Migration Checklist

Migrate EVERY remaining hand-coded overlay in `src/renderer/components/`:

### A. Modals & Alert Dialogs
1. **`ConfirmDialog.tsx`** → `AlertDialog` (`@radix-ui/react-alert-dialog`), preserving `.confirm-dialog-backdrop`, `.confirm-dialog`, `role="alertdialog"`, `aria-label={title}`.
2. **`MovePageDialog.tsx`** → `Dialog` (`@radix-ui/react-dialog`), removing manual Tab focus-trap & Escape listeners, preserving `.move-page-dialog`, `role="dialog"`, `aria-labelledby="move-page-title"`.
3. **`Overlays.tsx`** (`SearchDialog` and `ShareDialog`) → `Dialog` (`@radix-ui/react-dialog`), preserving `.search-dialog`, `.share-dialog`, `aria-label="Search workspace"` / `"Local export and help"`.
4. **`SettingsView.tsx`** → `Dialog` (`@radix-ui/react-dialog`), preserving `.settings-modal`, `aria-labelledby="settings-dialog-title"`.
5. **`Editor.tsx`** (`linkDialog` and `imageLightbox`) → `Dialog` / `Popover`, preserving `.link-dialog`, `.image-lightbox`, `aria-label="Add link"` / `"Full-screen preview"`.
6. **`App.tsx`** (`peek?.mode === 'center'`) → `Dialog` (`@radix-ui/react-dialog`) for Center Peek modal backdrop/focus/Escape (keep Side Peek docked non-modal as before!).

### B. Sidebar & Topbar Popovers / Menus
7. **`Sidebar.tsx`**:
   - Workspace / Notebook footer menu (`sidebar-notebook-menu`), Help & shortcuts menu (`sidebar-help-menu`), Quick actions menu (`sidebar-quick-menu`) → Radix `DropdownMenu` or `Popover` (portaled to `document.body`, collision-aware, never clipped by the 44px footer or narrow/collapsed sidebar!).
   - Inbox popover (`inbox-popover`) → Radix `Popover` anchored to the Inbox button (works cleanly in expanded, collapsed/peek, RTL, and narrow viewports!).
   - Remove the manual `pointerdown` / `Escape` / arrow-key focus handlers that Radix replaces.
8. **`SidebarPageMenu.tsx`** → Radix `Popover` / `DropdownMenu` with virtual anchor (replaces manual `createPortal` + `clamp` + `pointerdown` + `Escape`).
9. **`Topbar.tsx`**:
   - `Private` popover (`private-popover`) → Radix `Popover`.
   - `•••` Page actions menu (`more-popover`) → Radix `Popover` / `DropdownMenu` (keeps search box inside menu working smoothly without Radix stealing typing focus!).
10. **`PageAppearanceMenu.tsx`** → Radix `Popover` (portaled, collision-aware, replaces manual `createPortal` + `pointerdown` + `Escape`).

### C. Layout Editor & Home / Graph Popovers
11. **`LayoutEditor.tsx`**:
    - `Apply` options dropdown (`layout-apply-menu`), `+` Add module menu (`layout-add-menu`), `+ Add to panel` menu (`layout-panel-menu`) → Radix `DropdownMenu` / `Popover` (ensure Escape inside any submenu closes ONLY that menu, never the whole `LayoutEditor`!).
12. **`HomeView.tsx`** (`home-customize-panel`) → Radix `Popover`.
13. **`GraphView.tsx`** (`graph-settings`) → Radix `Popover`.

### D. Database Popovers, Menus & Cell Pickers (`DatabaseView.tsx`, `database-filters.tsx`, `database-cells.tsx`)
14. **`DatabaseView.tsx`**:
    - Toolbar popovers: Add view (`view-menu`), View settings (`color-popover`), Filter (`filter-popover`), Sort (`sort-popover`), Group (`group-popover`), More (`more-popover`), Sub-items (`subitems-popover`), Dependencies (`dependencies-popover`), `New ▾` caret menu (`new-caret-menu`) → Radix `Popover` / `DropdownMenu` (all portaled to `document.body`, collision-aware, zero clipping inside `.board-scroll` or narrow windows!).
    - Database title `•••` menu (`database-title-menu`) & Database icon picker (`database-icon-popover`) → Radix `DropdownMenu` / `Popover`.
    - View tab menu (`view-tab-menu`) + `Display as` submenu (`view-tab-submenu`) → Radix `DropdownMenu` (with `DropdownMenu.Sub` for `Display as`!) supporting both clicking active tab and right-clicking any tab!
    - Column header `•••` menu (`column-popover`), Board/Gallery card `•••` & right-click menu (`board-card-menu`), Row dependency popover (`dependency-popover`) → Radix `Popover` / `DropdownMenu` (portaled so cards near bottom/right edges flip cleanly instead of clipping!).
15. **`database-filters.tsx`** (`PropertyEditor`) → Radix `Popover` (portaled & collision-aware; ensure opening `ConfirmDialog` for `Delete property` does NOT break!).
16. **`database-cells.tsx`**:
    - `StatusSelectCell` (`status-select-popover`) & `DateCell` (`date-cell-popover`) → Radix `Popover` (replaces manual `createPortal` + `getBoundingClientRect` + `pointerdown` boilerplate; keeps option creation & date editing smooth!).

### E. Editor, Cover, Icon & Media Popovers (`Editor.tsx`, `IconPicker.tsx`, `Reactions.tsx`, `BlockExtras.tsx`, `editor-shared.tsx`)
17. **`Editor.tsx`**:
    - Cover picker (`cover-menu`) → Radix `Popover` (portaled, collision-aware, all 47 authentic covers + tabs intact!).
    - Backlinks popover (`backlinks-popover`) → Radix `Popover`.
    - Text selection toolbar sub-menus (`format-type-menu`, `color-panel`, `reaction-picker`) → Radix `Popover` (ensure `onOpenAutoFocus={(e) => e.preventDefault()}` so opening them NEVER destroys the user's text selection!).
    - Empty page `Templates` & `•••` (`get-started-menu`) → Radix `Popover` / `DropdownMenu`.
18. **`IconPicker.tsx`** → Radix `Popover` (main picker + hand-button skin-tone popover both portaled & collision-aware!).
19. **`Reactions.tsx`** → Radix `Popover` (portaled & collision-aware).
20. **`BlockExtras.tsx`** (`image-block-menu`) → Radix `DropdownMenu`.
21. **`editor-shared.tsx` / `BlockEditor.tsx`**:
    - `BlockMenu` (action menu on `⋮⋮` handle click, including `Turn into` and `Color` submenus) → Radix `Popover` (keeping `Search actions…` auto-focus, `265px` width, submenus, and last-edited meta intact!).
    - Keep `SlashMenu` / `MentionMenu` caret-positioned cleanly without stealing typing focus (note Phase 4 replaces the editor with BlockNote).

### F. Tooltips (`@radix-ui/react-tooltip`)
22. Wrap the app root in `<Tooltip.Provider delayDuration={300}>`.
23. Replace the CSS `data-tooltip::after` pseudo-element hack on the 4 core sidebar nav buttons (`Home`, `Graph`, `Library`, `Meetings`) in `Sidebar.tsx` (and remove dead `.sidebar-nav > button[data-tooltip]::after` rules from `styles.css`) with real portaled `<NotionTooltip>` components. Also apply `<NotionTooltip>` to key icon-only toolbar/topbar/sidebar header buttons where helpful (preserving `title`/`aria-label` so existing accessible selectors never break!).

---

## 4. Cleanliness & Dead-Code Removal (Phase 2 Scope)

- Delete obsolete manual portal/positioning/outside-click/focus-trap code from migrated components (every migrated component should rely on Radix's built-in collision positioning, portal, focus trap, and Escape handling).
- Verify **0 native `<select>` elements** remain anywhere in `src/renderer/`.
- Verify **0 remaining hand-coded `.modal-backdrop` / manual `createPortal` menus** (except toasts in `AppBanners.tsx` and caret-tracking `SlashMenu`/`MentionMenu` which are replaced in Phase 4).

---

## 5. Verification & Acceptance Criteria (Must All Pass Before Reporting Done)

1. `npm run typecheck` — 0 errors.
2. `npm test` — all unit tests pass (add unit tests covering Radix primitives / zero native `<select>` / z-index discipline if appropriate).
3. `npm run build` — clean main/preload/renderer/OTA/MCP builds.
4. Full E2E suite passes with **zero `console.error` and zero `pageerror`**:
   `PLAYWRIGHT_BROWSERS_PATH="D:/playwright-browsers" npm run test:e2e -- --workers=1`
   - Add/update E2E assertions verifying Radix portaling (`[data-radix-popper-content-wrapper]` / Radix portal roots on `document.body`), collision flipping near viewport edges, keyboard navigation (ArrowDown/Enter/Escape), modal-over-sidebar layering (`ConfirmDialog`, `SettingsView`, `MovePageDialog`, `SearchDialog`, `Center Peek`), and portaled Tooltip rendering on `Home | Graph | Library | Meetings`.
5. `npm run package:win -- --publish never` into `release/` + `node scripts/packaged-smoke.mjs` passes.
6. `npm run security:audit` passes + `npm audit --audit-level=high` reports 0 high/critical.
7. Commit all Phase 2 changes cleanly on `main` (local commit ONLY — do NOT push, do NOT create a branch).
8. Report back with commit SHA, exact list of migrated surfaces, and full verification outputs.
