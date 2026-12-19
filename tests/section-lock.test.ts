import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { IDBFactory } from 'fake-indexeddb';
import * as Y from 'yjs';
import { describe, expect, it, vi } from 'vitest';
import {
  dedupeSidebarGroups,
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

  it('enforces single-section exclusivity with fail-closed priority for locked sections', async () => {
    const lock = await hashSectionPassword('Exclusive#1');
    const overlapping: SidebarGroup[] = [
      { id: 'private', name: 'Private', pageIds: ['p-shared', 'p-open'] },
      { id: 'group-vault', name: 'Vault', pageIds: ['p-shared', 'p-secret'], passwordLock: lock },
      { id: 'group-work', name: 'Work', pageIds: ['p-open', 'p-work'] },
    ];
    const deduped = dedupeSidebarGroups(overlapping);
    const byId = new Map(deduped.map((g) => [g.id, g]));

    // Locked Vault wins p-shared over earlier unlocked Private.
    expect(byId.get('group-vault')?.pageIds).toEqual(['p-shared', 'p-secret']);
    expect(byId.get('private')?.pageIds).toEqual(['p-open']);
    // Earlier unlocked Private wins p-open over later unlocked Work.
    expect(byId.get('group-work')?.pageIds).toEqual(['p-work']);

    // Even before dedupe, findSectionForPage prefers locked section fail-closed.
    const found = findSectionForPage('p-shared', [{ id: 'p-shared', parentId: null }], overlapping);
    expect(found?.id).toBe('group-vault');
  });

  it('preserves existing section locks when a fresh device pairs into an existing room (both clientID orders)', async () => {
    const vaultLock = await hashSectionPassword('VaultPair#1', 'Vault hint');
    const privateLock = await hashSectionPassword('PrivatePair#2', 'Private hint');

    for (const [clientA, clientB] of [[10, 999999], [999999, 10]] as const) {
      const docA = new Y.Doc();
      const docB = new Y.Doc();
      docA.clientID = clientA;
      docB.clientID = clientB;
      try {
        const snapA = {
          ...emptyWorkspaceSnapshot(),
          workspaceSettings: {
            sidebarGroups: [
              { id: 'private', name: 'Private', pageIds: ['page-a-priv'], passwordLock: privateLock },
              { id: 'group-vault', name: 'Vault', pageIds: ['page-a-secret'], passwordLock: vaultLock },
            ],
          },
        };
        const snapB = {
          ...emptyWorkspaceSnapshot(),
          workspaceSettings: {
            sidebarGroups: [
              { id: 'private', name: 'Private', pageIds: ['page-b-welcome'] },
            ],
          },
        };

        // Peer A initialized first with locked Private + locked Vault; Peer B joins fresh with unlocked Private.
        applySnapshotToDoc(docA, snapA);
        applySnapshotToDoc(docB, snapB);

        // Bidirectional Yjs sync.
        const updateA = Y.encodeStateAsUpdate(docA);
        const updateB = Y.encodeStateAsUpdate(docB);
        Y.applyUpdate(docB, updateA, 'remote');
        Y.applyUpdate(docA, updateB, 'remote');

        const mergedA = snapshotFromDoc(docA).workspaceSettings?.sidebarGroups ?? [];
        const mergedB = snapshotFromDoc(docB).workspaceSettings?.sidebarGroups ?? [];
        expect(mergedA).toEqual(mergedB);

        const vaultGroup = mergedB.find((g) => g.id === 'group-vault');
        const privateGroup = mergedB.find((g) => g.id === 'private');
        expect(vaultGroup?.passwordLock).toEqual(vaultLock);
        expect(vaultGroup?.pageIds).toEqual(['page-a-secret']);
        expect(privateGroup?.passwordLock).toEqual(privateLock);
        expect(privateGroup?.pageIds).toEqual(expect.arrayContaining(['page-a-priv', 'page-b-welcome']));

        // Explicit removal of password lock by Peer A after convergence still propagates to Peer B.
        applySnapshotToDoc(docA, {
          ...emptyWorkspaceSnapshot(),
          workspaceSettings: {
            sidebarGroups: [
              { id: 'private', name: 'Private', pageIds: ['page-a-priv', 'page-b-welcome'] },
              { id: 'group-vault', name: 'Vault', pageIds: ['page-a-secret'], passwordLock: vaultLock },
            ],
          },
        });
        Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA), 'remote');
        const afterUnlockB = snapshotFromDoc(docB).workspaceSettings?.sidebarGroups ?? [];
        expect(afterUnlockB.find((g) => g.id === 'private')?.passwordLock).toBeUndefined();
        expect(afterUnlockB.find((g) => g.id === 'group-vault')?.passwordLock).toEqual(vaultLock);
      } finally {
        docA.destroy();
        docB.destroy();
      }
    }
  });

  it('syncs new sections, page-to-section moves, nested subpages, and locks bidirectionally between Desktop SQLite and Mobile IndexedDB across restarts', async () => {
    const dirDesktop = mkdtempSync(join(tmpdir(), 'al-dafter-desk-sec-'));
    const desktopVault = new Vault(dirDesktop);
    const docDesktop = new Y.Doc();
    const docMobile = new Y.Doc();
    const sharedIdb = new IDBFactory();
    const sharedLocalStorage = new Map<string, string>();
    const mountMobileRuntime = async () => {
      vi.resetModules();
      Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: sharedIdb });
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: {
          getItem: (key: string) => sharedLocalStorage.get(key) ?? null,
          setItem: (key: string, value: string) => sharedLocalStorage.set(key, value),
          removeItem: (key: string) => sharedLocalStorage.delete(key),
        },
      });
      Object.defineProperty(globalThis, 'window', { configurable: true, value: new EventTarget() });
      Object.defineProperty(globalThis, 'document', { configurable: true, value: new EventTarget() });
      const { prepareLocalApi } = await import('../src/renderer/local-api.js');
      return prepareLocalApi();
    };

    try {
      const mobileApi1 = await mountMobileRuntime();

      // 1) Desktop creates new section "Projects", puts existing + new page + nested subpage inside it, and creates locked "Vault".
      const p1 = desktopVault.createPage({ title: 'Roadmap', icon: '🗺️' }).page;
      const p2 = desktopVault.createPage({ title: 'Sprint 1', icon: '⚡' }).page;
      const p2Child = desktopVault.createPage({ title: 'Sprint 1 Notes', icon: '📝', parentId: p2.id }).page;
      const secretPage = desktopVault.createPage({ title: 'Private Keys', icon: '🔐' }).page;
      const vaultLock = await hashSectionPassword('MobileDesktop#77', 'Sync hint');
      desktopVault.mergeSetting('app-settings', {
        sidebarGroups: [
          { id: 'private', name: 'Private', pageIds: [] },
          { id: 'group-projects', name: 'Projects', pageIds: [p1.id, p2.id] },
          { id: 'group-vault', name: 'Vault', pageIds: [secretPage.id], passwordLock: vaultLock },
        ],
      }, {});

      // Sync Desktop -> Mobile.
      applySnapshotToDoc(docDesktop, desktopVault.getWorkspaceSnapshot());
      Y.applyUpdate(docMobile, Y.encodeStateAsUpdate(docDesktop), 'remote');
      await mobileApi1.p2p.apply(snapshotFromDoc(docMobile));

      const mobileSettings1 = await mobileApi1.settings.get<{ sidebarGroups?: SidebarGroup[] }>('app-settings', {});
      const mobilePages1 = await mobileApi1.pages.list();
      expect(mobileSettings1.sidebarGroups?.map((g) => g.name)).toEqual(['Private', 'Projects', 'Vault']);
      expect(mobileSettings1.sidebarGroups?.find((g) => g.id === 'group-projects')?.pageIds).toEqual([p1.id, p2.id].sort());
      expect(mobilePages1.find((p) => p.id === p2Child.id)?.parentId).toBe(p2.id);
      const syncedLock = mobileSettings1.sidebarGroups?.find((g) => g.id === 'group-vault')?.passwordLock;
      expect(syncedLock).toEqual(vaultLock);
      await expect(verifySectionPassword('MobileDesktop#77', syncedLock!)).resolves.toBe(true);

      // 2) Mobile creates a new section "Study", moves Roadmap (p1) from Projects -> Study, adds new mobile page under Study.
      const mobilePage = (await mobileApi1.pages.create({ title: 'Mobile Study Guide', icon: '📘' })).page;
      const updatedMobileGroups: SidebarGroup[] = [
        { id: 'private', name: 'Private', pageIds: [] },
        { id: 'group-projects', name: 'Projects', pageIds: [p2.id] },
        { id: 'group-vault', name: 'Vault', pageIds: [secretPage.id], passwordLock: vaultLock },
        { id: 'group-study', name: 'Study', pageIds: [p1.id, mobilePage.id] },
      ];
      await mobileApi1.settings.merge('app-settings', { sidebarGroups: updatedMobileGroups }, {});

      // Simulate cold Mobile restart (re-hydrate fresh module from IndexedDB/localStorage) BEFORE syncing back!
      await new Promise((resolve) => setTimeout(resolve, 80));
      const mobileApiRestarted = await mountMobileRuntime();
      const restartedMobileSnapshot = await mobileApiRestarted.p2p.snapshot();
      expect(restartedMobileSnapshot.workspaceSettings?.sidebarGroups?.map((g) => g.name)).toEqual(['Private', 'Projects', 'Vault', 'Study']);

      // Sync Mobile -> Desktop.
      applySnapshotToDoc(docMobile, restartedMobileSnapshot);
      Y.applyUpdate(docDesktop, Y.encodeStateAsUpdate(docMobile), 'remote');
      desktopVault.applyWorkspaceSnapshot(snapshotFromDoc(docDesktop));

      const desktopSettingsAfter = desktopVault.getSetting<{ sidebarGroups?: SidebarGroup[] }>('app-settings', {});
      const desktopGroups = desktopSettingsAfter.sidebarGroups ?? [];
      expect(desktopGroups.map((g) => g.name)).toEqual(['Private', 'Projects', 'Vault', 'Study']);
      expect(desktopGroups.find((g) => g.id === 'group-projects')?.pageIds).toEqual([p2.id]);
      expect(desktopGroups.find((g) => g.id === 'group-study')?.pageIds).toEqual([p1.id, mobilePage.id].sort());
      expect(desktopGroups.find((g) => g.id === 'group-vault')?.passwordLock).toEqual(vaultLock);
      expect(desktopVault.listPages().some((p) => p.id === mobilePage.id && p.title === 'Mobile Study Guide')).toBe(true);
    } finally {
      docDesktop.destroy();
      docMobile.destroy();
      desktopVault.close();
      rmSync(dirDesktop, { recursive: true, force: true });
    }
  });
});
