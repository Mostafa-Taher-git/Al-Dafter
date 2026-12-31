import { createContext, memo, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, BookOpen, CalendarDays, Check, CheckCheck, ChevronDown, ChevronRight, ChevronsUpDown, CircleHelp, Download, ExternalLink,
  FilePlus2, FileText, FolderInput, FolderPlus, Grid2X2, Home as HomeIcon, Keyboard,
  Inbox, Lock, MailOpen, MoreHorizontal, Network, PanelLeftClose, Plus, RefreshCw, Search, Settings, SquarePen,
  SlidersHorizontal, Star, Trash2, Unlock, X, type LucideIcon,
} from 'lucide-react';
import logo from '../assets/al-dafter-logo.png';
import { api } from '../api';
import type { DatabaseRecord, InboxItem, NewBlockInput, PageRecord, P2PSyncStatus, SidebarGroup, UpdateStatus } from '../../shared/types.js';
import { getLockedSectionForPage, isSectionUnlocked } from '../../shared/section-lock.js';
import { PageIcon } from './PageIcon';
import { MovePageDialog } from './MovePageDialog';
import { SidebarPageMenu } from './SidebarPageMenu';
import { SyncStatusPill } from './SyncStatusPill.js';
import { WorkspaceSelect } from './WorkspaceSelect';
import { WorkspacePopover, WorkspaceTooltip } from './RadixUI';
import { endPageDrag, getActivePageDrag, hasPageDrag, readPageDrag, startPageDrag, type PageDragPayload } from '../page-drag';
import { isDescendantOf } from '../workspace-helpers';
import { useMobilePlatform } from '../viewport';

type PageDropZone = 'before' | 'after' | 'inside';
interface SidebarDropTarget { pageId?: string; groupId?: string; zone: PageDropZone | 'section' }
interface SidebarDragApi {
  dropTarget: SidebarDropTarget | null;
  draggingId: string | null;
  begin: (id: string) => void;
  end: () => void;
  hover: (pageId: string, zone: PageDropZone) => void;
  leave: (pageId: string) => void;
  drop: (pageId: string, zone: PageDropZone, sectionKey: string) => void;
  hoverSection: (groupId: string) => void;
  leaveSection: (groupId: string) => void;
  dropSection: (groupId: string) => void;
}
const SidebarDragContext = createContext<SidebarDragApi | null>(null);

function dropZone(event: React.DragEvent<HTMLElement>): PageDropZone {
  const rect = event.currentTarget.getBoundingClientRect();
  const ratio = (event.clientY - rect.top) / Math.max(1, rect.height);
  return ratio < 0.3 ? 'before' : ratio > 0.7 ? 'after' : 'inside';
}

interface Props {
  pages: PageRecord[];
  databases: DatabaseRecord[];
  currentPageId: string | null;
  currentDatabaseId: string | null;
  special: 'home' | 'favorites' | 'trash' | 'graph' | 'meetings' | 'library' | 'settings' | null;
  collapsed: boolean;
  instantToggle?: boolean;
  collapseSectionsOnStartup?: boolean;
  settingsReady?: boolean;
  mobileOpen: boolean;
  peekOpen: boolean;
  onPeekOpen: () => void;
  onPeekClose: () => void;
  workspaceName: string;
  workspaceIcon: string;
  p2pStatus: P2PSyncStatus;
  groups: SidebarGroup[];
  unlockedSections?: ReadonlyMap<string, number>;
  onRequestUnlockSection?: (section: SidebarGroup, onUnlocked?: () => void) => void;
  onLockSection?: (sectionId: string) => void;
  sidebarWidth: number;
  onSidebarWidthChange: (width: number) => Promise<boolean>;
  onToggle: () => void;
  onMobileClose: () => void;
  onOpenHome: () => void;
  onOpenGraph: () => void;
  onOpenMeetings: () => void;
  onOpenLibrary: () => void;
  onOpenPage: (id: string) => void;
  onOpenDatabase: (id: string) => void;
  onDeleteDatabase: (id: string) => Promise<void>;
  onOpenSettings: (section: 'general' | 'sidebar' | 'import' | 'sync' | 'updates' | 'notifications' | 'help') => void;
  onOpenTrash: () => void;
  onExport: () => void;
  onUseTemplate: (template: SidebarTemplate) => Promise<void>;
  onAddGroup: () => void;
  onNewPage: (parentId?: string | null, groupId?: string) => void;
  onSearch: () => void;
  onTrashPage: (id: string) => void;
  onDuplicatePage: (id: string) => Promise<void>;
  onMovePage: (id: string, parentId: string | null, position?: number | null) => Promise<void>;
  isPageLocked?: (pageId: string) => boolean;
  onRequireUnlockPage?: (pageId: string, onUnlocked: () => void, reason?: string) => boolean;
  onMovePageToSection: (id: string, groupId: string, position?: number | null) => Promise<void>;
  onEditorPageDrop: (payload: PageDragPayload, parentId: string | null, position?: number | null, groupId?: string | null) => Promise<void>;
  onRenamePage: (id: string) => Promise<void>;
  onToggleFavorite: (id: string) => Promise<void>;
  onCopyPageLink: (id: string) => Promise<void>;
  onError: (message: string) => void;
  inboxItems: InboxItem[];
  onInboxItemsChange: (updater: (items: InboxItem[]) => InboxItem[]) => void;
}

