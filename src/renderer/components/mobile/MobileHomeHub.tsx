import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Copy, MoreHorizontal, Plus, Star, Trash2 } from 'lucide-react';
import type { PageRecord, SidebarGroup } from '../../../shared/types.js';
import { PageCoverSurface, PageIcon } from '../PageIcon';
import { NotionPopover } from '../RadixUI';
import { NotionSelect } from '../NotionSelect';

interface PageMenuState { page: PageRecord; anchor: HTMLElement }

/**
 * Mobile Home hub: recents carousel + the full workspace tree. Desktop keeps
 * the existing HomeView untouched.
 */
export function MobileHomeHub({
  pages, groups, currentPageId, onOpenPage, onCreateSubpage, onCreatePageInGroup, onRenamePage,
  onToggleFavorite, onDuplicatePage, onMovePageToSection, onCopyPageLink, onTrashPage,
}: {
  pages: PageRecord[];
  groups: SidebarGroup[];
  currentPageId: string | null;
  onOpenPage: (id: string) => void;
  onCreateSubpage: (parentId: string) => void;
  onCreatePageInGroup: (groupId: string) => void;
  onRenamePage: (id: string) => Promise<void>;
  onToggleFavorite: (id: string) => Promise<void>;
  onDuplicatePage: (id: string) => Promise<void>;
  onMovePageToSection: (id: string, groupId: string) => Promise<void>;
  onCopyPageLink: (id: string) => Promise<void>;
  onTrashPage: (id: string) => void;
}): React.ReactElement {
  const [recentsOpen, setRecentsOpen] = useState(true);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [sectionCollapsed, setSectionCollapsed] = useState<Set<string>>(() => new Set());
  const [shown, setShown] = useState<Record<string, number>>({});
  const [menu, setMenu] = useState<PageMenuState | null>(null);

  const visiblePages = useMemo(() => pages.filter((page) => !page.hiddenInTree), [pages]);
  const pageById = useMemo(() => new Map(visiblePages.map((page) => [page.id, page])), [visiblePages]);
  const childrenByParent = useMemo(() => {
    const map = new Map<string | null, PageRecord[]>();
    for (const page of visiblePages) {
      const bucket = map.get(page.parentId);
      if (bucket) bucket.push(page); else map.set(page.parentId, [page]);
    }
    for (const bucket of map.values()) bucket.sort((left, right) => left.position - right.position || left.title.localeCompare(right.title));
    return map;
  }, [visiblePages]);
  const recents = useMemo(() => [...visiblePages].sort((left, right) => right.updatedAt - left.updatedAt).slice(0, 14), [visiblePages]);
  const favorites = useMemo(() => visiblePages.filter((page) => page.favorite && !page.parentId), [visiblePages]);
  const groupedIds = new Set(groups.flatMap((group) => group.pageIds));
  const otherRoots = (childrenByParent.get(null) ?? []).filter((page) => !groupedIds.has(page.id));

  const toggle = (id: string): void => setExpanded((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const toggleSection = (id: string): void => setSectionCollapsed((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const isSectionOpen = (id: string): boolean => !sectionCollapsed.has(id);
  const openMenu = (page: PageRecord, anchor: HTMLElement): void => setMenu({ page, anchor });
  const tint = (id: string): string => ['blue', 'green', 'amber', 'violet', 'rose'][id.charCodeAt(0) % 5] ?? 'blue';

  // Render children of an expanded node by delegating to the same recursive walker.
  const renderChildren = (page: PageRecord, depth: number): React.ReactNode => {
    const kids = childrenByParent.get(page.id) ?? [];
    const limit = shown[page.id] ?? 8;
    return kids.slice(0, limit).map((child) => {
      const grandKids = childrenByParent.get(child.id) ?? [];
      const isOpen = expanded.has(child.id);
      return (
        <div key={child.id} className="mobile-tree-node">
          <div className={`mobile-tree-row ${currentPageId === child.id ? 'is-active' : ''}`} style={{ paddingInlineStart: 8 + depth * 14 }}>
            <button type="button" className="mobile-tree-caret" aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${child.title || 'Untitled'}`} aria-expanded={grandKids.length > 0 ? isOpen : undefined} disabled={grandKids.length === 0} onClick={() => toggle(child.id)}>
              {grandKids.length > 0 ? (isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />) : <span />}
            </button>
            <button type="button" className="mobile-tree-open" onClick={() => onOpenPage(child.id)}>
              <PageIcon name={child.icon} size={18} />
              <span dir="auto">{child.title || 'Untitled'}</span>
            </button>
            <button type="button" className="mobile-tree-action" aria-label={`Add a page inside ${child.title || 'Untitled'}`} onClick={() => onCreateSubpage(child.id)}><Plus size={15} /></button>
            <button type="button" className="mobile-tree-action" aria-label={`Actions for ${child.title || 'Untitled'}`} onClick={(event) => openMenu(child, event.currentTarget)}><MoreHorizontal size={15} /></button>
          </div>
          {isOpen && grandKids.length > 0 && <div className="mobile-tree-children">{renderChildren(child, depth + 1)}</div>}
        </div>
      );
    });
  };

  const section = (id: string, label: string, rows: PageRecord[], onAdd: () => void, alwaysOpen = false): React.ReactElement => {
    const open = alwaysOpen || isSectionOpen(id);
    return (
      <section className="mobile-home-section" key={id} aria-label={`${label} pages`}>
        <div className="mobile-home-section-head">
          <button type="button" className="mobile-home-section-toggle" aria-expanded={open} onClick={() => toggleSection(id)}>
            <ChevronDown size={13} className={open ? '' : 'is-collapsed'} /><span dir="auto">{label}</span>
          </button>
          <button type="button" className="mobile-home-section-add" aria-label={`Add a page to ${label}`} onClick={onAdd}><Plus size={15} /></button>
        </div>
        {open && (
          <div className="mobile-home-tree">
            {rows.length === 0 && <span className="mobile-home-empty-section">No pages yet</span>}
            {rows.map((page) => {
              const kids = childrenByParent.get(page.id) ?? [];
              const isOpen = expanded.has(page.id);
              return (
                <div key={page.id} className="mobile-tree-node">
                  <div className={`mobile-tree-row ${currentPageId === page.id ? 'is-active' : ''}`} style={{ paddingInlineStart: 8 }}>
                    <button type="button" className="mobile-tree-caret" aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${page.title || 'Untitled'}`} aria-expanded={kids.length > 0 ? isOpen : undefined} disabled={kids.length === 0} onClick={() => toggle(page.id)}>
                      {kids.length > 0 ? (isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />) : <span />}
                    </button>
                    <button type="button" className="mobile-tree-open" onClick={() => onOpenPage(page.id)}>
                      <PageIcon name={page.icon} size={18} />
                      <span dir="auto">{page.title || 'Untitled'}</span>
                    </button>
                    <button type="button" className="mobile-tree-action" aria-label={`Add a page inside ${page.title || 'Untitled'}`} onClick={() => onCreateSubpage(page.id)}><Plus size={15} /></button>
                    <button type="button" className="mobile-tree-action" aria-label={`Actions for ${page.title || 'Untitled'}`} onClick={(event) => openMenu(page, event.currentTarget)}><MoreHorizontal size={15} /></button>
                  </div>
                  {isOpen && kids.length > 0 && <div className="mobile-tree-children">{renderChildren(page, 1)}</div>}
                </div>
              );
            })}
          </div>
        )}
      </section>
    );
  };

  return (
    <div className="mobile-home-hub" data-testid="mobile-home-hub">
      <section className="mobile-recents" aria-label="Recently visited pages">
        <button type="button" className="mobile-recents-toggle" aria-expanded={recentsOpen} onClick={() => setRecentsOpen((value) => !value)}>
          <ChevronDown size={14} className={recentsOpen ? '' : 'is-collapsed'} /><span>Recents</span>
        </button>
        {recentsOpen && (
          <div className="mobile-recents-carousel">
            {recents.map((page) => (
              <button type="button" key={page.id} className="mobile-recent-card" onClick={() => onOpenPage(page.id)}>
                <span className={`mobile-recent-cover tint-${tint(page.id)}`}>
                  {page.cover && <PageCoverSurface cover={page.cover} coverPosition={page.coverPosition} />}
                </span>
                <span className="mobile-recent-icon"><PageIcon name={page.icon} size={16} /></span>
                <span className="mobile-recent-title" dir="auto">{page.title || 'Untitled'}</span>
              </button>
            ))}
            {recents.length === 0 && <span className="mobile-home-empty-section">No recent pages yet</span>}
          </div>
        )}
      </section>

      {favorites.length > 0 && section('favorites', 'Favorites', favorites, () => onCreatePageInGroup(''))}
      {groups.map((group) => (
        <section key={group.id} className="mobile-home-section" aria-label={`${group.name} pages`}>
          <div className="mobile-home-section-head">
            <button type="button" className="mobile-home-section-toggle" aria-expanded={isSectionOpen(group.id)} onClick={() => toggleSection(group.id)}>
              <ChevronDown size={13} className={isSectionOpen(group.id) ? '' : 'is-collapsed'} /><span dir="auto">{group.name}</span>
            </button>
            <button type="button" className="mobile-home-section-add" aria-label={`Add a page to ${group.name}`} onClick={() => onCreatePageInGroup(group.id)}><Plus size={15} /></button>
          </div>
          {isSectionOpen(group.id) && (
            <div className="mobile-home-tree">
              {group.pageIds.map((id) => {
                const page = pageById.get(id);
                if (!page) return null;
                const kids = childrenByParent.get(page.id) ?? [];
                const isOpen = expanded.has(page.id);
                return (
                  <div key={page.id} className="mobile-tree-node">
                    <div className={`mobile-tree-row ${currentPageId === page.id ? 'is-active' : ''}`} style={{ paddingInlineStart: 8 }}>
                      <button type="button" className="mobile-tree-caret" aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${page.title || 'Untitled'}`} aria-expanded={kids.length > 0 ? isOpen : undefined} disabled={kids.length === 0} onClick={() => toggle(page.id)}>
                        {kids.length > 0 ? (isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />) : <span />}
                      </button>
                      <button type="button" className="mobile-tree-open" onClick={() => onOpenPage(page.id)}>
                        <PageIcon name={page.icon} size={18} />
                        <span dir="auto">{page.title || 'Untitled'}</span>
                      </button>
                      <button type="button" className="mobile-tree-action" aria-label={`Add a page inside ${page.title || 'Untitled'}`} onClick={() => onCreateSubpage(page.id)}><Plus size={15} /></button>
                      <button type="button" className="mobile-tree-action" aria-label={`Actions for ${page.title || 'Untitled'}`} onClick={(event) => openMenu(page, event.currentTarget)}><MoreHorizontal size={15} /></button>
                    </div>
                    {isOpen && kids.length > 0 && <div className="mobile-tree-children">{renderChildren(page, 1)}</div>}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ))}
      {otherRoots.length > 0 && section('other', 'Other pages', otherRoots, () => onCreatePageInGroup(''))}

      <NotionPopover
        open={Boolean(menu)}
        onOpenChange={(open) => { if (!open) setMenu(null); }}
        anchor={menu?.anchor ?? null}
        className="mobile-page-menu"
        role="menu"
        ariaLabel={`${menu?.page.title || 'Page'} actions`}
        mobileSheet
      >
        {menu && (
          <>
            <div className="mobile-sheet-title">Actions<span className="mobile-sheet-grip" aria-hidden="true" /></div>
            <button type="button" role="menuitem" onClick={() => { void onRenamePage(menu.page.id); setMenu(null); }}>Rename</button>
            <button type="button" role="menuitem" onClick={() => { void onToggleFavorite(menu.page.id); setMenu(null); }}><Star size={14} />{menu.page.favorite ? 'Remove from Favorites' : 'Favorite'}</button>
            <button type="button" role="menuitem" onClick={() => { void onDuplicatePage(menu.page.id); setMenu(null); }}>Duplicate</button>
            <button type="button" role="menuitem" onClick={() => { void onCopyPageLink(menu.page.id); setMenu(null); }}><Copy size={14} />Copy link</button>
            {groups.length > 0 && (
              <div className="mobile-page-menu-move">
                <span>Move to</span>
                <NotionSelect aria-label="Move to section" value="" onChange={(event) => { if (event.target.value) { void onMovePageToSection(menu.page.id, event.target.value); setMenu(null); } }}>
                  <option value="">Section…</option>
                  {groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
                </NotionSelect>
              </div>
            )}
            <button type="button" role="menuitem" className="danger-menu-item" onClick={() => { onTrashPage(menu.page.id); setMenu(null); }}><Trash2 size={14} />Trash</button>
          </>
        )}
      </NotionPopover>
    </div>
  );
}
