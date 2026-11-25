# ADR-0001 — Desktop framework: Tauri 2

**Status:** ACCEPTED (Phase 0)

## Context

We need a cross-platform native desktop shell for a local-first personal workspace. Requirements:

- Native app, no browser dependency.
- Local-first, offline-first, no cloud.
- Linux + Windows (future macOS, mobile).

## Decision

Use **Tauri 2** as the desktop framework, with a Rust backend core (`src-tauri/`) and a React + TypeScript + Vite frontend (`src/`, bundled into `dist/` via Vite and loaded with `frontendDist`/`devUrl`).

## Consequences

- We get a native WebView shell with secure IPC (`invoke`) between React and Rust.
- No server-side runtime; everything stays in the process.
- Linux builds require webkit2gtk-4.1 + libsoup3 dev packages; these are evaluated as a hard technical prerequisite (see Phase 0 risk notes).
