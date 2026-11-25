# Specification: Object System — v0.1.0 (Part 6)

## Identity (ADR-0004)

- `objects.id`: universally unique; created by Rust core (UUIDv4); never reused.
- `objects.type_name`: built-in types in `src-tauri/src/db/types.rs` (v0.1: `note`, `document`, `project`, `task`, `folder`, `file`, `bookmark`, `image`); custom types (Part 9).

## Placements (Part 6.2–6.4)

- Multiple placements per object.
- Placement-specific data stored in `placements.data` JSON (e.g., position, visibility).
- Originals: markdown + metadata in `objects.content`.

## Operations (Part 6.4)

- Create, read, update, delete (soft delete via `deleted_at`), restore, move (add placement), archive.

## Status

- Phase 1: table + CRUD verbs implemented.
- Phase 2: custom types.

## Tests (Part 33)

`cargo test` unit tests for creation/validation/placements (Phase 1).
