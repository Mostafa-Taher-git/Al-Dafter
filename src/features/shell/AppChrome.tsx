import kufiLogo from '@/assets/aldafter-kufi.jpg';
import { GeometricPattern } from '@/features/brand/GeometricPattern';
import { useI18n } from '@/features/i18n';
import {
  BellIcon, BoltIcon, CalendarIcon, ChevronDownIcon, ClockIcon, CloseIcon,
  DatabaseIcon, DevicesIcon, FolderIcon, GlobeIcon, HomeIcon,
  InboxIcon, LayersIcon, MoonIcon, PanelIcon, PencilIcon, PlusIcon, RepairIcon,
  SearchIcon, SettingsIcon, StarIcon, SunIcon, TagIcon, TaskIcon, TrashIcon,
} from '@/lib/icons';
import type { ObjectDetail, PageNode, Space, Workspace } from '@/lib/types';
import { NAV_ITEMS, type Destination } from './navigation';
import { useState } from 'react';

// ------------------------------------------------------------------ header

interface HeaderProps {
  destination: Destination;
  onNavigate: (d: Destination) => void;
  workspace: Workspace | null;
  workspaces: Workspace[];
  breadcrumb: string;
  onSelectWorkspace: (id: string) => void;
  onSearch: () => void;
  onQuickCapture: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onToggleInspector: () => void;
  onToggleLanguage: () => void;
}

