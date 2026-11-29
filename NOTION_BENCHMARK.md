# Notion Benchmark — AL-Dafter Parity Specification

Last updated: 2026-11-29

## Scope and method

- Reference: the user's logged-in Notion web workspace in Qoder's built-in Browser.
- Product exclusions: no AI functionality and no authentication, account, membership, permission, or billing behavior.
- Method: live pointer/keyboard interaction plus `getComputedStyle`, DOM rectangles, accessibility snapshots, and screenshots.
- Browser viewport during the initial shell audit: `1151 × 793`, dark theme.
- Status legend: **Observed** = directly verified in Notion; **Pending** = still requires interaction or measurement; **AL-Dafter gap** = confirmed difference in our implementation.

## Final Gap & Defect Matrix

Detailed measurements and implementation notes follow in the sprint sections. This matrix is the final high-level audit against the live reference.

| Area | Notion reference | AL-Dafter status | Remaining difference |
|---|---|---|---|
| App shell | `270px` resizable sidebar, `44px` top bar, page tree, Quick Find | Verified | User-requested multi-tab strip is intentionally retained |
| Page header | Icon/cover pickers, `40/48` title, font/small/full-width/lock controls | Verified | Licensed Notion fonts and complete icon library are not bundled |
| Writing canvas | Click empty space and type; Enter creates the next block; no Add block button or blue editing outline | Verified | None known in covered desktop/mobile flows |
| Block shortcuts | Markdown conversion, slash menu, lists, to-dos, quotes, dividers, code | Verified | Notion's complete private block ecosystem is not replicated |
| Block types | Headings, toggles, callouts, code, tables, media, whiteboards, columns | Verified | Rich bookmark metadata fetching and advanced image crop remain approximate |
| Handles and drag/drop | Six-dot handle, plus control, insertion indicator, vertical reorder | Verified in Electron | Live Notion indicator CSS was not observable through the Browser bridge |
| Columns | 2–5 fluid columns, `46px` gaps, resize line, cross-column moves | Verified | Notion's private layout engine is not reproduced |
| Selection and toolbar | Multi-block selection, formatting, duplicate/delete, non-AI action card | Verified | Arbitrary partial ranges spanning blocks format whole blocks |
| Database properties | Names/types/options/widths, `36px` headers, `5px` resize hit area | Verified | Relation/Rollup aggregates and full Formula language remain limited |
| Database views | Table, Board, Gallery, List, Calendar | Verified | Chart, Timeline, Feed, Map, and Dashboard are not implemented |
| Calendar | Seven equal columns, `124px` cells, month navigation, weekends, No date | Verified | Drag-reschedule and multi-day event rendering remain limited |
| Peek modes | Side Peek, Center Peek, Full Page | Verified | Per-view default peek UI is limited to Calendar configuration |
| Themes | Measured dark/light tokens and popover/control states | Verified | Notion's licensed fonts and private motion curves are not bundled |
| Sync and agents | Full/selected device sync, mobile web, MCP database/block/page control | Verified | Linux package verification is delegated to release CI |
| Exclusions | Notion AI, authentication, accounts, members, permissions, billing | Intentionally excluded | None; these must never be added |

## Sprint 1 — App shell, resizable sidebar, page tree, and top header

### Shell and layout — Observed

| Property | Notion value |
|---|---|
| Body background | `rgb(25, 25, 25)` / `#191919` |
| Body overflow | `hidden` |
| Main background | `rgb(25, 25, 25)` / `#191919` |
| Main text color | `rgb(240, 239, 237)` / `#F0EFEF` |
| Main font stack | `ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI Variable Display", "Segoe UI", Helvetica, "Apple Color Emoji", "Noto Sans Arabic", "Noto Sans Hebrew", Arial, sans-serif, "Segoe UI Emoji", "Segoe UI Symbol"` |
| Main font size / line height | `16px` / `24px` |
| Sidebar width | `270px` |
| Sidebar background | `rgb(32, 32, 32)` / `#202020` |
| Sidebar position | `relative` |
| Sidebar transition | `width 0.2s` |
| Main origin | `x: 270px`, `y: 44px` |
| Main size at reference viewport | `881 × 749px` |
| Scrollbar thumb color | `color(srgb 0.631373 0.619608 0.6 / 0.5)` with transparent track |
| Sidebar resize separator | `12px` wide, full viewport height, `cursor: col-resize`, transparent background |

### Sidebar structure — Observed

- Top utility row: sidebar toggle, Inbox, New page, and Search.
- Search field placeholder: `Search or ask`; keyboard hint: `Ctrl+K`.
- Sidebar navigation tabs: Home, plus two excluded product areas.
- Home panel contains New page, Library, Upcoming events, Shared, and Private.
- Private tree at the reference moment:
  - Personal Home (expanded)
    - Movie List
    - Recipes (selected)
    - Yearly Goals
    - Travel Plans
  - Reading List
  - Journal
  - Task List
  - Quick Note
  - Getting Started on Mobile
- Tree semantics: `role="tree"`, `aria-orientation="vertical"`; pages are `treeitem`s with levels 1 and 2.
- Page rows reveal an `Add a page` control and `Delete, duplicate, and more…` control on hover.
- Sidebar footer: Customize sidebar, workspace switcher, help, and Library/Trash/more.
- Workspace switcher label at reference moment: `Mustafa Taher's Notion`.
- Bottom switcher measured at `x: 8px`, `y: 757.5px`, `194 × 28px`.

### Top header — Observed

- Header height: `44px`.
- Breadcrumb on the Recipes database: `🏡 Personal Home / 🍗 Recipes`.
- Right controls: Share, Copy link, Favorite, Actions.
- Actions menu previously observed on a normal page:
  - Copy link
  - Copy page contents
  - Duplicate
  - Move to
  - Version history
  - Updates & analytics
  - Appearance & layout
  - Excluded AI action
  - Suggest edits
  - Notify me / Mentions
  - Lock page
  - Move to Trash
  - More
