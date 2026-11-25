# ADR-0002 — Frontend stack: React + TypeScript + Vite

**Status:** ACCEPTED (Phase 0)

## Context

The frontend needs: a component ecosystem, TypeScript typing discipline, fast dev/build tooling, and optional framework niceties (context, effects) for the desktop app domain. No AI/ML tooling is permitted (Part 2.1).

## Decision

- **React 19** + **React Router 7** (SPA router in-shell).
- **TypeScript 5.9** with `strict: true`.
- **Vite 8** as the bundler/dev server (`vite dev` with `devUrl http://localhost:1420`).
- **Tailwind CSS** (from Part 3 "under evaluation"; decision deferred to Phase 1 after POC).
- UI primitives: Radix UI candidate (Phase 1, after evaluation).
- Testing: **Vitest** + Testing Library (`docs/testing/test-strategy.md`).

## Consequences

- Rapid component development; the WebView reloads fast in dev.
- Type safety at the IPC boundary (Rust commands declare typed inputs/outputs via `serde`).
