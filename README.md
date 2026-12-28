# AL-Dafter

[![Latest Release](https://img.shields.io/github/v/release/Mostafa-Taher-git/Al-Dafter?label=latest%20release&color=2383e2)](https://github.com/Mostafa-Taher-git/Al-Dafter/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-2ea043.svg)](LICENSE)
![Platforms](https://img.shields.io/badge/platforms-Windows%20%7C%20Linux%20%7C%20Android%20%7C%20PWA-555555)

**Private, offline-first, local-first Notion-style personal workspace** for Windows, Linux, Android, and HTTPS/PWA browsers. Built for one owner with **no accounts, no login, no cloud workspace, and no in-app AI** — while still letting external AI agents connect locally through a built-in **24-tool stdio MCP server**.

See [GitHub Releases](https://github.com/Mostafa-Taher-git/Al-Dafter/releases/latest) for the latest downloads and [CHANGELOG.md](CHANGELOG.md) for full release notes.

<p align="center">
  <img src="assets/al-dafter-logo.png" alt="AL-Dafter logo" width="128" />
</p>

## Screenshots

![AL-Dafter Desktop Workspace — Dark theme with cover, callout, and inline table](docs/screenshots/desktop-workspace.png)

| Databases & Board View | Light Theme & Native Arabic RTL | Mobile-First Android Workspace |
| --- | --- | --- |
| ![Sprint Board view](docs/screenshots/desktop-board.png) | ![Light theme with native Arabic RTL layout](docs/screenshots/desktop-arabic-light.png) | <img src="docs/screenshots/mobile-workspace.png" alt="Mobile Android workspace" width="220" /> |

## Features

- **BlockNote Editor & Native Rich Blocks:** Inline block editor with offline `/` slash menu, sticky Page Outline Rail, transparent resizable Whiteboard, synced blocks, columns, callouts, toggles, KaTeX equations, Mermaid diagrams, Tabs, HTML sandboxes, URL `Paste as` (Mention / Embed / Bookmark / URL), and offline PDF, Office, Adobe, and SVG viewers.
- **Frameless Databases & Multi-Sheet `EX Table`:** Virtualized TanStack databases (Table, Board, Gallery, List, Feed, Calendar, Timeline) and frameless multi-sheet Excel-formula `EX Table` blocks sharing one unified Property Menu (monochrome icons, 10 option colors, 17 currency/number formats, live `Number`/`Bar`/`Ring` cells, formatted `Calculate` footers), left-anchored grip menus with blue highlights, floating `[Icon | Title]` Rename popovers, click-to-open collapsed `Move to` cards, hover-revealed checkboxes, blue-accented active view/sheet tabs, and collapsible `»`/`«` toolbars.
- **Direct Encrypted Peer-to-Peer Sync:** Optional zero-account WebRTC DataChannel sync (with PeerJS fallback and optional custom Signaling/STUN/TURN servers) using AES-256-GCM 16 KB chunked binary packets, `HELLO_SV`/`DELTA` offline catch-up, and encrypted per-peer device cards (`Desktop · Windows`, `Desktop · Linux`, `Mobile · Android`, `Web browser`) with zero hostnames or device IDs exposed.
- **Local-First Storage & Custom Drive Support:** SQLite WAL vault (`al-dafter.sqlite`) on Desktop verified at 32,000+ pages, `O(1)` incremental IndexedDB v4 on Android/PWA, Windows & Linux custom-drive installation + in-app **Workspace data folder** migration (**Settings → General**), and portable SHA-256-verified `.zip` full-workspace backup & restore with mandatory pre-restore safety backups.
- **Offline Calendar, Reminders & Ringtones:** Built-in **Meetings** calendar supporting Events, Reminders, recurrence rules, 5 built-in Web Audio chimes + custom ringtones (`<= 512 KB`), 24-hour missed-alarm recovery, Desktop OS notifications, and native Android exact-alarm notifications.
- **Obsidian & Notion Import / Export:** Direct folder, `.zip`, and single-file import/export preserving folder hierarchy, YAML frontmatter, `[[wikilinks]]`, callouts, footnotes, CSV databases, and original-format attachments (`![[image.png]]`, `![[doc.pdf]]`, `![[audio.mp3]]`).
- **Privacy, Section Locks & RTL Support:** Password-locked sidebar sections (PBKDF2-SHA256) enforced across both the UI and all 24 MCP tools, native Arabic RTL layout + BiDi isolation, SSRF-hardened link previews, default-deny Electron permissions, and zero-leak CI security audits.
- **Local MCP Server for External Agents:** 24 stdio MCP tools letting external AI agents read, search, and edit unlocked pages locally without putting AI inside AL-Dafter.

## Download

Get the latest Windows installer, Linux AppImage/deb, Android APK, web OTA bundle, and `SHA256SUMS` from [GitHub Releases](https://github.com/Mostafa-Taher-git/Al-Dafter/releases/latest).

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

1. Download the package for your platform from [GitHub Releases](https://github.com/Mostafa-Taher-git/Al-Dafter/releases/latest).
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

AL-Dafter ships a local **stdio MCP server** with **24 tools** covering vault status/integrity, full-text + Arabic-normalized search, paginated page listing, page CRUD/move/trash/restore, all 36 block kinds, full database & row CRUD/view/property management, and page comments — while enforcing password-locked section boundaries across every tool.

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

- Omit `AL_DAFTER_DATA_DIR` to connect automatically to your active AL-Dafter desktop vault (default OS path or custom drive configured in **Settings → General**).
- Supports modern and legacy MCP protocol negotiation, optimistic concurrency via `expectedRevision` / `expectedUpdatedAt`, and SQLite WAL concurrent access while the desktop app is open.
- See [docs/MCP_GUIDE.md](docs/MCP_GUIDE.md), [agent-config.example.json](agent-config.example.json), and [src/mcp/server.ts](src/mcp/server.ts) for the complete 24-tool reference.

## Privacy and update safety

- Workspace data stays strictly in your OS user-data directory (or chosen custom drive) or browser/app storage — never in the installation directory.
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
- [CHANGELOG.md](CHANGELOG.md) — full release history.
- [docs/MCP_GUIDE.md](docs/MCP_GUIDE.md) — complete setup and 24-tool reference for connecting AI agents via MCP.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — data flow diagrams, update flows, storage model, and file map.
- [docs/DEVELOPER_GUIDE.md](docs/DEVELOPER_GUIDE.md) — practical development, theming, and release recipes.
- [docs/qa/QA_REPORT.md](docs/qa/QA_REPORT.md) — functional, non-functional, and scalability benchmark QA report.
- [NOTION_BENCHMARK.md](NOTION_BENCHMARK.md) — historical parity audit, measurements, and known limitations.
- [AGENTS.md](AGENTS.md) — canonical rules, commands, and engineering invariants for contributors.
- [CLAUDE.md](CLAUDE.md) — pointer to `AGENTS.md`.

## Known limitations

- One embedded database renders per page (`pageDatabase` binds the first database attached to a page).
- Concurrent plain-text edits merge cleanly across P2P peers; simultaneous rich-text formatting edits on the exact same serialized HTML block can still duplicate visible content.
