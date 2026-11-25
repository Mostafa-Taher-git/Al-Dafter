# Specification: Object System — v0.2.0 (Part 6)

## Identity (ADR-0004, OBJ-001)

- `objects.id`: UUIDv4 created in Rust (`store::new_id`); never reused, never derived
  from title or location.
- `objects.type_name`: row in `object_types`; unknown types are rejected.
- Reusing an object in several views/spaces adds placements, never duplicate records.

## Built-in and custom types (Part 6.2, 9)

Built-ins seeded by schema v2:

`note`, `document`, `task`, `project`, `resource`, `event`, `goal`,
`journal_entry`, `whiteboard`, `file`, `bookmark`, `image`.

Custom types are rows in `object_types` (`builtin = 0`) with a slug
(`^[a-z][a-z0-9_]{1,31}$`) and a display label. They reuse the same `objects` and
`placements` tables; there is no table per custom type.

## Placements (Part 6.2–6.4, OBJ-002)

Each object has exactly one **home** placement and any number of **linked** placements.

- Home placement is enforced by a partial unique index
  (`idx_placements_one_home`).
- Linked placements do not copy title, content, relations or property values.
- Placement-specific overrides live on `placements`: `alias`, `icon`, `color`,
  `visible`, `position`, `folder_id`, `data`.
- Removing a linked placement never deletes the object.
- The home placement cannot be removed; use **Move home** instead.

## Operations (Part 6.4, OBJ-003)

| Operation | Command | Behaviour |
|---|---|---|
| Create | `object_create` | Object + home placement in one transaction |
| Read | `object_get`, `object_list` | Detail with placements; space list deduplicated per object |
| Update | `object_update` | Title/content; bumps `updated_at` |
| Move | `object_move_home` | Re-points the home placement; keeps one identity |
| Link | `placement_add` | Adds linked placement (optionally folder + alias) |
| Unlink | `placement_remove` | Deletes only the linked placement |
| Duplicate | `object_duplicate` | New UUID, copied Markdown, independent home placement |
| Archive | `object_archive` / `object_unarchive` | `archived_at`; excluded from default lists |
| Trash | `object_trash` | Soft delete (`deleted_at`); placements preserved |
| Restore | `object_restore` | Clears `deleted_at`; object returns to its placements |

## Storage

`objects.content` holds Markdown (ADR-0005). Title, type, timestamps and lifecycle
flags are columns — the application is not stored in one JSON blob.

## UI (Phase 2)

- Composer creates typed objects in the selected space/folder.
- Object list shows type, title/alias, archive state and updated time.
- Editor edits Markdown source, duplicates, archives and trashes.
- Placements panel links the object into other spaces and removes links.
- "Move home here" relocates the home placement.

## Status

- Phase 2: identity, built-in/custom type registry, placements, move/link/unlink,
  duplicate, archive, trash/restore implemented and tested.
- Phase 3: properties, relations, rollups and database views.
- Phase 4: rich editor, backlinks, version history.

## Tests

- `src-tauri/src/store/objects.rs` (unit: create, validation, lifecycle, duplicate,
  move, placement dedupe).
- `src-tauri/src/store/placements.rs` (unit: link/unlink, home protection, overrides).
- `src-tauri/src/store/types.rs` (unit: built-ins, custom types, validation).
- `src-tauri/tests/phase2.rs` (integration: lifecycle across spaces, single-home
  invariant).
