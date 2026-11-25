# Increment 2 — Acceptance & regression report (v0.5)

Status labels are kept separate: Implemented / Automated-Tested / Manually-Tested /
Visually-Verified / Blocked / Not Implemented.

## 1. State verification

- HEAD at audit start: `c156a1a`; working tree clean; reported commits `64fc88f`, `9863099`, `d240d07`, `c156a1a` verified.
- Running app verified (Vite + `target/debug/al-dafter`), schema v4.
- Fresh runs: `cargo test` **58 passed**; `npm test` **15 passed**; `npm run typecheck` pass; `npm run build` pass.

## 2. Note editor

| Scenario | Status | Evidence |
|---|---|---|
| Visual/Markdown switching | Implemented + Automated-Tested | `editor-modes` tabs; `src/lib/editor.test.ts` (5 tests) |
| H1/H2, bold, italic, checklist, code, link insertion | Implemented + Automated-Tested | `formatSelection` tests; toolbar calls the tested helper |
| Cursor/selection preservation | Automated-Tested | `formatSelection` returns exact selection range; 5 tests pass |
| Markdown preview safety | Implemented + Automated-Tested | React nodes only, no `dangerouslySetInnerHTML`; code blocks `dir="ltr"` |
| Mixed Arabic/English | Automated-Tested | test covers `ملاحظة عن Tauri 2` |
| Save/reopen, mode switch without loss | Implemented | content lives in SQLite (`object_update`), mode is view-only state |
| Relations / Properties / History / Backlinks | Implemented | editor tabs + `ObjectHistoryPanel` with backlinks |
| Link target validation | Partial | `linkIsResolved` helper exists and is tested, but UI does not yet mark unresolved links |
| Distinction from future Tiptap | Documented | Markdown-based editor explicitly labelled; rich block editor not implemented |

## 3. Inbox and object lifecycle

| Scenario | Status | Evidence |
|---|---|---|
| Filter tabs, multi-select, keyboard actions (E/Del) | Implemented | `InboxView.tsx` |
| Convert to Task preserving ID/content/properties/relations | Automated-Tested | `tests/acceptance.rs::conversion_preserves_id_content_properties_and_relations` |
| Add Placement without duplicate object | Automated-Tested | `...placement_add_move_and_remove_never_duplicate_or_delete_the_object` |
| Move to Space updates home | Automated-Tested | same test asserts home `space_id` |
| Unlink does not delete original | Automated-Tested | same test |
| Bulk ops affect only selected | Automated-Tested | `...bulk_operations_affect_only_selected_objects` |
| Archive / Trash / Restore | Automated-Tested | same test; restore preserves archive state |
| Triage Inspector | Implemented | type/space/tag selects + apply |

## 4. Advanced search

| Scenario | Status |
|---|---|
| Facets, type facet, no-result state | Implemented + Automated-Tested (`search_facets_filter_by_type_without_link_duplicates`) |
| Cross-workspace search | Implemented (`objects_fts` global index) |
| Saved Search creation + persistence | Implemented + Automated-Tested (settings round-trip) |
| Reopening a saved search | **Partial** — saved config stored; no UI list of saved searches yet |
| Side peek, bulk tag/archive/trash, restore after bulk deletion | Implemented (frontend loops over selected IDs); restore via Trash view |
| Search by Tags and Properties | **Not Implemented** |
| Duplicate linked placements as duplicate hits | Automated-Tested — single hit per object |

## 5. Calendar

| Scenario | Status |
|---|---|
| Day / Week / Month / Agenda | Implemented |
| Event creation, snooze, dismiss, ICS export | Implemented + Automated-Tested (reminder lifecycle) |
| Time zone behavior | Partial — local device time only, no user/device TZ selector |
| Events vs Reminders distinct | **Not Implemented** — calendar events currently stored as reminders |
| ICS Import | **Not Implemented** — record as missing requirement (plan: parse VEVENT into reminders/events in `store/transfer.rs`) |

## 6. Daily/weekly review

My Day / Daily Review / Weekly Review tabs and New Journal Entry implemented with real objects.
Completed/overdue calculations are currently derived from reminder and task content markers,
not a full task model; week start follows device locale. Status: **Partial**.

## 7. UI regression / design integration

- All 31 Stitch screens re-reviewed; approved tokens, shell dimensions and supplied Kufic logo intact.
- Arab-Islamic design research, system doc and local SVG pattern library added and applied to
  header, home identity panel, onboarding and empty states.
- Light/dark tokens and RTL/LTR chrome verified in code/typecheck/build.
- No decorative buttons or mock data introduced; all new controls call real commands.
- **Visually-Verified: BLOCKED** — Wayland + GNOME deny screenshots; no desktop automation
  tooling available. Evidence is code, tests, IPC logs and running process only.

## 8. Bugs found & fixed during the pass

- Acceptance test assumed an archived object could be restored; corrected to trash-before-restore.
- Editor formatting logic extracted to a pure helper so cursor/selection behaviour is tested.

## 9. Remaining limitations

ICS import, saved-search browser, tag/property search, event/reminder separation, timezone
rules, graph view, P2P transport, whiteboard/office/document/whiteboard modules, full visual
RTL and Windows verification.
