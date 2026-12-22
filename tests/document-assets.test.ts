import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { ASSET_CHUNK_BYTES, MAX_ATTACHMENT_SIZE, MAX_AUTO_SYNC_SIZE } from '../src/shared/asset-limits.js';
import { detectFileFormat, inspectFileSignature, isSafeOpenInAppExtension } from '../src/shared/file-signatures.js';
import { applySnapshotToDoc, emptyWorkspaceSnapshot, snapshotFromDoc } from '../src/shared/crdt.js';
import { Vault } from '../src/shared/data/vault.js';

function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

describe('File signature inspection & safe Open-in-App allowlist', () => {
  it('detects PDF, PSD dimensions from 26-byte header, AI PDF-compatibility, Office, and Adobe formats', () => {
    const pdfHead = Buffer.from('%PDF-1.7\n1 0 obj', 'ascii');
    const pdfFmt = detectFileFormat('book.pdf', 'application/pdf', pdfHead);
    expect(pdfFmt.family).toBe('pdf');
    expect(pdfFmt.signature).toBe('pdf');
    expect(pdfFmt.defaultDesktopMode).toBe('inline');
    expect(pdfFmt.defaultMobileMode).toBe('card');

    // Adobe Illustrator saved with PDF compatibility
    const aiFmt = detectFileFormat('brand.ai', '', pdfHead);
    expect(aiFmt.family).toBe('illustrator');
    expect(aiFmt.badge).toBe('Ai');
    expect(aiFmt.signature).toBe('pdf');
    expect(aiFmt.supportsInlineView).toBe(true);

    // Real 26-byte Photoshop 8BPS header: 3840x2160, 4 channels, 8-bit RGB (mode 3)
    const psdHead = Buffer.alloc(26);
    psdHead.write('8BPS', 0, 'ascii');
    psdHead.writeUInt16BE(1, 4);
    psdHead.writeUInt16BE(4, 12);
    psdHead.writeUInt32BE(2160, 14);
    psdHead.writeUInt32BE(3840, 18);
    psdHead.writeUInt16BE(8, 22);
    psdHead.writeUInt16BE(3, 24);
    const sig = inspectFileSignature(psdHead);
    expect(sig.signature).toBe('psd');
    expect(sig.psdHeader).toMatchObject({
      version: 1,
      width: 3840,
      height: 2160,
      channels: 4,
      depth: 8,
      colorMode: 'RGB',
      estimatedRgbaBytes: 3840 * 2160 * 4,
    });
    const psdFmt = detectFileFormat('hero.psd', '', psdHead);
    expect(psdFmt.family).toBe('photoshop');
    expect(psdFmt.badge).toBe('Ps');
    expect(psdFmt.defaultDesktopMode).toBe('inline');
    expect(psdFmt.defaultMobileMode).toBe('card');

    expect(detectFileFormat('report.docx').family).toBe('word');
    expect(detectFileFormat('budget.xlsx').family).toBe('excel');
    expect(detectFileFormat('pitch.pptx').family).toBe('powerpoint');
    expect(detectFileFormat('layout.indd').badge).toBe('Id');
    expect(detectFileFormat('proto.xd').badge).toBe('Xd');
    expect(detectFileFormat('intro.aep').badge).toBe('Ae');
    expect(detectFileFormat('edit.prproj').badge).toBe('Pr');
  });

  it('strictly allows safe document/creative extensions and blocks executable/script/HTML extensions', () => {
    for (const safe of ['doc.pdf', 'report.docx', 'sheet.xlsx', 'deck.pptx', 'art.psd', 'logo.ai', 'book.indd', 'ui.xd', 'clip.aep', 'cut.prproj']) {
      expect(isSafeOpenInAppExtension(safe), safe).toBe(true);
    }
    for (const dangerous of ['run.exe', 'setup.msi', 'script.bat', 'cmd.cmd', 'hack.ps1', 'evil.vbs', 'shell.sh', 'page.html', 'app.js', 'link.lnk', 'noext']) {
      expect(isSafeOpenInAppExtension(dangerous), dangerous).toBe(false);
    }
  });
});

describe('SQLite v13 Binary BLOB Asset Storage & Sync Limits', () => {
  it('stores binary Uint8Array chunks in asset_chunks, verifies SHA-256, and preserves oversized (>16MB) local attachments across P2P snapshot apply', () => {
    const dir = mkdtempSync(join(tmpdir(), 'al-dafter-bin-assets-'));
    const vault = Vault.open(dir);
    try {
      // 1) Normal binary asset (<= 16 MB) written as raw Uint8Array chunks -> synced in snapshot.
      const smallBytes = Buffer.alloc(ASSET_CHUNK_BYTES + 1234, 0x42);
      const smallId = sha256Hex(smallBytes);
      vault.putAssetChunk({ id: smallId, mime: 'application/pdf', size: smallBytes.byteLength, index: 0, chunk: smallBytes.subarray(0, ASSET_CHUNK_BYTES) });
      vault.putAssetChunk({ id: smallId, mime: 'application/pdf', size: smallBytes.byteLength, index: 1, chunk: smallBytes.subarray(ASSET_CHUNK_BYTES) });

      const readSmall = vault.getAssetBinary(smallId);
      expect(readSmall?.bytes.equals(smallBytes)).toBe(true);
      const smallSnap = vault.getWorkspaceSnapshot();
      expect(smallSnap.assets?.some((a) => a.id === smallId)).toBe(true);

      // Verify 64 KiB binary chunks round-trip cleanly through Yjs CRDT without hitting the old 32,768-char cap.
      const doc = new Y.Doc();
      applySnapshotToDoc(doc, smallSnap);
      const synced = snapshotFromDoc(doc);
      const syncedAsset = synced.assets?.find((a) => a.id === smallId);
      expect(syncedAsset).toBeDefined();
      expect(syncedAsset?.chunks.length).toBe(2);
      expect(Buffer.concat(syncedAsset!.chunks.map((c) => Buffer.from(c, 'base64'))).equals(smallBytes)).toBe(true);

      // 2) Oversized local attachment (17 MiB > MAX_AUTO_SYNC_SIZE, <= MAX_ATTACHMENT_SIZE)
      const largeSize = MAX_AUTO_SYNC_SIZE + ASSET_CHUNK_BYTES;
      expect(largeSize).toBeLessThanOrEqual(MAX_ATTACHMENT_SIZE);
      const largeBytes = Buffer.alloc(largeSize, 0x2a);
      const largeId = sha256Hex(largeBytes);
      const totalChunks = Math.ceil(largeSize / ASSET_CHUNK_BYTES);
      for (let i = 0; i < totalChunks; i += 1) {
        vault.putAssetChunk({
          id: largeId,
          mime: 'application/pdf',
          size: largeSize,
          index: i,
          chunk: largeBytes.subarray(i * ASSET_CHUNK_BYTES, Math.min(largeSize, (i + 1) * ASSET_CHUNK_BYTES)),
        });
      }

      // Excluded from automatic P2P snapshot (so WebRTC/Yjs stays light), yet fully readable locally!
      const snap = vault.getWorkspaceSnapshot();
      expect(snap.assets?.some((a) => a.id === largeId)).toBe(false);
      expect(vault.getAssetBinary(largeId)?.size).toBe(largeSize);

      // Applying an incoming P2P snapshot that lacks the oversized asset MUST NOT delete the local 17 MiB attachment!
      vault.applyWorkspaceSnapshot(emptyWorkspaceSnapshot());
      expect(vault.getAssetBinary(smallId)).toBeNull();
      expect(vault.getAssetBinary(largeId)?.size).toBe(largeSize);
    } finally {
      vault.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
