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

## Current capabilities (Phase 2)

- Workspaces, spaces and nested folders, with guarded deletes; rename/move/delete
  commands are implemented and tested (UI currently exposes create/select/filter).
- Universal objects with UUID identity and Markdown content.
- 12 built-in types plus custom type creation.
- One home placement + linked placements; per-placement alias/visibility/position.
- Move home, duplicate, archive/unarchive, trash/restore.
- React shell: workspace/space switchers, folder filters, object composer/editor,
  custom type form, placements panel, dark/light theme, Arabic-friendly inputs.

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
- **Phase 2 (Universal Object and Workspace Engine): CORE COMPLETE** — remaining UI
  gaps (custom type form, folder management, Trash browser) listed in
  [docs/roadmap/phase-2.md](docs/roadmap/phase-2.md).
