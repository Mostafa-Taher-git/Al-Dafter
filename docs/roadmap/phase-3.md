# Roadmap Phase 3 — Database and Relations (Part 32)

Goal: turn AL-Dafter's universal object engine into a structured relational knowledge
and database system without duplicating objects or running unsafe dynamic SQL/JS.

## Implemented

- **Schema v3 migration** (`db.rs`): append-only migration from v2 → v3 (`PRAGMA user_version = 3`),
  including `objects_fts` (FTS5 availability verified).
- **Hybrid Tag System** (`store/tags.rs`): global tags, space-specific tags, placement-local
  tags (`placement_tags`), colors, rename, duplicate merge (deduplicated), and usage counts.
- **Reusable Custom Properties** (`store/properties.rs`): 17 property types (`text`,
  `rich_text`, `number`, `currency`, `date`, `date_range`, `checkbox`, `select`, `multi_select`,
  `url`, `email`, `file`, `relation`, `rating`, `formula`, `created_at`, `modified_at`),
  validation, defaults, required checks, and type attachments (`object_type_properties`).
- **Advanced Relations & Rollups** (`store/relations.rs`, `store/rollups.rs`):
  `one_to_one`, `one_to_many`, `many_to_many`, bidirectional backlinks, relation `data_json`,
  cross-workspace links, safe trashed-reference omission without cascading deletes, and
  rollups (`count`, `count_checked`, `count_unchecked`, `percent_checked`, `sum`, `avg`, `min`, `max`, `values`).
- **Safe Deterministic Formula Engine** (`formula.rs`): bounded recursive-descent lexer,
  parser, and AST evaluator supporting arithmetic, logic, comparisons, `prop()`, `rollup()`,
  and built-in string/math functions — zero arbitrary JS/Rust/SQL execution.
- **Database Builder & Multiple Views** (`store/databases.rs`, `DatabaseWorkspace.tsx`):
  local & global databases, multi-source queries (`space`, `type`, `tag`, `all`), structured
  filters/sorts, Table / List / Kanban / Calendar / Timeline / Gallery views, and Linked
  Database Views inside Spaces.
- **Phase 2 UI gaps closed**: folder rename/move/delete controls (`L-007`), Trash browser
  & restore (`L-008`), workspace/space rename & guarded delete, and placement folder/alias editing.

## Daily-use hardening (this pass)

Backend modules that existed but were never wired are now connected and tested:

- **FTS5 search end-to-end** — `objects.rs` syncs `objects_fts` on create, update,
  trash, restore and duplicate; `search_query` + `backlinks_for_object` commands;
  global search modal with `Ctrl+K`, keyboard navigation, snippets and wiki backlinks.
- **Favorites** — `favorite_set` / `favorite_list` commands, star toggles in object
  rows and editor, dedicated Favorites view with count.
- **Revision history** — every edit records the previous state; History tab lists
  revisions with non-destructive Restore; "Save as template" in the same tab.
- **Templates** — `template_*` commands wired; composer "From template" dropdown
  instantiates an independent object into the current space/folder.
- **Dark mode fixed** — pre-paint theme application, `color-scheme` for native
  controls, themed scrollbars/checkboxes, dark variants for all 12 type badges,
  no hardcoded light surfaces, smooth transitions and reduced-motion support.
- **UI polish** — tabbed editor, breadcrumbs, auto-dismissing toasts, word count,
  `Ctrl+S` save, icons throughout, richer object rows with snippets, improved
  empty states and responsive breakpoints.

## Status

| Item | Status | Evidence |
|---|---|---|
| Schema v3 + FTS5 check | DONE | `db::tests::fts5_is_available_in_bundled_sqlite`, `PRAGMA user_version = 3` |
| Hybrid Tags + Merge | DONE | `store::tags::tests`; Schema Studio + `ObjectMetadataPanel` |
| Custom Properties (17 types) | DONE | `store::properties::tests`; validation & editor inputs |
| Relations + Rollups | DONE | `store::relations::tests`, `store::rollups::tests`, `tests/phase3.rs` |
| Safe Formula Engine | DONE | `formula::tests`; live evaluation inside `database_query` |
| Database Builder + 6 Views + Linked Views | DONE | `store::databases::tests`, `src/lib/views.test.ts`, `DatabaseWorkspace.tsx` |
| Phase 2 UI gaps (`L-007`, `L-008`) | DONE | `SpaceView.tsx` folder manage bar, `TrashView.tsx`, `Sidebar.tsx` |
| FTS search + backlinks | DONE | `store/search.rs`, `tests/daily_use.rs`, `GlobalSearch.tsx`, IPC `search_query` |
| Favorites | DONE | `store/favorites.rs`, `tests/daily_use.rs`, star buttons + Favorites view |
| Revisions + templates | DONE | `store/revisions.rs`, `store/templates.rs`, `tests/daily_use.rs`, History tab |
| Dark mode + UI polish | DONE | pre-paint theme, `color-scheme`, full CSS token rewrite, tabbed editor |

## Tests

- `cargo test`: 31 unit + 5 daily-use + 3 DB + 3 Phase 2 + 1 Phase 3 integration = **43 passed**.
- `npm test`: 10 frontend tests passed (3 files).
- `npm run typecheck`: passes.
- `npm run build`: passes.

## Next (Phase 4)

Editor and Content: Tiptap rich editor with Markdown round-trip integrity (POC-001),
source mode, advanced blocks, slash commands, backlinks, templates, and version history.
