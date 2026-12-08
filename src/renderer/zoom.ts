export const ZOOM_MIN = 0.6;
export const ZOOM_MAX = 2;
export const ZOOM_STEP = 0.1;

/** Notion/Obsidian-style zoom range: 60%–200% in exact 10% steps. */
export function clampZoom(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.round(value * 10) / 10));
}

export function zoomPercent(value: number): string {
  return `${Math.round(clampZoom(value) * 100)}%`;
}
