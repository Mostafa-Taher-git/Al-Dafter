# Notion site coverage

Every page/video studied for the parity work, with what was captured where.
All captures live under `.parity/site/<slug>/` (gitignored; never committed).
Study tool: `.parity/site/study.mjs` (Playwright Chromium, lazy-load scroll,
media inventory, bounded interaction capture, downloads, ffmpeg frames).

- Created: 2026-12-02 (Batch 1/2 pass)
- Conventions: `png` = page/interaction screenshots in the slug dir; `img` = downloaded
  page images in `<slug>/media/`; `vid` = downloaded videos (mp4/gif); `fine` = video
  frames at 1 frame / 0.5 s under `<slug>/frames/<video>/fine-*.jpg`; `sheets` = contact
  sheets (1 frame / 4 s, 6×10 tiles) `sheet-*.jpg`.

## Studied in this pass (Batch 1/2)

| URL | Type | png | img | vid | fine | sheets | int | Features covered |
|---|---|---:|---:|---:|---:|---:|---:|---|
| notion.com/product/all-features | marketing index | 8 | 1 | 0 | 0 | 0 | 7 | A–Z feature list (326) + entry → help-URL map (Batch 1/2 entries followed) |
| notion.com/help/tables | help article | 10 | 9 | 1 | 876 | 2 | 8 | Table view create/structure, bulk edit, resize, wrap, calculations |
| notion.com/help/intro-to-databases | help article | 10 | 18 | 1 | 718 | 2 | 8 | DB structure, full-page vs inline, lock, View options panel, ••• menu |
| notion.com/help/database-properties | help article | 10 | 7 | 1 | 25 | 1 | 8 | 21 property types, value editing, property mgmt, conditional color, share panel (OWNER_DECISION), formula dialog |
| notion.com/help/views-filters-and-sorts | help article | 10 | 13 | 5 | 1176 | 4 | 8 | View types, view settings, Open pages in (side/center/full), filters, sorts, groups, DB search, freeze |
| notion.com/help/galleries | help article | 10 | 8 | 1 | 772 | 2 | 8 | Gallery create, card preview/size, fit image, rearrange, property visibility |
| notion.com/help/relations-and-rollups | help article | 10 | 9 | 1 | 402 | 1 | 8 | Relation/rollup config + behaviour (video) |
| notion.com/help/formulas | help article | 10 | 12 | 0 | 0 | 0 | 8 | Formula language intro, editor entry point |
| notion.com/help/guides/using-advanced-database-filters | help guide | 10 | 4 | 0 | 0 | 0 | 8 | AND/OR advanced filters (article body short; embed ID truncated — see failures) |
| notion.com/product/features | marketing | 9 | 9 | 4 | 0 | 0 | 7 | Feature sections + GIF demos (meeting-notes, researcher, 3-up, teams) |
| notion.com/product/demos | marketing hub | 10 | 25 | 0 | 0 | 0 | 8 | Demo Hub tour list (11 tours) — AI-only skipped |
| demo.hellonotion.com/psl/cf10sqs | interactive tour (Navattic) | 18 | 1 | 0 | 0 | 0 | 16 | "Product Roadmaps" tour, 15 steps: timeline table, row page, charts, dashboard |
| demo.hellonotion.com/psl/knowledge-base | interactive tour (Navattic) | 18 | 1 | 0 | 0 | 0 | 16 | "Knowledge Base" tour, 15 steps |
| notion.com/product/docs | marketing product page | 9 | 35 | 0 | 0 | 0 | 8 | Docs product (page chrome, blocks) — for Batch 5 |
| notion.com/product/projects | marketing product page | 9 | 40 | 0 | 0 | 0 | 8 | Projects/wiki product (tables, views in marketing shots) — Batch 1/5 |

Notes on videos: YouTube embeds were downloaded with `yt-dlp` (video-only stream where
the audio merge failed — frames do not need audio); ctfassets mp4s came from the page
media inventory. `fine-*.jpg` are the archived 0.5 s frames; `sheet-*.jpg` are the
contact sheets reviewed with vision.

Public-page measurement captures (exact computed styles) are **not** in this table —
they live in `.parity/ref/notion/` (Recipes DB etc.), documented in
`FEATURE_INVENTORY.md` and `MISSING_REFERENCES.md`.

