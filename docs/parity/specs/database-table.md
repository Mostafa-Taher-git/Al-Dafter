# database-table

Notion table view (Batch 1 core). Sources: public Recipes DB (measured 2026-12-02,
1440×900 dark, `irradiated-magazine-da7.notion.site/1b107565…`), `NOTION_BENCHMARK.md`,
help articles (`/help/tables`, `/help/views-filters-and-sorts`), marketing video
`-izAC1eour4` frames. Artefacts: `.parity/ref/notion/recipes2-measured.json`,
`recipes-{01…09}*.png`, `recipes2-*.png`.

**Evidence legend & provisional status (review 2026-12-02):** `DOM` = computed style /
bounding-box script read; `PIXEL` = colour sampled by script; `TEXT` = help wording;
`VISION` = looked-at frame (never a measurement here); `REFERENCE` = owner `/reference`
image (absent). **All hover/quick-action values below are PUBLIC-PAGE, PROVISIONAL** —
measured on a read-only notion.site page, headless, dark theme; light theme re-measured
same day (values added below); Notion Desktop edit mode adds drag handle / row checkbox /
selection — `/reference` wins on conflict (B1-13 states list in MISSING_REFERENCES).
No VISION-ONLY value from earlier drafts is used in the implemented CSS.

Selector (Notion DOM): `.notion-table-view` → `.notion-table-view-header-row` /
`.notion-table-view-row` → `.notion-table-view-header-cell` / `.notion-table-view-cell`;
row wrapper `.notion-selectable.notion-page-block.notion-collection-item`;
quick actions `.quickActionContainer`.

## Geometry (1440×900, page left margin 104 px, table content width 1482 px → horizontal scroll)

```json
{
  "pageMarginInlineStart": 104,
  "viewTab": { "h": 34, "label": "Table", "icon": "grid" },
  "headerRow": { "h": 36, "y": 138.4 },
  "dataRow": { "h": 37, "borderBottom": "1px solid rgba(255,255,243,0.082)" },
  "footerRow": { "h": 36 },
  "columns": [
    { "name": "Name",  "type": "title",        "x": 104, "w": 366, "minW": 120 },
    { "name": "Tags",  "type": "multi_select", "x": 470, "w": 200 },
    { "name": "Calories", "type": "number", "x": 670,  "w": 100 },
    { "name": "Protein",  "type": "number", "x": 770,  "w": 100 },
    { "name": "Carbs",    "type": "number", "x": 870,  "w": 100 },
    { "name": "Fat",      "type": "number", "x": 970,  "w": 100 },
    { "name": "Ingredients", "type": "relation", "x": 1070, "w": 516, "flex": true }
  ],
  "cellVerticalRule": "1px solid rgba(255,255,243,0.082)  // border-right on each cell",
  "resizeHit": { "w": 5, "h": 36, "cursor": "col-resize", "marginInlineStart": -3 },
  "quickActionOpen": {                                    // PUBLIC-PAGE, PROVISIONAL
    "where": "right edge of title cell, 5 px inset, top 6 px in 38 px row box",
    "container": { "w": 69.3, "h": 24, "radius": 6, "bgDark": "rgb(32,32,32)", "bgLight": "rgb(255,255,255)", "ring": "0 0 0 1px var(--line)" },
    "face": { "w": 65.3, "h": 20, "radius": 4, "bgDark": "rgb(37,37,37)", "bgLight": "#ffffff", "fontSize": 14, "textTransform": "uppercase", "colorDark": "rgb(173,169,163)", "colorLight": "rgb(125,122,117)" },
    "aria": "Open in side peek", "text": "Open"
  },                                                       // evidence: DOM + PIXEL, both themes
  "quickActionCopy": {                                     // PUBLIC-PAGE, PROVISIONAL
    "where": "cell.x + 4, top 6 px",
    "container": { "w": 28, "h": 24, "radius": 6, "bgDark": "rgb(32,32,32)", "bgLight": "rgb(255,255,255)" },
    "aria": "Copy to Clipboard", "iconColorDark": "rgb(173,169,163)",
    "iconColorLight": "rgb(125,122,117)  // theme-analog, pending /reference"
  },                                                       // evidence: DOM + PIXEL
  "cellInsets": {                                          // PIXEL (recipes-01-rest)
    "titleCellContentInsetLeft": 10, "headerIconInsetLeft": 7, "headerIconSize": 18,
    "headerIconToLabelGap": 8, "numberContentInsetRight": 10, "footerLabelInsetRight": 11
  },
  "headerMenuPublic": {
    "w": 220, "h": 65, "x": 98, "y": 174.4, "radius": 10,
    "items": [ { "text": "Filter", "w": 212, "h": 28, "radius": 6, "fontSize": 16 },
               { "text": "Sort",   "w": 212, "h": 28, "radius": 6, "fontSize": 16, "submenu": true } ]
  },
  "footerCalc": { "labelFontSize": 10, "lineHeight": 15, "weight": 500,
                  "transform": "uppercase", "letterSpacing": "1px",
                  "examples": ["COUNT 2", "SUM 752", "SUM 67"] },
  "emptyRowPlaceholder": { "text": "New page" },
  "viewport1280": { "status": "captured 2026-12-02 — recipes1280-{01..04}-*.png + recipes1280-measured.json; column geometry identical to 1440 (table scrolls), header hover rgba(255,255,255,0.0549) confirmed" }
}
```

