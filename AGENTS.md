# AGENTS.md

Canonical engineering rules, commands, and architectural invariants for contributors and coding agents working on AL-Dafter.
Check [`package.json`](package.json) for the current version and dependencies, and [`CHANGELOG.md`](CHANGELOG.md) for release history.

## Project identity

AL-Dafter is a private, offline-first, local-first Notion-style personal workspace for Windows, Linux, Android, and HTTPS/PWA browsers. One person owns the workspace.

Core philosophy:

- Local data is authoritative and stays on the user's device.
- Sync is optional, direct, and end-to-end encrypted peer-to-peer.
- The UI delivers Notion-grade craft while strictly preserving the exclusions below.
- External AI agents may control the app through the local stdio MCP server; that never makes AI an in-app feature.
- Ship only after typecheck, tests, build, security audit, and relevant E2E/package checks pass.

## Non-negotiable rules

- **NO AI features.** Never add AI chat, AI prompts, AI buttons, AI autofill, summarizers, agents, or model calls inside the app.
- **NO authentication or accounts.** Never add Sign In, Sign Up, Log Out, account switching, members, permissions, property access controls, billing, or cloud user identity.
- **NO custom storage backend.** Never add a self-hosted sync server, remote database API, or cloud workspace. Data stays local and syncs directly over WebRTC/Yjs.
- **Permanent emoji exclusion list (`src/shared/emoji-filter.ts`).** Never re-add excluded emojis/symbols into `IconPicker.tsx`, `emoji-shortcodes.ts`, `blocknote-emoji-data.ts`, reactions, custom emojis, or vault/CRDT icon paths. `tests/emoji-filter.test.ts` permanently enforces this.
- **First-party naming ownership.** Never name AL-Dafter source files, database files, TypeScript/React symbols, or CSS classes after third-party apps (comments, `.md` docs, factual external-format import UI, and narrow backwards-compatibility readers are fine).
- **NO secrets in Git.** Never commit or print GitHub tokens, Android keystores/passwords, pairing secrets, TURN credentials, `.env` values, or user vault data.
- **NO silent data loss.** Never store user data inside installation directories (`out/`, `release/`, `resources/app.asar`, OTA cache). Never apply an update or workspace restore before the mandatory pre-update/pre-restore safety backup succeeds.
- **NO unsigned boundary assumptions.** Validate manifests, paths, URLs, IPC payloads, and remote update metadata before use.
- **Preserve linking and CRDT integrity.** Inline `@` mentions, `[[` links, backlinks, synced blocks, and database relations must keep working through SQLite, IndexedDB, and Yjs.
- **Ask before destructive or external actions** (such as pushing, tagging, or publishing a release) unless the user explicitly authorized it.

## Tech stack (see `package.json` for exact versions)

| Area | Technology | Role |
| --- | --- | --- |
| Runtime | Node.js 24 (required for E2E & CI) | Builds, tests, MCP, release scripts |
| Desktop shell | Electron + `electron-vite` + `electron-builder` | Sandboxed renderer, context isolation, narrow preload IPC, NSIS & AppImage/deb |
| UI & Overlays | React, TypeScript, Radix UI primitives | Renderer, shared contracts, portaled overlays (`WorkspaceDialog`, `WorkspacePopover`, `WorkspaceSelect`) |
| Editor | BlockNote (`@blocknote/core`, `@blocknote/react`, `@blocknote/ariakit`) | Sole block editor (`@blocknote/xl-ai` is never installed) |
| Database engine | TanStack Table, TanStack Virtual, `dnd-kit` | Virtualized table rows, column/row/card drag-and-drop |
| Desktop storage | `node:sqlite`, WAL, schema v13 (`al-dafter.sqlite`) | Pages, blocks, databases, rows, comments, settings, per-room CRDT state, binary BLOB assets |
| Web / mobile storage | IndexedDB v4 (`O(changed)` incremental `PendingDelta`) | Atomic dirty-record persistence, backups, binary `Uint8Array` assets |
| Mobile shell | Capacitor (Android min SDK 26, target SDK 36) | Native Android wrapper, barcode scanner, `@capacitor/local-notifications` |
| CRDT & P2P sync | Yjs, native chunked WebRTC + PeerJS fallback, AES-256-GCM | 16 KB chunked binary packets, PBKDF2-SHA256 (100k), `HELLO_SV`/`DELTA`, encrypted `MSG_PEER_INFO` |
| Updates & OTA | `electron-updater` (GitHub HTTPS) + Service Worker OTA | Native differential installers and SHA-256 verified web bundles |
| Local agent surface | `@modelcontextprotocol/server` (24 stdio tools) | Local external agent access enforcing password-locked sections |
| Verification | Vitest + Playwright | Unit/integration tests and Electron/browser E2E suites |

