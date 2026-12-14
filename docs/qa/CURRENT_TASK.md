# CURRENT_TASK.md - Pass O audit round done (v0.12.1); next: Builder re-verification

> **Status (latest):** Pass O complete. v0.12.0 shipped the owner bug round
> (grip families, embed-any-web, FU1-C database menu, platform-by-runtime).
> The post-release audit (Lead C-audit + Lead-executed B/D items after Builder
> capacity stops; Builder independently verified the sync finding 3/3) fixed a
> kind-change listFormat bug, a 75s first-keystroke freeze on 5,000-block
> pages, and the mobile Layout Editor topbar overlap. `bench:32k` (32,000
> pages / 96,000 blocks) and `bench:16k` all PASS. See `TODO_PASS_O.md` and
> the Pass O verdict in `QA_REPORT.md`. Builder re-verification of the 32k
> numbers and B2 spot checks remains queued for his next capacity.

> **Work on `main` with LOCAL commits only. NO push, NO tag, NO version bump, NO release.**
> (Releases are Lead-only: bump + docs commit, push `main` only, let the
> workflow publish and tag.)
> Read `AGENTS.md` first. Do not regress any locked rule (4 core views, 40vh cover, offline footer, Radix overlays, BlockNote editor, transparent whiteboard, no AI/auth/cloud).
> Report back to the Lead Architect thread `bbf5d9f7-69cb-4f29-b7c0-c32a1e50b553` via `t3_thread_send` when the commits are in and all gates pass.

---

## Scope

### 1. Owner-reported bugs (priority order)
1. **Ghost "Untitled database"** in the sidebar: database created from a template/block leaves an undeletable standalone row. Host-page deletion must remove the database and its rows on BOTH the SQLite and IndexedDB stacks; pre-existing orphans are cleanable from the sidebar menu and normalized on load.
2. **Block side menu (desktop):** `+` and the grip beside any block; the grip opens the Notion action menu.
3. **Clipped dropdowns:** every custom absolute menu must portal through `NotionPopover` (database title/icon menus, board card menu, topbar and sidebar popovers, comment actions).
4. **`blocks:get` VaultError** must never surface as a toast for missing/deleted blocks.
5. **Random early automation errors:** capture, root-cause and fix; never ignore.

### 2. Notion-exact block grip menu (desktop; mobile stays hidden)
- Search actions input, human block-type label, Turn into / Color / Copy link / Duplicate / Move to / Delete / Comment.
- Color flyout: Last used, Text color (Default + 9), Background color (Default + 9).
- Move to flyout: within-page positions and move to another page.
- Footer: Last edited / name · date / N words, M characters.
- Menu must anchor BESIDE the grip (snapshot rect, never the live gutter svg), prefer left only when it cannot cover the sidebar, and highlight the target block while open.
- Submenus are anchored flyout popovers, never inline accordions.
- Callout blocks add Edit icon (emoji + color).
- Omit Ask AI / Suggest edits / Skills.

### 3. Database title menu and selection bar
- Extend the DatabaseView title `•••` menu to the Notion structure (search, Turn into page, Edit icon, Favorites, Lock, Rename, Open as page/new tab/side peek, Copy link, Duplicate, Move to, Trash) while keeping View database / Edit title / Edit icon / Edit layout / Hide title reachable.
- Restyle the table bulk bar as a floating pill above the table: `N selected` | property chips | delete | ⋯ more; bulk apply, delete selected and duplicate selected.

### 4. Text Table block
- Add row multi-select (hover checkbox + header select-all) and the adapted floating pill (`N selected`, typed column chips, delete, duplicate). State stays in `blocks.data_json`; no pages are created; filter/sort/search/Calculate and keyboard navigation keep working.

### 5. Quality gates
- Fix mobile IME/viewport regressions, CRDT conflict scenarios and never-before-tested edges (documented in `docs/qa/QA_REPORT.md`).
- `npm run typecheck`, `npm test`, `npm run build`, full Playwright E2E `--workers=1` (Node 24), `npm run security:audit`, `npm audit --audit-level=high`.
- Android debug APK builds for the Pixel 5 smoke; no lint claim (no lint script exists).
