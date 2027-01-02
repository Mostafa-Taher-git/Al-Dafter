import { McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import * as z from 'zod/v4';
import { htmlToPlainText, markdownToHtml } from '../shared/content.js';
import { normalizeWorkspaceSettings } from '../shared/crdt.js';
import { Vault } from '../shared/data/vault.js';
import { dedupeSidebarGroups, getLockedSectionForDatabase, getLockedSectionForPage } from '../shared/section-lock.js';
import type { BlockKind, CellValue, DatabaseColumn, DatabaseRecord, PageRecord, SidebarGroup } from '../shared/types.js';

const optionColorSchema = z.enum(['default', 'gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red']);
const numberFormatSchema = z.enum([
  'number', 'numberWithCommas', 'percent', 'currency',
  'usd', 'eur', 'gbp', 'egp', 'sar', 'aed',
  'jpy', 'cny', 'inr', 'cad', 'aud', 'chf', 'brl', 'krw',
]);
const databaseColumnSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  type: z.enum(['text', 'status', 'date', 'number', 'checkbox', 'select', 'multiSelect', 'person', 'phone', 'url', 'email', 'filesMedia', 'relation', 'rollup', 'formula', 'button', 'id', 'place', 'createdTime', 'lastEditedTime', 'createdBy', 'lastEditedBy']),
  icon: z.string().max(80).optional(),
  description: z.string().max(500).optional(),
  options: z.array(z.string()).optional(),
  optionColors: z.record(z.string(), optionColorSchema).optional(),
  optionSort: z.enum(['manual', 'asc', 'desc']).optional(),
  width: z.number().min(80).max(600).optional(),
  format: numberFormatSchema.optional(),
  decimalPlaces: z.number().int().min(0).max(6).optional(),
  showAs: z.enum(['number', 'bar', 'ring']).optional(),
  barColor: optionColorSchema.optional(),
  barDivideBy: z.number().positive().optional(),
  barShowNumber: z.boolean().optional(),
  dateFormat: z.enum(['full', 'mdy', 'dmy', 'ymd', 'relative']).optional(),
  timeFormat: z.enum(['12h', '24h']).optional(),
  wrap: z.boolean().optional(),
}) satisfies z.ZodType<DatabaseColumn>;

const blockKind = z.enum([
  'paragraph', 'heading1', 'heading2', 'heading3', 'heading4', 'toggle', 'toggleHeading1', 'toggleHeading2', 'toggleHeading3', 'toggleHeading4', 'table',
  'image', 'audio', 'embed', 'toc', 'equation', 'whiteboard', 'bulleted', 'numbered',
  'checklist', 'quote', 'callout', 'code', 'divider', 'video', 'bookmark', 'file',
  'syncedBlock', 'columnList', 'breadcrumb', 'page', 'textTable', 'htmlEmbed', 'mermaid', 'tabs',
]) satisfies z.ZodType<BlockKind>;

const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const write = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const destructive = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false };

function success(data: Record<string, unknown>) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
    structuredContent: data,
  };
}

function failure(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return { content: [{ type: 'text' as const, text: message }], isError: true };
}

function withVault<T>(operation: (vault: Vault) => T): T {
  const vault = Vault.open();
  try {
    const settings = vault.getSetting<Record<string, unknown>>('app-settings', {});
    if (settings && settings.mcpEnabled === false) {
      throw new Error('Local MCP access is currently paused in AL-Dafter Settings → AL-Dafter MCP.');
    }
    return operation(vault);
  } finally {
    vault.close();
  }
}

const EMPTY_UNLOCKED = new Map<string, number>();

function lockedGroups(vault: Vault): SidebarGroup[] {
  const settings = vault.getSetting<Record<string, unknown>>('app-settings', {});
  const normalized = normalizeWorkspaceSettings(settings);
  const groups = dedupeSidebarGroups(normalized?.sidebarGroups ?? []);
  return groups.filter((group) => Boolean(group.passwordLock));
}