function PageTreeBase({
  pages, childrenByParent, pageById, parentId, depth, currentPageId, expanded, rootPageIds, flattenRoots = false,
  sectionKey, rootLimit, shownAll, onShowAll, onExpand, onToggle, onOpenPage, onNewPage, onPageMenu,
}: {
  pages: PageRecord[];
  childrenByParent: Map<string | null, PageRecord[]>;
  pageById: Map<string, PageRecord>;
  parentId: string | null;
  rootPageIds?: Set<string>;
  flattenRoots?: boolean;
  depth: number;
  currentPageId: string | null;
  expanded: Set<string>;
  sectionKey?: string;
  rootLimit?: number;
  shownAll: Set<string>;
  onShowAll: (key: string) => void;
  onExpand: (id: string) => void;
  onToggle: (id: string) => void;
  onOpenPage: (id: string) => void;
  onNewPage: (parentId: string | null) => void;
  onPageMenu: (page: PageRecord, anchor: HTMLElement) => void;
}): React.ReactElement {
  const drag = useContext(SidebarDragContext);
  const allChildren = childrenByParent.get(parentId) ?? [];
  const children = rootPageIds && parentId === null
    ? flattenRoots
      ? [...rootPageIds].map((id) => pageById.get(id)).filter((page): page is PageRecord => Boolean(page))
      : allChildren.filter((page) => rootPageIds.has(page.id))
    : allChildren;
  const capKey = parentId === null ? `root:${sectionKey ?? 'default'}` : `child:${parentId}`;
  const limit = shownAll.has(capKey) || rootLimit === undefined ? null : parentId === null ? rootLimit : 5;
  let rendered = limit !== null && children.length > limit ? children.slice(0, limit) : children;
  if (limit !== null && currentPageId) {
    // Keep the open page reachable: include its root even beyond the cap.
    let activeRootId = currentPageId;
    const seen = new Set<string>();
    while (pageById.get(activeRootId)?.parentId && !seen.has(activeRootId)) {
      seen.add(activeRootId);
      activeRootId = pageById.get(activeRootId)!.parentId!;
    }
    const active = children.find((page) => page.id === activeRootId);
    if (active && !rendered.includes(active)) rendered = [...rendered, active];
  }
  const hiddenCount = children.length - rendered.length;
  return (
    <div className="page-tree-level">
      {rendered.map((page) => {
        const hasChildren = (childrenByParent.get(page.id)?.length ?? 0) > 0;
        const isExpanded = expanded.has(page.id);
        const dropClass = drag?.dropTarget?.pageId === page.id ? ` is-drop-${drag.dropTarget.zone}` : '';
        return (
          <div key={page.id} className="page-tree-node">
            <div
              className={`page-tree-row ${currentPageId === page.id ? 'is-active' : ''}${drag?.draggingId === page.id ? ' is-dragging' : ''}${dropClass}`}
              style={{ paddingInlineStart: 8 + depth * 8 }}
              draggable
              data-page-id={page.id}
              onDragStart={(event) => {
                startPageDrag(event, { pageId: page.id, source: 'sidebar' });
                drag?.begin(page.id);
              }}
              onDragEnd={() => { endPageDrag(); drag?.end(); }}
              onDragOver={(event) => {
                if (!hasPageDrag(event)) return;
                event.preventDefault();
                event.stopPropagation();
                event.dataTransfer.dropEffect = 'move';
                drag?.hover(page.id, dropZone(event));
              }}
              onDragLeave={() => drag?.leave(page.id)}
              onDrop={(event) => {
                if (!hasPageDrag(event)) return;
                event.preventDefault();
                event.stopPropagation();
                drag?.drop(page.id, dropZone(event), sectionKey ?? '');
              }}
              onContextMenu={(event) => {
                event.preventDefault();
                onPageMenu(page, event.currentTarget);
              }}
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
                <button type="button" title="Add a nested page" aria-label={`Add a page inside ${page.title || 'Untitled'}`} onClick={() => { onExpand(page.id); onNewPage(page.id); }}>
                  <FilePlus2 size={13} />
                </button>
                <button type="button" title="Delete, duplicate, and more" aria-label={`Delete, duplicate, and more for ${page.title || 'Untitled'}`} onClick={(event) => onPageMenu(page, event.currentTarget)}>
                  <MoreHorizontal size={14} />
                </button>
              </div>
            </div>
            {hasChildren && isExpanded && (
              <PageTree
                pages={pages} childrenByParent={childrenByParent} pageById={pageById} parentId={page.id} depth={depth + 1}
                currentPageId={currentPageId} expanded={expanded} sectionKey={sectionKey} rootLimit={rootLimit} shownAll={shownAll}
                onShowAll={onShowAll} onExpand={onExpand} onToggle={onToggle}
                onOpenPage={onOpenPage} onNewPage={onNewPage} onPageMenu={onPageMenu}
              />
            )}
          </div>
        );
      })}
      {hiddenCount > 0 && (
        <button type="button" className="sidebar-show-more" onClick={() => onShowAll(capKey)}>
          View all ({children.length})
        </button>
      )}
    </div>
  );
}