## Computed style

| Element / state | Property | Value |
|---|---|---|
| header cell | height | 36px |
| header cell | font | 14px/21px 400, color `rgb(173,169,163)` |
| header cell | background | transparent (at rest) |
| header cell **hover** | background (inner wrapper, full cell 200×36), hovered cell only | dark `rgba(255,255,255,0.0549)` → renders `rgb(37,37,37)`; light `rgba(33,27,23,0.051)` (DOM, both themes) |
| header cell | cursor | `text` |
| data row | height | box 38 px (37 content + 1 px border), background transparent — **no row-hover fill, PUBLIC-PAGE PROVISIONAL** (pixels + computed style, both themes; Desktop edit controls pending /reference) |
| data cell | padding | 0; font 16px/24px, color `rgb(240,239,237)` (numbers right-aligned 14px per benchmark) |
| data cell | border-right | `1px solid rgba(255,255,243,0.082)` |
| row separator | border-bottom (source element differs; visual value) | `1px solid rgba(255,255,243,0.082)` (pixel ≈ rgb(43,43,42)) |
| OPEN pill | container | 69.3×24 radius 6 bg `rgb(32,32,32)` dark / `#ffffff` light, ring `0 0 0 1px var(--line)` (DOM+PIXEL, both themes) |
| OPEN pill | face | 65.3×20 radius 4 bg `rgb(37,37,37)` dark / `#ffffff` light, **font 14 px** uppercase, color `rgb(173,169,163)` dark / `rgb(125,122,117)` light (PIXEL dark, DOM+PIXEL light; earlier "10–11px" was VISION-ONLY and is withdrawn) |
| copy button | container | 28×24 radius 6 bg `rgb(32,32,32)` dark / `#ffffff` light; glyph `rgb(173,169,163)` dark (PIXEL) / `rgb(125,122,117)` light (theme-analog, pending /reference) |
| footer label | font | 10px/15px 500 uppercase, `letter-spacing:1px`, right-aligned inset 11 px, `rgb(125,122,117)` dark / `rgb(161,158,153)` light, cursor default; value colour `rgb(173,169,163)` dark / `rgb(125,122,117)` light; empty columns show no label (DOM+PIXEL) |
| footer row | background | transparent, h 36 |
| header menu (public) | background / shadow | panel child bg `#252525`-family, radius 10, outer measured transparent (child holds fill) |
| view tab pill | background | `rgba(255,255,243,.082)`-family chip (benchmark) |
| filter/sort/search icons | color | accent `rgb(35,131,226)`-family (blue) on public |

Theme tokens (dark): primary `#191919`, text `#f0efed`, text2 `#ada9a3`,
text3 `#7d7a75`, border `#383836`, chip `rgba(255,255,243,.082)` — matches
`styles.css` `:root` block (light theme pairs in `:root[data-theme='light']`).

## DOM tree

