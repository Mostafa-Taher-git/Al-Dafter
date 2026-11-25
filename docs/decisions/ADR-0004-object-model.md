# ADR-0004 — Object model: universal objects with placements

**Status:** ACCEPTED (Phase 0)

## Context

Part 6 defines a "hybrid relational object system": objects carry a stable identity + original data, and can have multiple placements (appear in multiple spaces/folders). This must be the default model.

## Decision

- Base table `objects(id TEXT PRIMARY KEY, type_name TEXT, content TEXT, created_at, updated_at, ...)`.
- `placements(object_id, space_id, ...)` — multi-placement supported from v0.1.
- Per-placement overrides stored in a JSON blob (Part 6.2, 6.3).
- `objects.type_name` maps to built-in types and custom object types (Phase 2).

## Consequences

- Deleting an object soft-deletes (Phase 8).
- Relations/rollups derive from placements (Part 8).

See `docs/specifications/object-system.md`.
