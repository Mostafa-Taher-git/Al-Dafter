import type { DatabaseSync } from 'node:sqlite';
import type { CellValue, DatabaseColumn, PageRecord } from '../types.js';
import { asRow, DataRow, rowTitle, VaultError } from './vault-helpers.js';
import { SCHEMA_VERSION } from './vault-helpers.js';

/** Structural host for migration (the Vault class supplies these). */
export interface VaultMigrationHost {
  db: DatabaseSync;
  transaction: <T>(operation: () => T) => T;
  createPageInside: (input: {
    title: string;
    icon?: string;
    cover?: string | null;
    coverPosition?: string | null;
    parentId?: string | null;
    hiddenInTree?: boolean;
  }) => PageRecord;
  seedWorkspace: () => void;
}

  export function runVaultMigration(vault: VaultMigrationHost): void {
    const version = asRow<{ user_version: number }>(vault.db.prepare('PRAGMA user_version').get());
    if (version.user_version === SCHEMA_VERSION) return;
    if (version.user_version > SCHEMA_VERSION) {
      throw new VaultError('validation', `This vault uses schema v${version.user_version}; AL-Dafter supports v${SCHEMA_VERSION}.`);
    }

    const migration = vault.transaction(() => {
      const currentVersion = asRow<{ user_version: number }>(vault.db.prepare('PRAGMA user_version').get()).user_version;
      if (currentVersion === SCHEMA_VERSION) return { fresh: false };
      if (currentVersion > SCHEMA_VERSION) {
        throw new VaultError('validation', `This vault uses schema v${currentVersion}; AL-Dafter supports v${SCHEMA_VERSION}.`);
      }

      vault.db.exec(`
        CREATE TABLE IF NOT EXISTS pages (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          title_search TEXT NOT NULL,
          icon TEXT NOT NULL DEFAULT 'file-text',
          cover TEXT,
          cover_position TEXT,
          parent_id TEXT REFERENCES pages(id) ON DELETE SET NULL,
          position INTEGER NOT NULL,
          favorite INTEGER NOT NULL DEFAULT 0,
          font_style TEXT NOT NULL DEFAULT 'default',
          small_text INTEGER NOT NULL DEFAULT 0,
          full_width INTEGER NOT NULL DEFAULT 0,
          locked INTEGER NOT NULL DEFAULT 0,
          page_discussions INTEGER NOT NULL DEFAULT 1,
          show_backlinks INTEGER NOT NULL DEFAULT 1,
          layout_json TEXT NOT NULL DEFAULT '{}',
          revision INTEGER NOT NULL DEFAULT 1,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          trashed_at INTEGER,
          hidden_in_tree INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS idx_pages_parent ON pages(parent_id, position);
        CREATE INDEX IF NOT EXISTS idx_pages_trash ON pages(trashed_at);

        CREATE TABLE IF NOT EXISTS blocks (
          id TEXT PRIMARY KEY,
          page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
          kind TEXT NOT NULL,
          content TEXT NOT NULL DEFAULT '',
          content_text TEXT NOT NULL DEFAULT '',
          content_search TEXT NOT NULL DEFAULT '',
          checked INTEGER NOT NULL DEFAULT 0,
          data_json TEXT NOT NULL DEFAULT '{}',
          position INTEGER NOT NULL,
          revision INTEGER NOT NULL DEFAULT 1,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_blocks_page ON blocks(page_id, position);

        CREATE TABLE IF NOT EXISTS databases (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          icon TEXT NOT NULL DEFAULT 'table-2',
          page_id TEXT,
          view_type TEXT NOT NULL DEFAULT 'table',
          view_config_json TEXT NOT NULL DEFAULT '{}',
          position INTEGER NOT NULL,
          columns_json TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS database_rows (
          id TEXT PRIMARY KEY,
          database_id TEXT NOT NULL REFERENCES databases(id) ON DELETE CASCADE,
          page_id TEXT REFERENCES pages(id) ON DELETE SET NULL,
          cells_json TEXT NOT NULL,
          cover TEXT,
          icon TEXT,
          position INTEGER NOT NULL,
          revision INTEGER NOT NULL DEFAULT 1,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_database_rows_order ON database_rows(database_id, position);

        CREATE TABLE IF NOT EXISTS comments (
          id TEXT PRIMARY KEY,
          page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
          parent_id TEXT REFERENCES comments(id) ON DELETE CASCADE,
          content TEXT NOT NULL,
          resolved INTEGER NOT NULL DEFAULT 0,
          reactions TEXT,
          anchor_json TEXT,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_comments_page ON comments(page_id, created_at);

        CREATE TABLE IF NOT EXISTS app_meta (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS settings (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS sync_docs (
          room_id TEXT PRIMARY KEY,
          state BLOB NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS assets (
          id TEXT PRIMARY KEY,
          mime TEXT NOT NULL,
          size INTEGER NOT NULL,
          chunks_json TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS asset_chunks (
          asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
          chunk_index INTEGER NOT NULL,
          data BLOB NOT NULL,
          PRIMARY KEY (asset_id, chunk_index)
        );
      `);

      addColumnIfMissing(vault.db, 'pages', 'cover', 'TEXT');
      addColumnIfMissing(vault.db, 'pages', 'cover_position', 'TEXT');
      addColumnIfMissing(vault.db, 'pages', 'hidden_in_tree', 'INTEGER NOT NULL DEFAULT 0');
      addColumnIfMissing(vault.db, 'pages', 'font_style', "TEXT NOT NULL DEFAULT 'default'");
      addColumnIfMissing(vault.db, 'pages', 'small_text', 'INTEGER NOT NULL DEFAULT 0');
      addColumnIfMissing(vault.db, 'pages', 'full_width', 'INTEGER NOT NULL DEFAULT 0');
      addColumnIfMissing(vault.db, 'pages', 'locked', 'INTEGER NOT NULL DEFAULT 0');
      addColumnIfMissing(vault.db, 'pages', 'page_discussions', 'INTEGER NOT NULL DEFAULT 1');
      addColumnIfMissing(vault.db, 'pages', 'show_backlinks', 'INTEGER NOT NULL DEFAULT 1');
      addColumnIfMissing(vault.db, 'pages', 'layout_json', "TEXT NOT NULL DEFAULT '{}'");
      addColumnIfMissing(vault.db, 'databases', 'page_id', 'TEXT');
      addColumnIfMissing(vault.db, 'databases', 'view_type', "TEXT NOT NULL DEFAULT 'table'");
      addColumnIfMissing(vault.db, 'databases', 'view_config_json', "TEXT NOT NULL DEFAULT '{}'");
      addColumnIfMissing(vault.db, 'database_rows', 'cover', 'TEXT');
      addColumnIfMissing(vault.db, 'database_rows', 'icon', 'TEXT');
      addColumnIfMissing(vault.db, 'database_rows', 'page_id', 'TEXT');
      addColumnIfMissing(vault.db, 'blocks', 'data_json', "TEXT NOT NULL DEFAULT '{}'");
      addColumnIfMissing(vault.db, 'comments', 'parent_id', 'TEXT REFERENCES comments(id) ON DELETE CASCADE');
      addColumnIfMissing(vault.db, 'comments', 'resolved', 'INTEGER NOT NULL DEFAULT 0');
      addColumnIfMissing(vault.db, 'comments', 'reactions', 'TEXT');
      addColumnIfMissing(vault.db, 'comments', 'anchor_json', 'TEXT');
      vault.db.exec('CREATE INDEX IF NOT EXISTS idx_databases_page ON databases(page_id)');
      vault.db.exec('CREATE INDEX IF NOT EXISTS idx_database_rows_page ON database_rows(page_id)');
      backfillRowPages(vault);
      vault.db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
      return { fresh: currentVersion === 0 };
    });

    const count = asRow<{ count: number }>(vault.db.prepare('SELECT COUNT(*) AS count FROM pages').get());
    if (migration.fresh && count.count === 0) vault.seedWorkspace();
  }

  function addColumnIfMissing(
  db: DatabaseSync,
  table: 'pages' | 'databases' | 'database_rows' | 'blocks' | 'comments',
  column: string,
  definition: string,
): void {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all();
    if (columns.some((item) => asRow<{ name: string }>(item).name === column)) return;
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }

  function backfillRowPages(vault: VaultMigrationHost): void {
    const rows = vault.db.prepare(`
      SELECT dr.*, d.page_id AS database_page_id, d.columns_json AS database_columns_json
      FROM database_rows dr JOIN databases d ON d.id = dr.database_id
      WHERE dr.page_id IS NULL
    `).all();
    for (const value of rows) {
      const row = asRow<DataRow & { database_page_id: string | null; database_columns_json: string }>(value);
      const cells = JSON.parse(row.cells_json) as Record<string, CellValue>;
      const columns = JSON.parse(row.database_columns_json) as DatabaseColumn[];
      const title = rowTitle(columns, cells);
      const page = vault.createPageInside({
        title,
        icon: row.icon ?? '📄',
        cover: row.cover,
        parentId: row.database_page_id,
        hiddenInTree: true,
      });
      vault.db.prepare('UPDATE database_rows SET page_id = ? WHERE id = ?').run(page.id, row.id);
    }
  }

