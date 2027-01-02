import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { afterEach, describe, expect, it } from 'vitest';
import { Vault } from '../src/shared/data/vault.js';
import { hashSectionPassword } from '../src/shared/section-lock.js';
import { parseExTableData } from '../src/renderer/components/editor/ex-table-engine.js';

const dirs: string[] = [];
const bin = join(process.cwd(), 'bin', 'al-dafter-mcp.js');

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'al-dafter-mcp-'));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function data(result: { content?: unknown }): Record<string, unknown> {
  const content = result.content as Array<{ type: string; text?: string }>;
  const text = content.find((block) => block.type === 'text')?.text;
  if (!text) throw new Error('Tool returned no text content.');
  return JSON.parse(text) as Record<string, unknown>;
}

for (const era of ['legacy', 'modern'] as const) {
  describe(`MCP ${era}`, () => {
    it('lists and exercises every tool over real stdio', async () => {
      const client = new Client(
        { name: 'al-dafter-test', version: '1.0.0' },
        era === 'modern'
          ? { versionNegotiation: { mode: { pin: '2026-07-28' } } }
          : { versionNegotiation: { mode: 'legacy' } },
      );
      const transport = new StdioClientTransport({
        command: process.execPath,
        args: [bin],
        cwd: process.cwd(),
        env: { ...getDefaultEnvironment(), AL_DAFTER_DATA_DIR: tempDir() },
        stderr: 'pipe',
      });

      try {
        await client.connect(transport);
        expect(client.getProtocolEra()).toBe(era);
        const { tools } = await client.listTools();
        expect(tools).toHaveLength(24);
        expect(tools.every((tool) => tool.name.startsWith('al_dafter_'))).toBe(true);

        const status = data(await client.callTool({ name: 'al_dafter_status', arguments: {} }));
        expect(status.integrity).toBe('ok');

        const created = data(await client.callTool({
          name: 'al_dafter_create_page',
          arguments: { title: `صفحة ${era}`, content: '# فكرة\n\nنص أولي', icon: '📄', cover: '/covers/notes-books.jpg', coverPosition: 'center' },
        }));
        const page = created.page as { id: string; revision: number };
        expect(page.id).toBeTruthy();

        const appended = data(await client.callTool({
          name: 'al_dafter_append_block',
          arguments: { pageId: page.id, kind: 'checklist', content: 'مهمة من الوكيل' },
        }));
        const block = appended.block as { id: string; revision: number };
        expect(block.id).toBeTruthy();

        const columns = data(await client.callTool({
          name: 'al_dafter_append_block',
          arguments: { pageId: page.id, kind: 'columnList', data: { columns: [{ id: 'left', width: 50 }, { id: 'right', width: 50 }] } },
        }));
        expect((columns.block as { kind: string }).kind).toBe('columnList');

        const textTable = data(await client.callTool({
          name: 'al_dafter_append_block',
          arguments: {
            pageId: page.id,
            kind: 'textTable',
            data: {
              rowBase: 1,
              name: 'Consoles EX',
              activeSheetId: 'ps',
              sheets: [
                {
                  id: 'ps',
                  name: 'PS',
                  columns: [
                    { id: 'c1', name: 'Name', type: 'text' },
                    { id: 'c2', name: 'Count', type: 'number' },
                  ],
                  rows: [{ id: 'r1', cells: { c1: 'PS5', c2: '2' } }],
                },
                {
                  id: 'xb',
                  name: 'Xbox',
                  columns: [
                    { id: 'c1', name: 'Name', type: 'text' },
                    { id: 'c2', name: 'Total', type: 'number' },
                  ],
                  rows: [{ id: 'r1', cells: { c1: 'Total', c2: '=PS!B1+1' } }],
                },
              ],
            },
          },
        }));
        const exBlock = textTable.block as { kind: string; data: { table?: string } };
        expect(exBlock.kind).toBe('textTable');
        expect(typeof exBlock.data.table).toBe('string');
        const parsedEx = parseExTableData(exBlock.data.table!);
        expect(parsedEx.name).toBe('Consoles EX');
        expect(parsedEx.sheets.map((s) => s.name)).toEqual(['PS', 'Xbox']);
        expect(parsedEx.sheets[1]!.rows[0]!.cells.c2).toBe('=PS!B1+1');

        await client.callTool({
          name: 'al_dafter_update_block',
          arguments: { blockId: block.id, content: 'مهمة محدّثة', checked: true, expectedRevision: block.revision },
        });
        const fetched = data(await client.callTool({ name: 'al_dafter_get_page', arguments: { pageId: page.id } }));
        expect((fetched.blocks as unknown[]).length).toBe(4);

        const fetchedPage = fetched.page as { id: string; revision: number };
        const updatedPage = await client.callTool({
          name: 'al_dafter_update_page',
          arguments: { pageId: page.id, title: `صفحة ${era} محدثة`, favorite: true, expectedRevision: fetchedPage.revision },
        });
        expect(updatedPage.isError).not.toBe(true);
        const child = data(await client.callTool({
          name: 'al_dafter_create_page', arguments: { title: 'ابن', parentId: page.id },
        }));
        const childPage = child.page as { id: string };
        await client.callTool({ name: 'al_dafter_move_page', arguments: { pageId: childPage.id, parentId: null } });
        await client.callTool({ name: 'al_dafter_trash_page', arguments: { pageId: page.id } });
        await client.callTool({ name: 'al_dafter_restore_page', arguments: { pageId: page.id } });
        await client.callTool({ name: 'al_dafter_delete_block', arguments: { blockId: block.id } });

        const listed = data(await client.callTool({ name: 'al_dafter_list_pages', arguments: {} }));
        expect((listed.pages as unknown[]).length).toBeGreaterThanOrEqual(3);
        const paged = data(await client.callTool({ name: 'al_dafter_list_pages', arguments: { limit: 2, offset: 0 } }));
        expect((paged.pages as unknown[]).length).toBe(2);
        expect(Number(paged.total)).toBeGreaterThanOrEqual(3);
        const searched = data(await client.callTool({ name: 'al_dafter_search_pages', arguments: { query: 'فكره' } }));
        expect((searched.results as unknown[]).length).toBeGreaterThan(0);

        const databases = data(await client.callTool({ name: 'al_dafter_list_databases', arguments: {} }));
        expect((databases.databases as unknown[]).length).toBeGreaterThan(0);
        const createdDatabase = data(await client.callTool({
          name: 'al_dafter_create_database',
          arguments: {
            name: 'Agent board',
            pageId: page.id,
            viewType: 'board',
            viewConfig: { boardColumns: ['Todo', 'Done'] },
            columns: [
              { id: 'title', name: 'Title', type: 'text', icon: 'file-text', wrap: true },
              { id: 'status', name: 'Status', type: 'status', options: ['Todo', 'Done'], optionColors: { Todo: 'blue', Done: 'green' } },
              { id: 'progress', name: 'Progress', type: 'number', format: 'percent', showAs: 'bar', barColor: 'green', barDivideBy: 100 },
            ],
          },
        }));
        const database = createdDatabase.database as { id: string; columns: Array<{ id: string; showAs?: string; optionColors?: Record<string, string> }> };
        expect(database.columns.find((c) => c.id === 'progress')?.showAs).toBe('bar');
        expect(database.columns.find((c) => c.id === 'status')?.optionColors?.Done).toBe('green');
        const row = data(await client.callTool({
          name: 'al_dafter_add_database_row',
          arguments: { databaseId: database.id, cells: { title: 'صف الوكيل', status: 'جديد' }, appearance: { icon: '🤖', cover: '/covers/course-calculus.jpg' } },
        }));
        const rowRecord = row.row as { id: string; revision: number };
        expect(rowRecord.id).toBeTruthy();
        await client.callTool({ name: 'al_dafter_get_database', arguments: { databaseId: database.id } });
        await client.callTool({ name: 'al_dafter_set_database_view', arguments: { databaseId: database.id, viewType: 'gallery', viewConfig: { cover: 'cover' } } });
        const invalidView = await client.callTool({ name: 'al_dafter_set_database_view', arguments: { databaseId: database.id, viewType: 'board', viewConfig: { boardColumns: 'Todo' } } });
        expect(invalidView.isError).toBe(true);
        await client.callTool({
          name: 'al_dafter_update_database_row',
          arguments: { rowId: rowRecord.id, cells: { title: 'صف محدث', status: 'قيد العمل' }, expectedRevision: rowRecord.revision, appearance: { icon: '✅' } },
        });
        await client.callTool({ name: 'al_dafter_list_comments', arguments: { pageId: page.id } });
        const comment = data(await client.callTool({ name: 'al_dafter_add_comment', arguments: { pageId: page.id, content: 'تعليق محلي' } }));
        const commentRecord = comment.comment as { id: string };
        await client.callTool({ name: 'al_dafter_update_comment', arguments: { commentId: commentRecord.id, content: 'تعليق محدث' } });
        await client.callTool({ name: 'al_dafter_delete_comment', arguments: { commentId: commentRecord.id } });
        const deletedRow = await client.callTool({ name: 'al_dafter_delete_database_row', arguments: { rowId: rowRecord.id } });
        expect(deletedRow.isError).not.toBe(true);

        const invalid = await client.callTool({
          name: 'al_dafter_create_page', arguments: { title: '' },
        });
        expect(invalid.isError).toBe(true);
      } finally {
        await client.close();
      }
    }, 30000);
  });
}

