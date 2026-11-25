# System Architecture — AL-Dafter (v0.1.0, Phase 0 draft)

> Local-first, offline-first personal digital workspace. Desktop-first (Tauri 2); future mobile.
>
## 1. High-level shape

```
┌─────────────────────────────────────────────────────────────┐
│  Tauri 2 (Rust core)                                        │
│  ┌────────────────┐   ┌─────────────────────────────────┐ │
│  │  Application   │   │  P2P Engine (libp2p, optional)    │ │
│  │  Core (Rust)   │───│  — direct peer-to-peer only      │ │
│  └────────────────┘   └─────────────────────────────────┘ │
│  ┌──────────────────────────────────────────────────────┐  │
│  │  SQLite (Unified, via rusqlite + FTS5)               │  │
│  │  Tables: objects, workspaces, spaces, ...           │  │
│  └──────────────────────────────────────────────────────┘  │
│  ┌──────────────────────────────────────────────────────┐  │
│  │  Storage: ~/…/al-dafter/ (data dir, per OS rules)   │  │
│  └──────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────┘
                                │
┌───────────────────┐   ┌───────▼────────────┐
│  React + TS/Vite │◄──►│  WebView (Tauri 2) │
└───────────────────┘   └────────────────────┘
```

## 2. Layer responsibilities

- **Rust core (`src-tauri/src`)**: Tauri commands, SQLite persistence, storage paths, logging, native background/tray features (Phase 6, 7, 9), backups (Phase 8), P2P (Phase 9).
- **Frontend (`src/`)**: React + TypeScript, features by domain (`src/features/*`), domain store (Phase 5+), Tauri invoke bridge (`src/features/ipc/tauriBridge.ts`).
- **Storage (`~/.local/share/AL-Dafter` on Linux, `%APPDATA%/AL-Dafter` on Windows)**: `data/al-dafter.sqlite3`, `data/files/` (managed files), `config/settings.json` (local settings), `logs/`.
- **Backend-free by design**: no cloud, no server, no AI.

## 3. Data flow (edit path, Phase 4)

```
User edits → TauriEditor → invoke("document_update") → Rust core validates+tx
→ SQLite → events → React re-render.
```

## 4. Decisions (ADR index)

See `docs/decisions/`.
