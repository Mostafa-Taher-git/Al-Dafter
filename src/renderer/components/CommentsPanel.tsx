import { useEffect, useRef, useState } from 'react';
import { Check, MoreHorizontal, Send, Trash2, X } from 'lucide-react';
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

export function CommentsPanel({
  pageId, profileName, onClose, onError,
}: {
  pageId: string;
  profileName: string;
  onClose: () => void;
  onError: (message: string) => void;
}): React.ReactElement {
  const [comments, setComments] = useState<PageComment[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const load = async (): Promise<void> => {
    try {
      setComments(await api.comments.list(pageId));
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, [pageId]);

  const addComment = async (): Promise<void> => {
    const content = draft.trim();
    if (!content || sending) return;
    setSending(true);
    try {
      const comment = await api.comments.add(pageId, content);
      setComments((current) => [...current, comment]);
      setDraft('');
      inputRef.current?.focus();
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
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    }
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
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <aside className="comments-panel" aria-label="Page comments">
      <header className="comments-header">
        <strong>Comments</strong>
        <button type="button" className="icon-button small" onClick={onClose} aria-label="Close comments"><X size={17} /></button>
      </header>
      <div className="comments-list">
        {loading && <p className="comments-empty">Loading comments…</p>}
        {!loading && comments.length === 0 && (
          <div className="comments-empty">
            <span className="empty-comment-icon">💬</span>
            <strong>No comments yet</strong>
            <p>Start a conversation about this page.</p>
          </div>
        )}
        {comments.map((comment) => (
          <article className="comment-item" key={comment.id}>
            <ProfileAvatar size="small" letter={profileName.trim().charAt(0).toUpperCase() || 'M'} />
            <div className="comment-content">
              <div className="comment-meta"><strong dir="auto">{profileName}</strong><time>{commentTime(comment.updatedAt)}</time></div>
              {editingId === comment.id ? (
                <div className="comment-edit">
                  <textarea autoFocus value={editingText} onChange={(event) => setEditingText(event.target.value)} aria-label="Edit comment" dir="auto" />
                  <div>
                    <button type="button" className="text-button" onClick={() => setEditingId(null)}>Cancel</button>
                    <button type="button" className="comment-save" onClick={() => void saveEdit(comment)} aria-label="Save comment"><Check size={14} /></button>
                  </div>
                </div>
              ) : (
                <p dir="auto">{comment.content}</p>
              )}
              {editingId !== comment.id && <CommentReactions comment={comment} onToggle={(emoji) => void toggleReaction(comment.id, emoji)} />}
              {editingId !== comment.id && (
                <div className="comment-actions">
                  <button type="button" onClick={() => { setEditingId(comment.id); setEditingText(comment.content); }}>Edit</button>
                  <button type="button" onClick={() => void remove(comment.id)} aria-label="Delete comment"><Trash2 size={13} /></button>
                </div>
              )}
            </div>
          </article>
        ))}
      </div>
      <div className="comment-composer">
        <textarea
          ref={inputRef} value={draft} onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
              event.preventDefault();
              void addComment();
            }
          }}
          placeholder="Add a comment…" aria-label="Add a comment" dir="auto"
        />
        <div className="composer-footer">
          <span>Ctrl Enter to send</span>
          <button type="button" className="composer-send" onClick={() => void addComment()} disabled={!draft.trim() || sending} aria-label="Send comment">
            <Send size={15} />
          </button>
        </div>
      </div>
    </aside>
  );
}