export function AppHeader({
  destination, onNavigate, workspace, workspaces, breadcrumb, onSelectWorkspace, onSearch, onQuickCapture,
  theme, onToggleTheme, onToggleInspector, onToggleLanguage,
}: HeaderProps): React.ReactElement {
  const { t, language } = useI18n();
  const systemTool = ['system', 'backup', 'recovery', 'automation', 'p2p', 'importexport'].includes(destination);
  return (
    <header className="app-header">
      <div className="header-left">
        <img src={kufiLogo} className="kufi-mark" alt="AL-Dafter" title="الدفتر — AL-Dafter" />
        <span className="header-brand">AL-Dafter</span>
        <span className="header-pattern-divider" aria-hidden="true">
          <GeometricPattern variant="kufic" size={22} opacity={0.32} />
        </span>
        <span className="header-sep" aria-hidden="true">/</span>
        <label className="workspace-switch">
          <span className="workspace-dot" aria-hidden="true" />
          <select value={workspace?.id ?? ''} onChange={(e) => onSelectWorkspace(e.target.value)} aria-label={t('workspace')}>
            {workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
          <ChevronDownIcon size={13} />
        </label>
        <nav className="header-breadcrumb" aria-label="Breadcrumb">
          {systemTool && (
            <>
              <span className="header-sep" aria-hidden="true">›</span>
              <button type="button" className="breadcrumb-link" onClick={() => onNavigate('settings')}>{t('settings')}</button>
            </>
          )}
          <span className="header-sep" aria-hidden="true">›</span>
          <span>{breadcrumb}</span>
        </nav>
      </div>

      <button type="button" className="header-search" onClick={onSearch}>
        <SearchIcon size={15} />
        <span>{t('searchPlaceholder')}</span>
        <kbd>Ctrl K</kbd>
      </button>

      <div className="header-actions">
        <button type="button" className="quick-capture-button" onClick={onQuickCapture}>
          <BoltIcon size={15} /> <span>{t('quickCapture')}</span>
        </button>
        <span className="sync-pill" title="Local vault active">
          <span className="sync-dot" aria-hidden="true" /> Local
        </span>
        <button type="button" className="header-icon" aria-label="Notifications" title="Direct notifications">
          <BellIcon size={18} /><span className="notif-dot" aria-hidden="true" />
        </button>
        <button type="button" className="header-icon" onClick={onToggleLanguage} title={t('en')}>
          <GlobeIcon size={17} /><span className="lang-tag">{language === 'ar' ? 'ع' : 'EN'}</span>
        </button>
        <button type="button" className="header-icon" onClick={onToggleTheme} title="Toggle theme">
          {theme === 'light' ? <MoonIcon size={17} /> : <SunIcon size={17} />}
        </button>
        <button type="button" className="header-icon" onClick={onToggleInspector} title="Toggle inspector">
          <PanelIcon size={17} />
        </button>
      </div>
    </header>
  );
}

// ------------------------------------------------------------------ sidebar

interface SidebarProps {
  destination: Destination;
  onNavigate: (d: Destination) => void;
  spaces: Space[];
  spaceId: string | null;
  onSelectSpace: (id: string) => void;
  onCreateSpace: (name: string) => void;
  favorites: number;
  inboxCount: number;
  taskCount: number;
  pageTree: PageNode[];
  onOpenPage: (id: string) => void;
  collapsed: boolean;
  onToggleCollapsed: () => void;
}

const NAV_ICONS: Record<string, React.ReactNode> = {
  home: <HomeIcon size={17} />, inbox: <InboxIcon size={17} />, tasks: <TaskIcon size={17} />,
  calendar: <CalendarIcon size={17} />, space: <LayersIcon size={17} />,
  databases: <DatabaseIcon size={17} />, favorites: <StarIcon size={17} />,
  trash: <TrashIcon size={17} />, files: <FolderIcon size={17} />,
  documents: <PencilIcon size={17} />, research: <SearchIcon size={17} />,
  whiteboard: <LayersIcon size={17} />, templates: <BoltIcon size={17} />,
  recovery: <RepairIcon size={17} />, automation: <BoltIcon size={17} />,
  p2p: <DevicesIcon size={17} />, backup: <ClockIcon size={17} />,
  importexport: <FolderIcon size={17} />,
  system: <SettingsIcon size={17} />,
  graph: <LayersIcon size={17} />,
  page: <FolderIcon size={17} />,
  settings: <SettingsIcon size={17} />,
};

export function NavSidebar({
  destination, onNavigate, spaces, spaceId, onSelectSpace, onCreateSpace,
  favorites, inboxCount, taskCount, pageTree, onOpenPage, collapsed, onToggleCollapsed,
}: SidebarProps): React.ReactElement {
  const { t } = useI18n();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');

  const renderItem = (id: Destination): React.ReactElement => {
    const item = NAV_ITEMS.find((n) => n.id === id)!;
    const count = id === 'inbox' ? inboxCount : id === 'tasks' ? taskCount : id === 'favorites' ? favorites : 0;
    return (
      <li key={id}>
        <button
          type="button"
          className={destination === id ? 'nav-item is-active' : 'nav-item'}
          onClick={() => onNavigate(id)}
          title={t(item.labelKey)}
        >
          {NAV_ICONS[id]}
          {!collapsed && <>
            <span className="nav-label">{t(item.labelKey)}</span>
            {count > 0 && <span className="nav-badge">{count}</span>}
          </>}
        </button>
      </li>
    );
  };

  return (
    <aside className={collapsed ? 'nav-sidebar is-collapsed' : 'nav-sidebar'} aria-label="Main navigation">
      <button type="button" className="sidebar-collapse" onClick={onToggleCollapsed} title="Collapse sidebar">
        {collapsed ? <ChevronDownIcon size={14} /> : <span>‹</span>}
      </button>
      {(['global', 'library'] as const).map((group) => (
        <div className="nav-group" key={group}>
          {!collapsed && <div className="nav-group-title">{t(group === 'global' ? 'global' : group)}</div>}
          <ul className="nav-list">
            {NAV_ITEMS.filter((item) => item.group === group).map((item) => renderItem(item.id))}
          </ul>
        </div>
      ))}

      {!collapsed && (
        <div className="nav-tree">
          <div className="nav-group-title">
            <span>{t('spaces')}</span>
            <button type="button" className="nav-add" onClick={() => setCreating((v) => !v)} title="New space"><PlusIcon size={14} /></button>
          </div>
          {creating && (
            <form className="nav-create" onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) { onCreateSpace(name.trim()); setName(''); setCreating(false); }
            }}>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Space name" dir="auto" autoFocus />
              <button type="submit" className="button">Add</button>
            </form>
          )}
          {spaces.map((space) => (
            <button
              key={space.id}
              type="button"
              className={destination === 'space' && spaceId === space.id ? 'tree-item is-active' : 'tree-item'}
              onClick={() => onSelectSpace(space.id)}
            >
              <FolderIcon size={14} /> <span>{space.name}</span>
            </button>
          ))}
          {pageTree.length > 0 && (
            <div className="page-tree">
              <div className="nav-group-title">{t('pages')}</div>
              {pageTree.map((page) => (
                <button key={page.object.id} type="button"
                  className={destination === 'page' ? 'tree-item page-tree-item is-active' : 'tree-item page-tree-item'}
                  style={{ paddingInlineStart: `${18 + page.depth * 12}px` }}
                  onClick={() => onOpenPage(page.object.id)}>
                  ◈ <span>{page.object.title || 'Untitled page'}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}

// ------------------------------------------------------------------ tab bar

interface Tab {
  id: string;
  label: string;
  destination: Destination;
}

export function TabBar({ tabs, activeId, onSelect, onClose }: {
  tabs: Tab[]; activeId: string; onSelect: (tab: Tab) => void; onClose: (tab: Tab) => void;
}): React.ReactElement {
  const { t } = useI18n();
  return (
    <div className="tab-bar" role="tablist">
      {tabs.map((tab) => (
        <div key={tab.id} className={activeId === tab.id ? 'tab is-active' : 'tab'} role="tab" aria-selected={activeId === tab.id}>
          <button type="button" className="tab-open" onClick={() => onSelect(tab)}>
            <span className="tab-icon" aria-hidden="true">{tab.id === 'home' ? <HomeIcon size={14} /> : <PencilIcon size={14} />}</span>
            <span>{tab.label}</span>
          </button>
          {tab.id !== 'home' && (
            <button type="button" className="tab-close" aria-label={`${t('close')} ${tab.label}`} onClick={() => onClose(tab)}>
              <CloseIcon size={13} />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ status strip

export function StatusBar({ schemaVersion, language, offline = true }: {
  schemaVersion: number | null; language: string; offline?: boolean;
}): React.ReactElement {
  return (
    <footer className="status-strip">
      <div className="status-left">
        <span className="status-dot" aria-hidden="true" />
        <span>{offline ? 'Offline-ready · Local SQLite' : 'Local SQLite'}</span>
        <span>Direct notifications: local only</span>
      </div>
      <div className="status-right">
        <span>{language === 'ar' ? 'AR (RTL)' : 'EN (LTR)'}</span>
        <span>Schema v{schemaVersion ?? '—'}</span>
      </div>
    </footer>
  );
}

// ------------------------------------------------------------------ inspector

export function Inspector({ detail, visible, onClose }: {
  detail: ObjectDetail | null; visible: boolean; onClose: () => void;
}): React.ReactElement | null {
  const { t } = useI18n();
  if (!visible) return null;
  return (
    <aside className="inspector" aria-label="Inspector">
      <div className="inspector-head">
        <span className="nav-group-title">Inspector</span>
        <button type="button" className="header-icon" onClick={onClose} aria-label="Close inspector"><CloseIcon size={15} /></button>
      </div>
      {detail ? (
        <>
          <h3 dir="auto">{detail.object.title || 'Untitled'}</h3>
          <p className="muted small">{detail.object.typeName} · {detail.placements.length} placement(s)</p>
          <div className="inspector-rows">
            <div><span>Created</span><span>{new Date(detail.object.createdAt).toLocaleString()}</span></div>
            <div><span>Updated</span><span>{new Date(detail.object.updatedAt).toLocaleString()}</span></div>
            <div><span>Home</span><span>{detail.placements.find((p) => p.kind === 'home')?.spaceId.slice(0, 8) ?? '—'}</span></div>
          </div>
          <div className="inspector-tags"><TagIcon size={14} /> Properties, tags, relations and history are in the object editor tabs.</div>
        </>
      ) : (
        <div className="inspector-empty">
          <PanelIcon size={26} />
          <p className="muted">{t('personal')}</p>
          <p className="muted small">Select an object to see its details here.</p>
        </div>
      )}
    </aside>
  );
}

// ------------------------------------------------------------------ unavailable state

export function UnavailableView({ title }: { title: string }): React.ReactElement {
  const { t } = useI18n();
  return (
    <section className="unavailable-view">
      <div className="unavailable-card">
        <div className="unavailable-icon"><RepairIcon size={32} /></div>
        <h2>{title}</h2>
        <p className="muted">{t('unavailableBody')}</p>
        <p className="muted small">The approved specification for this module is in Stitch-gui/ and the coverage matrix (REQ IDs).</p>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ quick capture

export function QuickCapture({ onClose, onSave, spaces }: {
  onClose: () => void; onSave: (text: string, type: string, spaceId: string) => void; spaces: Space[];
}): React.ReactElement {
  const [text, setText] = useState('');
  const [type, setType] = useState('note');
  const [spaceId, setSpaceId] = useState(spaces[0]?.id ?? '');
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="capture-modal" role="dialog" aria-modal="true" onMouseDown={(e) => e.stopPropagation()}>
        <div className="capture-head"><BoltIcon size={18} /><strong>Quick capture</strong>
          <button type="button" className="header-icon" onClick={onClose}><CloseIcon size={16} /></button>
        </div>
        <form onSubmit={(e) => {
          e.preventDefault();
          if (text.trim() && spaceId) { onSave(text.trim(), type, spaceId); setText(''); onClose(); }
        }}>
          <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Write or paste anything…" rows={5} dir="auto" autoFocus />
          <div className="capture-actions">
            <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Type">
              <option value="note">Note</option><option value="task">Task</option>
              <option value="resource">Resource</option><option value="journal_entry">Journal</option>
            </select>
            <select value={spaceId} onChange={(e) => setSpaceId(e.target.value)} aria-label="Space">
              {spaces.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <button type="submit" className="button primary" disabled={!text.trim() || !spaceId}>Save</button>
          </div>
        </form>
      </div>
    </div>
  );
}