- Footer inside the Actions menu showed last-edited timestamp and word count.
- Resolved in AL-Dafter: the Actions menu now includes appearance/font/width controls, lock, duplicate/move/export actions, and supporting interactions; exact private Notion menu chrome is not bundled.

### Search — Observed

- `Ctrl+K` opens `dialog "Search Notion"` with a focused combobox.
- Placeholder: `Search or ask a question in Mustafa Taher's Notion…`.
- Search updates instantly; typing `quick` produced Quick Note and its Sub Page result.
- Arrow keys keep DOM focus on the combobox and update `aria-activedescendant`; the active result moved from Quick Note to Sub Page.
- Enter opened the selected result in the current tab.
- Footer hint: `Ctrl+Enter` — Open in new tab.
- Popup geometry at reference viewport: `1006 × 700px`, `x: 72.5px`, `y: 71.359375px`.
- Popup background: `rgba(32, 32, 32, 0.9)`.
- Popup radius: `20px`.
- Popup shadow: `rgb(56, 56, 54) 0 0 0 1px, rgba(25,25,25,.64) 0 24px 48px 0, rgba(25,25,25,.56) 0 4px 12px 0`.
- Combobox: `16px / 24px`, transparent background, no border, `866 × 24px`.
- Results list: `600px` wide, `295.40625px` high, padding `0 10px`, radius `10px`.
- Result row: `36px` high, `572px` wide, `16px / 24px`.
- The underlying app is visually dimmed by a full-viewport search snapshot layer; the dialog itself remains crisp.

### Collapse, peek, and resize — Observed

- Collapse button changes sidebar container width from `270px` to `0px`; main expands from `x: 270px / 881px` to `x: 0px / 1151px`.
- Collapsed top-left control tooltip: `Lock sidebar open`, shortcut `Ctrl+\`.
- Hovering the collapsed top-left control opens a temporary sidebar overlay without resizing main.
  - Overlay child: `270px` wide, `x: 0px`, `y: 59px`, height `702px`.
  - Hidden state: `x: -250px`, `opacity: 0`.
  - Visible state: `x: 0px`, `opacity: 1`.
  - Transition: `width .2s, opacity .2s, transform .2s`.
  - Container inset border: `rgb(44,44,43) -1px 0 0 0 inset`.
- Resize separator: `12px` wide, full height, `cursor: col-resize`.
- Pointer drag resized sidebar to `474px`; a farther drag reached `600px`.
- `aria-valuenow`: `0` at `270px`, `100` at `600px`.
- Keyboard resize works when separator is focused: ArrowLeft/ArrowRight adjust width; End is ignored.
- Sidebar CSS has no explicit min/max width; observed interactive bounds are `270–600px`.
- Default width restored to `270px` with separator keyboard controls.

### Page tree nesting and favorites — Observed

- Created and later inspected an isolated three-level chain:
  - `ALD Sprint 1 Audit` — level 1
  - `ALD Audit Child` — level 2
  - `ALD Audit Grandchild` — level 3
- Tree rows: `30px` high, `239px` wide, `x: 8px`, radius `6px`.
- Row inner typography: `14px / 21px`; text color `rgb(188,186,182)` on the nested row.
- Indentation is padding-inline-start, not row x-offset:
  - Level 1: `8px`
  - Level 2: `16px`
  - Level 3: `24px`
- Expand/collapse arrow hit area: `20 × 20px`, `cursor: pointer`, visible on row hover, hidden otherwise.
- Collapsing a parent removes all descendants from the accessibility tree; re-expanding restores the direct child. Child branch expansion is independent.
- Hover controls: `Open`/`Close`, `Add a page inside`, `Delete, duplicate, and more…`.
- Quick-add on a nested row creates the child in Side Peek while the parent remains the main page.
- Sidebar context menu items:
  - Remove from Favorites / Add to Favorites
  - Copy link
  - Duplicate
  - Rename (`Ctrl+Shift+R`)
  - Move to (`Ctrl+Shift+P`)
  - Move to Trash
  - Open in new tab (`Ctrl+Shift+Enter`)
  - Open in side peek (`Alt+Click`)
- Context menu visual panel: `265px` wide, radius `10px`, background `rgb(37,37,37)`.
- Context menu shadow: `rgb(56,56,54) 0 0 0 1px, rgba(25,25,25,.2) 0 14px 28px -6px, rgba(25,25,25,.118) 0 2px 4px -1px`.
- Menu item: `28px` high, `16px / 24px`, radius `6px`.
- Favoriting Recipes immediately inserted an expanded `Favorites` section between Upcoming events and Shared; Recipes appeared as a level-1 treeitem. Unfavoriting removed the section.
- Nested breadcrumb showed parent as a link and current page as a button: `ALD Sprint 1 Audit / ALD Audit Child`.

### Top header measurements — Observed

- Header: `44px` high, `881px` wide at `x: 270px`.
- Breadcrumb current item and action labels: `14px / 16.8px`.
- Edited label color: `rgb(125,122,117)`.
- Share/Copy link/Favorite/Actions text color: `rgb(240,239,237)`.
- Undo/redo keyboard behavior verified on a scratch block:
  - `Ctrl+Z` restored the empty block.
  - `Ctrl+Shift+Z` restored `Undo redo sample`.
- No persistently visible labeled Undo/Redo buttons were found in the reference top bar.

## Sprint 2 — Page cover, icon, title UX, and page settings

### Header controls — Observed

- On a normal page without cover/icon, hovering the title reveals `Add icon`, `Add cover`, and `Add comment`.
- Controls: `28px` high, `14px / 16.8px`, color `rgb(125,122,117)`, transparent background, radius `6px`, horizontal padding `8px`.
- Reveal transition: `opacity .1s`; hidden state is `opacity: 0` but remains in layout.
- Measured widths: Add icon `91.34375px`, Add cover `98.921875px`, Add comment `124.140625px`.
- Title is a rich-text `textbox` with `aria-roledescription="page title"`; empty placeholder is `New page`.

### Icon picker — Observed

- Opening `Add icon` immediately assigned a random emoji on the reference page; `Remove` became available.
- Picker tabs: Emoji, Icons, Upload.
- Controls: Filter input, Random, Remove.
- Emoji categories: Recent, People & Body, Animals & Nature, Food & Drink, Activities, Travel & Places, Objects, Symbols, Flags, Custom, Add.
- Panel: `408 × 390px`, radius `10px`, background `rgb(37,37,37)`.
- Panel shadow: `rgb(56,56,54) 0 0 0 1px, rgba(25,25,25,.2) 0 14px 28px -6px, rgba(25,25,25,.118) 0 2px 4px -1px`.
- Filter input: `14px / 20px`, `288 × 20px`; focused wrapper has a `#2383e2` 1px inset/outline.
- Emoji grid: `393px` content width; cells `32 × 32px`, radius `4px`, font `24px / 36px`, hover background `rgba(255,255,255,.0549)`.
- Typing `rocket` filtered to Rocket plus astronaut variants; selecting Rocket updated the page and breadcrumb.
- Applied page icon measured `78 × 78px`; with no cover it sat at `x: 374px`, `y: 140px`, while the title began at `x: 366px`, `y: 156px`.
- Remove returned the page to no icon.

