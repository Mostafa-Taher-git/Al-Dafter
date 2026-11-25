# Known Limitations — v0.2.0 (Updated per phase, Part 34.9)

| ID | Limitation | Status | Why / Notes |
|---|---|---|---|
| L-000 | Full P2P sync not yet implemented | DEFERRED | Phase 9; protocol proposal in `docs/architecture/p2p-architecture.md` |
| L-001 | Office editing (POC-003) not started | DEFERRED | Phase 10 |
| L-002 | Office licensing/redistribution review pending | DEFERRED | Phase 10 |
| L-003 | Rich editor (Tiptap) not started | DEFERRED | Phase 4; Phase 2 uses a Markdown textarea |
| L-004 | Linux dev build verification | RESOLVED | Phase 1 + Phase 2 smoke: app boots, DB v2, IPC logged |
| L-005 | Windows dev build verification pending | DEFERRED | Needs a Windows host; Phase 1 CI job prepared |
| L-006 | Programmatic screenshot UI evidence unavailable on this host | OPEN | GNOME/Wayland denies `org.gnome.Shell.Screenshot`; use tauri-driver/WebDriver in a test environment |
| L-007 | Folder rename/move/delete not exposed in the Phase 2 UI | OPEN | Backend commands + tests exist (`folder_update`, `folder_move`, `folder_delete`); UI exposes create/filter |
| L-008 | Trash browser/restore UI not built | OPEN | Soft delete + restore are implemented/tested; UI trash exists, restore lands with navigation (Phase 5) |
| L-009 | Full Arabic/English i18n and RTL layout not started | DEFERRED | Phase 11; inputs already use `dir="auto"` for mixed content |
| L-010 | Custom object types have no dedicated property schema yet | DEFERRED | Phase 3/9 (custom properties per type) |
| L-011 | No Windows packaging/signing | DEFERRED | Phase 12 |

Workarounds and environment notes are in `docs/testing/test-results.md`.
