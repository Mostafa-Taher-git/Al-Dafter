# Spec card — Modals & peeks (Batch 3)

Scope: App peek substrate (main page + peek coexist), inline-DB peek wiring, ConfirmDialog
for property deletion, plus verification of Quick Find and the Settings shell.
Registry deviations untouched.

Evidence legend: REFERENCE = `/reference`-era measured (NOTION_BENCHMARK.md) · TEXT =
official help wording (behaviour only) · VISION = walkthrough frame (identity/order only,
never a number) · PROVISIONAL = prior app value flagged · MISSING = no source, absent
from CSS / listed in MISSING_REFERENCES (B3-1).

## Sources studied (batch-3 scope only)

| Source | Tag | Where |
|---|---|---|
| NOTION_BENCHMARK.md peek/Quick Find/settings lines (`/reference`-era) | REFERENCE | benchmark L460–461, L508/520/531, L742 |
| Gallery walkthrough YT `RNkpc84wYn8` frames (center peek + delete-property dialog) | VISION | `.parity/site/help-galleries/frames/` |
| Existing passing tests (shell.spec Quick Find, v040 settings) | DOM | `tests/e2e/` |

No new site study (per review rule 5: study only what the component needs).

## A. Peek substrate (the actual gap — B2-Q1)

Notion behaviour: opening a row/card **never replaces the page you are on** — the peek
opens over it (side or center) and both editors stay live. AL-Dafter previously shared
one `detail` state, so an inline-DB peek hijacked the main pane (full-page fallback).

Implemented:
1. New `peekDetail` state + `peekRequestRef`; `detail` stays the main page. [TEXT/behaviour + REFERENCE: peek exists beside main content]
2. All editor mutations take an explicit bound target (`bindEditorHandlers(detail|peekDetail)`); state writes route via `applyFreshDetail`/`applyDetailPatch` (peek id first, then `activePageIdRef`). [behaviour-preserving refactor]
3. `refreshActiveDetail` is peek-aware (undo/redo after a peek edit refreshes the peeked page). [behaviour]
4. `openPeek` loads only `peekDetail`; `closePeek` clears only the peek; `openPage/openDatabase/openSpecial` clear both. [behaviour]
5. Embedded (inline) DatabaseView receives `onOpenPeek` again — inline table/board rows → side peek, inline gallery cards → center peek, over the page. Resolves QUESTIONS.md B2-Q1. [REFERENCE: gallery default center; table/board default side = existing shipped default — Notion's *board* default is MISSING (B3-1)]
6. Peek geometry unchanged (already REFERENCE-measured): side = 50% split, 12 px resizer, sidebar hidden (`has-side-peek`); center = 975×649, r12, backdrop `rgba(15,15,15,.8)`, shadow per benchmark.

## B. Confirm dialogs

7. New `ConfirmDialog` (alertdialog, backdrop click/Escape cancels) shown before
   **Delete property** with copy `Delete this property for everyone on this database?`
   + `Cancel` / red `Delete`. [TEXT+VISION: walkthrough delete-property dialog; layout identity VISION]
8. Geometry (backdrop opacity, card width/padding/radius, red colour) = PROVISIONAL —
   styled from existing app dialog tokens + `--danger`; no measurement exists → B3-1.

## C. Quick Find / Settings shell (verified, already built)

9. Quick Find: 1006×700, r20, exact shadow, 16 px input, focused combobox,
   `aria-activedescendant` result cursor. [REFERENCE — asserted in shell.spec.ts]
10. Settings shell: `height: min(82vh, 720px)`, locks background/resizer, internal
    scroll. [REFERENCE — v0.4 pass; asserted in v040-regressions/spec]

## Not implemented (no trustworthy source)

- Confirm-dialog exact geometry/colour, board-view default peek mode, Quick Find /
  Settings / side-peek **reference images for side-by-side compare** (Desktop-only UI,
  no public source) → B3-1; compare PNG covers center peek + delete dialog (walkthrough
  frames, layout-level) — geometry for the rest is test-asserted only.
