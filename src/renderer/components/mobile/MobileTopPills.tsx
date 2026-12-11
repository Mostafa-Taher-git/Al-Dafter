import { useState } from 'react';
import { Archive, Bell, CircleHelp, Inbox, MailOpen, PanelLeft, Settings, Trash2 } from 'lucide-react';
import type { InboxItem, P2PSyncStatus } from '../../../shared/types.js';
import { PageIcon } from '../PageIcon';
import { NotionPopover } from '../RadixUI';
import logo from '../../assets/al-dafter-logo.png';

export interface MobileHubTab { id: string; label: string }

const CORE_TABS: MobileHubTab[] = [
  { id: 'home', label: 'Home' },
  { id: 'graph', label: 'Graph' },
  { id: 'library', label: 'Library' },
  { id: 'meetings', label: 'Meetings' },
];

/**
 * Mobile Top Pill navigation for the core Hub views. Offline only: no
 * workspace switching, members, upgrade or AI entries.
 */
export function MobileTopPills({
  active, workspaceName, workspaceIcon, p2pStatus, inboxItems, onInboxItemsChange,
  onToggleSidebar, onOpenView, onOpenSettings, onOpenSync, onOpenTrash, onOpenHelp,
}: {
  active: string | null;
  workspaceName: string;
  workspaceIcon: string;
  p2pStatus: P2PSyncStatus;
  inboxItems: InboxItem[];
  onInboxItemsChange: (updater: (items: InboxItem[]) => InboxItem[]) => void;
  onToggleSidebar: () => void;
  onOpenView: (id: string) => void;
  onOpenSettings: () => void;
  onOpenSync: () => void;
  onOpenTrash: () => void;
  onOpenHelp: () => void;
}): React.ReactElement {
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [inboxOpen, setInboxOpen] = useState(false);
  const unread = inboxItems.filter((item) => !item.archived && !item.read).length;
  const syncLabel = p2pStatus.state === 'synced' ? `${p2pStatus.peers} peers online`
    : p2pStatus.state === 'syncing' ? 'Syncing…'
      : p2pStatus.state === 'waiting' ? 'Waiting for peers'
        : p2pStatus.state === 'error' ? 'Sync error' : 'Offline';
  return (
    <header className="mobile-top-pills" data-testid="mobile-top-pills">
      <NotionPopover
        open={workspaceOpen}
        onOpenChange={setWorkspaceOpen}
        className="mobile-workspace-menu"
        role="menu"
        ariaLabel="Workspace menu"
        align="start"
        trigger={(
          <button type="button" className="mobile-workspace-avatar" aria-label="Workspace menu" aria-expanded={workspaceOpen}>
            {workspaceIcon && workspaceIcon !== 'logo' ? <PageIcon name={workspaceIcon} size={18} /> : <img src={logo} alt="" />}
            <span className={`mobile-sync-dot sync-${p2pStatus.state}`} aria-hidden="true" />
          </button>
        )}
      >
        <div className="mobile-workspace-head">
          <strong dir="auto">{workspaceName || 'My workspace'}</strong>
          <button type="button" role="menuitem" onClick={() => { setWorkspaceOpen(false); onOpenSync(); }}>{syncLabel}</button>
        </div>
        <button type="button" role="menuitem" onClick={() => { setWorkspaceOpen(false); onOpenSettings(); }}><Settings size={16} />Settings</button>
        <button type="button" role="menuitem" onClick={() => { setWorkspaceOpen(false); onOpenTrash(); }}><Trash2 size={16} />Trash</button>
        <button type="button" role="menuitem" onClick={() => { setWorkspaceOpen(false); onOpenHelp(); }}><CircleHelp size={16} />Help &amp; shortcuts</button>
      </NotionPopover>

      <button type="button" className="mobile-drawer-trigger" aria-label="Open sidebar" onClick={onToggleSidebar}><PanelLeft size={18} /></button>

      <nav className="mobile-pill-nav" aria-label="Mobile navigation">
        {CORE_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            className={`mobile-pill ${active === tab.id ? 'is-active' : ''}`}
            aria-current={active === tab.id ? 'page' : undefined}
            onClick={() => onOpenView(tab.id)}
          >{tab.label}</button>
        ))}
        <NotionPopover
          open={inboxOpen}
          onOpenChange={setInboxOpen}
          className="mobile-inbox-menu"
          role="dialog"
          ariaLabel="Inbox"
          align="end"
          mobileSheet
          trigger={(
            <button type="button" className="mobile-pill mobile-inbox-pill" aria-label="Inbox" aria-expanded={inboxOpen}>
              <Bell size={13} />Inbox{unread > 0 && <span className="mobile-inbox-count">{unread}</span>}
            </button>
          )}
        >
          <div className="mobile-sheet-title"><Inbox size={15} />Inbox<span className="mobile-sheet-grip" aria-hidden="true" /></div>
          {inboxItems.length === 0 && <p className="mobile-sheet-empty">You&apos;re all caught up. Local notices appear here.</p>}
          {inboxItems.slice(0, 40).map((item) => (
            <div key={item.id} className={`mobile-inbox-item ${item.read ? 'is-read' : ''}`}>
              <button type="button" className="mobile-inbox-open" onClick={() => onInboxItemsChange((items) => items.map((entry) => entry.id === item.id ? { ...entry, read: true } : entry))}>
                <span className={`inbox-item-dot ${item.read ? 'is-read' : ''}`} aria-hidden="true" />
                <span className="mobile-inbox-text" dir="auto">{item.text}</span>
              </button>
              <button type="button" aria-label={item.archived ? 'Restore notification' : 'Archive notification'} onClick={() => onInboxItemsChange((items) => items.map((entry) => entry.id === item.id ? { ...entry, archived: !entry.archived, read: true } : entry))}>
                {item.archived ? <MailOpen size={14} /> : <Archive size={14} />}
              </button>
            </div>
          ))}
        </NotionPopover>
      </nav>
    </header>
  );
}
