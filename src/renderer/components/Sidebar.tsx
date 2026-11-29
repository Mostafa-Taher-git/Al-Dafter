import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen, ChevronDown, ChevronRight, FilePlus2, FolderPlus, Grid2X2, Home as HomeIcon,
  MoreHorizontal, Network, PanelLeftClose, PanelLeftOpen, Plus, Search, Settings, SlidersHorizontal,
  Star, Trash2, X,
} from 'lucide-react';
import logo from '../assets/al-dafter-logo.png';
import type { DatabaseRecord, PageRecord, SidebarGroup } from '../../shared/types.js';
import { PageIcon } from './PageIcon';
import { MovePageDialog } from './MovePageDialog';
import { SidebarPageMenu } from './SidebarPageMenu';

interface Props {
  pages: PageRecord[];
  databases: DatabaseRecord[];
  currentPageId: string | null;
  currentDatabaseId: string | null;
  special: 'home' | 'favorites' | 'trash' | 'graph' | 'settings' | null;
  collapsed: boolean;
  mobileOpen: boolean;
  profileName: string;
  workspaceName: string;
  workspaceIcon: string;
  groups: SidebarGroup[];
  sidebarWidth: number;
  onSidebarWidthChange: (width: number) => void;
  onToggle: () => void;
  onMobileClose: () => void;
  onOpenHome: () => void;
  onOpenGraph: () => void;
  onOpenPage: (id: string) => void;
  onOpenDatabase: (id: string) => void;
  onOpenSpecial: (view: 'favorites' | 'trash' | 'graph' | 'settings') => void;
  onCustomizeSidebar: () => void;
  onAddGroup: () => void;
  onNewPage: (parentId?: string | null, groupId?: string) => void;
  onSearch: () => void;
  onTrashPage: (id: string) => void;
  onDuplicatePage: (id: string) => Promise<void>;
  onMovePage: (id: string, parentId: string | null) => Promise<void>;
  onRenamePage: (id: string) => Promise<void>;
  onToggleFavorite: (id: string) => Promise<void>;
  onCopyPageLink: (id: string) => Promise<void>;
  onError: (message: string) => void;
  onHelp: () => void;
}

