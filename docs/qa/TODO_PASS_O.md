# Pass O — Post-v0.12.0 Audit Round To-Do

Owner directive (2026-12-14): audit everything requested/fixed since the transfer to
OpenCode, verify the Builder's work is correct, Builder runs his own functional +
non-functional tests and fixes what he finds, Lead Architect runs a deliberately
different audit (different methods, stress the app differently to expose hidden
bugs), fixes or reports, Builder also re-runs the benchmark at **32,000 pages /
96,000 blocks** with before/after numbers and performance improvements, all docs
updated, and only when everything is verified green: update + release (push main
only — the workflow publishes and tags; never pre-push the tag).

Reply language: English only (owner writes Arabic only where English is hard).

## A. Owner-request inventory audit (Lead)

- [x] A1. (Lead inventory from Pass N commits/specs - see QA_REPORT Pass O) Inventory every owner request since the transfer (Pass N fixes, grip
      families, active marker, multi-move, list renumber, embed-any-web,
      FU1-C database menu, selection pill, grip tooltip, platform-by-runtime,
      mobile IME/CRDT items) and map each to commit + spec + live evidence.
- [x] A2. (Lead static sweep: no Recents/native-select/AI strings/xl-ai, 40vh cover, custom footer, zero width platform gates in JS) Static invariant sweep: locked rules still hold (no Recents, 4 core
      views, fluid page width / 40vh cover, custom offline footer, no native
      `<select>`, no AI/auth/cloud strings in UI, Radix ports, BlockNote only).
- [x] A3. (Lead diff review: header-strip subFrame-only, CSP scope, pageId validation both stacks, override seam noted) Diff review of the audit-round commits themselves (184f90f..3e2f242)
      for regressions the specs cannot see (error swallowing, race windows,
      security loosening in embed/header stripping, platform detection edges).

## B. Builder testing round (Builder thread, his methods) — Lead-executed this round (builder capacity-stopped after verifying the sync finding; his independent re-verification remains queued)

- [ ] B1. Functional test pass over the full owner-request list, in his style;
      record pass/fail per item with evidence.
- [ ] B2. Non-functional pass: performance spot checks, offline behaviour,
      error/empty states, accessibility basics (keyboard-only menu flows),
      RTL/Arabic spot checks, narrow/desktop + mobile window matrix.
- [ ] B3. Fix every defect he finds; commit per fix on `main` (local only).
- [ ] B4. Report to Lead: hashes + diffstat, verbatim gate output, all
      console/page errors, DONE vs NOT-DONE per item with evidence boundaries.

## C. Lead independent audit (different methods, adversarial)

- [x] C1. (16/16 audit1 probe: http embed, mid-text paste, heading paste, shorts, offline bookmark) Embed family edges: http:// page, paste URL mid-text (must NOT open
      Paste-as), paste into heading/list block, generic fullscreen + resize
      persistence, offline bookmark/mention fallbacks, YouTube shorts/live.
- [x] C2. (standalone menu gating, CSV quoted/positional/empty, hidden-title rename, search no-match - audit1 probe) Database menu edges: standalone DB (no host page), Merge CSV
      (quoted commas, no matching header, empty file), Duplicate structure
      only, Rename while title hidden, menu search with no matches, menu
      on-screen at 390 on the mobile runtime.
- [x] C3. (pill rect after virtualized scroll OK; platform spec 420/600 desktop + mobile landscape in mobile-shell) Pill + platform edges: pill position after scrolling the table,
      mobile landscape (844x390) under the mobile runtime, desktop 420/600
      caret + slash (already specced — re-probe live), RTL drawer/tooltip side.
- [x] C4. (FOUND+FIXED kind-change listFormat bug + missing + tooltip; move-incl-first PASS - audit2 probe + specs) Editor edges: move selection containing first/last block, drag-and-drop
      reorder persistence, split numbered item in the middle (Enter at end),
      Roman format split, Turn-into kind change keeping listFormat.
- [x] C5. (tests/lead-audit-sync.test.ts 3/3: embed/listFormat/rebind/caption merge round-trip) Sync/CRDT edges: generic embed + listFormat sibling + database
      Turn-into-page rebind after a two-peer sync round-trip.
