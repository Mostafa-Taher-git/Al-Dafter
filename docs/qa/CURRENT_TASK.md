# CURRENT_TASK.md — Phase 1: Live Notion CDP Tokens & Covers, Real `Customize layout`, Quick Bug Fixes & `release/` Cleanup

**Phase:** 1 of 4 (STRICTLY scoped to Phase 1 — do NOT start Phase 2 Radix migration, Phase 3 TanStack/dnd-kit, or Phase 4 BlockNote yet)
**Branch rule:** Stay strictly on the current branch (`main`). Local commit ONLY — do NOT create a new branch and do NOT `git push`.
**Guardrails:** Follow `AGENTS.md` strictly (zero AI, zero auth/accounts, zero cloud backend, preserve 4 non-erasable core views `Home | Graph | Library | Meetings`, keep cover height locked at `clamp(320px, 40vh, 380px)`, keep transparent logo, keep fluid width + Full width toggle, keep custom offline sidebar footer, keep transparent resizable whiteboard).

---

## Pre-Extracted Live Notion Desktop CDP Assets (Ready in Repo)

The Lead Architect has already connected to Live Notion Desktop (`127.0.0.1:9223`) and extracted:
1. **CSS Tokens:** `docs/qa/notion-tokens-extracted.json` (distilled from 765 light-theme & 588 dark-theme live Notion CSS variables).
2. **Authentic Offline Cover Gallery:** 47 optimized authentic Notion Cover Gallery images in `src/renderer/public/covers/notion-gallery/` with structured metadata in `docs/qa/notion-cover-gallery-manifest.json` (`Color & Gradient`, `James Webb Telescope`, `NASA Archive`, `Artemis II`, `The MET Museum`, `Rijksmuseum`, `Japanese Prints`, `Hudson River School` — zero `texturelabs` or dark placeholders).

---

## Ground-Truth Audit Findings to Fix in Phase 1

### 1. Live Notion CSS Tokens & Light-Mode Popover Fix (`src/renderer/styles.css`)
- Align `:root` (dark) and `:root[data-theme='light']` tokens in `src/renderer/styles.css` with `docs/qa/notion-tokens-extracted.json` (`--bg`, `--sidebar`, `--panel`, `--panel-raised`, `--menu-bg`, `--menu-shadow`, `--text`, `--text-strong`, `--muted`, `--faint`, `--line`, `--line-strong`, `--hover`, `--blue`).
- **Critical Light-Mode Bug Found:** Multiple menus/popovers hardcode `background: #252525` and dark-only border shadows (`rgb(56 56 54)`), rendering black boxes in Light theme:
  - `.sidebar-page-menu`, `.page-appearance-menu`, `.customize-layout-panel`, `.cover-menu`, `.backlinks-popover`, `.icon-picker`, `.icon-picker-skin-popover`, `.block-menu`, `.block-submenu`, `.format-toolbar-panel`, `.format-type-menu`, `.property-editor`, `.layout-apply-menu`, `.notion-select-menu`.
- Replace all hardcoded `#252525` menu backgrounds and dark-only ring shadows with `var(--menu-bg)` (or `var(--panel-raised)`) and `var(--menu-shadow)` so BOTH Dark and Light themes match live Notion Desktop cleanly.

### 2. Authentic Offline Notion Cover Gallery (`src/renderer/components/editor-shared.tsx`, `src/renderer/components/Editor.tsx`, `src/renderer/styles.css`)
- Wire the 47 authentic covers from `docs/qa/notion-cover-gallery-manifest.json` (`/covers/notion-gallery/*.jpg`) into the Cover Picker's **Gallery** tab grouped by Notion's real sections:
  - **Color & Gradient:** Core Notion solid colors (`COVER_SOLIDS`) + the 7 authentic Notion gradient images (`/covers/notion-gallery/gradients-01.jpg` .. `gradients-07.jpg`).
  - **James Webb Telescope** (4), **NASA Archive** (8), **Artemis II** (4), **The MET Museum** (8), **Rijksmuseum** (6), **Japanese Prints** (6), **Hudson River School** (4).
