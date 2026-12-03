# MERGE_NOTES — file splits and structural moves

> **History note (2026-12-02 22:01):** the workspace was re-cloned from the remote at
> BASE `a11a45a`, which dropped the local-only commits (`a04fad2` split, `4f6df57` study
> docs, `a2df8ac` Batch 1 build). All file content survived in the working tree and was
> re-committed in one Batch 1 commit afterwards; the original SHAs no longer exist.
> The split mapping below (old line ranges → new files) is the merge contract and is
> unchanged — merge by symbol/line-range, not by SHA.

Rule (owner): the DatabaseView split (`a04fad2`) is a separate behaviour-preserving commit
that must stay atomic. No further structural moves of these files without a reason recorded
here. This file lists exact old/new names and line ranges so a local agent that split the
same file differently can re-apply later changes.

## Split commit `a04fad2` — "Phase 1.1: split DatabaseView.tsx into behaviour-preserving modules"

BASE for the split: `a11a45af90610c83ed7ff91fbf14e8f1dbd6a414`.

| Old file | Old lines | New file | New lines (at split) | Contents |
|---|---|---|---|---|
| `src/renderer/components/DatabaseView.tsx` | 29–107 | `src/renderer/components/database-shared.tsx` (part 1) | 1–79 | `FilterOperator`, `SavedDatabaseView`, `VIEW_ICONS`, `PROPERTY_TYPES`, `PROPERTY_TYPE_LABELS`, `READ_ONLY_PROPERTY_TYPES`, `columnWidth`, `readOnlyCellValue`, `dateKey`, `calendarDays`, `statusClass`, `formatCellDate` |
| `DatabaseView.tsx` | 108–399 | `database-cells.tsx` | 1–298 | `StatusSelect`, `DateCell`, `DatabaseCell` |
| `DatabaseView.tsx` | 401–459 | `database-filters.tsx` (part 1) | 1–63 | `PropertyEditor` |
| `DatabaseView.tsx` | 461–559 | `database-shared.tsx` (part 2) | 81–179 | `viewLabel`, `normalizeFilters`, `normalizeSavedConfig`, `normalizeViews`, `filterOperators`, `FILTER_OPERATOR_LABELS` |
| `DatabaseView.tsx` | 561–625 | `database-filters.tsx` (part 2) | 65–129 | `FilterGroupEditor`, `FragmentRows` |
| `DatabaseView.tsx` | 20–27, 627–1471 | `DatabaseView.tsx` (new) | 1–26 + 28–874 | `Props` + `DatabaseView` component + import block |

Mechanical adjustments made in the same commit (no behaviour change):

- All moved top-level declarations gained the `export` keyword in their new files
  (they were module-private before; only `formatCellDate` was already exported).
- `database-filters.tsx` imports `useRef` (used by `PropertyEditor`).
- `DatabaseView.tsx` keeps only the symbols its body uses; imports are split across the
  three new modules. External API is unchanged: `export { DatabaseView }` (and the
  re-export path for `formatCellDate` now lives in `database-shared.tsx`).

Sizes at split: `DatabaseView.tsx` 52,948 B → later 54,669 B (Batch 1 edits),
`database-shared.tsx` 10,199 B → 12,094 B (Batch 1: `COLUMN_TYPE_ICONS`, `CALC_LABELS`),
`database-cells.tsx` 13,970 B, `database-filters.tsx` 8,495 B. All < 60 KB.

If your local split differs: map your files onto the old line ranges above, then re-apply
Batch 1 changes by symbol (they are all inside the table view JSX of `DatabaseView.tsx`,
the table block of `styles.css`, and two appended exports of `database-shared.tsx`).

## Batch 1 additions (commit for this batch, not structural)

- `src/renderer/styles.css` — table section rewritten in place (hairlines, header, quick
  actions, footer calc labels); tokens `--quick-bg` added to `:root` and light theme.
- `src/renderer/components/DatabaseView.tsx` — table JSX only (header type icons, OPEN/copy
  quick actions, footer calc label span; number-column width clamp 100 px moved into
  `columnWidth` in `database-shared.tsx`).
- `tests/e2e/table-parity.spec.ts` — new test file.
- No file was split, merged, moved or renamed in the Batch 1 build commit.

