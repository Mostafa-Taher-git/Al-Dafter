# AL-Dafter

**Status: Public Beta (`v0.15.2`)** · **License: [MIT](LICENSE)** · **Platforms: Windows, Linux, Android & PWA**

AL-Dafter is a private, offline-first, local-first Notion-style personal workspace for one person. It runs on Windows, Linux, Android, and HTTPS/PWA browsers with **no accounts, no login, no cloud workspace, and no in-app AI** — while still letting external AI agents connect locally through a built-in **24-tool stdio MCP server**.

<p align="center">
  <img src="assets/al-dafter-logo.png" alt="AL-Dafter logo" width="128" />
</p>

## Screenshots

![AL-Dafter Desktop Workspace — Dark theme with cover, callout, and inline Text Table](docs/screenshots/desktop-workspace.png)

| Databases & Board View | Light Theme & Native Arabic RTL | Mobile-First Android Workspace |
| --- | --- | --- |
| ![Sprint Board view](docs/screenshots/desktop-board.png) | ![Light theme with native Arabic RTL layout](docs/screenshots/desktop-arabic-light.png) | <img src="docs/screenshots/mobile-workspace.png" alt="Mobile Android workspace" width="220" /> |

## Highlights (`v0.15.2` — Public Beta)

- **BlockNote Editor & Notion `/` Slash Menu:** Seamless click-to-type editing with canonical Notion block names, floating visual hover preview cards, authentic heading scale, sticky Page Outline Rail, block text/background colors, Toggle headings 1–4, real CSS Grid 2–5 columns, Callouts with emoji/color pickers, offline KaTeX math (`Block equation` + `Inline equation`), offline Mermaid flowcharts, `Tabs`, sandboxed `HTML`, synced blocks, `Table of contents`, `Breadcrumb`, and a transparent freely resizable **Whiteboard**.
- **Excel-like `Text Table` Block:** Renameable inline table block (`•••` table menu, Hide/Show title, SQLite + Yjs CRDT sync) with typed columns (`Text`, `Number`, `Select`, `Multi-select`, `Checkbox`, `Date`, `URL`), Sort/Filter/Search, 1:1 aligned single-line `Calculate` footer (`Count`, `Sum`, `Average`, `Min`, `Max`), interactive typed bulk-edit pill, portaled column/row menus, and Tab/Enter/Arrow keyboard editing — storing plain values directly inside the block with **zero extra workspace pages**.
- **Simple BlockNote Tables & Embedded Database Gutter:** Dark/light themed simple BlockNote tables, desktop-only Notion `+` and `⋮⋮` left-margin gutter beside embedded databases (`+` adds/focuses a block below; `⋮⋮` opens the full database actions menu), and strictly separated runtime mobile touch polish for all table and database views.
- **URL `"Paste as"` Menu:** Pasting any `http(s)://` URL opens a floating Notion popover to choose **`Mention`** (inline chip with hover preview card), **`Embed video` / `Embed`** (resizable player with YouTube/Vimeo support), **`Bookmark`** (horizontal metadata card), or plain **`URL`**, backed by an SSRF-guarded, offline-graceful metadata fetcher.
- **Databases (TanStack Table + Virtual + dnd-kit):** Virtualized Table, tinted Board (10 Notion colors, strict property grouping, drag-and-drop), Gallery (cover/content preview canvas), List, Feed, Calendar, and Timeline views; inline editable titles, view-tab menus, nested filters, multi-sort, property visibility, and aggregations.
- **Frameless Two-Tier Shell & Notion Modals:** Integrated window tabs with native titlebar overlay, Side Peek aligned cleanly below Row 1, dedicated icons for the four protected core views (`Home`, `Graph`, `Library`, `Meetings`), Sidebar ↔ Editor drag-and-drop, split `New Tab` (`Ctrl+T`) switcher, 1:1 split-preview `Search` (`Ctrl+K`) with compact toggle, and a live-reactive full-page **`Customize layout`** editor.
- **Extension-Based Offline Import:** Direct local import for **`.md` / `.txt`**, **`.html`**, **`.csv` / `.tsv`**, **`.docx`** (offline XML/media parser), and **`.zip`** (chunked Notion workspace exports with nested folders, media, and CSV databases).
- **32,000-Page Scalability:** Verified with permanent 16,000-page (`npm run bench:16k`) and 32,000-page / 96,000-block (`npm run bench:32k`) benchmarks, bounded sidebar/graph rendering, virtualized Library & tables, and indexed SQLite WAL storage.
- **Serverless Encrypted P2P Sync:** Direct Yjs + WebRTC sync with AES-256-GCM encryption (PBKDF2-SHA256) and QR/text pairing, including chunked local assets and Home dashboard settings.
- **Local MCP Server for External Agents:** 24 stdio MCP tools (`@modelcontextprotocol/server`, modern + legacy protocol support) so any external AI agent can read, search, and edit your local workspace without adding AI inside AL-Dafter.

## Download

AL-Dafter is currently in **Public Beta**. Get the latest Windows installer, Linux AppImage/deb, Android APK, web OTA bundle, and `SHA256SUMS` from [GitHub Releases](https://github.com/Mostafa-Taher-git/Al-Dafter/releases/latest).

> [!NOTE]
> **Windows SmartScreen notice:** The Windows installer (`AL-Dafter-Setup-*.exe`) is not code-signed yet, so Windows SmartScreen may show *"Windows protected your PC"*. Click **More info → Run anyway** to install, verify the file against the release `SHA256SUMS`, or build directly from source below.

| Platform | Package | Storage |
| --- | --- | --- |
| Windows | NSIS installer (`AL-Dafter-Setup-*.exe`) | `%APPDATA%\AL-Dafter` |
| Linux | AppImage or `.deb` | `~/.local/share/AL-Dafter` |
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

AL-Dafter ships a local **stdio MCP server** (`v0.15.2`) with **24 tools** covering vault status/integrity, full-text + Arabic-normalized search, paginated page listing, page CRUD/move/trash/restore, all 36 block kinds (including `textTable`, `mermaid`, `tabs`, `htmlEmbed`, `syncedBlock`, `callout`, `whiteboard`, `columnList`), full database & row CRUD/view/property management, and page comments.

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
- [CHANGELOG.md](CHANGELOG.md) — release history through `v0.15.2`.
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