- Preserve backward compatibility for existing cover URLs (`/covers/ideas.jpg`, `/covers/notion/space-1.jpg`, etc.) so existing pages in user vaults never break.
- **Keep cover banner height LOCKED at `clamp(320px, 40vh, 380px)` on desktop** (and proportional on mobile).
- Every thumbnail in the Cover Gallery MUST load with `naturalWidth > 0`, and selecting any cover must persist across reload.

### 3. Real, Zero-Mock `Customize layout` (`src/renderer/components/LayoutEditor.tsx`, `src/renderer/App.tsx`, `src/renderer/components/Editor.tsx`, `src/renderer/styles.css`)
Live audit of `v0.9.1` exposed 6 real defects in `LayoutEditor.tsx`:
1. **Dead Section Inspector:** Clicking any canvas section (`Heading`, `Property group`, `Page discussions`, `Content`) sets `selected` and highlights the section in blue, yet the right sidebar never changes!
   - **Fix:** When a section is selected, render a real Module Inspector in the right `<aside className="layout-settings">` with a `← Page settings` back button:
     - **Heading inspector:** Controls for `showIcon` (Page icon), `showCover` (Page cover), `showDescription` (Page description), `backlinks` (`popover` | `expanded` | `off`), and `subpages` (`list` | `off`).
     - **Property group inspector:** Control `propertiesMode` (`list` | `pinned` | `hidden`), plus for EVERY real column in `database.columns`:
       - Visibility (`always` = Always show | `hideWhenEmpty` = Hide when empty | `alwaysHide` = Always hide)
       - Pin to heading toggle (`pinned`)
       - Reorder buttons (Move up / Move down) updating `order`
       - Button to move Property group to/from side panel (`panelSections`).
     - **Page discussions inspector:** Select `discussions` (`expanded` | `minimal` | `off`) and move to/from side panel.
     - **Content inspector:** Toggle `fullWidth` (Full width), `smallText` (Small text), and `locked` (Lock page).
2. **Dead `+` Add Module Button:** When all 4 sections are already present, clicking `.layout-add-module` does nothing!
   - **Fix:** Allow removing optional sections (`properties`, `discussions`) via a subtle remove button on the section header (or in the inspector), and make clicking `+` open a real menu of available/removed modules (or clearly show disabled state `"All modules added"` with `disabled` attribute when none can be added).
3. **Broken `+ Add to panel` Button:** Starts with `panelOpen = true`, so clicking `+ Add to panel` actually collapses the drop zone!
   - **Fix:** Make `+ Add to panel` open/show an actionable module picker (buttons to add `Property group` or `Page discussions` directly into `panelSections` with one click, in addition to drag-and-drop), plus keep the `↩` button to move items back to the main page canvas.
4. **Hardcoded Fake Preview Values:** `Heading` hardcodes `"No backlinks"` and `Property group` hardcodes `"Empty"` for every property.
   - **Fix:** Pass real backlinks count and (when editing a database layout) real database rows into `LayoutEditor` so `Preview:` lets the user pick actual database rows and displays that row's **real** property values live in `Property group`, and shows real backlinks count in `Heading`!
5. **Top-Left Visual Overlap Glitch in `.layout-editor-topbar`:** Live screenshot of `LayoutEditor` revealed two small stray overlapping circles at top-left (`~4px, 4px`) sitting on top of the page title in `.layout-editor-topbar`.
   - **Fix:** Inspect the live DOM at `(8, 8)` when `LayoutEditor` is open, identify the offending element/pseudo-element/z-index bleed, and eliminate it cleanly so `.layout-editor-topbar` is spotless.
6. **Apply Dropdown & Escape Handling:** `.layout-apply-menu` must close on outside click and Escape (and use `var(--menu-bg)`), and pressing Escape in `LayoutEditor` (when no menu is open) should cleanly dismiss/cancel.
7. **End-to-End Wiring:** Verify that `Editor.tsx` and `DatabaseView.tsx` honor every `PageLayout` setting saved via `Apply` (`showIcon`, `showCover`, `showDescription`, `backlinks`, `subpages`, `discussions`, `propertiesMode`, per-property `visibility`/`pinned`/`order`, `structure`, `sections`, `panelSections`, `fullWidth`, `smallText`, `locked`, `propertyIcons`, `inlineComments`, `databaseTemplates`) and persist across reload!