describe('MCP section password lock enforcement', () => {
  it('excludes and blocks pages, child pages, blocks, comments, and databases inside password-locked sections', async () => {
    const dir = tempDir();
    const vault = Vault.open(dir);
    let secretPageId = '';
    let childPageId = '';
    let secretBlockId = '';
    let secretDbId = '';
    let secretRowId = '';
    let secretCommentId = '';
    let publicPageId = '';
    try {
      const secret = vault.createPage({ title: 'Locked Vault Dossier', icon: '🔐' });
      secretPageId = secret.page.id;
      const [blk] = vault.insertBlocks(secretPageId, [{ kind: 'paragraph', content: '<p>TOP_SECRET_MCP_CANARY_98765</p>' }]);
      secretBlockId = blk!.id;
      const child = vault.createPage({ title: 'Locked Nested Child', parentId: secretPageId });
      childPageId = child.page.id;
      vault.insertBlocks(childPageId, [{ kind: 'paragraph', content: '<p>CHILD_SECRET_CANARY_54321</p>' }]);
      const db = vault.createDatabase({ name: 'Locked Secrets DB', pageId: secretPageId, viewType: 'table' });
      secretDbId = db.id;
      secretRowId = vault.addDatabaseRow(secretDbId, { title: 'Secret Row' }).id;
      secretCommentId = vault.addComment(secretPageId, 'Secret comment text').id;

      const pub = vault.createPage({ title: 'Public Notes', icon: '📄' });
      publicPageId = pub.page.id;
      vault.insertBlocks(publicPageId, [{ kind: 'paragraph', content: '<p>PUBLIC_CANARY_11111</p>' }]);

      const lock = await hashSectionPassword('supersecret');
      vault.setSetting('app-settings', {
        sidebarGroups: [
          { id: 'sec-locked', name: 'Private Vault', pageIds: [secretPageId], passwordLock: lock },
        ],
      });
    } finally {
      vault.close();
    }

    const client = new Client({ name: 'al-dafter-lock-test', version: '1.0.0' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [bin],
      cwd: process.cwd(),
      env: { ...getDefaultEnvironment(), AL_DAFTER_DATA_DIR: dir },
      stderr: 'pipe',
    });

    try {
      await client.connect(transport);
      // List & search must exclude locked pages & child pages while returning public pages.
      const listed = data(await client.callTool({ name: 'al_dafter_list_pages', arguments: {} }));
      const listedIds = (listed.pages as Array<{ id: string }>).map((p) => p.id);
      expect(listedIds).toContain(publicPageId);
      expect(listedIds).not.toContain(secretPageId);
      expect(listedIds).not.toContain(childPageId);

      const searchSecret = data(await client.callTool({ name: 'al_dafter_search_pages', arguments: { query: 'TOP_SECRET_MCP_CANARY_98765' } }));
      expect(searchSecret.results).toEqual([]);
      const searchChild = data(await client.callTool({ name: 'al_dafter_search_pages', arguments: { query: 'CHILD_SECRET_CANARY_54321' } }));
      expect(searchChild.results).toEqual([]);
      const searchPublic = data(await client.callTool({ name: 'al_dafter_search_pages', arguments: { query: 'PUBLIC_CANARY_11111' } }));
      expect((searchPublic.results as unknown[]).length).toBe(1);

      // Direct read & write tools on locked pages/children/blocks/comments/databases must fail closed.
      for (const call of [
        { name: 'al_dafter_get_page', arguments: { pageId: secretPageId } },
        { name: 'al_dafter_get_page', arguments: { pageId: childPageId } },
        { name: 'al_dafter_update_page', arguments: { pageId: secretPageId, title: 'Hijacked' } },
        { name: 'al_dafter_create_page', arguments: { title: 'Under locked', parentId: secretPageId } },
        { name: 'al_dafter_move_page', arguments: { pageId: secretPageId, parentId: null } },
        { name: 'al_dafter_move_page', arguments: { pageId: publicPageId, parentId: secretPageId } },
        { name: 'al_dafter_trash_page', arguments: { pageId: secretPageId } },
        { name: 'al_dafter_append_block', arguments: { pageId: secretPageId, kind: 'paragraph', content: 'Injected' } },
        { name: 'al_dafter_update_block', arguments: { blockId: secretBlockId, content: 'Injected' } },
        { name: 'al_dafter_delete_block', arguments: { blockId: secretBlockId } },
        { name: 'al_dafter_get_database', arguments: { databaseId: secretDbId } },
        { name: 'al_dafter_add_database_row', arguments: { databaseId: secretDbId, cells: { title: 'Injected' } } },
        { name: 'al_dafter_update_database_row', arguments: { rowId: secretRowId, cells: { title: 'Injected' } } },
        { name: 'al_dafter_delete_database_row', arguments: { rowId: secretRowId } },
        { name: 'al_dafter_list_comments', arguments: { pageId: secretPageId } },
        { name: 'al_dafter_add_comment', arguments: { pageId: secretPageId, content: 'Injected' } },
        { name: 'al_dafter_update_comment', arguments: { commentId: secretCommentId, content: 'Injected' } },
        { name: 'al_dafter_delete_comment', arguments: { commentId: secretCommentId } },
      ]) {
        const res = await client.callTool(call);
        expect(res.isError, `${call.name} should reject locked section`).toBe(true);
      }

      const dbs = data(await client.callTool({ name: 'al_dafter_list_databases', arguments: {} }));
      expect((dbs.databases as Array<{ id: string }>).map((d) => d.id)).not.toContain(secretDbId);
    } finally {
      await client.close();
    }
  }, 30000);
});

