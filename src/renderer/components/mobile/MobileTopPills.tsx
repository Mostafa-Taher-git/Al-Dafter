import { useState } from 'react';
import { Bell, CheckCheck, Inbox, MailOpen, X } from 'lucide-react';
import type { InboxItem } from '../../../shared/types.js';
import { WorkspacePopover } from '../RadixUI';
import { MobileSidebarToggle } from './MobileSidebarToggle.js';

export interface MobileHubTab { id: string; label: string }

const CORE_TABS: MobileHubTab[] = [
  { id: 'home', label: 'Home' },
  { id: 'graph', label: 'Graph' },
  { id: 'library', label: 'Library' },
  { id: 'meetings', label: 'Meetings' },
];

/**
 * Mobile Top Pill navigation for the core Hub views. The only chrome entry is
 * the logo-only sidebar toggle (Settings/Trash/Help live in the sidebar
 * footer). Offline only: no workspace switching, members, upgrade or AI.
 */
export function MobileTopPills({
  active, inboxItems, onInboxItemsChange, onToggleSidebar, onOpenView,
}: {
  active: string | null;
  inboxItems: InboxItem[];
  onInboxItemsChange: (updater: (items: InboxItem[]) => InboxItem[]) => void;
  onToggleSidebar: () => void;
  onOpenView: (id: string) => void;
}): React.ReactElement {
  const [inboxOpen, setInboxOpen] = useState(false);
  const activeItems = inboxItems.filter((item) => !item.archived);
  const unread = activeItems.filter((item) => !item.read).length;
  const markAllRead = (): void => onInboxItemsChange((items) => items.filter((item) => !item.archived).map((item) => ({ ...item, read: true })));
  const achievedAll = (): void => onInboxItemsChange(() => []);
  return (
    <header className="mobile-top-pills" data-testid="mobile-top-pills">
      <MobileSidebarToggle onToggle={onToggleSidebar} />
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
        <WorkspacePopover
          open={inboxOpen}
          onOpenChange={setInboxOpen}
          className="mobile-inbox-menu"
          role="dialog"
          ariaLabel="Inbox"
          align="end"
          mobileSheet
          trigger={(
            <button type="button" className="mobile-pill mobile-inbox-pill" aria-label="Inbox" aria-expanded={inboxOpen}>
              <Bell size={15} /><span className="mobile-inbox-label">Inbox</span>{unread > 0 && <span className="mobile-inbox-count">{unread}</span>}
            </button>
          )}
        >
          <div className="mobile-sheet-title"><Inbox size={15} />Inbox<span className="mobile-sheet-grip" aria-hidden="true" /></div>
          {activeItems.length === 0 && <p className="mobile-sheet-empty">You&apos;re all caught up. Local notices appear here.</p>}
          <div className="mobile-inbox-list" role="list" aria-label="Notifications">
            {activeItems.slice(0, 40).map((item) => (
              <div key={item.id} className={`mobile-inbox-item ${item.read ? 'is-read' : ''}`} role="listitem" data-testid="mobile-inbox-item">
                <button type="button" className="mobile-inbox-open" onClick={() => onInboxItemsChange((items) => items.map((entry) => entry.id === item.id ? { ...entry, read: true } : entry))}>
                  <span className={`inbox-item-dot ${item.read ? 'is-read' : ''}`} aria-hidden="true" />
                  <span className="mobile-inbox-text" dir="auto">{item.text}</span>
                </button>
                <button
                  type="button"
                  aria-label="Clear notification"
                  onClick={() => onInboxItemsChange((items) => items.filter((entry) => entry.id !== item.id))}
                >
                  <X size={14} />
                </button>
              </div>
            ))}
          </div>
          {activeItems.length > 0 && (
            <div className="mobile-inbox-bulk">
              <button type="button" disabled={unread === 0} onClick={markAllRead}><MailOpen size={14} />Mark all as read</button>
              <button type="button" onClick={achievedAll}><CheckCheck size={14} />Achieved all</button>
            </div>
          )}
        </WorkspacePopover>
      </nav>
    </header>
  );
}