## Exact development and verification commands

Run from the repository root:

```bash
npm ci
npm run dev
npm run typecheck
npm test
npm run verify
npm run build
npm run build:mobile
npm run package:win -- --publish never
npm run package:linux -- --publish never
npm run package:ota
npm run security:audit
npm audit --audit-level=high
```

Playwright E2E (Node 24 required — on Node 22 `sanitize-html`/`entities` ESM fails to link):

```bash
npm run test:e2e -- --workers=1
PLAYWRIGHT_BROWSERS_PATH="D:/playwright-browsers" npm run test:e2e -- --workers=1
```

Packaged Windows smoke:

```bash
npm run package:win -- --publish never
node scripts/packaged-smoke.mjs
```

- Electron launch helpers in `tests/e2e/helpers.ts` clear `ELECTRON_RUN_AS_NODE` before spawning (agent shells often set it to `1`, which breaks Electron launch).
- There is **no separate lint script**. Never claim lint passed.

## Permanent engineering invariants

### Shell, layout & chrome

- **Fluid container-aware page width.** `.editor-page` uses `container-type: inline-size` with `--editor-gutter: clamp(20px, 5.6cqi, 56px)` and `max-width: min(100%, 1000px)` in standard mode (never a rigid `720px` box). Per-page **Full width** expands header, body, blocks, databases, and media to `100%` and persists in `pages.layout_json`.
- **Frameless two-tier desktop top bar.** Row 1 (`.topbar-tab-row`) owns collapsed-sidebar trigger, Back/Forward, Undo/Redo, open tabs, and `+` New Tab (`NewTabDialog` split switcher; `Ctrl+N` still creates a page directly). Row 2 (`.topbar-page-row`) owns interactive breadcrumb popovers, static `.topbar-section-label`, and page actions. Under `html.has-titlebar-overlay`, Row 1 reserves `144px` for Windows window controls (mirrored in RTL, released in fullscreen).
- **Custom offline sidebar & core views.** The sidebar has **no Recents section** and keeps the custom 44px offline footer (text/vector workspace badge, sync dot, Help/shortcuts, 2x2 Quick actions — never `<img>`). The four non-erasable core nav views are **Home**, **Graph**, **Library** (virtualized table, non-draggable rows), and **Meetings**. Header buttons never shrink; `.sidebar-resizer` mounts only while expanded and stays transparent with a neutral hover hairline; `Settings → Sidebar → Collapse sections on startup` persists and syncs via `SyncedWorkspaceSettings`.
- **Covers, icons, hover strip & outline.** Desktop cover height is owner-locked at `clamp(320px, 40vh, 380px)` with vertical Reposition. Cover tabs are Gallery (`COVER_GRADIENTS` + `/covers/gallery/` + `/covers/space/`), Upload, Link, and Workspace Cover Album; `normalizeBundledCoverPath()` in `src/renderer/assets.tsx` remaps legacy `/covers/notion-gallery/` and `/covers/notion/` paths everywhere. Above-title actions (`Add icon`, `Add cover`, `Add comment`, `Customize layout`, backlinks) live in a normal-flow row. `PageOutlineRail` is a zero-height sticky overlay before the editor.
- **Radix overlays & zoom.** Zero native `<select>` elements exist (`WorkspaceSelect` wraps Radix Select). `WorkspaceDialog` shares its content node via `ModalLayerContext` so nested `WorkspacePopover`s stay inside the dialog focus scope. `LayoutEditor` opens full-page with `LayoutTemplate` icon. Preload owns live zoom (`0.6–2.0`, step `0.1`, restored once after settings load). Arabic (`dir="rtl"`) mirrors shell, gutters, popovers, and chevrons while content uses `dir="auto"`.
- **App icons.** Canonical master is `assets/al-dafter-logo.png` (transparent corners asserted by `npm run icons` and `tests/icons.test.ts`). Emoji render through system color emoji fonts (`--font-emoji`).

### Editor, blocks & unified menus

