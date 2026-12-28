# AL-Dafter

**Status: Public Beta (`v0.24.0`)** · **License: [MIT](LICENSE)** · **Platforms: Windows, Linux, Android & PWA**

AL-Dafter is a private, offline-first, local-first Notion-style personal workspace for one person. It runs on Windows, Linux, Android, and HTTPS/PWA browsers with **no accounts, no login, no cloud workspace, and no in-app AI** — while still letting external AI agents connect locally through a built-in **24-tool stdio MCP server**.

<p align="center">
  <img src="assets/al-dafter-logo.png" alt="AL-Dafter logo" width="128" />
</p>

## Screenshots

![AL-Dafter Desktop Workspace — Dark theme with cover, callout, and inline Text Table](docs/screenshots/desktop-workspace.png)

| Databases & Board View | Light Theme & Native Arabic RTL | Mobile-First Android Workspace |
| --- | --- | --- |
| ![Sprint Board view](docs/screenshots/desktop-board.png) | ![Light theme with native Arabic RTL layout](docs/screenshots/desktop-arabic-light.png) | <img src="docs/screenshots/mobile-workspace.png" alt="Mobile Android workspace" width="220" /> |

## Highlights (`v0.24.0` — Public Beta)

- **Instant `Move to` & Consolidated Single-Bar `EX Table`:** Clicking **Move to** from any block, database, or table row menu opens a clean standalone collapsed `Pages` card (no accidental hover flyouts, strict password-locked section protection on expand/search/move, and instant `0ms` block removal with zero ghost blocks). `EX Table` now consolidates its formula input `[A2] [fx]` cleanly into a single top toolbar with a compact `"Search"` field, a blue `Σ` formula dropdown (`SUM`, `AVG`, `MIN`, `MAX`, `COUNT`), and reliable formula editing even when `EX Table` is the first block on a page.

- **First-Party AL-Dafter Architecture & Encrypted P2P Device Cards:** Renamed the local SQLite vault cleanly to `al-dafter.sqlite` with automatic, crash-safe `VACUUM INTO` migration + safety backup for pre-`v0.23.0` installations, moved internal components/assets/CSS to first-party AL-Dafter naming with full backwards compatibility for existing saved covers and inline dates, and upgraded **Settings → Sync & devices → Connected devices** to identify each connected peer inside the AES-256-GCM encrypted channel by real device type and coarse platform (`Desktop · Windows`, `Desktop · Linux`, `Mobile · Android`, `Web browser`, or `Paired device`) with zero hostnames or device IDs exposed.

- **Custom Drive & Folder Storage + Same-Drive Updates (Windows & Linux Desktop):** Install AL-Dafter on any drive/mount on Windows (NSIS directory picker with same-volume cross-drive update & legacy upgrade recovery) or Linux (portable AppImage with in-app **Move app to another drive…** and `install-linux.sh --dir /mnt/data/AL-Dafter`), AND move your workspace SQLite vault + attachments + backups to any drive via **Settings → General → Workspace data folder** so `C:` or `/` never fills up (automatic safety backup, WAL-free `VACUUM INTO` migration, MCP automatically follows).

- **Notion 1:1 Database, Table, EX Table & Unified Menu Parity:** Left-anchored grip menus (`⋮⋮`) with full-target translucent blue highlights and signature blue submenu chevrons (`>`), distinct floating `[Icon | Title]` Rename popovers, searchable hierarchical `Move page to...` pickers, shared Column Property Menus across Databases & EX Tables (monochrome Property Icon Picker, 10 Notion option colors + draggable option sorting, 17 currency/number formats, live `Number / Bar / Ring` cells, formatted `Calculate` footers, Date formats, Freeze/Wrap/Insert/Duplicate), desktop row hover gutters with persisted vertical drag-and-drop row reordering, mobile long-press row menus + `44px` bottom sheets, and a permanent cross-drive Windows NSIS installer update fix.