const PageTree = memo(PageTreeBase);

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
  // Footer stays a text/vector badge only: no <img> means no broken-image glyph
  // in packaged builds or when a custom asset reference has not resolved.
  if (icon.startsWith('data:image/')) return <img className="workspace-button-icon" src={icon} alt="" />;
  if (icon.startsWith('asset:') || icon.startsWith('icon:')) return <span className="workspace-button-icon"><PageIcon name={icon} size={22} /></span>;
  const label = icon && icon !== 'logo' && !icon.startsWith('data:') && !icon.startsWith('asset:')
    ? icon : name.trim().charAt(0).toUpperCase() || 'A';
  return <span className="workspace-button-icon workspace-icon-fallback" aria-hidden="true">{label}</span>;
}

function SidebarFooter({
  workspaceName, workspaceIcon, p2pStatus, trashActive, onOpenSettings, onOpenTrash, onExport, onUseTemplate, onError,
}: {
  workspaceName: string;
  workspaceIcon: string;
  p2pStatus: P2PSyncStatus;
  trashActive: boolean;
  onOpenSettings: (section: 'general' | 'sidebar' | 'import' | 'sync' | 'updates' | 'notifications' | 'help') => void;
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
      <WorkspacePopover
        open={activeMenu === 'workspace'}
        onOpenChange={(open) => setActiveMenu(open ? 'workspace' : null)}
        className="sidebar-popover workspace-popover"
        role="menu"
        ariaLabel="Notebook menu"
        side="top"
        align="start"
        mobileSheet
        contentRef={popoverRef}
        onKeyDown={handleMenuKeyDown}
        trigger={
          <button
            ref={workspaceButtonRef}
            type="button"
            className="workspace-button"
            aria-label={notebookName}
            title={notebookName}
            aria-haspopup="menu"
            aria-expanded={activeMenu === 'workspace'}
          >
            <FooterWorkspaceIcon icon={workspaceIcon} name={notebookName} />
            <span className="workspace-button-title" dir="auto">{notebookName}</span>
            <span className={`sidebar-sync-dot sync-${p2pStatus.state}`} title={p2pStatus.message ?? (p2pStatus.state === 'synced' ? `${p2pStatus.peers} peers online` : p2pStatus.state)} aria-hidden="true" />
            <ChevronsUpDown className="workspace-button-chevron" size={14} aria-hidden="true" />
          </button>
        }
      >
        <div className="sidebar-popover-notebook">
          <FooterWorkspaceIcon icon={workspaceIcon} name={notebookName} />
          <div><strong dir="auto">{notebookName}</strong><span>Private local notebook</span><SyncStatusPill status={p2pStatus} /></div>
        </div>
        <button type="button" role="menuitem" onClick={() => { setActiveMenu(null); onOpenSettings('general'); }}><Settings size={16} />Notebook settings</button>
        <button type="button" role="menuitem" onClick={() => { setActiveMenu(null); onOpenSettings('sidebar'); }}><SlidersHorizontal size={16} />Customize sidebar</button>
        <button type="button" role="menuitem" onClick={() => { setActiveMenu(null); onOpenSettings('sync'); }}><Network size={16} />Sync &amp; devices</button>
        <div className="sidebar-popover-note">Stored on this device · No account required</div>
      </WorkspacePopover>

      <WorkspacePopover
        open={activeMenu === 'help'}
        onOpenChange={(open) => setActiveMenu(open ? 'help' : null)}
        className="sidebar-popover help-popover"
        role="menu"
        ariaLabel="Help and shortcuts"
        side="top"
        align="start"
        mobileSheet
        contentRef={popoverRef}
        onKeyDown={handleMenuKeyDown}
        trigger={
          <button
            ref={helpButtonRef}
            type="button"
            className="sidebar-footer-icon"
            aria-label="Help and shortcuts"
            title="Help and shortcuts"
            aria-haspopup="menu"
            aria-expanded={activeMenu === 'help'}
          ><CircleHelp size={20} /></button>
        }
      >
          <div className="sidebar-update-status" role="status" aria-live="polite">
            {updateStatus?.downloaded ? <Check size={15} /> : <RefreshCw size={15} className={checkingUpdates ? 'is-spinning' : ''} />}
            <div><strong>AL-Dafter {updateStatus?.currentVersion || 'local build'}</strong><span>{updateSummary}</span></div>
          </div>
          <button type="button" role="menuitem" disabled={checkingUpdates} onClick={() => void checkUpdates()}><RefreshCw size={16} />{checkingUpdates ? 'Checking…' : 'Check for updates'}</button>
          <button type="button" role="menuitem" onClick={() => { setActiveMenu(null); onOpenSettings('help'); }}><Keyboard size={16} />Help &amp; shortcuts</button>
          <button type="button" role="menuitem" onClick={() => { setActiveMenu(null); void api.openExternal('https://github.com/Mostafa-Taher-git/Al-Dafter/issues/new'); }}><ExternalLink size={16} />Report an issue</button>
          <button type="button" role="menuitem" onClick={() => { setActiveMenu(null); onOpenSettings('updates'); }}><Settings size={16} />Update settings</button>
          <button type="button" role="menuitem" onClick={() => { setActiveMenu(null); onExport(); }}><Download size={16} />Export &amp; backup</button>
      </WorkspacePopover>

      <WorkspacePopover
        open={activeMenu === 'quick'}
        onOpenChange={(open) => { setActiveMenu(open ? 'quick' : null); if (open) setQuickPanel('root'); }}
        className="sidebar-popover quick-popover"
        role="menu"
        ariaLabel="Quick actions"
        side="top"
        align="start"
        mobileSheet
        contentRef={popoverRef}
        onKeyDown={handleMenuKeyDown}
        trigger={
          <button
            ref={quickButtonRef}
            type="button"
            className="sidebar-footer-icon"
            aria-label="Quick actions"
            title="Quick actions"
            aria-haspopup="menu"
            aria-expanded={activeMenu === 'quick'}
          ><Grid2X2 size={20} /></button>
        }
      >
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
      </WorkspacePopover>
    </footer>
  );
}

