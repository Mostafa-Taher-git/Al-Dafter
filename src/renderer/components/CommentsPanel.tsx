import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp, Bell, Check, ChevronsRight, ListFilter, MessageSquare, MoreHorizontal,
  Reply, Send, SmilePlus, SquareCheck, Trash2,
} from 'lucide-react';
import { api } from '../api';
import type { PageComment } from '../../shared/types.js';
import { ProfileAvatar } from './ProfileAvatar';
import { CommentReactions, ReactionPicker } from './Reactions';
import { WorkspacePopover, WorkspaceTooltip } from './RadixUI';

export const COMMENTS_CHANGED_EVENT = 'al-dafter:comments-changed';
const PAGE_NOTIFY_CHANGED_EVENT = 'al-dafter:page-notify-changed';

export type PageNotifyMode = 'all' | 'mentions';

export function emitCommentsChanged(pageId: string): void {
  window.dispatchEvent(new CustomEvent(COMMENTS_CHANGED_EVENT, { detail: { pageId } }));
}

export function countOpenComments(comments: ReadonlyArray<PageComment>): number {
  return comments.filter((comment) => comment.parentId === null && !comment.resolved).length;
}

function getPageNotifyMode(pageId: string): PageNotifyMode {
  try {
    return window.localStorage.getItem(`al-dafter-page-notify:${pageId}`) === 'mentions' ? 'mentions' : 'all';
  } catch {
    return 'all';
  }
}

function setPageNotifyMode(pageId: string, mode: PageNotifyMode): void {
  try { window.localStorage.setItem(`al-dafter-page-notify:${pageId}`, mode); } catch { /* local only */ }
  window.dispatchEvent(new CustomEvent(PAGE_NOTIFY_CHANGED_EVENT, { detail: { pageId, mode } }));
}

