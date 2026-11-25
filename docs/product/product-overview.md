# Product Overview — AL-Dafter v0.1.0

> Personal Digital Workspace & Productivity Application — Local-first, offline-first, no AI, no cloud.

## 1. What it is

AL-Dafter is a native desktop application (Tauri 2) for one personal user managing multiple personal devices. It unifies:

- Productivity & personal organization
- Note-taking & knowledge management
- Projects & task management
- Research & bookmark management
- Documents & file management (Phase 8; PDF/EPUB in Phase 10)
- Personal planning & time management (calendar)
- Local automation (Phase 7)
- Personal dashboards (Phase 5)
- Local device synchronization (Phase 9, manual)

## 2. Principles (Part 2)

1. **No AI** — no assistants, chat, LLM, AI-generated content, AI agents, AI API keys, or hidden AI integrations.
2. **No Cloud** — no cloud DB/hosting/sync/notifications, no external accounts.
3. **No Dedicated Server** — app itself participates in direct P2P networking while active (Part 2.3).
4. **Desktop-first** — native app, not web/PWA/cloud-hosted.
5. **Offline-first** — core works without internet; web allowed only for manual metadata and updates.
6. **Single personal user** — no accounts/teams; identity via secure device pairing.

## 3. Current state (v0.1.0, Phase 0 draft)

Application scaffold: Tauri 2 skeleton, React/Vite/TS frontend shell, Rust core, docs, ADRs, DB model design, P2P proposal. First real phases (1+) begin immediately after architecture gates pass.

## 4. Roadmap (Part 32)

Phases 0–12 as documented in `docs/roadmap/` (see roadmap/phase-0.md … phase-12.md).