- **Hardened Local-First Security & Privacy:** Section password locks (PBKDF2-SHA256) are enforced across both the UI and all 24 local MCP server tools; Electron runs default-deny media/geolocation permission handlers, strict IPC sender origin checks, allowlisted embed anti-framing, sandboxed iframes, `javascript: false` PDF print rendering, and SSRF pinned-IP `net.BlockList` validation (blocking IPv4-mapped IPv6 hex bypasses & DNS rebinding). `npm audit` passes with **0 vulnerabilities**.
- **Chunked State-Vector Encrypted P2P Sync:** Direct WebRTC DataChannel sync with AES-256-GCM binary encryption, 16 KB chunked framing + `bufferedAmount` backpressure (large 300+ KB syncs never trip SCTP limits), stateful `HELLO_SV` → `DELTA` catch-up across reconnects, lazy-loaded sync bundle, configurable custom Signaling & STUN/TURN servers, and deterministic starter-workspace IDs (zero duplicate pages on pairing).
- **Zero-Lag Typing & Incremental `O(1)` Storage:** Adaptive P2P sync debouncing eliminates typing freezes on Desktop; Web/Android IndexedDB v4 uses dirty-record delta writes (`< 60 ms` at 20,000 blocks) with no full-workspace `localStorage` serialization bottlenecks.
- **Full Workspace Backup, Export & Restore:** Export the entire workspace (including `> 16 MB` binary attachments, excluding pairing secrets) to a portable SHA-256-verified `.zip`, restore from `.zip`, Desktop `.sqlite`, or automatic local snapshots (always creating a mandatory pre-restore safety backup first), with privacy-preserving Android local device-transfer backup rules that block Google Drive cloud uploads.
- **Offline Calendar, Missed Alarms & Native OS Notifications:** Offline Calendar Events & Reminders with 5 built-in Web Audio rings + custom ringtones (`<= 512 KB`), missed-alarm surfacing (up to 24h after closed/sleep wakeup) with persistent acknowledgment, Desktop OS `Notification` support (restoring from system tray on click), and Android native OS `@capacitor/local-notifications` exact-alarm scheduling.
- **Obsidian-Grade Markdown Vault Import & Export:** Direct folder picker on Desktop (plus `.zip` & single `.md` import) with 2-pass folder-as-parent-page import, YAML frontmatter properties & aliases, preserved-case `[[wikilinks]]`, in-place original-format attachment embeds (`![[image.png]]`, `![[doc.pdf]]`, `![[audio.mp3]]`), callouts, `==highlights==`, hidden `%%comments%%`, footnotes, partial tasks, ordered list start numbers, and one-click full-vault Obsidian Markdown `.zip` export.
- **BlockNote Editor, Multi-Sheet `EX Table` & Offline Pro Viewers:** BlockNote editor with `/` menu, sticky Outline Rail, transparent Whiteboard, multi-sheet formula-powered `EX Table`, offline PDF/Office/Adobe/SVG viewers, virtualized TanStack Databases (Table/Board/Gallery/List/Feed/Calendar/Timeline), frameless two-tier shell, and 32,000-page verified SQLite WAL scalability.
- **Local MCP Server for External Agents:** 24 stdio MCP tools (`@modelcontextprotocol/server`, modern + legacy protocol support) respecting password-locked sections, so external AI agents can read, search, and edit unlocked pages locally without adding AI inside AL-Dafter.

## Download