## Interactive tours — status

| Tour | URL | Status |
|---|---|---|
| Product Roadmaps | demo.hellonotion.com/psl/cf10sqs | studied, 15/15 steps captured |
| Knowledge Base | demo.hellonotion.com/psl/knowledge-base | studied, 15/15 steps captured |
| Choose your own (hub) | demo.hellonotion.com/psl/choose-your-own | hub index captured via product-demos |
| Build a project reporting Custom Agent | …/psl/custom-agent-weekly-update | SKIPPED — AI-only |
| Bug triaging Custom Agent | …/psl/bug-triage-agent | SKIPPED — AI-only |
| Brainstorm → roadmap (Agent) | …/psl/ideas-into-a-roadmap | SKIPPED — AI-only (Agent-generated) |
| Research report (Agent) | …/psl/create-a-research-report-with-ai | SKIPPED — AI-only |
| AI meeting notes | …/psl/ai-meeting-notes | SKIPPED — AI-only |
| Search across tools (Enterprise Search) | …/psl/enterprise-search | SKIPPED — AI/enterprise |
| Build product roadmaps (use-case card) | …/psl/cf10sqs | studied (same as first row) |
| Manage PRDs | …/psl/PRDs-1 | pending (later batch) |
| Centralize knowledge hub | …/psl/knowledge-base | studied (same as row 2) |
| Centralize tech specs | …/psl/tech-specs | pending (later batch) |

## Not yet studied (pending, with reason)

| Item | Reason | Planned for |
|---|---|---|
| notion.com/mobile, notion.com/desktop (every mobile screen + icon) | not Batch 1/2; large capture job | Batch 5 (page chrome) study pass |
| academy.notion.com lessons | not Batch 1/2; needs lesson-by-lesson pass | while building later batches |
| Notion official YouTube channel walkthroughs (beyond embedded help videos) | channel-wide pass pending; embedded videos above already frame-extracted | while building later batches |
| notion.com/help remaining articles (keyboard shortcuts, search/Quick Find, sidebar, trash, comments, gallery FAQs… ) | letter-by-letter study continues with batches | Batches 3–6 |
| notion.com/product/{forms,wikis,sites,calendar} | exist (HTTP 200) but not Batch 1/2 | later batches |
| notion.com/product/{databases,mobile,desktop,templates,integrations} | HTTP 404 — pages do not exist; equivalent content on /product/features and /help | n/a (documented) |
| notion.com/product/mail | 308 → redirects to /product (page removed) | n/a (documented) |
| Help article advanced-filters embedded video (ID `Nx114VWepo`, 10 chars — truncated in page markup, yt-dlp rejects) | source URL incomplete in DOM; likely same as `Nx114VWepoI` (Intro to databases) used elsewhere on the same page family | re-check if needed |
| Owner `/reference` images | **missing from environment** — all editor-only states BLOCKED, see `MISSING_REFERENCES.md` | owner to provide |
| capture-notion/extract-spec scripts (CDP 9223) | require owner's Notion Desktop running with remote debugging | owner to enable |

## Failures & retries

- `demo.hellonotion.com` first run: loader required >500 chars of top-level text —
  Navattic shell is sparse; loader now accepts iframe presence (`study.mjs` patched).
- `yt-dlp` audio merge failed (minimal ffmpeg at the time): video-only streams kept and
  renamed; system ffmpeg 7.1 installed later for frame extraction.
- Playwright-bundled ffmpeg could not decode H.264 → installed distro `ffmpeg`.
- Cloudflare challenges on notion.site: one page load per run with title/innerText
  polling (working recipe); rate limits are per-host — `irradiated-magazine-da7.notion.site`
  used while `notioner.notion.site` was cooling down.
- help-adv-filters body text only 1 873 chars (article is short + video embed; text
  captured, video ID truncated — see pending table).
- **Workspace re-clone (2026-12-02 22:01)** wiped `.parity/site/**`. Batch-1/2 captures
  regenerated same day (lean, current-batch only): `all-features/az-entries.json`,
  `az-count.json`, `help-galleries/{full.png,summary.json,media.json,yt-sheet.png,
  frames/f80..f330.png,media/yt-RNkpc84wYn8.mp4.webm}`, `.parity/ref/notion/recipes*`
  measurements. Table counts above reflect the original pass.