### Cover — Observed

- Cover picker dialog: `540 × 485px`, radius `10px`, background `rgb(37,37,37)`, same measured popover shadow.
- Tabs: Gallery, Upload, Link, Unsplash; Remove action at the top right.
- Gallery includes Color & Gradient, Textures, Nature, Animals, Art, and artist collections.
- Cover image spans the full main width (`881px` at the reference viewport).
- Cover height is `30vh`, capped at `280px`; at `793px` viewport height it measured `237.890625px`.
- Image uses `object-fit: cover`; default reference position was `50% 80%`.
- Hover action bar: Change, Reposition, Download.
  - Change/Reposition: `24px` high, `14px / 16.8px`, color `rgb(142,139,134)`, radius `4px`.
  - Change width `52.46875px`; Reposition width `67.984375px`; Download hit area `24 × 24px`.
- Reposition mode changes the wrapper cursor to `ns-resize`, displays `Drag image to reposition`, and exposes Save/Cancel position controls.
- Dragging downward changed object position from `center 80%` to `center 70.51%`; Save persisted it.
- Remove in the cover gallery removed the cover and restored `Add cover`.

### Title focus flow — Observed

- On a page with an empty first block, Enter in the title moved the editor's `aria-activedescendant` to that block with caret offset `0`.
- Backspace at the start of that empty first block moved `aria-activedescendant` back to the page title with the caret at the title end.
- The empty block was removed and the blank-page Get started state returned.

### Typography and layout — Observed

Default page at reference viewport:

| Element | Font | Size / line height | Weight | Geometry |
|---|---|---|---|---|
| Title | `ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI Variable Display", "Segoe UI", Helvetica, …` | `40px / 48px` | `700` | `689 × 48px`, `x:366`, `y:156`, padding `0 8px` |
| Body | Same sans stack | `16px / 24px` | `400` | editable leaf `662 × 28px`, `x:372`, padding `2px` |
| Text block wrapper | Same | `16px / 24px` | `400` | max-width `674px`, padding `6px` |
| Page content | Same | `16px / 24px` | `400` | `689px` wide, `x:366` |

Font styles:

| Style | Body | Title |
|---|---|---|
| Default | Sans stack, `16px / 24px` | Sans stack, `40px / 48px` |
| Serif | `Lyon-Text, Georgia, ui-serif, serif`, `17px / 27.2px` | Same serif stack, `40px / 48px` |
| Mono | `iawriter-mono, Nitti, Menlo, Courier, monospace`, `15px / 24px` | Same mono stack, `40px / 48px` |

Small text:

| Style | Body | Title |
|---|---|---|
| Default | `14px / 21px` | `32px / 38.4px` |
| Mono | `14px / 22.4px` | `32px / 38.4px` |

Full width:

- Toggling Full width changed the layout class from `layout` to `layout-wide`.
- Text/page-content geometry remained `689px` at this viewport; the setting is intended to widen media/database blocks rather than the text measure.
- Main remained `881px` wide at `x:270`.

### Appearance submenu — Observed

- Panel: `300 × 287.8125px`, radius `10px`, background `rgb(37,37,37)`, standard measured popover shadow.
- Font style choices: Default, Serif, Mono; each preview tile is `92 × 61px`, radius `4px`.
- Selected font tile text color `rgb(39,131,222)` / `#2782de`.
- Appearance rows: Small text, Full width, Table of contents, Page discussions, Inline comments.
- Small text and Full width use switches.

### Lock page — Observed

- Locking converted the title and body from editable textboxes into a static heading/text.
- While locked, Appearance & layout and Move to Trash were disabled with the description `This page must be unlocked first`.
- Unlocking restored `contenteditable="true"` and the textboxes.

### Pending

- AL-Dafter audit and implementation for all Sprint 2 behavior.
- Exact wide-block geometry difference between `layout` and `layout-wide` should be measured with an image/database in a later block/database sprint.

## Sprint 3 — Block editor core, typing, shortcuts, slash menu, and block types

