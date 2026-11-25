# ADR-0005 — Content storage: Markdown + structured metadata

**Status:** ACCEPTED (Phase 0)

## Context

Documents (notes, journals) need: rich editing, source mode, backlinks, templates, version history. Storage must be portable, diffable, and offline-first. Part 13 mandates Markdown integrity as POC-001 (no data loss on round trips).

## Decision

- Editor content stored as **Markdown** (document content model) with a structured metadata layer (frontmatter/JSON block) for object properties, tags, relations, custom fields.
- Version history: periodic snapshots of markdown + metadata (Phase 4).

## Consequences

- Files are inspectable/diffable; no dependence on Tiptap binary format.
- POC-001 (Markdown integrity) must pass before Phase 4 ships (see `docs/architecture/database-architecture.md`, `POC-001`).

See `docs/specifications/editor-system.md`.