function PageTree({
  pages, parentId, depth, currentPageId, expanded, rootPageIds, flattenRoots = false, onToggle, onOpenPage, onNewPage, onPageMenu,
}: {
  pages: PageRecord[];
  parentId: string | null;
  rootPageIds?: Set<string>;
  flattenRoots?: boolean;
  depth: number;
  currentPageId: string | null;
  expanded: Set<string>;
  onToggle: (id: string) => void;
  onOpenPage: (id: string) => void;
  onNewPage: (parentId: string | null) => void;
  onPageMenu: (page: PageRecord, anchor: HTMLElement) => void;
}): React.ReactElement {
  const children = pages.filter((page) => {
    const matchesRoot = flattenRoots && parentId === null ? Boolean(rootPageIds?.has(page.id)) : page.parentId === parentId;
    return matchesRoot && (!rootPageIds || parentId !== null || rootPageIds.has(page.id));
  });
  return (
    <div className="page-tree-level">
      {children.map((page) => {
        const hasChildren = pages.some((item) => item.parentId === page.id);
        const isExpanded = expanded.has(page.id);
        return (
          <div key={page.id} className="page-tree-node">
            <div
              className={`page-tree-row ${currentPageId === page.id ? 'is-active' : ''}`}
              style={{ paddingInlineStart: 8 + depth * 8 }}
            >
              <button
                type="button" className="tree-chevron"
                aria-label={`${isExpanded ? 'Collapse' : 'Expand'} ${page.title}`}
                aria-expanded={hasChildren ? isExpanded : undefined}
                onClick={() => onToggle(page.id)}
                disabled={!hasChildren}
              >
                {hasChildren ? (isExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />) : <span />}
              </button>
              <button type="button" className="tree-page-link" onClick={() => onOpenPage(page.id)} title={page.title}>
                <PageIcon name={page.icon} size={16} />
                <span dir="auto">{page.title || 'Untitled'}</span>
              </button>
              <div className="tree-actions">
                <button type="button" title="Add a nested page" aria-label={`Add a page inside ${page.title}`} onClick={() => onNewPage(page.id)}>
                  <FilePlus2 size={13} />
                </button>
                <button type="button" title="Delete, duplicate, and more" aria-label={`Delete, duplicate, and more for ${page.title}`} onClick={(event) => onPageMenu(page, event.currentTarget)}>
                  <MoreHorizontal size={14} />
                </button>
              </div>
            </div>
            {hasChildren && isExpanded && (
              <PageTree
                pages={pages} parentId={page.id} depth={depth + 1}
                currentPageId={currentPageId} expanded={expanded} onToggle={onToggle}
                onOpenPage={onOpenPage} onNewPage={onNewPage} onPageMenu={onPageMenu}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

export function Sidebar({
  pages, databases, currentPageId, currentDatabaseId, special, collapsed, mobileOpen, profileName,
  workspaceName, workspaceIcon, groups, sidebarWidth, onSidebarWidthChange,
  onToggle, onMobileClose, onOpenHome, onOpenGraph, onOpenPage, onOpenDatabase, onOpenSpecial,
  onCustomizeSidebar, onAddGroup, onNewPage, onSearch, onTrashPage, onDuplicatePage, onMovePage,
  onRenamePage, onToggleFavorite, onCopyPageLink, onError, onHelp,
}: Props): React.ReactElement {
  const visiblePages = useMemo(() => pages.filter((page) => !page.hiddenInTree), [pages]);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(visiblePages.map((page) => page.id)));
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set());
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const profileButtonRef = useRef<HTMLButtonElement>(null);
  const [isMobile, setIsMobile] = useState(() => window.innerWidth <= 760);
  const [width, setWidth] = useState(() => Math.max(270, Math.min(600, sidebarWidth)));
  const [resizing, setResizing] = useState(false);
  const [peekOpen, setPeekOpen] = useState(false);
  const [pageMenu, setPageMenu] = useState<{ pageId: string; left: number; top: number } | null>(null);
  const [movePageId, setMovePageId] = useState<string | null>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const widthRef = useRef(width);
  widthRef.current = width;
  const knownPageIds = useRef(new Set(visiblePages.map((page) => page.id)));
  const favorites = useMemo(() => visiblePages.filter((page) => page.favorite), [visiblePages]);
  const standaloneDatabases = useMemo(() => databases.filter((database) => !database.pageId), [databases]);
  const topLevelPages = useMemo(() => visiblePages.filter((page) => !page.parentId), [visiblePages]);
  const sidebarGroups = groups.length > 0 ? groups : [{ id: 'private', name: 'Private', pageIds: topLevelPages.map((page) => page.id) }];
  const groupedPageIds = new Set(sidebarGroups.flatMap((group) => group.pageIds));
  const otherPages = topLevelPages.filter((page) => !groupedPageIds.has(page.id));
  const workspaceImage = workspaceIcon.startsWith('data:image/');
  const sidebarHidden = isMobile && !mobileOpen;

  useEffect(() => {
    const update = (): void => setIsMobile(window.innerWidth <= 760);
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  useEffect(() => {
    setWidth(Math.max(270, Math.min(600, sidebarWidth)));
  }, [sidebarWidth]);

  useEffect(() => {
    if (collapsed && !mobileOpen) setPeekOpen(false);
  }, [collapsed, mobileOpen]);

  const startResize = (event: React.PointerEvent<HTMLDivElement>): void => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = widthRef.current;
    const previousCursor = document.body.style.cursor;
    const previousUserSelect = document.body.style.userSelect;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    setResizing(true);
    const move = (moveEvent: PointerEvent): void => {
      const next = Math.max(270, Math.min(600, startWidth + moveEvent.clientX - startX));
      widthRef.current = next;
      setWidth(next);
    };
    const finish = (): void => {
      setResizing(false);
      document.body.style.cursor = previousCursor;
      document.body.style.userSelect = previousUserSelect;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      onSidebarWidthChange(widthRef.current);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
  };

  const resizeWithKeyboard = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const next = Math.max(270, Math.min(600, widthRef.current + (event.key === 'ArrowRight' ? 1 : -1) * (event.shiftKey ? 10 : 1)));
    widthRef.current = next;
    setWidth(next);
    onSidebarWidthChange(next);
  };

  useEffect(() => {
    if (!isMobile || !mobileOpen) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = window.requestAnimationFrame(() => sidebarRef.current?.querySelector<HTMLElement>('button:not(:disabled)')?.focus());
    const closeOnEscape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') { event.preventDefault(); onMobileClose(); }
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('keydown', closeOnEscape);
      if (previous?.isConnected) previous.focus();
    };
  }, [isMobile, mobileOpen, onMobileClose]);

  useEffect(() => {
    if (!profileMenuOpen) return;
    const frame = window.requestAnimationFrame(() => profileMenuRef.current?.querySelector<HTMLButtonElement>('button')?.focus());
    const close = (event: PointerEvent): void => {
      const target = event.target as Node;
      if (!profileMenuRef.current?.contains(target) && !profileButtonRef.current?.contains(target)) setProfileMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') { setProfileMenuOpen(false); profileButtonRef.current?.focus(); }
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [profileMenuOpen]);

  useEffect(() => {
    const added = visiblePages.filter((page) => !knownPageIds.current.has(page.id));
    knownPageIds.current = new Set(visiblePages.map((page) => page.id));
    if (added.length === 0) return;
    setExpanded((current) => {
      const next = new Set(current);
      for (const page of added) {
        if (visiblePages.some((child) => child.parentId === page.id)) next.add(page.id);
      }
      return next;
    });
  }, [visiblePages]);

  const toggle = (id: string): void => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const toggleGroup = (id: string): void => {
    setCollapsedGroups((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const closePageMenu = useCallback((): void => setPageMenu(null), []);
  const openPageMenu = (page: PageRecord, anchor: HTMLElement): void => {
    const rect = anchor.getBoundingClientRect();
    const menuWidth = 240;
    const left = Math.max(8, Math.min(window.innerWidth - menuWidth - 8, rect.right - menuWidth));
    const top = Math.max(8, Math.min(window.innerHeight - 260, rect.bottom + 4));
    setPageMenu({ pageId: page.id, left, top });
  };
  const menuPage = pageMenu ? visiblePages.find((page) => page.id === pageMenu.pageId) ?? null : null;
  const movingPage = movePageId ? visiblePages.find((page) => page.id === movePageId) ?? null : null;

  const isCollapsed = collapsed && !mobileOpen;

  return (
    <>
    <aside
      ref={sidebarRef}
      className={`sidebar ${mobileOpen ? 'is-mobile-open' : ''} ${isCollapsed ? 'is-collapsed' : ''} ${peekOpen ? 'is-peeking' : ''} ${resizing ? 'is-resizing' : ''}`}
      style={!isMobile ? { width, flexBasis: width } : undefined}
      aria-label="Workspace navigation"
      inert={sidebarHidden || (isCollapsed && !peekOpen)}
      aria-hidden={sidebarHidden || (isCollapsed && !peekOpen) || undefined}
    >
      <div className="sidebar-content" onMouseEnter={() => { if (isCollapsed) setPeekOpen(true); }} onMouseLeave={() => { if (isCollapsed) setPeekOpen(false); }}>
      <header className="sidebar-header">
        <button type="button" className="sidebar-header-button" onClick={onToggle} aria-label="Hide sidebar" title="Hide sidebar">
          <PanelLeftClose size={17} />
        </button>
        <button type="button" className="sidebar-header-button mobile-close" onClick={onMobileClose} aria-label="Close sidebar">
          <X size={18} />
        </button>
        <span className="sidebar-header-spacer" />
        <button type="button" className="sidebar-header-button" onClick={onSearch} aria-label="Search" title="Search">
          <Search size={16} />
        </button>
        <button type="button" className="sidebar-header-button" onClick={() => onNewPage(null)} aria-label="New page" title="New page">
          <Plus size={18} />
        </button>
        <button type="button" className="sidebar-header-button" onClick={onAddGroup} aria-label="Add sidebar section" title="Add sidebar section">
          <FolderPlus size={17} />
        </button>
      </header>

      <button type="button" className="sidebar-search" onClick={onSearch}>
        <Search size={15} />
        <span>Search</span>
        <kbd>Ctrl K</kbd>
      </button>

      <nav className="sidebar-nav" aria-label="Main navigation">
        <button type="button" className={special === 'home' ? 'is-active' : ''} onClick={onOpenHome}>
          <HomeIcon size={17} strokeWidth={1.8} /><span>Home</span>
        </button>
        <button type="button" className={special === 'graph' ? 'is-active' : ''} onClick={onOpenGraph}>
          <Network size={17} strokeWidth={1.8} /><span>Graph</span>
        </button>
      </nav>

      <div className="sidebar-tree">
        {favorites.length > 0 && (
          <section className="sidebar-group sidebar-favorites-section" aria-label="Favorites pages">
            <div className="sidebar-section-heading"><span>Favorites</span></div>
            <PageTree
              pages={visiblePages} parentId={null} rootPageIds={new Set(favorites.map((page) => page.id))} flattenRoots depth={0} currentPageId={currentPageId}
              expanded={expanded} onToggle={toggle} onOpenPage={onOpenPage} onNewPage={onNewPage} onPageMenu={openPageMenu}
            />
          </section>
        )}
        <div className="sidebar-groups">
          {sidebarGroups.map((group) => {
            const collapsedGroup = collapsedGroups.has(group.id);
            return (
              <section className="sidebar-group" key={group.id} aria-label={`${group.name} pages`}>
                <div className="sidebar-section-heading">
                  <button type="button" className="sidebar-group-toggle" onClick={() => toggleGroup(group.id)} aria-expanded={!collapsedGroup}>
                    <ChevronDown size={13} className={collapsedGroup ? 'is-collapsed' : ''} /><span dir="auto">{group.name}</span>
                  </button>
                  <button type="button" className="icon-button small" onClick={() => onNewPage(null, group.id)} aria-label={`Add a page to ${group.name}`} title="Add a page"><Plus size={14} /></button>
                </div>
                {!collapsedGroup && (
                  <PageTree
                    pages={visiblePages} parentId={null} rootPageIds={new Set(group.pageIds)} depth={0} currentPageId={currentPageId}
                    expanded={expanded} onToggle={toggle} onOpenPage={onOpenPage}
                    onNewPage={onNewPage} onPageMenu={openPageMenu}
                  />
                )}
              </section>
            );
          })}
        </div>
        {otherPages.length > 0 && (
          <section className="sidebar-group sidebar-other-pages" aria-label="Other pages">
            <div className="sidebar-section-heading"><span>Other pages</span><button type="button" className="icon-button small" onClick={() => onNewPage(null)} aria-label="Add a page" title="Add a page"><Plus size={14} /></button></div>
            <PageTree pages={visiblePages} parentId={null} rootPageIds={new Set(otherPages.map((page) => page.id))} depth={0} currentPageId={currentPageId} expanded={expanded} onToggle={toggle} onOpenPage={onOpenPage} onNewPage={onNewPage} onPageMenu={openPageMenu} />
          </section>
        )}
        {standaloneDatabases.length > 0 && (
          <div className="standalone-databases">
            {standaloneDatabases.map((database) => (
              <button
                type="button" key={database.id}
                className={`page-tree-row database-row ${currentDatabaseId === database.id ? 'is-active' : ''}`}
                onClick={() => onOpenDatabase(database.id)}
              >
                <span className="tree-chevron"><span /></span>
                <PageIcon name={database.icon} size={16} />
                <span dir="auto">{database.name}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <footer className="sidebar-footer">
        <button type="button" className="customize-sidebar" onClick={onCustomizeSidebar}><SlidersHorizontal size={15} /><span>Customize sidebar</span></button>
        <div className="footer-utility-row">
          <button type="button" className={special === 'trash' ? 'is-active' : ''} onClick={() => onOpenSpecial('trash')} title="Trash">
            <Trash2 size={16} /><span>Trash</span>
          </button>
          <button type="button" className={special === 'settings' ? 'is-active' : ''} onClick={() => onOpenSpecial('settings')} title="Settings" aria-label="Settings">
            <Settings size={16} />
          </button>
        </div>
        <button ref={profileButtonRef} type="button" className="profile-button" aria-haspopup="menu" aria-expanded={profileMenuOpen} onClick={() => setProfileMenuOpen((open) => !open)}>
          {workspaceImage
            ? <img className="profile-workspace-image" src={workspaceIcon} alt="" />
            : workspaceIcon === 'logo'
              ? <img className="profile-workspace-image" src={logo} alt="" />
              : <span className="profile-avatar">{profileName.trim().charAt(0).toUpperCase() || 'M'}</span>}
          <span className="profile-name" dir="auto">{profileName}</span>
          <ChevronDown size={13} />
        </button>
        {profileMenuOpen && (
          <div ref={profileMenuRef} className="workspace-menu" role="menu" aria-label="Workspace menu" onKeyDown={(event) => {
            const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button'));
            const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
            if (event.key === 'Escape') {
              event.preventDefault(); event.stopPropagation(); setProfileMenuOpen(false); profileButtonRef.current?.focus(); return;
            }
            let next = current;
            if (event.key === 'ArrowDown') next = (current + 1) % buttons.length;
            else if (event.key === 'ArrowUp') next = (current - 1 + buttons.length) % buttons.length;
            else if (event.key === 'Home') next = 0;
            else if (event.key === 'End') next = buttons.length - 1;
            else return;
            event.preventDefault();
            buttons[next]?.focus();
          }}>
            <div className="workspace-menu-header">
              {workspaceImage ? <img src={workspaceIcon} alt="" /> : workspaceIcon === 'logo' ? <img src={logo} alt="" /> : <span>{workspaceIcon}</span>}
              <div><strong dir="auto">{workspaceName || 'AL-Dafter'}</strong><span>Private local workspace</span></div>
            </div>
            <button type="button" role="menuitem" onClick={() => { setProfileMenuOpen(false); onOpenSpecial('settings'); }}><Settings size={15} />Settings</button>
            <button type="button" role="menuitem" onClick={() => { setProfileMenuOpen(false); onCustomizeSidebar(); }}><SlidersHorizontal size={15} />Customize sidebar</button>
            <button type="button" role="menuitem" onClick={() => { setProfileMenuOpen(false); onHelp(); }}><BookOpen size={15} />Help & local export</button>
            <div className="workspace-menu-footer">No account or sign-in required</div>
          </div>
        )}
        <div className="profile-actions">
          <button type="button" onClick={onOpenGraph} title="Graph view" aria-label="Graph view"><Network size={15} /></button>
          <button type="button" onClick={() => onOpenSpecial('settings')} title="Workspace settings" aria-label="Workspace settings"><Grid2X2 size={15} /></button>
        </div>
      </footer>
      </div>
    </aside>
    {!isMobile && !isCollapsed && (
      <div
        className="sidebar-resizer"
        style={{ left: width - 6 }}
        role="separator"
        aria-label="Resize sidebar"
        aria-orientation="vertical"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(((width - 270) / 330) * 100)}
        tabIndex={0}
        onPointerDown={startResize}
        onKeyDown={resizeWithKeyboard}
      />
    )}
    {!isMobile && isCollapsed && (
      <button
        type="button"
        className="sidebar-peek"
        aria-label="Lock sidebar open"
        title="Lock sidebar open (Ctrl+\\)"
        onPointerMove={() => setPeekOpen(true)}
        onMouseLeave={() => setPeekOpen(false)}
        onFocus={() => setPeekOpen(true)}
        onBlur={() => setPeekOpen(false)}
        onClick={onToggle}
      ><PanelLeftOpen size={18} /></button>
    )}
    {menuPage && pageMenu && (
      <SidebarPageMenu
        page={menuPage}
        style={{ left: pageMenu.left, top: pageMenu.top }}
        onClose={closePageMenu}
        onCopyLink={() => void onCopyPageLink(menuPage.id)}
        onFavorite={() => void onToggleFavorite(menuPage.id)}
        onDuplicate={() => void onDuplicatePage(menuPage.id)}
        onRename={() => void onRenamePage(menuPage.id)}
        onMove={() => setMovePageId(menuPage.id)}
        onTrash={() => onTrashPage(menuPage.id)}
      />
    )}
    {movingPage && (
      <MovePageDialog
        page={movingPage}
        pages={visiblePages}
        onClose={() => setMovePageId(null)}
        onMove={(parentId) => onMovePage(movingPage.id, parentId)}
        onError={onError}
      />
    )}
    </>
  );
}
