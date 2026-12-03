import { useState } from 'react';
import type { PageComment } from '../../shared/types';

/**
 * A→Z emoji reactions (help/comments-mentions-and-reminders#reactions):
 * inline (selection menu) and comment reactions. The picker set is AL-Dafter's
 * documented choice — Notion's exact frequent-emoji list is not published.
 */
export const REACTION_EMOJIS = ['👍', '❤️', '😄', '🎉', '🚀', '👀', '✅', '🙏', '😂', '😮', '😢', '🔥'];

export function ReactionPicker({ onPick, label = 'Choose a reaction' }: { onPick: (emoji: string) => void; label?: string }): React.ReactElement {
  return (
    <div className="reaction-picker" role="menu" aria-label={label}>
      {REACTION_EMOJIS.map((emoji) => (
        <button key={emoji} type="button" role="menuitem" aria-label={`React with ${emoji}`} onClick={() => onPick(emoji)}>{emoji}</button>
      ))}
    </div>
  );
}

export function CommentReactions({ comment, onToggle }: {
  comment: PageComment;
  onToggle: (emoji: string) => void;
}): React.ReactElement {
  const [pickerOpen, setPickerOpen] = useState(false);
  const reactions = comment.reactions ?? [];
  return (
    <div className="comment-reactions">
      {reactions.map((reaction) => (
        <button
          key={reaction.emoji} type="button" className="reaction-chip"
          aria-label={`Reaction ${reaction.emoji}, ${reaction.users.length} reaction${reaction.users.length === 1 ? '' : 's'}`}
          title={reaction.users.join(', ')}
          onClick={() => onToggle(reaction.emoji)}
        >
          <span>{reaction.emoji}</span>{reaction.users.length > 1 && <span className="reaction-count">{reaction.users.length}</span>}
        </button>
      ))}
      <span className="reaction-add-wrap">
        <button type="button" className="reaction-add" aria-label="Add reaction" aria-expanded={pickerOpen} onClick={() => setPickerOpen((open) => !open)}>🙂</button>
        {pickerOpen && <ReactionPicker label="Add comment reaction" onPick={(emoji) => { setPickerOpen(false); onToggle(emoji); }} />}
      </span>
    </div>
  );
}
