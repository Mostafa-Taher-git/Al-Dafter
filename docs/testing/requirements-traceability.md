# Requirement traceability — v0.3.0 (Part 35)

Requirements are tracked with stable IDs from Part 35. This table records: spec link,
implementation, test, evidence and status.

## Format

| ID | Requirement | Spec | Impl | Test | Status | Evidence |
|---|---|---|---|---|---|---|

## v0.2.0 entries

| ID | Requirement | Spec | Impl | Test | Status | Evidence |
|---|---|---|---|---|---|---|
| CORE-001 | Tauri desktop initialization | ADR-0001 | `src-tauri/src/lib.rs`, `tauri.conf.json` | `npx tauri dev` smoke | DONE | Vite 8.3.8 + cargo dev build; app process + WebKitWebProcess alive; `docs/testing/test-results.md` |
| CORE-002 | Unified SQLite database + migrations | ADR-0003, database-architecture.md | `src-tauri/src/db.rs` | `db_integration.rs`, `db::tests` | DONE | Schema v4, WAL, v1→v4 upgrade test, `quick_check` ok |
| WS-001 | Create Workspace | workspace-system.md §5.2 | `store/workspaces.rs`, `workspace_create` | `store::workspaces::tests` | DONE | Unit tests create/list/rename/soft-delete; UI inline create |
| WS-002 | Create Space | workspace-system.md §5.3 | `store/spaces.rs`, `space_create` | `store::spaces::tests` | DONE | Per-workspace listing, empty-space delete guard; UI inline create |
| WS-003 | Nested folders in a space | workspace-system.md (Folders) | `store/folders.rs`, `folder_*` commands | `store::folders::tests` | DONE | Cycle rejection, cross-space rejection, delete guard; UI folder chips/forms |
| OBJ-001 | Universal Object Identity | ADR-0004, object-system.md | `store/objects.rs`, `store/types.rs` | `store::objects::tests`, `tests/phase2.rs` | DONE | UUIDv4 ids; deduplicated space listing with linked placements |
| OBJ-002 | Multiple placements (home + linked) | object-system.md (Placements) | `store/placements.rs` | `store::placements::tests`, `tests/phase2.rs` | DONE | Partial unique home index; link/unlink; home removal rejected |
| OBJ-003 | Move / duplicate / archive / trash / restore | object-system.md (Operations) | `store/objects.rs` | `store::objects::tests`, `tests/phase2.rs` | DONE | Object lifecycle test across two spaces; editor actions |
| OBJ-004 | Custom object types | object-system.md (Types) | `store/types.rs`, `object_type_*` | `store::types::tests` | DONE | Backend + tests; composer “+ Custom type” form |
| TAG-001 | Hybrid tags (global, space, placement, merge) | database-relations.md §1 | `store/tags.rs`, `ObjectMetadataPanel.tsx` | `store::tags::tests` | DONE | Global + space + placement tags, duplicate merge, usage counts |
| PROP-001 | Reusable custom properties (17 types) | database-relations.md §2 | `store/properties.rs`, `ObjectMetadataPanel.tsx` | `store::properties::tests` | DONE | Typed validation, indexed projections, type attachment |
| REL-001 | Relations & Rollups (1:1, 1:N, M:N, progress) | database-relations.md §3 | `store/relations.rs`, `store/rollups.rs` | `store::relations::tests`, `store::rollups::tests`, `tests/phase3.rs` | DONE | Cardinality checks, bidirectional links, safe trashed-ref handling |
| FORM-001 | Safe deterministic formula engine | database-relations.md §4 | `formula.rs` | `formula::tests`, `tests/phase3.rs` | DONE | Bounded lexer/parser/AST evaluator, zero eval/SQL |
| DB-001 | Hybrid Databases, 6 views & linked views | database-relations.md §5 | `store/databases.rs`, `DatabaseWorkspace.tsx` | `store::databases::tests`, `src/lib/views.test.ts`, `tests/phase3.rs` | DONE | Table/List/Kanban/Calendar/Timeline/Gallery + structured query + space links |
| FTS-001 | Full-text search + wiki backlinks | database-architecture.md, object-system.md | `store/search.rs`, `GlobalSearch.tsx`, `search_query`/`backlinks_for_object` | `tests/daily_use.rs`, `store::search::tests` | DONE | FTS synced on all object writes; Ctrl+K modal; backlinks from `[[title]]` |
| FAV-001 | Favorites | workspace-system.md | `store/favorites.rs`, `FavoritesView.tsx`, star toggles | `tests/daily_use.rs` | DONE | `favorite_set`/`favorite_list`; dedicated view with count |
| REV-001 | Revision history + restore | object-system.md | `store/revisions.rs`, `ObjectHistoryPanel.tsx` | `tests/daily_use.rs`, `store::revisions::tests` | DONE | Previous state recorded on edit; non-destructive restore |
| TPL-001 | Reusable object templates | object-system.md | `store/templates.rs`, composer dropdown, History tab | `tests/daily_use.rs`, `store::templates::tests` | DONE | Save-as-template + instantiate into a space/folder |
| UIX-001 | Dark mode + daily-use UI polish | frontend-architecture.md | `theme.tsx`, `index.html`, `styles/index.css` | typecheck, build, live IPC smoke | DONE | Pre-paint theme, `color-scheme`, dark badge variants, toasts, tabs, breadcrumbs |
| REQ-01 | Design system & brand | `al_dafter_design_system.md` | `styles/index.css`, `icons.tsx`, `AppChrome.tsx` | typecheck, build, live smoke | DONE (adapted) | Approved tokens translated to offline CSS; Kufic diamond mark; no CDN assets |
| REQ-02 | Home & dashboards | coverage matrix §1 | `HomeDashboard.tsx` | live IPC `search_query -> 1` | DONE | Real DB counts, quick capture, tasks/inbox/spaces/favorites widgets |
| REQ-03 | Quick capture & inbox | coverage matrix §1 | `AppChrome.tsx`, `AppShell.tsx` | typecheck, build | DONE | Modal saves real object via `object_create`; Inbox uses seeded space |
| REQ-21 | Advanced search | coverage matrix §1 | `GlobalSearch.tsx`, `AppHeader` | `tests/daily_use.rs`, live IPC | DONE (partial) | Ctrl+K modal + FTS; saved searches & bulk actions pending |
| REQ-04/05 | Note editor & projects | coverage matrix §1 | `ObjectEditor.tsx`, `TasksView.tsx` | typecheck | PARTIAL | Hybrid Markdown editor still textarea; Tiptap POC pending |
| REQ-27 | Empty/error/confirmation states | coverage matrix §1 | CSS + screens | code inspection | PARTIAL | Empty states on all wired screens; full system pending |
| REQ-09/10 | Habits, journal, reminders | coverage matrix §1 | `store/{habits,reminders}.rs`, `JournalView` | `tests/modules.rs` | DONE | Real streaks, logs, snooze/dismiss |
| REQ-11 | Local automation | coverage matrix §1 | `store/automation.rs`, `AutomationView` | `tests/modules.rs` | DONE | Rules trigger on object events; audit log |
| REQ-12 | Files & external refs | coverage matrix §1 | `store/files.rs`, `FilesView` | `tests/modules.rs` | DONE | Path records, existence checks; relink wizard pending |
| REQ-16 (local) | Device registry | coverage matrix §1 | `store/devices.rs`, `DevicesView` | `tests/modules.rs` | PARTIAL | Pair/revoke/log local only; no network transport |
| REQ-18 | Backup & recovery | coverage matrix §1 | `store/backup.rs`, `BackupView` | Rust tests + build | DONE | Verified local snapshots |
| REQ-19/20 | Migration & import/export | coverage matrix §1 | `store/transfer.rs`, `TransferView` | transfer unit test | PARTIAL | Markdown/JSON import/export; change detection pending |
| REQ-24 | Recovery & integrity | coverage matrix §1 | `store/integrity.rs`, `RecoveryView` | `tests/modules.rs` | DONE | Read-only report, no auto-delete |
| REQ-26 (local) | Onboarding & lock | coverage matrix §1 | `store/system.rs`, `SettingsView` | `tests/modules.rs` | PARTIAL | Local state/PIN; permissions/diagnostics pending |
| REQ-01 | Approved logo | Stitch Kufic asset | `src/assets/aldafter-kufi.jpg`, header | build | DONE | Real supplied art used |
| PAGE-001 | Pages as objects, nested hierarchy | page-first-architecture.md | `store/pages.rs`, `PageView.tsx` | `store::pages::tests` | DONE | Recursive tree, breadcrumbs, cycle-safe move |
| PAGE-002 | Block builder + slash menu | page-first-architecture.md | `store/blocks.rs`, `PageView.tsx` | `store::blocks::tests` | DONE | 12 block kinds, insert/update/reorder/delete |
| PAGE-003 | Embedded whiteboard block | page-first-architecture.md | `store/whiteboards.rs`, `WhiteboardCanvas.tsx` | `store::whiteboards::tests` | DONE | Structured nodes/edges by reference; expand/collapse |
| GRAPH-001 | Dedicated global graph from real data | page-first-architecture.md | `store/graph.rs`, `GraphView.tsx` | `store::graph::tests` | DONE | Relations + page links + wiki links; filters, inspector |
| P2P-001 | Direct device pairing + P2P protocol | ADR-0006, p2p-architecture.md | — | — | PROPOSED | Protocol proposal written; implementation Phase 9 |
| I18N-001 | Arabic + English, RTL/LTR | ADR-0002, product docs | — | — | NOT_STARTED | Text inputs use `dir="auto"`; full i18n Phase 11 |

Evidence is kept in `docs/testing/test-results.md`, per-phase roadmaps and the
`src-tauri` test suite. Never mark a row DONE without a test that was actually run.
