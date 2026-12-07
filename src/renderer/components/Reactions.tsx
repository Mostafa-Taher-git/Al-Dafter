import { useState } from 'react';
import type { PageComment } from '../../shared/types';
import { NotionPopover } from './RadixUI';

/**
 * A→Z emoji reactions (help/comments-mentions-and-reminders#reactions):
 * inline (selection menu) and comment reactions. The picker set is AL-Dafter's
 * documented choice — Notion's exact frequent-emoji list is not published.
 */
export const REACTION_EMOJIS = ['👍', '❤️', '😄', '🎉', '🚀', '👀', '✅', '🙏', '😂', '😮', '😢', '🔥'];

export function ReactionPicker({ onPick, label = 'Choose a reaction', trigger, open, onOpenChange, preventSelectionLoss = false }: {
  onPick: (emoji: string) => void;
  label?: string;
  trigger?: React.ReactElement;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Selection-toolbar picker: never move focus or it clears the highlighted text. */
  preventSelectionLoss?: boolean;
}): React.ReactElement {
  return (
    <NotionPopover
      open={open}
      onOpenChange={onOpenChange}
      trigger={trigger}
      className="reaction-picker"
      role="menu"
      ariaLabel={label}
      side="top"
      align="start"
      onOpenAutoFocus={preventSelectionLoss ? (event) => event.preventDefault() : undefined}
      onCloseAutoFocus={preventSelectionLoss ? (event) => event.preventDefault() : undefined}
    >
      {REACTION_EMOJIS.map((emoji) => (
        <button key={emoji} type="button" role="menuitem" aria-label={`React with ${emoji}`} onMouseDown={(event) => event.preventDefault()} onClick={() => onPick(emoji)}>{emoji}</button>
      ))}
    </NotionPopover>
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
        <ReactionPicker
          label="Add comment reaction"
          open={pickerOpen}
          onOpenChange={setPickerOpen}
          onPick={(emoji) => { setPickerOpen(false); onToggle(emoji); }}
          trigger={<button type="button" className="reaction-add" aria-label="Add reaction" aria-expanded={pickerOpen}>🙂</button>}
        />
      </span>
    </div>
  );
}
