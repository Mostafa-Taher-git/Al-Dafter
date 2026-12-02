# AL-Dafter Fidelity Addendum v1 and Phase 1 Approval

## Summary

The owner reviewed the current AL-Dafter build against Notion Desktop and found many differences. They appear in galleries, modals, typing behaviour, table and page hover, styling, UI and UX. The target is unchanged: a copy of Notion Desktop that differs only by the small list in section 8.

This addendum changes **how fidelity is measured**. It does not replace the Master Plan. It adds three things:
- A style-token and component-spec extraction step that reads values directly from Notion Desktop.
- A full state matrix for every component.
- Tighter thresholds than the 3% and 5% in the Master Plan.

Phase 0 is accepted with the rulings in section 1. Phase 1 is approved with the expanded scope in section 5.

---

## 1. Phase 0 rulings

| Item | Ruling |
|---|---|
| CI | Accepted. Run 46905302525 on commit `5b340e3` shows only Node 20 and setup-java deprecation warnings and no failure annotations [1]. Keep the run URL in every later report |
| Tests | Accepted. 83 tests in the split suites, with no assertion weakened |
| Extra spec file `editor-save.spec.ts` | Accepted |
| `Editor.tsx` edited without a prior split | Logged as a rule 6 breach. Do the behaviour-preserving split of `Editor.tsx` as the **first commit of Phase 1**. Then split `vault.ts`, `DatabaseView.tsx` and `App.tsx` before any later phase edits them. Run the full suite after each split |
| `rea-agents` blocked on Node 22 | Run it through Node 24 with `npx`. If that still fails, mark it BLOCKED and continue. It is optional, because Playwright and CDP are enough for the harness |
| Missing `notion-37-pages-complete-audit.md` | Treat the old 47-page audit as lost. Do not rely on it. Phase 2 builds the Ledger from the live app, and Phase 7 re-crawls every page with the harness |
| Legacy captures copied to `.parity/ref/legacy/` | Accepted. Keep them as reading material only |

---

## 2. What the Master Plan missed

The Master Plan trusted the feature list and a pixel diff. Neither is enough for "identical in every detail."

1. **The all-features page is a feature index, not a UI spec.** It lists names and one-line descriptions only: 37 features under A, 15 under B, 29 under C, and so on through Z [2]. It has no hover states, spacing, popover geometry, typing rules or motion. It tells the agent *what exists*. It cannot tell the agent *how it looks or behaves*.
2. **The real specification is the installed Notion Desktop app.** It is Electron and reachable over CDP on `127.0.0.1:9223`. Its DOM, computed styles, CSS variables, animations and event behaviour can all be read directly from there.
3. **A pixel diff alone is too blunt.** It misses a wrong hover colour, a wrong transition duration, a wrong Enter or Backspace rule, and anything that only appears on interaction.
4. **The earlier font assumption is withdrawn.** The Master Plan said to use Inter and allow extra diff because licensed fonts are missing. Notion Desktop runs on the owner's own machine, so it uses fonts already installed there. Read the exact `font-family`, sizes, weights and line heights over CDP and use the identical stack. Do not substitute fonts.

---

## 3. The fidelity method: five layers

Every component is specified and checked in all five layers. A row is not NEEDS REVIEW until all five pass.

### Layer 1: Design tokens (extract once, then use everywhere)

From Notion Desktop over CDP, in Light and Dark:
- Dump every CSS custom property from `:root` and `body` to `.parity/ref/tokens/notion-light.json` and `notion-dark.json`.
- Record the font stacks, the type scale (size, weight, line height, letter spacing), the colour palette (text, background, border, accent, the ten text and background colours, tag colours), border radii, shadows, spacing, z-index layers, icon sizes, and the scrollbar styling.
- Generate AL-Dafter's `tokens.css` from these files. Then **ban hardcoded values**: a lint script fails the build if a component uses a raw colour, radius, shadow or font size that is not a token.
- Record the Notion version in every token file.

### Layer 2: Component spec cards (DOM, geometry and computed style)