function isPageLockedInMcp(vault: Vault, pageId: string, allPages?: PageRecord[], groups?: SidebarGroup[]): boolean {
  const locked = groups ?? lockedGroups(vault);
  if (locked.length === 0) return false;
  const pages = allPages ?? vault.listPages(true);
  return Boolean(getLockedSectionForPage(pageId, pages, locked, EMPTY_UNLOCKED));
}

function assertPageUnlocked(vault: Vault, pageId: string): void {
  if (isPageLockedInMcp(vault, pageId)) {
    throw new Error('This page belongs to a password-locked section and cannot be accessed through MCP.');
  }
}

function assertDatabaseUnlocked(vault: Vault, database: Pick<DatabaseRecord, 'pageId'> | string): void {
  const locked = lockedGroups(vault);
  if (locked.length === 0) return;
  const record = typeof database === 'string' ? vault.getDatabase(database).database : database;
  const pages = vault.listPages(true);
  if (getLockedSectionForDatabase(record, pages, locked, EMPTY_UNLOCKED)) {
    throw new Error('This database belongs to a password-locked section and cannot be accessed through MCP.');
  }
}

function pageView(vault: Vault, pageId: string) {
  assertPageUnlocked(vault, pageId);
  const detail = vault.getPage(pageId);
  const locked = lockedGroups(vault);
  const allPages = locked.length > 0 ? vault.listPages(true) : [];
  return {
    page: detail.page,
    blocks: detail.blocks.map((block) => ({
      ...block,
      plainText: htmlToPlainText(block.content),
    })),
    children: locked.length > 0
      ? detail.children.filter((child) => !getLockedSectionForPage(child.id, allPages, locked, EMPTY_UNLOCKED))
      : detail.children,
  };
}