- **Public gallery page search FAILED — blocks gallery geometry (MISSING_REFERENCES
  B2-1).** Candidates tried in a real browser: `noelledevoe.notion.site/Ex-Task-Database-1815aa3befa64a0a90ebb8f9539906e0`
  (loads but renders no database view), `childish-century-632.notion.site/Arguments-5140d1cced7a432ca94642dae321305b`
  (dead), `dudethatserin.notion.site/App-Seeker-11f1e3d1d62a4b40ae2c0925c0bf5670`
  (dead), `notion.com/templates/recipe-gallery` (no live preview DOM in headless).
  The Batch-1 reference page `irradiated-magazine-da7.notion.site/…Recipes…` has only a
  Table view (view-tab probe: `view-tabs.json`). Gallery card/hover/cover/card-size
  numbers therefore stay PROVISIONAL/MISSING per `specs/gallery-view.md`.


## A–Z feature count (all-features page, deduplicated)

Method: one headless extraction scoped to the "N features found" container
(`.parity/site/all-features/az-entries.json`, 2026-12-02). Page headline claims **326**;
extraction recovered **325** anchor entries (1 entry is not an anchor or exceeds the text
cap — not recoverable without inventing). Duplicates: 0 (no repeated titles). Non-feature
links removed: **3** — `Consultants` (/explore-consultants), `Template gallery`
(/explore-templates), `Template marketplace` (/templates). No `docs.notion.com` or
careers/jobs entries exist in the list. Entries whose href happens to be a
`/help/category/…` page (e.g. "Edit pages", "Insert blocks") are kept: the titles are
real features. Result: **322 features**.

| Letter | Count | Letter | Count | Letter | Count |
|---|---|---|---|---|---|
| A | 37 | K | 1 | T | 17 |
| B | 14 | L | 14 | U | 1 |
| C | 28 | M | 24 | V | 3 |
| D | 27 | N | 13 | W | 13 |
| E | 11 | O | 6 | Z | 1 |
| F | 16 | P | 23 | | |
| G | 7 | Q | 4 | | |
| H | 3 | R | 13 | | |
| I | 11 | S | 35 | | |
| | | | | **Total** | **322** |

Letters J, X, Y have no entries on the page. Raw per-letter anchors (before the 3-link
removal) are in `.parity/site/all-features/az-count.json`.

## Batch 3 (2026-12-03) — no new site study

Per review rule 5, Batch 3 studied only what the components needed: the
`/reference`-era benchmark lines (peek/Quick Find/settings) and already-captured
gallery-walkthrough frames (`help-galleries/frames/c145,c155,c165,c195,c215.png`,
1-frame-on-demand extraction for current-batch moments only). Desktop-only UI
(side peek, Quick Find, Settings) has no public page → compare images exist only
for center peek + confirm dialog (see B3-1 for what `/reference` shots would unblock).

## Batch 4 (2026-12-03) — two help pages only

Captured `notion.com/help/writing-and-editing-basics` and
`notion.com/help/keyboard-shortcuts` (text + media lists; no video frames) —
current-batch features only, per review rule 5. No other site study.

## Batch 5 (2026-12-03) — two help pages only

Captured `notion.com/help/customize-and-style-your-content` and
`notion.com/help/comments-mentions-and-reminders` (text + media lists) —
current-batch page-chrome features only, per review rule 5. No other site study.

## Batch 6 (2026-12-03) — one help page

Captured `notion.com/help/create-a-database` (text + media list) for the
board/list/calendar view sweep; `:emoji` line taken from the already-captured
customize page (Batch 5). No other site study (review rule 5).

## Batch 7 (2026-12-03) — web reference screenshots (user-directed)

No help-page captures; instead the user directed sourcing Notion screenshots from
the web for the blocked references. Images saved under `/home/user/image-search/`
(sources in specs/text-colors.md): color schemes figure (palette), selection-toolbar
color panel figure, appearance-panel crop (reddit), word-count menu (21notion),
table-of-content slash entry (notiontour). All measured/structure-read by script
or used as structural REFERENCE — no VISION-ONLY measurements.
