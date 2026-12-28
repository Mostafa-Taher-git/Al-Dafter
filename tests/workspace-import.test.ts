import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const insertCalls: Array<{ pageId: string; blocks: Array<{ kind: string; content?: string; data?: Record<string, unknown> }> }> = [];
  const pageCreates: Array<{ id: string; title: string; parentId: string | null }> = [];
  const databaseCreates: Array<Record<string, unknown>> = [];
  let counter = 0;
  return { insertCalls, pageCreates, databaseCreates, nextId: () => `page-${++counter}` };
});

vi.mock('../src/renderer/api', () => ({
  api: {
    pages: {
      create: vi.fn(async (input: { title: string; parentId?: string | null }) => {
        if (input.title.includes('Broken')) throw new Error('synthetic page failure');
        const page = { id: mocks.nextId(), title: input.title, parentId: input.parentId ?? null };
        mocks.pageCreates.push(page);
        return { page, blocks: [], children: [] };
      }),
    },
    blocks: {
      insert: vi.fn(async (pageId: string, blocks: Array<{ kind: string; content?: string; data?: Record<string, unknown> }>) => {
        mocks.insertCalls.push({ pageId, blocks });
        return blocks.map((block, index) => ({ id: `block-${index}`, ...block }));
      }),
    },
    databases: {
      create: vi.fn(async (input: Record<string, unknown>) => {
        mocks.databaseCreates.push(input);
        return { id: `database-${mocks.databaseCreates.length}`, rows: [] };
      }),
    },
  },
}));

vi.mock('../src/renderer/assets', () => ({
  uploadAsset: vi.fn(async (file: File) => `asset:${file.name}`),
}));

import { importWorkspaceZip, insertBlocksChunked, parseNumericCell, stripExportUuid } from '../src/renderer/workspace-import';