### Prior live observations

- Slash menu categories observed: Basic blocks, Media, Database.
- Basic commands observed: Text, Heading 1–4, Bulleted list, Numbered list, To-do list, Toggle list, Page, Callout, Quote, Table, Divider, Link to page.
- Media commands observed: Image, Video, Audio, Code, File, Web bookmark.
- Database commands observed: Table view, Board view.
- Slash menu footer: `Close menu` with `esc`.
- Block action menu previously observed on a bookmark:
  - Turn into mention
  - Color
  - Caption
  - Copy link to original
  - Copy link to block
  - Duplicate
  - Move to
  - Delete
  - Comment
  - Suggest edits
  - Excluded AI action
  - Last edited metadata
- Quick Note reference page contained headings, paragraphs, checklist items, a sub-page link, and rich web bookmarks.

### Slash menu measurements — Observed

- Placeholder in the active block: `Type to search`.
- Panel: `324 × 317.1875px`, max-height `317.2px`, radius `10px`, background `rgb(37,37,37)`, overflow hidden.
- Panel shadow: `rgb(56,56,54) 0 0 0 1px, rgba(25,25,25,.2) 0 14px 28px -6px, rgba(25,25,25,.118) 0 2px 4px -1px`.
- Option rows: `32px` high, `16px / 24px`, radius `6px`; selected/hover background `rgba(255,255,255,.0549)`.
- Category headers observed: Suggested, Basic blocks, Media, Database; filtered state uses `Filtered results`.
- Footer: `Close menu` with `esc`.
- Filtering `/head` also exposes Toggle heading 1–4 and `Turn into` variants.
- ArrowDown keeps focus in the editor and changes the selected result; Enter selects it.
- Empty block placeholder: `Press / to insert blocks`.

### Core text blocks — Observed

All text leaves use `padding: 2px`; text block wrappers are `674px` wide with `0px` block padding.

| Block | Font size / line height | Weight | Wrapper height in sample |
|---|---|---|---|
| Paragraph | `16px / 24px` | `400` | `40px` |
| Heading 1 | `30px / 39px` | `600` | `79px` |
| Heading 2 | `24px / 31.2px` | `600` | `67.1875px` |
| Heading 3 | `20px / 26px` | `600` | `58px` |
| Heading 4 | `18px / 23.4px` | `600` | `51.390625px` |

### Lists and toggle — Observed

- Bulleted and numbered leaves: `16px / 24px`, padding `2px 0 2px 6px`.
- Nested list block width measured `636px`; indented leaf `598px` wide at `x:430` versus base content `x:372`.
- Numbered sequence is automatic; empty list item exits to normal text.
- Toggle arrow hit area: `24 × 24px`, radius `4px`.
- Toggle arrow SVG: `.8em`, opacity `.5`, `transform .2s ease-out`; collapsed rotation `-90deg`, expanded `0deg`.
- Toggle leaf: `16px / 24px`, padding `2px 0 2px 6px`.
- Empty expanded toggle shows `Empty toggle. Click or drop blocks inside.`
- Toggle headings 1–4 are separate slash commands.

### Callout, quote, and code — Observed

- Callout visual container: `658px` wide in the sample, background `rgb(56,56,54)` / `#383836`, radius `10px`, padding `12px`; icon hit area `24 × 24px`; text leaf `16px / 24px` with `8px` padding.
- Quote inner container: `3px solid rgb(240,239,237)` left border, padding `0 14px`; text leaf `16px / 24px`, padding `0 8px`.
- Code visual container: background `rgba(252,252,252,.03)`, radius `10px`, padding `24px 22px`; inner code area padding `12px 0`.
- Code leaf: `SFMono-Regular, Menlo, Consolas, "PT Mono", "Liberation Mono", Courier, monospace`, `13.6px / 20.4px`, `white-space: pre`, `tab-size: 2`.
- Code hover controls: language dropdown (`80.234375 × 24px`), Copy (`24 × 24px`), Wrap code (`24 × 24px`), block actions (`24 × 24px`).

### Pending reference details

- Exact divider geometry and rich bookmark preview metadata.
- Notion's Space-key Markdown shortcut could not be triggered reliably through the Browser key bridge; AL-Dafter behavior is covered directly by E2E.

## Sprint 3 — AL-Dafter audit, implementation, and verification

### Confirmed gaps found

- Heading sizes/weights/margins did not match the current Notion reference.
- Toggle headings were missing; toggle arrow sizing/animation and empty state differed.
- Callout, quote, and code containers used generic panel styling instead of the measured Notion styles.
- Code blocks lacked language, Copy, Wrap, and Tab indentation.
- Slash menu was a flat `270px` list without categories, descriptions, shortcuts, toggle headings, or database commands.
- Markdown handling expected a trailing space before the Space key event, so shortcuts did not convert reliably.
- Image blocks lacked alignment, width controls, and link input.
- Bookmark cards were narrower and used generic borders/radii.

### Implemented in AL-Dafter

- Heading 1–4 now use `30/39`, `24/31.2`, `20/26`, and `18/23.4` with weight `600` and reference spacing.
- Added Toggle heading 1–4 block kinds, persisted collapsed state, nested-block handling, and `24px` arrow hit areas with `.2s` rotation.
- Callout uses `#383836`, `10px` radius, `12px` padding, `24px` icon control, and `8px` text padding; icon can be changed.
- Quote uses a `3px` text-colored left border and `14px` container / `8px` leaf padding.
- Code uses the measured font stack, `13.6px / 20.4px`, `10px` container radius, `24px 22px` padding, language selector, Copy, Wrap, and Tab indentation.
- Slash menu now uses the measured `324px` / `317px` panel, category headers, descriptions, shortcuts, toggle headings, Page, Table view, and Board view commands.
- Empty block placeholder is now `Press / to insert blocks`.
- Markdown shortcuts now trigger on the Space key event for headings, toggle headings, lists, to-do, quote, divider, and code fences.
- Image blocks support upload or link input, captions, left/center/right alignment, and 50/75/100% widths.
- Bookmark cards now use the reference width, `#383836` border, and `10px` radius.