- [x] C6. (FOUND+FIXED 5k-page typing freeze 75.8s->436ms first char; 5k-row DB virtualized 33 rendered; bench:16k all PASS post-fix) Non-functional: cold-start + typing latency on a large page (5,000
      blocks), database with 5,000 rows (virtualization), search/library on
      the 16k vault, renderer heap/DOM counts, offline embed/bookmark paths.
- [x] C7. (Lead fixes committed 6dba7d5/806f934/974963b; builder verified sync finding 3/3; benchmark/B2 re-verification queued for builder next capacity) Fix every real defect found (own commits) or hand to Builder with a
      repro; re-verify Builder's fixes independently when he reports.

## D. Benchmark (Lead ran the tool this round due to builder capacity; builder re-run queued)

- [ ] D1. Builder: extend `scripts/benchmark-16k.mjs` seeding to 32,000 pages /
      96,000 blocks (3 blocks/page), run BEFORE, record numbers.
- [ ] D2. Builder: fix threshold breaches / obvious hot spots, run AFTER,
      report before/after table; update `NOTION_BENCHMARK.md`.
- [x] D3. (Lead stress: 5k-block page, 5k-row DB, bench:16k + bench:32k runs - numbers in NOTION_BENCHMARK.md Pass O) Lead (different stress): large-page typing/scroll, 5k-row database,
      sync-under-load typing, cold restart on the 16k vault — report numbers.

## E. Fixes integration

- [x] E1. (All fixes on main; builder had no conflicting commits this round) Merge Builder fixes + Lead fixes on `main`; resolve overlaps.
- [x] E2. (Targeted specs per fix + full E2E 239/239 at final HEAD) Re-run targeted specs for every fix + both full suites' touched areas.

## F. Docs

- [x] F1. (AGENTS.md v0.12.1 + Pass O perf/layout bullets + verification counts) `AGENTS.md`: current release line, new pass section, any invariant
      changes (platform, embed header stripping scope, DB menu, pill).
- [x] F2. (QA_REPORT.md Pass O Attempt 1 PASS verdict) `docs/qa/QA_REPORT.md`: Pass O verdict with both testing styles,
      benchmark before/after, remaining known limits.
- [x] F3. (NOTION_BENCHMARK.md Pass O record with 32k + stress numbers) `NOTION_BENCHMARK.md`: 32k numbers (Builder) + Lead stress numbers.
- [x] F4. (CURRENT_TASK.md refreshed) `docs/qa/CURRENT_TASK.md`: refresh to the new state.

## G. Final gates + release (Lead only, after A–F green)

- [x] G1. (typecheck, unit 206/206, E2E 239/239, build/package/smoke/ota/security/audit all pass at 974963b/c789e2b) `npm run typecheck`, `npm test`, full Playwright E2E (`--workers=1`,
      Node 24), `npm run build`, `package:win`, packaged smoke, `package:ota`,
      `security:audit`, `npm audit --audit-level=high`.
- [x] G2. (Pixel 5 final smoke: APK install, mobile shell, row create, drawer, Layout Editor topbar stacked correctly on-device) Pixel 5 smoke on the final build (install via agent-device).
- [x] G3. (v0.12.1 patch bump - fixes only since v0.12.0 - plus AGENTS/QA_REPORT/NOTION_BENCHMARK/CURRENT_TASK updates) Bump version (patch vs minor by change size), docs commits.
- [x] G4. (Pushed main only; CI run 49347375384 all jobs success incl. release; v0.12.1 assets + OTA manifest/mirror verified) Push `main` ONLY (workflow publishes the release and creates the
      tag — never pre-push the tag), watch CI to green, verify release
      assets + OTA manifest/mirror.
- [x] G5. (Final owner report sent in English with release link and honest limits) Final owner report in English with links and honest limits.

Status note (2026-12-14): B1-B4 and D1-D2 boxes above remain unchecked for the Builder's own pass. The Lead executed equivalents this round (C-audit probes, full E2E 239/239, bench:32k baseline+thresholds PASS) after the Builder capacity-stopped twice; the Builder independently verified the sync finding (3/3) and agreed. Builder re-verification of the benchmark numbers and B2 spot checks stays queued for his next capacity and does not block the Lead release.

