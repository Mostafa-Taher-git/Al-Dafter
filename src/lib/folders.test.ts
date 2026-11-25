import { describe, expect, it } from 'vitest';
import type { Folder } from './types';
import { buildFolderTree, flattenFolderTree, folderPath, folderSubtreeIds } from './folders';

function folder(id: string, parentId: string | null, name: string, position = 0): Folder {
  return {
    id,
    spaceId: 'space',
    parentId,
    name,
    position,
    createdAt: 0,
    updatedAt: 0,
    deletedAt: null,
  };
}

describe('buildFolderTree', () => {
  it('nests children under their parents and keeps sort order', () => {
    const tree = buildFolderTree([
      folder('b', null, 'B', 2),
      folder('a', null, 'A', 1),
      folder('a1', 'a', 'A1'),
      folder('a2', 'a', 'A2', 1),
    ]);
    expect(tree.map((n) => n.folder.name)).toEqual(['A', 'B']);
    expect(tree[0].children.map((n) => n.folder.name)).toEqual(['A1', 'A2']);
    expect(tree[0].children[1].depth).toBe(1);
  });

  it('treats orphans and self-parented folders as roots', () => {
    const tree = buildFolderTree([
      folder('orphan', 'missing', 'Orphan'),
      folder('self', 'self', 'Self'),
    ]);
    expect(tree).toHaveLength(2);
    expect(flattenFolderTree(tree)).toHaveLength(2);
  });

  it('builds readable paths with cycle protection', () => {
    const folders = [folder('a', 'b', 'A'), folder('b', 'a', 'B')];
    expect(folderPath(folders, 'a')).toContain('A');
    expect(folderPath(folders, null)).toBe('Space root');
  });

  it('collects a folder subtree without looping on cycles', () => {
    const folders = [
      folder('root', null, 'Root'),
      folder('child', 'root', 'Child'),
      folder('grandchild', 'child', 'Grandchild'),
      folder('other', null, 'Other'),
    ];
    expect([...folderSubtreeIds(folders, 'root')].sort()).toEqual([
      'child',
      'grandchild',
      'root',
    ]);
    expect(folderSubtreeIds(folders, 'other').size).toBe(1);
  });
});
