import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, BookOpen, CalendarDays, Check, ChevronDown, ChevronRight, CircleHelp, Download,
  FilePlus2, FileText, FolderInput, FolderPlus, Grid2X2, Home as HomeIcon, Keyboard,
  Archive, ArchiveRestore, Inbox, MailOpen, MoreHorizontal, Network, PanelLeftClose, Plus, RefreshCw, Search, Settings, SquarePen,
  SlidersHorizontal, Star, Trash2, X, type LucideIcon,
} from 'lucide-react';
import logo from '../assets/al-dafter-logo.png';
import { api } from '../api';
import type { DatabaseRecord, InboxItem, NewBlockInput, PageRecord, P2PSyncStatus, SidebarGroup, UpdateStatus } from '../../shared/types.js';
import { PageIcon } from './PageIcon';
import { MovePageDialog } from './MovePageDialog';
import { SidebarPageMenu } from './SidebarPageMenu';
import { SyncStatusPill } from './SyncStatusPill.js';

interface Props {
  pages: PageRecord[];
  databases: DatabaseRecord[];
  currentPageId: string | null;
  currentDatabaseId: string | null;
  special: 'home' | 'favorites' | 'trash' | 'graph' | 'meetings' | 'library' | 'settings' | null;
  collapsed: boolean;
  mobileOpen: boolean;
  peekOpen: boolean;
  onPeekOpen: () => void;
  onPeekClose: () => void;
  workspaceName: string;
  workspaceIcon: string;
  p2pStatus: P2PSyncStatus;
  groups: SidebarGroup[];
  sidebarWidth: number;
  onSidebarWidthChange: (width: number) => Promise<boolean>;
  onToggle: () => void;
  onMobileClose: () => void;
  onOpenHome: () => void;
  onOpenGraph: () => void;
  onOpenMeetings: () => void;
  onOpenLibrary: () => void;
  recentPages?: PageRecord[];
  onOpenPage: (id: string) => void;
  onOpenDatabase: (id: string) => void;
  onOpenSettings: (section: 'general' | 'sidebar' | 'import' | 'sync' | 'updates' | 'notifications') => void;
  onOpenTrash: () => void;
  onExport: () => void;
  onUseTemplate: (template: SidebarTemplate) => Promise<void>;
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
  inboxItems: InboxItem[];
  onInboxItemsChange: (updater: (items: InboxItem[]) => InboxItem[]) => void;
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
                aria-label={`${isExpanded ? 'Collapse' : 'Expand'} ${page.title || 'Untitled'}`}
                aria-expanded={hasChildren ? isExpanded : undefined}
                onClick={() => onToggle(page.id)}
                disabled={!hasChildren}
              >
                {hasChildren ? (isExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />) : <span />}
              </button>
              <button type="button" className="tree-page-link" onClick={() => onOpenPage(page.id)} title={page.title || 'Untitled'}>
                <PageIcon name={page.icon} size={16} />
                <span dir="auto">{page.title || 'Untitled'}</span>
              </button>
              <div className="tree-actions">
                <button type="button" title="Add a nested page" aria-label={`Add a page inside ${page.title || 'Untitled'}`} onClick={() => onNewPage(page.id)}>
                  <FilePlus2 size={13} />
                </button>
                <button type="button" title="Delete, duplicate, and more" aria-label={`Delete, duplicate, and more for ${page.title || 'Untitled'}`} onClick={(event) => onPageMenu(page, event.currentTarget)}>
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

export interface SidebarTemplate {
  id: 'blank' | 'meeting' | 'reading' | 'weekly';
  title: string;
  description: string;
  icon: LucideIcon;
  blocks: NewBlockInput[];
}

export const SIDEBAR_TEMPLATES: SidebarTemplate[] = [
  {
    id: 'blank', title: 'Blank page', description: 'Start with a clean page', icon: FilePlus2,
    blocks: [{ kind: 'paragraph', content: '' }],
  },
  {
    id: 'meeting', title: 'Meeting notes', description: 'Agenda, decisions, and next steps', icon: FileText,
    blocks: [
      { kind: 'paragraph', content: '<p><strong>Date:</strong> </p>' },
      { kind: 'heading2', content: '<h2>Agenda</h2>' },
      { kind: 'checklist', content: '<p>Add an agenda item</p>' },
      { kind: 'heading2', content: '<h2>Notes</h2>' },
      { kind: 'paragraph', content: '' },
      { kind: 'heading2', content: '<h2>Next steps</h2>' },
      { kind: 'checklist', content: '<p>Add a next step</p>' },
    ],
  },
  {
    id: 'reading', title: 'Reading list', description: 'Track books and articles', icon: BookOpen,
    blocks: [
      { kind: 'heading2', content: '<h2>Currently reading</h2>' },
      { kind: 'checklist', content: '<p>Add a title</p>' },
      { kind: 'heading2', content: '<h2>Want to read</h2>' },
      { kind: 'checklist', content: '<p>Add a title</p>' },
      { kind: 'heading2', content: '<h2>Finished</h2>' },
      { kind: 'paragraph', content: '' },
    ],
  },
  {
    id: 'weekly', title: 'Weekly plan', description: 'Priorities, tasks, and reflection', icon: CalendarDays,
    blocks: [
      { kind: 'heading2', content: '<h2>Priorities</h2>' },
      { kind: 'checklist', content: '<p>Add a priority</p>' },
      { kind: 'heading2', content: '<h2>Tasks</h2>' },
      { kind: 'checklist', content: '<p>Add a task</p>' },
      { kind: 'heading2', content: '<h2>Notes</h2>' },
      { kind: 'paragraph', content: '' },
    ],
  },
];

function FooterWorkspaceIcon({ icon, name }: { icon: string; name: string }): React.ReactElement {
  if (icon.startsWith('data:image/')) return <img className="workspace-button-icon" src={icon} alt="" />;
  if (icon === 'logo') return <img className="workspace-button-icon" src={logo} alt="" />;
  if (icon.startsWith('asset:') || icon.startsWith('icon:')) return <span className="workspace-button-icon"><PageIcon name={icon} size={22} /></span>;
  return <span className="workspace-button-icon workspace-icon-fallback" aria-hidden="true">{icon || name.trim().charAt(0).toUpperCase() || 'A'}</span>;
}

function SidebarFooter({
  workspaceName, workspaceIcon, p2pStatus, trashActive, onOpenSettings, onOpenTrash, onExport, onUseTemplate, onError,
}: {
  workspaceName: string;
  workspaceIcon: string;
  p2pStatus: P2PSyncStatus;
  trashActive: boolean;
  onOpenSettings: (section: 'general' | 'sidebar' | 'import' | 'sync' | 'updates' | 'notifications') => void;
  onOpenTrash: () => void;
  onExport: () => void;
  onUseTemplate: (template: SidebarTemplate) => Promise<void>;
  onError: (message: string) => void;
}): React.ReactElement {
  const [activeMenu, setActiveMenu] = useState<'workspace' | 'help' | 'quick' | null>(null);
  const [quickPanel, setQuickPanel] = useState<'root' | 'templates'>('root');
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus | null>(null);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const footerRef = useRef<HTMLElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const workspaceButtonRef = useRef<HTMLButtonElement>(null);
  const helpButtonRef = useRef<HTMLButtonElement>(null);
  const quickButtonRef = useRef<HTMLButtonElement>(null);
  const notebookName = workspaceName.trim() || 'AL-Dafter';

  useEffect(() => {
    const unsubscribe = api.updates.onStatus((status) => setUpdateStatus(status));
    void api.updates.status().then(setUpdateStatus).catch(() => undefined);
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!activeMenu) return;
    const trigger = activeMenu === 'workspace' ? workspaceButtonRef.current : activeMenu === 'help' ? helpButtonRef.current : quickButtonRef.current;
    const frame = window.requestAnimationFrame(() => popoverRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus());
    const closeOnOutsidePointer = (event: PointerEvent): void => {
      if (!footerRef.current?.contains(event.target as Node)) setActiveMenu(null);
    };
    const closeOnEscape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setActiveMenu(null);
      trigger?.focus();
    };
    document.addEventListener('pointerdown', closeOnOutsidePointer);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('pointerdown', closeOnOutsidePointer);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [activeMenu, quickPanel]);

