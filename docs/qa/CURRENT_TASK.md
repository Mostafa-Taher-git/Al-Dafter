# CURRENT_TASK.md — Pass M: Circular get-started icons with overflow + mobile chrome cleanup

> **Work on `main` with LOCAL commits only. NO push, NO tag, NO version bump, NO release.**
> Current HEAD is `7bc979a` (`v0.11.0` published). The Lead Architect will QA and handle git push later.
> Read `AGENTS.md` first. Do not regress any locked rule (4 core views, 40vh cover, offline footer, Radix overlays, BlockNote editor, transparent whiteboard, no AI/auth/cloud).
> Report back to the Lead Architect thread `bbf5d9f7-69cb-4f29-b7c0-c32a1e50b553` via `t3_thread_send` when the commit is in and all gates pass.

---

## Scope A — Get-started bar becomes Notion-style circular icons (desktop + mobile)

**File:** `src/renderer/components/Editor.tsx` (the `isBlank` block around lines 550–603), `src/renderer/styles.css` (`.get-started*` rules).

Current UI: text pills `Database`, `Templates ▾`, `Import`, `•••` (menu: Whiteboard, Form, Add comment, Customize layout).

Target UI: one centered row of **circular icon-only buttons with hover tooltips**, under the existing `Get started with` label.

1. **Exactly 7 items, in this order:**
   1. `Database` — database icon — calls the existing `onCreateDatabase()`.
   2. `Meeting notes` — inserts `TEMPLATES` "Meeting notes" blocks directly (no dropdown).
   3. `Project plan` — inserts "Project plan" blocks directly.
   4. `Weekly review` — inserts "Weekly review" blocks directly.
   5. `Import` — upload icon — calls the existing `onImport?.()`.
   6. `Whiteboard` — inserts `{ kind: 'whiteboard', data: { elements: [] } }`.
   7. `Form` — inserts the existing Form block sequence.
2. **Remove** the `Templates` dropdown button, the visible text labels, the `Add comment` menu item and the `Customize layout` menu item from this bar. (Customize layout stays available everywhere else it exists today.)
3. Each button is a **circle**: ~34px desktop / ~38–40px mobile, `border: 1px solid var(--line-strong)`, `border-radius: 50%`, `background: var(--panel-raised)`, centered 16–18px Lucide icon, hover `var(--hover)`, visible `:focus-visible` ring. Use lucide icons (e.g. `Database`, `CalendarDays`, `ListChecks`, `CalendarCheck2`, `Upload`, `PenTool`, `ClipboardList`) and keep `aria-label` = the label above.
4. **Hover tooltip** with the label on every circle. Use the existing `NotionTooltip` from `RadixUI.tsx` (`side="top"`), so it is keyboard + screen-reader friendly.
5. **Responsive overflow (owner-specified behavior):** when the row has room for all 7, show all 7 inline with **no** dots. When the available width is too small, show a circular `•••` button (`aria-label="More get started options"`) and move only the items that do not fit into its popover (icon + label rows are fine inside). Never clip, wrap to a second line, or hide items without a way to reach them. Measure the real container width with a `ResizeObserver` (account for gap + the overflow button) and re-render on resize; handle RTL by measuring client width, not left/right offsets.
6. Keep the bar centered and above the floating bottom bar on mobile; the existing `.get-started` positioning rules stay. Remove now-unused `template-wrap`/`ChevronDown` code only if nothing else uses it.

**Acceptance:** blank page at 1280px shows 7 circles; hovering shows each tooltip; clicking each item performs its action; at 320–360px width the `•••` appears and every item remains reachable; zero `Add comment` / `Customize layout` inside this bar.

---

## Scope B — Mobile chrome cleanup (<= 760px only; desktop untouched)

**Files:** `src/renderer/components/mobile/MobileTopPills.tsx`, `src/renderer/components/Topbar.tsx` (mobile page row ~line 421), `src/renderer/mobile.css`, `src/renderer/components/editor/BlockNoteWorkspaceEditor.tsx`.

