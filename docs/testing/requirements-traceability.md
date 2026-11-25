# Requirement traceability — v0.2.0 (Part 35)

Requirements are tracked with stable IDs from Part 35. This table records: spec link,
implementation, test, evidence and status.

## Format

| ID | Requirement | Spec | Impl | Test | Status | Evidence |
|---|---|---|---|---|---|---|

## v0.2.0 entries

| ID | Requirement | Spec | Impl | Test | Status | Evidence |
|---|---|---|---|---|---|---|
| CORE-001 | Tauri desktop initialization | ADR-0001 | `src-tauri/src/lib.rs`, `tauri.conf.json` | `npx tauri dev` smoke | DONE | Vite 8.3.8 + cargo dev build; app process + WebKitWebProcess alive; `docs/testing/test-results.md` |
| CORE-002 | Unified SQLite database + migrations | ADR-0003, database-architecture.md | `src-tauri/src/db.rs` | `db_integration.rs`, `db::tests` | DONE | Schema v2, WAL, v1→v2 upgrade test, `quick_check` ok |
| WS-001 | Create Workspace | workspace-system.md §5.2 | `store/workspaces.rs`, `workspace_create` | `store::workspaces::tests` | DONE | Unit tests create/list/rename/soft-delete; UI inline create |
| WS-002 | Create Space | workspace-system.md §5.3 | `store/spaces.rs`, `space_create` | `store::spaces::tests` | DONE | Per-workspace listing, empty-space delete guard; UI inline create |
| WS-003 | Nested folders in a space | workspace-system.md (Folders) | `store/folders.rs`, `folder_*` commands | `store::folders::tests` | DONE | Cycle rejection, cross-space rejection, delete guard; UI folder chips/forms |
| OBJ-001 | Universal Object Identity | ADR-0004, object-system.md | `store/objects.rs`, `store/types.rs` | `store::objects::tests`, `tests/phase2.rs` | DONE | UUIDv4 ids; deduplicated space listing with linked placements |
| OBJ-002 | Multiple placements (home + linked) | object-system.md (Placements) | `store/placements.rs` | `store::placements::tests`, `tests/phase2.rs` | DONE | Partial unique home index; link/unlink; home removal rejected |
| OBJ-003 | Move / duplicate / archive / trash / restore | object-system.md (Operations) | `store/objects.rs` | `store::objects::tests`, `tests/phase2.rs` | DONE | Object lifecycle test across two spaces; editor actions |
| OBJ-004 | Custom object types | object-system.md (Types) | `store/types.rs`, `object_type_*` | `store::types::tests` | DONE | Backend + tests; composer “+ Custom type” form |
| P2P-001 | Direct device pairing + P2P protocol | ADR-0006, p2p-architecture.md | — | — | PROPOSED | Protocol proposal written; implementation Phase 9 |
| I18N-001 | Arabic + English, RTL/LTR | ADR-0002, product docs | — | — | NOT_STARTED | Text inputs use `dir="auto"`; full i18n Phase 11 |

Evidence is kept in `docs/testing/test-results.md`, per-phase roadmaps and the
`src-tauri` test suite. Never mark a row DONE without a test that was actually run.
