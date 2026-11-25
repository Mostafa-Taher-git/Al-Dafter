# Specification: Workspace System — v0.2.0 (Part 5)

## 5.1 Hierarchy

Global level: "My Device" → workspace → space → folder → object (Part 5.1).

## 5.2 Workspaces

- Personal workspace, single user, local only.
- Create / rename / describe / soft-delete workspaces.
- All workspaces share one SQLite database (ADR-0003).
- Every workspace owns its own spaces, folders, settings and future dashboards.

### Rust API (`src-tauri/src/store/workspaces.rs`)

| Function | Command | Contract |
|---|---|---|
| `list` | `workspace_list` | Active workspaces ordered by position/name |
| `create` | `workspace_create` | Trimmed, non-empty name; position appended |
| `update` | `workspace_update` | Optional name/description; timestamps updated |
| `soft_delete` | `workspace_delete` | Sets `deleted_at`; objects are untouched |

## 5.3 Spaces and Projects

- Spaces are named containers inside one workspace.
- Spaces are protected from deletion while they contain folders or objects.
- Projects can later be promoted to spaces without changing object IDs (Phase 6+).

### Rust API (`src-tauri/src/store/spaces.rs`)

| Function | Command | Contract |
|---|---|---|
| `list` | `space_list` | Requires an active workspace |
| `create` | `space_create` | Default "Inbox" space created on first run |
| `update` | `space_update` | Rename/description |
| `soft_delete` | `space_delete` | Only when empty |

## Folders (Part 5.3 / 6.4)

- Nested `parent_id` within one space; no cross-space parents.
- `folder_move` rejects cycles using a recursive CTE.
- Folders are protected from deletion while they contain child folders or placements.

### Rust API (`src-tauri/src/store/folders.rs`)

`folder_list`, `folder_create`, `folder_update`, `folder_move`, `folder_delete`.

## UI (Phase 2)

- Sidebar: workspace selector, create workspace, space list, create space.
- Main view: folder chips (with hierarchy), create-folder form, object list filtered by
  folder subtree, "Show archived" toggle.
- Workspace/space creation is inline; destructive operations surface backend errors
  rather than hiding failure.

## Status

- Phase 2: workspace/space/folder CRUD + first-run seed implemented and tested.
- Phase 5: full workspace switcher, dashboards, favorites, tabs and layouts.

## Tests

- Unit: `src-tauri/src/store/workspaces.rs`, `spaces.rs`, `folders.rs` (`cargo test`).
- Integration: `src-tauri/tests/phase2.rs` (object lifecycle across spaces).
- Frontend: `src/lib/folders.test.ts` (`npm test`).
