# Specification: Database, Properties, Tags, Relations & Views — v0.3.0 (Parts 8–10)

## 1. Hybrid Tag System (`store/tags.rs`, Part 8.1)

- **Global tags** (`space_id IS NULL`) and **space-specific tags** (`space_id = <id>`).
- **Placement-local tags** live in `placement_tags` so tagging one placement never mutates the underlying object or other placements.
- Operations: create with color, rename, promote to global, merge duplicate tags into a target tag inside a transaction (`INSERT OR IGNORE`), delete, and live usage statistics (`object_count + placement_count`).

## 2. Custom Properties (`store/properties.rs`, Part 8.2)

Supported `prop_type` values: `text`, `rich_text`, `number`, `currency`, `date`, `date_range`, `checkbox`, `select`, `multi_select`, `url`, `email`, `file`, `relation`, `rating`, `formula`, `created_at`, `modified_at`.

- Every value written via `property_set_value` is validated in Rust (choice membership, finite numbers with optional `min`/`max`, `YYYY-MM-DD` dates with `start <= end`, URL schemes, email format, required non-empty checks).
- Sortable/filterable projections (`text_value`, `num_value`) are stored alongside `value_json`.

## 3. Relations & Rollups (`store/relations.rs`, `store/rollups.rs`, Part 8.3)

- `relation_types` define forward/inverse labels, `cardinality` (`one_to_one`, `one_to_many`, `many_to_many`), optional `source_type` / `target_type` guards, and `bidirectional` visibility.
- Cross-workspace links are supported; trashed objects are omitted safely from active relation/rollup queries without cascade-deleting unrelated objects.
- Rollups compute `count`, `count_checked`, `count_unchecked`, `percent_checked`, `sum`, `avg`, `min`, `max`, and `values` across active related objects.

## 4. Safe Deterministic Formula Engine (`src-tauri/src/formula.rs`, Part 8.2)

- Pure Rust lexer, recursive-descent parser, and bounded AST evaluator (`MAX_DEPTH = 32`, `MAX_TOKENS = 512`).
- Never executes arbitrary JavaScript, Rust, or SQL.
- Supports `prop("key")`, `rollup("key")`, arithmetic, comparisons, boolean logic, `if`, `empty`, `coalesce`, `concat`, `len`, `lower`, `upper`, `contains`, `round`, `floor`, `ceil`, `abs`, `min`, `max`, `now`, and `formatPercent`.

## 5. Databases & Linked Views (`store/databases.rs`, Part 10)

- **Local** (`space_id` scoped) and **Global** databases aggregate existing objects via `database_sources` (`space`, `type`, `tag`, `all`) without duplicating rows.
- Views (`table`, `list`, `kanban`, `calendar`, `timeline`, `gallery`) persist structured `ViewConfig` filters, sorts, grouping, date fields, and visible properties.
- `linked_database_views` embed any database view inside a Space (`SpaceView.tsx`) without copying data.
