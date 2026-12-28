import { useState } from 'react';
import type { PageComment } from '../../shared/types';
import { useCustomEmoji } from '../custom-emoji-context';
import { PageIcon } from './PageIcon';
import { WorkspacePopover } from './RadixUI';
import { isBlockedEmoji } from '../../shared/emoji-filter';

/**
 * A→Z emoji reactions (help/comments-mentions-and-reminders#reactions):
 * inline (selection menu) and comment reactions. Also includes the workspace's
 * synced custom emojis so uploaded emojis work everywhere.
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
  const { customEmojis } = useCustomEmoji();
  return (
    <WorkspacePopover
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
      {customEmojis.map((entry) => (
        <button
          key={entry.name}
          type="button"
          role="menuitem"
          className="reaction-picker-custom"
          aria-label={`React with ${entry.name}`}
          title={`:${entry.name}:`}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onPick(entry.icon)}
        >
          <PageIcon name={entry.icon} size={18} />
        </button>
      ))}
    </WorkspacePopover>
  );
}

export function CommentReactions({ comment, onToggle }: {
  comment: PageComment;
  onToggle: (emoji: string) => void;
}): React.ReactElement {
  const { customEmojis } = useCustomEmoji();
  const [pickerOpen, setPickerOpen] = useState(false);
  const reactions = (comment.reactions ?? []).filter((reaction) => !isBlockedEmoji(reaction.emoji));
  return (
    <div className="comment-reactions">
      {reactions.map((reaction) => {
        const customName = customEmojis.find((entry) => entry.icon === reaction.emoji)?.name;
        const displayLabel = customName ?? reaction.emoji;
        return (
          <button
            key={reaction.emoji} type="button" className="reaction-chip"
            aria-label={`Reaction ${displayLabel}, ${reaction.users.length} reaction${reaction.users.length === 1 ? '' : 's'}`}
            title={reaction.users.join(', ')}
            onClick={() => onToggle(reaction.emoji)}
          >
            <span className="reaction-chip-glyph"><PageIcon name={reaction.emoji} size={15} /></span>
            {reaction.users.length > 1 && <span className="reaction-count">{reaction.users.length}</span>}
          </button>
        );
      })}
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