## Phase 1.1 — App.tsx split (commit `aa75c16`, 2026-12-02)

Required before editing App.tsx (>60 KB rule). Behaviour-preserving; run the full
suite after re-applying:

| Moved from App.tsx | New file |
|---|---|
| Lines ~22–58: `type SpecialView/View/TabKind`, `interface WorkspaceTab/NavigationHistory/Toast`, `function viewMatchesTab`, `const DEFAULT_SETTINGS` (verbatim) | `src/renderer/app-defaults.ts` (same names, now `export`ed) |
| Update-ready banner JSX + toast portal JSX (~original lines 1559–1577) | `src/renderer/components/AppBanners.tsx` — `AppBanners` component; JSX verbatim, `setUpdateReady(null)`/`setToast(null)`/`settings.notificationsEnabled` became props `onDismissUpdate`/`onDismissToast`/`notificationsEnabled` |

App.tsx call site: `<AppBanners updateReady={updateReady} onDismissUpdate={...}
toast={toast} onDismissToast={...} notificationsEnabled={settings.notificationsEnabled} />`
plus imports `from './app-defaults'` and `from './components/AppBanners'`.
If your local agent split App.tsx differently, re-apply the Batch 2 edits by symbol:
gallery CSS block (`.gallery-view`, `.gallery-card`, `.gallery-new-card`,
`.gallery-prop`), `DatabaseView` gallery JSX + `openRow` default-mode line.


## 2026-12-03 — BlockEditor.tsx split (>60 KB rule, Batch 4 prerequisite)

- **Old:** `src/renderer/components/BlockEditor.tsx` (64,824 bytes).
  Paste + keydown handlers lived at **lines 586–756** (`onPaste` 586–609,
  `onKeyDown` 610–756) inside the `BlockEditor` component; `moveBy` followed at 758.
- **New:** handlers moved **verbatim** (plus 2-space indent) into
  `src/renderer/components/block-editor-interactions.ts` as
  `createPasteHandler(ctx)` / `createKeyDownHandler(ctx)` with the
  `InteractionContext` interface (the ~30 closure members the handlers used).
  `BlockEditor.tsx` builds `interactionCtx` right after `moveBy` and keeps
  `const onPaste/onKeyDown = create*(interactionCtx)` — JSX call sites unchanged.
- `BlockEditor.tsx` is now 56,643 bytes. Behaviour-preserving: suite 0/94/0 on the
  split commit itself. Re-apply future keyboard/paste changes in
  `block-editor-interactions.ts`, not in `BlockEditor.tsx`.

## 2026-12-03 — vault.ts split (>60KB rule, Batch 5 prerequisite)

- **Old:** `src/shared/data/vault.ts` (88,034 bytes) — one file held row types,
  normalizers, mappers, migration, settings/meta accessors and the `Vault` class.
- **New (behaviour-preserving moves):**
  - `src/shared/data/vault-helpers.ts` (~23.7 KB): row interfaces (PageRow, BlockRow,
    AssetRow, …), `VaultError`, `DatabaseRowAppearance`, mappers (`mapPage` …),
    normalizers (`normalizeBlockData`, `normalizeDatabaseColumns`, …), asset hash
    helpers, `SCHEMA_VERSION`, plus extracted pure functions
    `readAppMeta/writeAppMeta`, `readSetting/writeSetting/mergeSettingValues`,
    `readVaultStatus` (former `Vault` method bodies verbatim, `this.db` → param).
  - `src/shared/data/vault-migrate.ts` (~8.7 KB): former private methods
    `migrate`, `addColumnIfMissing`, `backfillRowPages` → `runVaultMigration(host)`
    with a structural `VaultMigrationHost` (db / transaction / createPageInside /
    seedWorkspace). Call sites unchanged: `Vault.migrate()` is now a thin wrapper.
  - `vault.ts` keeps the `Vault` class + wrappers, now 59,429 bytes (<60 KB).
- Public API unchanged: `export { SCHEMA_VERSION, VaultError }` +
  `export type { DatabaseRowAppearance }` still resolve from `vault.ts`.
- Suite on the split commit itself: verify 0, E2E 101/101, security:audit 0.
  Re-apply future schema changes in `vault-migrate.ts` (version bump in
  `vault-helpers.ts`) and row/normalizer changes in `vault-helpers.ts`.
