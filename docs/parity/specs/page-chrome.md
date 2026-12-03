# Spec card — Page chrome (Batch 5)

Sources captured 2026-12-03 (current-batch features only):
- `notion.com/help/customize-and-style-your-content` → `.parity/site/help-customize/` (TEXT)
- `notion.com/help/comments-mentions-and-reminders` → `.parity/site/help-comments/` (TEXT)

## A. ••• menu (customize doc, TEXT)

- Menu groups: **Appearance & layout** (font, small text, full width, table of
  contents, page discussions, inline comments, layout controls), More, etc.
- Font: Default / Serif / Mono ✓ (shipped).
- Small text ✓, Full width ✓, Lock page (shipped extra).
- **Page discussions** on/off — NEW (page field `pageDiscussions`, default on):
  hides the page comments section and comment affordances. [help TEXT]
- **Show backlinks** on/off — NEW (page field `showBacklinks`, default on):
  hides the `N backlinks` chip. [help TEXT: ••• → Customize page → Show backlinks]
- Table of contents toggle: listed but effect not described → not implemented
  (B5-3); inline comments display styles (Default/Minimal) are database-layout
  features → not implemented (B5-4).

## B. Page icons (customize doc, TEXT)

- Every page has an icon (emoji or uploaded image), top-left + sidebar ✓.
- Hover top → Add icon; click existing icon → picker with **Emoji / Icon /
  Upload** tabs + **🔀 shuffle** + **Remove** ✓ (IconPicker ships all four).
- Uploaded icon ideal 280×280 (help TEXT; no pixel assertion — image content).
- Workspace custom-emoji library on upload — not implemented (B5-5, workspace
  feature; local-only app).

## C. Cover art (customize doc, TEXT)

- Add cover / Change cover / Remove ✓; menu tabs **Gallery, Upload, Link** ✓
  (shipped: bundled gallery gradients/solids/patterns + upload + URL link).
- Unsplash search (1M photos) — online service; offline app → not implemented
  (B5-6, deliberate).
- Cover position, hover actions ✓ (editor.spec / v050 geometry tests).

## D. Comments & mentions (comments help, TEXT)

- Top-of-page comments with @mentions, reply, **edit, delete, resolve/reopen**,
  resolved filter ✓ — PageComments ships all (test coverage: comments spec).
- `@page` mention creates a hyperlink + automatic backlink ✓ (backlinks test).
- Person mentions = cloud/account feature → OWNER_DECISION (excluded).
- **ctrl+shift+M** adds a comment to the selection — NEW shortcut: focuses the
  page comment composer (inert while Page discussions are off). [help TEXT]

## E. Backlinks (customize doc, TEXT)

- `N backlinks` chip under the cover; popover lists sources → open ✓.
- Shown/hidden by the new Show backlinks toggle ✓ (persisted per page).

## F. Subpages (comments help + shipped)

- "Link to page" creates a sidebar subpage ✓ (slash `/page`, tests).
- @-mentioning a page does NOT nest it (help distinction) ✓ — mention inserts
  an inline link, not an InlinePageBlock.

## G. Breadcrumb (shipped)

- v050 slash-breadcrumb + navigation tests cover page-title breadcrumbs;
  no new behaviour in help sources this batch.

## Test evidence

`tests/e2e/page-chrome.spec.ts` (2 tests): both Appearance toggles persist across
reload; ctrl+shift+M focuses the composer and is inert when discussions are off.
Schema bump v8→v9 (page_discussions, show_backlinks columns) — version assertions
in vault.test/p2p-vault.test updated to 9 (documented in REVIEW Batch 5).

## Not implemented (with reasons)

B5-3 table-of-contents toggle (effect undescribed) · B5-4 inline-comment display
styles (database layout) · B5-5 workspace emoji library (cloud) · B5-6 Unsplash
(online) · foreground text color + ctrl+shift+H repeat-color (styling feature
absent entirely — needs its own batch; help TEXT logged in MISSING).
