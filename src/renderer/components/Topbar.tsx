import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check, ChevronDown, ChevronLeft, ChevronRight, Copy, Download, FolderOpen, Link, Lock, MessageSquare,
  LayoutTemplate, MoreHorizontal, Network, Palette, PanelLeftOpen, Plus, Redo2, Search, Share2, Star, Trash2, Undo2, X,
} from 'lucide-react';
import type { PageFontStyle, PagePatch, PageRecord, SidebarGroup } from '../../shared/types.js';
import { PageIcon } from './PageIcon';
import { MovePageDialog } from './MovePageDialog';
import { PageAppearanceMenu } from './PageAppearanceMenu';
import { NotionPopover } from './RadixUI';
import { editedLabel } from '../edited-label.js';
import { pageAncestors, resolveSectionName } from '../workspace-helpers.js';
import logo from '../assets/al-dafter-logo.png';

interface PageBarProps {
  title: string;
  page: PageRecord | null;
  pages: PageRecord[];
  groups: SidebarGroup[];
  viewKind: string;
  saving: boolean;
  editedAt: number;
  favorite: boolean;
  commentCount: number;
  wordCount: number;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onOpenPage: (id: string) => void;
  onHome: () => void;
  onShare: () => void;
  onCopyLink: () => void;
  onCopyContents: () => void;
  onFavorite: () => void;
  onDuplicate: () => void;
  onMove: (parentId: string | null) => Promise<void>;
  onAppearanceChange: (patch: PagePatch) => Promise<void>;
  onCustomizeLayout?: (anchor: { left: number; top: number }) => void;
  onToggleLock: () => Promise<void>;
  onOpenGraph: () => void;
  onComments: () => void;
  onTrash: () => void;
  onImport: () => void;
  onError: (message: string) => void;
}

interface TabsProps {
  canGoBack: boolean;
  canGoForward: boolean;
  canUndo: boolean;
  canRedo: boolean;
  sidebarCollapsed: boolean;
  mobileSidebarOpen: boolean;
  tabs: WorkspaceTabItem[];
  onSelectTab: (key: string) => void;
  onCloseTab: (key: string) => void;
  onNewTab: () => void;
  onBack: () => void;
  onForward: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onToggleSidebar: () => void;
  onSidebarPeekOpen: () => void;
  onSidebarPeekClose: () => void;
}

export interface WorkspaceTabItem {
  key: string;
  title: string;
  icon: string;
  active: boolean;
}

