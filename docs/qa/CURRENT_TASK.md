# CURRENT_TASK.md — Phase 2 (Part 3 — Database Radix Slice): DatabaseView, PropertyEditor & Cell Pickers

**Phase:** 2 of 4 — Database Radix Slice (builds directly on verified commits `b624980` and `c8d10e7`).
**Branch rule:** Stay strictly on `main`. Local commit ONLY — NO new branch, NO `git push`.
**Scope rule:** Migrate **ONLY the 3 database component files** below to `RadixUI.tsx` (`NotionPopover` / `NotionDropdownMenu`). Editor popovers (`Editor.tsx`, `IconPicker.tsx`, `Reactions.tsx`, `BlockExtras.tsx`, `BlockMenu`) come immediately in the next slice. Do NOT start Phase 3 (TanStack/dnd-kit) yet.

---

## Exact Files & Surfaces in This Slice (3 Files)

1. **`src/renderer/components/database-cells.tsx`**:
   - `StatusSelectCell` (`status-select-popover`) → `NotionPopover` (remove manual `createPortal`, manual `getBoundingClientRect` positioning, and manual `pointerdown`/`Escape` listeners; preserve option selection, option creation, and pill styling).
   - `DateCell` (`date-cell-popover`) → `NotionPopover` (remove manual `createPortal`, positioning, and click-away boilerplate; preserve date editing & clearing).

2. **`src/renderer/components/database-filters.tsx`**:
   - `PropertyEditor` (`property-editor`) → `NotionPopover` with virtual anchor `{ getBoundingClientRect }` (remove manual `createPortal` + clamping; ensure opening `ConfirmDialog` for `Delete property` does NOT prematurely dismiss `PropertyEditor` or lose `propertyDraft`!).

3. **`src/renderer/components/DatabaseView.tsx`**:
   - Toolbar popovers (`view-menu`, `color-popover`, `filter-popover`, `sort-popover`, `group-popover`, `more-popover`, `subitems-popover`, `dependencies-popover`, `new-caret-menu`) → `NotionPopover` (portaled to `document.body`, viewport collision flipping, clean Light/Dark tokens).
   - Title & icon menus (`database-title-menu`, `database-icon-popover`) → `NotionPopover`.
   - View tab menu (`view-tab-menu`) + `Display as` submenu (`view-tab-submenu`) → `NotionPopover` (supporting active-tab click AND right-click via virtual anchor or trigger; keep `Rename`, `Display as`, `Lock/Unlock`, `Duplicate`, `Copy link`, `Open as full page`, `Delete` working identically).
   - Column header `•••` menu (`column-popover`), Board/Gallery card `•••` & right-click menu (`board-card-menu`), Row dependency popover (`dependency-popover`) → `NotionPopover` (portaled so cards near bottom/right edges flip cleanly instead of clipping inside `.board-scroll`).
   - Remove the redundant manual `document` `pointerdown`/`Escape` effect once Radix owns dismissal (ensure nested `NotionSelect` and `ConfirmDialog` still work cleanly!).

---

## Verification for This Slice (Fast Targeted E2E — Full E2E Runs After Final Editor Slice)

1. `npm run typecheck` — 0 errors.
2. `npm test` — all unit tests pass.
3. `npm run build` — clean build.
4. Run targeted database E2E specs (zero `console.error`, zero `pageerror`):
   `PLAYWRIGHT_BROWSERS_PATH="D:/playwright-browsers" npx playwright test tests/e2e/database.spec.ts tests/e2e/table-parity.spec.ts tests/e2e/gallery-parity.spec.ts tests/e2e/bulk-edit.spec.ts tests/e2e/conditional-color.spec.ts tests/e2e/dependencies.spec.ts tests/e2e/notion-parity.spec.ts --workers=1`
5. Commit locally on `main` (NO new branch, NO push) and report the commit SHA + verification summary.
