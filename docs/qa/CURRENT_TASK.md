# CURRENT_TASK.md — Phase 2 (Part 4 — DatabaseView Remaining Popovers): 100% Database Radix Completion

**Context Reset Note:** Starting a fresh provider session (`freshContext: true`) so you have full working context and maximum speed. Everything done so far is cleanly committed on `main` (current HEAD: `8f724de`).
**Lead Architect / QA Thread ID:** `bbf5d9f7-69cb-4f29-b7c0-c32a1e50b553` — once you finish, verify, and commit locally, you may also send a short completion ping directly to `bbf5d9f7-69cb-4f29-b7c0-c32a1e50b553` via `t3_thread_send`!

**Branch rule:** Stay strictly on `main`. Local commit ONLY — NO new branch, NO `git push`.
**Guardrails:** Read `AGENTS.md` (zero AI, zero auth/accounts, zero cloud backend, preserve 4 non-erasable core views `Home | Graph | Library | Meetings`, keep cover height locked at `clamp(320px, 40vh, 380px)`, keep transparent logo, keep fluid width + Full width toggle, keep custom offline sidebar footer, keep transparent resizable whiteboard).

---

## What Is Already Completed & Committed on `main` (Do NOT redo)
- **Phase 1 (`53be4ea`, `bcb9f45`):** Live Notion CSS tokens, Light-mode popovers fixed, 47 authentic offline Notion covers wired, real `LayoutEditor.tsx` with section inspectors & live row preview, embedded DB alignment, `release/` unlocked & clean.
- **Phase 2 (`b624980`, `c8d10e7`, `6fda10e`, `8f724de`):**
  - Shared Radix primitives in `src/renderer/components/RadixUI.tsx` (`NotionDialog`, `NotionAlertDialog`, `NotionPopover`, `NotionDropdownMenu`, `NotionTooltip`, `useRovingMenuFocus`) + z-index scale in `src/renderer/styles.css`.
  - Already migrated & verified green: `ConfirmDialog`, `MovePageDialog`, `SearchDialog`, `ShareDialog`, `SettingsView`, `Center Peek`, `Sidebar` nav tooltips + footer menus + Inbox, `Topbar` Private/`•••`, `SidebarPageMenu`, `PageAppearanceMenu`, `LayoutEditor` menus, `HomeView`, `GraphView`, `database-cells.tsx` (`StatusSelect`, `DateCell`), `database-filters.tsx` (`PropertyEditor`), and `DatabaseView.tsx` title `•••`, icon picker, and `New ▾` caret menu.

---

## Exact Scope of THIS Run: Remaining Popovers in `src/renderer/components/DatabaseView.tsx`

Migrate **ONLY** the remaining hand-coded popovers inside `src/renderer/components/DatabaseView.tsx` (plus any supporting CSS in `src/renderer/styles.css`) to `NotionPopover` from `src/renderer/components/RadixUI.tsx`. Editor popovers (`Editor.tsx`, `IconPicker.tsx`, `Reactions.tsx`, `BlockExtras.tsx`, `BlockMenu`) come in the next slice. Do NOT start Phase 3 yet.

1. **Toolbar Popovers (all → `NotionPopover`):**
   - `+` Add view (`view-menu`)
   - View settings / Conditional color (`color-popover`)
   - Filter (`filter-popover`)
   - Sort (`sort-popover`)
   - Group (`group-popover`)
   - More (`more-popover`)
   - Sub-items (`subitems-popover` — opened from More menu; anchor to More button ref and pass `onFocusOutside={(e) => e.preventDefault()}` so Radix does not auto-dismiss when More closes!)
   - Dependencies (`dependencies-popover` — same anchor / `onFocusOutside` pattern as Sub-items!)
2. **View Tab Menu + `Display as` Submenu (`view-tab-menu` → `NotionPopover`):**
   - Anchor via virtual anchor `{ getBoundingClientRect }` (or clicked tab element ref) so BOTH active-tab click AND right-click on any tab position cleanly and flip at viewport edges.
   - Preserve `Rename`, `Display as` submenu, `Lock/Unlock view`, `Duplicate view`, `Copy link to view`, `Open as full page`, and `Delete view`.
3. **Column Header Menu, Card Menu & Row Dependency Popover (all → `NotionPopover`):**
   - Column header `•••` menu (`column-popover`)
   - Board & Gallery card `•••` and right-click menu (`board-card-menu` — portaled to `document.body` so cards near bottom/right edges flip cleanly instead of clipping inside `.board-scroll`!)
   - Row dependency popover (`dependency-popover`)
4. **Cleanup in `DatabaseView.tsx` & `styles.css`:**
   - Remove the manual `document` `pointerdown`/`Escape` dismissal `useEffect` in `DatabaseView.tsx` once Radix owns dismissal for every database popover (verify nested `NotionSelect` and `ConfirmDialog` keep working cleanly!).
   - Ensure `.database-popover` inside `[data-radix-popper-content-wrapper]` uses `position: relative; inset: auto;` where needed so Radix's `transform` placement isn't fought by stale `position: absolute; top: ...; right: 0;`.

---

## Verification for This Slice (Fast Targeted E2E)

1. `npm run typecheck` — 0 errors.
2. `npm test` — all unit tests pass.
3. `npm run build` — clean build.
4. Targeted database E2E (zero `console.error`, zero `pageerror`):
   `PLAYWRIGHT_BROWSERS_PATH="D:/playwright-browsers" npx playwright test tests/e2e/database.spec.ts tests/e2e/table-parity.spec.ts tests/e2e/gallery-parity.spec.ts tests/e2e/bulk-edit.spec.ts tests/e2e/conditional-color.spec.ts tests/e2e/dependencies.spec.ts tests/e2e/notion-parity.spec.ts --workers=1`
5. Commit locally on `main` (NO new branch, NO push), and report the commit SHA + verification summary (and ping Lead Architect thread `bbf5d9f7-69cb-4f29-b7c0-c32a1e50b553` if desired).
