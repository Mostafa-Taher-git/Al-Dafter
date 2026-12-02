/**
 * Shared "Edited …" relative-time label used by the topbar and block menus.
 */
export function editedLabel(timestamp: number): string {
  if (!timestamp) return 'Edited';
  const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (seconds < 45) return 'Edited just now';
  if (seconds < 3600) return `Edited ${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `Edited ${Math.floor(seconds / 3600)}h ago`;
  if (seconds < 604800) return `Edited ${Math.floor(seconds / 86400)}d ago`;
  return `Edited ${new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
}
