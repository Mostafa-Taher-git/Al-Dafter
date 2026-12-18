import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import {
  findSectionForPage,
  getLockedSectionForDatabase,
  getLockedSectionForPage,
  hashSectionPassword,
  isSectionUnlocked,
  normalizeSectionPasswordLock,
  verifySectionPassword,
} from '../src/shared/section-lock.js';
import { applySnapshotToDoc, emptyWorkspaceSnapshot, snapshotFromDoc } from '../src/shared/crdt.js';
import { Vault } from '../src/shared/data/vault.js';
import type { SidebarGroup } from '../src/shared/types.js';

describe('Section password lock cryptography & hierarchy resolution', () => {
  it('hashes with PBKDF2-SHA256, never stores plaintext, and verifies accurately', async () => {
    await expect(hashSectionPassword('123')).rejects.toThrow(/at least 4/i);
    const lockA = await hashSectionPassword('Secret#2026', 'My hint');
    const lockB = await hashSectionPassword('Secret#2026', 'My hint');

    expect(lockA.salt).toMatch(/^[0-9a-f]{32}$/);
    expect(lockA.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(lockA.iterations).toBeGreaterThanOrEqual(100_000);
    expect(lockA.hint).toBe('My hint');
    expect(lockA.salt).not.toBe(lockB.salt);
    expect(lockA.hash).not.toBe(lockB.hash);
    expect(JSON.stringify(lockA)).not.toContain('Secret#2026');

    await expect(verifySectionPassword('Secret#2026', lockA)).resolves.toBe(true);
    await expect(verifySectionPassword('wrong-password', lockA)).resolves.toBe(false);
    await expect(verifySectionPassword('', lockA)).resolves.toBe(false);
    await expect(verifySectionPassword('Secret#2026', { ...lockA, hash: '0'.repeat(64) })).resolves.toBe(false);
  });

  it('rejects malformed or weakened passwordLock metadata during normalization', async () => {
    const valid = await hashSectionPassword('ValidPass1');
    expect(normalizeSectionPasswordLock(valid)).toEqual(valid);
    expect(normalizeSectionPasswordLock({ ...valid, iterations: 10 })).toBeUndefined();
    expect(normalizeSectionPasswordLock({ ...valid, salt: 'short' })).toBeUndefined();
    expect(normalizeSectionPasswordLock({ ...valid, hash: 'not-hex' })).toBeUndefined();
    expect(normalizeSectionPasswordLock(null)).toBeUndefined();
  });

  it('locks nested subpages at any depth, hosted databases, and re-locks when updatedAt changes', async () => {
    const lockV1 = await hashSectionPassword('FirstPass1');
    const pages = [
      { id: 'root-vault', parentId: null },
      { id: 'child-1', parentId: 'root-vault' },
      { id: 'grandchild-1', parentId: 'child-1' },
      { id: 'public-note', parentId: null },
    ];
    const groups: SidebarGroup[] = [
      { id: 'sec-secret', name: 'Vault', pageIds: ['root-vault'], passwordLock: lockV1 },
      { id: 'sec-open', name: 'Open', pageIds: ['public-note'] },
    ];
    const unlocked = new Map<string, number>();

    // Parent, child, grandchild, and hosted database are ALL locked.
    expect(findSectionForPage('grandchild-1', pages, groups)?.id).toBe('sec-secret');
    expect(getLockedSectionForPage('root-vault', pages, groups, unlocked)?.id).toBe('sec-secret');
    expect(getLockedSectionForPage('child-1', pages, groups, unlocked)?.id).toBe('sec-secret');
    expect(getLockedSectionForPage('grandchild-1', pages, groups, unlocked)?.id).toBe('sec-secret');
    expect(getLockedSectionForDatabase({ pageId: 'grandchild-1' }, pages, groups, unlocked)?.id).toBe('sec-secret');
    expect(getLockedSectionForPage('public-note', pages, groups, unlocked)).toBeNull();
    expect(getLockedSectionForDatabase({ pageId: null }, pages, groups, unlocked)).toBeNull();

    // Unlocking for lockV1.updatedAt unlocks the entire subtree.
    unlocked.set('sec-secret', lockV1.updatedAt);
    expect(isSectionUnlocked(groups[0]!, unlocked)).toBe(true);
    expect(getLockedSectionForPage('grandchild-1', pages, groups, unlocked)).toBeNull();

    // Remote password change bumps updatedAt -> existing session immediately re-locks!
    const lockV2 = { ...(await hashSectionPassword('SecondPass2')), updatedAt: lockV1.updatedAt + 5000 };
    const updatedGroups: SidebarGroup[] = [
      { ...groups[0]!, passwordLock: lockV2 },
      groups[1]!,
    ];
    expect(isSectionUnlocked(updatedGroups[0]!, unlocked)).toBe(false);
    expect(getLockedSectionForPage('grandchild-1', pages, updatedGroups, unlocked)?.id).toBe('sec-secret');
  });

  it('syncs sections and password locks cleanly across peers through Yjs CRDT and SQLite Vault', async () => {
    const dirA = mkdtempSync(join(tmpdir(), 'al-dafter-seclock-a-'));
    const dirB = mkdtempSync(join(tmpdir(), 'al-dafter-seclock-b-'));
    const vaultA = new Vault(dirA);
    const vaultB = new Vault(dirB);
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    try {
      const { page } = vaultA.createPage({ title: 'Top Secret Note', icon: '🔐' });
      const lock = await hashSectionPassword('PeerSync#99', 'Office pin');
      const syncedGroups: SidebarGroup[] = [
        { id: 'sec-private', name: 'Private Vault', pageIds: [page.id], passwordLock: lock },
      ];
      vaultA.mergeSetting('app-settings', { sidebarGroups: syncedGroups }, {});

      // Peer A -> Yjs CRDT update -> Peer B -> Vault B
      applySnapshotToDoc(docA, vaultA.getWorkspaceSnapshot());
      Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));
      const snapB = snapshotFromDoc(docB);
      vaultB.applyWorkspaceSnapshot(snapB);

      const settingsB = vaultB.getSetting<{ sidebarGroups?: SidebarGroup[] }>('app-settings', {});
      expect(settingsB.sidebarGroups).toHaveLength(1);
      expect(settingsB.sidebarGroups?.[0]?.name).toBe('Private Vault');
      expect(settingsB.sidebarGroups?.[0]?.pageIds).toEqual([page.id]);
      expect(settingsB.sidebarGroups?.[0]?.passwordLock).toEqual(lock);

      // Peer B can verify the exact password synced from Peer A.
      await expect(verifySectionPassword('PeerSync#99', settingsB.sidebarGroups![0]!.passwordLock!)).resolves.toBe(true);
      await expect(verifySectionPassword('wrong', settingsB.sidebarGroups![0]!.passwordLock!)).resolves.toBe(false);

      // Ensure empty snapshot with workspaceSettings removes password cleanly on sync.
      const unlockedGroups: SidebarGroup[] = [{ id: 'sec-private', name: 'Private Vault', pageIds: [page.id] }];
      applySnapshotToDoc(docA, { ...emptyWorkspaceSnapshot(), pages: [page], workspaceSettings: { sidebarGroups: unlockedGroups } });
      Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));
      const snapB2 = snapshotFromDoc(docB);
      expect(snapB2.workspaceSettings?.sidebarGroups?.[0]?.passwordLock).toBeUndefined();
    } finally {
      docA.destroy();
      docB.destroy();
      vaultA.close();
      vaultB.close();
      rmSync(dirA, { recursive: true, force: true });
      rmSync(dirB, { recursive: true, force: true });
    }
  });
});
