# System Architecture — AL-Dafter (v0.2.0, Phase 2)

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

- **Rust core (`src-tauri/src`)**: Tauri commands, SQLite persistence and migrations, repository (`store/`), storage paths, local logging; native background/tray features (Phase 6, 7, 9), backups (Phase 8), P2P (Phase 9).
- **Frontend (`src/`)**: React + TypeScript, features by domain (`src/features/*`), typed Tauri IPC client (`src/lib/api.ts`), pure helpers in `src/lib/`.
- **Storage (`~/.local/share/AL-Dafter` on Linux, `%APPDATA%/AL-Dafter` on Windows)**: `al-dafter.sqlite3` (unified DB), `data/` (managed files, Phase 8), `config/settings.json` (local settings), `logs/app.log`.
- **Backend-free by design**: no cloud, no server, no AI.

## 3. Data flow (Phase 2)

```
User edits → React event → invoke("object_update", …) → Rust command
→ store validates + transaction → SQLite → reload list/detail → render
```

## 4. Decisions (ADR index)

See `docs/decisions/`.
