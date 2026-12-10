# AL-Dafter MCP Agent Guide

AL-Dafter includes a built-in, local-only **Model Context Protocol (MCP)** stdio server so external AI agents (Claude Desktop, Claude Code, Cursor, Windsurf, Codex, Antigravity, or any MCP-compatible client) can inspect and update your personal workspace without adding AI or cloud accounts inside the app.

## 1. Prerequisites

- **Node.js 22.12+** (Node.js 24 recommended; uses built-in `node:sqlite` with WAL concurrency).
- If running from a source checkout, build the MCP entry once:

```bash
npm ci
npm run build:mcp
```

The executable entry point is `bin/al-dafter-mcp.js`.

## 2. Client Configuration

### Claude Desktop / Cursor / Windsurf / Antigravity / Generic MCP JSON

Add `al-dafter` to your client's `mcpServers` config (you can also copy a pre-filled snippet for your installed path inside **Settings → AL-Dafter MCP**):

```json
{
  "mcpServers": {
    "al-dafter": {
      "command": "node",
      "args": ["/absolute/path/to/Al-Dafter/bin/al-dafter-mcp.js"]
    }
  }
}
```

### Pointing at a Specific Vault (`AL_DAFTER_DATA_DIR`)

By default, the MCP server opens the same OS user-data vault used by the AL-Dafter desktop app:

- **Windows:** `%APPDATA%\AL-Dafter`
- **Linux:** `~/.local/share/AL-Dafter`
- **macOS:** `~/Library/Application Support/AL-Dafter`

To target a separate or isolated vault directory, pass `AL_DAFTER_DATA_DIR`:

```json
{
  "mcpServers": {
    "al-dafter": {
      "command": "node",
      "args": ["/absolute/path/to/Al-Dafter/bin/al-dafter-mcp.js"],
      "env": {
        "AL_DAFTER_DATA_DIR": "/path/to/custom-vault"
      }
    }
  }
}
```

### Claude Code CLI

```bash
claude mcp add al-dafter -- node /absolute/path/to/Al-Dafter/bin/al-dafter-mcp.js
```

### Codex CLI (`~/.codex/config.toml`)

```toml
[mcp_servers.al-dafter]
command = "node"
args = ["/absolute/path/to/Al-Dafter/bin/al-dafter-mcp.js"]
```

## 3. Complete Tool Reference (24 Tools)

Every tool returns structured JSON (`structuredContent` + formatted text JSON) and carries MCP safety annotations (`readOnlyHint`, `destructiveHint`, `idempotentHint`).

| Category | Tool | Purpose |
| --- | --- | --- |
| **Vault** | `al_dafter_status` | Vault paths, page/block/database counts, schema version, SQLite `PRAGMA integrity_check` |
| **Search** | `al_dafter_search_pages` | Full-text title + block search (`query`, `limit`); Arabic search ignores diacritics & letter variants |
| **Pages** | `al_dafter_list_pages` | Hierarchy-ordered pages with optional `includeTrashed`, `parentId`, `limit`, `offset` pagination |
| | `al_dafter_get_page` | Read page metadata, ordered blocks (with `plainText`), and direct child pages |
| | `al_dafter_create_page` | Create a page with optional `parentId`, `icon`, `cover`, `coverPosition`, and initial Markdown/HTML `content` |
| | `al_dafter_update_page` | Update title, icon, cover, favorite, font, small text, full width, discussions, backlinks, lock (`expectedRevision`) |
| | `al_dafter_move_page` | Move page under `parentId` (or `null` for root) with optional sibling `position` (cycle-guarded) |
| | `al_dafter_trash_page` | Move page and subtree to Trash (reversible) |
| | `al_dafter_restore_page` | Restore a trashed page and its subtree |
| **Blocks** | `al_dafter_append_block` | Insert any of the 36 supported block kinds (`afterId`, Markdown/HTML `content`, `checked`, `data`) |
| | `al_dafter_update_block` | Update block `content`, `kind`, `checked`, or `data` with optional `expectedRevision` |
| | `al_dafter_delete_block` | Permanently delete one block |
| **Databases** | `al_dafter_list_databases` | List local databases and their property schemas |
| | `al_dafter_get_database` | Read database schema, active view configuration, and rows |
| | `al_dafter_create_database` | Create a `table`, `board`, `gallery`, `list`, `calendar`, `timeline`, or `feed` database |
| | `al_dafter_set_database_view` | Switch database view type and update `viewConfig` |
| | `al_dafter_update_database_columns` | Replace property schema (`columns`) with optional `expectedUpdatedAt` |
| | `al_dafter_add_database_row` | Insert a row and its linked detail page (`cells`, optional `appearance`) |
| | `al_dafter_update_database_row` | Update row cells/cover/icon with optional `expectedRevision` |
| | `al_dafter_delete_database_row` | Permanently delete a database row |
| **Comments** | `al_dafter_list_comments` | List local comments on a page |
| | `al_dafter_add_comment` | Add a top-level comment or threaded reply (`parentId`) |
| | `al_dafter_update_comment` | Edit comment text or toggle `resolved` |
| | `al_dafter_delete_comment` | Permanently delete a comment |

## 4. Supported Block Kinds (All 36)

`al_dafter_append_block` and `al_dafter_update_block` accept:

`paragraph`, `heading1`, `heading2`, `heading3`, `heading4`, `toggle`, `toggleHeading1`, `toggleHeading2`, `toggleHeading3`, `toggleHeading4`, `bulleted`, `numbered`, `checklist`, `quote`, `callout`, `code`, `divider`, `table`, `textTable`, `image`, `video`, `audio`, `file`, `bookmark`, `embed`, `htmlEmbed`, `mermaid`, `tabs`, `equation`, `whiteboard`, `toc`, `syncedBlock`, `columnList`, `breadcrumb`, `page`.

### Example: Creating an Excel-like `Text Table` Block via MCP

```json
{
  "pageId": "<page-id>",
  "kind": "textTable",
  "data": {
    "columns": [
      { "id": "item", "name": "Item", "type": "text" },
      { "id": "cost", "name": "Cost", "type": "number" },
      { "id": "status", "name": "Status", "type": "select", "options": ["Todo", "Done"] }
    ],
    "rows": [
      { "id": "r1", "cells": { "item": "Server", "cost": 120, "status": "Done" } }
    ]
  }
}
```

## 5. Best Practices for Agents

- **Paginate large workspaces:** Pass `limit` and `offset` to `al_dafter_list_pages` (e.g., `limit: 100, offset: 0`) or use `al_dafter_search_pages` instead of fetching thousands of pages at once.
- **Avoid overwriting live desktop edits:** Pass `expectedRevision` on `al_dafter_update_page`, `al_dafter_update_block`, and `al_dafter_update_database_row` (and `expectedUpdatedAt` on `al_dafter_update_database_columns`).
- **Live coexistence with the open desktop app:** SQLite runs in WAL mode (`busy_timeout = 5000`), and idle pages in AL-Dafter reconcile external block updates cleanly without clobbering active typing.
- **Verify locally:** Run `npm test -- tests/mcp.test.ts` to test all 24 tools over real stdio in both modern (`2026-07-28`) and legacy MCP protocol modes.
