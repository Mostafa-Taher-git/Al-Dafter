# Product Requirements — v0.1.0 (Phase 0, from Master Brief Part 1 + 2)

## 1. Role and mission

AL-Dafter Lead Software Architect / Senior Full-Stack Engineer / Desktop App Engineer / DB Architect / UI+UX / Security / QA.

Mission: build AL-Dafter as a complete, polished, reliable, extensible personal digital workspace (Part 1.1, 1.2). Expected to write and execute code, not just deliver proposals.

## 2. Non-negotiable principles (Part 2)

- No AI (Part 2.1), no cloud (2.2), no dedicated server (2.3), desktop-first (2.4), personal workspace only (2.5), offline-first (2.6).

## 3. Approved technology stack (Part 3)

| Layer | Technology |
|---|---|
| Desktop Framework | Tauri 2 |
| Frontend | React |
| Language | TypeScript |
| Build Tool | Vite |
| Backend | Rust |
| Database | SQLite (+ FTS5) |
| Rich Editor | Tiptap / ProseMirror (under evaluation, Phase 1) |
| P2P | Rust libp2p (candidate) |
| Plugin Runtime | WASM / Wasmtime (candidate) |
| Platforms | Linux + Windows |

## 4. Acceptance model

Requirements are COMPLETE only when implemented, tested (unit/integration/UI), offline-verified, cross-platform verified where required, documented, and evidenced. No premature completion claims (Part 37.2).

Status values: NOT_STARTED, IN_PROGRESS, BLOCKED, IMPLEMENTED, TESTED, VERIFIED, DEFERRED (Part 34).

## 5. Working rules (Part 37)

- No fake implementations (37.1), no premature completion (37.2), data safety (37.3), no unapproved external deps (37.4), no repeated product questions (37.5).
- Reporting after each meaningful implementation batch: requirement IDs, behavior, changed files, architecture decisions, tests, results, UI verification, known issues, remaining work, evidence (37.6).
