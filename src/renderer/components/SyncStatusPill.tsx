import type { P2PSyncStatus } from '../../shared/types.js';

export function syncStatusLabel(status: P2PSyncStatus): string {
  if (status.state === 'synced') {
    if (status.peers <= 0) return 'Synced';
    return `Synced • ${status.peers} ${status.peers === 1 ? 'peer online' : 'peers online'}`;
  }
  if (status.state === 'syncing') return 'Syncing…';
  if (status.state === 'waiting') return 'Waiting for peers';
  if (status.state === 'error') return 'Sync needs attention';
  return 'Offline';
}

export function SyncStatusPill({ status, compact = false }: { status: P2PSyncStatus; compact?: boolean }): React.ReactElement {
  const label = syncStatusLabel(status);
  return (
    <span className={`sync-status-pill sync-${status.state} ${compact ? 'is-compact' : ''}`} title={status.message ?? label} role="status" aria-live="polite">
      <span className="sync-status-dot" aria-hidden="true" />
      {!compact && <span>{label}</span>}
    </span>
  );
}
