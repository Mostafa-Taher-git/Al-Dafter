import type React from 'react';

/** MIME + in-memory payload shared by the Sidebar and the BlockNote editor. */
export const PAGE_DRAG_MIME = 'application/x-al-dafter-page';

export interface PageDragPayload {
  pageId: string;
  source: 'sidebar' | 'editor';
  /** Editor source: the page hosting the inline subpage block. */
  sourcePageId?: string;
  /** Editor source: the stored block id of the inline page block. */
  sourceBlockId?: string;
}

let activePageDrag: PageDragPayload | null = null;

export function startPageDrag(
  event: React.DragEvent | DragEvent,
  payload: PageDragPayload,
  options?: { skipPlainText?: boolean },
): void {
  activePageDrag = payload;
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move';
    try { event.dataTransfer.setData(PAGE_DRAG_MIME, JSON.stringify(payload)); } catch { /* ignore */ }
    if (!options?.skipPlainText) {
      try { event.dataTransfer.setData('text/plain', payload.pageId); } catch { /* ignore */ }
    }
  }
}

export function endPageDrag(): void {
  activePageDrag = null;
}

export function getActivePageDrag(): PageDragPayload | null {
  return activePageDrag;
}

export function hasPageDrag(event: React.DragEvent): boolean {
  return Boolean(activePageDrag) || event.dataTransfer.types.includes(PAGE_DRAG_MIME);
}

export function readPageDrag(event: React.DragEvent): PageDragPayload | null {
  try {
    const raw = event.dataTransfer.getData(PAGE_DRAG_MIME);
    if (raw) {
      const parsed = JSON.parse(raw) as PageDragPayload;
      if (parsed && typeof parsed.pageId === 'string' && (parsed.source === 'sidebar' || parsed.source === 'editor')) return parsed;
    }
  } catch {
    // Fall through to the in-memory payload (dragover cannot read dataTransfer data).
  }
  return activePageDrag;
}
