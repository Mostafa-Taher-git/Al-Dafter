import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, AtSign, Check, Link, MoreHorizontal, Reply, Send, Trash2, X } from 'lucide-react';
import { api } from '../api';
import type { PageComment } from '../../shared/types.js';
import { ProfileAvatar } from './ProfileAvatar';
import { CommentReactions } from './Reactions';
import { COMMENTS_CHANGED_EVENT, countOpenComments, emitCommentsChanged } from './CommentsPanel';
import { WorkspacePopover } from './RadixUI';
import { shouldAutoFocusInput } from '../viewport';

// A→Z inline comments (help/comments-mentions-and-reminders#comments): a
// comment made on selected text stores the anchor (block + quoted text) and the
// quoted passage is painted with the CSS Custom Highlight API — no DOM spans,
// because the editor writes innerHTML back on every keystroke.
const ANCHOR_HIGHLIGHT = 'al-dafter-comment';

interface HighlightHost {
  highlights?: Map<string, unknown>;
}
interface HighlightCtor {
  new (...ranges: Range[]): unknown;
}

function clearAnchorHighlights(): void {
  (CSS as unknown as HighlightHost).highlights?.delete(ANCHOR_HIGHLIGHT);
}

function findAnchorRange(blockId: string, quote: string): Range | null {
  const block = document.querySelector<HTMLElement>(`[data-block-id="${blockId}"], [data-id="${blockId}"]`);
  const root = block?.querySelector<HTMLElement>('.bn-inline-content[contenteditable="true"]') ?? block;
  if (!root || !quote) return null;
  // The live editor leaves \u200B typing markers in the DOM that saveBlock
  // strips from stored content — skip them while building the haystack so the
  // quoted text still matches before and after a reload.
  const cleanQuote = quote.replace(/\u200B/g, '');
  if (!cleanQuote) return null;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const map: Array<{ node: Text; offset: number }> = [];
  let haystack = '';
  let node = walker.nextNode();
  while (node) {
    const text = node as Text;
    const value = text.nodeValue ?? '';
    for (let index = 0; index < value.length; index += 1) {
      if (value[index] === '\u200B') continue;
      haystack += value[index];
      map.push({ node: text, offset: index });
    }
    node = walker.nextNode();
  }
  const at = haystack.indexOf(cleanQuote);
  if (at < 0) return null;
  const start = map[at];
  const end = map[at + cleanQuote.length - 1];
  if (!start || !end) return null;
  const range = document.createRange();
  range.setStart(start.node, start.offset);
  range.setEnd(end.node, end.offset + 1);
  return range;
}

