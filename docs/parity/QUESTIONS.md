# Questions for the owner

## 2026-12-02 — Batch 1 — missing `/reference`

The prompt says `/reference` (your screenshots and files of real Notion Desktop, named by
state, plus any token/spec JSON) is attached, but it does not exist in this environment:
the path `/reference` is absent and a filesystem-wide search found nothing matching it.

Because of that, every editing-only state in Batch 1 (cell editors, column header menu,
resize drag, Calculate menu, side peek, selection and row drag) is listed BLOCKED in
`docs/parity/MISSING_REFERENCES.md` with the exact image needed, and those items are
skipped rather than guessed.

Question: please attach `/reference` (or say "use public pages + benchmark only" to
accept the reduced scope for this batch). Batch 1 continues in the meantime with the
states that public `notion.site` pages and `NOTION_BENCHMARK.md` measurements can supply.

- **B2-Q1 — RESOLVED (Batch 3, 2026-12-03):** the peek substrate now keeps the open
  page and the peeked page in separate state (`detail` vs `peekDetail`, handlers bound
  per target). Inline database rows/cards open side/center peek over the page exactly
  like full-page databases; `tests/e2e/peek-parity.spec.ts` locks the behaviour.
  No action needed from you.

## B6-Q1 (2026-12-03) — Foreground text colors: palette reference needed

Help (customize-and-style-your-content, TEXT) says the selection menu's "A"
dropdown colors inline text (gray/brown/orange/yellow/green/blue/purple/pink/red)
and `ctrl+shift+H` repeats the last color. AL-Dafter ships background highlight
but no foreground text color. The exact text-color RGB values were never measured
(NOTION_BENCHMARK has no text-color palette; VISION-ONLY guesses are forbidden).
**Needed:** one `/reference` screenshot of Notion's open "A" color dropdown
(light theme, any page with text selected) — ideally with a swatch hovered so the
tooltip/name shows. Then implement foreColor + ctrl+shift+H in a follow-up.

### B6-Q1 — ANSWERED (Batch 7)

Palette obtained from a web REFERENCE figure (user direction: "Notion screenshot
you can get from the web") — measured by script, see
`docs/parity/specs/text-colors.md` §A and `image-search/notion-color-palette-measured.json`.
Foreground text color + ctrl+shift+H are now implemented.

## A→Z sweep — Letter A questions (2026-12-02)

- **A-Q1 — all-features page media.** The page as we fetch it serves `thumbnail: null` for all 326 features, no images and no video (experiment `marketing_all_features_dollywood`); web search found no A→Z video. If you have the direct video URL (or a region where the thumbnails render), send it — until then per-feature screenshots come from the linked help pages (AZ_AUDIT.md).
- **A-Q2 — High contrast mode** (help/account-settings#turn-on-high-contrast-mode): the option (system / standard / high) is fully specified in TEXT but Notion's high-contrast palette values are not — the help page images are unrelated (invites + illustration). Need a screenshot of Notion's high-contrast mode or a `/reference` entry; blocked until then (never invent colors).
- **A-Q3 — Time zone:** help allows setting time zone manually or auto-updating. AL-Dafter timestamps use the OS zone automatically. Is a manual time-zone override wanted (low value offline) or is OS-zone correct?
- **A-Q4 — Startup:** help offers "Continue where you left off" vs "Your default page". AL-Dafter has the default-page option (Custom landing page). Is session restore (re-open last tabs) wanted as an addition?

- **B-Q1 — Bar charts** (help/charts): Notion charts are a paid product area. Is charting in AL-Dafter scope (which chart types?), or excluded like Calendar?
- **B-Q2 — Button features** (help/buttons: button block, actions, property, trigger): Notion buttons run workspace automations. Is a local button feature in scope (what actions?), or excluded?

- **C-Q1 — Custom HTML block** (notion.com/releases/2026-07-01): interactive HTML blocks embedded in pages. In scope? (Needs a sanitization policy + reference screenshots of the block chrome.)

- **D-Q1 — Formula engine scope.** Formula columns currently display a placeholder (`readOnlyCellValue` → options[0]). Notion formulas include `prop()`, dot notation, `let`/`lets` variables, and a large function library (help/guides/new-formulas-whats-changed). Do you want (a) a practical subset now (arithmetic, comparisons, `if`, `prop`, `let`), (b) full parity as its own later batch, or (c) leave formulas out of scope?