For every component, a card in `docs/parity/specs/<component>.md` containing:
- The DOM structure (tag tree, roles, aria labels, `contenteditable` boundaries) at a level an engineer can reproduce.
- A computed-style table for every significant element: size, padding, margin, gap, border, radius, shadow, colour, font, line height, opacity, cursor, `transition`, `z-index`, `overflow`.
- Notion's responsive behaviour at 1024, 1280, 1440, 1920 and 2560 px widths.

### Layer 3: State matrix

Every interactive component is captured in each state that applies, in Light and Dark:

| State | Examples |
|---|---|
| rest, hover, focus, focus-visible, active/pressed | buttons, rows, cells, tabs |
| selected, multi-selected, dragging, drop-target | blocks, rows, cards, sidebar items |
| empty, one item, many items, overflow, long text | databases, galleries, menus |
| open, closing, nested-open | popovers, modals, peek panels |
| disabled, locked, read-only | locked views, locked pages |
| RTL | every component, with the owner's Arabic pages as content |

### Layer 4: Motion

For every transition (menu open and close, peek slide, sidebar collapse, hover fade, drag lift, modal appear):
- Read `transition-duration`, `transition-timing-function` and `transition-delay` from computed style, and read keyframes through `document.getAnimations()`.
- Record a CDP screencast around the interaction and keep the frame strip.
- AL-Dafter must match duration and easing within ±20 ms and the same easing curve.

### Layer 5: Behaviour and typing

Behaviour is tested with scripted keystrokes and mouse events, run in both apps and compared by resulting DOM text, block types and caret position. This is where the "writing feels different" complaint gets fixed.
- Markdown shortcuts: `#`, `##`, `###`, `-`, `*`, `+`, `1.`, `[]`, `>`, `---`, triple backtick, `"`, `$$`, and what happens on Space versus Enter.
- Enter, Shift+Enter, Backspace at the start of a block, Tab and Shift+Tab, Delete, and Enter on an empty list item.
- Arrow-key movement across blocks, Ctrl+A press counts (text, block, page), Shift+click and Shift+arrow multi-block selection, Esc to select a block.
- Slash menu: filtering, aliases, ordering, keyboard navigation, and Esc.
- Paste: plain text, rich HTML, Markdown, URLs (bookmark, mention or embed choice), images.
- Undo and redo granularity, IME and Arabic input, RTL caret, and cursor placement after each operation.
- Drag: handle behaviour, drop indicator line, auto-scroll, column creation, and multi-block drag.

---

## 4. Thresholds (replace the 3% and 5% rule)

| Check | Rule |
|---|---|
| Computed style of every spec-card element | Exact match for colour, font, weight and radius. Size, padding, gap and position within ±1 px |
| Pixel diff, component | ≤ 1.5% |
| Pixel diff, full screen | ≤ 3% |
| Motion | Duration within ±20 ms, same easing |
| Behaviour scripts | Identical resulting document and caret |
| Tolerated sources of diff | Only the Deviation Registry (section 8) and the live text caret, selection highlight timing and OS scrollbars. Mask these regions explicitly |

If a diff cannot be brought under the threshold, the agent writes the cause into the report. It does not raise the threshold.

---

## 5. Phase 1 (approved), expanded scope

Send "APPROVED: continue to Phase 1" with this scope. Phase 1 now has four parts.

| Part | Deliverable |
|---|---|
| 1.0 | Behaviour-preserving split of `Editor.tsx` (first commit), then `vault.ts`, `DatabaseView.tsx`, `App.tsx`. Full suite after each |
| 1A | Capture and diff harness exactly as in the Master Plan: `capture-notion.mjs`, `capture-aldafter.mjs`, `scenarios.json`, `diff.mjs`, the "AL-Dafter Parity Lab" Notion content with an identical AL-Dafter seed, and `npm run parity` commands |
| 1B | `scripts/parity/extract-tokens.mjs` (Layer 1), `scripts/parity/extract-spec.mjs <selector>` (Layer 2, writes a spec card with computed styles and DOM), `scripts/parity/record-motion.mjs` (Layer 4), and a `tokens-lint` script that rejects hardcoded values |
| 1C | `scripts/parity/behaviour/` with a scripted keystroke runner that executes the same Layer 5 script in both apps and diffs the resulting document |
| 1D | Pilot on **five** scenarios: sidebar open, collapsed plus hover peek, empty new page, slash menu, and one database table with hover on a row. Deliver tokens JSON, a spec card for each, side-by-side images, diff scores and one behaviour script (Markdown shortcuts) |