export function workspaceTabId(key: string): string {
  return `workspace-tab-${key.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
}

export function WorkspaceTabs({ items, onSelect, onClose, onNew }: {
  items: WorkspaceTabItem[];
  onSelect: (key: string) => void;
  onClose: (key: string) => void;
  onNew: () => void;
}): React.ReactElement {
  const moveFocus = (event: React.KeyboardEvent, index: number): void => {
    let next = index;
    if (event.key === 'ArrowRight') next = (index + 1) % items.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + items.length) % items.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    else return;
    event.preventDefault();
    const item = items[next];
    if (!item) return;
    onSelect(item.key);
    window.requestAnimationFrame(() => document.getElementById(workspaceTabId(item.key))?.focus());
  };

  return (
    <nav className="workspace-tabs" aria-label="Open pages">
      <div className="workspace-tab-list" role="tablist" aria-label="Workspace tabs">
        {items.map((item, index) => (
          <div className={`workspace-tab ${item.active ? 'is-active' : ''}`} key={item.key} role="presentation">
            <button
              type="button"
              id={workspaceTabId(item.key)}
              className="workspace-tab-select"
              role="tab"
              aria-selected={item.active}
              aria-controls="workspace-tabpanel"
              tabIndex={item.active ? 0 : -1}
              onClick={() => onSelect(item.key)}
              onKeyDown={(event) => moveFocus(event, index)}
              title={item.title}
            >
              <PageIcon name={item.icon} size={15} />
              <span dir="auto">{item.title || 'Untitled'}</span>
            </button>
            <button type="button" className="workspace-tab-close" onClick={() => onClose(item.key)} aria-label={`Close ${item.title || 'Untitled'} tab`} title="Close tab">
              <X size={13} />
            </button>
          </div>
        ))}
      </div>
      <button type="button" className="workspace-tab-add" onClick={onNew} aria-label="New tab" title="New tab (Ctrl+T)"><Plus size={16} /></button>
    </nav>
  );
}

/** One nested breadcrumb submenu entry, portaling child panels outside the scroll box so nothing clips or spills. */
function BreadcrumbMenuItem({ page, pages, childrenByParent, onOpenPage, depth }: {
  page: PageRecord;
  pages: PageRecord[];
  childrenByParent: Map<string | null, PageRecord[]>;
  onOpenPage: (id: string) => void;
  depth: number;
}): React.ReactElement {
  const children = childrenByParent.get(page.id) ?? [];
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<number | null>(null);

  const cancelClose = (): void => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };
  const openSubmenu = (): void => {
    cancelClose();
    if (children.length === 0 || depth >= 4) return;
    const rect = wrapRef.current?.getBoundingClientRect();
    if (rect) {
      const submenuWidth = 236;
      const isRtl = document.documentElement.dir === 'rtl';
      let left = isRtl ? rect.left - submenuWidth - 4 : rect.right + 4;
      if (left + submenuWidth > window.innerWidth - 8) left = Math.max(8, rect.left - submenuWidth - 4);
      if (left < 8) left = Math.min(window.innerWidth - submenuWidth - 8, rect.right + 4);
      const top = Math.max(8, Math.min(rect.top - 4, window.innerHeight - 260));
      setCoords({ top, left });
    }
    setOpen(true);
  };
  const scheduleClose = (): void => {
    cancelClose();
    closeTimerRef.current = window.setTimeout(() => setOpen(false), 120);
  };

  useEffect(() => () => cancelClose(), []);

  return (
    <div
      ref={wrapRef}
      className="breadcrumb-menu-item-wrap"
      onMouseEnter={openSubmenu}
      onMouseLeave={scheduleClose}
    >
      <button
        type="button"
        className="breadcrumb-menu-item"
        role="menuitem"
        onClick={() => onOpenPage(page.id)}
        onFocus={openSubmenu}
      >
        <PageIcon name={page.icon} size={16} />
        <span className="breadcrumb-menu-title" dir="auto">{page.title || 'Untitled'}</span>
        {children.length > 0 && <ChevronRight className="breadcrumb-menu-chevron" size={13} aria-hidden="true" />}
      </button>
      {open && coords && children.length > 0 && depth < 4 && createPortal(
        <div
          className="breadcrumb-submenu"
          role="menu"
          data-parent-page-id={page.id}
          aria-label={`${page.title || 'Untitled'} subpages`}
          style={{ top: `${coords.top}px`, left: `${coords.left}px` }}
          onMouseEnter={cancelClose}
          onMouseLeave={scheduleClose}
        >
          {children.slice(0, 60).map((child) => (
            <BreadcrumbMenuItem key={child.id} page={child} pages={pages} childrenByParent={childrenByParent} onOpenPage={onOpenPage} depth={depth + 1} />
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
}

function BreadcrumbSegment({ page, pages, groups, childrenByParent, isCurrent, onOpenPage }: {
  page: PageRecord;
  pages: PageRecord[];
  groups: SidebarGroup[];
  childrenByParent: Map<string | null, PageRecord[]>;
  isCurrent: boolean;
  onOpenPage: (id: string) => void;
}): React.ReactElement {
  const [open, setOpen] = useState(false);
  const [limit, setLimit] = useState(8);
  const section = resolveSectionName(page, pages, groups);
  const group = section ? groups.find((item) => item.name === section) : undefined;
  const siblings = useMemo(() => {
    const rootPages = (childrenByParent.get(null) ?? []).filter((item) => !item.trashedAt);
    const list = page.parentId
      ? (childrenByParent.get(page.parentId) ?? []).filter((item) => !item.trashedAt)
      : group
        ? rootPages.filter((item) => group.pageIds.includes(item.id) || item.id === page.id)
        : rootPages.filter((item) => !groups.some((candidate) => candidate.pageIds.includes(item.id)) || item.id === page.id);
    return list.slice().sort((left, right) => (left.id === page.id ? -1 : right.id === page.id ? 1 : left.position - right.position || left.title.localeCompare(right.title)));
  }, [childrenByParent, group, groups, page.id, page.parentId]);
  const shown = siblings.slice(0, limit);
  const remaining = siblings.length - shown.length;
  return (
    <NotionPopover
      open={open}
      onOpenChange={(next) => { setOpen(next); if (!next) setLimit(8); }}
      className="breadcrumb-menu-popover"
      role="menu"
      ariaLabel={`Pages at ${page.title || 'Untitled'}`}
      trigger={(
        <button type="button" className={`breadcrumb-segment ${isCurrent ? 'is-current' : ''}`} aria-expanded={open} title={page.title || 'Untitled'}>
          <PageIcon name={page.icon} size={15} />
          <span dir="auto">{page.title || 'Untitled'}</span>
        </button>
      )}
    >
      <div className="breadcrumb-menu">
        {!page.parentId && section && <div className="breadcrumb-menu-section">{section}</div>}
        <div className="breadcrumb-menu-scroll">
          {shown.map((item) => (
            <BreadcrumbMenuItem key={item.id} page={item} pages={pages} childrenByParent={childrenByParent} onOpenPage={(id) => { setOpen(false); onOpenPage(id); }} depth={0} />
          ))}
        </div>
        {remaining > 0 && (
          <button type="button" className="breadcrumb-menu-more" onClick={() => setLimit((current) => current + 50)}>Show {Math.min(50, remaining)} more ({remaining})</button>
        )}
      </div>
    </NotionPopover>
  );
}

function PageBreadcrumbs({ page, pages, groups, onOpenPage }: {
  page: PageRecord;
  pages: PageRecord[];
  groups: SidebarGroup[];
  onOpenPage: (id: string) => void;
}): React.ReactElement {
  const pageById = useMemo(() => new Map(pages.map((item) => [item.id, item])), [pages]);
  const childrenByParent = useMemo(() => {
    const map = new Map<string | null, PageRecord[]>();
    for (const item of pages) {
      if (item.trashedAt) continue;
      const bucket = map.get(item.parentId);
      if (bucket) bucket.push(item); else map.set(item.parentId, [item]);
    }
    return map;
  }, [pages]);
  const chain = useMemo(() => pageAncestors(page, pages, pageById), [page, pageById, pages]);
  const section = resolveSectionName(page, pages, groups);
  return (
    <>
      {chain.map((segment, index) => (
        <span className="breadcrumb-part" key={segment.id}>
          {index > 0 && <span className="breadcrumb-slash" aria-hidden="true">/</span>}
          <BreadcrumbSegment page={segment} pages={pages} groups={groups} childrenByParent={childrenByParent} isCurrent={index === chain.length - 1} onOpenPage={onOpenPage} />
          {index === 0 && section && <span className="topbar-section-label" data-section={section}>{section}</span>}
        </span>
      ))}
    </>
  );
}

interface Props extends PageBarProps, TabsProps {
  /** Render only one tier when the shell places the rows in different containers. */
  row?: 'tabs' | 'page' | 'both';
}

function TopbarBase({
  title, page, pages, groups, viewKind, saving, editedAt, favorite, commentCount, wordCount,
  canGoBack, canGoForward, canUndo, canRedo, sidebarCollapsed, mobileSidebarOpen, tabs, onSelectTab, onCloseTab, onNewTab,
  onBack, onForward, onUndo, onRedo,
  onToggleSidebar, onSidebarPeekOpen, onSidebarPeekClose, onOpenPage, onHome, onShare, onCopyLink, onCopyContents, onFavorite, onDuplicate, onMove,
  onAppearanceChange, onCustomizeLayout, onToggleLock, onOpenGraph, onComments, onTrash, onImport, onError,
  row = 'both',
}: Props): React.ReactElement {
  const [moreOpen, setMoreOpen] = useState(false);
  const [actionQuery, setActionQuery] = useState('');
  const [moveOpen, setMoveOpen] = useState(false);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [appearancePosition, setAppearancePosition] = useState<React.CSSProperties>({});
  const [copied, setCopied] = useState(false);
  const [isMobile, setIsMobile] = useState(() => window.innerWidth <= 760);
  const menuRef = useRef<HTMLDivElement>(null);
  const actionSearchRef = useRef<HTMLInputElement>(null);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const isPage = viewKind === 'page' && page !== null;
  const showSidebarToggle = sidebarCollapsed || (isMobile && !mobileSidebarOpen);

  useEffect(() => {
    const update = (): void => setIsMobile(window.innerWidth <= 760);
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  useEffect(() => {
    setMoreOpen(false);
    setActionQuery('');
    setAppearanceOpen(false);
  }, [page?.id, viewKind]);

  useEffect(() => {
    if (!moreOpen) {
      setActionQuery('');
      return;
    }
    // Desktop focuses the action search (Notion parity); mobile sheets stay unfocused
    // so no focus ring flashes on tap.
    const frame = window.requestAnimationFrame(() => {
      if (isMobile) return;
      actionSearchRef.current?.focus();
    });
    const onKeyDown = (event: KeyboardEvent): void => {
      const buttons = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []);
      if (document.activeElement === actionSearchRef.current) {
        if (event.key === 'ArrowDown' && buttons.length > 0) {
          event.preventDefault();
          buttons[0]?.focus();
        }
        return;
      }
      const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
      let next = current;
      if (event.key === 'ArrowDown') next = (current + 1) % buttons.length;
      else if (event.key === 'ArrowUp') {
        if (current <= 0 && actionSearchRef.current) {
          event.preventDefault();
          actionSearchRef.current.focus();
          return;
        }
        next = (current - 1 + buttons.length) % buttons.length;
      }
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = buttons.length - 1;
      else return;
      event.preventDefault();
      buttons[next]?.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [moreOpen, isMobile]);

  const copy = (): void => {
    onCopyLink();
    setCopied(true);
    setMoreOpen(false);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const closeMoveDialog = (): void => {
    setMoveOpen(false);
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => moreButtonRef.current?.focus()));
  };

  const specialIcon = viewKind === 'settings' ? 'settings' : viewKind === 'trash' ? 'trash-2' : viewKind === 'favorites' ? 'star'
    : viewKind === 'library' ? 'book-open' : viewKind === 'graph' ? 'network' : viewKind === 'meetings' ? 'calendar-days' : 'home';

  return (
    <>
      {row !== 'page' && (
      <div className="topbar-row topbar-tab-row">
        {showSidebarToggle && (
          <button
            type="button"
            className="topbar-sidebar-toggle"
            onClick={onToggleSidebar}
            onPointerDown={onSidebarPeekClose}
            onMouseEnter={onSidebarPeekOpen}
            onMouseLeave={onSidebarPeekClose}
            onFocus={onSidebarPeekOpen}
            onBlur={onSidebarPeekClose}
            aria-label="Open sidebar"
            title={"Open sidebar • Ctrl+\\"}
          >
            <img className="topbar-sidebar-logo" src={logo} alt="" />
          </button>
        )}
        <div className="topbar-history-group" role="group" aria-label="Navigation and history">
          <button type="button" className="icon-button topbar-history" onClick={onBack} disabled={!canGoBack} aria-label="Go back" title="Go back"><ChevronLeft size={17} /></button>
          <button type="button" className="icon-button topbar-history" onClick={onForward} disabled={!canGoForward} aria-label="Go forward" title="Go forward"><ChevronRight size={17} /></button>
          <button type="button" className="icon-button topbar-history" onClick={onUndo} disabled={!canUndo} aria-label="Undo" title="Undo (Ctrl+Z)"><Undo2 size={16} /></button>
          <button type="button" className="icon-button topbar-history" onClick={onRedo} disabled={!canRedo} aria-label="Redo" title="Redo (Ctrl+Shift+Z)"><Redo2 size={16} /></button>
        </div>
        <WorkspaceTabs items={tabs} onSelect={onSelectTab} onClose={onCloseTab} onNew={onNewTab} />
      </div>
      )}
      {row !== 'tabs' && (
      <div className="topbar-row topbar-page-row">
        <span className="mobile-page-lead">
          <button type="button" className="mobile-page-back" aria-label="Go back" onClick={() => { if (canGoBack) onBack(); else onHome(); }}><ChevronLeft size={19} /></button>
          <button type="button" className="mobile-sidebar-trigger" aria-label="Open sidebar" onClick={onToggleSidebar}><PanelLeftOpen size={17} /></button>
        </span>
        <div className="breadcrumbs">
          {isPage ? (
            <PageBreadcrumbs page={page} pages={pages} groups={groups} onOpenPage={onOpenPage} />
          ) : (
            <>
              <PageIcon name={specialIcon} size={16} />
              <span className="breadcrumb-current">{title}</span>
            </>
          )}
        </div>

        <div className="topbar-actions">
          <button type="button" className="mobile-tab-count" aria-label="Open tabs" onClick={onNewTab}>
            <span aria-hidden="true">▤</span>{tabs.length}
          </button>
          <button type="button" className="mobile-share-button" aria-label="Share page" onClick={onShare}><Share2 size={17} /></button>
          <span className={`save-state ${saving ? 'is-saving' : ''}`} aria-live="polite">
            {saving ? 'Saving…' : editedLabel(editedAt)}
          </span>
          <button type="button" className={`icon-button optional-action ${viewKind === 'graph' ? 'is-active' : ''}`} onClick={onOpenGraph} aria-label="Open graph view" title="Graph view" aria-pressed={viewKind === 'graph'}>
            <Network size={17} />
          </button>
          {isPage && (
            <>
              <button type="button" className="share-button" onClick={onShare}>Share</button>
              <button type="button" className="icon-button optional-action" onClick={onCopyLink} aria-label="Copy local page link" title="Copy local link">
                {copied ? <Check size={16} /> : <Link size={16} />}
              </button>
              <button type="button" className={`icon-button optional-action ${favorite ? 'is-favorite' : ''}`} onClick={onFavorite} aria-label={favorite ? 'Remove from Favorites' : 'Add to Favorites'} title={favorite ? 'Remove from Favorites' : 'Add to Favorites'}>
                <Star size={17} fill={favorite ? 'currentColor' : 'none'} />
              </button>
              <button type="button" className="icon-button comments-button" onClick={onComments} aria-label={commentCount > 0 ? `Comments, ${commentCount}` : 'Comments'} title="Comments">
                <MessageSquare size={17} />{commentCount > 0 && <span className="comments-count">{commentCount}</span>}
              </button>
            </>
          )}
          {isPage && (
            <NotionPopover
              open={moreOpen}
              onOpenChange={setMoreOpen}
              className="topbar-popover more-popover"
              role="menu"
              ariaLabel="Page actions"
              side="bottom"
              align="end"
              mobileSheet
              contentRef={menuRef}
              trigger={<button ref={moreButtonRef} type="button" className="icon-button" aria-label="More page actions" title="More" aria-expanded={moreOpen} aria-haspopup="menu">
                <MoreHorizontal size={18} />
              </button>}
            >
              {moreOpen && (() => {
                const q = actionQuery.trim().toLowerCase();
                const matches = (label: string): boolean => !q || label.toLowerCase().includes(q);
                const favLabel = favorite ? 'Remove from Favorites' : 'Add to Favorites';
                const hasPrimary = matches('Copy link') || matches('Copy page contents') || matches('Undo') || matches('Duplicate') || matches('Move to') || matches('Appearance & layout') || matches('Customize layout') || matches('Lock page') || matches('Import') || matches('Export') || matches(favLabel);
                const hasTrash = matches('Move to Trash');
                return (
                  <>
                    {isMobile && <div className="mobile-sheet-handle" aria-hidden="true" />}
                    {isMobile && (
                      <div className="mobile-sheet-font-strip" role="group" aria-label="Font style">
                        {(['default', 'serif', 'mono'] as PageFontStyle[]).map((font) => (
                          <button
                            key={font}
                            type="button"
                            className={`font-style-tile font-${font} ${page.fontStyle === font ? 'is-selected' : ''}`}
                            onClick={() => void onAppearanceChange({ fontStyle: font })}
                          >
                            <span>Ag</span>
                            <small>{font === 'default' ? 'Default' : font === 'serif' ? 'Serif' : 'Mono'}</small>
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="popover-search-box">
                      <Search size={14} aria-hidden="true" />
                      <input
                        ref={actionSearchRef}
                        type="text"
                        value={actionQuery}
                        onChange={(event) => setActionQuery(event.target.value)}
                        placeholder="Search actions..."
                        aria-label="Search page actions"
                      />
                    </div>
                    {matches('Copy link') && <button type="button" role="menuitem" onClick={copy}><Copy size={15} /><span>Copy link</span><kbd>Ctrl+L</kbd></button>}
                    {matches('Copy page contents') && <button type="button" role="menuitem" onClick={() => { setMoreOpen(false); onCopyContents(); }}><Copy size={15} /><span>Copy page contents</span></button>}
                    {matches('Undo') && <button type="button" role="menuitem" disabled={!canUndo} onClick={() => { setMoreOpen(false); onUndo(); }}><Undo2 size={15} /><span>Undo</span><kbd>Ctrl+Z</kbd></button>}
                    {matches('Duplicate') && <button type="button" role="menuitem" onClick={() => { setMoreOpen(false); onDuplicate(); }}><Copy size={15} /><span>Duplicate</span><kbd>Ctrl+D</kbd></button>}
                    {matches('Move to') && <button type="button" role="menuitem" onClick={() => { setMoreOpen(false); setMoveOpen(true); }}><FolderOpen size={15} /><span>Move to</span></button>}
                    {matches('Appearance & layout') && (
                      <button
                        type="button"
                        role="menuitem"
                        disabled={page.locked}
                        title={page.locked ? 'This page must be unlocked first' : undefined}
                        onClick={() => {
                          const rect = moreButtonRef.current?.getBoundingClientRect();
                          setAppearancePosition(rect ? { left: Math.max(8, Math.min(window.innerWidth - 308, rect.right - 300)), top: rect.bottom + 6 } : {});
                          setMoreOpen(false);
                          setAppearanceOpen(true);
                        }}
                      ><Palette size={15} /><span>Appearance &amp; layout</span></button>
                    )}
                    {matches('Customize layout') && (
                      <button type="button" role="menuitem" disabled={page.locked} onClick={() => {
                        const rect = moreButtonRef.current?.getBoundingClientRect();
                        setMoreOpen(false);
                        onCustomizeLayout?.({ left: rect ? Math.max(8, rect.left - 300) : 24, top: rect ? rect.bottom + 6 : 80 });
                      }}><LayoutTemplate size={15} /><span>Customize layout</span></button>
                    )}
                    {matches('Lock page') && <button type="button" role="menuitem" onClick={() => { setMoreOpen(false); void onToggleLock(); }}><Lock size={15} /><span>Lock page</span><span className={`menu-switch ${page.locked ? 'is-on' : ''}`}><span /></span></button>}
                    {matches('Import') && <button type="button" role="menuitem" onClick={() => { setMoreOpen(false); onImport(); }}><FolderOpen size={15} /><span>Import</span></button>}
                    {matches('Export') && <button type="button" role="menuitem" onClick={() => { setMoreOpen(false); onShare(); }}><Download size={15} /><span>Export</span></button>}
                    {matches(favLabel) && <button type="button" role="menuitem" onClick={() => { setMoreOpen(false); onFavorite(); }}><Star size={15} /><span>{favLabel}</span></button>}
                    {hasPrimary && hasTrash && <div className="menu-separator" />}
                    {hasTrash && <button type="button" role="menuitem" className="danger-menu-item" onClick={() => { setMoreOpen(false); onTrash(); }}><Trash2 size={15} /><span>Move to Trash</span></button>}
                    {!hasPrimary && !hasTrash && <div className="block-menu-empty">No matching actions</div>}
                    <div className="more-popover-footer"><span>Edited {editedLabel(editedAt).replace(/^Edited /, '')}</span><span>{wordCount} {wordCount === 1 ? 'word' : 'words'}</span></div>
                  </>
                );
              })()}
            </NotionPopover>
          )}
          {isPage && moveOpen && (
            <MovePageDialog page={page} pages={pages} onClose={closeMoveDialog} onMove={onMove} onError={onError} />
          )}
          {isPage && appearanceOpen && (
            <PageAppearanceMenu page={page} style={appearancePosition} onClose={() => setAppearanceOpen(false)} onChange={onAppearanceChange} />
          )}
        </div>
      </div>
      )}
    </>
  );
}

export const Topbar = memo(TopbarBase);