  const toggleMenu = (menu: 'workspace' | 'help' | 'quick'): void => {
    setActiveMenu((current) => current === menu ? null : menu);
    if (menu === 'quick') setQuickPanel('root');
  };

  const handleMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const buttons = Array.from(popoverRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
    if (buttons.length === 0) return;
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    let next = current;
    if (event.key === 'ArrowDown') next = (current + 1) % buttons.length;
    else if (event.key === 'ArrowUp') next = (current - 1 + buttons.length) % buttons.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = buttons.length - 1;
    else return;
    event.preventDefault();
    buttons[next]?.focus();
  };

  const checkUpdates = async (): Promise<void> => {
    if (checkingUpdates) return;
    setCheckingUpdates(true);
    try {
      setUpdateStatus(await api.updates.check());
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    } finally {
      setCheckingUpdates(false);
    }
  };

  const updateSummary = checkingUpdates
    ? 'Checking for updates…'
    : updateStatus?.downloaded
      ? `Version ${updateStatus.version ?? ''} is ready to install`
      : updateStatus?.available
        ? `Version ${updateStatus.version ?? ''} is available`
        : updateStatus?.error
          ? 'Update check unavailable'
          : updateStatus?.supported
            ? 'No update available'
            : 'Updates are managed by the desktop app';