1. **One logo-only sidebar toggle, like desktop.** In the mobile hub top pill bar, remove the workspace avatar button + workspace popover menu (Settings/Trash/Help/sync entries) AND the `PanelLeft` drawer trigger. Replace both with a single AL-Dafter logo button (`src/renderer/assets/al-dafter-logo.png`), ~30–34px, `aria-label="Open sidebar"`, that opens the mobile sidebar drawer. No sync dot, no workspace menu. (Settings/Trash/Help remain reachable from the sidebar footer.)
2. **Page header:** in the mobile 48px page row, remove the `PanelLeftOpen` sidebar trigger and use the same logo-only `Open sidebar` toggle (keep the back chevron). Both surfaces must use the same shared small component / class so they never drift.
3. **Remove the `/` slash trigger on mobile:**
   - Do not mount the `SuggestionMenuController triggerCharacter="/"` when the mobile shell is active (`window.innerWidth <= 760`, tracked with a resize listener/media query). Keep the `@` mention and `[[` page-link controllers working.
   - Typing `/` in the mobile editor must insert a literal slash with NO `Block types` menu, NO `notion-slash-menu`.
   - On mobile only, the empty-paragraph placeholder must not mention `/` (BlockNote default is `Enter text or type "/" for commands`). Use the `dictionary`/`placeholders` option (e.g. `Enter text…`); desktop keeps the current hint. No placeholder flash of the old text.
4. Do not change any other mobile or desktop surface. Keep the pill nav (`Home/Graph/Library/Meetings/Inbox`), floating bottom bar, editor toolbar, sheets, RTL rules and the hidden-behind-IME rules intact.

**Acceptance:** at 390x844 the hub starts with one logo button that opens the drawer; no workspace avatar/menu, no `PanelLeft` buttons anywhere on mobile; page view header has back + logo only; typing `/` shows no slash menu and the placeholder contains no `/`; `@` and `[[` still open their menus; at 800px width the desktop top bar and breadcrumbs are unchanged.

---

## Tests to update/add (must stay strict, never weaken)

- `tests/e2e/letter-i.spec.ts` — the get-started test clicks `Meeting notes` directly (no `Templates` menu) and `Database` by aria-label.
- `tests/e2e/blocknote-whiteboard.spec.ts` — click the circular `Whiteboard` button directly (it fits inline at the default window), not the overflow menu.
- `tests/e2e/ui-upgrade.spec.ts` — peek/get-started assertions switch from visible text to the 7 aria-labelled buttons and assert `Add comment` / `Customize layout` are absent from `.get-started`; empty-page restore test unchanged.
- `tests/e2e/mobile-shell.spec.ts` — delete the workspace-menu assertions; assert the logo toggle opens the drawer, the page header uses the logo toggle, and no workspace avatar menu exists.
- Add `tests/e2e/get-started-icons.spec.ts` (desktop): 7 circles visible at 1280, tooltip on hover, all-fit = no `More get started options`; resize to 340px → overflow button appears, every item is reachable from it, no horizontal scroll.
- Add a mobile assertion (existing mobile spec or new): typing `/` produces text and no `.notion-slash-menu`; `@` still opens its menu; placeholder has no `/`.
- Update `AGENTS.md` (short Pass M bullet) and `docs/qa/QA_REPORT.md` with the verdict/evidence. `NOTION_BENCHMARK.md` only if a measured number changes.

## Gates (report exact output)

```
npm run typecheck
npm test
npm run build
npx playwright ... test --workers=1   (full suite, Node 24, ELECTRON_RUN_AS_NODE cleared)
npm run security:audit
npm audit --audit-level=high
```
No lint script exists — never claim lint.

## Report back

Commit locally with a clear message (suggested: `feat(chrome): circular get-started icons with overflow and mobile logo sidebar toggle`), leave the tree clean, and send the Lead Architect: commit SHA, files changed, exact gate results, proof screenshots under `%TEMP%\al-dafter-pass-m-proof\` (outside the repo), and any nuance/limitation. Then stop; do not push or bump anything.