describe('MCP local access pause toggle', () => {
  it('immediately blocks tool calls when mcpEnabled is false and resumes when re-enabled', async () => {
    const dir = tempDir();
    const vault = Vault.open(dir);
    try {
      vault.setSetting('app-settings', { mcpEnabled: false });
    } finally {
      vault.close();
    }

    const client = new Client({ name: 'al-dafter-pause-test', version: '1.0.0' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [bin],
      cwd: process.cwd(),
      env: { ...getDefaultEnvironment(), AL_DAFTER_DATA_DIR: dir },
      stderr: 'pipe',
    });

    try {
      await client.connect(transport);
      const blockedStatus = await client.callTool({ name: 'al_dafter_status', arguments: {} });
      expect(blockedStatus.isError).toBe(true);
      const blockedText = ((blockedStatus.content as Array<{ text?: string }>)[0]?.text ?? '').toLowerCase();
      expect(blockedText).toContain('paused');

      const blockedList = await client.callTool({ name: 'al_dafter_list_pages', arguments: {} });
      expect(blockedList.isError).toBe(true);

      // Re-enable in local SQLite settings and verify immediate resumption with zero restart.
      const v2 = Vault.open(dir);
      try {
        v2.setSetting('app-settings', { mcpEnabled: true });
      } finally {
        v2.close();
      }
      const resumed = data(await client.callTool({ name: 'al_dafter_status', arguments: {} }));
      expect(resumed.integrity).toBe('ok');
    } finally {
      await client.close();
    }
  }, 30000);
});
