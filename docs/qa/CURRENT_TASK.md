# CURRENT_TASK.md — Phase 2 (Part 4 — DatabaseView Remaining Popovers): 100% Database Radix Completion

**Phase:** 2 of 4 — DatabaseView Remaining Popovers Slice (builds on verified `6fda10e`).
**Branch rule:** Stay strictly on `main`. Local commit ONLY — NO new branch, NO `git push`.
**Scope rule:** Migrate **ONLY the remaining hand-coded popovers inside `src/renderer/components/DatabaseView.tsx`** (plus any supporting CSS in `src/renderer/styles.css`). Editor popovers (`Editor.tsx`, `IconPicker.tsx`, `Reactions.tsx`, `BlockExtras.tsx`, `BlockMenu`) come in the final Phase 2 slice immediately after this one. Do NOT start Phase 3 yet.

---

## Exact Remaining Popovers in `src/renderer/components/DatabaseView.tsx`

1. **Toolbar Popovers (all → `NotionPopover`):**
   - `+` Add view (`view-menu`)
   - View settings / Conditional color (`color-popover`)
   - Filter (`filter-popover`)
   - Sort (`sort-popover`)
   - Group (`group-popover`)
   - More (`more-popover`)
   - Sub-items (`subitems-popover` — note opened from More menu, so pass `onFocusOutside={(e) => e.preventDefault()}` and anchor to the More button or toolbar!)
   - Dependencies (`dependencies-popover` — same anchor / `onFocusOutside` pattern as Sub-items!)
   - `New ▾` caret menu (`new-caret-menu`)
2. **View Tab Menu + `Display as` Submenu (`view-tab-menu` → `NotionPopover`):**
   - Anchored via virtual anchor `{ getBoundingClientRect }` (or clicked tab ref) so both active-tab click AND right-click on any tab position cleanly and flip at viewport edges.
   - Keep `Rename`, `Display as` submenu, `Lock/Unlock view`, `Duplicate view`, `Copy link to view`, `Open as full page`, and `Delete view` working identically.
3. **Column Header Menu, Card Menu & Row Dependency Popover (all → `NotionPopover`):**
   - Column header `•••` menu (`column-popover`)
   - Board & Gallery card `•••` and right-click menu (`board-card-menu` — portaled to `document.body` so cards near bottom/right edges NEVER clip inside `.board-scroll`!)
   - Row dependency popover (`dependency-popover`)
4. **Cleanup in `DatabaseView.tsx` & `styles.css`:**
   - Remove the manual `document` `pointerdown` / `Escape` dismissal `useEffect` in `DatabaseView.tsx` once Radix owns dismissal for all database popovers! (Remember: `NotionSelect` inside Filter/Sort/Group/Color popovers already stops Escape propagation cleanly.)
   - Ensure `.database-popover` inside `[data-radix-popper-content-wrapper]` uses `position: relative; inset: auto;` where needed so Radix's `transform` placement isn't fought by stale `position: absolute; top: ...; right: 0;`.

---

## Verification for This Slice (Fast Targeted E2E)

1. `npm run typecheck` — 0 errors.
2. `npm test` — all unit tests pass.
3. `npm run build` — clean build.
4. Targeted database E2E (zero `console.error`, zero `pageerror`):
   `PLAYWRIGHT_BROWSERS_PATH="D:/playwright-browsers" npx playwright test tests/e2e/database.spec.ts tests/e2e/table-parity.spec.ts tests/e2e/gallery-parity.spec.ts tests/e2e/bulk-edit.spec.ts tests/e2e/conditional-color.spec.ts tests/e2e/dependencies.spec.ts tests/e2e/notion-parity.spec.ts --workers=1`
5. Commit locally on `main` (NO new branch, NO push) and report the commit SHA + verification summary.