export function createServer(): McpServer {
  const server = new McpServer({ name: 'al-dafter', version: '0.28.0' });

  server.registerTool('al_dafter_status', {
    title: 'Vault status',
    description: 'Return local vault status, paths, counts, integrity, and schema version. No data is uploaded.',
    inputSchema: z.object({}),
    annotations: readOnly,
  }, async () => {
    try {
      return success(withVault((vault) => ({ status: vault.status(), integrity: vault.integrityCheck() })));
    } catch (error) { return failure(error); }
  });

  server.registerTool('al_dafter_search_pages', {
    title: 'Search pages',
    description: 'Search unlocked page titles and block text. Password-locked sections are excluded. Arabic search ignores diacritics and common letter variants.',
    inputSchema: z.object({ query: z.string().max(500), limit: z.number().int().min(1).max(100).default(20) }),
    annotations: readOnly,
  }, async ({ query, limit }) => {
    try {
      return success({
        results: withVault((vault) => {
          const locked = lockedGroups(vault);
          if (locked.length === 0) return vault.search(query, limit);
          const allPages = vault.listPages(true);
          // Fetch enough candidates so filtering locked pages still returns up to `limit` unlocked hits.
          const raw = vault.search(query, Math.min(200, Math.max(limit * 3, limit + 40)));
          return raw
            .filter((hit) => !getLockedSectionForPage(hit.page.id, allPages, locked, EMPTY_UNLOCKED))
            .slice(0, limit);
        }),
      });
    } catch (error) { return failure(error); }
  });

  server.registerTool('al_dafter_list_pages', {
    title: 'List pages',
    description: 'List unlocked pages in hierarchy order. Password-locked sections are excluded. Optionally include trashed pages, filter by parent page, or paginate large workspaces with limit and offset.',
    inputSchema: z.object({
      includeTrashed: z.boolean().default(false),
      parentId: z.string().nullable().optional(),
      limit: z.number().int().min(1).max(1000).optional(),
      offset: z.number().int().min(0).default(0),
    }),
    annotations: readOnly,
  }, async ({ includeTrashed, parentId, limit, offset }) => {
    try {
      return success(withVault((vault) => {
        const locked = lockedGroups(vault);
        const allPages = vault.listPages(true);
        const filtered = vault.listPages(includeTrashed)
          .filter((page) => parentId === undefined || page.parentId === parentId)
          .filter((page) => locked.length === 0 || !getLockedSectionForPage(page.id, allPages, locked, EMPTY_UNLOCKED));
        const pages = limit === undefined ? filtered.slice(offset) : filtered.slice(offset, offset + limit);
        return { pages, total: filtered.length, offset, limit: limit ?? null };
      }));
    } catch (error) { return failure(error); }
  });

  server.registerTool('al_dafter_get_page', {
    title: 'Get page',
    description: 'Read a page, its ordered blocks, plain-text block content, and direct child pages.',
    inputSchema: z.object({ pageId: z.string().min(1) }),
    annotations: readOnly,
  }, async ({ pageId }) => {
    try { return success(withVault((vault) => pageView(vault, pageId))); }
    catch (error) { return failure(error); }
  });

  server.registerTool('al_dafter_create_page', {
    title: 'Create page',
    description: 'Create a local page, optionally under a parent and with initial Markdown or HTML content.',
    inputSchema: z.object({
      title: z.string().min(1).max(500),
      parentId: z.string().nullable().optional(),
      icon: z.string().max(80).optional(),
      cover: z.string().max(2_000_000).nullable().optional(),
      coverPosition: z.string().max(120).nullable().optional(),
      content: z.string().max(1_000_000).optional(),
    }),
    annotations: write,
  }, async ({ title, parentId, icon, cover, coverPosition, content }) => {
    try {
      return success(withVault((vault) => {
        if (parentId) assertPageUnlocked(vault, parentId);
        const created = vault.createPage({ title, parentId: parentId ?? null, icon, cover, coverPosition });
        if (content?.trim()) vault.insertBlocks(created.page.id, [{ kind: 'paragraph', content: markdownToHtml(content) }]);
        return pageView(vault, created.page.id);
      }));
    } catch (error) { return failure(error); }
  });

  server.registerTool('al_dafter_update_page', {
    title: 'Update page',
    description: 'Update page title, icon, cover, favorite, font/layout settings, or lock state. Use expectedRevision to avoid overwriting external edits.',
    inputSchema: z.object({
      pageId: z.string().min(1),
      title: z.string().min(1).max(500).optional(),
      icon: z.string().max(80).optional(),
      cover: z.string().max(2_000_000).nullable().optional(),
      coverPosition: z.string().max(120).nullable().optional(),
      favorite: z.boolean().optional(),
      fontStyle: z.enum(['default', 'serif', 'mono']).optional(),
      smallText: z.boolean().optional(),
      fullWidth: z.boolean().optional(),
      pageDiscussions: z.boolean().optional(),
      showBacklinks: z.boolean().optional(),
      locked: z.boolean().optional(),
      expectedRevision: z.number().int().positive().optional(),
    }),
    annotations: write,
  }, async ({ pageId, ...patch }) => {
    try { return success({ page: withVault((vault) => { assertPageUnlocked(vault, pageId); return vault.updatePage(pageId, patch); }) }); }
    catch (error) { return failure(error); }
  });

  server.registerTool('al_dafter_move_page', {
    title: 'Move page',
    description: 'Move a page under another page or to the root, with an optional sibling position. Cycles are rejected.',
    inputSchema: z.object({
      pageId: z.string().min(1),
      parentId: z.string().nullable(),
      position: z.number().int().min(0).optional(),
    }),
    annotations: write,
  }, async ({ pageId, parentId, position }) => {
    try {
      return success({
        page: withVault((vault) => {
          assertPageUnlocked(vault, pageId);
          if (parentId) assertPageUnlocked(vault, parentId);
          return vault.movePage(pageId, parentId, position);
        }),
      });
    } catch (error) { return failure(error); }
  });

  server.registerTool('al_dafter_trash_page', {
    title: 'Trash page',
    description: 'Move a page and its current subtree to Trash. This is reversible with restore_page.',
    inputSchema: z.object({ pageId: z.string().min(1) }),
    annotations: destructive,
  }, async ({ pageId }) => {
    try { withVault((vault) => { assertPageUnlocked(vault, pageId); vault.trashPage(pageId); }); return success({ pageId, trashed: true }); }
    catch (error) { return failure(error); }
  });

  server.registerTool('al_dafter_restore_page', {
    title: 'Restore page',
    description: 'Restore a page and the subtree that was trashed with it.',
    inputSchema: z.object({ pageId: z.string().min(1) }),
    annotations: write,
  }, async ({ pageId }) => {
    try { return success({ page: withVault((vault) => { assertPageUnlocked(vault, pageId); return vault.restorePage(pageId); }) }); }
    catch (error) { return failure(error); }
  });

  server.registerTool('al_dafter_append_block', {
    title: 'Append block',
    description: 'Append a block to a page, or insert it after a block. Content accepts Markdown or safe HTML. For plain tables use kind="table" with data.rows (string[][]). For EX Tables (multi-sheet formulas/typed columns, 1-based data rows A1/B1) use kind="textTable" with data.table (JSON string or object) or top-level { rowBase: 1, name, icon, activeSheetId, sheets: [{ id, name, icon, columns, rows }] }.',
    inputSchema: z.object({
      pageId: z.string().min(1),
      kind: blockKind.default('paragraph'),
      content: z.string().max(1_000_000).default(''),
      checked: z.boolean().optional(),
      data: z.record(z.string(), z.unknown()).optional(),
      afterId: z.string().nullable().optional(),
    }),
    annotations: write,
  }, async ({ pageId, kind, content, checked, data, afterId }) => {
    try {
      return success(withVault((vault) => {
        assertPageUnlocked(vault, pageId);
        const [block] = vault.insertBlocks(pageId, [{ kind, content: markdownToHtml(content), checked, data, afterId }]);
        return { block, page: pageView(vault, pageId).page };
      }));
    } catch (error) { return failure(error); }
  });

  server.registerTool('al_dafter_update_block', {
    title: 'Update block',
    description: 'Update block content, kind, checklist state, or structured block data (including table data.rows and EX Table textTable data.table / sheets). Content accepts Markdown or safe HTML.',
    inputSchema: z.object({
      blockId: z.string().min(1),
      content: z.string().max(1_000_000).optional(),
      kind: blockKind.optional(),
      checked: z.boolean().optional(),
      data: z.record(z.string(), z.unknown()).optional(),
      expectedRevision: z.number().int().positive().optional(),
    }),
    annotations: write,
  }, async ({ blockId, content, ...patch }) => {
    try {
      return success(withVault((vault) => {
        const existing = vault.getBlock(blockId);
        assertPageUnlocked(vault, existing.pageId);
        return {
          block: vault.updateBlock(blockId, { ...patch, content: content === undefined ? undefined : markdownToHtml(content) }),
        };
      }));
    } catch (error) { return failure(error); }
  });

  server.registerTool('al_dafter_delete_block', {
    title: 'Delete block',
    description: 'Permanently delete one block. Prefer moving a page to Trash when removing a whole document.',
    inputSchema: z.object({ blockId: z.string().min(1) }),
    annotations: destructive,
  }, async ({ blockId }) => {
    try {
      withVault((vault) => {
        const existing = vault.getBlock(blockId);
        assertPageUnlocked(vault, existing.pageId);
        vault.deleteBlock(blockId);
      });
      return success({ blockId, deleted: true });
    } catch (error) { return failure(error); }
  });

  server.registerTool('al_dafter_list_databases', {
    title: 'List databases',
    description: 'List local databases and their column schemas. Databases in password-locked sections are excluded.',
    inputSchema: z.object({}),
    annotations: readOnly,
  }, async () => {
    try {
      return success({
        databases: withVault((vault) => {
          const locked = lockedGroups(vault);
          const databases = vault.listDatabases();
          if (locked.length === 0) return databases;
          const allPages = vault.listPages(true);
          return databases.filter((db) => !getLockedSectionForDatabase(db, allPages, locked, EMPTY_UNLOCKED));
        }),
      });
    } catch (error) { return failure(error); }
  });

  server.registerTool('al_dafter_add_database_row', {
    title: 'Add database row',
    description: 'Add a row to a local database and create its linked detail page. Cells are keyed by column id and accept text, number, boolean, or null.',
    inputSchema: z.object({
      databaseId: z.string().min(1),
      cells: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])).default({}),
      appearance: z.object({ cover: z.string().nullable().optional(), icon: z.string().nullable().optional() }).optional(),
    }),
    annotations: write,
  }, async ({ databaseId, cells, appearance }) => {
    try {
      return success({
        row: withVault((vault) => {
          assertDatabaseUnlocked(vault, databaseId);
          return vault.addDatabaseRow(databaseId, cells as Record<string, CellValue>, appearance);
        }),
      });
    } catch (error) { return failure(error); }
  });

  server.registerTool('al_dafter_create_database', {
    title: 'Create database',
    description: 'Create a local table, board, gallery, list, calendar, timeline, or feed database, optionally attached to a page.',
    inputSchema: z.object({
      name: z.string().min(1).max(200),
      description: z.string().max(5_000).optional(),
      icon: z.string().max(80).optional(),
      pageId: z.string().nullable().optional(),
      viewType: z.enum(['table', 'board', 'gallery', 'list', 'calendar', 'timeline', 'feed']).default('table'),
      viewConfig: z.record(z.string(), z.unknown()).default({}),
      columns: z.array(databaseColumnSchema).optional(),
    }),
    annotations: write,
  }, async (input) => {
    try {
      return success({
        database: withVault((vault) => {
          if (input.pageId) assertPageUnlocked(vault, input.pageId);
          return vault.createDatabase(input);
        }),
      });
    } catch (error) { return failure(error); }
  });

  server.registerTool('al_dafter_get_database', {
    title: 'Get database',
    description: 'Read a database schema, current view configuration, and all rows.',
    inputSchema: z.object({ databaseId: z.string().min(1) }),
    annotations: readOnly,
  }, async ({ databaseId }) => {
    try {
      return success({
        detail: withVault((vault) => {
          const detail = vault.getDatabase(databaseId);
          assertDatabaseUnlocked(vault, detail.database);
          return detail;
        }),
      });
    } catch (error) { return failure(error); }
  });

  server.registerTool('al_dafter_set_database_view', {
    title: 'Set database view',
    description: 'Switch a local database between table, board, gallery, list, calendar, timeline, and feed views.',
    inputSchema: z.object({
      databaseId: z.string().min(1),
      viewType: z.enum(['table', 'board', 'gallery', 'list', 'calendar', 'timeline', 'feed']),
      viewConfig: z.record(z.string(), z.unknown()).default({}),
    }),
    annotations: write,
  }, async ({ databaseId, viewType, viewConfig }) => {
    try {
      return success({
        database: withVault((vault) => {
          assertDatabaseUnlocked(vault, databaseId);
          return vault.setDatabaseView(databaseId, viewType, viewConfig);
        }),
      });
    } catch (error) { return failure(error); }
  });

  server.registerTool('al_dafter_update_database_columns', {
    title: 'Update database properties',
    description: 'Replace a database property schema, including names, types, options, and widths. Use expectedUpdatedAt to avoid overwriting external edits.',
    inputSchema: z.object({
      databaseId: z.string().min(1),
      columns: z.array(databaseColumnSchema).min(1),
      expectedUpdatedAt: z.number().int().nonnegative().optional(),
    }),
    annotations: write,
  }, async ({ databaseId, columns, expectedUpdatedAt }) => {
    try {
      return success({
        database: withVault((vault) => {
          assertDatabaseUnlocked(vault, databaseId);
          return vault.updateDatabaseColumns(databaseId, columns, expectedUpdatedAt);
        }),
      });
    } catch (error) { return failure(error); }
  });

  server.registerTool('al_dafter_update_database_row', {
    title: 'Update database row',
    description: 'Update row cells, cover, or icon. Use expectedRevision to avoid overwriting external edits.',
    inputSchema: z.object({
      rowId: z.string().min(1),
      cells: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
      expectedRevision: z.number().int().positive().optional(),
      appearance: z.object({ cover: z.string().nullable().optional(), icon: z.string().nullable().optional() }).optional(),
    }),
    annotations: write,
  }, async ({ rowId, cells, expectedRevision, appearance }) => {
    try {
      return success({
        row: withVault((vault) => {
          const row = vault.getDatabaseRow(rowId);
          assertDatabaseUnlocked(vault, row.databaseId);
          if (row.pageId) assertPageUnlocked(vault, row.pageId);
          return vault.updateDatabaseRow(rowId, cells as Record<string, CellValue>, expectedRevision, appearance);
        }),
      });
    } catch (error) { return failure(error); }
  });

  server.registerTool('al_dafter_delete_database_row', {
    title: 'Delete database row',
    description: 'Permanently delete one database row.',
    inputSchema: z.object({ rowId: z.string().min(1) }),
    annotations: destructive,
  }, async ({ rowId }) => {
    try {
      withVault((vault) => {
        const row = vault.getDatabaseRow(rowId);
        assertDatabaseUnlocked(vault, row.databaseId);
        if (row.pageId) assertPageUnlocked(vault, row.pageId);
        vault.deleteDatabaseRow(rowId);
      });
      return success({ rowId, deleted: true });
    } catch (error) { return failure(error); }
  });

  server.registerTool('al_dafter_list_comments', {
    title: 'List page comments',
    description: 'Read local comments attached to a page.',
    inputSchema: z.object({ pageId: z.string().min(1) }),
    annotations: readOnly,
  }, async ({ pageId }) => {
    try { return success({ comments: withVault((vault) => { assertPageUnlocked(vault, pageId); return vault.listComments(pageId); }) }); }
    catch (error) { return failure(error); }
  });

  server.registerTool('al_dafter_add_comment', {
    title: 'Add page comment',
    description: 'Add a local comment to a page.',
    inputSchema: z.object({ pageId: z.string().min(1), content: z.string().min(1).max(20_000), parentId: z.string().nullable().optional() }),
    annotations: write,
  }, async ({ pageId, content, parentId }) => {
    try { return success({ comment: withVault((vault) => { assertPageUnlocked(vault, pageId); return vault.addComment(pageId, content, parentId ?? null); }) }); }
    catch (error) { return failure(error); }
  });

  server.registerTool('al_dafter_update_comment', {
    title: 'Update comment',
    description: 'Edit or resolve a local page comment.',
    inputSchema: z.object({ commentId: z.string().min(1), content: z.string().min(1).max(20_000).optional(), resolved: z.boolean().optional() }),
    annotations: write,
  }, async ({ commentId, content, resolved }) => {
    try {
      return success({
        comment: withVault((vault) => {
          const existing = vault.getComment(commentId);
          assertPageUnlocked(vault, existing.pageId);
          return resolved === undefined ? vault.updateComment(commentId, content ?? '') : vault.setCommentResolved(commentId, resolved);
        }),
      });
    } catch (error) { return failure(error); }
  });

  server.registerTool('al_dafter_delete_comment', {
    title: 'Delete comment',
    description: 'Delete a local page comment.',
    inputSchema: z.object({ commentId: z.string().min(1) }),
    annotations: destructive,
  }, async ({ commentId }) => {
    try {
      withVault((vault) => {
        const existing = vault.getComment(commentId);
        assertPageUnlocked(vault, existing.pageId);
        vault.deleteComment(commentId);
      });
      return success({ commentId, deleted: true });
    } catch (error) { return failure(error); }
  });

  return server;
}

serveStdio(() => createServer());
