import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { Vault, VaultError } from '../src/shared/data/vault.js';

const dirs: string[] = [];
const vaults: Vault[] = [];
const REFERENCE_TITLES = [
  'New page', 'The Timeline', 'Programming',
  'Studue Web', 'Flutter', 'Testing Track', 'Projects', 'Work',
  'Learning notes', 'Graphic Design', 'Notes & drafts',
  'Simple budget', 'Ideas',
];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'al-dafter-test-'));
  dirs.push(dir);
  return dir;
}

function openVault(dir = tempDir()): Vault {
  const vault = Vault.open(dir);
  vaults.push(vault);
  return vault;
}

function inspect(vault: Vault, sql: string): Array<Record<string, unknown>> {
  const db = new DatabaseSync(vault.path);
  try {
    return db.prepare(sql).all() as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

function columnNames(vault: Vault, table: string): string[] {
  return inspect(vault, `PRAGMA table_info(${table})`).map((column) => String(column.name));
}

function createV1Vault(
  dir: string,
  options: { populate?: boolean; partiallyMigrated?: boolean } = {},
): void {
  const { populate = true, partiallyMigrated = false } = options;
  const db = new DatabaseSync(join(dir, 'al-dafter.sqlite'));
  try {
    db.exec('PRAGMA foreign_keys = ON');
    db.exec(`
      CREATE TABLE pages (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        title_search TEXT NOT NULL,
        icon TEXT NOT NULL DEFAULT 'file-text',
        parent_id TEXT REFERENCES pages(id) ON DELETE SET NULL,
        position INTEGER NOT NULL,
        favorite INTEGER NOT NULL DEFAULT 0,
        revision INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        trashed_at INTEGER
      );
      CREATE TABLE blocks (
        id TEXT PRIMARY KEY,
        page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        content TEXT NOT NULL DEFAULT '',
        content_text TEXT NOT NULL DEFAULT '',
        content_search TEXT NOT NULL DEFAULT '',
        checked INTEGER NOT NULL DEFAULT 0,
        position INTEGER NOT NULL,
        revision INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE databases (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        icon TEXT NOT NULL DEFAULT 'table-2',
        position INTEGER NOT NULL,
        columns_json TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE database_rows (
        id TEXT PRIMARY KEY,
        database_id TEXT NOT NULL REFERENCES databases(id) ON DELETE CASCADE,
        cells_json TEXT NOT NULL,
        position INTEGER NOT NULL,
        revision INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);

    if (populate) {
      const now = 1_700_000_000_000;
      db.prepare(
        `INSERT INTO pages
         (id, title, title_search, icon, position, favorite, revision, created_at, updated_at)
         VALUES (?, ?, ?, ?, 0, 0, 3, ?, ?)`,
      ).run('legacy-page', 'Legacy page', 'legacy page', '📓', now, now);
      db.prepare(
        `INSERT INTO blocks
         (id, page_id, kind, content, content_text, content_search, checked, position, revision, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, 0, 1, ?, ?)`,
      ).run('legacy-block', 'legacy-page', 'paragraph', '<p>Keep this</p>', 'Keep this', 'keep this', now, now);
      db.prepare(
        `INSERT INTO databases (id, name, description, icon, position, columns_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, 0, ?, ?, ?)`,
      ).run('legacy-db', 'Legacy database', 'Existing data', 'table-2', JSON.stringify([{ id: 'title', name: 'Title', type: 'text' }]), now, now);
      db.prepare(
        `INSERT INTO database_rows (id, database_id, cells_json, position, revision, created_at, updated_at)
         VALUES (?, ?, ?, 0, 2, ?, ?)`,
      ).run('legacy-row', 'legacy-db', JSON.stringify({ title: 'Existing row' }), now, now);
      db.prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)')
        .run('language', JSON.stringify('en'), now);
    }

    if (partiallyMigrated) {
      db.exec('ALTER TABLE pages ADD COLUMN cover TEXT');
      db.exec('ALTER TABLE databases ADD COLUMN page_id TEXT');
      db.exec('ALTER TABLE database_rows ADD COLUMN icon TEXT');
      db.prepare('UPDATE pages SET cover = ? WHERE id = ?').run('/covers/legacy.jpg', 'legacy-page');
      db.prepare('UPDATE databases SET page_id = ? WHERE id = ?').run('legacy-page', 'legacy-db');
      db.prepare('UPDATE database_rows SET icon = ? WHERE id = ?').run('🗂️', 'legacy-row');
    }
    db.exec('PRAGMA user_version = 1');
  } finally {
    db.close();
  }
}

afterEach(() => {
  for (const vault of vaults.splice(0)) vault.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('Vault', () => {
  it('uses the new database identity without touching the rejected build vault', () => {
    const dir = tempDir();
    const legacyPath = join(dir, 'al-dafter-v2.sqlite');
    writeFileSync(legacyPath, 'legacy vault must remain untouched');
    const vault = openVault(dir);
    expect(basename(vault.path)).toBe('al-dafter.sqlite');
    expect(readFileSync(legacyPath, 'utf8')).toBe('legacy vault must remain untouched');
  });

  it('migrates an existing legacy al-dafter-notion.sqlite vault to al-dafter.sqlite without losing data', () => {
    const dir = tempDir();
    const seeded = openVault(dir);
    const created = seeded.createPage({ title: 'Migrated Legacy Note' });
    seeded.insertBlocks(created.page.id, [{ kind: 'paragraph', content: '<p>Preserved across filename rename</p>' }]);
    seeded.close();

    // Simulate a pre-v0.23.0 installation whose vault file is still named al-dafter-notion.sqlite
    const modernPath = join(dir, 'al-dafter.sqlite');
    const legacyPath = join(dir, 'al-dafter-notion.sqlite');
    renameSync(modernPath, legacyPath);
    for (const sidecar of ['-wal', '-shm']) {
      if (existsSync(`${modernPath}${sidecar}`)) renameSync(`${modernPath}${sidecar}`, `${legacyPath}${sidecar}`);
    }

    const reopened = openVault(dir);
    expect(basename(reopened.path)).toBe('al-dafter.sqlite');
    expect(existsSync(modernPath)).toBe(true);
    expect(existsSync(legacyPath)).toBe(false);
    expect(reopened.getPage(created.page.id).page.title).toBe('Migrated Legacy Note');
    expect(reopened.getPage(created.page.id).blocks.some((b) => b.content.includes('Preserved across filename rename'))).toBe(true);
    expect(reopened.listBackups().some((b) => b.label.startsWith('al-dafter-pre-rename-'))).toBe(true);
    expect(reopened.integrityCheck()).toBe('ok');
  });

  it('seeds the reference workspace with covers, board, gallery, and media blocks', () => {
    const vault = openVault();
    const pages = vault.listPages();
    expect(vault.status().schemaVersion).toBe(13);
    expect(pages.filter((page) => !page.hiddenInTree).map((page) => page.title)).toEqual(REFERENCE_TITLES);
    expect(pages.filter((page) => !page.hiddenInTree).every((page) => /\p{Extended_Pictographic}/u.test(page.icon))).toBe(true);

    const byTitle = new Map(pages.map((page) => [page.title, page]));
    expect(byTitle.get('Notes & drafts')?.cover).toBe('/covers/notes-books.jpg');
    expect(byTitle.get('Graphic Design')?.cover).toBe('/covers/graphic-design.jpg');
    expect(byTitle.get('Flutter')?.cover).toBe('/covers/flutter.jpg');
    expect(byTitle.get('Ideas')?.cover).toBe('/covers/ideas.jpg');
    expect(byTitle.get('Programming')?.cover).toBe('/covers/programming.jpg');
    expect(byTitle.get('Notes & drafts')?.coverPosition).toBeTruthy();

    const databases = vault.listDatabases();
    expect(databases).toHaveLength(3);
    const board = databases.find((database) => database.name === 'Notes & drafts')!;
    expect(board.viewType).toBe('board');
    expect(board.pageId).toBe(byTitle.get('Notes & drafts')?.id);
    expect(board.columns.find((column) => column.id === 'status')?.options)
      .toEqual(['Planning', 'Side Projects', 'Writing', 'Inbox']);
    expect(board.viewConfig.boardColumns).toEqual(['Planning', 'Side Projects', 'Writing', 'Inbox']);
    const cards = vault.getDatabase(board.id).rows;
    expect(cards).toHaveLength(5);
    expect(new Set(cards.map((card) => card.cells.status)))
      .toEqual(new Set(['Planning', 'Side Projects', 'Writing', 'Inbox']));

    const gallery = databases.find((database) => database.name === 'Courses')!;
    expect(gallery.viewType).toBe('gallery');
    expect(gallery.pageId).toBe(byTitle.get('Studue Web')?.id);
    expect(vault.getDatabase(gallery.id).rows.map((row) => row.cover)).toEqual([
      '/covers/course-calculus.jpg',
      '/covers/course-writing.jpg',
      '/covers/course-cs.jpg',
    ]);

    const design = databases.find((database) => database.name === 'Graphic Design')!;
    expect(design.viewType).toBe('table');
    expect(vault.getDatabase(design.id).rows).toHaveLength(4);
    expect(vault.listBlocks(design.pageId!).filter((block) => block.kind === 'checklist')).toHaveLength(7);
    for (const title of ['Flutter', 'Testing Track']) {
      const kinds = vault.listBlocks(byTitle.get(title)!.id).map((block) => block.kind);
      expect(kinds).toEqual(expect.arrayContaining(['bookmark', 'video', 'file']));
    }
    const learningPage = byTitle.get('Learning notes')!;
    expect(vault.listBlocks(learningPage.id).length).toBeGreaterThan(0);
    expect(databases.some((database) => database.pageId === learningPage.id)).toBe(false);
    expect(vault.getAppMeta('reference_workspace')).toBe('starter-workspace-v2');
    // Two fresh installs produce identical deterministic starter IDs so P2P pairing never duplicates starter pages.
    const secondVault = openVault();
    expect(secondVault.listPages(true).map((p) => p.id)).toEqual(vault.listPages(true).map((p) => p.id));
    expect(secondVault.listDatabases().map((d) => d.id)).toEqual(vault.listDatabases().map((d) => d.id));
    expect(inspect(vault, "SELECT name FROM sqlite_master WHERE type = 'table'").map((row) => row.name))
      .toEqual(expect.arrayContaining(['comments', 'app_meta']));
    expect(vault.integrityCheck()).toBe('ok');
  });

  it('truncates derived row-page titles during v1 migration', () => {
    const dir = tempDir();
    createV1Vault(dir);
    const db = new DatabaseSync(join(dir, 'al-dafter.sqlite'));
    db.prepare('UPDATE database_rows SET cells_json = ? WHERE id = ?').run(JSON.stringify({ title: 'x'.repeat(600) }), 'legacy-row');
    db.close();
    const vault = openVault(dir);
    const row = vault.getDatabase('legacy-db').rows[0]!;
    expect(row.pageId).toBeTruthy();
    expect(vault.getPage(row.pageId!).page.title).toHaveLength(500);
  });

  it('migrates v1 data additively without injecting reference pages', () => {
    const dir = tempDir();
    createV1Vault(dir);
    const vault = openVault(dir);
    expect(vault.status().schemaVersion).toBe(13);
    expect(vault.listPages().filter((page) => !page.hiddenInTree).map((page) => page.title)).toEqual(['Legacy page']);
    expect(vault.getPage('legacy-page').blocks[0]?.content).toContain('Keep this');
    expect(vault.getPage('legacy-page').page.cover).toBeNull();
    expect(vault.getPage('legacy-page').page.coverPosition).toBeNull();
    expect(vault.getSetting('language', 'ar')).toBe('en');

    const database = vault.getDatabase('legacy-db').database;
    expect(database.pageId).toBeNull();
    expect(database.viewType).toBe('table');
    expect(database.viewConfig).toEqual({});
    const row = vault.getDatabase('legacy-db').rows[0]!;
    expect(row.cells.title).toBe('Existing row');
    expect(row.cover).toBeNull();
    expect(row.icon).toBeNull();
    expect(vault.listComments('legacy-page')).toEqual([]);
    expect(vault.getAppMeta('reference_workspace')).toBeNull();

    expect(columnNames(vault, 'pages')).toEqual(expect.arrayContaining(['cover', 'cover_position']));
    expect(columnNames(vault, 'databases')).toEqual(expect.arrayContaining(['page_id', 'view_type', 'view_config_json']));
    expect(columnNames(vault, 'database_rows')).toEqual(expect.arrayContaining(['cover', 'icon']));
    expect(columnNames(vault, 'comments')).toEqual(['id', 'page_id', 'parent_id', 'content', 'resolved', 'reactions', 'anchor_json', 'created_at', 'updated_at']);
    expect(columnNames(vault, 'app_meta')).toEqual(['key', 'value']);
    expect(inspect(vault, 'PRAGMA foreign_key_check')).toEqual([]);
    expect(vault.integrityCheck()).toBe('ok');
  });

  it('alters only missing columns during a partially completed v1 migration', () => {
    const dir = tempDir();
    createV1Vault(dir, { partiallyMigrated: true });
    const vault = openVault(dir);
    const page = vault.getPage('legacy-page').page;
    expect(page.cover).toBe('/covers/legacy.jpg');
    expect(page.coverPosition).toBeNull();
    const database = vault.getDatabase('legacy-db').database;
    expect(database.pageId).toBe('legacy-page');
    expect(database.viewType).toBe('table');
    expect(database.viewConfig).toEqual({});
    const row = vault.getDatabase('legacy-db').rows[0]!;
    expect(row.icon).toBe('🗂️');
    expect(row.cover).toBeNull();
    expect(vault.listPages().filter((page) => !page.hiddenInTree)).toHaveLength(1);
    expect(vault.integrityCheck()).toBe('ok');
  });

  it('does not seed an existing empty v1 vault', () => {
    const dir = tempDir();
    createV1Vault(dir, { populate: false });
    const vault = openVault(dir);
    expect(vault.status().schemaVersion).toBe(13);
    expect(vault.listPages()).toEqual([]);
    expect(vault.listDatabases()).toEqual([]);
    expect(vault.getAppMeta('reference_workspace')).toBeNull();
  });

  it('persists page covers, database views, row appearance, and checkbox columns', () => {
    const dir = tempDir();
    const first = openVault(dir);
    const page = first.createPage({
      title: 'Cover test',
      icon: '🖼️',
      cover: '/covers/ideas.jpg',
      coverPosition: 'center 35%',
    });
    const updatedPage = first.updatePage(page.page.id, {
      cover: '/covers/programming.jpg',
      coverPosition: 'center 60%',
      expectedRevision: page.page.revision,
    });
    expect(updatedPage.cover).toBe('/covers/programming.jpg');
    expect(updatedPage.coverPosition).toBe('center 60%');

    const database = first.createDatabase({
      name: 'Gallery test',
      pageId: page.page.id,
      viewType: 'gallery',
      viewConfig: { cover: 'cover', cardSize: 'large', filters: { done: false } },
      columns: [
        { id: 'title', name: 'Title', type: 'text' },
        { id: 'done', name: 'Done', type: 'checkbox' },
      ],
    });
    const row = first.addDatabaseRow(database.id, { title: 'First', done: false }, {
      cover: '/covers/course-calculus.jpg',
      icon: '📐',
    });
    const updatedRow = first.updateDatabaseRow(row.id, { title: 'Second', done: true }, row.revision, {
      cover: '/covers/course-writing.jpg',
      icon: '✍️',
    });
    expect(updatedRow.revision).toBe(2);
    expect(() => first.updateDatabaseRow(row.id, { title: 'Stale' }, row.revision)).toThrow(/changed in another window/);
    first.updateDatabaseRow(row.id, { title: 'Final', done: true }, { cover: null, icon: null });
    first.close();

    const reopened = openVault(dir);
    const persistedPage = reopened.getPage(page.page.id).page;
    expect(persistedPage.cover).toBe('/covers/programming.jpg');
    expect(persistedPage.coverPosition).toBe('center 60%');
    const detail = reopened.getDatabase(database.id);
    expect(detail.database.pageId).toBe(page.page.id);
    expect(detail.database.viewType).toBe('gallery');
    expect(detail.database.viewConfig).toEqual({ cover: 'cover', cardSize: 'large', filters: { done: false } });
    expect(() => reopened.setDatabaseView(database.id, 'board', { boardColumns: 'Todo' })).toThrow(/boardColumns/);
    expect(detail.database.columns.find((column) => column.id === 'done')?.type).toBe('checkbox');
    expect(detail.rows[0]?.cells).toEqual({ title: 'Final', done: true });
    expect(detail.rows[0]?.cover).toBeNull();
    expect(detail.rows[0]?.icon).toBeNull();
    expect(detail.rows[0]?.pageId).toBeTruthy();
    const rowPage = reopened.getPage(detail.rows[0]!.pageId!).page;
    const rowChild = reopened.createPage({ title: 'Row child', icon: '📄', parentId: rowPage.id });
    expect(rowPage.title).toBe('Final');
    expect(rowPage.hiddenInTree).toBe(true);
    const renamed = reopened.updatePage(rowPage.id, { title: 'Renamed from page', icon: '⭐', cover: '/covers/ideas.jpg' });
    expect(renamed.title).toBe('Renamed from page');
    const synchronized = reopened.getDatabase(database.id).rows[0]!;
    expect(synchronized.cells.title).toBe('Renamed from page');
    expect(synchronized.icon).toBe('⭐');
    expect(synchronized.cover).toBe('/covers/ideas.jpg');
    // Bug B regression: pages backing database rows can be trashed (cascade), no throw.
    reopened.trashPage(rowPage.id);
    reopened.deleteDatabaseRow(synchronized.id);
    expect(reopened.getDatabase(database.id).rows).toHaveLength(0);
    expect(() => reopened.getPage(rowPage.id)).toThrow(/not found/);
    expect(() => reopened.getPage(rowChild.page.id)).toThrow(/not found/);
    expect(reopened.integrityCheck()).toBe('ok');
  });

  it('deletes a standalone database together with its rows and row pages', () => {
    const vault = openVault();
    const page = vault.createPage({ title: 'Host page', icon: '📄' });
    const database = vault.createDatabase({
      name: 'Standalone QA', pageId: null,
      columns: [{ id: 'title', name: 'Name', type: 'text' }],
    });
    const first = vault.addDatabaseRow(database.id, { title: 'First' });
    const second = vault.addDatabaseRow(database.id, { title: 'Second' });
    expect(first.pageId).toBeTruthy();
    expect(second.pageId).toBeTruthy();

    vault.deleteDatabase(database.id);

    expect(() => vault.getDatabase(database.id)).toThrow(/not found/);
    expect(() => vault.getDatabaseRow(first.id)).toThrow(/not found/);
    expect(() => vault.getPage(first.pageId!)).toThrow(/not found/);
    expect(() => vault.getPage(second.pageId!)).toThrow(/not found/);
    expect(vault.getPage(page.page.id).page.title).toBe('Host page');
    expect(vault.integrityCheck()).toBe('ok');
  });

  it('synchronizes custom-schema row titles from linked pages', () => {
    const vault = openVault();
    const page = vault.createPage({ title: 'Custom database', icon: '📊' });
    const database = vault.createDatabase({
      name: 'Custom', pageId: page.page.id,
      columns: [{ id: 'name', name: 'Name', type: 'text' }],
    });
    const row = vault.addDatabaseRow(database.id, { name: 'Original' });
    vault.updatePage(row.pageId!, { title: 'Renamed' });
    expect(vault.getDatabase(database.id).rows[0]?.cells.name).toBe('Renamed');
    const nested = vault.addDatabaseRow(database.id, { name: 'Nested' });
    vault.movePage(nested.pageId!, row.pageId!);
    expect(() => vault.deleteDatabaseRow(row.id)).toThrow(/Move linked database rows/);
  });

  it('creates, edits, lists, and deletes page comments', () => {
    const vault = openVault();
    const page = vault.createPage({ title: 'Comments' });
    const first = vault.addComment(page.page.id, '  First comment  ');
    const second = vault.addComment(page.page.id, 'Second comment');
    expect(first.content).toBe('First comment');
    expect(vault.listComments(page.page.id).map((comment) => comment.id)).toEqual([first.id, second.id]);
    const updated = vault.updateComment(first.id, 'Edited comment');
    expect(updated.content).toBe('Edited comment');
    expect(updated.createdAt).toBe(first.createdAt);
    expect(updated.updatedAt).toBeGreaterThanOrEqual(first.updatedAt);
    vault.deleteComment(first.id);
    expect(vault.listComments(page.page.id).map((comment) => comment.id)).toEqual([second.id]);
    expect(() => vault.addComment(page.page.id, '   ')).toThrow(VaultError);
    expect(() => vault.addComment('missing-page', 'Comment')).toThrow(/not found/);
    expect(() => vault.deleteComment(first.id)).toThrow(/not found/);
    expect(inspect(vault, 'PRAGMA foreign_key_check')).toEqual([]);
    expect(vault.integrityCheck()).toBe('ok');
  });

  it('anchors inline comments to a selection (A→Z Letter I)', () => {
    const vault = openVault();
    const page = vault.createPage({ title: 'Anchored comments' });
    const [block] = vault.insertBlocks(page.page.id, [{ kind: 'paragraph', content: '<p>Anchor this sentence</p>' }]);
    const anchored = vault.addComment(page.page.id, 'Inline note', null, { blockId: block!.id, text: 'Anchor this sentence' });
    expect(anchored.anchor).toEqual({ blockId: block!.id, text: 'Anchor this sentence' });
    expect(vault.listComments(page.page.id)[0]?.anchor).toEqual(anchored.anchor);
    // Invalid anchors fall back to a page-level comment instead of failing.
    const plain = vault.addComment(page.page.id, 'No anchor', null, null);
    expect(plain.anchor).toBeUndefined();
    expect(() => vault.addComment('missing-page', 'x', null, { blockId: 'b', text: 't' })).toThrow(/not found/);
    expect(vault.integrityCheck()).toBe('ok');
  });

  it('enforces page lock in Vault mutations while allowing explicit unlock', () => {
    const vault = openVault();
    const page = vault.createPage({ title: 'Locked vault page' });
    const [block] = vault.insertBlocks(page.page.id, [{ kind: 'paragraph', content: '<p>Before</p>' }]);
    const current = vault.getPage(page.page.id).page;
    vault.updatePage(page.page.id, { locked: true, expectedRevision: current.revision });
    expect(() => vault.updatePage(page.page.id, { title: 'Nope' })).toThrow(/locked/);
    expect(() => vault.insertBlocks(page.page.id, [{ kind: 'paragraph' }])).toThrow(/locked/);
    expect(() => vault.updateBlock(block!.id, { content: '<p>Nope</p>' })).toThrow(/locked/);
    expect(() => vault.moveBlock(block!.id, null)).toThrow(/locked/);
    expect(() => vault.deleteBlock(block!.id)).toThrow(/locked/);
    const unlocked = vault.updatePage(page.page.id, { locked: false });
    expect(unlocked.locked).toBe(false);
    expect(vault.updateBlock(block!.id, { content: '<p>After</p>' }).content).toContain('After');
  });

  it('trashes pages containing inline databases and subpages with cascade (Bug B)', () => {
    const vault = openVault();
    const root = vault.createPage({ title: 'Starter page' });
    vault.createPage({ title: 'Subpage', parentId: root.page.id });
    const dbPage = vault.createPage({ title: 'Inline DB', parentId: root.page.id });
    const database = vault.createDatabase({ name: 'All tasks', pageId: dbPage.page.id });
    vault.addDatabaseRow(database.id, { title: 'Task 1' });
    // Must NOT throw 'Delete or move database rows before trashing this page tree.'
    expect(() => vault.trashPage(root.page.id)).not.toThrow();
    expect(vault.listTrashRoots().some((page) => page.id === root.page.id)).toBe(true);
    expect(vault.listDatabases().some((entry) => entry.id === database.id)).toBe(true); // nothing hard-deleted
    expect(vault.integrityCheck()).toBe('ok');
    // Restore brings the whole subtree back.
    vault.restorePage(root.page.id);
    expect(vault.listTrashRoots().some((page) => page.id === root.page.id)).toBe(false);
    expect(vault.getPage(dbPage.page.id).page.trashedAt).toBeNull();
    expect(vault.integrityCheck()).toBe('ok');
  });

  it('lists Trash roots, searches Trash, and permanently deletes whole subtrees', () => {
    const vault = openVault();
    const root = vault.createPage({ title: 'Trash root' });
    const child = vault.createPage({ title: 'Trash child', parentId: root.page.id });
    vault.insertBlocks(child.page.id, [{ kind: 'paragraph', content: '<p>Find this trashed text</p>' }]);
    vault.trashPage(root.page.id);
    expect(vault.listTrashRoots().map((page) => page.id)).toEqual([root.page.id]);
    expect(vault.search('Find this', 10, null, true)[0]?.page.id).toBe(child.page.id);
    expect(vault.search('Find this', 10, null, false)).toEqual([]);
    expect(vault.getPage(child.page.id, true).blocks).toHaveLength(1);
    vault.deletePage(root.page.id);
    expect(() => vault.getPage(root.page.id, true)).toThrow(/not found/);
    expect(vault.listTrashRoots()).toEqual([]);
  });

  it('imports pages atomically and indexes canonical and legacy backlinks', () => {
    const vault = openVault();
    const target = vault.createPage({ title: 'Backlink target' });
    const source = vault.createPage({ title: 'Backlink source' });
    vault.insertBlocks(source.page.id, [{ kind: 'paragraph', content: `<p><a href="#page=${target.page.id}" data-page-id="${target.page.id}">Target</a></p>` }]);
    expect(vault.backlinks(target.page.id)).toMatchObject([{ blockId: expect.any(String), page: { id: source.page.id } }]);
    const before = vault.listPages(true).length;
    expect(() => vault.importPage({ title: 'Broken import', blocks: [{ kind: 'not-a-block' as BlockKind }] })).toThrow(/Unsupported block kind/);
    expect(vault.listPages(true)).toHaveLength(before);
    const imported = vault.importPage({ title: 'Imported page', blocks: [{ kind: 'heading2', content: '<p>Imported heading</p>' }] });
    expect(imported.blocks[0]?.kind).toBe('heading2');
  });

  it('preserves audio and large media payloads across block type changes', () => {
    const vault = openVault();
    const page = vault.createPage({ title: 'Media blocks' });
    const audioUrl = `data:audio/wav;base64,${'A'.repeat(4 * 1024 * 1024 + 1024)}`;
    const [audio] = vault.insertBlocks(page.page.id, [{ kind: 'audio', data: { url: audioUrl, caption: 'Voice note' } }]);
    expect(audio?.data).toEqual({ url: audioUrl, caption: 'Voice note' });
    const audioAsText = vault.updateBlock(audio!.id, { kind: 'paragraph', expectedRevision: audio!.revision });
    const restoredAudio = vault.updateBlock(audio!.id, { kind: 'audio', expectedRevision: audioAsText.revision });
    expect(restoredAudio.data.url).toBe(audioUrl);

    const imageUrl = `data:image/png;base64,${'B'.repeat(3000)}`;
    const [image] = vault.insertBlocks(page.page.id, [{ kind: 'image', data: { url: imageUrl, caption: 'Large image' } }]);
    const imageAsText = vault.updateBlock(image!.id, { kind: 'paragraph', expectedRevision: image!.revision });
    const restoredImage = vault.updateBlock(image!.id, { kind: 'image', expectedRevision: imageAsText.revision });
    expect(restoredImage.data.url).toBe(imageUrl);
    const [embed] = vault.insertBlocks(page.page.id, [{ kind: 'embed', data: { url: `https://example.com/${'x'.repeat(3000)}` } }]);
    expect(embed?.data.url).toHaveLength(2048);
  });

  it('persists page appearance settings and allows removing the icon', () => {
    const vault = openVault();
    const page = vault.createPage({ title: 'Appearance', icon: '' });
    expect(page.page.icon).toBe('');
    const updated = vault.updatePage(page.page.id, {
      fontStyle: 'serif',
      smallText: true,
      fullWidth: true,
      locked: true,
      expectedRevision: page.page.revision,
    });
    expect(updated).toMatchObject({ fontStyle: 'serif', smallText: true, fullWidth: true, locked: true });
    expect(vault.getPage(page.page.id).page).toMatchObject({ fontStyle: 'serif', smallText: true, fullWidth: true, locked: true });
    const unlocked = vault.updatePage(page.page.id, { locked: false, expectedRevision: updated.revision });
    const cleared = vault.updatePage(page.page.id, { icon: '', expectedRevision: unlocked.revision });
    expect(cleared.icon).toBe('');
  });

  it('persists toggle-heading, callout, and code block settings', () => {
    const vault = openVault();
    const page = vault.createPage({ title: 'Block settings' });
    const [toggle, callout, code, image] = vault.insertBlocks(page.page.id, [
      { kind: 'toggleHeading1', content: '<p>Details</p>', data: { collapsed: true } },
      { kind: 'callout', content: '<p>Note</p>', data: { icon: '⚠️' } },
      { kind: 'code', content: 'const value = 1;', data: { language: 'JavaScript', wrap: true } },
      { kind: 'image', data: { url: 'data:image/png;base64,AA==', align: 'right', width: 50, alt: 'A test image', mask: 'circle' } },
    ]);
    expect(toggle?.data.collapsed).toBe(true);
    expect(callout?.data.icon).toBe('⚠️');
    expect(code?.data).toMatchObject({ language: 'JavaScript', wrap: true });
    expect(image?.data).toMatchObject({ align: 'right', width: 50, alt: 'A test image', mask: 'circle' });
    const [pixelImage] = vault.insertBlocks(page.page.id, [
      { kind: 'image', data: { url: 'data:image/png;base64,AA==', width: 640 } },
    ]);
    expect(pixelImage?.data.width).toBe(640);
  });

  it('propagates synced-block edits across pages and makes references independent when the source is deleted', () => {
    const vault = openVault();
    const first = vault.createPage({ title: 'First' });
    const second = vault.createPage({ title: 'Second' });
    const [source] = vault.insertBlocks(first.page.id, [{ kind: 'syncedBlock', content: '<p>Original</p>', data: { syncOriginal: true, color: 'blue' } }]);
    const [reference] = vault.insertBlocks(second.page.id, [{ kind: 'syncedBlock', content: '<p>Original</p>', data: { syncOriginal: false, syncSourceId: source!.id, color: 'blue' } }]);
    const updated = vault.updateBlock(source!.id, { content: '<p>Changed</p>', data: { syncOriginal: true, color: 'green' }, expectedRevision: source!.revision });
    expect(updated.content).toContain('Changed');
    expect(vault.getBlock(reference!.id)).toMatchObject({ content: '<p>Changed</p>', revision: 2 });
    expect(vault.getBlock(reference!.id).data).toMatchObject({ syncSourceId: source!.id, color: 'green' });
    const fromReference = vault.updateBlock(reference!.id, { content: '<p>From reference</p>', data: { syncOriginal: false, syncSourceId: source!.id, color: 'green' }, expectedRevision: 2 });
    expect(fromReference.content).toContain('From reference');
    expect(vault.getBlock(source!.id).content).toContain('From reference');
    vault.deleteBlock(source!.id);
    expect(vault.getBlock(reference!.id).data.syncSourceId).toBeUndefined();
    expect(vault.getBlock(reference!.id).data.syncOriginal).toBe(true);
  });

  it('rejects cyclic synced-block references and persists quote and file metadata', () => {
    const vault = openVault();
    const page = vault.createPage({ title: 'Advanced blocks' });
    const [quote, file, first] = vault.insertBlocks(page.page.id, [
      { kind: 'quote', content: '<p>Large quote</p>', data: { size: 'large' } },
      { kind: 'file', data: { name: 'note.txt', mime: 'text/plain', size: 4, fileData: 'data:text/plain;base64,QQ==' } },
      { kind: 'syncedBlock', data: { syncOriginal: true } },
    ]);
    expect(quote?.data.size).toBe('large');
    expect(file?.data).toMatchObject({ name: 'note.txt', mime: 'text/plain', size: 4 });
    expect(() => vault.updateBlock(first!.id, { data: { syncOriginal: false, syncSourceId: 'missing-source' } })).toThrow(/not found/);
    expect(() => vault.insertBlocks(page.page.id, [{ kind: 'file', data: { fileData: 'not-a-data-url' } }])).toThrow(/base64 data URL/);
  });

  it('persists column lists and moves blocks before targets with structured data', () => {
    const vault = openVault();
    const page = vault.createPage({ title: 'Columns' });
    const [list, left, right] = vault.insertBlocks(page.page.id, [
      { kind: 'columnList', data: { columns: [{ id: 'left', width: 50 }, { id: 'right', width: 50 }] } },
      { kind: 'paragraph', content: '<p>Left</p>', data: { columnListId: 'pending', columnId: 'left' } },
      { kind: 'paragraph', content: '<p>Right</p>', data: { columnListId: 'pending', columnId: 'right' } },
    ]);
    vault.updateBlock(list!.id, { data: { columns: [{ id: 'left', width: 40 }, { id: 'right', width: 60 }] } });
    vault.moveBlock(left!.id, right!.id, { data: { columnListId: list!.id, columnId: 'left' } });
    vault.moveBlock(right!.id, null, { beforeId: left!.id, data: { columnListId: list!.id, columnId: 'right' } });
    const blocks = vault.listBlocks(page.page.id);
    expect(blocks.map((block) => block.id)).toEqual([list!.id, right!.id, left!.id]);
    expect(blocks[0]?.data.columns).toEqual([{ id: 'left', width: 40 }, { id: 'right', width: 60 }]);
    expect(blocks[1]?.data).toMatchObject({ columnListId: list!.id, columnId: 'right' });
    expect(blocks[2]?.data).toMatchObject({ columnListId: list!.id, columnId: 'left' });
    const placedLeft = vault.getBlock(left!.id);
    const editedLeft = vault.updateBlock(left!.id, {
      content: '<p>Left edited</p>', data: { ...placedLeft.data, indent: 2 }, expectedRevision: placedLeft.revision,
    });
    expect(editedLeft.data).toMatchObject({ columnListId: list!.id, columnId: 'left', indent: 2 });
    expect(blocks[1]?.revision).toBe(2);
    expect(() => vault.moveBlock(left!.id, right!.id, { data: { columnListId: list!.id, columnId: 'left' }, expectedRevision: 999 }))
      .toThrow(/changed in another window/);
  });

  it('persists structured whiteboard data and threaded comments', () => {
    const vault = openVault();
    const page = vault.createPage({ title: 'Blocks and comments' });
    const [board] = vault.insertBlocks(page.page.id, [{ kind: 'whiteboard', data: { elements: [{ id: 'shape-1', type: 'rect', x: 10, y: 20, width: 100, height: 80 }] } }]);
    expect(board.data).toEqual({ elements: [{ id: 'shape-1', type: 'rect', x: 10, y: 20, width: 100, height: 80 }] });
    const shape = { id: 'shape-2', type: 'ellipse', x: 40, y: 30, width: 90, height: 70 };
    const updated = vault.updateBlock(board!.id, { data: { elements: [shape] }, expectedRevision: board!.revision });
    expect(updated.data).toEqual({ elements: [shape] });
    const asText = vault.updateBlock(board!.id, { kind: 'paragraph', expectedRevision: updated.revision });
    expect(asText.data).toEqual({ elements: [shape] });
    const restoredBoard = vault.updateBlock(board!.id, { kind: 'whiteboard', expectedRevision: asText.revision });
    expect(restoredBoard.data).toEqual({ elements: [shape] });
    expect(() => vault.insertBlocks(page.page.id, [{ kind: 'whiteboard', data: { elements: [null] } }])).toThrow(/whiteboard element/);
    expect(() => vault.insertBlocks(page.page.id, [{ kind: 'table', data: { rows: [null] } }])).not.toThrow();
    const root = vault.addComment(page.page.id, 'Root comment');
    const reply = vault.addComment(page.page.id, 'Reply', root.id);
    expect(reply.parentId).toBe(root.id);
    expect(() => vault.addComment(page.page.id, 'Nested reply', reply.id)).toThrow(/top-level/);
    expect(vault.setCommentResolved(root.id, true).resolved).toBe(true);
    expect(vault.listComments(page.page.id).map((comment) => comment.id)).toEqual([root.id, reply.id]);
  });

  it('creates nested pages, edits ordered blocks, and normalizes Arabic search', () => {
    const vault = openVault();
    const parent = vault.createPage({ title: 'أفكار' });
    const child = vault.createPage({ title: 'Child', parentId: parent.page.id });
    const blocks = vault.insertBlocks(child.page.id, [
      { kind: 'heading1', content: '<p>ألفكرة الأولى</p>' },
      { kind: 'checklist', content: '<p>مراجعة الملاحظات</p>' },
    ]);
    const moved = vault.moveBlock(blocks[0]!.id, blocks[1]!.id);
    expect(moved).toBeUndefined();
    expect(vault.listBlocks(child.page.id).map((block) => block.id)).toEqual([blocks[1]!.id, blocks[0]!.id]);

    const updated = vault.updateBlock(blocks[0]!.id, { content: '<p>ألفكرة محدّثة</p>' });
    expect(updated.revision).toBe(2);
    expect(() => vault.updateBlock(blocks[0]!.id, { content: '<p>قديم</p>', expectedRevision: 1 }))
      .toThrow(/changed in another window/);
    expect(vault.search('الف').some((result) => result.page.id === child.page.id)).toBe(true);
    expect(vault.search('مراجعه').some((result) => result.page.id === child.page.id)).toBe(true);
  });

  it('rejects cycles and stale revisions', () => {
    const vault = openVault();
    const root = vault.createPage({ title: 'Root' });
    const child = vault.createPage({ title: 'Child', parentId: root.page.id });
    expect(() => vault.movePage(root.page.id, child.page.id)).toThrow(VaultError);
    expect(() => vault.updatePage(root.page.id, { title: 'Changed', expectedRevision: 999 }))
      .toThrow(/changed in another window/);
  });

  it('trashes and restores a subtree without losing blocks', () => {
    const vault = openVault();
    const root = vault.createPage({ title: 'Root' });
    const child = vault.createPage({ title: 'Child', parentId: root.page.id });
    vault.insertBlocks(child.page.id, [{ kind: 'paragraph', content: '<p>Keep me</p>' }]);
    vault.trashPage(root.page.id);
    expect(vault.listPages().some((page) => page.id === child.page.id)).toBe(false);
    expect(vault.listPages().some((page) => page.title === 'New page')).toBe(true);
    expect(vault.listPages(true).filter((page) => [root.page.id, child.page.id].includes(page.id))).toHaveLength(2);
    vault.restorePage(root.page.id);
    expect(vault.getPage(child.page.id).blocks[0]?.content).toContain('Keep me');
    expect(vault.listPages(false).some((page) => page.title === 'New page')).toBe(true);
  });

  it('persists expanded database properties, widths, and list/calendar views', () => {
    const vault = openVault();
    const database = vault.createDatabase({
      name: 'Expanded properties',
      columns: [
        { id: 'title', name: 'Name', type: 'text', width: 280 },
        { id: 'priority', name: 'Priority', type: 'select', options: ['High', 'Low'], width: 200 },
        { id: 'tags', name: 'Tags', type: 'multiSelect', options: ['One', 'Two'] },
        { id: 'site', name: 'Website', type: 'url' },
      ],
    });
    expect(database.columns.find((column) => column.id === 'priority')?.width).toBe(200);
    expect(database.columns.find((column) => column.id === 'tags')?.type).toBe('multiSelect');
    const row = vault.addDatabaseRow(database.id, { title: 'Row', priority: 'High', tags: 'One,Two', site: 'https://example.com' });
    const updated = vault.updateDatabaseColumns(database.id, [
      { id: 'title', name: 'Name', type: 'text', width: 300 },
      { id: 'priority', name: 'Priority', type: 'select', options: ['High', 'Low'], width: 220 },
    ], database.updatedAt);
    expect(updated.columns).toHaveLength(2);
    expect(vault.getDatabaseRow(row.id).cells).toEqual({ title: 'Row', priority: 'High' });
    expect(vault.getDatabaseRow(row.id).revision).toBe(2);
    expect(() => vault.updateDatabaseRow(row.id, { title: 'Stale', priority: 'High', site: 'https://stale.example' }, 1))
      .toThrow(/changed in another window/);
    const listView = vault.setDatabaseView(database.id, 'list');
    const calendarView = vault.setDatabaseView(database.id, 'calendar', { dateColumnId: 'date', showWeekends: false });
    expect(listView.viewType).toBe('list');
    expect(calendarView.viewType).toBe('calendar');
    expect(calendarView.viewConfig.showWeekends).toBe(false);
    expect(calendarView.updatedAt).toBeGreaterThan(listView.updatedAt);
    expect(() => vault.updateDatabaseColumns(database.id, Array.from({ length: 51 }, (_, index) => ({ id: `p-${index}`, name: `P${index}`, type: 'text' as const }))))
      .toThrow(/50 database properties/);
    expect(() => vault.updateDatabaseColumns(database.id, updated.columns, 1)).toThrow(/changed in another window/);
  });

  it('clears removed property options and rejects stale row writes', () => {
    const vault = openVault();
    const database = vault.createDatabase({
      name: 'Option reconciliation',
      columns: [
        { id: 'title', name: 'Name', type: 'text' },
        { id: 'priority', name: 'Priority', type: 'select', options: ['High', 'Low'] },
      ],
    });
    const row = vault.addDatabaseRow(database.id, { title: 'Row', priority: 'High' });
    const updated = vault.updateDatabaseColumns(database.id, [
      { id: 'title', name: 'Name', type: 'text' },
      { id: 'priority', name: 'Priority', type: 'select', options: ['Low'] },
    ], database.updatedAt);
    expect(vault.getDatabaseRow(row.id).cells.priority).toBe('');
    expect(vault.getDatabaseRow(row.id).revision).toBe(2);
    expect(() => vault.updateDatabaseRow(row.id, { title: 'Row', priority: 'High' }, row.revision))
      .toThrow(/changed in another window/);
    expect(updated.columns.find((column) => column.id === 'priority')?.options).toEqual(['Low']);
  });

  it('stores chunked local assets and resolves them without embedding bytes in page records', () => {
    const vault = openVault();
    const bytes = Buffer.from('local asset bytes for sync');
    const id = createHash('sha256').update(bytes).digest('hex');
    vault.putAssetChunk({ id, mime: 'image/webp', size: bytes.length, index: 0, chunk: bytes.subarray(0, 12).toString('base64') });
    vault.putAssetChunk({ id, mime: 'image/webp', size: bytes.length, index: 1, chunk: bytes.subarray(12).toString('base64') });
    expect(vault.resolveAsset(id)).toBe(`data:image/webp;base64,${bytes.toString('base64')}`);
    const page = vault.createPage({ title: 'Asset page', icon: `asset:${id}` });
    expect(vault.getPage(page.page.id).page.icon).toBe(`asset:${id}`);
    const snapshot = vault.getWorkspaceSnapshot();
    expect(snapshot.assets).toHaveLength(1);
    const target = openVault();
    target.applyWorkspaceSnapshot(snapshot);
    expect(target.resolveAsset(id)).toBe(`data:image/webp;base64,${bytes.toString('base64')}`);
  });

  it('supports zero-byte assets and rejects content that does not match its hash', () => {
    const vault = openVault();
    const empty = Buffer.alloc(0);
    const emptyId = createHash('sha256').update(empty).digest('hex');
    vault.putAssetChunk({ id: emptyId, mime: 'text/plain', size: 0, index: 0, chunk: '' });
    expect(vault.resolveAsset(emptyId)).toBe('data:text/plain;base64,');

    const wrongId = 'b'.repeat(64);
    vault.putAssetChunk({ id: wrongId, mime: 'text/plain', size: 1, index: 0, chunk: Buffer.from('x').toString('base64') });
    expect(() => vault.resolveAsset(wrongId)).toThrow(/checksum/);
    const snapshot = vault.getWorkspaceSnapshot();
    expect(() => vault.applyWorkspaceSnapshot(snapshot)).toThrow(/checksum/);
  });

  it('persists database rows, settings, and a restorable backup', () => {
    const vault = openVault();
    const database = vault.listDatabases()[0]!;
    const row = vault.addDatabaseRow(database.id, { title: 'اكتب مسودة', status: 'جديد' });
    const updated = vault.updateDatabaseRow(row.id, { title: 'اكتب مسودة', status: 'قيد العمل' }, row.revision);
    expect(updated.cells.status).toBe('قيد العمل');
    vault.setSetting('language', 'ar');
    expect(vault.getSetting('language', 'en')).toBe('ar');
    const backup = vault.backup();
    expect(backup).toContain('al-dafter-');
    expect(vault.integrityCheck()).toBe('ok');
  });

  it('merges settings patches without erasing fields changed by another client', () => {
    const vault = openVault();
    const fallback = { workspaceName: 'Default', theme: 'dark', sidebarTabs: ['home'] };
    vault.setSetting('app-settings', { workspaceName: 'First', theme: 'dark', sidebarTabs: ['home'] });
    expect(vault.mergeSetting('app-settings', { workspaceName: 'Second' }, fallback))
      .toEqual({ workspaceName: 'Second', theme: 'dark', sidebarTabs: ['home'] });
    expect(vault.mergeSetting('app-settings', { theme: 'light' }, fallback))
      .toEqual({ workspaceName: 'Second', theme: 'light', sidebarTabs: ['home'] });
  });

  it('creates a database and its imported rows atomically', () => {
    const vault = openVault();
    const beforePages = vault.listPages(true).length;
    const beforeDatabases = vault.listDatabases().length;
    expect(() => vault.createDatabase({
      name: 'Atomic import',
      columns: [{ id: 'title', name: 'Title', type: 'text' }],
      rows: [
        { title: 'Committed first row' },
        { title: 1n as unknown as string },
      ],
    })).toThrow(/BigInt/);
    expect(vault.listDatabases()).toHaveLength(beforeDatabases);
    expect(vault.listPages(true)).toHaveLength(beforePages);
    expect(vault.integrityCheck()).toBe('ok');
  });

  it('does not write or bump data_version when reopening a current schema', () => {
    const dir = tempDir();
    const first = Vault.open(dir);
    const second = Vault.open(dir);
    vaults.push(first, second);
    const before = first.status().changeVersion;
    expect(second.status().changeVersion).toBe(before);
    second.close();
    expect(first.status().changeVersion).toBe(before);
  });

  it('adds the CRDT sync_docs table when migrating an existing v3 vault', () => {
    const dir = tempDir();
    const first = openVault(dir);
    const page = first.createPage({ title: 'Keep during migration' });
    first.close();
    const v3 = new DatabaseSync(join(dir, 'al-dafter.sqlite'));
    v3.exec('DROP TABLE sync_docs; PRAGMA user_version = 3');
    v3.close();

    const migrated = openVault(dir);
    expect(migrated.status().schemaVersion).toBe(13);
    expect(migrated.getPage(page.page.id).page.title).toBe('Keep during migration');
    expect(columnNames(migrated, 'sync_docs')).toEqual(['room_id', 'state', 'updated_at']);
    const state = new Uint8Array([9, 8, 7]);
    migrated.setSyncState('abcdefghijklmnopqrstuv', state);
    expect(migrated.getSyncState('abcdefghijklmnopqrstuv')).toEqual(state);
    expect(migrated.integrityCheck()).toBe('ok');
  });

  it('persists breadcrumb blocks through insert and import', () => {
    const vault = openVault();
    const page = vault.createPage({ title: 'Breadcrumb page' });
    const [crumb] = vault.insertBlocks(page.page.id, [{ kind: 'breadcrumb', content: '' }]);
    expect(crumb?.kind).toBe('breadcrumb');
    expect(vault.getPage(page.page.id).blocks.map((block) => block.kind)).toContain('breadcrumb');
    const imported = vault.importPage({ title: 'Imported breadcrumb', blocks: [{ kind: 'breadcrumb', content: '' }] });
    expect(imported.blocks[0]?.kind).toBe('breadcrumb');
  });

  it('supports two processes writing the same WAL database', () => {
    const dir = tempDir();
    const first = Vault.open(dir);
    const second = Vault.open(dir);
    vaults.push(first, second);
    const basePageCount = first.status().pageCount;
    for (let index = 0; index < 20; index += 1) {
      first.createPage({ title: `A${index}` });
      second.createPage({ title: `B${index}` });
    }
    expect(first.status().pageCount).toBe(basePageCount + 40);
    expect(second.status().pageCount).toBe(basePageCount + 40);
    expect(first.integrityCheck()).toBe('ok');
  });

  it('clears reset-to-default block data keys when patch.data replaces them, while preserving data on content-only patches', () => {
    const vault = openVault();
    const page = vault.createPage({ title: 'Color reset persistence' });
    const [block] = vault.insertBlocks(page.page.id, [{
      kind: 'paragraph',
      content: '<p>Styled paragraph</p>',
      data: { textColor: 'red', backgroundColor: 'yellow', color: 'yellow', textAlignment: 'center', textDirection: 'rtl', indent: 2 },
    }]);
    expect(block.data).toMatchObject({
      textColor: 'red',
      backgroundColor: 'yellow',
      color: 'yellow',
      textAlignment: 'center',
      textDirection: 'rtl',
      indent: 2,
    });

    // Content-only update (patch.data omitted) preserves existing metadata.
    const editedContent = vault.updateBlock(block.id, { content: '<p>Edited text</p>', expectedRevision: block.revision });
    expect(editedContent.data).toMatchObject({ textColor: 'red', backgroundColor: 'yellow', indent: 2 });

    // Replacing data with {} (all props reset to default) clears old keys from SQLite.
    const reset = vault.updateBlock(block.id, { content: '<p>Edited text</p>', data: {}, expectedRevision: editedContent.revision });
    expect(reset.data).toEqual({});
    expect(vault.getBlock(block.id).data).toEqual({});

    // Explicitly passing 'default' for colors also normalizes away cleanly.
    const explicitDefault = vault.updateBlock(block.id, {
      data: { textColor: 'default', backgroundColor: 'default', color: 'default' },
      expectedRevision: reset.revision,
    });
    expect(explicitDefault.data).toEqual({});
  });
});
