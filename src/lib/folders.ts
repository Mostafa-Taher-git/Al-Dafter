// Phase 2 — Pure folder-tree helpers (tested in folders.test.ts).

import type { Folder } from './types';

export interface FolderNode {
  folder: Folder;
  depth: number;
  children: FolderNode[];
}

function bySortOrder(a: Folder, b: Folder): number {
  if (a.position !== b.position) return a.position - b.position;
  return a.name.localeCompare(b.name);
}

/** Builds a forest from a flat folder list. Orphans are treated as roots. */
export function buildFolderTree(folders: Folder[]): FolderNode[] {
  const nodes = new Map<string, FolderNode>();
  for (const folder of folders) {
    nodes.set(folder.id, { folder, depth: 0, children: [] });
  }

  const roots: FolderNode[] = [];
  for (const folder of [...folders].sort(bySortOrder)) {
    const node = nodes.get(folder.id)!;
    const parent = folder.parentId ? nodes.get(folder.parentId) : undefined;
    if (parent && parent !== node) {
      parent.children.push(node);
    } else {
      roots.push(node);
    }
  }

  const setDepth = (items: FolderNode[], depth: number): void => {
    for (const item of items) {
      item.depth = depth;
      setDepth(item.children, depth + 1);
    }
  };
  setDepth(roots, 0);
  return roots;
}

export function flattenFolderTree(nodes: FolderNode[]): FolderNode[] {
  const out: FolderNode[] = [];
  for (const node of nodes) {
    out.push(node);
    out.push(...flattenFolderTree(node.children));
  }
  return out;
}

/** "Finance / 2026 / Q1" for breadcrumbs and selects. */
export function folderPath(folders: Folder[], id: string | null): string {
  if (!id) return 'Space root';
  const byId = new Map(folders.map((f) => [f.id, f]));
  const parts: string[] = [];
  const seen = new Set<string>();
  let current = byId.get(id);
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    parts.unshift(current.name);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return parts.length > 0 ? parts.join(' / ') : 'Space root';
}

/** Folder id plus every descendant folder id (cycle-safe). */
export function folderSubtreeIds(folders: Folder[], id: string): Set<string> {
  const children = new Map<string, string[]>();
  for (const folder of folders) {
    if (!folder.parentId) continue;
    const list = children.get(folder.parentId) ?? [];
    list.push(folder.id);
    children.set(folder.parentId, list);
  }
  const result = new Set<string>();
  const stack = [id];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (result.has(current)) continue;
    result.add(current);
    stack.push(...(children.get(current) ?? []));
  }
  return result;
}
