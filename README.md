# AL-Dafter

AL-Dafter is a private, local-first Notion-style workspace for one person. It runs on Windows, Linux, Android, and HTTPS/PWA browsers with no account, no login, no cloud workspace, and no in-app AI.

![AL-Dafter logo](assets/al-dafter-logo.png)

## Features

- Live Home dashboard with editable greeting, quick notes, recent pages, tasks, favorites, and reorderable widgets; Home customization syncs through the same encrypted P2P channel.
- Notion-style sidebar, tabs, page headers, covers, icons, and seamless click-to-type editing.
- Three-tab icon picker with emoji, tinted vector icons, and custom image upload/link.
- Advanced blocks: headings and toggles, equations, math, tables, columns, synced blocks, media, bookmarks, files, quotes, and whiteboards.
- Inline `@` mentions, `[[` page links, backlinks, graph view, favorites, Trash, page lock, import/export, and keyboard shortcuts.
- Databases with table, board, gallery, list, calendar, and timeline views; nested filters, multi-sort, grouping, aggregations, and row templates.
- Serverless peer-to-peer sync using Yjs + WebRTC with AES-256-GCM encrypted updates and QR/text pairing.
- Chunked local asset storage for images, covers, icons, audio, video, and files, synchronized through the same encrypted P2P channel.
- Local MCP server so external AI agents can control the workspace without adding AI to the app.
- Native desktop updates and lightweight SHA-256 verified web OTA updates.

## Download

Get the latest Windows installer, Linux AppImage/deb, Android APK, and web OTA bundle from [GitHub Releases](https://github.com/Mostafa-Taher-git/Al-Dafter/releases).

| Platform | Package | Storage |
| --- | --- | --- |
| Windows | NSIS installer | `%APPDATA%\AL-Dafter` |
| Linux | AppImage or `.deb` | `~/.local/share/AL-Dafter` |
| Android | APK, Android 8.0+ | App-sandbox IndexedDB |
| HTTPS / PWA | Web bundle | Browser IndexedDB |

## Quick start

### Install and run

1. Download the package for your platform from Releases.
2. Install or extract it and launch AL-Dafter.
3. Your workspace is created locally. No sign-up is required.
4. Optional: open **Settings → Sync & devices**, create a private room, and pair another device with the QR code or pairing text.

### Develop from source

Requirements: Node.js 22.12+ and npm. Node 24 is recommended.

```bash
npm ci
npm run dev
```

Useful commands:

```bash
npm run typecheck
npm test
npm run verify
npm run build
npm run build:mobile
npm run test:e2e -- --workers=1
npm run security:audit
npm run package:win -- --publish never
npm run package:ota
```

See the [Developer Guide](docs/DEVELOPER_GUIDE.md) for platform setup, block authoring, theming, P2P configuration, and release recipes.

## Privacy and update safety

- Workspace data stays in the OS user-data directory or browser/app storage, never in the installation directory.
- Peer-to-peer sync is direct and end-to-end encrypted. There is no custom sync backend or account service.
- Update checks use HTTPS GET requests to GitHub Releases. AL-Dafter adds no analytics, telemetry, request bodies, or device identifiers.
- Native updates verify release metadata, flush renderer edits and queued mutations, and create a timestamped SQLite backup immediately before installation.
- Web OTA downloads `web-bundle.zip`, verifies the manifest SHA-256 and every unpacked asset, creates a timestamped IndexedDB backup, flushes edits, and only then activates the update.
- No Ed25519 keys, `PATCH_SIGNING_KEY`, custom update-signing secrets, or machine/device binding are used.
- CI runs a zero-leak audit over tracked files and release archives for databases, userData, backups, pairing payloads, tokens, private keys, and local user paths.

## Documentation

- [AGENTS.md](AGENTS.md) — canonical rules, commands, stack, and guardrails for human or AI contributors.
- [CLAUDE.md](CLAUDE.md) — pointer to `AGENTS.md`.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — data flow diagrams, update flows, storage model, and exact file map.
- [docs/DEVELOPER_GUIDE.md](docs/DEVELOPER_GUIDE.md) — practical modification and release recipes.
- [NOTION_BENCHMARK.md](NOTION_BENCHMARK.md) — live Notion parity research, implementation history, verification, and known limitations.

## MCP agent access

AL-Dafter includes a local stdio MCP server with 24 tools for pages, blocks, databases, search, settings, backups, and status. External agents can use it without adding accounts or AI features to the app.

```bash
npm run build:mcp
npm run mcp
```

See `agent-config.example.json` and `src/mcp/server.ts`.

## Known limitation

Concurrent plain-text edits merge correctly across peers. Simultaneous rich-text formatting changes to the same serialized HTML block can still duplicate visible content; structured rich-text CRDT modeling is future work.