### Verified in AL-Dafter

- Focused E2E covers heading metrics, list indentation/exit, quote border, toggle nesting/collapse, code language/wrap/Tab, slash positioning, graph links, image alignment/size, whiteboards, and board creation from `/board`.
- Unit coverage persists toggle-heading, callout, code, and image layout settings.
- Browser visual check confirmed the categorized slash panel and clean renderer console.
- Independent review fixes passed: slash keyboard ordering now keeps Text first for bare `/`, prioritizes Board view for `/board`, and retains the Table block for `/table`; partial structured-data edits merge with the latest pending/server state; left/right image alignment matches the controls; Shift+Tab and Escape leave the code editor without trapping focus.
- Final Sprint 3 regression run: `33` unit/integration tests and all `38` end-to-end tests passed on 2026-11-28.

### Remaining Sprint 3 differences

- Rich bookmark previews still depend on manually entered content rather than fetched metadata.
- Divider styling and advanced image crop behavior remain approximate.
- Notion's full icon/emoji library and custom block types are not replicated.

## Sprint 4 — Handles, drag/drop, columns, selection, and floating toolbar

### Live Notion reference measurements — 2026-11-28

- Reference viewport: `1151 × 793px`; sidebar `270px`; main starts at `x: 270px` and is `881px` wide. All measurements below came from a disposable scratch page; no existing user page was modified.
- Block controls are mounted only while a block is hovered. Moving to the page title removes the handle/add controls from the DOM.
- Add-below control: `24 × 24px`, `4px` radius, transparent background, `20 × 20px` plus icon, `pointer` cursor. At the reference position it was `x: 314px`, `y: 229px`.
- Six-dot drag handle: `18 × 24px`, `4px` radius, transparent background, `20 × 20px` icon, `grab` cursor. It was `x: 338px`, `y: 229px`, immediately after the plus control.
- Both controls use tertiary icon color `rgb(125,122,117)`, `background 0.02s ease-in`, and hover/focus background `rgba(255,255,255,0.054902)`. The handle label is “Drag to move, click to open menu”; the plus label is “Click to add below. Alt-click to add a block above”.
- `Ctrl+Shift+ArrowDown` moves the focused block below the next sibling and keeps focus on the moved block. `Ctrl+Shift+ArrowUp` is the inverse interaction; both directions are implemented and verified in AL-Dafter.
- The Browser bridge could activate the handle but its synthetic drag did not reorder Notion blocks, so the transient vertical drop indicator was not directly measurable. This remains an explicit verification gap rather than an invented measurement.
- Two-column list: `674 × 64px`; each column `314 × 40px`; gap `46px`. Columns are flex items with `min-width: 0`, `flex: 0 1 auto`, transparent background, and no border/padding.
- Three-column list: `674 × 64px`; each column `193.984375 × 40px`; both gaps remain `46px`. This confirms fixed gaps with equal fluid column widths.
- Column resize affordance: `46px` fixed-width gap wrapper; centered `4px` line at `inset-inline-start: 21px`; line color `rgba(255,255,235,0.1)`; wrapper `opacity: 0` at rest and `opacity 200ms ease-out` for reveal. The active interaction uses a column-resize cursor.
- Slash `/columns` offers 2, 3, 4, and 5 columns, plus matching “Turn into” commands.
- Keyboard multi-block selection works from a block start with `Shift+ArrowDown`; the native selection covers full text in each selected block. `::selection` is `rgba(35,131,226,0.28)` with text `rgb(240,239,237)`.
- Multi-select shortcuts verified on the same preserved range: `Ctrl+B` applies `font-weight: 600`, `Ctrl+Shift+S` adds `line-through`, and `Ctrl+E` applies inline code. `Ctrl+D` duplicates all selected blocks immediately after the selection in original order.
- Multi-select action card measured with Notion AI present: outer `224 × 349px` with `16px` transparent padding; inner panel `192 × 317px`, `#252525`, `14px` radius, `8px` padding, and shadow `0 0 0 1px #383836, 0 14px 28px -6px rgba(25,25,25,.2), 0 2px 4px -1px rgba(25,25,25,.118)`.
- Non-AI toolbar core: Normal Text row `176 × 28px`; formatting buttons `32 × 28px` with `4px` row gaps; Clear format `28 × 28px`; Comment row `108 × 28px`; separators `160 × 1px` with `rgba(255,255,243,.082)`. Buttons use `14px / 16.8px`, `6px` radius, and the same white `0.054902` hover/focus background with `0.02s` transition. Removing the measured AI sections yields a derived core panel height of `155px` and outer height of `187px`.
- Block handle menu measured with Notion AI present: `265 × 429.40625px`, `#252525`, `10px` radius, same panel shadow; search wrapper `241 × 28px`, `6px` radius, `rgba(252,252,252,.03)`, and `#2383e2` 1px inset/outset focus ring; action rows `257 × 28px`, `6px` radius, `16px / 24px`. AL-Dafter must omit Ask AI and Skills.
- Strict exclusions remain enforced: no Notion AI controls, AI skills, authentication, account, or collaboration UI will be copied.

### Prior AL-Dafter implementation context

- AL-Dafter now uses a Notion-style hover handle plus add-below control and a combined block action menu.
- This was visually checked at `1440 × 900`; no renderer console errors remained.

### Implemented in AL-Dafter