  return (
    <footer ref={footerRef} className="sidebar-footer" aria-label="Notebook footer" data-popover-open={activeMenu !== null}>
      <button
        ref={workspaceButtonRef}
        type="button"
        className="workspace-button"
        aria-label={notebookName}
        title={notebookName}
        aria-haspopup="menu"
        aria-expanded={activeMenu === 'workspace'}
        aria-controls={activeMenu === 'workspace' ? 'sidebar-notebook-menu' : undefined}
        onClick={() => toggleMenu('workspace')}
      >
        <FooterWorkspaceIcon icon={workspaceIcon} name={notebookName} />
        <span className="workspace-button-title" dir="auto">{notebookName}</span>
        <span className={`sidebar-sync-dot sync-${p2pStatus.state}`} title={p2pStatus.message ?? (p2pStatus.state === 'synced' ? `${p2pStatus.peers} peers online` : p2pStatus.state)} aria-hidden="true" />
        <ChevronDown className="workspace-button-chevron" size={14} aria-hidden="true" />
      </button>
      <button type="button" className="sidebar-footer-link" onClick={() => { setActiveMenu('quick'); setQuickPanel('templates'); }}>Templates</button>
      <button type="button" className="sidebar-footer-link" aria-label="Import pages" onClick={() => { setActiveMenu(null); onOpenSettings('import'); }}>Import</button>
      <button type="button" className={`sidebar-footer-link ${trashActive ? 'is-active' : ''}`} onClick={() => { setActiveMenu(null); onOpenTrash(); }}>Trash</button>
      <button
        ref={helpButtonRef}
        type="button"
        className="sidebar-footer-link"
        aria-label="Help and shortcuts"
        aria-haspopup="menu"
        aria-expanded={activeMenu === 'help'}
        aria-controls={activeMenu === 'help' ? 'sidebar-help-menu' : undefined}
        onClick={() => toggleMenu('help')}
      >Help</button>
      <span className="sidebar-footer-spacer" />
      <button
        type="button"
        className="sidebar-footer-icon"
        aria-label="Notebook settings"
        title="Notebook settings"
        onClick={() => { setActiveMenu(null); onOpenSettings('general'); }}
      ><Settings size={18} /></button>

      {activeMenu === 'workspace' && (
        <div ref={popoverRef} id="sidebar-notebook-menu" className="sidebar-popover workspace-popover" role="menu" aria-label="Notebook menu" onKeyDown={handleMenuKeyDown}>
          <div className="sidebar-popover-notebook">
            <FooterWorkspaceIcon icon={workspaceIcon} name={notebookName} />
            <div><strong dir="auto">{notebookName}</strong><span>Private local notebook</span><SyncStatusPill status={p2pStatus} /></div>
          </div>
          <button type="button" role="menuitem" onClick={() => { setActiveMenu(null); onOpenSettings('general'); }}><Settings size={16} />Notebook settings</button>
          <button type="button" role="menuitem" onClick={() => { setActiveMenu(null); onOpenSettings('sidebar'); }}><SlidersHorizontal size={16} />Customize sidebar</button>
          <button type="button" role="menuitem" onClick={() => { setActiveMenu(null); onOpenSettings('sync'); }}><Network size={16} />Sync &amp; devices</button>
          <button type="button" role="menuitem" onClick={() => { setActiveMenu(null); onOpenSettings('updates'); }}><Download size={16} />Updates</button>
          <div className="sidebar-popover-note">Stored on this device · No account required</div>
        </div>
      )}

      {activeMenu === 'help' && (
        <div ref={popoverRef} id="sidebar-help-menu" className="sidebar-popover help-popover" role="menu" aria-label="Help and shortcuts" onKeyDown={handleMenuKeyDown}>
          <div className="sidebar-popover-title"><Keyboard size={15} />Help &amp; shortcuts</div>
          <div className="sidebar-shortcut-list">
            <div><span>Search</span><span><kbd>Ctrl</kbd><kbd>K</kbd></span></div>
            <div><span>Find in page</span><span><kbd>Ctrl</kbd><kbd>F</kbd></span></div>
            <div><span>New page</span><span><kbd>Ctrl</kbd><kbd>N</kbd></span></div>
            <div><span>Copy page link</span><span><kbd>Ctrl</kbd><kbd>L</kbd></span></div>
            <div><span>Back / forward</span><span><kbd>Ctrl</kbd><kbd>[</kbd><kbd>]</kbd></span></div>
            <div><span>Dark or light mode</span><span><kbd>Ctrl</kbd><kbd>Shift</kbd><kbd>L</kbd></span></div>
            <div><span>Comment</span><span><kbd>Ctrl</kbd><kbd>Shift</kbd><kbd>M</kbd></span></div>
            <div><span>Duplicate block</span><span><kbd>Ctrl</kbd><kbd>D</kbd></span></div>
            <div><span>Up one level</span><span><kbd>Ctrl</kbd><kbd>Shift</kbd><kbd>U</kbd></span></div>
            <div><span>Toggle sidebar</span><span><kbd>Ctrl</kbd><kbd>\</kbd></span></div>
            <div><span>Block commands</span><kbd>/</kbd></div>
          </div>
          <div className="sidebar-menu-separator" />
          <div className="sidebar-update-status" role="status" aria-live="polite">
            {updateStatus?.downloaded ? <Check size={15} /> : <RefreshCw size={15} className={checkingUpdates ? 'is-spinning' : ''} />}
            <div><strong>AL-Dafter {updateStatus?.currentVersion || 'local build'}</strong><span>{updateSummary}</span></div>
          </div>
          <button type="button" role="menuitem" disabled={checkingUpdates} onClick={() => void checkUpdates()}><RefreshCw size={16} />{checkingUpdates ? 'Checking…' : 'Check for updates'}</button>
          <button type="button" role="menuitem" onClick={() => { setActiveMenu(null); onOpenSettings('updates'); }}><Settings size={16} />Update settings</button>
          <button type="button" role="menuitem" onClick={() => { setActiveMenu(null); onExport(); }}><Download size={16} />Export &amp; backup</button>
        </div>
      )}

      {activeMenu === 'quick' && (
        <div ref={popoverRef} id="sidebar-quick-menu" className="sidebar-popover quick-popover" role="menu" aria-label="Quick actions" onKeyDown={handleMenuKeyDown}>
          {quickPanel === 'root' ? (
            <>
              <div className="sidebar-popover-title">Quick actions</div>
              <button type="button" role="menuitem" aria-haspopup="menu" aria-expanded="true" onClick={() => setQuickPanel('templates')}><FileText size={16} />Templates<ChevronRight size={14} /></button>
              <button type="button" role="menuitem" onClick={() => { setActiveMenu(null); onOpenSettings('import'); }}><FolderInput size={16} />Import</button>
              <button type="button" role="menuitem" onClick={() => { setActiveMenu(null); onExport(); }}><Download size={16} />Export</button>
              <button type="button" role="menuitem" className={`sidebar-quick-trash ${trashActive ? 'is-active' : ''}`} onClick={() => { setActiveMenu(null); onOpenTrash(); }}><Trash2 size={16} />Trash</button>
              <div className="sidebar-popover-note">Everything stays on this device</div>
            </>
          ) : (
            <>
              <div className="sidebar-popover-subheading">
                <button type="button" role="menuitem" aria-label="Back to quick actions" onClick={() => setQuickPanel('root')}><ArrowLeft size={16} /></button>
                <span>Create from template</span>
              </div>
              {SIDEBAR_TEMPLATES.map((template) => {
                const Icon = template.icon;
                return (
                  <button key={template.id} type="button" role="menuitem" className="sidebar-template-item" onClick={() => { setActiveMenu(null); void onUseTemplate(template).catch(() => undefined); }}>
                    <Icon size={17} /><span><strong>{template.title}</strong><small>{template.description}</small></span>
                  </button>
                );
              })}
            </>
          )}
        </div>
      )}
    </footer>
  );
}

