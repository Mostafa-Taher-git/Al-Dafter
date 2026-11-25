// Pure Markdown formatting helper used by the hybrid editor toolbar.
// Keeps the document content and the user's selection in sync.

export interface FormatResult {
  content: string;
  selectionStart: number;
  selectionEnd: number;
}

/** Wrap the selected text (or insert markers at the caret) without touching other content. */
export function formatSelection(
  content: string,
  before: string,
  after: string,
  start: number,
  end: number,
): FormatResult {
  const clampedStart = Math.max(0, Math.min(start, content.length));
  const clampedEnd = Math.max(clampedStart, Math.min(end, content.length));
  const selected = content.slice(clampedStart, clampedEnd);
  const next = `${content.slice(0, clampedStart)}${before}${selected}${after}${content.slice(clampedEnd)}`;
  return {
    content: next,
    selectionStart: clampedStart + before.length,
    selectionEnd: clampedStart + before.length + selected.length,
  };
}

/** True when a [[wiki link]] target resolves to one of the known object titles/ids. */
export function linkIsResolved(target: string, known: string[]): boolean {
  const value = target.trim().toLowerCase();
  return known.some((item) => item.trim().toLowerCase() === value);
}