- Added persisted `columnList` blocks with 2–5 fluid columns, fixed `46px` gaps, centered `4px` resize lines, pointer and keyboard resizing, add/delete column controls, and slash `/columns` commands.
- Column children remain ordinary block records with `columnListId` / `columnId` metadata, so autosave, revisions, MCP access, duplication, and mobile APIs continue to use the existing block model.
- Extended block moves with optional `beforeId` and structured-data updates in one SQLite transaction. Desktop IPC, mobile HTTP, preload, shared API, and renderer orchestration all carry the same options.
- Handle and plus controls now use the measured `24 × 24px` / `18 × 24px` geometry, `20px` icons, `4px` radii, exact labels, hover/focus background, and horizontal placement.
- Added vertical drag/drop with before/after insertion indicators, cross-column moves, far-edge column creation, and `Ctrl+Shift+ArrowUp/Down` movement that keeps focus on the moved block.
- Added multi-block selection detection, selection-preserving formatting, bulk duplicate/delete, bulk block-type changes, and `Ctrl+B`, `Ctrl+I`, `Ctrl+U`, `Ctrl+Shift+S`, and `Ctrl+E` shortcuts.
- Replaced the generic formatting strip with the measured non-AI action card: `224 × 187px` outer card, `192 × 155px` panel, `#252525`, `14px` radius, Notion shadow, `28px` controls, separators, block-type menu, formatting rows, Comment, Duplicate, and Delete.
- Added safe `<strike>` sanitization support and MCP `columnList` block-kind support. No AI or account UI was added.
- Independent-review hardening: orphaned column children fall back to top-level rendering; structural writes use fresh revisions; single-range inline formatting wraps only the selected text; column mutations are serialized; failed far-edge moves roll back; locked pages hide column controls; columns stack at mobile widths; block menus provide touch-accessible Move to column actions; keyboard movement awaits persistence before restoring focus; the `18px` visual handle has a `24px` hit target.

### Verified in AL-Dafter

- Focused Electron E2E coverage passes for column creation/editing/resizing/deletion, exact `674px` list / `46px` gap geometry, cross-column and far-edge drag/drop, handle geometry and menus, keyboard reordering, visible drop indicators, multi-block formatting shortcuts, bulk duplicate/transform/delete, partial-range inline code, touch-accessible column moves, mobile stacking, lock behavior, orphan recovery, and exact toolbar geometry.
- Independent review found three high-severity edge cases; all were fixed and a fresh read-only re-review reported no remaining Critical/High blockers.
- Final verification on 2026-11-28: typecheck and production build passed, `34` unit/integration tests passed, and all `42` end-to-end tests passed.

### Remaining Sprint 4 differences

- Notion's transient live drop-indicator CSS could not be captured through the Browser bridge; AL-Dafter uses a `3px #2383e2` insertion line and verifies its behavior in Electron.
- Multi-block formatting applies to whole selected blocks; arbitrary partial text ranges spanning multiple blocks still need refinement for exact Notion selection semantics.
- Column resizing is persisted as relative widths; Notion's licensed fonts and private layout engine are not reproduced.

## Sprint 5 — Databases, peek modes, and themes

### Live Notion reference measurements — 2026-11-29

- Reference viewport: `1151 × 793px`, sidebar `270px`, main `881px` starting at `x: 270px`. Measurements came from a disposable empty database and its row page; the scratch database was trashed afterward and Notion was returned to Personal Home.
- Empty database table: view starts at `y: 166.390625px`; table content `x: 374px`, width `681px`; header row `36px`; empty/data rows `37px`; default Name column `280px`; added Select column `200px`; header background `#191919`; cell text `14px`, secondary header color `rgb(173,169,163)`; property focus uses a `2px #2383e2` inset overlay at `7%` blue.
- Column resize affordance is a `5 × 36px` hit area with `margin-inline-start: -3px`, `margin-top: -1px`, `cursor: col-resize`, transparent background, and `background 200ms ease-out` to blue while active.
- Property-type picker: `400 × 706.8125px` panel, `10px` radius, `#252525`; search row `28px`; type cells include Text, Number, Select, Multi-select, Status, Date, Person, Files & media, Checkbox, URL, Phone, Email, Relation, Rollup, Formula, Button, ID, Place, Created time, Last edited time, Created by, and Last edited by. AI Autofill, AI Skills, and account/collaboration controls are excluded from AL-Dafter.
- Select options are created from an inline `Type a new option…` field. Assigned Select chip: `20px` height, `4px` radius, `0 6px` padding, `14px / 16.8px`, background `rgba(255,255,243,.082)`.
- List view: content `x: 374px`, width `658px`; item row `30px` with `1px` vertical margins; page icon `22 × 22px`; title `500 14px / 21px`; inline properties align to the row’s trailing edge.
- Calendar view: content `x: 375px`, width `657px`; weekday header `24px`; seven equal columns `93.84375px`; week row `124px`; cell background `#202020`; `1px #383836` right/bottom borders; day numbers `14px / 24px`; today uses `#e56458` with a `24 × 24px` circle. Calendar creation automatically adds a Date property when none exists.
- Side Peek: sidebar collapses; main and peek split `575.5px / 575.5px` at the reference width; peek starts at `x: 575.5px`; separator `12px`; peek title `700 32px / 38.4px`.
- Center Peek: full-viewport overlay `rgba(15,15,15,.8)`; modal `975 × 649px` at `x: 88px`, `y: 72px`; background `#202020`; `12px` radius; shadow `0 0 0 1px #383836, 0 4px 12px -2px rgba(25,25,25,.08)`.
- Full Page uses the normal page shell with no peek overlay.
- Light theme tokens: primary `#fff`, secondary `#f9f8f7`, tertiary `#f0efed`, text `#2c2c2b`, secondary text `#7d7a75`, tertiary text `#a19e99`, border `#e6e5e3`, strong border `#d4d3cf`, interactive hover `#211b170d`, tertiary chip `#2a1c0012`.
- Restored dark theme tokens: primary `#191919`, secondary `#202020`, tertiary `#383836`, text `#f0efed`, secondary text `#ada9a3`, tertiary text `#7d7a75`, border `#383836`, strong border `#5f5e59`, interactive hover `#ffffff0e`, tertiary chip `#fffff315`, accent border `#2783de`.
- Seamless writing reference: no Add block button exists; clicking the empty-page text region focuses the editor root; typing creates text immediately; Enter continues with an empty block; focused contenteditable has `outline: none` and `box-shadow: none`.