### 4. Database Quick Fixes, Menus, Hover States & Alignment (`src/renderer/components/DatabaseView.tsx`, `src/renderer/styles.css`)
- **Embedded Database Alignment:** When a database is embedded on a standard-width page (not `fullWidth`), align `.database-view.is-embedded` cleanly with the page header/content column (`max-width: min(100%, 1000px); margin: 0 auto; padding: 0 56px`, responsive on mobile) so the database title (`Courses`) and view tabs line up horizontally with the page title (`Student Graphic`), and expand cleanly to full width when `Full width` is enabled!
- **Remove Dead Control:** Remove the permanently-disabled `New data source` button from the `+` Add view popover.
- **Wire `New ▾` Split-Button Caret (`new-button-caret`):** Clicking the caret next to `+ New` must open a real dropdown menu (`New page`, `Save first row as template`, any saved template `New from "..."`, `Delete template`), closing on click-away and Escape — NOT just duplicating `+ New`.
- **Click-Away & Escape Dismissal for ALL Database Menus:** Ensure `cardMenuRowId` (`board-card-menu`), `columnMenu` (`column-popover`), `titleMenuOpen` (`database-title-menu`), `iconMenuOpen` (`database-icon-popover`), `viewMenuFor` (`view-tab-menu`), and all `toolbarPopover` menus cleanly dismiss on outside click AND Escape.
- **Gallery Card Context Menu & Hover Actions:** Give Gallery cards hover action pills (Side peek + `•••`) and right-click context menu (`Open page`, `Open in side peek`, `Duplicate`, `Copy link`, `Delete`), matching Board cards.
- **Verify Zero Console / Page / UI Errors:** Zero `console.error`, zero `pageerror`, zero UI error banners across normal page, database views (Board, Gallery, Table), Cover Gallery, and `Customize layout`.

### 5. Resolve `release/` Lock & Clean Stale Untracked Workspace Clutter
- `release/` is now unlocked. Delete stale untracked directories from the repository root (`out-082*`, `out-083*`, `out-084*`, `out-clean`, `out-final`, `out-fix*`, `out-master`, `out-merge*`, `out-rel*`, `out-sb*`, `out-ui*`, `rel080`, `rel081`, `rel083`, `release-090`, `release-091`, `test-results-*`). Keep only normal `out/`, `release/`, `test-results/`.
- Verify `npm run package:win -- --publish never` builds cleanly directly into `release/` without any lock error.

---

## Verification & Acceptance Criteria (Must All Pass Before Reporting Done)

1. `npm run typecheck` — 0 errors.
2. `npm test` — all unit tests pass (add unit tests covering `LayoutEditor` real controls & new Cover Gallery manifest).
3. `npm run build` — clean main/preload/renderer/OTA/MCP builds.
4. E2E tests pass with zero `console.error` and zero `pageerror`:
   `PLAYWRIGHT_BROWSERS_PATH="D:/playwright-browsers" npm run test:e2e -- --workers=1`
   (Add E2E assertions for: authentic Cover Gallery loading `naturalWidth > 0` + 40vh cover height preserved; `Customize layout` section inspector changing right panel, `+ Add to panel` moving modules, per-property visibility/pinning persisting across reload; `New ▾` split menu; Light theme popovers not dark `#252525`.)
5. `npm run package:win -- --publish never` succeeds cleanly into `release/` + `node scripts/packaged-smoke.mjs` passes.
6. `npm run security:audit` passes + `npm audit --audit-level=high` reports 0 high/critical.
7. Commit all Phase 1 changes cleanly on `main` (local commit ONLY — do NOT push, do NOT create a branch).
8. Report back concisely with commit SHA, files changed, and exact verification outputs.