export function Sidebar({
  pages, databases, currentPageId, currentDatabaseId, special, collapsed, mobileOpen, peekOpen, onPeekOpen, onPeekClose,
  workspaceName, workspaceIcon, p2pStatus, groups, sidebarWidth, onSidebarWidthChange,
  onToggle, onMobileClose, onOpenHome, onOpenGraph, onOpenMeetings, onOpenLibrary, recentPages = [], onOpenPage, onOpenDatabase, onOpenSettings,
  onOpenTrash, onExport, onUseTemplate, onAddGroup, onNewPage, onSearch, onTrashPage, onDuplicatePage, onMovePage,
  onRenamePage, onToggleFavorite, onCopyPageLink, onError, inboxItems, onInboxItemsChange,
}: Props): React.ReactElement {
  const visiblePages = useMemo(() => pages.filter((page) => !page.hiddenInTree), [pages]);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(visiblePages.map((page) => page.id)));
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set());
  const [isMobile, setIsMobile] = useState(() => window.innerWidth <= 760);
  const [width, setWidth] = useState(() => Math.max(270, Math.min(600, sidebarWidth)));
  const [resizing, setResizing] = useState(false);
  const [pageMenu, setPageMenu] = useState<{ pageId: string; left: number; top: number } | null>(null);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [inboxFilter, setInboxFilter] = useState<'unread-read' | 'unread' | 'archived' | 'all'>('unread-read');
  const [movePageId, setMovePageId] = useState<string | null>(null);

  useEffect(() => {
    if (!inboxOpen) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setInboxOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [inboxOpen]);

  const sidebarRef = useRef<HTMLElement>(null);
  const widthRef = useRef(width);
  const widthSaveSequenceRef = useRef(0);
  const pendingWidthSaveRef = useRef<{ token: number } | null>(null);
  const sidebarWidthRef = useRef(sidebarWidth);
  sidebarWidthRef.current = sidebarWidth;
  const knownPageIds = useRef(new Set(visiblePages.map((page) => page.id)));
  const favorites = useMemo(() => visiblePages.filter((page) => page.favorite), [visiblePages]);
  const standaloneDatabases = useMemo(() => databases.filter((database) => !database.pageId), [databases]);
  const topLevelPages = useMemo(() => visiblePages.filter((page) => !page.parentId), [visiblePages]);
  const sidebarGroups = groups.length > 0 ? groups : [{ id: 'private', name: 'Private', pageIds: topLevelPages.map((page) => page.id) }];
  const groupedPageIds = new Set(sidebarGroups.flatMap((group) => group.pageIds));
  const otherPages = topLevelPages.filter((page) => !groupedPageIds.has(page.id));
  const sidebarHidden = isMobile && !mobileOpen;

  useEffect(() => {
    const update = (): void => setIsMobile(window.innerWidth <= 760);
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  const commitWidth = (next: number): void => {
    const token = ++widthSaveSequenceRef.current;
    pendingWidthSaveRef.current = { token };
    const settle = (saved: boolean): void => {
      const pending = pendingWidthSaveRef.current;
      if (!pending || pending.token !== token) return;
      pendingWidthSaveRef.current = null;
      if (saved) return;
      const persisted = Math.max(270, Math.min(600, sidebarWidthRef.current));
      widthRef.current = persisted;
      setWidth(persisted);
    };
    void onSidebarWidthChange(next).then((saved) => settle(saved)).catch(() => settle(false));
  };

  useEffect(() => {
    if (pendingWidthSaveRef.current) return;
    const next = Math.max(270, Math.min(600, sidebarWidth));
    widthRef.current = next;
    setWidth(next);
  }, [sidebarWidth]);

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
      commitWidth(widthRef.current);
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
    commitWidth(next);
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
  const isPeeking = isCollapsed && peekOpen;

  return (
    <>
    <aside
      ref={sidebarRef}
      className={`sidebar ${mobileOpen ? 'is-mobile-open' : ''} ${isCollapsed ? 'is-collapsed' : ''} ${isPeeking ? 'is-peeking' : ''} ${resizing ? 'is-resizing' : ''}`}
      style={!isMobile ? { width, flexBasis: width } : undefined}
      aria-label="Workspace navigation"
      inert={sidebarHidden || (isCollapsed && !isPeeking)}
      aria-hidden={sidebarHidden || (isCollapsed && !isPeeking) || undefined}
    >
      <div className="sidebar-content" onMouseEnter={() => { if (isCollapsed) onPeekOpen(); }} onMouseLeave={() => { if (isCollapsed) onPeekClose(); }}>
      <header className="sidebar-header">
        <img className="sidebar-app-logo" src={logo} alt="AL-Dafter" width={20} height={20} />
        <button type="button" className="sidebar-header-button" onClick={onToggle} aria-label={isPeeking ? 'Pin sidebar open' : 'Hide sidebar'} title={isPeeking ? 'Pin sidebar open' : 'Hide sidebar'}>
          <PanelLeftClose size={17} />
        </button>
        <button type="button" className="sidebar-header-button mobile-close" onClick={onMobileClose} aria-label="Close sidebar">
          <X size={18} />
        </button>
        <span className="sidebar-header-spacer" />
        <div className="sidebar-inbox-wrap">
          <button type="button" className={`sidebar-header-button ${inboxOpen ? 'is-active' : ''}`} onClick={() => setInboxOpen((value) => !value)} aria-label="Inbox" title="Inbox" aria-expanded={inboxOpen}>
            <Inbox size={17} />
          </button>
          {inboxOpen && (() => {
            const visible = inboxItems.filter((item) => {
              if (inboxFilter === 'archived') return item.archived;
              if (inboxFilter === 'all') return true;
              if (inboxFilter === 'unread') return !item.archived && !item.read;
              return !item.archived;
            });
            const unreadCount = inboxItems.filter((item) => !item.archived && !item.read).length;
            const emptyCopy = inboxFilter === 'archived' ? 'No archived notifications.'
              : inboxFilter === 'unread' ? 'No unread notifications.'
              : inboxFilter === 'all' ? 'No notifications in this workspace yet.'
              : "You're all caught up. Updates and local notices appear here.";
            const markRead = (id: string, read: boolean): void => onInboxItemsChange((items) => items.map((item) => item.id === id ? { ...item, read } : item));
            const archive = (id: string, archived: boolean): void => onInboxItemsChange((items) => items.map((item) => item.id === id ? { ...item, archived, read: true } : item));
            const timeLabel = (timestamp: number): string => {
              const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
              if (seconds < 60) return 'now';
              if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
              if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
              return `${Math.floor(seconds / 86400)}d`;
            };
            return (
              <div className="sidebar-popover inbox-popover" role="dialog" aria-label="Inbox">
                <div className="sidebar-popover-title"><Inbox size={15} />Inbox{unreadCount > 0 && <span className="inbox-unread-count" aria-label={`${unreadCount} unread`}>{unreadCount}</span>}</div>
                <select
                  className="inbox-filter"
                  aria-label="Inbox filter"
                  value={inboxFilter}
                  onChange={(event) => setInboxFilter(event.target.value as typeof inboxFilter)}
                >
                  <option value="unread-read">Unread and read</option>
                  <option value="unread">Unread only</option>
                  <option value="archived">Archived</option>
                  <option value="all">All workspace updates</option>
                </select>
                <div className="inbox-list" role="list" aria-label="Notifications">
                  {visible.length === 0 && <div className="inbox-empty"><Check size={15} /><span>{emptyCopy}</span></div>}
                  {visible.map((item) => (
                    <div className={`inbox-item ${item.read ? 'is-read' : ''}`} role="listitem" key={item.id} data-testid="inbox-item">
                      <button type="button" className="inbox-item-open" onClick={() => markRead(item.id, true)}>
                        <span className={`inbox-item-dot ${item.read ? 'is-read' : ''}`} aria-hidden="true" />
                        <span className="inbox-item-text" title={item.text}>{item.kind === 'error' ? '⚠ ' : ''}{item.text}</span>
                        <time aria-label="When">{timeLabel(item.createdAt)}</time>
                      </button>
                      <button
                        type="button"
                        className="icon-button small"
                        aria-label={item.archived ? 'Restore notification' : 'Archive notification'}
                        onClick={() => archive(item.id, !item.archived)}
                      >{item.archived ? <ArchiveRestore size={13} /> : <Archive size={13} />}</button>
                    </div>
                  ))}
                </div>
                {inboxFilter !== 'archived' && visible.some((item) => item.read) && (
                  <div className="inbox-bulk">
                    <button type="button" onClick={() => onInboxItemsChange((items) => items.map((item) => (!item.archived && item.read) ? { ...item, archived: true } : item))}><Archive size={13} />Archive read</button>
                    <button type="button" onClick={() => onInboxItemsChange((items) => items.map((item) => item.archived ? item : { ...item, archived: true, read: true }))}><MailOpen size={13} />Archive all</button>
                  </div>
                )}
                <button type="button" role="menuitem" onClick={() => { setInboxOpen(false); onOpenSettings('notifications'); }}><Settings size={16} />Notification settings</button>
              </div>
            );
          })()}
        </div>
        <button type="button" className="sidebar-header-button" onClick={() => onNewPage(null)} aria-label="New page" title="New page">
          <SquarePen size={17} />
        </button>
      </header>

      <button type="button" className="sidebar-search" onClick={onSearch}>
        <Search size={15} />
        <span>Search</span>
        <kbd>Ctrl K</kbd>
      </button>

      <nav className="sidebar-nav" aria-label="Main navigation">
        <button type="button" className={special === 'home' ? 'is-active' : ''} onClick={onOpenHome} data-tooltip="Home  Alt+1" aria-label="Home">
          <HomeIcon size={16} strokeWidth={1.8} /><span>Home</span>
        </button>
        <button type="button" className={special === 'graph' ? 'is-active' : ''} onClick={onOpenGraph} data-tooltip="Graph  Alt+2" aria-label="Graph">
          <Network size={16} strokeWidth={1.8} /><span>Graph</span>
        </button>
        <button type="button" className={special === 'library' ? 'is-active' : ''} onClick={onOpenLibrary} data-tooltip="Library" aria-label="Library">
          <BookOpen size={16} /><span>Library</span>
        </button>
        <button type="button" className={special === 'meetings' ? 'is-active' : ''} onClick={onOpenMeetings} data-tooltip="Meetings  Alt+3" aria-label="Meetings">
          <CalendarDays size={16} strokeWidth={1.8} /><span>Meetings</span>
        </button>
      </nav>

      {recentPages.length > 0 && (
        <section className="sidebar-group sidebar-recents" aria-label="Recent pages">
          <div className="sidebar-section-heading"><span>Recents</span></div>
          {recentPages.map((page) => (
            <button
              type="button" key={page.id}
              className={`recents-row ${currentPageId === page.id ? 'is-active' : ''}`}
              onClick={() => onOpenPage(page.id)}
            >
              <PageIcon name={page.icon} size={15} /><span dir="auto">{page.title || 'Untitled'}</span>
            </button>
          ))}
        </section>
      )}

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

      <SidebarFooter
        workspaceName={workspaceName}
        workspaceIcon={workspaceIcon}
        p2pStatus={p2pStatus}
        trashActive={special === 'trash'}
        onOpenSettings={onOpenSettings}
        onOpenTrash={onOpenTrash}
        onExport={onExport}
        onUseTemplate={onUseTemplate}
        onError={onError}
      />
      </div>
    </aside>
    {!isMobile && isCollapsed && !peekOpen && <div className="sidebar-peek-edge" aria-hidden="true" onMouseEnter={onPeekOpen} onMouseLeave={onPeekClose} />}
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
