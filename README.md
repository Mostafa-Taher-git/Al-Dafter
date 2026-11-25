# AL-Dafter

Personal Digital Workspace & Productivity Application (AL-Dafter).

- **Stack**: Tauri 2, React 19, TypeScript, Vite, Rust backend, SQLite (FTS5).
- **Platforms**: Linux (dev), Windows (validation target).
- **No AI, no cloud, no dedicated server** (docs/product/product-overview.md).

## Get started (Linux, development)

```bash
npm install
export PATH="$HOME/.local/opt/pkgroot/usr/bin:$HOME/.cargo/bin:$PATH"
source ~/.local/opt/pkgroot/env.sh
cargo check            # Rust core
npm run build          # Vite frontend
npm run test           # Vitest
cargo test             # Rust unit tests
npx tauri dev          # run the desktop app
```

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

See [docs/product/product-overview.md](docs/product/product-overview.md) for scope and [docs/roadmap/phase-1.md](docs/roadmap/phase-1.md) for the current phase.

## Status

- **v0.1.0 — Phase 0 (Discovery & Architecture Validation): COMPLETE**
- **Phase 1 (Application Foundation): in progress** — see [docs/roadmap/phase-1.md](docs/roadmap/phase-1.md).
