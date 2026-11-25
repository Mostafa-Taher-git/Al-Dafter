# Roadmap Phase 2 — Universal Object and Workspace Engine (Part 32)

Goal: a usable local object/workspace engine — create workspaces, spaces, nested
folders and typed objects, and place one object in several locations without
duplicating it.

## Implemented

- Schema v2 migration (append-only, `PRAGMA user_version`, WAL, FK on).
- Workspaces (WS-001): create / list / update / soft delete.
- Spaces (WS-002): create / list / update / guarded delete; first-run seed
  `Personal → Inbox`.
- Folders (WS-003): nested hierarchy, cycle-safe move, guarded delete.
- Universal objects (OBJ-001): UUIDv4 identity, Markdown content, title, lifecycle.
- Object type registry: 12 built-in types + custom type creation (OBJ-004 backend).
- Placements (OBJ-002): one home + unlimited linked, per-placement overrides,
  partial unique index enforcing one home.
- Object operations (OBJ-003): move home, link/unlink, duplicate, archive/unarchive,
  trash/restore.
- Tauri commands for the full surface (32 commands registered).
- React shell: workspace/space switchers, inline creation, folder tree/filter,
  typed object composer, object list, Markdown editor, placements panel,
  archive/trash/duplicate actions, dark/light theme.
- Frontend tests for folder-tree logic; responsive layout; Arabic-friendly inputs
  (`dir="auto"`).

## Status

| Item | Status | Evidence |
|---|---|---|
| Schema v2 + migration | DONE | `db::tests::upgrades_existing_v1_database`, `PRAGMA user_version = 2` on the real app DB |
| Workspaces / spaces / folders | DONE | Store unit tests; UI forms; folder cycle + empty-delete guards |
| Objects + types + placements | DONE | `store::objects` / `placements` / `types` unit tests; `tests/phase2.rs` |
| Lifecycle operations | DONE | Duplicate/move/archive/trash/restore tests; editor actions |
| UI shell | DONE (functional) | `npm run build`; IPC verified through `logs/app.log` (`app_status invoked`) |
| Custom type creation UI | DONE | Composer → “+ Custom type” form; backend command + tests |
| Folder rename/move/delete UI | PARTIAL | Commands + tests exist; UI exposes create/filter only |
| Full Trash/restore UI | PARTIAL | Backend trash/restore tested; UI trash yes, restore browser later (Phase 5) |
| Visual screenshot evidence | BLOCKED | GNOME/Wayland denies `org.gnome.Shell.Screenshot`; see known limitations |

## Tests

- `cargo test`: 20 unit + 3 DB integration + 3 Phase 2 integration = **26 passed**.
- `npm test`: 7 frontend tests passed (2 files).
- `npm run build`: passes.
- `npx tauri dev`: app boots, upgrades the DB to v2, seeds Personal/Inbox, frontend
  calls `app_status` over IPC (logged).

## Next (Phase 3)

Custom properties, tags, relations, rollups, safe formulas, database views
(table/list/kanban/calendar/timeline/gallery). Do not start Phase 3 before
finishing the UI gaps above or explicitly deferring them.
