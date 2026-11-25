# Roadmap Phase 0 — Discovery and Architecture Validation

From Part 32 ("Implement the application in controlled vertical phases"). Do not build every feature in one massive untested change.

## Tasks (Part 38 FIRST EXECUTION TASK)

1. Inspect the existing working directory and repository.
2. Identify whether the repository already contains implementation or is empty.
3. Identify existing project files and uncommitted changes.
4. Verify Tauri 2, React, TypeScript, Vite and Rust build requirements.
5. Inspect Linux and Windows target compatibility.
6. Create the project documentation baseline.
7. Create the initial Architecture Decision Records.
8. Design the initial unified SQLite model.
9. Produce a detailed P2P protocol proposal.
10. Implement or prototype the highest-risk technical components.
11. Run the initial tests.
12. Present an evidence-based technical assessment.
13. Continue to implementation instead of stopping at the assessment.

Deliverables (Part 32): Product Requirements Document, System Architecture Document, Database Schema Proposal, P2P Protocol Design, Security Design, Risk Register, Implementation Roadmap.

## Status

| Item | Status | Evidence |
|---|---|---|
| Toolchain check (node/npm/cargo/tauri) | DONE | cargo 1.100.0 (2026-11-09), tauri-cli 2.12.6, npm 11.19.1 |
| Directory inspection | DONE | Empty repo; scaffold created |
| Scaffold (package.json, vite, tsconfig, src-tauri skeleton) | DONE | — |
| ADRs (0001–0006) | DONE | — |
| Docs baseline (product, architecture, specs, testing) | DONE (in progress) | — |
| Database model design | TODO | `docs/architecture/database-architecture.md` |
| P2P protocol proposal | DONE (draft) | `docs/architecture/p2p-architecture.md` |
| Risk register | TODO | — |
| Phase 0 report (evidence) | TODO | — |
| Phase 1 begins | TODO | — |