### Prior AL-Dafter implementation context

- Saved Table/Board/Gallery views and per-view property filters already existed.
- Database property types were limited to Text, Status, Date, Number, and Checkbox.
- List/Calendar views, Side/Center Peek, Full Page peek selection, and exact database/theme micro-interactions were missing.

### Implemented in AL-Dafter

- Expanded database properties to Text, Number, Select, Multi-select, Status, Date, Person, Files & media, Checkbox, URL, Phone, Email, Relation, Rollup, Formula, Button, ID, Place, Created time, Last edited time, Created by, and Last edited by. Property names, types, options, and widths persist through desktop IPC, mobile HTTP, and MCP.
- Added a property editor with type/options/width controls and transactional property deletion that removes orphaned cell values.
- Table headers now use measured `36px` geometry, `14px` property labels, `5 × 36px` resize hit areas, pointer and keyboard resizing, and persisted widths.
- Added List view with `30px` rows, `22px` icons, `14px / 21px` titles, and trailing inline properties.
- Added Calendar view with weekday headers, `124px` cells, `#383836` grid lines, month navigation, weekend toggling, dated row chips, No date grouping, and automatic Date-property creation.
- Added editable Side Peek and Center Peek plus Full Page navigation for database rows. Side Peek uses a resizable split layout; Center Peek uses the measured `975 × 649px`, `12px`-radius modal and dimmed backdrop.
- Updated global dark/light tokens to the measured Notion palette and added theme-aware database, calendar, property editor, and peek styling.
- Removed the explicit page Add block button and block-editor focus outline. Clicking blank page canvas now focuses or creates a text block, with Enter continuing naturally.
- Independent-review hardening: database timestamps advance monotonically; property deletion increments row revisions and clears removed values; stale row writes cannot resurrect deleted properties; schemas over 50 properties are rejected; dirty Peek titles commit on cleanup; blank editing is constrained to Peek bounds; view/column mutations are serialized; light property-editor contrast and mobile positioning are corrected.

### Verified in AL-Dafter

- Typecheck and `36` unit/integration tests pass.
- Focused Electron E2E passes for property creation/editing/resizing, light/dark database styling, List/Calendar geometry and date creation, editable Side/Center Peek and Full Page, and seamless click-to-type writing.
- Independent re-review confirmed all Sprint 5 hardening fixes and reported no remaining Critical/High blockers.
- Final current-tree regression on 2026-11-29: production build/typecheck passed, `36` unit/integration tests passed, and all `46` end-to-end tests passed.

### Remaining Sprint 5 differences

- Relation and Rollup are persisted property types but do not yet compute cross-database relationships or aggregates.
- Formula currently supports a stored display value rather than Notion's full expression language.
- Person/Created by/Last edited by use local single-user values because authentication and accounts are intentionally excluded.
- Files & media stores links/data references but does not yet provide Notion's full upload manager.

## Sprint 1 — AL-Dafter audit, implementation, and verification

### Confirmed gaps found

- Sidebar was fixed at `248px`; Notion default is `270px` with `270–600px` interactive resizing.
- Collapsed sidebar disappeared completely; Notion keeps a `0px` container and opens a `270px` temporary peek overlay.
- Sidebar typography and spacing were smaller than the reference.
- Favorites was a navigation button rather than a dynamic sidebar section.
- Sidebar rows exposed only quick-add and Trash; Notion uses quick-add plus a combined actions menu.
- Quick Find was `900px` wide with an `8px` radius; Notion uses up to `1006px`, `20px` radius, and active-descendant keyboard selection.
- Breadcrumb parent was plain text instead of a navigation link.
- Side peek is not implemented; this remains a Sprint 5 dependency.

### Implemented in AL-Dafter

- Sidebar default width is now `270px`; pointer and keyboard resizing support `270–600px` and persist `sidebarWidth` in settings.
- Added a `12px` `col-resize` separator with ARIA range values.
- Collapsed sidebar now has a `0px` layout footprint and a `270px` hover/focus peek overlay with the measured `.2s` transitions.
- Updated sidebar search, navigation, section headings, tree rows, arrows, and hover action hit areas to the measured Notion sizes.
- Added a dynamic Favorites section that mirrors the Private tree without removing the original page.
- Added a keyboard-accessible sidebar page menu: Favorite, Copy link, Duplicate, Rename, Move to, Move to Trash.
- Quick Find now uses the measured `1006px / 700px / 20px` popup geometry and shadow, `16px` search input, active-descendant result semantics, and larger result rows.
- Breadcrumb parents are now clickable.
- Top bar height is `44px`; breadcrumbs and action labels use `14px / 16.8px`.

### Verified in AL-Dafter

