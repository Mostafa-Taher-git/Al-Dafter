# CURRENT_TASK.md — Phase 4B: Final Polish, Full E2E Parity, Clean-Slate 37+ Notion Page Visual Diff, Docs & Release Packaging

> **Phase 4A (`7ce03dc`) APPROVED (`PASS` recorded in `docs/qa/QA_REPORT.md`).**
> **This is the FINAL implementation slice of the 4-phase upgrade. Execute ALL items thoroughly on `main` (local commits ONLY — NO new branch, NO `git push`), and report directly back to Lead Architect thread `bbf5d9f7-69cb-4f29-b7c0-c32a1e50b553` via `t3_thread_send` when complete!**

## 0. Hard Rules & Guardrails (NEVER Violate)
- **Git Branch Rule:** Stay strictly on **`main`**. Local commits ONLY — **NO new git branch, NO `git push`**.
- **Strict Exclusions:** ZERO AI features, ZERO auth/accounts, ZERO cloud/team features, ZERO secrets or local user paths in tracked Git files (`npm run security:audit` MUST pass 100%).
- **Locked Intentional Upgrades (NEVER regress):**
  - 4 non-erasable core views (`Home | Graph | Library | Meetings`), all other pages/subpages/database rows cleanly deletable.
  - Cover banner height `clamp(320px, 40vh, 380px)` on desktop (`360px` at 900px viewport) + 47 authentic offline Notion covers.
  - Custom offline sidebar footer cleanly contained inside sidebar; invisible sidebar resize edge (zero blue bar); modals strictly above sidebar.
  - All Phase 2 Radix UI overlays, Phase 3 TanStack Table + `@tanstack/react-virtual` + `@dnd-kit` database engine, Phase 4A BlockNote editor + native transparent thin-bordered freely resizable Whiteboard remain 100% intact.
  - Never weaken E2E assertions to make tests pass — every E2E test must genuinely verify behavior with **0 `console.error`, 0 `pageerror`, 0 UI error banners**.
- **No Lint Claim:** There is no lint script in `package.json`; never claim lint passed.
- **Playwright E2E command (Windows, Node 24):**
  ```powershell
  $env:PLAYWRIGHT_BROWSERS_PATH="D:/playwright-browsers"
  npx -y node@24 ./node_modules/@playwright/test/cli.js test --workers=1
  ```
- **Packaging output:** Build Windows installer directly into `release/` (`npm run package:win -- --publish never`) and verify with `node scripts/packaged-smoke.mjs` + `npm run package:ota`. Never leave stray `release-*` / `out-*` / scratch screenshots in the repo root!

---

## 1. Phase 4A Visual QA & Known-Limitation Fixes (Fix First!)

1. **Fix BlockNote Heading Typography in `src/renderer/styles.css` (Caught in Phase 4A Visual QA!):**
   - Currently `.blocknote-workspace .bn-inline-content { font-size: 16px; line-height: 1.55; }` overrides BlockNote's heading sizes so H1/H2/H3 all render at `16px`.
   - Restore authentic Notion heading scale (both normal and `.small-text` mode):
     - H1 (`[data-content-type='heading'][data-level='1'] .bn-inline-content`): `font-size: 30px; line-height: 1.3; font-weight: 600;` (`margin-top: 24px` on block)
     - H2 (`[data-content-type='heading'][data-level='2'] .bn-inline-content`): `font-size: 24px; line-height: 1.3; font-weight: 600;` (`margin-top: 18px` on block)
     - H3 (`[data-content-type='heading'][data-level='3'] .bn-inline-content`): `font-size: 20px; line-height: 1.3; font-weight: 600;` (`margin-top: 14px` on block)
     - Scale proportionally under `.small-text` (`26px` / `21px` / `18px`).
   - Add an E2E assertion in `tests/e2e/blocknote-whiteboard.spec.ts` checking `parseFloat(getComputedStyle(h1).fontSize) >= 28`!
2. **Fix the 2 Phase 4A Known Limitations in `src/renderer/components/editor/`:**
   - **Synced-block copy propagation:** Editing a synced-block copy propagates updates back to its source block (and sibling copies refresh through SQLite + Yjs).
   - **External P2P / remote updates into an already-open BlockNote document:** When external block updates arrive (e.g., from P2P sync or MCP) while a page is open and the user is not mid-keystroke (`!dirty`), cleanly reconcile the mounted BlockNote document with the incoming `detail.blocks` so live sync updates appear without requiring a page switch or reload!

---

## 2. Full Playwright E2E Suite Parity (100% Green!)

Update all remaining Playwright E2E specs under `tests/e2e/` that still reference legacy `.block-editor` / `.block-handle` / custom-contenteditable DOM selectors so they test the **real BlockNote editor & native Whiteboard** cleanly (or prune genuinely obsolete legacy-only implementation-detail tests that only tested deleted internal helpers of `BlockEditor.tsx`, while keeping 100% of real user-facing feature coverage intact!).

Run the **ENTIRE Playwright E2E suite** (`--workers=1`):
```powershell
$env:PLAYWRIGHT_BROWSERS_PATH="D:/playwright-browsers"
npx -y node@24 ./node_modules/@playwright/test/cli.js test --workers=1
```
**Target:** **100% passing, 0 skipped regressions, 0 `console.error`, 0 `pageerror`, 0 UI error banners.**

