import 'fake-indexeddb/auto';
import { strFromU8, strToU8, unzipSync } from 'fflate';
import { beforeEach, describe, expect, it } from 'vitest';
import { localApi, prepareLocalApi } from '../src/renderer/local-api.js';
import { importVaultEntries } from '../src/renderer/workspace-import.js';
import { exportVaultAsMarkdownZip } from '../src/renderer/markdown-export.js';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    clear() { map.clear(); },
    getItem(key: string) { return map.get(key) ?? null; },
    key(index: number) { return Array.from(map.keys())[index] ?? null; },
    removeItem(key: string) { map.delete(key); },
    setItem(key: string, value: string) { map.set(key, String(value)); },
  };
}

describe('Obsidian-grade Markdown vault import & export', () => {
  beforeEach(async () => {
    Object.defineProperty(globalThis, 'localStorage', { value: createMemoryStorage(), configurable: true });
    Object.defineProperty(globalThis, 'window', {
      value: {
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        dispatchEvent: () => true,
        open: () => null,
      },
      configurable: true,
    });
    Object.defineProperty(globalThis, 'document', {
      value: {
        visibilityState: 'visible',
        addEventListener: () => undefined,
        documentElement: { style: { zoom: '' } },
      },
      configurable: true,
    });
    await prepareLocalApi();
  });

  it('imports a multi-folder Obsidian vault with YAML frontmatter, aliases, preserved-case wikilinks, in-place PNG/PDF/MP3 embeds, footnotes, partial tasks, and exports back to Markdown ZIP', async () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
    const pdfBytes = strToU8('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF');
    const mp3Bytes = new Uint8Array([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);

    const alphaMd = `---
title: Alpha Research
aliases:
  - AlphaAlias
tags: [science, obsidian]
status: Active
---

# Alpha Research

See [[Beta Note]] and also check [[MissingPage]] with preserved case.
Here is an ==important highlight== and hidden %%secret comment%% text[^1].

![[photo.png|300]]

> [!tip] Key Insight
> Keep everything offline-first.

- [x] Finished step
- [/] In progress step
- [-] Canceled step

3. Starts at three
4. Continues at four

![[guide.pdf]]

![[voice.mp3]]

\`\`\`mermaid
graph TD
  A --> B
\`\`\`

[^1]: Footnote explanation text.
`;

    const betaMd = `---
tags:
  - linking
---

Back to [[AlphaAlias]] and relative link [Alpha File](./Alpha.md).
`;

    const result = await importVaultEntries(
      [
        { path: 'MyVault/.obsidian/workspace.json', data: strToU8('{"ignored":true}') },
        { path: 'MyVault/Projects/Alpha.md', data: strToU8(alphaMd) },
        { path: 'MyVault/Projects/Beta Note.md', data: strToU8(betaMd) },
        { path: 'MyVault/Attachments/photo.png', data: pngBytes },
        { path: 'MyVault/Attachments/guide.pdf', data: pdfBytes },
        { path: 'MyVault/Attachments/voice.mp3', data: mp3Bytes },
      ],
      'MyVault',
      undefined,
      localApi,
    );

    expect(result.folders).toBe(1); // Projects (Attachments has no notes -> no empty folder page!)
    expect(result.pages).toBe(2);
    expect(result.assets).toBe(3);
    expect(result.resolvedLinks).toBeGreaterThanOrEqual(3); // Beta Note + AlphaAlias + Alpha.md
    expect(result.warnings).toEqual([]);

    const allPages = await localApi.pages.list();
    const folderPage = allPages.find((p) => p.title === 'Projects');
    const alphaPage = allPages.find((p) => p.title === 'Alpha Research');
    const betaPage = allPages.find((p) => p.title === 'Beta Note');
    expect(folderPage).toBeDefined();
    expect(alphaPage?.parentId).toBe(folderPage!.id);
    expect(betaPage?.parentId).toBe(folderPage!.id);

    const alphaDetail = await localApi.pages.get(alphaPage!.id);
    const alphaJoined = alphaDetail.blocks.map((b) => b.content).join('\n');

    // No raw YAML <hr>, no raw [[ or ![[ left behind, no secret Obsidian comments leaked.
    expect(alphaJoined).not.toContain('[[');
    expect(alphaJoined).not.toContain('![[');
    expect(alphaJoined).not.toContain('secret comment');
    // Preserved case on unresolved wikilink!
    expect(alphaJoined).toContain('MissingPage');
    // Frontmatter summary preserved cleanly as metadata callout.
    expect(alphaDetail.blocks[0]!.kind).toBe('callout');
    expect(alphaDetail.blocks[0]!.content).toContain('#science');
    expect(alphaDetail.blocks[0]!.content).toContain('status: Active');

    // Resolved wikilink points to Beta Note page id.
    expect(alphaJoined).toContain(`data-page-id="${betaPage!.id}"`);

    // Highlight preserved.
    expect(alphaJoined).toContain('important highlight');

    // Callout preserved.
    expect(alphaDetail.blocks.some((b) => b.kind === 'callout' && b.content.includes('Key Insight'))).toBe(true);

    // Partial tasks preserved.
    const checklistBlocks = alphaDetail.blocks.filter((b) => b.kind === 'checklist');
    expect(checklistBlocks).toHaveLength(3);
    expect(checklistBlocks[0]!.checked).toBe(true);
    expect(checklistBlocks[1]!.content).toContain('◐');
    expect(checklistBlocks[2]!.content).toContain('✕');

    // Ordered list start number preserved.
    const numberedBlocks = alphaDetail.blocks.filter((b) => b.kind === 'numbered');
    expect(numberedBlocks[0]!.data.start).toBe(3);

    // Embedded attachments placed IN PLACE (image before callout/checklist, PDF & MP3 after numbered list)
    // AND stored with their exact ORIGINAL binary bytes + MIME!
    const imageIdx = alphaDetail.blocks.findIndex((b) => b.kind === 'image');
    const calloutIdx = alphaDetail.blocks.findIndex((b) => b.kind === 'callout' && b.content.includes('Key Insight'));
    const pdfIdx = alphaDetail.blocks.findIndex((b) => b.kind === 'file');
    const audioIdx = alphaDetail.blocks.findIndex((b) => b.kind === 'audio');
    const mermaidIdx = alphaDetail.blocks.findIndex((b) => b.kind === 'mermaid');
    expect(imageIdx).toBeGreaterThan(0);
    expect(imageIdx).toBeLessThan(calloutIdx);
    expect(pdfIdx).toBeGreaterThan(calloutIdx);
    expect(audioIdx).toBeGreaterThan(pdfIdx);
    expect(mermaidIdx).toBeGreaterThan(audioIdx);

    const imgUrl = String(alphaDetail.blocks[imageIdx]!.data.url);
    expect(imgUrl).toMatch(/^asset:[a-f0-9]{64}$/);
    expect(alphaDetail.blocks[imageIdx]!.data.width).toBe(300);
    const storedPng = await localApi.assets.getBytes(imgUrl.slice('asset:'.length));
    expect(storedPng?.mime).toBe('image/png');
    expect(storedPng?.bytes).toEqual(pngBytes);

    const pdfUrl = String(alphaDetail.blocks[pdfIdx]!.data.fileData);
    const storedPdf = await localApi.assets.getBytes(pdfUrl.slice('asset:'.length));
    expect(storedPdf?.mime).toBe('application/pdf');
    expect(storedPdf?.bytes).toEqual(pdfBytes);

    const audioUrl = String(alphaDetail.blocks[audioIdx]!.data.url);
    const storedMp3 = await localApi.assets.getBytes(audioUrl.slice('asset:'.length));
    expect(storedMp3?.mime).toBe('audio/mpeg');
    expect(storedMp3?.bytes).toEqual(mp3Bytes);

    // Footnote appended cleanly.
    expect(alphaJoined).toContain('Footnote explanation text.');

    // Beta Note resolved both [[AlphaAlias]] (YAML alias!) and relative link ./Alpha.md!
    const betaDetail = await localApi.pages.get(betaPage!.id);
    const betaJoined = betaDetail.blocks.map((b) => b.content).join('\n');
    expect(betaJoined).not.toContain('[[');
    expect(betaJoined).toContain(`data-page-id="${alphaPage!.id}"`);

    // Full-vault Obsidian Markdown ZIP export preserves folder tree, frontmatter, [[wikilinks]], and attachments!
    const exported = await exportVaultAsMarkdownZip({ targetApi: localApi });
    expect(exported.pages).toBeGreaterThanOrEqual(3);
    expect(exported.assets).toBeGreaterThanOrEqual(3);
    const files = unzipSync(exported.bytes);
    const alphaExportedPath = Object.keys(files).find((k) => k.endsWith('Projects/Alpha Research.md'));
    expect(alphaExportedPath).toBeDefined();
    const exportedMd = strFromU8(files[alphaExportedPath!]!);
    expect(exportedMd).toContain('title: Alpha Research');
    expect(exportedMd).toContain('[[Beta Note]]');
    expect(exportedMd).toContain('==important highlight==');
    expect(exportedMd).toContain('3. Starts at three');
    expect(exportedMd).toContain('```mermaid');
    expect(exportedMd).toContain('![[attachments/photo.png]]');
    expect(exportedMd).toContain('![[attachments/guide.pdf]]');
    expect(Object.keys(files)).toContain('attachments/photo.png');
    expect(Object.keys(files)).toContain('attachments/guide.pdf');
    expect(files['attachments/photo.png']).toEqual(pngBytes);
  });
});
