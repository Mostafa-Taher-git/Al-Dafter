import { describe, expect, it } from 'vitest';
import type { PageRecord, SidebarGroup } from '../src/shared/types.js';
import {
  collectSubtreeIds, isDescendantOf, pageAncestors, pageInGroup, pageInParent, pageMatchesGroup, pagesById,
  recencyBucket, relativeEditedLabel, resolveSectionName, rootPage, visibleLibraryRows,
} from '../src/renderer/workspace-helpers.js';

const DAY = 86400000;

function page(id: string, title: string, parentId: string | null = null, extra: Partial<PageRecord> = {}): PageRecord {
  return {
    id, title, icon: '', cover: null, coverPosition: null, parentId, position: 0, favorite: false,
    fontStyle: 'default', smallText: false, fullWidth: false, locked: false, pageDiscussions: true,
    showBacklinks: true, layout: {} as PageRecord['layout'], revision: 1, createdAt: 0, updatedAt: 0,
    trashedAt: null, hiddenInTree: false, ...extra,
  };
}

const pages: PageRecord[] = [
  page('root', 'Private root'),
  page('work', 'Work root'),
  page('child', 'Child', 'root'),
  page('grandchild', 'Grandchild', 'child'),
  page('sibling', 'Sibling', 'root'),
  page('work-child', 'Work child', 'work'),
];
const groups: SidebarGroup[] = [
  { id: 'private', name: 'Private', pageIds: ['root'] },
  { id: 'work', name: 'work', pageIds: ['work'] },
];

describe('workspace navigation helpers', () => {
  it('builds root-first breadcrumb chains', () => {
    expect(pageAncestors(pages.find((item) => item.id === 'grandchild')!, pages).map((item) => item.id)).toEqual(['root', 'child', 'grandchild']);
    expect(rootPage(pages.find((item) => item.id === 'grandchild')!, pages).id).toBe('root');
  });

  it('resolves the sidebar section through the root ancestor and returns null when ungrouped', () => {
    expect(resolveSectionName(pages.find((item) => item.id === 'grandchild')!, pages, groups)).toBe('Private');
    expect(resolveSectionName(pages.find((item) => item.id === 'work-child')!, pages, groups)).toBe('work');
    expect(resolveSectionName(pages.find((item) => item.id === 'work')!, [], [])).toBeNull();
  });

  it('guards cycles and subtree membership', () => {
    expect(isDescendantOf('grandchild', 'root', pages)).toBe(true);
    expect(isDescendantOf('root', 'grandchild', pages)).toBe(false);
    expect(collectSubtreeIds('root', pages).sort()).toEqual(['child', 'grandchild', 'root', 'sibling']);
    const cyclic = [page('a', 'A', 'b'), page('b', 'B', 'a')];
    expect(isDescendantOf('a', 'a', cyclic)).toBe(true);
    expect(isDescendantOf('a', 'missing', cyclic)).toBe(false);
  });

  it('filters by section and parent', () => {
    expect(pageInGroup(pages.find((item) => item.id === 'grandchild')!, pages, groups[0]!)).toBe(true);
    expect(pageInGroup(pages.find((item) => item.id === 'work-child')!, pages, groups[0]!)).toBe(false);
    expect(pageInParent(pages.find((item) => item.id === 'grandchild')!, 'child', pages)).toBe(true);
    expect(pageInParent(pages.find((item) => item.id === 'grandchild')!, 'work', pages)).toBe(false);
    // Ungrouped root pages belong to no section until explicitly assigned.
    const loose = page('loose', 'Loose root');
    expect(pageMatchesGroup(loose, [...pages, loose], groups[0]!, groups)).toBe(false);
    expect(pageMatchesGroup(loose, [...pages, loose], groups[1]!, groups)).toBe(false);
    expect(pageMatchesGroup(pages.find((item) => item.id === 'work-child')!, pages, groups[1]!, groups)).toBe(true);
  });

  it('formats Notion-style relative times and recency buckets', () => {
    const now = Date.now();
    expect(relativeEditedLabel(now - 5000, now)).toBe('Just now');
    expect(relativeEditedLabel(now - 5 * 60000, now)).toBe('5m ago');
    expect(relativeEditedLabel(now - 3 * DAY, now)).toBe('3d ago');
    expect(relativeEditedLabel(now - 40 * DAY, now)).toMatch(/[A-Z][a-z]{2} \d{1,2}/);
    expect(recencyBucket(now - 60000, now)).toBe('Today');
    expect(recencyBucket(now - DAY - 60000, now)).toBe('Yesterday');
    expect(recencyBucket(now - 3 * DAY, now)).toBe('Older');
  });

  it('expands Library rows one level at a time', () => {
    expect(visibleLibraryRows(pages, new Set()).map((row) => row.page.id)).toEqual(['root', 'work']);
    expect(visibleLibraryRows(pages, new Set(['root'])).map((row) => `${row.page.id}:${row.depth}`)).toEqual(['root:0', 'child:1', 'sibling:1', 'work:0']);
    expect(visibleLibraryRows(pages, new Set(['root', 'child'])).map((row) => `${row.page.id}:${row.depth}`)).toEqual(['root:0', 'child:1', 'grandchild:2', 'sibling:1', 'work:0']);
  });

  it('walks a 1,600-page workspace through maps and buckets', () => {
    const many = Array.from({ length: 1600 }, (_, index) => page(
      `p${index}`, `Page ${index}`, index < 40 ? null : `p${index % 40}`,
    ));
    const byId = pagesById(many);
    expect(byId.size).toBe(1600);
    expect(pageAncestors(byId.get('p1599')!, many, byId)[0]?.id).toBe('p39');
    expect(visibleLibraryRows(many, new Set())).toHaveLength(40);
    expect(visibleLibraryRows(many, new Set(['p0']))).toHaveLength(40 + 39);
  });
});
