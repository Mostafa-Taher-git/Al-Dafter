import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Vault } from '../src/shared/data/vault.js';

const dirs: string[] = [];
const vaults: Vault[] = [];

function open(): Vault {
  const dir = mkdtempSync(join(tmpdir(), 'al-dafter-p2p-vault-'));
  dirs.push(dir);
  const vault = Vault.open(dir);
  vaults.push(vault);
  return vault;
}

afterEach(() => {
  for (const vault of vaults.splice(0)) vault.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('P2P SQLite bridge', () => {
  it('persists encrypted-room CRDT state and materializes a workspace snapshot without ID loss', () => {
    const source = open();
    const page = source.createPage({ title: 'Synced page', icon: 'file-text' }).page;
    source.insertBlocks(page.id, [{ kind: 'paragraph', content: '<p>Synced content</p>' }]);
    const database = source.createDatabase({ name: 'Synced DB', pageId: page.id, columns: [{ id: 'title', name: 'Title', type: 'text' }] });
    source.addDatabaseRow(database.id, { title: 'Synced row' });
    source.addComment(page.id, '<p>Synced comment</p>', null);
    const snapshot = source.getWorkspaceSnapshot();

    const target = open();
    target.applyWorkspaceSnapshot(snapshot);
    expect(target.getWorkspaceSnapshot()).toEqual(snapshot);
    expect(target.getPage(page.id).blocks[0]?.content).toBe('<p>Synced content</p>');
    expect(target.getDatabase(database.id).rows[0]?.cells.title).toBe('Synced row');

    const state = new Uint8Array([1, 2, 3, 4, 5]);
    target.setSyncState('abcdefghijklmnopqrstuv', state);
    expect(target.getSyncState('abcdefghijklmnopqrstuv')).toEqual(state);
    expect(target.isP2PInitialized('abcdefghijklmnopqrstuv')).toBe(false);
    target.markP2PInitialized('abcdefghijklmnopqrstuv');
    expect(target.isP2PInitialized('abcdefghijklmnopqrstuv')).toBe(true);
    expect(target.status().schemaVersion).toBe(11);
  });

  it('materializes Home customization into local settings through the workspace snapshot', () => {
    const source = open();
    const home = {
      greeting: 'Welcome back, {name}',
      quickNote: 'Synced note',
      widgets: [
        { id: 'recent', type: 'recent' as const, enabled: true },
        { id: 'tasks', type: 'tasks' as const, enabled: false },
      ],
    };
    source.mergeSetting('app-settings', { theme: 'dark', home }, { theme: 'light' });
    const target = open();
    target.applyWorkspaceSnapshot(source.getWorkspaceSnapshot());
    expect(target.getSetting('app-settings', {})).toMatchObject({ home });
    expect(target.getWorkspaceSnapshot().home).toEqual(home);
  });
});