```
notion-collection_view-block
└ notion-collection_view-body (notion-scroller horizontal)
  └ notion-table-view
    ├ notion-table-view-header-row            h36
    │  └ notion-table-view-header-cell ×7     h36, inner wrapper gets hover fill #252525
    │     ├ type icon (Aa / ☰ / Σ / ↗) 18×18
    │     └ label 14/21 rgb(173,169,163)
    ├ notion-table-view-row ×N               h37
    │  └ (wrapper) notion-selectable notion-page-block notion-collection-item
    │     └ notion-table-view-cell ×7         border-right hairline
    │        ├ title cell: page icon 18×18 + text; quickActionContainer(OPEN) on hover
    │        └ value cell: value text; quickActionContainer(copy) on hover
    └ footer row (classes empty — parent x78zum5)  h36
       └ label spans: "COUNT 2", "SUM 752" …
```

Public header-click menu: panel `x16qb05n…` 220×65, radius 10 → items Filter, Sort▸.

## Light theme (re-measured 2026-12-02, `colorScheme: light`, DOM + PIXEL)

| Element / state | Dark | Light |
|---|---|---|
| cell hairline (right + bottom) | `rgba(255,255,243,0.082)` | `rgba(42,28,0,0.07)` |
| header label | `rgb(173,169,163)` | `rgb(125,122,117)` |
| header hover fill | `rgba(255,255,255,0.0549)` | `rgba(33,27,23,0.051)` |
| OPEN container / face | `rgb(32,32,32)` / `rgb(37,37,37)` | `rgb(255,255,255)` / `#ffffff` |
| OPEN label | `rgb(173,169,163)` | `rgb(125,122,117)` |
| copy container | `rgb(32,32,32)` | `rgb(255,255,255)` |
| footer label / value | `rgb(125,122,117)` / `rgb(173,169,163)` | `rgb(161,158,153)` / `rgb(125,122,117)` |
| row hover fill | transparent | transparent |

Tokens in `styles.css` match these exactly (`--hover`, `--chip`, `--faint`, `--muted`);
`--quick-bg` added for the quick-action container (`#202020` / `#ffffff`).

## Animations

```json
{
  "peekOpen": { "property": "transform/left", "duration": "0.2s", "easing": "ease",
                "element": ".notion-peek-renderer (720×900, z-index 109)",
                "note": "public headless: renderer mounts at x=1440 and never slides in — open state BLOCKED (B1-13)" },
  "overlay": { "element": ".notion-overlay", "position": "fixed", "box": "1440×900",
               "zIndex": 999, "background": "transparent (click-catcher)" },
  "resizeActive": { "background": "blue", "duration": "200ms", "easing": "ease-out",
                    "source": "NOTION_BENCHMARK.md" },
  "quickAction": { "appear": "on cell hover, no measured transition (instant)" }
}
```

## States checklist

- [x] rest (rows/header/footer) — `recipes-01-rest.png`
- [x] row hover (no fill; quickAction rules above) — `recipes2-02-row-hover.png`
- [x] title-cell hover → OPEN pill — `cellHoverTitle` in `recipes2-measured.json`
- [x] value-cell hover → copy button — `recipes2-04-cell-num-hover.png`
- [x] header cell hover → #252525 fill — `recipes2-05-header-hover.png`
- [x] header click menu (public: Filter/Sort only) — `recipes2-07-header-menu.png`
- [x] footer labels at rest — `recipes-01-rest.png`
- [ ] footer Calculate menu open — BLOCKED B1-12 (public click does nothing)
- [ ] column menu (editor) — BLOCKED B1-09
- [ ] cell editors/popovers — BLOCKED B1-01…B1-06
- [ ] row selected/multi-select, bulk checkbox — BLOCKED B1-14 (help confirms checkbox on row hover; public shows none)
- [ ] row drag handle — BLOCKED B1-15
- [ ] side/center peek open — BLOCKED B1-13
- [x] 1280×800 screenshots — `recipes1280-01…04*.png` + `recipes1280-measured.json`
- [x] light theme rest/hover/quick actions/footer — `recipes-light-*.png` + `recipes-themes-measured.json`
- [x] AL-Dafter side of compare PNGs — `/out/compare/batch1-table-{1440,1280}.png` (ready for review)
- [x] geometry tests 1440×900 + 1280×800 + light — `tests/e2e/table-parity.spec.ts` (3 passed)
