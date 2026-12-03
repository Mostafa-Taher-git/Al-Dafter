# Spec card — Text/background colors + word-count menu (Batch 7)

## A. Color palette — REFERENCE (measured by script, no vision guesses)

**Source image:** `/home/user/image-search/notion-text-color-picker-dropdown-inline-4.png`
— figure "Notion and Apple color schemes in light and dark mode" from
`https://community.obsidian.md/plugins/notion-selection-toolbar` (README), Notion column.
**Method:** PIL glyph-interior sampling (top-decile saturation for chromatic words,
mid-luminance band for gray) + swatch mode sampling; JSON record:
`/home/user/image-search/notion-color-palette-measured.json`.
Help order (TEXT, customize doc): gray · brown · orange · yellow · green · blue ·
purple · pink · red.

| Name | Text light | Text dark | Background light | Background dark |
|---|---|---|---|---|
| gray | `#9d9c9a` | `#8d8d8d` | `#f1f1ef` | `#2f2f2f` |
| brown | `#8a6651` | `#b5907c` | `#f2eeee` | `#43342b` |
| orange | `#c38442` | `#ad7f57` | `#f6ede1` | `#533d2a` |
| yellow | `#b68e45` | `#c7a464` | `#f9f3e0` | `#51452f` |
| green | `#67896f` | `#6c9273` | `#eff3ed` | `#2e3c32` |
| blue | `#49739c` | `#738cca` | `#ebf3f7` | `#24394a` |
| purple | `#7d60a2` | `#9671d2` | `#f6f3f9` | `#382f46` |
| pink | `#a65886` | `#b56391` | `#f7f1f5` | `#452f3b` |
| red | `#b25247` | `#cb6860` | `#f8edec` | `#49312c` |

Implemented in `src/renderer/components/text-colors.ts` (active theme picked at
render via `data-theme`).

## B. Selection toolbar "A" dropdown (help TEXT + REFERENCE structure)

Help: "highlight any text and choose a color from the A dropdown".
REFERENCE structure image:
`/home/user/image-search/notion-text-color-picker-dropdown-inline-1.png`
(`https://community.obsidian.md/plugins/notion-selection-toolbar` HEAD figure —
toolbar `A B I U Tx` + panel sections **Recently used / Text color / Background color**).

Shipped: format-toolbar button **Color ("A")** → panel with the same three sections;
Text color applies `foreColor` (Chromium emits `<font color="#hex">`), Background
applies `hiliteColor` (span `background-color`); "Recently used" keeps the last 5
per session. Panel flips above the toolbar when the viewport lacks room.
Sanitizer: `font` tag + hex-only `color` attribute allow-listed
(`src/shared/content.ts`), `background-color` already in `SAFE_STYLES`.

## C. `ctrl+shift+H` repeat last color (help TEXT)

customize doc: "Apply the last color you used with the shortcut
cmd/ctrl + shift + H." Shipped: repeats the last panel-applied color (text or
background) on the current selection inside the block.

## D. Word-count menu footer — REFERENCE confirms shipped format

REFERENCE image: `/home/user/image-search/notion-word-count-character-count-select-1.webp`
(`https://21notion.com/en/notion-updates/block-word-count`): block menu footer =
last-edited-by line, time line, then **"84 个单词, 103 个字符"** (N words, M characters).
AL-Dafter already ships the same three-line footer
(`editor-shared.tsx` BlockMenu: profile / editedLabel / `{words} words, {characters} characters`)
— locked by `v050.spec.ts` (`.block-menu-meta` contains "characters").
No author line beyond the local profile name (single-user local app).

## E. Appearance panel + Table of contents — REFERENCE resolves B5-1 / B5-3

REFERENCE image: `/home/user/image-search/notion-page-menu-appearance-and-layout-s-3.png`
(`https://www.reddit.com/r/Notion/comments/1chpjl7/…`): Notion's panel = font tiles
Default/Serif/Mono + **Small text / Full width / Lock page** switches — exactly the
rows AL-Dafter ships (plus TEXT-backed Page discussions / Show backlinks rows from
Batch 5; help copy lists them under Appearance & layout / Customize page).
ToC: `…/notion-appearance-and-layout-menu-screen-1.png` (notiontour.com) shows
Notion's **Table of contents as a slash block** ("Show an outline of your page") —
AL-Dafter ships the `toc` block (Advanced group) → B5-3 resolved, no Appearance
toggle needed.

## Test evidence

`tests/e2e/color-parity.spec.ts` (2): panel structure + measured-blue apply +
persist-across-reload + Recently used + background apply; ctrl+shift+H repeats the
last color. Word-count footer: `v050.spec.ts`. Toolbar geometry: `editor.spec.ts`
(dimension locks unchanged — panel is absolutely positioned).
Compare PNG: `/home/user/out/compare/batch7-colors.png` (reference panel | ours).