AL-Dafter is currently in **Public Beta**. Get the latest Windows installer, Linux AppImage/deb, Android APK, web OTA bundle, and `SHA256SUMS` from [GitHub Releases](https://github.com/Mostafa-Taher-git/Al-Dafter/releases/latest).

> [!NOTE]
> **Windows SmartScreen notice:** The Windows installer (`AL-Dafter-Setup-*.exe`) is not code-signed yet, so Windows SmartScreen may show *"Windows protected your PC"*. Click **More info → Run anyway** to install, verify the file against the release `SHA256SUMS`, or build directly from source below.

| Platform | Package | Storage |
| --- | --- | --- |
| Windows | NSIS installer (`AL-Dafter-Setup-*.exe`, any drive) | `%APPDATA%\AL-Dafter` or any chosen drive (`Settings → General`) |
| Linux | AppImage + `install-linux.sh` (any drive) or `.deb` | `~/.local/share/AL-Dafter` or any chosen drive (`Settings → General`) |
| Android | APK, Android 8.0+ (target SDK 36) | App-sandbox IndexedDB |
| HTTPS / PWA | Web bundle (`web-bundle.zip`) | Browser IndexedDB |

## Quick start

### Install and run

1. Download the package for your platform from [GitHub Releases](https://github.com/Mostafa-Taher-git/Al-Dafter/releases).
2. Install or extract it and launch AL-Dafter.
3. Your workspace is created locally on first launch — no sign-up or internet connection required.
4. Optional: open **Settings → Sync & devices**, create a private room, and pair another device with the QR code or pairing text.

### Develop from source

Requirements: **Node.js 24** (recommended; required for Playwright E2E) and npm.

```bash
npm ci
npm run dev
```

Verification & packaging commands:

```bash
npm run typecheck
npm test
npm run verify
npm run build
npm run build:mobile
npm run test:e2e -- --workers=1
npm run bench:16k
npm run bench:32k
npm run security:audit
npm audit --audit-level=high
npm run package:win -- --publish never
npm run package:linux -- --publish never
npm run package:ota
```

See the [Developer Guide](docs/DEVELOPER_GUIDE.md) for platform setup, block authoring, theming, P2P configuration, and release workflows.

## MCP agent access (ready for any agent)

AL-Dafter ships a local **stdio MCP server** (`v0.20.0`) with **24 tools** covering vault status/integrity, full-text + Arabic-normalized search, paginated page listing, page CRUD/move/trash/restore, all 36 block kinds (including `textTable`, `mermaid`, `tabs`, `htmlEmbed`, `syncedBlock`, `callout`, `whiteboard`, `columnList`), full database & row CRUD/view/property management, and page comments — while enforcing password-locked section boundaries across every tool.

Build and run directly:

```bash
npm run build:mcp
npm run mcp
```

### Universal stdio MCP configuration

Works with **Claude Desktop**, **Claude Code**, **Cursor**, **Windsurf**, **Codex**, **Antigravity**, and any standard MCP client (also available as a one-click copy inside **Settings → AL-Dafter MCP**):

```json
{
  "mcpServers": {
    "al-dafter": {
      "command": "node",
      "args": ["/absolute/path/to/Al-Dafter/bin/al-dafter-mcp.js"],
      "env": {
        "AL_DAFTER_DATA_DIR": "/optional/custom/vault/directory"
      }
    }
  }
}
```

- Omit `AL_DAFTER_DATA_DIR` to connect automatically to your default AL-Dafter desktop vault (`%APPDATA%\AL-Dafter` on Windows, `~/.local/share/AL-Dafter` on Linux, `~/Library/Application Support/AL-Dafter` on macOS).
- Supports both **modern (`2026-07-28`)** and **legacy** MCP protocol negotiation, optimistic concurrency via `expectedRevision` / `expectedUpdatedAt`, and SQLite WAL concurrent reads/writes while the desktop app is open.
- See [docs/MCP_GUIDE.md](docs/MCP_GUIDE.md), [agent-config.example.json](agent-config.example.json), and [src/mcp/server.ts](src/mcp/server.ts) for the complete 24-tool reference and structured payload examples.

## Privacy and update safety

- Workspace data stays strictly in the OS user-data directory or browser/app storage, never in the installation directory.
- Peer-to-peer sync is direct and end-to-end encrypted (`AES-256-GCM`). There is no custom sync server, telemetry, or account service.
- Update checks use plain HTTPS `GET` requests to GitHub Releases with zero analytics or device identifiers.
- Native desktop updates and SHA-256 verified web OTA updates always flush pending edits and create a timestamped backup before applying.
- CI enforces a zero-leak security audit (`npm run security:audit`) over all tracked files and release archives.

## License, Credit & Branding

AL-Dafter is a personal project by **Mostafa Taher**. The source code is open source under the [MIT License](LICENSE) — you are free to use, modify, and share it in accordance with the license terms.

- **Credit:** Under the MIT License, you must keep the copyright and license notice in copies or substantial portions of the code. If you build on AL-Dafter, please also credit **AL-Dafter** and **Mostafa Taher** in your README.
- **Name, Logo & Branding:** The **AL-Dafter** name, logo, and app icons (`assets/al-dafter-logo*.png`, `assets/icon.*`, `assets/icons/`, and generated Android/PWA icon assets) are **not covered by the MIT License**. If you publish a fork or derivative work, please choose your own name, logo, and icons so users can tell it apart from the official release.
- **Third-Party Licenses:** Bundled dependencies and fonts remain under their respective open-source licenses (including BlockNote core packages under MPL-2.0, bundled Noto fonts under OFL-1.1, and other npm packages under MIT, ISC, and Apache-2.0). No GPL or commercial `@blocknote/xl-*` packages are used.
- **Feedback & Contributions:** Found a bug or have an idea? Open an issue — bug reports, suggestions, and pull requests are welcome.

## Documentation

- [LICENSE](LICENSE) — MIT License text.
- [CHANGELOG.md](CHANGELOG.md) — release history through `v0.17.0`.
- [docs/MCP_GUIDE.md](docs/MCP_GUIDE.md) — complete setup and 24-tool reference for connecting AI agents via MCP.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — data flow diagrams, update flows, storage model, and file map.
- [docs/DEVELOPER_GUIDE.md](docs/DEVELOPER_GUIDE.md) — practical development, theming, and release recipes.
- [docs/qa/QA_REPORT.md](docs/qa/QA_REPORT.md) — functional, non-functional, and 16,000-page benchmark QA report.
- [NOTION_BENCHMARK.md](NOTION_BENCHMARK.md) — live Notion parity audit, verification history, and known limitations.
- [AGENTS.md](AGENTS.md) — canonical rules, commands, tech stack, and engineering invariants for contributors.
- [CLAUDE.md](CLAUDE.md) — pointer to `AGENTS.md`.

## Known limitations

- One embedded database renders per page (`pageDatabase` binds the first database attached to a page).
- Concurrent plain-text edits merge cleanly across P2P peers; simultaneous rich-text formatting edits on the exact same serialized HTML block can still duplicate visible content.