function SidebarBase({
  pages, databases, currentPageId, currentDatabaseId, special, collapsed, instantToggle = false, collapseSectionsOnStartup = false, settingsReady = true, mobileOpen, peekOpen, onPeekOpen, onPeekClose,
  workspaceName, workspaceIcon, p2pStatus, groups, unlockedSections, onRequestUnlockSection, onLockSection, sidebarWidth, onSidebarWidthChange,
  onToggle, onMobileClose, onOpenHome, onOpenGraph, onOpenMeetings, onOpenLibrary, onOpenPage, onOpenDatabase, onDeleteDatabase, onOpenSettings,
  onOpenTrash, onExport, onUseTemplate, onAddGroup, onNewPage, onSearch, onTrashPage, onDuplicatePage, onMovePage, isPageLocked, onRequireUnlockPage,
  onMovePageToSection, onEditorPageDrop,
  onRenamePage, onToggleFavorite, onCopyPageLink, onError, inboxItems, onInboxItemsChange,
}: Props): React.ReactElement {
  const visiblePages = useMemo(() => pages.filter((page) => !page.hiddenInTree), [pages]);
  const pageById = useMemo(() => new Map(visiblePages.map((page) => [page.id, page])), [visiblePages]);
  // One O(N) pass: every row lookup (children, hasChildren) is O(1) afterwards.
  const childrenByParent = useMemo(() => {
    const map = new Map<string | null, PageRecord[]>();
    for (const page of visiblePages) {
      const bucket = map.get(page.parentId);
      if (bucket) bucket.push(page); else map.set(page.parentId, [page]);
    }
    for (const bucket of map.values()) bucket.sort((left, right) => left.position - right.position || left.title.localeCompare(right.title));
    return map;
  }, [visiblePages]);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [shownAll, setShownAll] = useState<Set<string>>(() => new Set());
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set());
  const isMobile = useMobilePlatform();
  const [width, setWidth] = useState(() => Math.max(270, Math.min(600, sidebarWidth)));
  const [resizing, setResizing] = useState(false);
  const [pageMenu, setPageMenu] = useState<{ pageId: string; left: number; top: number } | null>(null);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [inboxFilter, setInboxFilter] = useState<'all' | 'unread'>('all');
  const [movePageId, setMovePageId] = useState<string | null>(null);
  const [databaseMenu, setDatabaseMenu] = useState<{ id: string; left: number; top: number; side: 'left' | 'right' } | null>(null);
  const [databaseMenuConfirm, setDatabaseMenuConfirm] = useState<string | null>(null);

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
  const unlockedMap = useMemo(() => unlockedSections ?? new Map<string, number>(), [unlockedSections]);
  const standaloneDatabases = useMemo(() => databases.filter((database) => !database.pageId), [databases]);
  const topLevelPages = useMemo(() => visiblePages.filter((page) => !page.parentId), [visiblePages]);
  const sidebarGroups = useMemo(
    () => (groups.length > 0 ? groups : [{ id: 'private', name: 'Private', pageIds: topLevelPages.map((page) => page.id) }]),
    [groups, topLevelPages],
  );
  const favorites = useMemo(
    () => visiblePages.filter((page) => page.favorite && !getLockedSectionForPage(page.id, pages, sidebarGroups, unlockedMap)),
    [pages, sidebarGroups, unlockedMap, visiblePages],
  );
  // Only huge workspaces need windowing; small vaults keep every page visible.
  const boundedTree = visiblePages.length > 200;
  const groupedPageIds = new Set(sidebarGroups.flatMap((group) => group.pageIds));
  const otherPages = topLevelPages.filter((page) => !groupedPageIds.has(page.id));
  const sidebarHidden = isMobile && !mobileOpen;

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

  const nestedSidebarOverlayRef = useRef(false);
  nestedSidebarOverlayRef.current = Boolean(pageMenu || databaseMenu || movePageId || inboxOpen || databaseMenuConfirm);

  useEffect(() => {
    if (!isMobile || !mobileOpen) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = window.requestAnimationFrame(() => sidebarRef.current?.querySelector<HTMLElement>('button:not(:disabled)')?.focus());
    const closeOnEscape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (
        nestedSidebarOverlayRef.current
        || document.querySelector('[data-radix-popper-content-wrapper], .mobile-sheet-backdrop, .confirm-dialog-backdrop, .modal-backdrop, .sidebar-page-menu')
      ) {
        return;
      }
      event.preventDefault();
      onMobileClose();
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('keydown', closeOnEscape);
      if (previous?.isConnected) previous.focus();
    };
  }, [isMobile, mobileOpen, onMobileClose]);

  // Only the ancestors of the open page start expanded: a 1,600-page workspace
  // must never mount every subtree on load.
  useEffect(() => {
    if (!currentPageId) return;
    const ancestors: string[] = [];
    const seen = new Set<string>();
    let cursor = pageById.get(currentPageId)?.parentId ?? null;
    while (cursor && !seen.has(cursor)) {
      seen.add(cursor);
      ancestors.push(cursor);
      cursor = pageById.get(cursor)?.parentId ?? null;
    }
    if (ancestors.length === 0) return;
    setExpanded((current) => {
      const next = new Set(current);
      let changed = false;
      for (const id of ancestors) if (!next.has(id)) { next.add(id); changed = true; }
      return changed ? next : current;
    });
  }, [currentPageId, pageById]);

  const expandPage = useCallback((id: string): void => {
    setExpanded((current) => current.has(id) ? current : new Set(current).add(id));
  }, []);

  const showAllChildren = useCallback((key: string): void => {
    setShownAll((current) => current.has(key) ? current : new Set(current).add(key));
  }, []);

  const toggle = (id: string): void => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const startupCollapseAppliedRef = useRef(false);
  useEffect(() => {
    if (!settingsReady || startupCollapseAppliedRef.current) return;
    startupCollapseAppliedRef.current = true;
    if (!collapseSectionsOnStartup) return;
    setCollapsedGroups(new Set(['__favorites', '__other', ...sidebarGroups.map((group) => group.id)]));
  }, [settingsReady, collapseSectionsOnStartup, sidebarGroups]);

  const toggleGroup = (id: string): void => {
    setCollapsedGroups((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const expandGroup = (id: string): void => {
    setCollapsedGroups((current) => {
      if (!current.has(id)) return current;
      const next = new Set(current);
      next.delete(id);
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

  // --- Pass D: Sidebar <-> editor drag and drop -----------------------------
  const [dropTarget, setDropTarget] = useState<SidebarDropTarget | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);

  const positionForTarget = (target: PageRecord, zone: 'before' | 'after', draggedId: string): number => {
    const siblings = visiblePages
      .filter((page) => page.parentId === target.parentId && page.id !== draggedId)
      .sort((left, right) => left.position - right.position);
    const index = siblings.findIndex((page) => page.id === target.id);
    return zone === 'before' ? Math.max(0, index) : Math.max(0, index) + 1;
  };

  const applyDrop = (target: PageRecord, zone: PageDropZone, sectionKey: string): void => {
    const payload = getActivePageDrag();
    setDropTarget(null);
    if (!payload) return;
    if (payload.pageId === target.id || isDescendantOf(target.id, payload.pageId, visiblePages)) return;
    const dropGroupId = zone !== 'inside' && target.parentId === null
      ? (sectionKey.startsWith('group:') ? sectionKey.slice(6) : sectionKey === 'other' ? '__other' : null)
      : null;
    if (payload.source === 'editor') {
      const parentId = zone === 'inside' ? target.id : target.parentId;
      const position = zone === 'inside' ? null : positionForTarget(target, zone, payload.pageId);
      void onEditorPageDrop(payload, parentId, position, dropGroupId).catch(() => undefined);
      if (zone === 'inside') setExpanded((current) => new Set(current).add(target.id));
      return;
    }
    if (zone === 'inside') {
      void onMovePage(payload.pageId, target.id).catch(() => undefined);
      setExpanded((current) => new Set(current).add(target.id));
    } else {
      const position = positionForTarget(target, zone, payload.pageId);
      if (dropGroupId) {
        const currentOwner = sidebarGroups.find((group) => group.pageIds.includes(payload.pageId))?.id ?? '__other';
        const draggedPage = pageById.get(payload.pageId);
        if (currentOwner !== dropGroupId || draggedPage?.parentId !== null) {
          void onMovePageToSection(payload.pageId, dropGroupId, position).catch(() => undefined);
          return;
        }
      }
      void onMovePage(payload.pageId, target.parentId, position).catch(() => undefined);
    }
  };

  const applySectionDrop = (groupId: string): void => {
    const payload = getActivePageDrag();
    setDropTarget(null);
    if (!payload) return;
    if (payload.source === 'editor') {
      void onEditorPageDrop(payload, null, null, groupId === '__other' ? '__other' : groupId.startsWith('__') ? null : groupId).catch(() => undefined);
      return;
    }
    if (groupId === '__other') void onMovePageToSection(payload.pageId, '__other').catch(() => undefined);
    else if (groupId.startsWith('__')) void onMovePage(payload.pageId, null).catch(() => undefined);
    else void onMovePageToSection(payload.pageId, groupId).catch(() => undefined);
  };

  const dragApi: SidebarDragApi = {
    dropTarget,
    draggingId,
    begin: setDraggingId,
    end: () => { setDraggingId(null); setDropTarget(null); },
    hover: (pageId, zone) => setDropTarget((current) => current?.pageId === pageId && current.zone === zone ? current : { pageId, zone }),
    leave: (pageId) => setDropTarget((current) => current?.pageId === pageId ? null : current),
    drop: (pageId, zone, sectionKey) => {
      const target = visiblePages.find((page) => page.id === pageId);
      if (target) applyDrop(target, zone, sectionKey);
    },
    hoverSection: (groupId) => setDropTarget((current) => current?.groupId === groupId ? current : { groupId, zone: 'section' }),
    leaveSection: (groupId) => setDropTarget((current) => current?.groupId === groupId ? null : current),
    dropSection: applySectionDrop,
  };

  const sectionDropProps = (groupId: string): React.HTMLAttributes<HTMLDivElement> => ({
    onDragOver: (event: React.DragEvent<HTMLElement>) => {
      if (!hasPageDrag(event)) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = 'move';
      setDropTarget((current) => current?.groupId === groupId ? current : { groupId, zone: 'section' });
    },
    onDragLeave: () => setDropTarget((current) => current?.groupId === groupId ? null : current),
    onDrop: (event: React.DragEvent<HTMLElement>) => {
      if (!hasPageDrag(event)) return;
      event.preventDefault();
      event.stopPropagation();
      applySectionDrop(groupId);
    },
  });

  const isCollapsed = collapsed && !mobileOpen;
  const isPeeking = isCollapsed && peekOpen;

  return (
    <>
    <aside
      ref={sidebarRef}
      className={`sidebar ${mobileOpen ? 'is-mobile-open' : ''} ${isCollapsed ? 'is-collapsed' : ''} ${isPeeking ? 'is-peeking' : ''} ${resizing ? 'is-resizing' : ''} ${instantToggle ? 'is-instant-toggle' : ''}`}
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
          <WorkspacePopover
            open={inboxOpen}
            onOpenChange={setInboxOpen}
            className="sidebar-popover inbox-popover"
            role="dialog"
            ariaLabel="Inbox"
            side="bottom"
            align="start"
            mobileSheet
            trigger={
              <button type="button" className={`sidebar-header-button ${inboxOpen ? 'is-active' : ''}`} aria-label="Inbox" title="Inbox" aria-expanded={inboxOpen}>
                <Inbox size={17} />
              </button>
            }
          >
          {(() => {
            const activeItems = inboxItems.filter((item) => !item.archived);
            const visible = inboxFilter === 'unread' ? activeItems.filter((item) => !item.read) : activeItems;
            const unreadCount = activeItems.filter((item) => !item.read).length;
            const emptyCopy = inboxFilter === 'unread'
              ? 'No unread notifications.'
              : "You're all caught up. Updates and local notices appear here.";
            const markRead = (id: string, read: boolean): void => onInboxItemsChange((items) => items.map((item) => item.id === id ? { ...item, read } : item));
            const clearItem = (id: string): void => onInboxItemsChange((items) => items.filter((item) => item.id !== id));
            const markAllRead = (): void => onInboxItemsChange((items) => items.filter((item) => !item.archived).map((item) => ({ ...item, read: true })));
            const achievedAll = (): void => onInboxItemsChange(() => []);
            const timeLabel = (timestamp: number): string => {
              const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
              if (seconds < 60) return 'now';
              if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
              if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
              return `${Math.floor(seconds / 86400)}d`;
            };
            return (
              <>
                <div className="sidebar-popover-title"><Inbox size={15} />Inbox{unreadCount > 0 && <span className="inbox-unread-count" aria-label={`${unreadCount} unread`}>{unreadCount}</span>}</div>
                <WorkspaceSelect
                  className="inbox-filter"
                  aria-label="Inbox filter"
                  value={inboxFilter}
                  onChange={(event) => setInboxFilter(event.target.value as typeof inboxFilter)}
                >
                  <option value="all">All</option>
                  <option value="unread">Unread only</option>
                </WorkspaceSelect>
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
                        aria-label="Clear notification"
                        title="Clear notification"
                        onClick={() => clearItem(item.id)}
                      ><X size={13} /></button>
                    </div>
                  ))}
                </div>
                {activeItems.length > 0 && (
                  <div className="inbox-bulk">
                    <button type="button" disabled={unreadCount === 0} onClick={markAllRead}><MailOpen size={13} />Mark all as read</button>
                    <button type="button" onClick={achievedAll}><CheckCheck size={13} />Achieved all</button>
                  </div>
                )}
                <button type="button" role="menuitem" onClick={() => { setInboxOpen(false); onOpenSettings('notifications'); }}><Settings size={16} />Notification settings</button>
              </>
            );
          })()}
          </WorkspacePopover>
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
        <WorkspaceTooltip label="Home" shortcut="Alt+1">
          <button type="button" className={special === 'home' ? 'is-active' : ''} onClick={onOpenHome} aria-label="Home">
            <HomeIcon size={16} strokeWidth={1.8} /><span>Home</span>
          </button>
        </WorkspaceTooltip>
        <WorkspaceTooltip label="Graph" shortcut="Alt+2">
          <button type="button" className={special === 'graph' ? 'is-active' : ''} onClick={onOpenGraph} aria-label="Graph">
            <Network size={16} strokeWidth={1.8} /><span>Graph</span>
          </button>
        </WorkspaceTooltip>
        <WorkspaceTooltip label="Library">
          <button type="button" className={special === 'library' ? 'is-active' : ''} onClick={onOpenLibrary} aria-label="Library">
            <BookOpen size={16} /><span>Library</span>
          </button>
        </WorkspaceTooltip>
        <WorkspaceTooltip label="Meetings" shortcut="Alt+3">
          <button type="button" className={special === 'meetings' ? 'is-active' : ''} onClick={onOpenMeetings} aria-label="Meetings">
            <CalendarDays size={16} strokeWidth={1.8} /><span>Meetings</span>
          </button>
        </WorkspaceTooltip>
      </nav>

      <SidebarDragContext.Provider value={dragApi}>
      <div className="sidebar-tree">
        {favorites.length > 0 && (() => {
          const favoritesCollapsed = collapsedGroups.has('__favorites');
          return (
            <section className="sidebar-group sidebar-favorites-section" aria-label="Favorites pages">
              <div className={`sidebar-section-heading${dropTarget?.groupId === '__favorites' ? ' is-drop-target' : ''}`} {...sectionDropProps('__favorites')}>
                <button type="button" className="sidebar-group-toggle" onClick={() => toggleGroup('__favorites')} aria-expanded={!favoritesCollapsed}>
                  <ChevronDown size={13} className={favoritesCollapsed ? 'is-collapsed' : ''} />
                  <span>Favorites</span>
                </button>
              </div>
              {!favoritesCollapsed && (
                <PageTree
                  pages={visiblePages} childrenByParent={childrenByParent} pageById={pageById} parentId={null} rootPageIds={new Set(favorites.map((page) => page.id))} flattenRoots depth={0} currentPageId={currentPageId}
                  sectionKey="favorites" rootLimit={boundedTree ? 3 : undefined} shownAll={shownAll} onShowAll={showAllChildren} onExpand={expandPage}
                  expanded={expanded} onToggle={toggle} onOpenPage={onOpenPage} onNewPage={onNewPage} onPageMenu={openPageMenu}
                />
              )}
            </section>
          );
        })()}
        <div className="sidebar-groups">
          {sidebarGroups.map((group) => {
            const collapsedGroup = collapsedGroups.has(group.id);
            const hasPassword = Boolean(group.passwordLock);
            const unlocked = isSectionUnlocked(group, unlockedSections ?? new Map());
            const isLockedNow = hasPassword && !unlocked;
            return (
              <section className={`sidebar-group${isLockedNow ? ' is-locked' : ''}${hasPassword ? ' has-password-lock' : ''}`} key={group.id} aria-label={`${group.name} pages`}>
                <div className={`sidebar-section-heading${dropTarget?.groupId === group.id ? ' is-drop-target' : ''}`} {...sectionDropProps(group.id)}>
                  <button type="button" className="sidebar-group-toggle" onClick={() => toggleGroup(group.id)} aria-expanded={!collapsedGroup}>
                    <ChevronDown size={13} className={collapsedGroup ? 'is-collapsed' : ''} />
                    {hasPassword && (isLockedNow ? <Lock size={12} className="sidebar-section-lock-icon" aria-label="Password locked" /> : <Unlock size={12} className="sidebar-section-lock-icon is-unlocked" aria-label="Unlocked" />)}
                    <span dir="auto">{group.name}</span>
                  </button>
                  <div className="sidebar-section-heading-actions">
                    {hasPassword && unlocked && (
                      <button type="button" className="icon-button small" onClick={() => onLockSection?.(group.id)} aria-label={`Lock ${group.name}`} title={`Lock ${group.name} now`}><Lock size={12} /></button>
                    )}
                    <button
                      type="button"
                      className="icon-button small"
                      onClick={() => {
                        expandGroup(group.id);
                        if (isLockedNow) onRequestUnlockSection?.(group, () => onNewPage(null, group.id));
                        else onNewPage(null, group.id);
                      }}
                      aria-label={`Add a page to ${group.name}`}
                      title="Add a page"
                    >
                      <Plus size={14} />
                    </button>
                  </div>
                </div>
                {!collapsedGroup && (
                  isLockedNow ? (
                    <button
                      type="button"
                      className="sidebar-locked-row"
                      onClick={() => onRequestUnlockSection?.(group)}
                    >
                      <Lock size={13} />
                      <span>Locked · Enter password</span>
                    </button>
                  ) : (
                    <PageTree
                      pages={visiblePages} childrenByParent={childrenByParent} pageById={pageById} parentId={null} rootPageIds={new Set(group.pageIds)} depth={0} currentPageId={currentPageId}
                      sectionKey={`group:${group.id}`} rootLimit={boundedTree ? 5 : undefined} shownAll={shownAll} onShowAll={showAllChildren} onExpand={expandPage}
                      expanded={expanded} onToggle={toggle} onOpenPage={onOpenPage}
                      onNewPage={onNewPage} onPageMenu={openPageMenu}
                    />
                  )
                )}
              </section>
            );
          })}
        </div>
        {otherPages.length > 0 && (() => {
          const otherCollapsed = collapsedGroups.has('__other');
          return (
            <section className="sidebar-group sidebar-other-pages" aria-label="Other pages">
              <div className={`sidebar-section-heading${dropTarget?.groupId === '__other' ? ' is-drop-target' : ''}`} {...sectionDropProps('__other')}>
                <button type="button" className="sidebar-group-toggle" onClick={() => toggleGroup('__other')} aria-expanded={!otherCollapsed}>
                  <ChevronDown size={13} className={otherCollapsed ? 'is-collapsed' : ''} />
                  <span>Other pages</span>
                </button>
                <button type="button" className="icon-button small" onClick={() => { expandGroup('__other'); onNewPage(null); }} aria-label="Add a page" title="Add a page"><Plus size={14} /></button>
              </div>
              {!otherCollapsed && (
                <PageTree
                  pages={visiblePages} childrenByParent={childrenByParent} pageById={pageById} parentId={null} rootPageIds={new Set(otherPages.map((page) => page.id))} depth={0} currentPageId={currentPageId}
                  sectionKey="other" rootLimit={boundedTree ? 5 : undefined} shownAll={shownAll} onShowAll={showAllChildren} onExpand={expandPage}
                  expanded={expanded} onToggle={toggle} onOpenPage={onOpenPage} onNewPage={onNewPage} onPageMenu={openPageMenu}
                />
              )}
            </section>
          );
        })()}
        {standaloneDatabases.length > 0 && (
          <div className="standalone-databases">
            {standaloneDatabases.map((database) => (
              <div key={database.id} className="standalone-database-row">
                <button
                  type="button"
                  className={`page-tree-row database-row ${currentDatabaseId === database.id ? 'is-active' : ''}`}
                  onClick={() => onOpenDatabase(database.id)}
                >
                  <span className="tree-chevron"><span /></span>
                  <PageIcon name={database.icon} size={16} />
                  <span dir="auto">{database.name}</span>
                </button>
                <button
                  type="button"
                  className="standalone-database-more"
                  aria-label={`${database.name || 'Database'} actions`}
                  aria-expanded={databaseMenu?.id === database.id}
                  onClick={(event) => {
                    event.stopPropagation();
                    const rect = event.currentTarget.getBoundingClientRect();
                    // Flip toward the roomy side so the menu is never clipped at the viewport edge.
                    const side: 'left' | 'right' = rect.right + 244 > window.innerWidth - 8 ? 'left' : 'right';
                    const left = side === 'left' ? Math.max(248, rect.left + 4) : rect.right - 4;
                    setDatabaseMenu({ id: database.id, left, top: rect.bottom + 4, side });
                    setDatabaseMenuConfirm(null);
                  }}
                >
                  <MoreHorizontal size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
      </SidebarDragContext.Provider>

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
    {!isMobile && !collapsed && !mobileOpen && (
      <div
        className={`sidebar-resizer${resizing ? ' is-resizing' : ''}`}
        style={{ left: width - 4 }}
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
    {databaseMenu && (() => {
      const database = standaloneDatabases.find((item) => item.id === databaseMenu.id);
      if (!database) return null;
      const anchor = {
        getBoundingClientRect: () => ({
          x: databaseMenu.left, y: databaseMenu.top, top: databaseMenu.top, left: databaseMenu.left,
          right: databaseMenu.left, bottom: databaseMenu.top, width: 0, height: 0, toJSON: () => ({}),
        }) as DOMRect,
      };
      const confirming = databaseMenuConfirm === database.id;
      return (
        <WorkspacePopover
          open
          onOpenChange={(open) => { if (!open) { setDatabaseMenu(null); setDatabaseMenuConfirm(null); } }}
          anchor={anchor}
          className="sidebar-page-menu standalone-database-menu"
          role="menu"
          ariaLabel={`${database.name || 'Database'} actions`}
          side={databaseMenu.side}
          align="start"
          sideOffset={4}
        >
          <span data-menu-side={databaseMenu.side} hidden />
          <button
            type="button"
            role="menuitem"
            className="danger-menu-item"
            onClick={() => {
              if (!confirming) { setDatabaseMenuConfirm(database.id); return; }
              setDatabaseMenu(null);
              setDatabaseMenuConfirm(null);
              void onDeleteDatabase(database.id);
            }}
          >
            <Trash2 size={15} />{confirming ? 'Confirm delete' : 'Delete database'}
          </button>
          {confirming ? <div className="sidebar-popover-note">Deletes this database and every row in it. This cannot be undone.</div> : null}
        </WorkspacePopover>
      );
    })()}
    {movingPage && (
      <MovePageDialog
        page={movingPage}
        pages={visiblePages}
        isPageLocked={isPageLocked}
        onRequireUnlockPage={onRequireUnlockPage}
        onClose={() => setMovePageId(null)}
        onMove={(parentId) => onMovePage(movingPage.id, parentId)}
        onError={onError}
      />
    )}
    </>
  );
}

export const Sidebar = memo(SidebarBase);
