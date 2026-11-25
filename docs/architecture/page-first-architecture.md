# Page-First Architecture — v0.6 (schema v5)

## Principle

A **Page is a universal object** (`type_name = 'page'`) with a stable UUID, placements,
relations and properties. There is no separate page database. Nested pages use
`objects.parent_id`; blocks and whiteboards are structured content referencing the page.

## Schema v5 (migration from v4, append-only, preserves all records)

- `objects.parent_id TEXT REFERENCES objects(id)` — nested page hierarchy.
- `page_blocks (id, page_id, kind, content, data_json, position, created_at, updated_at)`
  with index on `(page_id, position)`.
- `whiteboards (id, object_id UNIQUE, data_json, created_at, updated_at)` — canvas nodes/edges
  stored as structured JSON on the whiteboard object; embedding blocks reference `object_id`.
- Built-in type `page` seeded with `INSERT OR IGNORE`, so existing type rows are untouched.

## Store modules

| Module | Responsibility |
|---|---|
| `store/pages.rs` | create page object + parent link, recursive tree, children, breadcrumbs, cycle-safe move (optionally moves home placement) |
| `store/blocks.rs` | insert/update/reorder/delete blocks by kind (`paragraph`, `heading1..3`, `bulleted`, `numbered`, `checklist`, `quote`, `callout`, `divider`, `code`, `subpage`, `database`, `whiteboard`) |
| `store/whiteboards.rs` | ensure/get/save structured nodes and edges keyed by object id |
| `store/graph.rs` | build nodes/edges only from saved relations, page parent links and `[[wiki links]]` |

## Commands / IPC

`page_create`, `page_tree`, `page_children`, `page_move`, `page_breadcrumbs`,
`block_list/insert/update/move/delete`, `whiteboard_create/get/save`, `graph_data`.
All are registered in `lib.rs` and mirrored in `src/lib/api.ts`.

## UI

- Sidebar page tree mirrors the real parent-child structure; opening either the sidebar entry
  or a Subpage block navigates to the same object.
- `PageView`: breadcrumbs, icon/title/properties, block editor with slash menu, subpage
  creation, inline database block, embedded whiteboard with collapse/expand.
- `WhiteboardCanvas`: sticky/text/shape/connector tools, drag, zoom, persistence by reference;
  removing a representation never deletes the original object.
- `GraphView`: independent global sidebar destination with global/workspace/space scope,
  type filters, search, focus mode, node inspector and "Open original". Edges are never
  fabricated from visual similarity.

## Graph vs Whiteboard (kept distinct)

Graph is an automatic view of stored relationships for discovery/navigation. Whiteboard is a
manually arranged visual workspace that can be embedded inside pages. They share no code path.

## Data integrity

- Conversion/mapping of existing notes into pages preserves object IDs: a page is created as a
  new object only when the user creates one; existing notes remain notes.
- Embedded whiteboards and linked database views hold references, not copies.
- Backup/sync operate on the unified SQLite file, so the new tables travel with it.
- Verified by unit tests in the four new store modules and by live schema v5 migration.
