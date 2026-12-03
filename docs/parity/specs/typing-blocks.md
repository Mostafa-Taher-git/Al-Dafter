# Spec card — Typing & blocks (Batch 4)

Sources captured 2026-12-03 (lean, current-batch only — no broad site study):
- `https://www.notion.com/help/writing-and-editing-basics` → `.parity/site/help-writing/summary.json` (TEXT)
- `https://www.notion.com/help/keyboard-shortcuts` → `.parity/site/help-shortcuts/summary.json` (TEXT)
- AL-Dafter baseline tests: `tests/e2e/editor.spec.ts` (block shortcuts, multi-block selection, undo)

## A. Line-beginning markdown (both help pages, TEXT)

| Shortcut | Result | Evidence |
|---|---|---|
| `*`, `-`, `+` + space | bulleted list | TEXT |
| `1.`, `a.`, `i.` + space (also `1)`) | numbered list | TEXT |
| `[]` (+ space; no space inside brackets) | to-do checkbox | TEXT |
| `#`, `##`, `###` (+`####`) + space | H1/H2/H3(/H4) | TEXT |
| `>` + space | **toggle list** | TEXT (both pages) |
| `"` + space | quote block | TEXT (both pages) |
| `---` + space | divider | TEXT |
| `` ``` `` + space | code block | TEXT (shipped baseline) |
| `# >` etc. | toggle heading | shipped baseline (kept) |

**Conflict (documented):** AL-Dafter previously mapped `>` → quote. Current official help
(both pages) maps `>` → toggle and `"` → quote. Help TEXT wins; `editor.spec.ts` updated
(see REVIEW Batch 4). `/reference` screenshot of Notion `>` typing would re-confirm → B4-1.

## B. Inline markdown while typing (TEXT)

`**bold**`, `*italic*`, `` `code` ``, `~strike~` convert when the closing marker is
typed at the end of the block. Chromium execCommand emits `<b>/<i>/<code>/<strike>`.
After conversion the caret continues as plain text (ZWSP anchor, stripped at save —
implementation detail, no content pollution).

## C. Enter / Backspace / Tab (TEXT + word-processor baseline)

- Enter → new block; Shift+Enter → line break inside the block (TEXT).
- Backspace at start of a non-paragraph → becomes text (shipped baseline).
- Backspace at start of a paragraph → merges with the previous block
  (word-processor baseline: help intro "works as simply as any word processor").
- Tab / Shift+Tab indent / un-nest lists (TEXT; shipped, tested).
- Empty list item + Enter exits to paragraph (shipped baseline).

## D. Selection model — "Edit and move blocks" (TEXT, keyboard-shortcuts help)

- Esc → select the current block; Esc again → clear selection.
- Ctrl+A once → the block the cursor is in; again → all blocks on the page.
- Shift+Up/Down → expand selection by block; plain arrows → move selection.
- Backspace/Delete → delete block-level selections (Ctrl+D duplicates — shipped).
- Caveat: full-content selections made by other means (e.g. select-all-then-Delete
  automation) keep deleting text, not blocks — block deletion requires the keyboard
  block-selection flow (`blockSelectionActive` guard).

## E. Ctrl+Shift+0..8 (TEXT, Windows/Linux mapping)

0 text · 1–3 headings · 4 to-do · 5 bullet · 6 numbered · 7 toggle · 8 code.
(9 = turn into page — not implemented, see not-implemented list.)

## F. Slash menu (TEXT)

- `/h1 /h2 /h3 (/h4)` jump straight to that heading (alias).
- `/turn`, `/color` open the Turn into / Color submenu (auto-open on query).
- `/delete`, `/duplicate` act on the current block (≥3-char query prefix).
- `/bullet`, `/heading`, block inserts, page/database links — shipped baseline.

## G. Paste (shipped baseline; no help source for markdown-on-paste)

Plain text → one block per line; HTML → structured blocks; images/files → upload;
custom clipboard MIME round-trips blocks. No official statement found for auto-parsing
markdown on paste → behaviour unchanged (no guess).

## H. Undo/Redo & Arabic RTL — shipped, covered

Ctrl+Z/Y (Phase-2 tests + `tests/history.test.ts`), Arabic RTL (`v050.spec.ts` RTL test).

## Not implemented (Batch 4)

- `Ctrl+Shift+9` turn-into-page.
- Word/character count in the selection menu (help mentions it; menu shows block type —
  count needs a reference for placement/format → B4-2 if pursued).
- Spell check settings (Electron spellcheck is platform-level; no parity source).
- `/color` history, `/turn` "recently used" ordering (menu order = shipped groups).

## Test evidence

`tests/e2e/typing-parity.spec.ts` (7 tests) + updated `tests/e2e/editor.spec.ts`
(`>` now asserts toggle). No compare PNGs: typing is keystroke-evidenced (per Batch-4
method note in NOTION_BENCHMARK — "AL-Dafter behavior is covered directly by E2E").

## I. Inline `:emoji` shorthand (Batch 6, help TEXT — customize doc)

"Type `:` followed by the name of the emoji you want, like `:fire` for 🔥."
Implemented: word-boundary `:` trigger (never fires after "Note:"), searchable
shortcode menu (curated map in `emoji-shortcodes.ts`, help examples `:fire`,
`:clapping` verified), Enter/click inserts the glyph and removes the `:query`.
Custom emoji upload = workspace library → B5-5 (OWNER_DECISION).
