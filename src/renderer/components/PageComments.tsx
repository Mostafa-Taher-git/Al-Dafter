import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AtSign, Check, Link, MoreHorizontal, Reply, Send, Trash2 } from 'lucide-react';
import { api } from '../api';
import type { PageComment } from '../../shared/types.js';
import { ProfileAvatar } from './ProfileAvatar';
import { CommentReactions } from './Reactions';

function commentTime(timestamp: number): string {
  const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function PageComments({ pageId, profileName, open, onError, onCountChange }: {
  pageId: string;
  profileName: string;
  open: boolean;
  onError: (message: string) => void;
  onCountChange: (count: number) => void;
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

  const load = useCallback(async (): Promise<void> => {
    try { setComments(await api.comments.list(pageId)); }
    catch (error) { onError(error instanceof Error ? error.message : String(error)); }
  }, [onError, pageId]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 5000);
    return () => window.clearInterval(timer);
  }, [load]);
  useEffect(() => { onCountChange(comments.length); }, [comments.length, onCountChange]);
  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => composerRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  const roots = useMemo(() => comments.filter((comment) => comment.parentId === null), [comments]);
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
      const comment = await api.comments.add(pageId, normalized, parentId);
      setComments((current) => [...current, comment]);
      if (parentId) { setReplyDraft(''); setReplyTo(null); }
      else { setDraft(''); composerRef.current?.focus(); }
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
    } catch (error) { onError(error instanceof Error ? error.message : String(error)); }
  };

  const resolve = async (comment: PageComment): Promise<void> => {
    try {
      const updated = await api.comments.resolve(comment.id, !comment.resolved);
      setComments((current) => current.map((item) => item.id === updated.id ? updated : item));
      setMenuId(null);
    } catch (error) { onError(error instanceof Error ? error.message : String(error)); }
  };

  const toggleReaction = async (commentId: string, emoji: string): Promise<void> => {
    try {
      const updated = await api.comments.toggleReaction(commentId, emoji, profileName);
      setComments((current) => current.map((item) => item.id === updated.id ? updated : item));
    } catch (error) { onError(error instanceof Error ? error.message : String(error)); }
  };

  const remove = async (id: string): Promise<void> => {
    try {
      await api.comments.delete(id);
      setComments((current) => current.filter((comment) => comment.id !== id));
      setMenuId(null);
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
    <article className={`page-comment ${nested ? 'is-reply' : ''} ${comment.resolved ? 'is-resolved' : ''}`} key={comment.id}>
      <ProfileAvatar size="small" letter={profileName.trim().charAt(0).toUpperCase() || 'M'} />
      <div className="page-comment-body">
        <div className="page-comment-meta"><strong dir="auto">{profileName}</strong><time>{commentTime(comment.updatedAt)}</time>{comment.resolved && <span className="comment-resolved"><Check size={11} />Resolved</span>}</div>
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
            <div className="topbar-popover-wrap"><button type="button" className="icon-button small" aria-label="Comment actions" onClick={() => setMenuId(menuId === comment.id ? null : comment.id)}><MoreHorizontal size={15} /></button>{menuId === comment.id && <div className="topbar-popover comment-menu">{!nested && <button type="button" onClick={() => { setReplyTo(comment.id); setMenuId(null); }}><Reply size={14} />Reply</button>}<button type="button" onClick={() => { setEditingId(comment.id); setEditingText(comment.content); setMenuId(null); }}>Edit</button>{!nested && <button type="button" onClick={() => void resolve(comment)}><Check size={14} />{comment.resolved ? 'Reopen' : 'Resolve'}</button>}<button type="button" className="danger-menu-item" onClick={() => void remove(comment.id)}><Trash2 size={14} />Delete</button></div>}</div>
          </div>
        )}
      </div>
    </article>
  );

  if (roots.length === 0 && !open) return null;

  return (
    <section className="page-comments" aria-label="Page comments">
      {roots.map((comment) => renderComment(comment))}
      <div className="page-comments-composer">
        <ProfileAvatar size="small" letter={profileName.trim().charAt(0).toUpperCase() || 'M'} />
        <div><textarea ref={composerRef} value={draft} placeholder="Add a comment…" aria-label="Add a comment" dir="auto" onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void add(draft, null); } }} /><div className="page-comment-composer-footer"><button type="button" className="icon-button small" aria-label="Insert link" onClick={() => insertToken('[Link](https://)')}><Link size={14} /></button><button type="button" className="icon-button small" aria-label="Mention someone" onClick={() => insertToken('@')}><AtSign size={14} /></button><button type="button" className="comment-save" aria-label="Send comment" disabled={!draft.trim() || sending} onClick={() => void add(draft, null)}><Send size={14} /></button></div></div>
      </div>
    </section>
  );
}