**Acceptance for Phase 1:** the owner confirms the comparison is fair (same size, theme and content), the token files exist for Light and Dark, and the behaviour runner produces a readable diff for at least ten typing cases.

---

## 6. Ledger seed from the all-features page

Phase 2 starts from the 37-to-Z list on `notion.com/product/all-features` [2] and then adds every UI interaction seen in Notion Desktop. The starting classification below is a proposal. The owner approves it in Phase 2.

| Class | Features |
|---|---|
| INCLUDE (match 1:1) | Add page, Backlinks, Basic blocks, Board view, Breadcrumb, Chart view, Code blocks, Column, Comments, Dashboard view, Database properties, Dependencies, Edit pages, Embeds, File uploads, Formula, Insert blocks, Library, List view, Locked views, Locking, Loom embed, Media blocks, Mentions, Mermaid, Move page, Navigation, Page export, Page links, Rollup, Search filters, Sidebar, Sprints, Sub-items, Tabbed view, Table, Table view, Tabs (Beta), Templates, View controls, Wiki |
| ADAPT (local-only version, needs approval) | Backups (local export and restore), Database automations (local triggers only, no Slack or email), Feed view and Map view (decide in Phase 2, Map needs tiles), Form builder and Form questions (forms saving to a local database), Help (local docs and shortcuts), Inbox and Notifications (local mentions and reminders), Offline access (already the default), Reminders (local notifications), Version history (local snapshots) |
| EXCLUDED | AI Autofill, AI connectors, AI editing, AI Q&A, AI writing, MCP, Notion Agent, Skills, API, SDK, Notion CLI, Audit log, Closed access, Open access, Guest, Invite controls, Members, Owners, Permissions, Profile, Role-based access, SAML SSO, SCIM API, User Group, Teamspaces, Workspace directory, Enterprise search, Database sync, Send email, Web Clipper, Workers |

The project's own local MCP server (K7) is separate from Notion's MCP feature and stays.

Features absent from this list but visible in the app (hover cards, peek panels, drag indicators, context menus, tooltips, the quick-start rows on an empty page, gallery card hover, table row hover and the row open button) go into the Ledger from direct inspection of Notion Desktop. The all-features page will not mention them.

---

## 7. Component checklist the owner named (each becomes a spec card and a scenario family)

| Component | Must be matched |
|---|---|
| Gallery view | Card size options, cover and preview modes, card hover and shadow, properties shown on card, add-card tile, empty state, open-in-peek animation |
| Modals and dialogs | Center peek, Quick Find, settings dialog, confirm dialogs: size, radius, backdrop, enter and exit animation, focus trap, Esc, click-outside |
| Table and database rows | Row hover highlight, the row `Open` button on hover, the drag handle, cell hover, cell edit mode, selection of cells and rows, column header menu, column resize cursor and guide, footer `Calculate` hover |
| Pages inside a table | Row opened as side peek, center peek and full page, with the same chrome and property list as Notion |
| Typing and blocks | All of Layer 5 |
| Page chrome | Cover, icon, title, hover strip, properties area, backlinks, comments, full-width and small-text toggles |
| Sidebar | Row height, hover buttons (our approved difference), drag reorder, favourites, nesting, context menu, resize, collapse |
| Popovers and menus | Slash, `@`, `[[`, block action menu, selection toolbar, colour menus, turn-into menu, column menus |
| Toasts, tooltips, scrollbars | Position, timing, styling |

Each component is verified in the full state matrix of Layer 3.

---

## 8. Deviation Registry (the only allowed differences)

Everything not on this list that differs from Notion Desktop is a bug.

| ID | Allowed difference |
|---|---|
| D1 | Sidebar hover-button style (owner-approved change) |
| D2 | Collapsed-sidebar toggle in the Gemini style, with the AL-Dafter logo at top-left, and the floating peek drawer |
| D3 | Sidebar header and Search pill arrangement, with no "or ask", and the `Home \| Graph \| Meetings` row |
| D4 | Offline footer `Mostafa Taher ⌄  ?  2x2` |
| D5 | P2P E2E sync (Yjs and WebRTC) and its pairing UI in Settings |
| D6 | Local storage, OTA updater and local MCP server |
| D7 | Removal of every AI surface, every account and sign-in surface, and every cloud-only surface |
| D8 | Multi-tab strip, only if the owner confirms it stays |
| D9 | Brand name, logo and app icon |