function usePageNotifyMode(pageId: string): [PageNotifyMode, (mode: PageNotifyMode) => void] {
  const [mode, setMode] = useState<PageNotifyMode>(() => getPageNotifyMode(pageId));
  useEffect(() => {
    setMode(getPageNotifyMode(pageId));
    const onChanged = (event: Event): void => {
      const detail = (event as CustomEvent<{ pageId?: string; mode?: PageNotifyMode }>).detail;
      if (detail?.pageId === pageId && detail.mode) setMode(detail.mode);
    };
    window.addEventListener(PAGE_NOTIFY_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(PAGE_NOTIFY_CHANGED_EVENT, onChanged);
  }, [pageId]);
  const update = useCallback((next: PageNotifyMode): void => {
    setMode(next);
    setPageNotifyMode(pageId, next);
  }, [pageId]);
  return [mode, update];
}

function commentTime(timestamp: number): string {
  const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (seconds < 60) return 'Just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  return new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function PageNotifyBell({ pageId }: { pageId: string }): React.ReactElement {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = usePageNotifyMode(pageId);
  return (
    <WorkspacePopover
      open={open}
      onOpenChange={setOpen}
      className="discussions-notify-popover"
      role="menu"
      ariaLabel="Page notification settings"
      side="bottom"
      align="end"
      trigger={
        <button
          type="button"
          className={`icon-button small discussions-icon-btn${open ? ' is-active' : ''}`}
          aria-label="Page notification settings"
          title="Page notification settings"
          aria-expanded={open}
        >
          <Bell size={15} />
        </button>
      }
    >
      <div className="discussions-notify-heading">Page notification settings</div>
      <button
        type="button"
        role="menuitemradio"
        aria-checked={mode === 'all'}
        className={`discussions-notify-item${mode === 'all' ? ' is-selected' : ''}`}
        onClick={() => { setMode('all'); setOpen(false); }}
      >
        <span>All comments</span>
        {mode === 'all' && <Check size={14} />}
      </button>
      <button
        type="button"
        role="menuitemradio"
        aria-checked={mode === 'mentions'}
        className={`discussions-notify-item${mode === 'mentions' ? ' is-selected' : ''}`}
        onClick={() => { setMode('mentions'); setOpen(false); }}
      >
        <span>Replies and @mentions</span>
        {mode === 'mentions' && <Check size={14} />}
      </button>
    </WorkspacePopover>
  );
}

/**
 * Topbar Discussions popover: always opens on clicking the Comments icon,
 * showing open (unresolved) discussions or "You're all caught up", with
 * local page notification settings and a "See all" button to open the sidebar.
 */
export function DiscussionsPopover({
  pageId, profileName, commentCount, sidebarOpen, onSeeAll, onError,
}: {
  pageId: string;
  profileName: string;
  commentCount: number;
  sidebarOpen: boolean;
  onSeeAll: (focusCommentId?: string) => void;
  onError: (message: string) => void;
}): React.ReactElement {
  const [open, setOpen] = useState(false);
  const [comments, setComments] = useState<PageComment[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (): Promise<void> => {
    setLoading(true);
    try {
      setComments(await api.comments.list(pageId));
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    } finally {
      setLoading(false);
    }
  }, [onError, pageId]);

  useEffect(() => {
    if (!open) return;
    void load();
    const onChanged = (event: Event): void => {
      const detail = (event as CustomEvent<{ pageId?: string }>).detail;
      if (!detail?.pageId || detail.pageId === pageId) void load();
    };
    window.addEventListener(COMMENTS_CHANGED_EVENT, onChanged);
    window.addEventListener('al-dafter:p2p-synced', onChanged);
    return () => {
      window.removeEventListener(COMMENTS_CHANGED_EVENT, onChanged);
      window.removeEventListener('al-dafter:p2p-synced', onChanged);
    };
  }, [open, load, pageId]);

  useEffect(() => { setOpen(false); }, [pageId]);

  const openDiscussions = useMemo(
    () => comments.filter((comment) => comment.parentId === null && !comment.resolved),
    [comments],
  );
  const letter = profileName.trim().charAt(0).toUpperCase() || 'M';

  return (
    <WorkspacePopover
      open={open}
      onOpenChange={setOpen}
      className="discussions-popover"
      role="dialog"
      ariaLabel="Discussions"
      side="bottom"
      align="end"
      mobileSheet
      trigger={
        <button
          type="button"
          className={`icon-button comments-button${open || sidebarOpen ? ' is-active' : ''}`}
          aria-label={commentCount > 0 ? `Comments, ${commentCount}` : 'Comments'}
          title="Comments"
          aria-expanded={open}
        >
          <MessageSquare size={17} />
          {commentCount > 0 && <span className="comments-count">{commentCount}</span>}
        </button>
      }
    >
      <div className="discussions-popover-header">
        <strong>Discussions</strong>
        <PageNotifyBell pageId={pageId} />
      </div>

      {loading && openDiscussions.length === 0 ? (
        <div className="discussions-popover-empty">
          <p>Loading discussions…</p>
        </div>
      ) : openDiscussions.length === 0 ? (
        <div className="discussions-popover-empty">
          <SquareCheck size={24} strokeWidth={1.6} aria-hidden="true" />
          <strong>You&apos;re all caught up</strong>
          <p>There are no open discussions</p>
          <button
            type="button"
            className="discussions-see-all is-compact"
            onClick={() => { setOpen(false); onSeeAll(); }}
          >
            See all
          </button>
        </div>
      ) : (
        <div className="discussions-popover-body">
          <div className="discussions-popover-list">
            {openDiscussions.slice(0, 6).map((comment) => (
              <button
                type="button"
                key={comment.id}
                className="discussions-popover-row"
                onClick={() => { setOpen(false); onSeeAll(comment.id); }}
              >
                <ProfileAvatar size="small" letter={letter} />
                <strong dir="auto">{profileName}</strong>
                <span className="discussions-popover-excerpt" dir="auto">{comment.content}</span>
              </button>
            ))}
          </div>
          <button
            type="button"
            className="discussions-see-all"
            onClick={() => { setOpen(false); onSeeAll(); }}
          >
            See all
          </button>
        </div>
      )}
    </WorkspacePopover>
  );
}

/**
 * Right-hand Discussions sidebar (opened via "See all" from the Discussions popover).
 */
export function CommentsPanel({
  pageId, profileName, focusCommentId, onClose, onError,
}: {
  pageId: string;
  profileName: string;
  focusCommentId?: string | null;
  onClose: () => void;
  onError: (message: string) => void;
}): React.ReactElement {
  const [comments, setComments] = useState<PageComment[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const [menuId, setMenuId] = useState<string | null>(null);
  const [reactionForId, setReactionForId] = useState<string | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);
  const [showPageComments, setShowPageComments] = useState(true);
  const [showInlineComments, setShowInlineComments] = useState(true);
  const [showOpen, setShowOpen] = useState(true);
  const [showResolved, setShowResolved] = useState(true);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const load = useCallback(async (): Promise<void> => {
    try {
      setComments(await api.comments.list(pageId));
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    } finally {
      setLoading(false);
    }
  }, [onError, pageId]);

  useEffect(() => {
    setLoading(true);
    void load();
    const onChanged = (event: Event): void => {
      const detail = (event as CustomEvent<{ pageId?: string }>).detail;
      if (!detail?.pageId || detail.pageId === pageId) void load();
    };
    window.addEventListener(COMMENTS_CHANGED_EVENT, onChanged);
    window.addEventListener('al-dafter:p2p-synced', onChanged);
    return () => {
      window.removeEventListener(COMMENTS_CHANGED_EVENT, onChanged);
      window.removeEventListener('al-dafter:p2p-synced', onChanged);
    };
  }, [load, pageId]);

  useEffect(() => {
    if (!focusCommentId) return;
    const frame = window.requestAnimationFrame(() => {
      const card = document.querySelector<HTMLElement>(`[data-discussion-id="${focusCommentId}"]`);
      card?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      card?.classList.add('is-flashing');
      window.setTimeout(() => card?.classList.remove('is-flashing'), 1100);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusCommentId, comments.length]);

  const addComment = async (contentText: string, parentId: string | null): Promise<void> => {
    const content = contentText.trim();
    if (!content || sending) return;
    setSending(true);
    try {
      const comment = await api.comments.add(pageId, content, parentId, null);
      setComments((current) => [...current, comment]);
      emitCommentsChanged(pageId);
      if (parentId) {
        setReplyDraft('');
        setReplyTo(null);
      } else {
        setDraft('');
        inputRef.current?.focus();
      }
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    } finally {
      setSending(false);
    }
  };

  const saveEdit = async (comment: PageComment): Promise<void> => {
    const content = editingText.trim();
    if (!content) return;
    try {
      const updated = await api.comments.update(comment.id, content);
      setComments((current) => current.map((item) => item.id === updated.id ? updated : item));
      setEditingId(null);
      emitCommentsChanged(pageId);
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    }
  };

  const toggleResolve = async (comment: PageComment): Promise<void> => {
    try {
      const updated = await api.comments.resolve(comment.id, !comment.resolved);
      setComments((current) => current.map((item) => item.id === updated.id ? updated : item));
      setMenuId(null);
      emitCommentsChanged(pageId);
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    }
  };

  const toggleReaction = async (commentId: string, emoji: string): Promise<void> => {
    try {
      const updated = await api.comments.toggleReaction(commentId, emoji, profileName);
      setComments((current) => current.map((item) => item.id === updated.id ? updated : item));
      emitCommentsChanged(pageId);
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    }
  };

  const remove = async (id: string): Promise<void> => {
    try {
      await api.comments.delete(id);
      setComments((current) => current.filter((comment) => comment.id !== id && comment.parentId !== id));
      setMenuId(null);
      emitCommentsChanged(pageId);
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    }
  };

  const roots = useMemo(() => comments.filter((comment) => comment.parentId === null), [comments]);
  const repliesByParent = useMemo(() => {
    const map = new Map<string, PageComment[]>();
    for (const comment of comments) {
      if (!comment.parentId) continue;
      map.set(comment.parentId, [...(map.get(comment.parentId) ?? []), comment]);
    }
    return map;
  }, [comments]);

  const filteredRoots = useMemo(() => roots.filter((comment) => {
    const isInline = Boolean(comment.anchor);
    if (isInline && !showInlineComments) return false;
    if (!isInline && !showPageComments) return false;
    if (comment.resolved && !showResolved) return false;
    if (!comment.resolved && !showOpen) return false;
    return true;
  }), [roots, showInlineComments, showOpen, showPageComments, showResolved]);

  const isFiltered = !showPageComments || !showInlineComments || !showOpen || !showResolved;
  const letter = profileName.trim().charAt(0).toUpperCase() || 'M';

  return (
    <aside className="discussions-panel" aria-label="Discussions">
      <div className="discussions-top-bar">
        <WorkspaceTooltip label="Close panel" shortcut="Ctrl+⇧+\" side="bottom">
          <button type="button" className="icon-button small" onClick={onClose} aria-label="Close panel">
            <ChevronsRight size={17} />
          </button>
        </WorkspaceTooltip>
      </div>

      <header className="discussions-header">
        <strong>Discussions</strong>
        <div className="discussions-header-actions">
          <WorkspacePopover
            open={filterOpen}
            onOpenChange={setFilterOpen}
            className="discussions-filter-popover"
            role="dialog"
            ariaLabel="Filter discussions"
            side="bottom"
            align="end"
            mobileSheet
            trigger={
              <button
                type="button"
                className={`icon-button small discussions-icon-btn${filterOpen || isFiltered ? ' is-active' : ''}`}
                aria-label="Filter discussions"
                title="Filter discussions"
                aria-expanded={filterOpen}
              >
                <ListFilter size={15} />
              </button>
            }
          >
            <div className="discussions-filter-section">
              <div className="discussions-filter-heading">Type</div>
              <label className="discussions-filter-option">
                <input type="checkbox" checked={showPageComments} onChange={() => setShowPageComments((value) => !value)} />
                <span>Page comments</span>
              </label>
              <label className="discussions-filter-option">
                <input type="checkbox" checked={showInlineComments} onChange={() => setShowInlineComments((value) => !value)} />
                <span>Inline comments</span>
              </label>
            </div>
            <div className="discussions-filter-section">
              <div className="discussions-filter-heading">Status</div>
              <label className="discussions-filter-option">
                <input type="checkbox" checked={showOpen} onChange={() => setShowOpen((value) => !value)} />
                <span>Open</span>
              </label>
              <label className="discussions-filter-option">
                <input type="checkbox" checked={showResolved} onChange={() => setShowResolved((value) => !value)} />
                <span>Resolved</span>
              </label>
            </div>
          </WorkspacePopover>
          <PageNotifyBell pageId={pageId} />
        </div>
      </header>

      <div className="discussions-list">
        {loading && <p className="discussions-empty-note">Loading discussions…</p>}
        {!loading && filteredRoots.length === 0 && (
          <div className="discussions-empty">
            <SquareCheck size={24} strokeWidth={1.6} aria-hidden="true" />
            <strong>{roots.length === 0 ? "You're all caught up" : 'No matching discussions'}</strong>
            <p>{roots.length === 0 ? 'There are no open discussions' : 'Try adjusting the Type or Status filters.'}</p>
          </div>
        )}

        {filteredRoots.map((comment) => {
          const replies = repliesByParent.get(comment.id) ?? [];
          const hasReactions = (comment.reactions ?? []).length > 0;
          return (
            <article
              key={comment.id}
              data-discussion-id={comment.id}
              className={`discussion-card${comment.resolved ? ' is-resolved' : ''}`}
            >
              <div className="discussion-card-head">
                <ProfileAvatar size="small" letter={letter} />
                <div className="discussion-card-meta">
                  <strong dir="auto">{profileName}</strong>
                  <time>{commentTime(comment.updatedAt)}</time>
                  {comment.resolved && <span className="comment-resolved"><Check size={11} />Resolved</span>}
                </div>
                {editingId !== comment.id && (
                  <div className={`discussion-card-actions${menuId === comment.id || reactionForId === comment.id ? ' is-open' : ''}`}>
                    <button
                      type="button"
                      aria-label="Reply to discussion"
                      title="Reply"
                      onClick={() => setReplyTo(comment.id)}
                    >
                      <Reply size={13} />
                    </button>
                    <ReactionPicker
                      label="Add reaction"
                      open={reactionForId === comment.id}
                      onOpenChange={(next) => setReactionForId(next ? comment.id : null)}
                      onPick={(emoji) => { setReactionForId(null); void toggleReaction(comment.id, emoji); }}
                      trigger={
                        <button type="button" aria-label="Add reaction" title="Add reaction" aria-expanded={reactionForId === comment.id}>
                          <SmilePlus size={13} />
                        </button>
                      }
                    />
                    <button
                      type="button"
                      aria-label={comment.resolved ? 'Reopen discussion' : 'Resolve discussion'}
                      title={comment.resolved ? 'Reopen' : 'Resolve'}
                      onClick={() => void toggleResolve(comment)}
                    >
                      <Check size={13} />
                    </button>
                    <WorkspacePopover
                      open={menuId === comment.id}
                      onOpenChange={(next) => setMenuId(next ? comment.id : null)}
                      className="topbar-popover comment-menu"
                      role="menu"
                      ariaLabel="Discussion actions"
                      side="bottom"
                      align="end"
                      trigger={
                        <button type="button" aria-label="Discussion actions" title="More actions" aria-expanded={menuId === comment.id}>
                          <MoreHorizontal size={13} />
                        </button>
                      }
                    >
                      <button type="button" role="menuitem" onClick={() => { setEditingId(comment.id); setEditingText(comment.content); setMenuId(null); }}>Edit</button>
                      <button type="button" role="menuitem" onClick={() => void toggleResolve(comment)}>
                        <Check size={14} />{comment.resolved ? 'Reopen' : 'Resolve'}
                      </button>
                      <button type="button" role="menuitem" className="danger-menu-item" onClick={() => void remove(comment.id)}>
                        <Trash2 size={14} />Delete
                      </button>
                    </WorkspacePopover>
                  </div>
                )}
              </div>

              <div className="discussion-card-body">
                {comment.anchor && (
                  <button
                    type="button"
                    className="comment-anchor-quote"
                    onClick={() => {
                      document.querySelector<HTMLElement>(`[data-block-id="${comment.anchor!.blockId}"], [data-id="${comment.anchor!.blockId}"]`)
                        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    }}
                  >
                    “{comment.anchor.text}”
                  </button>
                )}

                {editingId === comment.id ? (
                  <div className="page-comment-edit">
                    <textarea autoFocus value={editingText} onChange={(event) => setEditingText(event.target.value)} aria-label="Edit discussion" dir="auto" />
                    <div>
                      <button type="button" className="text-button" onClick={() => setEditingId(null)}>Cancel</button>
                      <button type="button" className="comment-save" onClick={() => void saveEdit(comment)} aria-label="Save discussion"><Check size={14} /></button>
                    </div>
                  </div>
                ) : (
                  <p dir="auto">{comment.content}</p>
                )}

                {editingId !== comment.id && hasReactions && (
                  <CommentReactions comment={comment} onToggle={(emoji) => void toggleReaction(comment.id, emoji)} />
                )}

                {replies.length > 0 && (
                  <div className="discussion-card-replies">
                    {replies.map((reply) => (
                      <div className="discussion-reply" key={reply.id}>
                        <ProfileAvatar size="small" letter={letter} />
                        <div className="discussion-reply-body">
                          <div className="discussion-card-meta">
                            <strong dir="auto">{profileName}</strong>
                            <time>{commentTime(reply.updatedAt)}</time>
                          </div>
                          <p dir="auto">{reply.content}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {replyTo === comment.id && (
                  <div className="page-comment-reply">
                    <textarea
                      autoFocus
                      value={replyDraft}
                      aria-label="Write a reply"
                      placeholder="Reply…"
                      dir="auto"
                      onChange={(event) => setReplyDraft(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                          event.preventDefault();
                          void addComment(replyDraft, comment.id);
                        } else if (event.key === 'Escape') {
                          setReplyTo(null);
                          setReplyDraft('');
                        }
                      }}
                    />
                    <div>
                      <button type="button" className="text-button" onClick={() => { setReplyTo(null); setReplyDraft(''); }}>Cancel</button>
                      <button type="button" className="comment-save" disabled={!replyDraft.trim() || sending} aria-label="Send reply" onClick={() => void addComment(replyDraft, comment.id)}>
                        <Send size={14} />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>

      <div className="discussions-composer">
        <ProfileAvatar size="small" letter={letter} />
        <textarea
          ref={inputRef}
          rows={1}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
              event.preventDefault();
              void addComment(draft, null);
            }
          }}
          placeholder="Add a comment…"
          aria-label="Add a discussion comment"
          dir="auto"
        />
        <button
          type="button"
          className={`comment-send${draft.trim() ? ' is-active' : ''}`}
          onClick={() => void addComment(draft, null)}
          disabled={!draft.trim() || sending}
          aria-label="Send discussion comment"
        >
          <ArrowUp size={14} />
        </button>
      </div>
    </aside>
  );
}
