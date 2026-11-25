# AL-Dafter

Personal Digital Workspace & Productivity Application (AL-Dafter).

- **Stack**: Tauri 2, React 19, TypeScript, Vite, Rust backend, SQLite.
- **Platforms**: Linux (dev), Windows (validation target).
- **No AI, no cloud, no dedicated server** (docs/product/product-overview.md).

## Get started (Linux, development)

```bash
npm install
source ~/.local/opt/pkgroot/env.sh   # user-space GTK/WebKit dev deps on this host
cargo check --manifest-path src-tauri/Cargo.toml
npm run build                        # Vite frontend
npm run typecheck                    # strict TypeScript check
npm test                             # Vitest (folder-tree + formatting helpers)
cargo test --manifest-path src-tauri/Cargo.toml
npx tauri dev                        # run the desktop app
```

The app stores everything under `~/.local/share/AL-Dafter/`:

```
al-dafter.sqlite3   # unified DB (WAL)
data/               # managed files (later phases)
config/             # local settings
logs/app.log        # local log (no telemetry)
```

First run seeds a **Personal** workspace with an **Inbox** space.

## Current capabilities (Phase 3)

- Workspaces, spaces and nested folders, with inline create, rename, cycle-safe move,
  and guarded deletes.
- Universal objects with UUID identity, Markdown content, Trash browser/restore, archive,
  duplicate, and move home.
- 12 built-in types plus custom type creation.
- One home placement + linked placements; per-placement folder target, alias, visibility,
  and placement-local tags.
- Hybrid Tag system (global & space-scoped tags, colors, rename, duplicate merge, usage counts).
- Custom Properties (17 typed definitions with validation, defaults, required checks, and formulas).
- Advanced Relations (`one_to_one`, `one_to_many`, `many_to_many`, bidirectional backlinks)
  and Rollups (`count`, `count_checked`, `percent_checked`, `sum`, `avg`, `min`, `max`).
- Safe deterministic Formula engine (no arbitrary JS/Rust/SQL execution).
- Hybrid Databases & Linked Views with Table, List, Kanban, Calendar, Timeline, and Gallery views.
- React shell: workspace/space switchers, folder management, object composer/editor,
  metadata & relations panel, databases & schema studio, Trash view, dark/light theme.
- Global FTS5 search (`Ctrl+K`) with snippets and wiki-link backlinks.
- Favorites with star toggles and a dedicated view; revision history with
  non-destructive restore; reusable templates createable from any object.
- Polished UI: tabbed editor (Content/Placements/Properties/History), breadcrumbs,
  auto-dismissing toasts, word count, `Ctrl+S` save, icons, responsive layout.

## Documentation

```
docs/
├── product/        (PRD, feature catalog, UX)
├── architecture/   (system, frontend, backend, database, storage, p2p, plugin, security)
├── decisions/      (ADR-0001 …)
├── specifications/ (per-system specs)
├── testing/        (strategy, results, traceability, limitations)
└── roadmap/        (Phase 0 … Phase 12)
```

See [docs/product/product-overview.md](docs/product/product-overview.md) for scope,
[docs/architecture/database-architecture.md](docs/architecture/database-architecture.md)
for the schema, and [docs/roadmap/phase-2.md](docs/roadmap/phase-2.md) for current status.

## Status

- **Phase 0 (Discovery & Architecture Validation): COMPLETE**
- **Phase 1 (Application Foundation): COMPLETE** — DB, startup, logging, tests, smoke.
- **Phase 2 (Universal Object and Workspace Engine): COMPLETE** — workspace/space/folder
  management, placements, archive, and Trash restore UI.
- **Phase 3 (Database and Relations): COMPLETE** — tags, custom properties, relations,
  rollups, safe formulas, and Table/List/Kanban/Calendar/Timeline/Gallery database views.
  See [docs/roadmap/phase-3.md](docs/roadmap/phase-3.md).
