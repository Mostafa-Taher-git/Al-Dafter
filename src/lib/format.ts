// Phase 2 — formatting helpers for the shell.

const dateFormatter = new Intl.DateTimeFormat('en', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

export function formatDate(ms: number | null): string {
  if (!ms) return '—';
  return dateFormatter.format(new Date(ms));
}

export function displayTitle(title: string, alias: string | null): string {
  const value = alias?.trim() || title.trim();
  return value.length > 0 ? value : 'Untitled';
}

export function typeLabel(typeName: string): string {
  const words = typeName.split('_').filter(Boolean);
  return words
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}
