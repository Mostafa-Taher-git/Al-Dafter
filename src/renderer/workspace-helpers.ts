import type { PageRecord, SidebarGroup } from '../shared/types.js';

/** Pure workspace-navigation helpers shared by the topbar, Library and New Tab switcher. */

export function pagesById(pages: PageRecord[]): Map<string, PageRecord> {
  return new Map(pages.map((page) => [page.id, page]));
}

/** Root-first ancestor chain, ending with the page itself. Cycle-safe. */
export function pageAncestors(page: PageRecord, pages: PageRecord[], byId: Map<string, PageRecord> = pagesById(pages)): PageRecord[] {
  const chain: PageRecord[] = [];
  const seen = new Set<string>();
  let current: PageRecord | undefined = page;
  while (current && !seen.has(current.id) && chain.length < 60) {
    chain.unshift(current);
    seen.add(current.id);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return chain;
}

export function rootPage(page: PageRecord, pages: PageRecord[]): PageRecord {
  return pageAncestors(page, pages)[0] ?? page;
}

/**
 * The sidebar section a page belongs to, resolved through its root ancestor.
 * Returns null when the root page is not assigned to any sidebar section.
 */
export function resolveSectionName(page: PageRecord, pages: PageRecord[], groups: SidebarGroup[]): string | null {
  const root = rootPage(page, pages);
  return groups.find((group) => group.pageIds.includes(root.id))?.name ?? null;
}

export function childPages(pageId: string, pages: PageRecord[]): PageRecord[] {
  return pages.filter((page) => page.parentId === pageId && !page.trashedAt);
}

/** True when `pageId` sits anywhere below `ancestorId` (or is it). */
export function isDescendantOf(pageId: string, ancestorId: string, pages: PageRecord[]): boolean {
  const byId = pagesById(pages);
  const seen = new Set<string>();
  let current: PageRecord | undefined = byId.get(pageId);
  while (current && !seen.has(current.id)) {
    if (current.id === ancestorId) return true;
    seen.add(current.id);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return false;
}

/** A page matches a section when its root belongs to that section's page list. */
export function pageInGroup(page: PageRecord, pages: PageRecord[], group: SidebarGroup): boolean {
  const root = rootPage(page, pages);
  return group.pageIds.includes(root.id);
}

/**
 * Section filter used by Library and the New Tab switcher. Only pages whose
 * root actually belongs to that sidebar section match.
 */
export function pageMatchesGroup(page: PageRecord, pages: PageRecord[], group: SidebarGroup, _groups: SidebarGroup[]): boolean {
  const root = rootPage(page, pages);
  return group.pageIds.includes(root.id);
}

export function pageInParent(page: PageRecord, parentId: string, pages: PageRecord[]): boolean {
  return pageAncestors(page, pages).some((ancestor) => ancestor.id === parentId);
}

/** Notion's compact Library relative time: Just now / 5m ago / 3d ago / May 29. */
export function relativeEditedLabel(timestamp: number, now = Date.now()): string {
  if (!timestamp) return '';
  const seconds = Math.max(0, Math.floor((now - timestamp) / 1000));
  if (seconds < 60) return 'Just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  if (seconds < 7 * 86400) return `${Math.floor(seconds / 86400)}d ago`;
  return new Date(timestamp).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function recencyBucket(timestamp: number, now = Date.now()): 'Today' | 'Yesterday' | 'Older' {
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const today = startOfToday.getTime();
  if (timestamp >= today) return 'Today';
  if (timestamp >= today - 86400000) return 'Yesterday';
  return 'Older';
}

/** Expandable Library rows: one entry per visible page, children only under an expanded parent. */
export function visibleLibraryRows(pages: PageRecord[], expanded: Set<string>): Array<{ page: PageRecord; depth: number }> {
  const rows: Array<{ page: PageRecord; depth: number }> = [];
  // O(N) bucketing keeps deep trees linear instead of filtering the whole list per node.
  const childrenByParent = new Map<string | null, PageRecord[]>();
  for (const page of pages) {
    if (page.trashedAt) continue;
    const bucket = childrenByParent.get(page.parentId);
    if (bucket) bucket.push(page); else childrenByParent.set(page.parentId, [page]);
  }
  for (const bucket of childrenByParent.values()) {
    bucket.sort((left, right) => left.position - right.position || left.title.localeCompare(right.title));
  }
  const walk = (parentId: string | null, depth: number): void => {
    for (const page of childrenByParent.get(parentId) ?? []) {
      rows.push({ page, depth });
      if (expanded.has(page.id)) walk(page.id, depth + 1);
    }
  };
  walk(null, 0);
  return rows;
}

export function collectSubtreeIds(pageId: string, pages: PageRecord[]): string[] {
  const output = [pageId];
  for (const child of childPages(pageId, pages)) output.push(...collectSubtreeIds(child.id, pages));
  return output;
}
