import { createHash, randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { htmlToPlainText, normalizeSearch, sanitizeContent } from '../content.js';
import { isBlockedEmoji, sanitizeIconValue } from '../emoji-filter.js';
import type {
  AssetSummary,
  BackupEntry,
  BlockKind,
  BlockMoveOptions,
  BlockRecord,
  BacklinkRecord,
  CellValue,
  DatabaseColumn,
  DatabaseColumnType,
  DatabaseDetail,
  DatabaseRecord,
  DatabaseRowRecord,
  DatabaseViewType,
  GraphLinksPayload,
  HomeSettings,
  NewBlockInput,
  PageComment,
  PageDetail,
  PageImportInput,
  PagePatch,
  PageRecord,
  SearchResult,
  VaultStatus,
  WorkspaceAsset,
  WorkspaceSnapshot,
} from '../types.js';
import { normalizePageLayout } from '../types.js';
import { normalizeWorkspaceSnapshot, normalizeWorkspaceSettings } from '../crdt.js';
import { getDataDir, getDatabasePath, getLegacyDatabasePath } from './paths.js';
import { seedReferenceWorkspace } from './seed.js';
import {
  ASSET_CHUNK_BASE64_MAX, ASSET_CHUNK_BYTES, MAX_ATTACHMENT_CHUNKS, MAX_ATTACHMENT_SIZE, MAX_AUTO_SYNC_SIZE,
} from '../asset-limits.js';
import { runVaultMigration } from './vault-migrate.js';
import { SCHEMA_VERSION, BLOCK_KINDS, DATABASE_VIEW_TYPES, assertAssetHash, assertBinaryAssetHash, isCompleteAsset, DatabaseRowAppearance, VaultError, AssetRow, PageRow, BlockRow, DatabaseRow, DataRow, CommentRow, mapPage, mapBlock, mapDatabase, mapDataRow, mapComment,
  optionalText, jsonObject, normalizeBlockData, normalizeDatabaseColumns, normalizeDatabaseCells, reconcileDatabaseOptions, rowTitle, normalizeViewConfig, commentContent, asRow, readAppMeta, writeAppMeta, readVaultStatus, readSetting, writeSetting, mergeSettingValues } from './vault-helpers.js';
export { SCHEMA_VERSION, VaultError };
export type { DatabaseRowAppearance };

export class Vault {
  private readonly db: DatabaseSync;
  private readonly dataDir: string;
  private readonly databasePath: string;
  private writeSeq = 0;
  private closed = false;

  private constructor(dataDir: string) {
    this.dataDir = dataDir;
    this.databasePath = getDatabasePath(dataDir);
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    Vault.migrateLegacyDatabaseFile(dataDir, this.databasePath);
    this.db = new DatabaseSync(this.databasePath);
    this.db.exec('PRAGMA foreign_keys = ON');
    this.db.exec('PRAGMA busy_timeout = 5000');
    this.db.exec('PRAGMA journal_mode = WAL');
    this.db.exec('PRAGMA synchronous = NORMAL');
    try {
      this.migrate();
      // Idempotent hot-path indexes (also applied to already-migrated vaults).
      this.db.exec(`
        CREATE INDEX IF NOT EXISTS idx_pages_updated ON pages(updated_at DESC);
        CREATE INDEX IF NOT EXISTS idx_pages_trash_parent ON pages(trashed_at, parent_id, position);
        CREATE INDEX IF NOT EXISTS idx_blocks_page_id ON blocks(page_id);
      `);
    } catch (error) {
      this.db.close();
      throw error;
    }
  }

  /**
   * Crash-safe one-time migration from the legacy pre-v0.23.0 database filename
   * (`al-dafter-notion.sqlite`) to `al-dafter.sqlite`. Replays any WAL journal via
   * VACUUM INTO, verifies integrity, atomically moves into place, and archives a
   * safety copy of the legacy file inside `backups/` so zero data can be lost.
   */
  private static migrateLegacyDatabaseFile(dataDir: string, targetPath: string): void {
    if (existsSync(targetPath)) return;
    const legacyPath = getLegacyDatabasePath(dataDir);
    if (!existsSync(legacyPath)) return;

    const tempPath = `${targetPath}.${process.pid}.${Date.now()}.migrating`;
    let legacyDb: DatabaseSync | null = null;
    try {
      legacyDb = new DatabaseSync(legacyPath);
      legacyDb.exec('PRAGMA busy_timeout = 5000');
      if (existsSync(tempPath)) rmSync(tempPath, { force: true });
      legacyDb.exec(`VACUUM INTO '${tempPath.replaceAll("'", "''")}'`);
      legacyDb.close();
      legacyDb = null;

      const checkDb = new DatabaseSync(tempPath, { readOnly: true });
      try {
        const check = asRow<{ integrity_check: string }>(checkDb.prepare('PRAGMA integrity_check').get());
        if (check.integrity_check !== 'ok') {
          throw new VaultError('validation', 'Legacy vault migration failed SQLite integrity check.');
        }
      } finally {
        checkDb.close();
      }

      renameSync(tempPath, targetPath);

      // Archive a pre-rename safety backup and remove legacy sidecars cleanly.
      try {
        const backupsDir = join(dataDir, 'backups');
        mkdirSync(backupsDir, { recursive: true, mode: 0o700 });
        const stamp = new Date().toISOString().replaceAll(/[:.]/g, '-');
        copyFileSync(targetPath, join(backupsDir, `al-dafter-pre-rename-${stamp}.sqlite`));
        for (const oldFile of [legacyPath, `${legacyPath}-wal`, `${legacyPath}-shm`]) {
          if (existsSync(oldFile)) rmSync(oldFile, { force: true });
        }
      } catch {
        // Non-fatal cleanup: targetPath is already safely active.
      }
    } catch (error) {
      try { legacyDb?.close(); } catch { /* ignore */ }
      try { if (existsSync(tempPath)) rmSync(tempPath, { force: true }); } catch { /* ignore */ }
      throw error;
    }
  }

  static open(dataDir = getDataDir()): Vault {
    return new Vault(dataDir);
  }

  get path(): string {
    return this.databasePath;
  }

  private transaction<T>(operation: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = operation();
      this.db.exec('COMMIT');
      this.writeSeq += 1;
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  private migrate(): void {
    runVaultMigration({
      db: this.db,
      transaction: (operation) => this.transaction(operation),
      createPageInside: (input) => this.createPageInside(input),
      seedWorkspace: () => seedReferenceWorkspace(this),
    });
  }
  private pageRow(id: string, includeTrashed = false): PageRow {
    const row = this.db.prepare(
      `SELECT * FROM pages WHERE id = ? ${includeTrashed ? '' : 'AND trashed_at IS NULL'}`,
    ).get(id);
    if (!row) throw new VaultError('not_found', `Page ${id} was not found.`);
    return asRow<PageRow>(row);
  }

  private assertPageEditable(pageId: string): void {
    const page = this.pageRow(pageId);
    if (page.locked === 1) throw new VaultError('validation', 'This page is locked. Unlock it before editing.');
  }

  listPages(includeTrashed = false): PageRecord[] {
    const rows = this.db.prepare(
      `SELECT * FROM pages ${includeTrashed ? '' : 'WHERE trashed_at IS NULL'}
       ORDER BY position, title COLLATE NOCASE, created_at`,
    ).all();
    return rows.map((row) => mapPage(asRow<PageRow>(row)));
  }

  getPage(id: string, includeTrashed = false): PageDetail {
    const page = mapPage(this.pageRow(id, includeTrashed));
    const blocks = this.listBlocks(id, includeTrashed);
    const children = this.db.prepare(
      'SELECT * FROM pages WHERE parent_id = ? AND trashed_at IS NULL AND hidden_in_tree = 0 ORDER BY position, title COLLATE NOCASE',
    ).all(id).map((row) => mapPage(asRow<PageRow>(row)));
    return { page, blocks, children };
  }

  private createPageInside(input: {
    title: string;
    icon?: string;
    cover?: string | null;
    coverPosition?: string | null;
    parentId?: string | null;
    hiddenInTree?: boolean;
  }): PageRecord {
    const title = input.title.trim();
    if (title.length > 500) throw new VaultError('validation', 'Page title must be 500 characters or fewer.');
    const now = Date.now();
    const id = randomUUID();
    const icon = input.icon === undefined ? 'file-text' : sanitizeIconValue(input.icon.trim());
    const cover = optionalText(input.cover);
    const coverPosition = optionalText(input.coverPosition);
    if (input.parentId) this.assertPageEditable(input.parentId);
    const position = asRow<{ next: number }>(this.db.prepare(
      'SELECT COALESCE(MAX(position), -1) + 1 AS next FROM pages WHERE parent_id IS ? AND trashed_at IS NULL',
    ).get(input.parentId ?? null)).next;
    this.db.prepare(
      `INSERT INTO pages
       (id, title, title_search, icon, cover, cover_position, parent_id, position, favorite, revision, created_at, updated_at, trashed_at, hidden_in_tree)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?, NULL, ?)`,
    ).run(id, title, normalizeSearch(title), icon, cover, coverPosition, input.parentId ?? null, position, now, now, input.hiddenInTree ? 1 : 0);
    return mapPage(this.pageRow(id));
  }

  createPage(input: {
    title: string;
    icon?: string;
    cover?: string | null;
    coverPosition?: string | null;
    parentId?: string | null;
  }): PageDetail {
    const page = this.transaction(() => this.createPageInside(input));
    return { page, blocks: [], children: [] };
  }

  importPage(input: PageImportInput): PageDetail {
    if (!Array.isArray(input.blocks) || input.blocks.length > 500) {
      throw new VaultError('validation', 'Import no more than 500 blocks at once.');
    }
    return this.transaction(() => {
      const page = this.createPageInside({
        title: input.title,
        icon: input.icon,
        parentId: input.parentId ?? null,
      });
      for (const block of input.blocks) this.insertBlockInside(page.id, block);
      return this.getPage(page.id);
    });
  }

  updatePage(id: string, patch: PagePatch): PageRecord {
    return this.transaction(() => {
      const current = this.pageRow(id);
      if (current.locked === 1 && Object.keys(patch).some((key) => !['locked', 'expectedRevision'].includes(key))) {
        throw new VaultError('validation', 'This page is locked. Unlock it before editing.');
      }
      if (patch.expectedRevision !== undefined && patch.expectedRevision !== current.revision) {
        throw new VaultError('conflict', 'This page changed in another window. Reload it before saving.');
      }
      const title = patch.title === undefined ? current.title : patch.title.trim();
      if (title.length > 500) throw new VaultError('validation', 'Page title must be 500 characters or fewer.');
      const icon = patch.icon === undefined ? current.icon : sanitizeIconValue(patch.icon.trim());
      const cover = patch.cover === undefined ? current.cover : optionalText(patch.cover);
      const coverPosition = patch.coverPosition === undefined ? current.cover_position : optionalText(patch.coverPosition);
      const favorite = patch.favorite ?? current.favorite;
      const fontStyle = patch.fontStyle ?? current.font_style;
      if (!['default', 'serif', 'mono'].includes(fontStyle)) throw new VaultError('validation', 'Unsupported page font style.');
      const smallText = patch.smallText ?? (current.small_text === 1);
      const fullWidth = patch.fullWidth ?? (current.full_width === 1);
      const locked = patch.locked ?? (current.locked === 1);
      const pageDiscussions = patch.pageDiscussions ?? (current.page_discussions !== 0);
      const showBacklinks = patch.showBacklinks ?? (current.show_backlinks !== 0);
      let layout = patch.layout;
      if (!layout) {
        try { layout = normalizePageLayout(current.layout_json ? JSON.parse(current.layout_json) : undefined); }
        catch { layout = normalizePageLayout(undefined); }
      }
      const now = Date.now();
      const sql = patch.expectedRevision === undefined
        ? 'UPDATE pages SET title = ?, title_search = ?, icon = ?, cover = ?, cover_position = ?, favorite = ?, font_style = ?, small_text = ?, full_width = ?, locked = ?, page_discussions = ?, show_backlinks = ?, layout_json = ?, revision = revision + 1, updated_at = ? WHERE id = ?'
        : 'UPDATE pages SET title = ?, title_search = ?, icon = ?, cover = ?, cover_position = ?, favorite = ?, font_style = ?, small_text = ?, full_width = ?, locked = ?, page_discussions = ?, show_backlinks = ?, layout_json = ?, revision = revision + 1, updated_at = ? WHERE id = ? AND revision = ?';
      const values = [title, normalizeSearch(title), icon, cover, coverPosition, favorite ? 1 : 0, fontStyle, smallText ? 1 : 0, fullWidth ? 1 : 0, locked ? 1 : 0, pageDiscussions ? 1 : 0, showBacklinks ? 1 : 0, JSON.stringify(layout), now, id];
      const params = patch.expectedRevision === undefined ? values : [...values, patch.expectedRevision];
      const changed = this.db.prepare(sql).run(...params).changes;
      if (changed !== 1) throw new VaultError('conflict', 'This page changed in another window. Reload it before saving.');
      const linked = asRow<(DataRow & { database_columns_json: string }) | undefined>(this.db.prepare(`
        SELECT dr.*, d.columns_json AS database_columns_json
        FROM database_rows dr JOIN databases d ON d.id = dr.database_id
        WHERE dr.page_id = ?
      `).get(id));
      if (linked) {
        const cells = JSON.parse(linked.cells_json) as Record<string, CellValue>;
        const columns = JSON.parse(linked.database_columns_json) as DatabaseColumn[];
        const column = columns.find((item) => item.id === 'title') ?? columns[0];
        if (column) cells[column.id] = title;
        this.db.prepare(
          'UPDATE database_rows SET cells_json = ?, cover = ?, icon = ?, revision = revision + 1, updated_at = ? WHERE id = ?',
        ).run(JSON.stringify(cells), cover, icon, now, linked.id);
      }
      return mapPage(this.pageRow(id));
    });
  }

  movePage(id: string, parentId: string | null, position?: number | null): PageRecord {
    return this.transaction(() => {
      this.pageRow(id);
      if (parentId) {
        const parent = this.pageRow(parentId);
        if (parent.id === id) throw new VaultError('validation', 'A page cannot contain itself.');
        let cursor: string | null = parent.id;
        const seen = new Set<string>();
        while (cursor) {
          if (cursor === id) throw new VaultError('validation', 'Moving the page here would create a cycle.');
          if (seen.has(cursor)) throw new VaultError('validation', 'The page tree contains a cycle.');
          seen.add(cursor);
          cursor = this.pageRow(cursor).parent_id;
        }
      }
      const now = Date.now();
      if (position === undefined || position === null) {
        const next = asRow<{ next: number }>(this.db.prepare(
          'SELECT COALESCE(MAX(position), -1) + 1 AS next FROM pages WHERE parent_id IS ? AND trashed_at IS NULL',
        ).get(parentId)).next;
        this.db.prepare(
          'UPDATE pages SET parent_id = ?, position = ?, revision = revision + 1, updated_at = ? WHERE id = ?',
        ).run(parentId, next, now, id);
        return mapPage(this.pageRow(id));
      }
      // Explicit slot (sidebar before/after drop): renumber the target parent's
      // siblings so the moved page lands exactly at the requested index.
      const siblings = (this.db.prepare(
        'SELECT id FROM pages WHERE parent_id IS ? AND trashed_at IS NULL AND id != ? ORDER BY position, created_at',
      ).all(parentId, id) as Array<{ id: string }>).map((row) => row.id);
      const index = Math.max(0, Math.min(Math.trunc(position), siblings.length));
      siblings.splice(index, 0, id);
      this.db.prepare(
        'UPDATE pages SET parent_id = ?, position = ?, revision = revision + 1, updated_at = ? WHERE id = ?',
      ).run(parentId, index, now, id);
      siblings.forEach((siblingId, siblingIndex) => {
        if (siblingId === id) return;
        this.db.prepare('UPDATE pages SET position = ? WHERE id = ?').run(siblingIndex, siblingId);
      });
      return mapPage(this.pageRow(id));
    });
  }

  trashPage(id: string): void {
    this.pageRow(id);
    const now = Date.now();
    // Cascade: trash the whole subtree, including hidden database row pages and
    // any pages containing inline databases or subpages. Databases attached to
    // trashed pages and their rows become inaccessible until restored; nothing
    // is hard-deleted here, and permanent deletion uses `deletePage`.
    this.transaction(() => {
      this.db.prepare(`
        WITH RECURSIVE subtree(id) AS (
          SELECT ?1
          UNION ALL
          SELECT p.id FROM pages p JOIN subtree s ON p.parent_id = s.id
        )
        UPDATE pages
        SET trashed_at = ?2, revision = revision + 1, updated_at = ?3
        WHERE id IN (SELECT id FROM subtree) AND trashed_at IS NULL
      `).run(id, now, now);
    });
  }

  restorePage(id: string): PageRecord {
    const page = this.pageRow(id, true);
    if (page.trashed_at === null) throw new VaultError('validation', 'This page is not in Trash.');
    this.transaction(() => {
      this.db.prepare(`
        WITH RECURSIVE subtree(id) AS (
          SELECT ?1
          UNION ALL
          SELECT p.id FROM pages p JOIN subtree s ON p.parent_id = s.id
        )
        UPDATE pages
        SET trashed_at = NULL, revision = revision + 1, updated_at = ?2
        WHERE id IN (SELECT id FROM subtree) AND trashed_at = ?3
      `).run(id, Date.now(), page.trashed_at);
    });
    return mapPage(this.pageRow(id));
  }

  listTrashRoots(): PageRecord[] {
    return this.db.prepare(`
      SELECT * FROM pages
      WHERE trashed_at IS NOT NULL
        AND (parent_id IS NULL OR parent_id NOT IN (SELECT id FROM pages WHERE trashed_at IS NOT NULL))
      ORDER BY updated_at DESC, title COLLATE NOCASE
    `).all().map((row) => mapPage(asRow<PageRow>(row)));
  }

  deletePage(id: string): void {
    this.transaction(() => this.deletePageInside(id));
  }

  private deletePageInside(id: string): void {
    const page = this.pageRow(id, true);
    if (page.trashed_at === null) throw new VaultError('validation', 'Only pages in Trash can be permanently deleted.');
    const subtree = this.db.prepare(`
      WITH RECURSIVE subtree(id) AS (
        SELECT ?1
        UNION ALL
        SELECT p.id FROM pages p JOIN subtree s ON p.parent_id = s.id
      )
      SELECT id FROM subtree
    `).all(id).map((row) => String(asRow<{ id: string }>(row).id));
    const deletedIds = new Set(subtree);
    const allBlocks = this.db.prepare('SELECT * FROM blocks').all().map((row) => asRow<BlockRow>(row));
    const deletedBlocks = new Set(allBlocks.filter((row) => deletedIds.has(row.page_id)).map((row) => row.id));
    const now = Date.now();
    for (const row of allBlocks) {
      if (deletedIds.has(row.page_id)) continue;
      const data = jsonObject(row.data_json);
      if (typeof data.syncSourceId !== 'string' || !deletedBlocks.has(data.syncSourceId)) continue;
      delete data.syncSourceId;
      data.syncOriginal = true;
      this.db.prepare('UPDATE blocks SET data_json = ?, revision = revision + 1, updated_at = ? WHERE id = ?')
        .run(JSON.stringify(normalizeBlockData(row.kind, data)), now, row.id);
      this.touchPage(row.page_id, now);
    }
    this.db.prepare(`
      WITH RECURSIVE subtree(id) AS (
        SELECT ?1
        UNION ALL
        SELECT p.id FROM pages p JOIN subtree s ON p.parent_id = s.id
      )
      DELETE FROM database_rows WHERE page_id IN (SELECT id FROM subtree)
    `).run(id);
    this.db.prepare(`
      WITH RECURSIVE subtree(id) AS (
        SELECT ?1
        UNION ALL
        SELECT p.id FROM pages p JOIN subtree s ON p.parent_id = s.id
      )
      DELETE FROM databases WHERE page_id IN (SELECT id FROM subtree)
    `).run(id);
    this.db.prepare(`
      WITH RECURSIVE subtree(id) AS (
        SELECT ?1
        UNION ALL
        SELECT p.id FROM pages p JOIN subtree s ON p.parent_id = s.id
      )
      DELETE FROM pages WHERE id IN (SELECT id FROM subtree)
    `).run(id);
  }

  emptyTrash(): number {
    const roots = this.listTrashRoots();
    this.transaction(() => {
      for (const page of roots) this.deletePageInside(page.id);
    });
    return roots.length;
  }

  listBlocks(pageId: string, includeTrashed = false): BlockRecord[] {
    this.pageRow(pageId, includeTrashed);
    return this.db.prepare('SELECT * FROM blocks WHERE page_id = ? ORDER BY position, created_at')
      .all(pageId).map((row) => mapBlock(asRow<BlockRow>(row)));
  }

  listBlocksByKind(kind: BlockKind, options?: { pageId?: string; limit?: number }): BlockRecord[] {
    if (!BLOCK_KINDS.has(kind)) throw new VaultError('validation', `Unsupported block kind: ${kind}`);
    const limit = Math.max(1, Math.min(500, Math.floor(options?.limit ?? 200)));
    if (options?.pageId) {
      return this.db.prepare(
        `SELECT b.* FROM blocks b
         JOIN pages p ON p.id = b.page_id
         WHERE b.kind = ? AND b.page_id = ? AND p.trashed_at IS NULL
         ORDER BY b.position, b.created_at
         LIMIT ?`,
      ).all(kind, options.pageId, limit).map((row) => mapBlock(asRow<BlockRow>(row)));
    }
    return this.db.prepare(
      `SELECT b.* FROM blocks b
       JOIN pages p ON p.id = b.page_id
       WHERE b.kind = ? AND p.trashed_at IS NULL
       ORDER BY b.updated_at DESC, b.position ASC
       LIMIT ?`,
    ).all(kind, limit).map((row) => mapBlock(asRow<BlockRow>(row)));
  }

  insertBlocks(pageId: string, inputs: NewBlockInput[]): BlockRecord[] {
    if (inputs.length > 200) throw new VaultError('validation', 'Add no more than 200 blocks at once.');
    return this.transaction(() => {
      this.assertPageEditable(pageId);
      let previousId: string | null = null;
      return inputs.map((input) => {
        const resolved = input.afterId === '__prev__'
          ? { ...input, afterId: previousId }
          : input;
        const created = this.insertBlockInside(pageId, resolved);
        previousId = created.id;
        return created;
      });
    });
  }

  private insertBlockInside(pageId: string, input: NewBlockInput): BlockRecord {
    if (!BLOCK_KINDS.has(input.kind)) throw new VaultError('validation', `Unsupported block kind: ${input.kind}`);
    let position: number;
    if (input.afterId) {
      const after = asRow<BlockRow | undefined>(this.db.prepare('SELECT * FROM blocks WHERE id = ? AND page_id = ?')
        .get(input.afterId, pageId));
      if (!after) throw new VaultError('not_found', 'The block to insert after was not found.');
      position = after.position + 1;
      this.db.prepare('UPDATE blocks SET position = position + 1 WHERE page_id = ? AND position >= ?')
        .run(pageId, position);
    } else {
      position = asRow<{ next: number }>(this.db.prepare(
        'SELECT COALESCE(MAX(position), -1) + 1 AS next FROM blocks WHERE page_id = ?',
      ).get(pageId)).next;
    }
    const id = randomUUID();
    const now = Date.now();
    const content = sanitizeContent(input.content ?? '');
    const text = htmlToPlainText(content);
    if (input.data !== undefined && (!input.data || typeof input.data !== 'object' || Array.isArray(input.data))) {
      throw new VaultError('validation', 'Block data must be an object.');
    }
    const data = normalizeBlockData(input.kind, input.data ?? {});
    this.db.prepare(
      `INSERT INTO blocks
       (id, page_id, kind, content, content_text, content_search, checked, data_json, position, revision, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    ).run(id, pageId, input.kind, content, text, normalizeSearch(text), input.checked ? 1 : 0, JSON.stringify(data), position, now, now);
    this.touchPage(pageId, now);
    return mapBlock(asRow<BlockRow>(this.db.prepare('SELECT * FROM blocks WHERE id = ?').get(id)));
  }

  getBlock(id: string): BlockRecord {
    const row = this.db.prepare('SELECT * FROM blocks WHERE id = ?').get(id);
    if (!row) throw new VaultError('not_found', `Block ${id} was not found.`);
    return mapBlock(asRow<BlockRow>(row));
  }

  updateBlock(
    id: string,
    patch: { content?: string; kind?: BlockKind; checked?: boolean; data?: Record<string, unknown>; expectedRevision?: number },
  ): BlockRecord {
    return this.transaction(() => {
      const current = asRow<BlockRow | undefined>(this.db.prepare('SELECT * FROM blocks WHERE id = ?').get(id));
      if (!current) throw new VaultError('not_found', `Block ${id} was not found.`);
      const pageState = asRow<{ trashed_at: number | null; locked: number } | undefined>(this.db.prepare('SELECT trashed_at, locked FROM pages WHERE id = ?').get(current.page_id));
      if (!pageState || pageState.trashed_at !== null) throw new VaultError('validation', 'This block belongs to a page in Trash.');
      if (pageState.locked === 1) throw new VaultError('validation', 'This page is locked. Unlock it before editing.');
      if (patch.expectedRevision !== undefined && patch.expectedRevision !== current.revision) {
        throw new VaultError('conflict', 'This block changed in another window. Reload the page before saving.');
      }
      const kind = patch.kind ?? current.kind;
      if (!BLOCK_KINDS.has(kind)) throw new VaultError('validation', `Unsupported block kind: ${kind}`);
      const content = sanitizeContent(patch.content ?? current.content);
      const text = htmlToPlainText(content);
      const checked = patch.checked ?? current.checked === 1;
      if (patch.data !== undefined && (!patch.data || typeof patch.data !== 'object' || Array.isArray(patch.data))) {
        throw new VaultError('validation', 'Block data must be an object.');
      }
      const currentData = jsonObject(current.data_json);
      const requestedSource = typeof patch.data?.syncSourceId === 'string' && patch.data.syncSourceId
        ? patch.data.syncSourceId
        : typeof currentData.syncSourceId === 'string' && currentData.syncSourceId ? currentData.syncSourceId : id;
      const visited = new Set<string>();
      let root = current;
      let sourceId = requestedSource;
      while (sourceId !== root.id) {
        if (visited.has(sourceId)) throw new VaultError('validation', 'Synced block references cannot form a cycle.');
        visited.add(sourceId);
        const source = asRow<BlockRow | undefined>(this.db.prepare('SELECT * FROM blocks WHERE id = ?').get(sourceId));
        if (!source) throw new VaultError('not_found', 'The original synced block was not found.');
        const sourcePage = asRow<{ trashed_at: number | null } | undefined>(this.db.prepare('SELECT trashed_at FROM pages WHERE id = ?').get(source.page_id));
        if (!sourcePage || sourcePage.trashed_at !== null) throw new VaultError('validation', 'The original synced block belongs to a page in Trash.');
        root = source;
        const sourceData = jsonObject(source.data_json);
        sourceId = typeof sourceData.syncSourceId === 'string' && sourceData.syncSourceId ? sourceData.syncSourceId : source.id;
      }
      const rootId = root.id;
      const hasDataPatch = patch.data !== undefined;
      // When patch.data is provided (full block data from the editor or an explicit
      // data write), treat it as authoritative so keys reset back to default (such
      // as textColor, backgroundColor, textAlignment, textDirection, align, caption,
      // indent, or column placement) are actually cleared instead of resurrected.
      // When patch.data is omitted (content-only or kind-only updates), preserve
      // existing root data_json.
      const rootData: Record<string, unknown> = hasDataPatch
        ? { ...patch.data }
        : { ...jsonObject(root.data_json) };
      if (kind === 'syncedBlock') {
        rootData.syncOriginal = true;
        rootData.syncSourceId = '';
      } else {
        delete rootData.syncOriginal;
        delete rootData.syncSourceId;
      }
      delete rootData.columnListId;
      delete rootData.columnId;
      delete rootData.indent;
      const normalizedRootData = normalizeBlockData(kind, rootData);
      const now = Date.now();
      // Prefilter in SQL: only the root, the requested block, and synced copies
      // (data_json carries syncSourceId) can be affected. Scanning every block
      // in the vault per keystroke save is quadratic on large workspaces.
      const escapedRootId = rootId.replace(/[%_\\]/g, (match) => `\\${match}`);
      const rows = this.db.prepare(
        "SELECT id, page_id, data_json FROM blocks WHERE id = ? OR id = ? OR data_json LIKE ? ESCAPE '\\' OR data_json LIKE ? ESCAPE '\\'",
      ).all(id, rootId, `%"syncSourceId":"${escapedRootId}"%`, `%"syncSourceId": "${escapedRootId}"%`)
        .map((row) => asRow<Pick<BlockRow, 'id' | 'page_id' | 'data_json'>>(row));
      const affected = rows.filter((row) => row.id === rootId || jsonObject(row.data_json).syncSourceId === rootId || row.id === id);
      const touchedPages = new Set<string>();
      for (const row of affected) {
        const rowPage = asRow<{ trashed_at: number | null; locked: number } | undefined>(this.db.prepare('SELECT trashed_at, locked FROM pages WHERE id = ?').get(row.page_id));
        if (!rowPage || rowPage.trashed_at !== null) throw new VaultError('validation', 'A synced block belongs to a page in Trash.');
        if (rowPage.locked === 1) throw new VaultError('validation', 'A synced block belongs to a locked page.');
        const isRoot = row.id === rootId;
        const isEditedRow = row.id === id;
        const placement = jsonObject(row.data_json);
        const placementSource = isEditedRow && hasDataPatch ? (patch.data ?? {}) : placement;
        const nextData = normalizeBlockData(kind, {
          ...normalizedRootData,
          ...(typeof placementSource.columnListId === 'string' && placementSource.columnListId ? { columnListId: placementSource.columnListId } : {}),
          ...(typeof placementSource.columnId === 'string' && placementSource.columnId ? { columnId: placementSource.columnId } : {}),
          ...(Number.isInteger(placementSource.indent) && Number(placementSource.indent) > 0 ? { indent: placementSource.indent } : {}),
          ...(isRoot ? {} : { syncOriginal: false, syncSourceId: rootId }),
        });
        this.db.prepare(
          'UPDATE blocks SET content = ?, content_text = ?, content_search = ?, kind = ?, checked = ?, data_json = ?, revision = revision + 1, updated_at = ? WHERE id = ?',
        ).run(content, text, normalizeSearch(text), kind, checked ? 1 : 0, JSON.stringify(nextData), now, row.id);
        touchedPages.add(row.page_id);
      }
      for (const pageId of touchedPages) this.touchPage(pageId, now);
      return mapBlock(asRow<BlockRow>(this.db.prepare('SELECT * FROM blocks WHERE id = ?').get(id)));
    });
  }

  moveBlock(id: string, afterId: string | null, options: BlockMoveOptions = {}): void {
    this.transaction(() => {
      const block = asRow<BlockRow | undefined>(this.db.prepare('SELECT * FROM blocks WHERE id = ?').get(id));
      if (!block) throw new VaultError('not_found', `Block ${id} was not found.`);
      this.assertPageEditable(block.page_id);
      if (options.expectedRevision !== undefined && options.expectedRevision !== block.revision) {
        throw new VaultError('conflict', 'This block changed in another window. Reload the page before saving.');
      }
      if (afterId === id || options.beforeId === id) return;
      const blocks = this.listBlocks(block.page_id);
      const moving = blocks.find((item) => item.id === id);
      if (!moving) throw new VaultError('not_found', `Block ${id} was not found.`);
      const remaining = blocks.filter((item) => item.id !== id);
      let insertIndex: number;
      if (options.beforeId) {
        const beforeIndex = remaining.findIndex((item) => item.id === options.beforeId);
        if (beforeIndex < 0) throw new VaultError('not_found', 'The target block was not found.');
        insertIndex = beforeIndex;
      } else {
        const index = afterId ? remaining.findIndex((item) => item.id === afterId) : remaining.length - 1;
        if (afterId && index < 0) throw new VaultError('not_found', 'The target block was not found.');
        insertIndex = index + 1;
      }
      remaining.splice(insertIndex, 0, moving);
      const now = Date.now();
      const dataJson = options.data === undefined ? null : JSON.stringify(normalizeBlockData(moving.kind, options.data));
      const revision = options.data === undefined ? moving.revision : moving.revision + 1;
      const statement = this.db.prepare('UPDATE blocks SET position = ?, updated_at = ? WHERE id = ?');
      remaining.forEach((item, position) => statement.run(position, now, item.id));
      if (dataJson !== null) {
        this.db.prepare('UPDATE blocks SET data_json = ?, revision = ?, updated_at = ? WHERE id = ?')
          .run(dataJson, revision, now, id);
      }
      this.touchPage(block.page_id, now);
    });
  }

  deleteBlock(id: string): void {
    this.transaction(() => {
      const block = asRow<BlockRow | undefined>(this.db.prepare('SELECT * FROM blocks WHERE id = ?').get(id));
      if (!block) throw new VaultError('not_found', `Block ${id} was not found.`);
      this.assertPageEditable(block.page_id);
      const now = Date.now();
      const escapedId = id.replace(/[%_\\]/g, (match) => `\\${match}`);
      const references = this.db.prepare(
        "SELECT id, page_id, kind, data_json FROM blocks WHERE data_json LIKE ? ESCAPE '\\' OR data_json LIKE ? ESCAPE '\\'",
      ).all(`%"syncSourceId":"${escapedId}"%`, `%"syncSourceId": "${escapedId}"%`)
        .map((row) => asRow<Pick<BlockRow, 'id' | 'page_id' | 'kind' | 'data_json'>>(row))
        .filter((row) => row.id !== id && jsonObject(row.data_json).syncSourceId === id);
      for (const reference of references) {
        const data = jsonObject(reference.data_json);
        delete data.syncSourceId;
        data.syncOriginal = true;
        this.db.prepare('UPDATE blocks SET data_json = ?, revision = revision + 1, updated_at = ? WHERE id = ?')
          .run(JSON.stringify(normalizeBlockData(reference.kind, data)), now, reference.id);
        this.touchPage(reference.page_id, now);
      }
      this.db.prepare('DELETE FROM blocks WHERE id = ?').run(id);
      const statement = this.db.prepare('UPDATE blocks SET position = ?, updated_at = ? WHERE id = ?');
      this.listBlocks(block.page_id).forEach((item, position) => statement.run(position, now, item.id));
      this.touchPage(block.page_id, now);
    });
  }

  private touchPage(pageId: string, now: number): void {
    this.db.prepare('UPDATE pages SET revision = revision + 1, updated_at = ? WHERE id = ?').run(now, pageId);
  }

  search(query: string, limit = 20, allowedPageIds?: Set<string> | null, includeTrashed = false): SearchResult[] {
    const normalized = normalizeSearch(query);
    const safeLimit = Math.min(Math.max(limit, 1), 100);
    const scopeIds = allowedPageIds ? [...allowedPageIds] : null;
    if (scopeIds && scopeIds.length === 0) return [];
    const scopeSql = scopeIds ? `AND p.id IN (${scopeIds.map(() => '?').join(',')})` : '';
    const scopeParams = scopeIds ?? [];
    const trashSql = includeTrashed ? 'p.trashed_at IS NOT NULL' : 'p.trashed_at IS NULL';
    if (!normalized) {
      return this.db.prepare(
        `SELECT * FROM pages p WHERE ${trashSql} ${scopeSql} ORDER BY updated_at DESC LIMIT ?`,
      ).all(...scopeParams, safeLimit).map((row) => {
        const page = mapPage(asRow<PageRow>(row));
        return { page, snippet: page.title };
      });
    }
    const term = `%${normalized}%`;
    // Two bounded scans instead of a correlated subquery per page: title hits,
    // then pages owning a matching block. The final IN query stays small.
    const matchedIds = new Set<string>();
    for (const row of this.db.prepare(
      `SELECT p.id FROM pages p WHERE ${trashSql} ${scopeSql} AND p.title_search LIKE ? ORDER BY p.updated_at DESC LIMIT ?`,
    ).all(...scopeParams, term, safeLimit) as unknown as Array<{ id: string }>) matchedIds.add(row.id);
    if (matchedIds.size < safeLimit) {
      const blockPageIds = this.db.prepare('SELECT DISTINCT page_id FROM blocks WHERE content_search LIKE ? LIMIT ?')
        .all(term, safeLimit * 4) as unknown as Array<{ page_id: string }>;
      for (const row of blockPageIds) matchedIds.add(row.page_id);
    }
    if (matchedIds.size === 0) return [];
    const ids = [...matchedIds];
    const rows = this.db.prepare(
      `SELECT * FROM pages p WHERE ${trashSql} ${scopeSql} AND p.id IN (${ids.map(() => '?').join(',')}) ORDER BY p.updated_at DESC LIMIT ?`,
    ).all(...scopeParams, ...ids, safeLimit) as unknown as PageRow[];
    const snippetQuery = this.db.prepare('SELECT content_text FROM blocks WHERE page_id = ? AND content_search LIKE ? ORDER BY position LIMIT 1');
    return rows.map((row) => {
      const page = mapPage(row);
      const snippet = asRow<{ content_text: string } | undefined>(snippetQuery.get(page.id, term))?.content_text;
      return { page, snippet: snippet || page.title };
    });
  }

  backlinks(pageId: string): BacklinkRecord[] {
    this.pageRow(pageId);
    const pages = this.listPages(false);
    const pageById = new Map(pages.map((page) => [page.id, page]));
    const titleMap = new Map(pages.map((page) => [normalizeSearch(page.title), page]));
    const results: BacklinkRecord[] = [];
    const seen = new Set<string>();
    // One join instead of listBlocks() per page: backlinks stays linear on big vaults.
    const blockRows = this.db.prepare(`
      SELECT b.* FROM blocks b JOIN pages p ON p.id = b.page_id
      WHERE p.trashed_at IS NULL
        AND b.content LIKE '%' || ? || '%'
        AND (b.content LIKE '%#page=%' OR b.content LIKE '%data-page-id%' OR b.content LIKE '%[[%')
      ORDER BY p.position, b.position
    `).all(pageId);
    for (const row of blockRows) {
      const block = mapBlock(asRow<BlockRow>(row));
      const source = pageById.get(block.pageId);
      if (!source || source.id === pageId) continue;
      const targets = new Set<string>();
      for (const match of block.content.matchAll(/data-page-id=["']([^"']+)["']/g)) {
        try { targets.add(decodeURIComponent(match[1] ?? '')); } catch { targets.add(match[1] ?? ''); }
      }
      for (const match of block.content.matchAll(/href=["']#page=([^"']+)["']/g)) {
        try { targets.add(decodeURIComponent(match[1] ?? '')); } catch { targets.add(match[1] ?? ''); }
      }
      for (const match of block.content.matchAll(/\[\[([^\]]+)\]\]/g)) {
        const target = titleMap.get(normalizeSearch(match[1] ?? ''));
        if (target) targets.add(target.id);
      }
      if (!targets.has(pageId)) continue;
      const key = `${source.id}:${block.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      results.push({ page: source, blockId: block.id, snippet: htmlToPlainText(block.content).slice(0, 240) });
    }
    return results;
  }

  /** Bounded graph payload: page hierarchy plus only link-bearing block content. */
  graphLinks(): GraphLinksPayload {
    const pages = (this.db.prepare('SELECT id, parent_id FROM pages WHERE trashed_at IS NULL AND hidden_in_tree = 0').all() as unknown as Array<{ id: string; parent_id: string | null }>)
      .map((row) => ({ id: row.id, parentId: row.parent_id }));
    const links = (this.db.prepare(`
      SELECT b.page_id, b.content FROM blocks b JOIN pages p ON p.id = b.page_id
      WHERE p.trashed_at IS NULL AND p.hidden_in_tree = 0
        AND (b.content LIKE '%#page=%' OR b.content LIKE '%data-page-id%' OR b.content LIKE '%[[%')
    `).all() as unknown as Array<{ page_id: string; content: string }>)
      .map((row) => ({ pageId: row.page_id, content: row.content }));
    return { pages, links };
  }

  listDatabases(): DatabaseRecord[] {
    return this.db.prepare('SELECT * FROM databases ORDER BY position, name COLLATE NOCASE')
      .all().map((row) => mapDatabase(asRow<DatabaseRow>(row)));
  }

  getDatabase(id: string): DatabaseDetail {
    const row = this.db.prepare('SELECT * FROM databases WHERE id = ?').get(id);
    if (!row) throw new VaultError('not_found', `Database ${id} was not found.`);
    const rows = this.db.prepare(
      `SELECT dr.* FROM database_rows dr
       LEFT JOIN pages p ON p.id = dr.page_id
       WHERE dr.database_id = ? AND (dr.page_id IS NULL OR p.trashed_at IS NULL)
       ORDER BY dr.position, dr.created_at`,
    ).all(id).map((item) => mapDataRow(asRow<DataRow>(item)));
    return { database: mapDatabase(asRow<DatabaseRow>(row)), rows };
  }

  getDatabaseRow(id: string): DatabaseRowRecord {
    const row = this.db.prepare('SELECT * FROM database_rows WHERE id = ?').get(id);
    if (!row) throw new VaultError('not_found', `Database row ${id} was not found.`);
    return mapDataRow(asRow<DataRow>(row));
  }

  createDatabase(input: {
    name: string;
    description?: string;
    icon?: string;
    pageId?: string | null;
    viewType?: DatabaseViewType;
    viewConfig?: Record<string, unknown>;
    columns?: DatabaseColumn[];
    rows?: Array<Record<string, CellValue>>;
  }): DatabaseRecord {
    if (input.rows !== undefined && !Array.isArray(input.rows)) {
      throw new VaultError('validation', 'Database rows must be an array.');
    }
    for (const cells of input.rows ?? []) {
      if (!cells || typeof cells !== 'object' || Array.isArray(cells)) {
        throw new VaultError('validation', 'Each database row must be an object.');
      }
    }
    const name = input.name.trim() || 'Untitled database';
    const columns = input.columns?.length ? normalizeDatabaseColumns(input.columns) : [
      { id: 'title', name: 'Title', type: 'text' as const },
      { id: 'status', name: 'Status', type: 'status' as const, options: ['Not started', 'In progress', 'Done'] },
      { id: 'date', name: 'Date', type: 'date' as const },
    ];
    const viewType = input.viewType ?? 'table';
    if (!DATABASE_VIEW_TYPES.has(viewType)) throw new VaultError('validation', `Unsupported database view: ${viewType}`);
    const viewConfig = normalizeViewConfig(viewType, input.viewConfig ?? {});
    const now = Date.now();
    const id = randomUUID();
    return this.transaction(() => {
      if (input.pageId) this.pageRow(input.pageId);
      const position = asRow<{ next: number }>(this.db.prepare(
        'SELECT COALESCE(MAX(position), -1) + 1 AS next FROM databases',
      ).get()).next;
      this.db.prepare(
        `INSERT INTO databases
         (id, name, description, icon, page_id, view_type, view_config_json, position, columns_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id, name, input.description?.trim() ?? '', sanitizeIconValue(input.icon || '') || 'table-2', input.pageId ?? null,
        viewType, JSON.stringify(viewConfig), position, JSON.stringify(columns), now, now,
      );
      for (const cells of input.rows ?? []) this.createDatabaseRowInside(id, cells);
      return mapDatabase(asRow<DatabaseRow>(this.db.prepare('SELECT * FROM databases WHERE id = ?').get(id)));
    });
  }

  setDatabaseView(id: string, viewType: DatabaseViewType, viewConfig: Record<string, unknown> = {}): DatabaseRecord {
    if (!DATABASE_VIEW_TYPES.has(viewType)) throw new VaultError('validation', `Unsupported database view: ${viewType}`);
    const config = normalizeViewConfig(viewType, viewConfig);
    return this.transaction(() => {
      const current = asRow<DatabaseRow | undefined>(this.db.prepare('SELECT * FROM databases WHERE id = ?').get(id));
      if (!current) throw new VaultError('not_found', `Database ${id} was not found.`);
      const now = Math.max(Date.now(), current.updated_at + 1);
      const changed = this.db.prepare(
        'UPDATE databases SET view_type = ?, view_config_json = ?, updated_at = ? WHERE id = ? AND updated_at = ?',
      ).run(viewType, JSON.stringify(config), now, id, current.updated_at).changes;
      if (changed !== 1) throw new VaultError('conflict', 'This database changed in another window. Reload it before saving.');
      return mapDatabase(asRow<DatabaseRow>(this.db.prepare('SELECT * FROM databases WHERE id = ?').get(id)));
    });
  }

  updateDatabase(id: string, patch: { name?: string; description?: string; icon?: string; pageId?: string | null; expectedUpdatedAt?: number }): DatabaseRecord {
    return this.transaction(() => {
      const current = asRow<DatabaseRow | undefined>(this.db.prepare('SELECT * FROM databases WHERE id = ?').get(id));
      if (!current) throw new VaultError('not_found', `Database ${id} was not found.`);
      if (patch.expectedUpdatedAt !== undefined && patch.expectedUpdatedAt !== current.updated_at) {
        throw new VaultError('conflict', 'This database changed in another window. Reload it before saving.');
      }
      if (patch.pageId !== undefined && patch.pageId !== null && !this.db.prepare('SELECT id FROM pages WHERE id = ? AND trashed_at IS NULL').get(patch.pageId)) {
        throw new VaultError('validation', 'The target page was not found.');
      }
      const name = (patch.name ?? current.name).trim() || 'Untitled database';
      const description = patch.description ?? current.description;
      const icon = patch.icon === undefined ? current.icon : sanitizeIconValue(patch.icon);
      const pageId = patch.pageId === undefined ? current.page_id : patch.pageId;
      const now = Math.max(Date.now(), current.updated_at + 1);
      this.db.prepare('UPDATE databases SET name = ?, description = ?, icon = ?, page_id = ?, updated_at = ? WHERE id = ?')
        .run(name, description, icon, pageId, now, id);
      return mapDatabase(asRow<DatabaseRow>(this.db.prepare('SELECT * FROM databases WHERE id = ?').get(id)));
    });
  }

  updateDatabaseColumns(id: string, input: DatabaseColumn[], expectedUpdatedAt?: number): DatabaseRecord {
    return this.transaction(() => {
      const current = asRow<DatabaseRow | undefined>(this.db.prepare('SELECT * FROM databases WHERE id = ?').get(id));
      if (!current) throw new VaultError('not_found', `Database ${id} was not found.`);
      if (expectedUpdatedAt !== undefined && expectedUpdatedAt !== current.updated_at) {
        throw new VaultError('conflict', 'This database changed in another window. Reload it before saving.');
      }
      const columns = normalizeDatabaseColumns(input);
      if (columns.length === 0) throw new VaultError('validation', 'A database needs at least one property.');
      const now = Math.max(Date.now(), current.updated_at + 1);
      const sql = expectedUpdatedAt === undefined
        ? 'UPDATE databases SET columns_json = ?, updated_at = ? WHERE id = ?'
        : 'UPDATE databases SET columns_json = ?, updated_at = ? WHERE id = ? AND updated_at = ?';
      const params = expectedUpdatedAt === undefined
        ? [JSON.stringify(columns), now, id]
        : [JSON.stringify(columns), now, id, expectedUpdatedAt];
      const changed = this.db.prepare(sql).run(...params).changes;
      if (changed !== 1) throw new VaultError('conflict', 'This database changed in another window. Reload it before saving.');
      const rows = this.db.prepare('SELECT id, cells_json FROM database_rows WHERE database_id = ?').all(id);
      const statement = this.db.prepare('UPDATE database_rows SET cells_json = ?, revision = revision + 1, updated_at = ? WHERE id = ?');
      for (const value of rows) {
        const row = asRow<{ id: string; cells_json: string }>(value);
        const cells = reconcileDatabaseOptions(columns, jsonObject(row.cells_json) as Record<string, CellValue>);
        statement.run(JSON.stringify(cells), now, row.id);
      }
      return mapDatabase(asRow<DatabaseRow>(this.db.prepare('SELECT * FROM databases WHERE id = ?').get(id)));
    });
  }

  deleteDatabase(id: string): void {
    this.transaction(() => {
      const database = this.db.prepare('SELECT * FROM databases WHERE id = ?').get(id);
      if (!database) throw new VaultError('not_found', `Database ${id} was not found.`);
      // Every row owns a hidden page. Remove those pages (and anything nested
      // under them) before deleting the database itself so no hidden rows are
      // left behind in the vault.
      const rowPages = [...new Set(this.db.prepare(
        'SELECT page_id FROM database_rows WHERE database_id = ? AND page_id IS NOT NULL',
      ).all(id).map((row) => String(asRow<{ page_id: string }>(row).page_id)))];
      const now = Date.now();
      for (const pageId of rowPages) {
        const exists = this.db.prepare('SELECT id FROM pages WHERE id = ?').get(pageId);
        if (!exists) continue;
        this.db.prepare('UPDATE pages SET trashed_at = ?, updated_at = ? WHERE id = ?').run(now, now, pageId);
        this.deletePageInside(pageId);
      }
      this.db.prepare('DELETE FROM database_rows WHERE database_id = ?').run(id);
      this.db.prepare('DELETE FROM databases WHERE id = ?').run(id);
    });
  }

  private createDatabaseRowInside(
    databaseId: string,
    cells: Record<string, CellValue> = {},
    appearance: DatabaseRowAppearance = {},
  ): DatabaseRowRecord {
    const databaseRow = this.db.prepare('SELECT * FROM databases WHERE id = ?').get(databaseId);
    if (!databaseRow) throw new VaultError('not_found', `Database ${databaseId} was not found.`);
    const database = mapDatabase(asRow<DatabaseRow>(databaseRow));
    const now = Date.now();
    const id = randomUUID();
    const position = asRow<{ next: number }>(this.db.prepare(
      'SELECT COALESCE(MAX(position), -1) + 1 AS next FROM database_rows WHERE database_id = ?',
    ).get(databaseId)).next;
    const title = rowTitle(database.columns, cells);
    const normalizedCells = normalizeDatabaseCells(database.columns, cells);
    const safeIcon = appearance.icon == null ? null : (sanitizeIconValue(appearance.icon) || null);
    const page = this.createPageInside({
      title,
      icon: safeIcon ?? '📄',
      cover: appearance.cover,
      parentId: database.pageId,
      hiddenInTree: true,
    });
    this.db.prepare(
      `INSERT INTO database_rows
       (id, database_id, page_id, cells_json, cover, icon, position, revision, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    ).run(id, databaseId, page.id, JSON.stringify(normalizedCells), optionalText(appearance.cover), safeIcon, position, now, now);
    return mapDataRow(asRow<DataRow>(this.db.prepare('SELECT * FROM database_rows WHERE id = ?').get(id)));
  }

  addDatabaseRow(
    databaseId: string,
    cells: Record<string, CellValue> = {},
    appearance: DatabaseRowAppearance = {},
  ): DatabaseRowRecord {
    return this.transaction(() => this.createDatabaseRowInside(databaseId, cells, appearance));
  }

  /**
   * Attach an existing workspace page into a database as a row, preserving all
   * of the page's blocks, comments, cover, icon, and nested subpages.
   * If the page is already attached to this database, merges the provided cells.
   */
  attachPageToDatabase(
    databaseId: string,
    pageId: string,
    cells: Record<string, CellValue> = {},
  ): DatabaseRowRecord {
    return this.transaction(() => {
      const databaseRow = this.db.prepare('SELECT * FROM databases WHERE id = ?').get(databaseId);
      if (!databaseRow) throw new VaultError('not_found', `Database ${databaseId} was not found.`);
      const database = mapDatabase(asRow<DatabaseRow>(databaseRow));

      const pageRow = this.db.prepare('SELECT * FROM pages WHERE id = ?').get(pageId);
      if (!pageRow) throw new VaultError('not_found', `Page ${pageId} was not found.`);
      const page = mapPage(asRow<PageRow>(pageRow));
      if (page.trashedAt !== null) throw new VaultError('validation', 'Cannot attach a trashed page to a database.');

      if (database.pageId) {
        if (database.pageId === pageId) {
          throw new VaultError('validation', 'Cannot attach a database host page to itself.');
        }
        // Prevent hierarchy cycles (attaching an ancestor of the database's host page).
        let cursor: string | null = database.pageId;
        const visited = new Set<string>();
        while (cursor && !visited.has(cursor)) {
          visited.add(cursor);
          if (cursor === pageId) {
            throw new VaultError('validation', 'Cannot move a parent page into a database inside one of its subpages.');
          }
          const parentRow = this.db.prepare('SELECT parent_id FROM pages WHERE id = ?').get(cursor) as { parent_id: string | null } | undefined;
          cursor = parentRow?.parent_id ?? null;
        }
      }

      const now = Date.now();
      const existingRaw = asRow<DataRow | undefined>(
        this.db.prepare('SELECT * FROM database_rows WHERE database_id = ? AND page_id = ?').get(databaseId, pageId),
      );
      if (existingRaw) {
        const existing = mapDataRow(existingRaw);
        const merged = normalizeDatabaseCells(database.columns, { ...existing.cells, ...cells });
        const nextRevision = existing.revision + 1;
        this.db.prepare(
          'UPDATE database_rows SET cells_json = ?, revision = ?, updated_at = ? WHERE id = ?',
        ).run(JSON.stringify(merged), nextRevision, now, existing.id);
        return mapDataRow(asRow<DataRow>(this.db.prepare('SELECT * FROM database_rows WHERE id = ?').get(existing.id)));
      }

      // If this page was previously a row in another database, detach that old row link cleanly
      // without deleting the page itself.
      this.db.prepare('DELETE FROM database_rows WHERE page_id = ?').run(pageId);

      const titleCol = database.columns.find((col) => col.id === 'title') ?? database.columns[0];
      const mergedCells: Record<string, CellValue> = {
        ...cells,
        ...(titleCol && cells[titleCol.id] === undefined ? { [titleCol.id]: page.title || 'Untitled' } : {}),
      };
      const normalizedCells = normalizeDatabaseCells(database.columns, mergedCells);
      const id = randomUUID();
      const position = asRow<{ next: number }>(this.db.prepare(
        'SELECT COALESCE(MAX(position), -1) + 1 AS next FROM database_rows WHERE database_id = ?',
      ).get(databaseId)).next;
      const safeIcon = page.icon ? (sanitizeIconValue(page.icon) || null) : null;

      this.db.prepare(
        'UPDATE pages SET parent_id = ?, hidden_in_tree = 1, revision = revision + 1, updated_at = ? WHERE id = ?',
      ).run(database.pageId, now, pageId);

      this.db.prepare(
        `INSERT INTO database_rows
         (id, database_id, page_id, cells_json, cover, icon, position, revision, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      ).run(id, databaseId, pageId, JSON.stringify(normalizedCells), optionalText(page.cover), safeIcon, position, now, now);

      return mapDataRow(asRow<DataRow>(this.db.prepare('SELECT * FROM database_rows WHERE id = ?').get(id)));
    });
  }

  updateDatabaseRow(
    id: string,
    cells: Record<string, CellValue>,
    expectedRevision?: number,
    appearance?: DatabaseRowAppearance,
  ): DatabaseRowRecord;
  updateDatabaseRow(
    id: string,
    cells: Record<string, CellValue>,
    appearance?: DatabaseRowAppearance,
  ): DatabaseRowRecord;
  updateDatabaseRow(
    id: string,
    cells: Record<string, CellValue>,
    expectedRevisionOrAppearance?: number | DatabaseRowAppearance,
    appearance: DatabaseRowAppearance = {},
  ): DatabaseRowRecord {
    const expectedRevision = typeof expectedRevisionOrAppearance === 'number' ? expectedRevisionOrAppearance : undefined;
    const rowAppearance = typeof expectedRevisionOrAppearance === 'object' ? expectedRevisionOrAppearance : appearance;
    return this.transaction(() => {
      const current = asRow<DataRow | undefined>(this.db.prepare('SELECT * FROM database_rows WHERE id = ?').get(id));
      if (!current) throw new VaultError('not_found', `Database row ${id} was not found.`);
      if (expectedRevision !== undefined && expectedRevision !== current.revision) {
        throw new VaultError('conflict', 'This row changed in another window. Reload it before saving.');
      }
      const cover = rowAppearance.cover === undefined ? current.cover : optionalText(rowAppearance.cover);
      const icon = rowAppearance.icon === undefined
        ? current.icon
        : rowAppearance.icon == null
          ? null
          : (sanitizeIconValue(rowAppearance.icon) || null);
      const columns = this.getDatabase(current.database_id).database.columns;
      const nextCells = normalizeDatabaseCells(columns, cells);
      const now = Date.now();
      const sql = expectedRevision === undefined
        ? 'UPDATE database_rows SET cells_json = ?, cover = ?, icon = ?, revision = revision + 1, updated_at = ? WHERE id = ?'
        : 'UPDATE database_rows SET cells_json = ?, cover = ?, icon = ?, revision = revision + 1, updated_at = ? WHERE id = ? AND revision = ?';
      const params = expectedRevision === undefined
        ? [JSON.stringify(nextCells), cover, icon, now, id]
        : [JSON.stringify(nextCells), cover, icon, now, id, expectedRevision];
      const changed = this.db.prepare(sql).run(...params).changes;
      if (changed !== 1) throw new VaultError('conflict', 'This row changed in another window. Reload it before saving.');
      if (current.page_id) {
        const title = rowTitle(columns, nextCells);
        const column = columns.find((item) => item.id === 'title') ?? columns[0];
        if (column) nextCells[column.id] = title;
        this.db.prepare(
          'UPDATE pages SET title = ?, title_search = ?, icon = ?, cover = ?, revision = revision + 1, updated_at = ? WHERE id = ?',
        ).run(title, normalizeSearch(title), icon ?? current.icon ?? '📄', cover, now, current.page_id);
      }
      return mapDataRow(asRow<DataRow>(this.db.prepare('SELECT * FROM database_rows WHERE id = ?').get(id)));
    });
  }

  reorderDatabaseRows(databaseId: string, orderedRowIds: string[]): void {
    if (!Array.isArray(orderedRowIds)) {
      throw new VaultError('validation', 'Ordered row ids must be an array.');
    }
    this.transaction(() => {
      const db = this.db.prepare('SELECT id FROM databases WHERE id = ?').get(databaseId);
      if (!db) throw new VaultError('not_found', `Database ${databaseId} was not found.`);
      const existing = this.db.prepare(
        'SELECT id FROM database_rows WHERE database_id = ? ORDER BY position, created_at',
      ).all(databaseId).map((row) => asRow<{ id: string }>(row).id);
      const existingSet = new Set(existing);
      const seen = new Set<string>();
      const finalOrder: string[] = [];
      for (const id of orderedRowIds) {
        if (typeof id === 'string' && existingSet.has(id) && !seen.has(id)) {
          seen.add(id);
          finalOrder.push(id);
        }
      }
      for (const id of existing) {
        if (!seen.has(id)) finalOrder.push(id);
      }
      const now = Date.now();
      const stmt = this.db.prepare('UPDATE database_rows SET position = ?, updated_at = ? WHERE id = ? AND database_id = ?');
      finalOrder.forEach((rowId, index) => {
        stmt.run(index, now, rowId, databaseId);
      });
    });
  }

  deleteDatabaseRow(id: string): void {
    this.transaction(() => {
      const row = asRow<DataRow | undefined>(this.db.prepare('SELECT * FROM database_rows WHERE id = ?').get(id));
      if (!row) throw new VaultError('not_found', `Database row ${id} was not found.`);
      if (row.page_id) {
        const nestedRow = this.db.prepare(`
          WITH RECURSIVE subtree(id) AS (
            SELECT ?1
            UNION ALL
            SELECT p.id FROM pages p JOIN subtree s ON p.parent_id = s.id
          )
          SELECT 1 FROM database_rows WHERE page_id IN (SELECT id FROM subtree) AND id != ?2 LIMIT 1
        `).get(row.page_id, row.id);
        if (nestedRow) throw new VaultError('validation', 'Move linked database rows out of this page before deleting it.');
        const now = Date.now();
        this.db.prepare(`
          WITH RECURSIVE subtree(id) AS (
            SELECT ?1
            UNION ALL
            SELECT p.id FROM pages p JOIN subtree s ON p.parent_id = s.id
          )
          UPDATE pages SET trashed_at = ?2, updated_at = ?2
          WHERE id IN (SELECT id FROM subtree) AND trashed_at IS NULL
        `).run(row.page_id, now);
      }
      this.db.prepare('DELETE FROM database_rows WHERE id = ?').run(id);
    });
  }

  listComments(pageId: string): PageComment[] {
    this.pageRow(pageId);
    return this.db.prepare('SELECT * FROM comments WHERE page_id = ? ORDER BY created_at, rowid')
      .all(pageId).map((row) => mapComment(asRow<CommentRow>(row)));
  }

  addComment(pageId: string, content: string, parentId: string | null = null, anchor: PageComment['anchor'] | null = null): PageComment {
    const normalized = commentContent(content);
    const now = Date.now();
    const id = randomUUID();
    return this.transaction(() => {
      this.pageRow(pageId);
      if (parentId) {
        const parent = asRow<CommentRow | undefined>(this.db.prepare('SELECT * FROM comments WHERE id = ?').get(parentId));
        if (!parent || parent.page_id !== pageId || parent.parent_id !== null) {
          throw new VaultError('validation', 'Replies must belong to a top-level comment on this page.');
        }
      }
      const anchorJson = anchor && typeof anchor.blockId === 'string' && anchor.blockId && typeof anchor.text === 'string' && anchor.text
        ? JSON.stringify({ blockId: anchor.blockId.slice(0, 200), text: anchor.text.slice(0, 2000) })
        : null;
      this.db.prepare('INSERT INTO comments (id, page_id, parent_id, content, resolved, reactions, anchor_json, created_at, updated_at) VALUES (?, ?, ?, ?, 0, NULL, ?, ?, ?)')
        .run(id, pageId, parentId, normalized, anchorJson, now, now);
      return mapComment(asRow<CommentRow>(this.db.prepare('SELECT * FROM comments WHERE id = ?').get(id)));
    });
  }

  getComment(id: string): PageComment {
    const row = this.db.prepare('SELECT * FROM comments WHERE id = ?').get(id);
    if (!row) throw new VaultError('not_found', `Comment ${id} was not found.`);
    return mapComment(asRow<CommentRow>(row));
  }

  updateComment(id: string, content: string): PageComment {
    const normalized = commentContent(content);
    return this.transaction(() => {
      const current = asRow<CommentRow | undefined>(this.db.prepare('SELECT * FROM comments WHERE id = ?').get(id));
      if (!current) throw new VaultError('not_found', `Comment ${id} was not found.`);
      const now = Date.now();
      this.db.prepare('UPDATE comments SET content = ?, updated_at = ? WHERE id = ?').run(normalized, now, id);
      return mapComment(asRow<CommentRow>(this.db.prepare('SELECT * FROM comments WHERE id = ?').get(id)));
    });
  }

  setCommentResolved(id: string, resolved: boolean): PageComment {
    return this.transaction(() => {
      const current = asRow<CommentRow | undefined>(this.db.prepare('SELECT * FROM comments WHERE id = ?').get(id));
      if (!current) throw new VaultError('not_found', `Comment ${id} was not found.`);
      if (current.parent_id !== null) throw new VaultError('validation', 'Only top-level comments can be resolved.');
      this.db.prepare('UPDATE comments SET resolved = ?, updated_at = ? WHERE id = ?').run(resolved ? 1 : 0, Date.now(), id);
      return mapComment(asRow<CommentRow>(this.db.prepare('SELECT * FROM comments WHERE id = ?').get(id)));
    });
  }

  toggleCommentReaction(id: string, emoji: string, user: string): PageComment {
    if (isBlockedEmoji(emoji)) throw new VaultError('validation', 'This emoji is not allowed.');
    return this.transaction(() => {
      const current = this.getComment(id);
      const existing = current.reactions ?? [];
      const found = existing.find((item) => item.emoji === emoji);
      let reactions: NonNullable<PageComment['reactions']>;
      if (found) {
        const users = found.users.includes(user) ? found.users.filter((name) => name !== user) : [...found.users, user];
        reactions = users.length > 0
          ? existing.map((item) => item.emoji === emoji ? { ...item, users } : item)
          : existing.filter((item) => item.emoji !== emoji);
      } else {
        reactions = [...existing, { emoji, users: [user] }];
      }
      const now = Date.now();
      this.db.prepare('UPDATE comments SET reactions = ?, updated_at = ? WHERE id = ?')
        .run(reactions.length > 0 ? JSON.stringify(reactions) : null, now, id);
      return this.getComment(id);
    });
  }

  deleteComment(id: string): void {
    const result = this.db.prepare('DELETE FROM comments WHERE id = ?').run(id);
    if (result.changes !== 1) throw new VaultError('not_found', `Comment ${id} was not found.`);
    this.writeSeq += 1;
  }

  getWorkspaceSnapshot(): WorkspaceSnapshot {
    const pages = this.listPages(true);
    const pageIds = new Set(pages.map((page) => page.id));
    const blocks = this.db.prepare('SELECT * FROM blocks ORDER BY page_id, position, created_at')
      .all()
      .map((row) => mapBlock(asRow<BlockRow>(row)))
      .filter((block) => pageIds.has(block.pageId));
    const databases = this.listDatabases();
    const databaseIds = new Set(databases.map((database) => database.id));
    const databaseRows = this.db.prepare('SELECT * FROM database_rows ORDER BY database_id, position, created_at')
      .all()
      .map((row) => mapDataRow(asRow<DataRow>(row)))
      .filter((row) => databaseIds.has(row.databaseId));
    const comments = this.db.prepare('SELECT * FROM comments ORDER BY created_at').all().map((row) => mapComment(asRow<CommentRow>(row)));
    const assets = this.db.prepare('SELECT * FROM assets WHERE size <= ? ORDER BY created_at')
      .all(MAX_AUTO_SYNC_SIZE)
      .map((row) => this.materializeAssetRecord(asRow<AssetRow>(row)))
      .filter(isCompleteAsset);
    const settings = this.getSetting<Record<string, unknown>>('app-settings', {});
    const home = settings.home as HomeSettings | undefined;
    const customEmoji = Array.isArray(settings.customEmoji) ? settings.customEmoji as WorkspaceSnapshot['customEmoji'] : undefined;
    const coverAlbum = Array.isArray(settings.coverAlbum) ? settings.coverAlbum as WorkspaceSnapshot['coverAlbum'] : undefined;
    const customRingtones = Array.isArray(settings.customRingtones) ? settings.customRingtones as WorkspaceSnapshot['customRingtones'] : undefined;
    const calendarEvents = Array.isArray(settings.calendarEvents) ? settings.calendarEvents as WorkspaceSnapshot['calendarEvents'] : undefined;
    const workspaceSettings = normalizeWorkspaceSettings(settings);
    return {
      pages, blocks, databases, databaseRows, comments, assets,
      ...(home ? { home } : {}),
      ...(customEmoji !== undefined ? { customEmoji } : {}),
      ...(coverAlbum !== undefined ? { coverAlbum } : {}),
      ...(customRingtones !== undefined ? { customRingtones } : {}),
      ...(calendarEvents !== undefined ? { calendarEvents } : {}),
      ...(workspaceSettings ? { workspaceSettings } : {}),
    };
  }

  applyWorkspaceSnapshot(input: WorkspaceSnapshot): void {
    const snapshot = normalizeWorkspaceSnapshot(input);
    for (const asset of snapshot.assets ?? []) assertAssetHash(asset);
    this.transaction(() => {
      const pageIds = new Set(snapshot.pages.map((page) => page.id));
      const databaseIds = new Set(snapshot.databases.map((database) => database.id));
      const upsertPage = this.db.prepare(`
        INSERT INTO pages
        (id, title, title_search, icon, cover, cover_position, parent_id, position, favorite, font_style, small_text, full_width, locked, page_discussions, show_backlinks, layout_json, revision, created_at, updated_at, trashed_at, hidden_in_tree)
        VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          title = excluded.title, title_search = excluded.title_search, icon = excluded.icon,
          cover = excluded.cover, cover_position = excluded.cover_position, position = excluded.position,
          favorite = excluded.favorite, font_style = excluded.font_style, small_text = excluded.small_text,
          full_width = excluded.full_width, locked = excluded.locked,
          page_discussions = excluded.page_discussions, show_backlinks = excluded.show_backlinks,
          layout_json = excluded.layout_json,
          revision = CASE
            WHEN pages.title IS NOT excluded.title
              OR pages.icon IS NOT excluded.icon
              OR pages.cover IS NOT excluded.cover
              OR pages.cover_position IS NOT excluded.cover_position
              OR pages.layout_json IS NOT excluded.layout_json
              OR pages.favorite IS NOT excluded.favorite
              OR pages.locked IS NOT excluded.locked
              OR pages.trashed_at IS NOT excluded.trashed_at
            THEN MAX(pages.revision, excluded.revision) + 1
            ELSE MAX(pages.revision, excluded.revision)
          END,
          created_at = excluded.created_at, updated_at = MAX(pages.updated_at, excluded.updated_at),
          trashed_at = excluded.trashed_at, hidden_in_tree = excluded.hidden_in_tree
      `);
      for (const page of snapshot.pages) {
        upsertPage.run(
          page.id, page.title, normalizeSearch(page.title), page.icon, page.cover, page.coverPosition, page.position,
          page.favorite ? 1 : 0, page.fontStyle, page.smallText ? 1 : 0, page.fullWidth ? 1 : 0, page.locked ? 1 : 0,
          page.pageDiscussions ? 1 : 0, page.showBacklinks ? 1 : 0, JSON.stringify(page.layout),
          page.revision, page.createdAt, page.updatedAt, page.trashedAt, page.hiddenInTree ? 1 : 0,
        );
      }
      const updatePageParent = this.db.prepare('UPDATE pages SET parent_id = ? WHERE id = ?');
      for (const page of snapshot.pages) updatePageParent.run(page.parentId && pageIds.has(page.parentId) ? page.parentId : null, page.id);

      const upsertBlock = this.db.prepare(`
        INSERT INTO blocks (id, page_id, kind, content, content_text, content_search, checked, data_json, position, revision, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          page_id = excluded.page_id, kind = excluded.kind, content = excluded.content, content_text = excluded.content_text,
          content_search = excluded.content_search, checked = excluded.checked, data_json = excluded.data_json,
          position = excluded.position,
          revision = CASE
            WHEN blocks.page_id IS NOT excluded.page_id
              OR blocks.kind IS NOT excluded.kind
              OR blocks.content IS NOT excluded.content
              OR blocks.checked IS NOT excluded.checked
              OR blocks.data_json IS NOT excluded.data_json
            THEN MAX(blocks.revision, excluded.revision) + 1
            ELSE MAX(blocks.revision, excluded.revision)
          END,
          created_at = excluded.created_at, updated_at = MAX(blocks.updated_at, excluded.updated_at)
      `);
      for (const block of snapshot.blocks) {
        const content = sanitizeContent(block.content);
        upsertBlock.run(
          block.id, block.pageId, block.kind, content, htmlToPlainText(content), normalizeSearch(htmlToPlainText(content)),
          block.checked ? 1 : 0, JSON.stringify(normalizeBlockData(block.kind, block.data, false)), block.position,
          block.revision, block.createdAt, block.updatedAt,
        );
      }

      const upsertDatabase = this.db.prepare(`
        INSERT INTO databases (id, name, description, icon, page_id, view_type, view_config_json, position, columns_json, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name, description = excluded.description, icon = excluded.icon, page_id = excluded.page_id,
          view_type = excluded.view_type, view_config_json = excluded.view_config_json, position = excluded.position,
          columns_json = excluded.columns_json, created_at = excluded.created_at, updated_at = MAX(databases.updated_at, excluded.updated_at)
      `);
      for (const database of snapshot.databases) {
        upsertDatabase.run(
          database.id, database.name, database.description, database.icon, database.pageId, database.viewType,
          JSON.stringify(database.viewConfig), database.position, JSON.stringify(normalizeDatabaseColumns(database.columns, false)),
          database.createdAt, database.updatedAt,
        );
      }

      const upsertRow = this.db.prepare(`
        INSERT INTO database_rows (id, database_id, page_id, cells_json, cover, icon, position, revision, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          database_id = excluded.database_id, page_id = excluded.page_id, cells_json = excluded.cells_json,
          cover = excluded.cover, icon = excluded.icon, position = excluded.position,
          revision = CASE
            WHEN database_rows.cells_json IS NOT excluded.cells_json
              OR database_rows.cover IS NOT excluded.cover
              OR database_rows.icon IS NOT excluded.icon
            THEN MAX(database_rows.revision, excluded.revision) + 1
            ELSE MAX(database_rows.revision, excluded.revision)
          END,
          created_at = excluded.created_at,
          updated_at = MAX(database_rows.updated_at, excluded.updated_at)
      `);
      for (const row of snapshot.databaseRows) {
        upsertRow.run(row.id, row.databaseId, row.pageId, JSON.stringify(row.cells), row.cover, row.icon, row.position, row.revision, row.createdAt, row.updatedAt);
      }

      const upsertComment = this.db.prepare(`
        INSERT INTO comments (id, page_id, parent_id, content, resolved, reactions, anchor_json, created_at, updated_at)
        VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          page_id = excluded.page_id, content = excluded.content, resolved = excluded.resolved,
          reactions = excluded.reactions, anchor_json = excluded.anchor_json,
          created_at = excluded.created_at, updated_at = MAX(comments.updated_at, excluded.updated_at)
      `);
      for (const comment of snapshot.comments) {
        const reactionsJson = comment.reactions && comment.reactions.length > 0 ? JSON.stringify(comment.reactions) : null;
        const anchorJson = comment.anchor ? JSON.stringify(comment.anchor) : null;
        upsertComment.run(comment.id, comment.pageId, sanitizeContent(comment.content), comment.resolved ? 1 : 0, reactionsJson, anchorJson, comment.createdAt, comment.updatedAt);
      }
      const commentIds = new Set(snapshot.comments.map((comment) => comment.id));
      const updateCommentParent = this.db.prepare('UPDATE comments SET parent_id = ? WHERE id = ?');
      for (const comment of snapshot.comments) updateCommentParent.run(comment.parentId && commentIds.has(comment.parentId) ? comment.parentId : null, comment.id);

      const upsertAsset = this.db.prepare(`
        INSERT INTO assets (id, mime, size, chunks_json, created_at)
        VALUES (?, ?, ?, '[]', ?)
        ON CONFLICT(id) DO UPDATE SET
          mime = excluded.mime, size = excluded.size, chunks_json = '[]'
      `);
      const deleteChunks = this.db.prepare('DELETE FROM asset_chunks WHERE asset_id = ?');
      const insertChunk = this.db.prepare(`
        INSERT INTO asset_chunks (asset_id, chunk_index, data) VALUES (?, ?, ?)
        ON CONFLICT(asset_id, chunk_index) DO UPDATE SET data = excluded.data
      `);
      for (const asset of snapshot.assets ?? []) {
        upsertAsset.run(asset.id, asset.mime, asset.size, Date.now());
        deleteChunks.run(asset.id);
        asset.chunks.forEach((chunk, index) => {
          insertChunk.run(asset.id, index, Buffer.from(chunk, 'base64'));
        });
      }

      const deleteMissing = (table: 'comments' | 'database_rows' | 'databases' | 'blocks' | 'pages', ids: Set<string>): void => {
        const existing = this.db.prepare(`SELECT id FROM ${table}`).all().map((row) => asRow<{ id: string }>(row).id);
        const statement = this.db.prepare(`DELETE FROM ${table} WHERE id = ?`);
        for (const id of existing) if (!ids.has(id)) statement.run(id);
      };
      deleteMissing('comments', commentIds);
      // Only garbage-collect synced-tier assets; preserve local oversized attachments (> MAX_AUTO_SYNC_SIZE).
      const syncedAssetIds = new Set((snapshot.assets ?? []).map((asset) => asset.id));
      const existingAssets = this.db.prepare('SELECT id, size FROM assets').all()
        .map((row) => asRow<{ id: string; size: number }>(row));
      const deleteAssetStmt = this.db.prepare('DELETE FROM assets WHERE id = ?');
      for (const row of existingAssets) {
        if (row.size <= MAX_AUTO_SYNC_SIZE && !syncedAssetIds.has(row.id)) deleteAssetStmt.run(row.id);
      }
      deleteMissing('database_rows', new Set(snapshot.databaseRows.map((row) => row.id)));
      deleteMissing('databases', databaseIds);
      deleteMissing('blocks', new Set(snapshot.blocks.map((block) => block.id)));
      deleteMissing('pages', pageIds);
      if (
        snapshot.home
        || snapshot.customEmoji !== undefined
        || snapshot.coverAlbum !== undefined
        || snapshot.customRingtones !== undefined
        || snapshot.calendarEvents !== undefined
        || snapshot.workspaceSettings
      ) {
        const current = this.getSetting<Record<string, unknown>>('app-settings', {});
        this.setSetting('app-settings', {
          ...current,
          ...(snapshot.workspaceSettings ?? {}),
          ...(snapshot.home ? { home: snapshot.home } : {}),
          ...(snapshot.customEmoji !== undefined ? { customEmoji: snapshot.customEmoji } : {}),
          ...(snapshot.coverAlbum !== undefined ? { coverAlbum: snapshot.coverAlbum } : {}),
          ...(snapshot.customRingtones !== undefined ? { customRingtones: snapshot.customRingtones } : {}),
          ...(snapshot.calendarEvents !== undefined ? { calendarEvents: snapshot.calendarEvents } : {}),
        });
      }
      this.setAppMeta('p2p_last_applied', String(Date.now()));
    });
  }

  private materializeAssetRecord(row: AssetRow): { id: string; mime: string; size: number; chunks: string[] } {
    const binRows = this.db.prepare('SELECT chunk_index, data FROM asset_chunks WHERE asset_id = ? ORDER BY chunk_index')
      .all(row.id)
      .map((entry) => asRow<{ chunk_index: number; data: Uint8Array }>(entry));
    if (binRows.length > 0) {
      const chunks: string[] = [];
      for (const entry of binRows) {
        while (chunks.length <= entry.chunk_index) chunks.push('');
        chunks[entry.chunk_index] = Buffer.from(entry.data).toString('base64');
      }
      return { id: row.id, mime: row.mime, size: row.size, chunks };
    }
    return { id: row.id, mime: row.mime, size: row.size, chunks: JSON.parse(row.chunks_json) as string[] };
  }

  putAssetChunk(input: { id: string; mime: string; size: number; index: number; chunk: string | Uint8Array }): void {
    if (!/^[a-f0-9]{64}$/.test(input.id)) throw new VaultError('validation', 'The asset ID is invalid.');
    if (!/^[a-z0-9][a-z0-9.+-]+\/[a-z0-9][a-z0-9.+-]*$/i.test(input.mime)) throw new VaultError('validation', 'The asset MIME type is invalid.');
    if (!Number.isSafeInteger(input.size) || input.size < 0 || input.size > MAX_ATTACHMENT_SIZE) {
      throw new VaultError('validation', `Assets must be ${Math.round(MAX_ATTACHMENT_SIZE / (1024 * 1024))} MB or smaller.`);
    }
    if (!Number.isSafeInteger(input.index) || input.index < 0 || input.index >= MAX_ATTACHMENT_CHUNKS) {
      throw new VaultError('validation', 'The asset chunk index is invalid.');
    }
    let binary: Buffer;
    if (input.chunk instanceof Uint8Array) {
      if (input.chunk.byteLength > ASSET_CHUNK_BYTES || (input.chunk.byteLength === 0 && input.size !== 0)) {
        throw new VaultError('validation', 'The asset chunk is invalid.');
      }
      binary = Buffer.from(input.chunk);
    } else if (typeof input.chunk === 'string') {
      if (input.chunk.length > ASSET_CHUNK_BASE64_MAX || !/^[A-Za-z0-9+/]*={0,2}$/.test(input.chunk) || (!input.chunk && input.size !== 0)) {
        throw new VaultError('validation', 'The asset chunk is invalid.');
      }
      binary = Buffer.from(input.chunk, 'base64');
    } else {
      throw new VaultError('validation', 'The asset chunk is invalid.');
    }
    this.transaction(() => {
      const existing = this.db.prepare('SELECT * FROM assets WHERE id = ?').get(input.id) as AssetRow | undefined;
      if (existing && (existing.mime !== input.mime || existing.size !== input.size)) {
        throw new VaultError('validation', 'The asset metadata does not match the existing upload.');
      }
      if (!existing) {
        this.db.prepare(`
          INSERT INTO assets (id, mime, size, chunks_json, created_at) VALUES (?, ?, ?, '[]', ?)
        `).run(input.id, input.mime, input.size, Date.now());
      } else if (existing.chunks_json !== '[]') {
        // Transparently promote legacy v12 Base64 chunks into binary BLOB rows on first update.
        const legacy = JSON.parse(existing.chunks_json) as string[];
        const migrateStmt = this.db.prepare(`
          INSERT OR IGNORE INTO asset_chunks (asset_id, chunk_index, data) VALUES (?, ?, ?)
        `);
        legacy.forEach((b64, idx) => {
          if (b64 || existing.size === 0) migrateStmt.run(input.id, idx, Buffer.from(b64, 'base64'));
        });
        this.db.prepare("UPDATE assets SET chunks_json = '[]' WHERE id = ?").run(input.id);
      }
      this.db.prepare(`
        INSERT INTO asset_chunks (asset_id, chunk_index, data) VALUES (?, ?, ?)
        ON CONFLICT(asset_id, chunk_index) DO UPDATE SET data = excluded.data
      `).run(input.id, input.index, binary);
    });
  }

  getAsset(id: string): { id: string; mime: string; size: number; chunks: string[] } | null {
    if (!/^[a-f0-9]{64}$/.test(id)) throw new VaultError('validation', 'The asset ID is invalid.');
    const row = this.db.prepare('SELECT * FROM assets WHERE id = ?').get(id) as AssetRow | undefined;
    return row ? this.materializeAssetRecord(row) : null;
  }

  getAssetBinary(id: string): { id: string; mime: string; size: number; bytes: Buffer } | null {
    if (!/^[a-f0-9]{64}$/.test(id)) throw new VaultError('validation', 'The asset ID is invalid.');
    const row = this.db.prepare('SELECT * FROM assets WHERE id = ?').get(id) as AssetRow | undefined;
    if (!row) return null;
    if (row.size === 0) {
      const empty = Buffer.alloc(0);
      assertBinaryAssetHash(row.id, 0, empty);
      return { id: row.id, mime: row.mime, size: 0, bytes: empty };
    }
    const binRows = this.db.prepare('SELECT chunk_index, data FROM asset_chunks WHERE asset_id = ? ORDER BY chunk_index')
      .all(row.id)
      .map((entry) => asRow<{ chunk_index: number; data: Uint8Array }>(entry));
    let bytes: Buffer;
    if (binRows.length > 0) {
      for (let i = 0; i < binRows.length; i += 1) {
        if (binRows[i]!.chunk_index !== i) throw new VaultError('not_found', 'The asset is still transferring.');
      }
      bytes = Buffer.concat(binRows.map((entry) => Buffer.from(entry.data)));
    } else {
      const legacy = JSON.parse(row.chunks_json) as string[];
      if (legacy.some((chunk) => !chunk)) throw new VaultError('not_found', 'The asset is still transferring.');
      bytes = Buffer.concat(legacy.map((chunk) => Buffer.from(chunk, 'base64')));
    }
    if (bytes.byteLength < row.size) throw new VaultError('not_found', 'The asset is still transferring.');
    assertBinaryAssetHash(row.id, row.size, bytes);
    return { id: row.id, mime: row.mime, size: row.size, bytes };
  }

  resolveAsset(id: string): string {
    const binary = this.getAssetBinary(id);
    if (!binary) throw new VaultError('not_found', 'The asset is not available on this device yet.');
    if (binary.size === 0) return `data:${binary.mime};base64,`;
    return `data:${binary.mime};base64,${binary.bytes.toString('base64')}`;
  }

  deleteAsset(id: string): void {
    if (!/^[a-f0-9]{64}$/.test(id)) throw new VaultError('validation', 'The asset ID is invalid.');
    this.db.prepare('DELETE FROM assets WHERE id = ?').run(id);
    this.writeSeq += 1;
  }

  /** List metadata for ALL stored assets (including > 16 MB local-only attachments) for full backups. */
  listAssetMetadata(): AssetSummary[] {
    return this.db.prepare('SELECT id, mime, size FROM assets ORDER BY created_at')
      .all()
      .map((row) => asRow<AssetSummary>(row));
  }

  getSyncState(roomId: string): Uint8Array | null {
    if (!/^[A-Za-z0-9_-]{22}$/.test(roomId)) throw new VaultError('validation', 'The sync room ID is invalid.');
    const row = this.db.prepare('SELECT state FROM sync_docs WHERE room_id = ?').get(roomId);
    return row ? new Uint8Array(asRow<{ state: Uint8Array }>(row).state) : null;
  }

  setSyncState(roomId: string, state: Uint8Array): void {
    if (!/^[A-Za-z0-9_-]{22}$/.test(roomId)) throw new VaultError('validation', 'The sync room ID is invalid.');
    if (!(state instanceof Uint8Array) || state.byteLength === 0 || state.byteLength > 64 * 1024 * 1024) {
      throw new VaultError('validation', 'The sync document state is invalid.');
    }
    this.db.prepare(`
      INSERT INTO sync_docs (room_id, state, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(room_id) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at
    `).run(roomId, Buffer.from(state), Date.now());
  }

  isP2PInitialized(roomId: string): boolean {
    if (!/^[A-Za-z0-9_-]{22}$/.test(roomId)) throw new VaultError('validation', 'The sync room ID is invalid.');
    return this.getAppMeta(`p2p_initialized_${roomId}`) === '1';
  }

  markP2PInitialized(roomId: string): void {
    if (!/^[A-Za-z0-9_-]{22}$/.test(roomId)) throw new VaultError('validation', 'The sync room ID is invalid.');
    this.setAppMeta(`p2p_initialized_${roomId}`, '1');
  }

  getAppMeta(key: string): string | null {
    return readAppMeta(this.db, key);
  }

  setAppMeta(key: string, value: string): void {
    writeAppMeta(this.db, key, value);
  }

  getSetting<T>(key: string, fallback: T): T {
    return readSetting(this.db, key, fallback);
  }

  setSetting<T>(key: string, value: T): void {
    writeSetting(this.db, key, value);
    this.writeSeq += 1;
  }

  mergeSetting<T>(key: string, patch: Partial<T>, fallback: T): T {
    return mergeSettingValues({ db: this.db, transaction: (operation) => this.transaction(operation) }, key, patch, fallback);
  }

  /** Cheap O(1) SQLite PRAGMA data_version check (detects external MCP/process writes without COUNT(*) scans). */
  getChangeVersion(): number {
    return asRow<{ data_version: number }>(this.db.prepare('PRAGMA data_version').get()).data_version;
  }

  /** Cheap O(1) composite token combining external PRAGMA data_version and in-process writes for idle P2P sync skips. */
  getSyncToken(): string {
    return `${this.getChangeVersion()}:${this.writeSeq}`;
  }

  status(): VaultStatus {
    return readVaultStatus(this.db, this.dataDir);
  }

  backup(): string {
    const dir = join(this.dataDir, 'backups');
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const stamp = new Date().toISOString().replaceAll(/[:.]/g, '-');
    const path = join(dir, `al-dafter-${stamp}-${randomUUID().slice(0, 8)}.sqlite`);
    return this.backupTo(path);
  }

  /** Creates a clean, self-contained WAL-free SQLite copy at an explicit destination path. */
  backupTo(targetFilePath: string): string {
    if (!targetFilePath || targetFilePath.includes('\0')) {
      throw new VaultError('validation', 'Backup destination path is invalid.');
    }
    mkdirSync(dirname(targetFilePath), { recursive: true, mode: 0o700 });
    if (existsSync(targetFilePath)) rmSync(targetFilePath, { force: true });
    this.db.exec(`VACUUM INTO '${targetFilePath.replaceAll("'", "''")}'`);
    return targetFilePath;
  }

  listBackups(): BackupEntry[] {
    const dir = join(this.dataDir, 'backups');
    if (!existsSync(dir)) return [];
    const entries: BackupEntry[] = [];
    for (const name of readdirSync(dir)) {
      if (!name.toLowerCase().endsWith('.sqlite') && !name.toLowerCase().endsWith('.db')) continue;
      const fullPath = join(dir, name);
      try {
        const stats = statSync(fullPath);
        if (!stats.isFile()) continue;
        entries.push({
          id: name,
          label: name,
          path: fullPath,
          createdAt: Math.round(stats.mtimeMs),
          size: stats.size,
          kind: 'sqlite',
        });
      } catch {
        // Skip unreadable or racing files.
      }
    }
    return entries.sort((a, b) => b.createdAt - a.createdAt);
  }

  /** Verify a SQLite backup file is intact and uses a supported AL-Dafter schema before restoring it. */
  static validateBackupFile(filePath: string): void {
    if (!existsSync(filePath) || !statSync(filePath).isFile()) {
      throw new VaultError('validation', `Backup file "${basename(filePath)}" was not found.`);
    }
    let testDb: DatabaseSync | null = null;
    try {
      testDb = new DatabaseSync(filePath, { readOnly: true });
      const check = asRow<{ integrity_check: string }>(testDb.prepare('PRAGMA integrity_check').get());
      if (check.integrity_check !== 'ok') {
        throw new VaultError('validation', 'This backup file failed the SQLite integrity check.');
      }
      const tables = new Set(
        testDb.prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
          .all()
          .map((row) => asRow<{ name: string }>(row).name),
      );
      if (!tables.has('pages') || !tables.has('blocks') || !tables.has('app_meta')) {
        throw new VaultError('validation', 'This file is not a valid AL-Dafter vault backup.');
      }
      const versionRow = asRow<{ user_version: number }>(testDb.prepare('PRAGMA user_version').get());
      const version = versionRow.user_version;
      if (!Number.isInteger(version) || version < 1 || version > SCHEMA_VERSION) {
        throw new VaultError('validation', `This backup uses schema version ${version || 'unknown'}, which is not supported by this version of AL-Dafter.`);
      }
    } catch (error) {
      if (error instanceof VaultError) throw error;
      throw new VaultError('validation', `Could not read backup file: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      try { testDb?.close(); } catch { /* ignore */ }
    }
  }

  integrityCheck(): string {
    const row = asRow<{ integrity_check: string }>(this.db.prepare('PRAGMA integrity_check').get());
    return row.integrity_check;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.db.close();
  }
}