/** Minimal stored-entry ZIP writer (the reader never verifies CRC). */
function storedZip(files: Record<string, string | Uint8Array>): Uint8Array {
  const encoder = new TextEncoder();
  const locals: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const names = Object.keys(files);
  for (const name of names) {
    const nameBytes = encoder.encode(name);
    const content = files[name]!;
    const data = typeof content === 'string' ? encoder.encode(content) : content;
    const local = new Uint8Array(30 + nameBytes.length + data.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, 0, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(data, 30 + nameBytes.length);
    locals.push(local);
    const cd = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    cd.set(nameBytes, 46);
    central.push(cd);
    offset += local.length;
  }
  const centralSize = central.reduce((total, part) => total + part.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, names.length, true);
  ev.setUint16(10, names.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  const parts = [...locals, ...central, eocd];
  const output = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let position = 0;
  for (const part of parts) { output.set(part, position); position += part.length; }
  return output;
}

function zipFile(files: Record<string, string | Uint8Array>, name = 'Notion Export.zip'): File {
  return new File([storedZip(files) as BlobPart], name, { type: 'application/zip' });
}

function reset(): void {
  mocks.insertCalls.length = 0;
  mocks.pageCreates.length = 0;
  mocks.databaseCreates.length = 0;
}

describe('Notion importer', () => {
  it('strips Notion 32-hex UUID suffixes from page and folder names', () => {
    expect(stripExportUuid('My Page-1234567890abcdef1234567890abcdef')).toBe('My Page');
    expect(stripExportUuid('صفحتي-abcdefabcdefabcdefabcdefabcdef01.md')).toBe('صفحتي');
    expect(stripExportUuid('Plain Page')).toBe('Plain Page');
  });

  it('inserts a 350+ block page in chunks of at most 150 blocks, in order', async () => {
    reset();
    const lines = Array.from({ length: 360 }, (_, index) => `Paragraph ${index}`).join('\n\n');
    const result = await importWorkspaceZip(zipFile({ 'Big page-1234567890abcdef1234567890abcdef.md': lines }));
    expect(result.warnings).toEqual([]);
    expect(mocks.insertCalls.length).toBe(3);
    for (const call of mocks.insertCalls) expect(call.blocks.length).toBeLessThanOrEqual(150);
    const flat = mocks.insertCalls.flatMap((call) => call.blocks.map((block) => block.content ?? ''));
    expect(flat).toHaveLength(360);
    expect(flat[0]).toContain('Paragraph 0');
    expect(flat[359]).toContain('Paragraph 359');
    expect(flat.map((content) => Number(/Paragraph (\d+)/.exec(content)?.[1]))).toEqual(Array.from({ length: 360 }, (_, index) => index));
  });

  it('chunks a long block list through insertBlocksChunked', async () => {
    reset();
    await insertBlocksChunked('page-chunk', Array.from({ length: 320 }, () => ({ kind: 'paragraph' as const })));
    expect(mocks.insertCalls.map((call) => call.blocks.length)).toEqual([150, 150, 20]);
  });

  it('keeps duplicate-titled subpages in different folders separate', async () => {
    reset();
    await importWorkspaceZip(zipFile({
      'Work/Notes-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.md': 'Work notes body',
      'Life/Notes-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.md': 'Life notes body',
    }));
    const notesPages = mocks.pageCreates.filter((page) => page.title === 'Notes');
    expect(notesPages).toHaveLength(2);
    expect(new Set(notesPages.map((page) => page.id)).size).toBe(2);
    const bodies = mocks.insertCalls.map((call) => ({ pageId: call.pageId, text: call.blocks.map((block) => block.content ?? '').join(' ') }));
    expect(bodies.find((body) => body.pageId === notesPages[0]!.id)?.text).toContain('Work notes body');
    expect(bodies.find((body) => body.pageId === notesPages[1]!.id)?.text).toContain('Life notes body');
  });

  it('resolves UTF-8 Arabic titles and parent folders', async () => {
    reset();
    await importWorkspaceZip(zipFile({
      'مشروعي-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.md': 'Root body',
      'مشروعي/صفحة فرعية-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.md': 'Child body',
    }));
    const root = mocks.pageCreates.find((page) => page.title === 'مشروعي');
    const child = mocks.pageCreates.find((page) => page.title === 'صفحة فرعية');
    expect(root).toBeTruthy();
    expect(child?.parentId).toBe(root?.id);
  });

  it('survives malformed percent sequences in filenames', async () => {
    reset();
    const result = await importWorkspaceZip(zipFile({ '100% done %.md': 'Percent body' }));
    expect(result.warnings).toEqual([]);
    expect(mocks.pageCreates.some((page) => page.title.includes('100%'))).toBe(true);
  });

  it('parses currency numbers in CSV databases', async () => {
    reset();
    await importWorkspaceZip(zipFile({
      'Prices.csv': 'Name,Price,Free\nWidget,"$1,234.50",true\nGadget,"€99.99",false\n',
    }));
    expect(mocks.databaseCreates).toHaveLength(1);
    const database = mocks.databaseCreates[0] as { columns: Array<{ id: string; name: string; type: string }>; rows: Array<Record<string, unknown>> };
    const price = database.columns.find((column) => column.name === 'Price');
    expect(price?.type).toBe('number');
    expect(database.rows[0]?.[price!.id]).toBeCloseTo(1234.5);
    expect(database.rows[1]?.[price!.id]).toBeCloseTo(99.99);
    expect(parseNumericCell('(1,200)')).toBe(-1200);
  });

  it('deduplicates appended media blocks', async () => {
    reset();
    await importWorkspaceZip(zipFile({
      'With image.md': '![photo](photo.png)\n\nSome text',
      'photo.png': new Uint8Array([1, 2, 3, 4]),
    }));
    const images = mocks.insertCalls.flatMap((call) => call.blocks.filter((block) => block.kind === 'image'));
    expect(images).toHaveLength(1);
  });

  it('flattens nested ExportPart ZIP entries', async () => {
    reset();
    const inner = storedZip({ 'Nested page.md': 'Nested body' });
    await importWorkspaceZip(zipFile({
      'Outer page.md': 'Outer body',
      'ExportPart-1.zip': inner,
    }));
    expect(mocks.pageCreates.map((page) => page.title).sort()).toEqual(['Nested page', 'Outer page']);
    expect(mocks.insertCalls.flatMap((call) => call.blocks.map((block) => block.content ?? '')).join(' ')).toContain('Nested body');
  });

  it('recovers from a failing page instead of aborting the whole import', async () => {
    reset();
    const result = await importWorkspaceZip(zipFile({
      'Good page.md': 'Good body',
      'Broken page.md': 'Broken body',
      'Another page.md': 'Another body',
    }));
    expect(result.warnings.some((warning) => warning.includes('Broken page'))).toBe(true);
    expect(mocks.pageCreates.map((page) => page.title)).toEqual(expect.arrayContaining(['Good page', 'Another page']));
    expect(mocks.insertCalls.flatMap((call) => call.blocks.map((block) => block.content ?? '')).join(' ')).toContain('Another body');
  });
});
