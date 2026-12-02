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

- **B2-Q1 (scope confirm, non-blocking):** Inline (embedded) database cards/rows open the
  page full-page today because App's peek substrate shares the main `detail` state
  (opening a peek from a page context would replace the page). Full-page databases open
  side/center peek correctly. Notion opens side/center peek over the page for inline
  databases too. Plan: fix with the Batch 3 peek work (center peek is Batch 3 scope);
  no action needed from you unless you want it pulled earlier.