- Reference viewport `1151 × 793`: sidebar `270px`, main `x: 270px`, resizer `12px`.
- Pointer resize from `280px` to `430px` passed.
- `Ctrl+\` collapse produced sidebar width `0` and main `x: 0`; pointer hover opened the peek overlay; click restored `430px`.
- Favorite/unfavorite dynamically added/removed the Favorites section.
- Sidebar menu initial focus, ArrowDown navigation, and Escape dismissal passed.
- Quick Find measured `1006 × 700px`, radius `20px`, and the exact Notion shadow; filtering and active-descendant semantics passed.
- No renderer console errors in the visual check.
- Focused E2E coverage added in `tests/e2e/app.spec.ts`.
- Final Sprint 1 regression run: `31` unit/integration tests and `35` end-to-end tests passed.
- Also fixed an intermittent database field-merge race found by the full suite: saving a dirty title now merges against the latest row and preserves remotely updated Status cells; the conflict test passed three repeated runs and the full suite.

### Remaining Sprint 1 differences

- AL-Dafter intentionally retains the user-requested multi-page tab strip; Notion's reference shell does not have it.
- Side Peek behavior is deferred to Sprint 5.
- Search filter controls and preview styling are close but not yet pixel-identical.
- Sidebar row width differs slightly because AL-Dafter reserves space for its scrollbar and tab/navigation controls.

## Sprint 2 — AL-Dafter audit, implementation, and verification

### Confirmed gaps found

- Page icons were mandatory and the picker was a small static emoji grid with no filter/remove flow.
- Covers were fixed at `180px`, used a slider for repositioning, and lacked Gallery/Upload/Link tabs.
- Title/body typography did not support Serif or Mono.
- Small text, Full width, and Lock page did not exist.
- Backspace on an empty first block deleted it without returning focus to the title.
- Page appearance changes could race pending block autosaves and render stale empty content when locking.

### Implemented in AL-Dafter

- Schema v6 adds persisted `fontStyle`, `smallText`, `fullWidth`, and `locked` page fields; MCP can update them.
- New pages start without an icon; icons can be added, filtered, randomized, changed, and removed.
- Icon picker now uses the measured `408 × 390px` panel, `32px` cells, search field, Random, and Remove.
- Covers now use `30vh` with `280px` cap, full-width cropping, top-right Change/Reposition/Download actions, and drag-to-reposition with Save/Cancel.
- Cover picker has Gallery, Upload, and Link tabs plus Remove; upload supports images up to 5 MB.
- Header actions use the measured `14px / 16.8px` style and hover reveal.
- Title uses `40px / 48px`; Default body `16px / 24px`, Serif `17px / 27.2px`, Mono `15px / 24px`.
- Small text uses `14px` body and `32px / 38.4px` title.
- Full width applies the `layout-wide` behavior to media/whiteboard/table/embed blocks while retaining the text measure.
- Appearance & layout submenu supports Default/Serif/Mono, Small text, and Full width.
- Lock page renders static title/blocks, hides editing controls, and disables Appearance & layout.
- Backspace on an empty first block now removes it and returns focus to the title.
- Appearance/lock changes flush and refresh pending block edits before changing page state.

### Verified in AL-Dafter

- Icon add/filter/remove flow passed; icon hit area measured `78 × 78px`.
- Cover measured `881 × 237.890625px` at the reference viewport.
- Drag reposition changed the saved background position; Upload and Remove flows passed.
- Title Enter/Backspace focus flow passed.
- Serif measured `17px / 27.2px`; Mono `15px / 24px`; Small text `14px / 22.4px`; title `32px / 38.4px`.
- Full width class persisted; Lock/Unlock preserved `Body sample` and persisted settings.
- Added schema/unit coverage and a focused end-to-end test.
- Final Sprint 2 regression run: `32` unit/integration tests and `36` end-to-end tests passed.

### Remaining Sprint 2 differences

- Icon picker does not yet support custom icon upload or Notion's full icon library.
- Full-width text geometry matches the reference; wide-block geometry still needs image/database-specific verification.
- Lock is enforced in the renderer; external MCP writes are not yet blocked by lock state.
- Serif/Mono use fallback font stacks rather than Notion's licensed `Lyon-Text` and `iawriter-mono` fonts.

## Release status — 2026-11-29

- Verified code is pushed to GitHub `main` at `4364e1b`.
- [AL-Dafter v0.1.1](https://github.com/Mostafa-Taher-git/Al-Dafter/releases/tag/v0.1.1) is published with the Windows installer, blockmap, and `latest.yml`; Windows automatic updates are enabled.
- The ready Windows/Linux release workflow is preserved at `scripts/github-build-workflow.yml`. It could not be activated at `.github/workflows/build.yml` because the available PAT lacks `workflow` scope.
- Local Linux AppImage packaging is additionally blocked on this Windows host by missing `mksquashfs`. Linux AppImage/deb assets and CI-driven future releases remain pending workflow activation on a Linux runner.

## Change log

- 2026-11-28: Created benchmark and recorded initial shell/sidebar/header measurements plus prior live observations.
- 2026-11-28: Completed Sprint 1 live exploration, documented exact behavior/styles, implemented shell/sidebar/search/header parity, and added focused browser verification.
- 2026-11-28: Completed Sprint 2 live exploration and implemented page icon, cover, title focus, font/layout, and lock parity with schema v6 persistence.
- 2026-11-28: Completed Sprint 3 live exploration and implemented core block typography, shortcuts, slash categories, toggle headings, code controls, and image layout parity.
- 2026-11-28: Completed Sprint 4 live exploration, implemented handles/drag-and-drop/columns/multi-block selection/floating toolbar parity, hardened review findings, and verified `34` unit plus `42` end-to-end tests.
- 2026-11-29: Completed Sprint 5 live exploration, implemented database properties/resizing, List/Calendar, editable peek modes, theme parity, and seamless click-to-type writing; added the final Gap & Defect Matrix and hardened concurrency/mobile/accessibility findings.