New entries need the owner's written approval.

---

## 9. Changes to the Master Plan phases

| Phase | Change |
|---|---|
| 2 | Ledger rows now carry the spec card link and the state-matrix list. All-features is the seed, and live Notion Desktop inspection is the main source |
| 3 to 6 | Acceptance uses section 4. Each component needs its spec card, state matrix, motion record and behaviour script before NEEDS REVIEW |
| 7 | The 47-page mirror test is rebuilt from scratch with the harness, since the old audit file is missing. Page diff ≤ 3% full screen |
| 8 | Mobile reference comes from Notion's mobile previews and the owner's screenshots, since Notion Desktop cannot show mobile layout |

---

## 10. Prompt to send now

```prompt
APPROVED: continue to Phase 1.

Read the attached "AL-Dafter Fidelity Addendum v1" and save it as docs/parity/FIDELITY_ADDENDUM.md in its own commit. It is part of the Master Plan and overrides it where they differ (thresholds, fonts, Phase 1 scope).

Phase 0 rulings (accepted):
- Split Editor.tsx first, in a behaviour-preserving commit, before any other Phase 1 work. Then split vault.ts, DatabaseView.tsx and App.tsx. Run the full suite after each split.
- Try rea-agents through Node 24 with npx. If it still fails, mark it BLOCKED and continue.
- The 37-page audit file is lost. Do not rely on it.

Why this changes how you work: the owner compared AL-Dafter with Notion Desktop and found many differences in gallery, modals, typing, table and page hover, styling, UI and UX. The target is a copy of Notion Desktop, 98% identical, differing only by the Deviation Registry in the addendum (section 8). Anything else that differs is a bug.

Sources, in this order:
1. The installed Notion Desktop app over CDP on 127.0.0.1:9223. Read computed styles, CSS variables, DOM, animations and behaviour directly. This is the real specification. Take your own screenshots.
2. https://www.notion.com/product/all-features. Open it in a browser and read every feature, image, video and mobile preview. It is a feature index and a visual showcase, so use it to build the feature list and the mobile reference. It does not contain pixel or behaviour details.
3. The Master Plan, the addendum, AGENTS.md.

Phase 1 scope: parts 1.0, 1A, 1B, 1C and 1D from section 5 of the addendum. Do not start Phase 2.

Rules that stay in force: no "Verified", no DONE (only NEEDS REVIEW), no weakened assertions, a clipping test for every popover and menu, no tags or releases, .parity/ and .workbuddy-ai/ gitignored and in the security-audit deny list, push to main only after verify, test:e2e --workers=1 and security:audit pass locally and the GitHub Actions run for the commit is green (include the URL), and read images yourself rather than trusting a text summary.

Use the font stack and sizes you read from Notion Desktop. Do not substitute Inter.

If a capability is missing, mark it BLOCKED and say exactly what is missing. Never guess.

End with the end-of-phase report in the format of section 11 of the Master Plan, add a line listing the token files, spec cards and behaviour scripts you produced, leave an isolated AL-Dafter instance open on screen with AL_DAFTER_DATA_DIR pointing to a temp vault, and stop.
```

---

## 11. Next steps

| # | Action | Owner | When |
|---|---|---|---|
| 1 | Save this document, attach it, and send the prompt in section 10 | Owner | Now |
| 2 | Decide whether the multi-tab strip stays (D8) | Owner | Before Phase 3 |
| 3 | Keep Notion Desktop open with `--remote-debugging-port=9223` and create the empty "AL-Dafter Parity Lab" workspace | Owner | Before the agent reaches 1A |
| 4 | Send the Phase 1 report, the CI URL and 5 to 10 images from `.parity/diff/` for review | Owner | After the session |
| 5 | Review the token files, spec cards and the first diff scores, and answer ACCEPT, REJECT or NEED EVIDENCE | Reviewer | Same day |