- **BlockNote is the sole editor** (`src/renderer/components/editor/`). Heading scale is H1 `30px`, H2 `24px`, H3 `20px`, H4 `16px` (`line-height: 1.3`, weight `600`; `.small-text` scales to `26/21/18/14px`).
- **Synced blocks & external reconciliation.** Vault `updateBlock` rewrites the sync root and every copy in one transaction. External P2P/MCP updates reconcile into a mounted editor only when `!dirty` using a monotonic revision guard and adopting the editor's round-trip baseline.
- **Locked-page persistence safety.** `useBlockNotePersistence` never auto-seeds, flushes, or retries inserts on locked pages; `App.tsx` batches large inserts in 150-block chunks (`insertBlocksBatched`).
- **Unified grip menus & click-to-open `Move to`.** Block (`block-menu-capabilities.ts`), embedded database, database row, and EX Table row grip menus (`⋮⋮`) anchor left of the grip in LTR (right in RTL), apply translucent blue target highlights, suppress grip tooltips while open, show signature blue submenu chevrons (`rgb(35, 131, 226)`), and never show `Search actions…` inputs or shortcut badges (all shortcuts live in `Settings → Help & shortcuts`). Destructive actions distinguish `Move to Trash` vs permanent `Delete` and turn red on hover.
  - `Rename` opens the floating `[Icon | Title]` `WorkspaceRenamePopover` (direct title clicks stay inline).
  - `Move to` is **strictly click-to-open** (never hover-triggered), closing the parent menu and opening a standalone collapsed `Pages` tree card (`WorkspaceMoveToPopover`). Locked-section pages refuse to expand, hide nested subpages from search, and prompt unlock before moving. Block moves remove live blocks immediately (`0ms`, zero ghosts).
- **Rich native blocks.** Transparent resizable Whiteboard, offline `/` Slash menu (zero AI/cloud), URL `Paste as` menu (Mention/Embed/Bookmark/URL), KaTeX equations, Mermaid-lite, Tabs, HTML sandbox, offline PDF/Office/Adobe/SVG viewers, and Sidebar ↔ Editor drag-and-drop.

### Databases & frameless `EX Table`

- **Data truth & views.** Boards group only by the configured property (`normalizeViewConfig` preserves `groupBy`); Gallery previews use row cover or real body snippets (`gallery-preview.ts`). Database titles are inline-editable; view tabs have a real context/click menu and display a **blue top accent line (`border-top: 2px solid var(--blue)`) on the active tab**.
- **Shared property system.** `PropertyMenu`, `PropertyIconPicker`, and `src/shared/property-format.ts` serve both Databases and `EX Table` (zero AI/permissions): monochrome icons, 10 option colors + drag-sorted options, 17 number/currency formats, live `Number`/`Bar`/`Ring` cells with `dir="ltr"` BiDi isolation, formatted `Calculate` footers, and Date formats.
- **Clean frameless tables & toolbar minimize.**
  - Base `.database-popover button` defaults stay wrapped in `:where(...)` so specialized controls (such as `View settings → LAYOUT` icon cards and `Hide all`/`Show all`) are never crushed by selector specificity.
  - Header Select-All checkboxes stay hidden (`opacity: 0`) at rest on desktop and reveal on hover, focus, or active selection (remaining reachable on touch devices).
  - Left gutter cells (`.table-select-cell` / `.text-table-select*`) have zero borders; `+ New page` aligns flush under the title column with no stray bottom `tfoot` hairline; wide desktop tables pin `.add-property-cell` sticky at `z-index: 7`.
  - Both Database views (`viewConfig.toolbarMinimized`) and `EX Table` (`ExTableData.toolbarMinimized`) provide a hover-revealed `»` Minimize / `«` Expand toggle that collapses toolbar actions cleanly and persists across reloads.
- **Frameless multi-sheet `EX Table`.** Stored in `BlockKind = 'textTable'` JSON (`ex-table-engine.ts`, CSP-safe recursive-descent parser — **never `eval` or `new Function`**). Renders frameless on the page with one consolidated toolbar (title + `•••`, centered `[A2] [fx] [input]`, `»` Minimize, blue `Σ` dropdown, compact `"Search"`, Filter, Sort, Columns, `+ New`), `0px`-jump bottom sheet bar with the blue top accent line on the active sheet tab, and capture-phase/modifier shortcut guards (`Ctrl+K` bubbles globally; Backspace-to-title skips form inputs).

### Mobile runtime & touch UX