function commentTime(timestamp: number): string {
  const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function PageComments({
  pageId, profileName, open, onError, onCountChange, pendingAnchor, onClearPendingAnchor, onDismiss,
  alwaysShowPlaceholder = false, onRequestOpen,
}: {
  pageId: string;
  profileName: string;
  open: boolean;
  onError: (message: string) => void;
  onCountChange: (count: number) => void;
  pendingAnchor?: { blockId: string; text: string } | null;
  onClearPendingAnchor?: () => void;
  onDismiss?: () => void;
  alwaysShowPlaceholder?: boolean;
  onRequestOpen?: () => void;
}): React.ReactElement | null {
  const [comments, setComments] = useState<PageComment[]>([]);
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [menuId, setMenuId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const sectionRef = useRef<HTMLElement>(null);

  const load = useCallback(async (): Promise<void> => {
    try { setComments(await api.comments.list(pageId)); }
    catch (error) { onError(error instanceof Error ? error.message : String(error)); }
  }, [onError, pageId]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 5000);
    return () => window.clearInterval(timer);
  }, [load]);
  useEffect(() => { onCountChange(countOpenComments(comments)); }, [comments, onCountChange]);

  useEffect(() => {
    const onChanged = (event: Event): void => {
      const detail = (event as CustomEvent<{ pageId?: string }>).detail;
      if (!detail?.pageId || detail.pageId === pageId) void load();
    };
    window.addEventListener(COMMENTS_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(COMMENTS_CHANGED_EVENT, onChanged);
  }, [load, pageId]);

  // Paint anchored (unresolved) comments over their quoted text. Re-paints on
  // comment loads and whenever the editor rewrites block HTML (local mutations).
  useEffect(() => {
    const paint = (): void => {
      const host = CSS as unknown as HighlightHost;
      const ctor = (window as unknown as { Highlight?: HighlightCtor }).Highlight;
      if (!host.highlights || !ctor) return;
      const ranges: Range[] = [];
      for (const comment of comments) {
        if (comment.resolved || comment.parentId !== null || !comment.anchor) continue;
        const range = findAnchorRange(comment.anchor.blockId, comment.anchor.text);
        if (range) ranges.push(range);
      }
      if (ranges.length > 0) host.highlights.set(ANCHOR_HIGHLIGHT, new ctor(...ranges));
      else host.highlights.delete(ANCHOR_HIGHLIGHT);
    };
    paint();
    const onMutation = (): void => paint();
    const onSynced = (): void => { void load(); paint(); };
    window.addEventListener('al-dafter:local-mutation', onMutation);
    window.addEventListener('al-dafter:p2p-synced', onSynced);
    return () => {
      window.removeEventListener('al-dafter:local-mutation', onMutation);
      window.removeEventListener('al-dafter:p2p-synced', onSynced);
      clearAnchorHighlights();
    };
  }, [comments, load]);

  // Click a highlighted passage → jump to its thread (caretRangeFromPoint, so
  // no DOM mutation of the editor either).
  useEffect(() => {
    const onClick = (event: MouseEvent): void => {
      const caret = (document as unknown as { caretRangeFromPoint?: (x: number, y: number) => Range | null }).caretRangeFromPoint?.(event.clientX, event.clientY);
      if (!caret) return;
      for (const comment of comments) {
        if (comment.resolved || comment.parentId !== null || !comment.anchor) continue;
        const range = findAnchorRange(comment.anchor.blockId, comment.anchor.text);
        if (!range) continue;
        try {
          if (!range.isPointInRange(caret.startContainer, caret.startOffset)) continue;
        } catch { continue; }
        const thread = document.querySelector<HTMLElement>(`[data-comment-id="${comment.id}"]`);
        thread?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        thread?.classList.add('is-flashing');
        window.setTimeout(() => thread?.classList.remove('is-flashing'), 1200);
        break;
      }
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, [comments]);

  useEffect(() => {
    if (!open || !shouldAutoFocusInput()) return;
    const frame = window.requestAnimationFrame(() => composerRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  // Auto-grow the single-line composer without ever showing a resize grip.
  useEffect(() => {
    const input = composerRef.current;
    if (!input) return;
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 160)}px`;
  }, [draft, open, pendingAnchor]);

  const roots = useMemo(() => comments.filter((comment) => comment.parentId === null), [comments]);
  const showComposer = open || Boolean(pendingAnchor);

  const dismissComposer = useCallback((): void => {
    setDraft('');
    onClearPendingAnchor?.();
    onDismiss?.();
  }, [onClearPendingAnchor, onDismiss]);

  useEffect(() => {
    if (!showComposer || draft.trim()) return;
    const onKey = (event: KeyboardEvent): void => { if (event.key === 'Escape') { event.stopPropagation(); dismissComposer(); } };
    const onPointer = (event: PointerEvent): void => {
      const target = event.target as Node | null;
      if (target && sectionRef.current?.contains(target)) return;
      if (target instanceof Element && target.closest('[data-radix-popper-content-wrapper], [role="menu"], [role="dialog"], [role="listbox"]')) return;
      dismissComposer();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [showComposer, draft, dismissComposer]);

  const replies = useMemo(() => {
    const grouped = new Map<string, PageComment[]>();
    for (const comment of comments) {
      if (!comment.parentId) continue;
      grouped.set(comment.parentId, [...(grouped.get(comment.parentId) ?? []), comment]);
    }
    return grouped;
  }, [comments]);

  const add = async (content: string, parentId: string | null): Promise<void> => {
    const normalized = content.trim();
    if (!normalized || sending) return;
    setSending(true);
    try {
      const anchor = parentId ? null : pendingAnchor ?? null;
      const comment = await api.comments.add(pageId, normalized, parentId, anchor);
      setComments((current) => [...current, comment]);
      emitCommentsChanged(pageId);
      if (parentId) { setReplyDraft(''); setReplyTo(null); }
      else {
        setDraft('');
        if (anchor) onClearPendingAnchor?.();
        composerRef.current?.focus();
      }
    } catch (error) { onError(error instanceof Error ? error.message : String(error)); }
    finally { setSending(false); }
  };

  const saveEdit = async (comment: PageComment): Promise<void> => {
    const content = editingText.trim();
    if (!content) return;
    try {
      const updated = await api.comments.update(comment.id, content);
      setComments((current) => current.map((item) => item.id === updated.id ? updated : item));
      setEditingId(null);
      emitCommentsChanged(pageId);
    } catch (error) { onError(error instanceof Error ? error.message : String(error)); }
  };

  const resolve = async (comment: PageComment): Promise<void> => {
    try {
      const updated = await api.comments.resolve(comment.id, !comment.resolved);
      setComments((current) => current.map((item) => item.id === updated.id ? updated : item));
      setMenuId(null);
      emitCommentsChanged(pageId);
    } catch (error) { onError(error instanceof Error ? error.message : String(error)); }
  };

  const toggleReaction = async (commentId: string, emoji: string): Promise<void> => {
    try {
      const updated = await api.comments.toggleReaction(commentId, emoji, profileName);
      setComments((current) => current.map((item) => item.id === updated.id ? updated : item));
      emitCommentsChanged(pageId);
    } catch (error) { onError(error instanceof Error ? error.message : String(error)); }
  };

  const remove = async (id: string): Promise<void> => {
    try {
      await api.comments.delete(id);
      let remainingCount = 0;
      setComments((current) => {
        const next = current.filter((comment) => comment.id !== id && comment.parentId !== id);
        remainingCount = next.length;
        return next;
      });
      setMenuId(null);
      emitCommentsChanged(pageId);
      if (remainingCount === 0) onDismiss?.();
    } catch (error) { onError(error instanceof Error ? error.message : String(error)); }
  };

  const insertToken = (token: string): void => {
    const input = composerRef.current;
    if (!input) return;
    const start = input.selectionStart;
    const end = input.selectionEnd;
    setDraft(`${draft.slice(0, start)}${token}${draft.slice(end)}`);
    window.requestAnimationFrame(() => { input.focus(); input.setSelectionRange(start + token.length, start + token.length); });
  };

  const renderComment = (comment: PageComment, nested = false): React.ReactElement => (
    <article className={`page-comment ${nested ? 'is-reply' : ''} ${comment.resolved ? 'is-resolved' : ''}`} key={comment.id} data-comment-id={comment.id}>
      <ProfileAvatar size="small" letter={profileName.trim().charAt(0).toUpperCase() || 'M'} />
      <div className="page-comment-body">
        <div className="page-comment-meta"><strong dir="auto">{profileName}</strong><time>{commentTime(comment.updatedAt)}</time>{comment.resolved && <span className="comment-resolved"><Check size={11} />Resolved</span>}</div>
        {comment.anchor && <button type="button" className="comment-anchor-quote" title="Highlighted in the page" onClick={() => { const range = findAnchorRange(comment.anchor!.blockId, comment.anchor!.text); range?.getBoundingClientRect(); document.querySelector<HTMLElement>(`[data-block-id="${comment.anchor!.blockId}"], [data-id="${comment.anchor!.blockId}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }}>“{comment.anchor.text}”</button>}
        {editingId === comment.id ? (
          <div className="page-comment-edit"><textarea autoFocus value={editingText} aria-label="Edit comment" dir="auto" onChange={(event) => setEditingText(event.target.value)} /><div><button type="button" className="text-button" onClick={() => setEditingId(null)}>Cancel</button><button type="button" className="comment-save" aria-label="Save comment" onClick={() => void saveEdit(comment)}><Check size={14} /></button></div></div>
        ) : <p dir="auto">{comment.content}</p>}
        {!nested && (replies.get(comment.id) ?? []).map((reply) => renderComment(reply, true))}
        {replyTo === comment.id && (
          <div className="page-comment-reply"><textarea autoFocus value={replyDraft} aria-label="Write a reply" placeholder="Reply…" dir="auto" onChange={(event) => setReplyDraft(event.target.value)} /><div><button type="button" className="text-button" onClick={() => { setReplyTo(null); setReplyDraft(''); }}>Cancel</button><button type="button" className="comment-save" disabled={!replyDraft.trim() || sending} aria-label="Send reply" onClick={() => void add(replyDraft, comment.id)}><Send size={14} /></button></div></div>
        )}
        {editingId !== comment.id && <CommentReactions comment={comment} onToggle={(emoji) => void toggleReaction(comment.id, emoji)} />}
        {editingId !== comment.id && (
          <div className="page-comment-actions">
            {!nested && <button type="button" className="icon-button small" aria-label={comment.resolved ? 'Reopen comment' : 'Resolve comment'} title={comment.resolved ? 'Reopen' : 'Resolve'} onClick={() => void resolve(comment)}><Check size={14} /></button>}
            {!nested && <button type="button" className="icon-button small" aria-label="Reply to comment" title="Reply" onClick={() => setReplyTo(comment.id)}><Reply size={14} /></button>}
            <WorkspacePopover
              open={menuId === comment.id}
              onOpenChange={(nextOpen) => setMenuId(nextOpen ? comment.id : null)}
              className="topbar-popover comment-menu"
              role="menu"
              ariaLabel="Comment actions"
              side="bottom"
              align="end"
              trigger={
                <button
                  type="button"
                  className="icon-button small"
                  aria-label="Comment actions"
                  aria-expanded={menuId === comment.id}
                >
                  <MoreHorizontal size={15} />
                </button>
              }
            >
              <button type="button" role="menuitem" onClick={() => { setEditingId(comment.id); setEditingText(comment.content); setMenuId(null); }}>Edit</button>
              {!nested && <button type="button" role="menuitem" onClick={() => void resolve(comment)}><Check size={14} />{comment.resolved ? 'Reopen' : 'Resolve'}</button>}
              <button type="button" role="menuitem" className="danger-menu-item" onClick={() => void remove(comment.id)}><Trash2 size={14} />Delete</button>
            </WorkspacePopover>
          </div>
        )}
      </div>
    </article>
  );

  if (roots.length === 0 && !showComposer && !alwaysShowPlaceholder) return null;

  return (
    <section ref={sectionRef} className={`page-comments${alwaysShowPlaceholder ? ' is-row-discussions' : ''}`} aria-label="Page comments">
      {alwaysShowPlaceholder && (
        <div className="page-discussions-heading">Discussions</div>
      )}
      {alwaysShowPlaceholder && !showComposer && (
        <button
          type="button"
          className="page-comments-placeholder-trigger"
          onClick={() => onRequestOpen?.()}
        >
          <ProfileAvatar size="small" letter={profileName.trim().charAt(0).toUpperCase() || 'M'} />
          <span>Add a comment...</span>
        </button>
      )}
      {showComposer && (
        <div className="page-comments-composer">
          <ProfileAvatar size="small" letter={profileName.trim().charAt(0).toUpperCase() || 'M'} />
          <div className="page-comments-input">
            {pendingAnchor && (
              <div className="comment-anchor-chip" data-testid="comment-anchor-chip">
                <span title={pendingAnchor.text}>Commenting on: “{pendingAnchor.text.length > 80 ? `${pendingAnchor.text.slice(0, 80)}…` : pendingAnchor.text}”</span>
                <button type="button" aria-label="Clear comment anchor" onClick={() => onClearPendingAnchor?.()}><X size={12} /></button>
              </div>
            )}
            <textarea
              ref={composerRef}
              rows={1}
              value={draft}
              placeholder="Add a comment…"
              aria-label="Add a comment"
              dir="auto"
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void add(draft, null); } }}
            />
          </div>
          <div className="page-comments-actions">
            <button type="button" className="icon-button small" aria-label="Insert link" onClick={() => insertToken('[Link](https://)')}><Link size={14} /></button>
            <button type="button" className="icon-button small" aria-label="Mention someone" onClick={() => insertToken('@')}><AtSign size={14} /></button>
            <button type="button" className={`comment-send${draft.trim() ? ' is-active' : ''}`} aria-label="Send comment" disabled={!draft.trim() || sending} onClick={() => void add(draft, null)}><ArrowUp size={14} /></button>
            <button
              type="button"
              className="comment-dismiss"
              aria-label={roots.length === 0 ? 'Dismiss empty comment' : 'Close comment composer'}
              title="Close"
              onClick={dismissComposer}
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}
      {roots.length > 0 && <div className="page-comments-threads">{roots.map((comment) => renderComment(comment))}</div>}
    </section>
  );
}
