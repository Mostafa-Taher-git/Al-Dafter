# Frontend Architecture — v0.3.0 (Phase 3, ADR-0002)

React 19 + TypeScript (strict) + Vite 8. Single window, no router or server; all
state is local and every mutation goes through Tauri IPC.

## Structure

```
src/
├── App.tsx                             # ThemeProvider + AppShell
├── main.tsx                            # React root, imports plain CSS
├── features/
│   ├── theme.tsx                       # Theme context (light/dark, localStorage)
│   ├── shell/AppShell.tsx              # Data loading, navigation mode, mutations
│   ├── workspace/Sidebar.tsx           # Workspace/space rename/delete + mode switcher
│   ├── databases/
│   │   └── DatabaseWorkspace.tsx       # DB builder, Schema & Tags studio, 6 views
│   └── objects/
│       ├── SpaceView.tsx               # Composer, folder manage/filter, linked DB views
│       ├── TrashView.tsx               # Trashed objects browser + restore
│       ├── ObjectEditor.tsx            # Markdown editor + placements panel
│       └── ObjectMetadataPanel.tsx     # Tags, custom properties, relations & backlinks
├── lib/
│   ├── api.ts                          # Typed invoke() wrappers for every command
│   ├── types.ts                        # TS mirror of model.rs (camelCase)
│   ├── folders.ts                      # Tree, flatten, path, subtree helpers
│   ├── format.ts                       # Title/type/date formatting
│   └── views.ts                        # Kanban grouping, calendar month, date spans
└── styles/index.css                    # Design tokens, layout, components
```

## State and data flow

- `AppShell` owns the loaded workspaces, spaces, folders, object list, type registry
  and the selected object detail. Child components are controlled via props and
  callbacks — no hidden stores.
- Effects load data when the selected workspace/space changes, with cancellation
  guards so stale responses cannot overwrite newer selections.
- Every mutation calls `api.*`, then reloads the affected list/detail so the UI
  reflects database state instead of optimistic guesses.
- Errors from Rust are displayed in a banner; there are no silent fallbacks and no
  sample/mock data.

## IPC contract

`src/lib/api.ts` is the only place that calls `invoke`. Keys are camelCase and map
to Rust snake_case parameters; models deserialize as camelCase (`serde(rename_all)`)
into `src/lib/types.ts`. `ObjectDetail` and `ObjectListItem` nest the object record
under `object` so placement metadata cannot shadow object fields.

## UI notes (Phase 2)

- Sidebar: workspace `<select>`, space navigation, inline create forms.
- Composer: type picker (12 built-ins + custom), title, folder target, create.
- Folder bar: All / Root / folder subtree chips, create-folder form with parent.
- Object list: type badge, alias-aware title, archive state, updated time.
- Editor: Markdown source textarea, save/duplicate/archive/trash, placements list
  with link/unlink and “Move home” restricted to a different space.
- Theme: CSS custom properties; `data-theme="dark"` on the root.
- Arabic-friendly inputs use `dir="auto"`; full i18n/RTL is Phase 11.

## Styling

Plain CSS with variables in `src/styles/index.css` (no Tailwind dependency). Layout
uses flex/grid, logical properties (`margin-inline-start`, `border-inline-end`) and
a two-column main/editor split that collapses under 980px.

## Tests and build

- `npm test` — Vitest (node env) for pure helpers: folder tree/cycle/subtree and
  display formatting.
- `npm run typecheck` — `tsc --noEmit` over `src/` and Vite/Vitest configs.
- `npm run build` — Vite production bundle into `dist/`, consumed by Tauri.
- No browser/E2E automation yet; tauri-driver is planned once a suitable CI display
  is available (see `docs/testing/known-limitations.md`).