- **Runtime platform detection, never width gates.** `detectRuntimePlatform()` in `src/renderer/viewport.ts` sets `html[data-mobile]` before first paint (Capacitor = mobile, Electron = desktop, coarse web = mobile, `al-dafter:platform-override` test seam). All `.is-mobile-sheet`, `.mobile-sheet-backdrop`, and `44px` touch rules live under `html[data-mobile='true']` in `mobile.css` so landscape phones and tablets stay native while narrow desktop windows keep desktop chrome.
- **IME & touch ergonomics.** `viewport.ts` tracks `visualViewport` (`--vvh`, `--vv-top`, `--kb-inset`, `html.is-ime-open`); full-screen dialogs size via `height: min(100dvh, var(--vvh, 100dvh))` without double-subtracting `--kb-inset`. `shouldAutoFocusInput()` prevents unsolicited keyboard popups; `MobileEditorToolbar` docks cleanly above the keyboard and suppresses desktop hover menus; hover-only controls become tap-accessible.

### Storage, custom drives, sync, calendar, import & security

- **Storage & custom drives.** Vault file is `al-dafter.sqlite` (auto-migrates legacy `al-dafter-notion.sqlite` via `VACUUM INTO` + integrity check + backup). `src/shared/data/paths.ts` resolves `AL_DAFTER_DATA_DIR` > `storage-location.json` > OS default for both Electron and MCP; `validateCustomDataDir` blocks drive roots, install dirs, and nested paths. Windows (`build/installer.nsh` same-volume `customRemoveFiles`/`customUnInstallCheck`) and Linux (`linux-appimage.ts` + `scripts/install-linux.sh`) support custom-drive installs and same-drive updates.
- **Assets & backups.** Uploads use chunked `asset:<sha256>` storage (binary BLOBs in SQLite v13, `Uint8Array` in IDB v4, root-level `assetChunks` in Yjs). Full `.zip`/`.sqlite`/local restores always create a pre-restore safety backup first and strip pairing secrets from portable `.zip` exports. Android backup rules permit cable device transfer while blocking cloud upload.
- **Encrypted P2P sync.** Lazy-loaded `p2p-sync.ts` uses 16 KB chunked binary AES-256-GCM envelopes over native WebRTC (with PeerJS fallback and optional local Signaling/STUN/TURN), `HELLO_SV`/`DELTA` catch-up, deterministic starter UUIDs, adaptive typing debouncing, pre-decryption rebasing, and encrypted `MSG_PEER_INFO` (`0x03`) exchanging only allowlisted coarse `{ kind, platform }` (never hostnames, IPs, or device IDs).
- **Offline Calendar, Alarms & Import/Export.** `Meetings` manages offline Events & Reminders with recurrence, 5 built-in Web Audio rings + custom ringtones (`<= 512 KiB`, max 20), 24h missed-alarm recovery, Desktop OS notifications, and Android `@capacitor/local-notifications`. Notion & Obsidian `.zip`/folder/file importers chunk block inserts (`<= 150` blocks), preserve folder hierarchy, YAML frontmatter, wikilinks, and original attachment formats.
- **Security boundaries.** PBKDF2-SHA256 section locks are enforced across both UI and all 24 MCP tools. Electron enforces default-deny permissions, `handleTrusted` IPC origin checks, allowlisted embed anti-framing, sandboxed iframes, and `javascript: false` PDF print. `link:preview` uses single-lookup DNS + `net.BlockList` + full IPv6/IPv4-mapped hex blocking + pinned-IP requests. OTA uses HTTPS-only GitHub Contents API + `raw.githubusercontent.com` SHA-256 verification. `scripts/security-audit.mjs` fails closed on leaks and unsupported archive methods.

## Testing & Definition of Done

- Keep selectors stable (`data-row-id`, roles, labels); never weaken assertions or convert cleanup errors into skips. Test-only hooks (e.g., `AL_DAFTER_TEST_FAIL_ROW_UPDATE_ONCE`) must never run in production.
- **Review vault helper:** `node scripts/seed-review-vault.mjs --source <sanitized-export.json> --target <dataDir>` seeds test vaults cleanly without committing personal paths or screenshots.
- **Known limits to keep documented:** one embedded database renders per page (`pageDatabase` binds the first attached database); concurrent rich-text formatting on the exact same serialized HTML block can still duplicate visible content across P2P peers.

Before marking work ready to ship:

1. Requested behavior is implemented without violating any rule or exclusion above.
2. `npm run typecheck`, `npm test`, `npm run build`, and all relevant Playwright E2E specs pass (`--workers=1`).
3. Mobile changes also pass `npx cap sync android` (exact `out/renderer` ↔ Android bundle parity).
4. `npm run security:audit` and `npm audit --audit-level=high` pass cleanly; packaged/OTA smoke passes when release-relevant.
5. No secrets, user data, scratch screenshots, or generated release artifacts are staged in Git.
