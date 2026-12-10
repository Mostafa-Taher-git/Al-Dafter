import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { afterEach, describe, expect, it } from 'vitest';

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
            data: { columns: [{ id: 'c1', name: 'Item', type: 'text' }], rows: [{ id: 'r1', cells: { c1: 'Plain row' } }] },
          },
        }));
        expect((textTable.block as { kind: string }).kind).toBe('textTable');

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
          arguments: { name: 'Agent board', pageId: page.id, viewType: 'board', viewConfig: { boardColumns: ['Todo', 'Done'] }, columns: [{ id: 'title', name: 'Title', type: 'text' }, { id: 'status', name: 'Status', type: 'status', options: ['Todo', 'Done'] }] },
        }));
        const database = createdDatabase.database as { id: string };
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
