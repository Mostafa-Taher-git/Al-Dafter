# Known Limitations — v0.3.0 (Updated per phase, Part 34.9)

| ID | Limitation | Status | Why / Notes |
|---|---|---|---|
| L-000 | Full P2P sync not yet implemented | DEFERRED | Phase 9; protocol proposal in `docs/architecture/p2p-architecture.md` |
| L-001 | Office editing (POC-003) not started | DEFERRED | Phase 10 |
| L-002 | Office licensing/redistribution review pending | DEFERRED | Phase 10 |
| L-003 | Rich editor (Tiptap) not started | DEFERRED | Phase 4; Phase 2/3 uses a Markdown textarea |
| L-004 | Linux dev build verification | RESOLVED | Phase 1–3 + final smoke: app boots, DB v4, IPC logged |
| L-005 | Windows dev build verification pending | DEFERRED | Needs a Windows host; Phase 1 CI job prepared |
| L-006 | Programmatic screenshot UI evidence unavailable on this host | OPEN | GNOME/Wayland denies `org.gnome.Shell.Screenshot`; use tauri-driver/WebDriver in a test environment |
| L-007 | Folder rename/move/delete UI | RESOLVED | Exposed inline in `SpaceView.tsx` when a folder chip is selected |
| L-008 | Trash browser/restore UI | RESOLVED | `object_list_trashed` + `TrashView.tsx` restore browser |
| L-009 | Full Arabic/English i18n and RTL layout not started | DEFERRED | Phase 11; inputs already use `dir="auto"` for mixed content |
| L-010 | Visual form layout builder for custom types | DEFERRED | Phase 9.2 (Part 9.2 form sections/columns); custom properties + type attachments exist in Phase 3 |
| L-011 | No Windows packaging/signing | DEFERRED | Phase 12 |
| L-012 | Dark mode native-control theming | RESOLVED | `color-scheme` on both themes, pre-paint theme script, dark badge variants, themed scrollbars |
| L-013 | FTS search / favorites / revisions / templates were unwired | RESOLVED | Connected to object writes + commands + UI; `tests/daily_use.rs` covers 43-test suite |
| L-014 | ICS Import | NOT_IMPLEMENTED | Calendar has ICS Export only; plan: parse VEVENT in `store/transfer.rs` |
| L-015 | Search by Tags and Properties | NOT_IMPLEMENTED | `search_query` supports full text + type facet only |
| L-016 | Saved Search browser/reopen UI | PARTIAL | Config persists in settings; no list UI yet |
| L-017 | Calendar Events distinct from Reminders | NOT_IMPLEMENTED | Events currently stored as reminders |
| L-018 | Link-target validation in editor | PARTIAL | Helper exists/tested; UI does not flag unresolved `[[links]]` |

Workarounds and environment notes are in `docs/testing/test-results.md`.
