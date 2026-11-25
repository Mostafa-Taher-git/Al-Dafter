# Frontend Architecture — v0.1.0 (Phase 1, ADR-0002)

- React 19 + TypeScript + Vite 8; `src/` + `src/features/*`.
- State: per-feature stores; IPC via `src/features/ipc/tauriBridge.ts` (`invoke("...")`).
- TanStack Router 7 optional for navigation (app is single-window initially).
- Build: `npm run build` → `dist/` consumed by Tauri via `frontendDist`.
- Tests: Vitest + Testing Library.

## Phase 1 deliverables

- `src/features/shell/AppShell.tsx` — window shell.
- `src/features/theme/` — theme context (Part 5).
