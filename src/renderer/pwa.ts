export function registerPwa(): void {
  if (!('serviceWorker' in navigator) || window.location.protocol !== 'https:') return;
  if (window.alDafter) return;
  void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
}