---

## 3. Clean-Slate `%TEMP%\al-dafter-review` + 37+ Live Notion Page Replication & Side-by-Side Visual Diff

Our Lead Architect already crawled all non-sensitive pages & full-page databases from the live Notion Desktop CDP (`127.0.0.1:9223`, strictly redacting/skipping `"move Api keys"` and all sensitive tokens):
- **Sanitized live Notion export JSON (19 pages + 10 full-page databases + 68 database rows = 97 workspace pages/nodes, ZERO secrets):**
  `<notion-cdp-scratch>\workspace-export-full.json`
- **29 live Notion Desktop reference screenshots:**
  `<notion-cdp-scratch>\page-shots\`

Execute ALL of the following cleanly:
1. **Build a generic CLI seeder script `scripts/seed-review-vault.mjs`** (NO hardcoded personal user paths or personal data inside the script! Accept `--source <jsonPath>` and `--target <dirPath>` CLI args so `npm run security:audit` passes 100%):
   - Completely wipe the target directory (`%TEMP%\al-dafter-review`) so zero stale legacy blocks exist.
   - Launch/open the AL-Dafter vault (`Vault` or Electron API) against `%TEMP%\al-dafter-review` and seed ALL **19 pages + 10 full-page databases + their 68 database rows (97 total real workspace pages/items — well above 37+!)** from `workspace-export-full.json`, preserving:
     - Exact page hierarchy (`Programing` → `Stude Web`, `Flutter`, `Tasting Track` → `Nezam Testing Bootcamp November 2024`, `JAVA`, `Projects`, `Work`, `AI Master`; `Graphic Design` → `Project in Process`, `Links`, `Student Graphic` → `Courses` / `To-do's` / `Notes & drafts`, `Content Creator`; `Simple budgeta` → `Expenses`; `Ideas` → `make server from my pc`, `Wifi`, `Dream pc`; plus `New page`, `sad`, `The Timeline`, `الصلاة` with RTL Arabic content!).
     - Icons, offline Notion covers mapped cleanly to our bundled 47 covers in `src/renderer/public/covers/notion-gallery/`, full-width settings, rich BlockNote blocks (headings, lists, checklists, callouts, toggles, code, links, dividers, plus a sample native transparent Whiteboard block on `Ideas` / `Programing`!).
     - Real database schemas, views (`Table`, `Board`, `Gallery`, `List`, `Calendar` — with real property-based Board grouping & authentic rows!).
     - **ZERO sensitive pages or secrets** (never create `"move Api keys"` or any credential content!).
2. **Run Side-by-Side Visual Diff against Live Notion Desktop:**
   - Capture screenshots of AL-Dafter running against `%TEMP%\al-dafter-review` across key representative pages (`Student Graphic`, `Expenses`, `Project in Process`, `Programing`, `الصلاة` RTL, `Ideas`, `The Timeline`, `Simple budgeta`) into `%TEMP%\al-dafter-review-diff\` (OUTSIDE the Git repo!).
   - Compare side-by-side against the live Notion reference screenshots in scratch (`page-shots/`): check layout, typography, heading scale, cover 40vh height, Light/Dark contrast, embedded database alignment, board columns, table headers, RTL rendering, and zero console/page/UI errors.
   - Fix any visual/layout discrepancies discovered during the visual diff, rebuild, and re-verify!

---

## 4. Documentation, Final Packaging & Security Gate

1. **Update Documentation:**
   - Update `AGENTS.md` and `NOTION_BENCHMARK.md` to accurately reflect the verified Phases 1–4 upgrades (live Notion CDP tokens + 47 offline covers, complete Radix UI overlay migration, TanStack Table + `@tanstack/react-virtual` + `@dnd-kit` database engine, clean-slate BlockNote editor + native transparent resizable Whiteboard, deletion of legacy editor/whiteboard files, and any genuine remaining limitations).
   - Keep `AGENTS.md` concise and factual — never claim lint passed.
2. **Run ALL Final Verification Gates (100% must pass):**
   - `npm run typecheck` — 0 errors
   - `npm test` — 100% passing
   - `npm run build` — clean (electron-vite + OTA + MCP)
   - Full Playwright E2E (`PLAYWRIGHT_BROWSERS_PATH="D:/playwright-browsers" npx -y node@24 ./node_modules/@playwright/test/cli.js test --workers=1`) — 100% passing
   - `npm run package:win -- --publish never` — fresh installer built cleanly into `release/`
   - `node scripts/packaged-smoke.mjs` — pass
   - `npm run package:ota` — pass
   - `npm run security:audit` — pass (zero leaks, zero local user paths, zero scratch files)
   - `npm audit --audit-level=high` — 0 high/critical
3. **Verify `%TEMP%\al-dafter-review` is freshly seeded, clean, and ready for live launch.**
4. **Local Commit on `main` (NO new branch, NO `git push`!):**
   - Ensure `git status` is completely clean (zero untracked scratch files, zero stray root `out-*`/`release-*` dirs).
   - Report exact commit SHA(s), verification counts, visual diff findings/fixes, and `%TEMP%\al-dafter-review` page/database counts **directly back to Lead Architect thread `bbf5d9f7-69cb-4f29-b7c0-c32a1e50b553` via `t3_thread_send`**!
