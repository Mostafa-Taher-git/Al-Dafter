import { useState } from 'react';
import type { AlDafterEditor } from '../editor/schema.js';
import { NotionPopover } from '../RadixUI';

const COLORS = ['default', 'gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'];
const TURN_INTO: Array<{ label: string; block: Record<string, unknown> }> = [
  { label: 'Text', block: { type: 'paragraph' } },
  { label: 'Heading 1', block: { type: 'heading', props: { level: 1 } } },
  { label: 'Heading 2', block: { type: 'heading', props: { level: 2 } } },
  { label: 'Heading 3', block: { type: 'heading', props: { level: 3 } } },
  { label: 'Bulleted list', block: { type: 'bulletListItem' } },
  { label: 'Numbered list', block: { type: 'numberedListItem' } },
  { label: 'To-do list', block: { type: 'checkListItem' } },
  { label: 'Toggle list', block: { type: 'toggle' } },
  { label: 'Quote', block: { type: 'quote' } },
  { label: 'Code', block: { type: 'codeBlock' } },
  { label: 'Callout', block: { type: 'callout' } },
  { label: 'Block equation', block: { type: 'equation' } },
  { label: 'Toggle heading 1', block: { type: 'toggle', props: { headingLevel: 1 } } },
  { label: 'Toggle heading 2', block: { type: 'toggle', props: { headingLevel: 2 } } },
];

/** Grouped rounded-card mobile block actions. No AI anywhere. */
export function MobileBlockActionsSheet({
  editor, profileName, onComment,
}: {
  editor: AlDafterEditor;
  profileName: string;
  onComment: () => void;
}): React.ReactElement {
  const [open, setOpen] = useState(false);
  const [turnOpen, setTurnOpen] = useState(false);
  const [blockId, setBlockId] = useState<string | null>(null);
  const block = blockId ? editor.getBlock(blockId) : null;

  const openSheet = (): void => {
    setBlockId(editor.getTextCursorPosition().block.id);
    setTurnOpen(false);
    setOpen(true);
  };
  const update = (patch: Record<string, unknown>): void => {
    if (!block) return;
    try { editor.updateBlock(block.id, patch as never); } catch { /* unsupported target */ }
  };
  const move = (direction: -1 | 1): void => {
    if (!block) return;
    try {
      if (direction < 0) editor.moveBlocksUp(block.id);
      else editor.moveBlocksDown(block.id);
    } catch { /* first/last block */ }
  };
  const close = (): void => setOpen(false);

  return (
    <NotionPopover
      open={open}
      onOpenChange={(next) => { if (next) openSheet(); else close(); }}
      className="mobile-block-actions"
      role="dialog"
      ariaLabel="Block actions"
      mobileSheet
      trigger={(
        <button type="button" className="mobile-editor-tool" aria-label="Block actions" onClick={openSheet}>•••</button>
      )}
    >
      <div className="mobile-sheet-title">Actions<span className="mobile-sheet-grip" aria-hidden="true" /></div>
      <div className="mobile-action-card">
        <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => { if (block) editor.insertBlocks([{ type: 'paragraph' }] as never, block.id, 'after'); close(); }}>Insert below</button>
        <button type="button" aria-expanded={turnOpen} onMouseDown={(event) => event.preventDefault()} onClick={() => setTurnOpen((value) => !value)}>Turn into{turnOpen ? ' ▴' : ' ▾'}</button>
        {turnOpen && (
          <div className="mobile-turn-into" role="group" aria-label="Turn into">
            {TURN_INTO.map((entry) => (
              <button type="button" key={entry.label} onMouseDown={(event) => event.preventDefault()} onClick={() => { update(entry.block); setTurnOpen(false); }}>{entry.label}</button>
            ))}
          </div>
        )}
        <div className="mobile-color-row" role="group" aria-label="Color">
          <span>Color</span>
          <div className="mobile-color-swatches">
            {COLORS.map((color) => (
              <button
                type="button" key={color} title={color} aria-label={`${color} background`}
                className={`mobile-color-swatch background-${color}`}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => update({ props: { backgroundColor: color } })}
              />
            ))}
          </div>
        </div>
      </div>
      <div className="mobile-action-card">
        <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => { if (block) void navigator.clipboard.writeText(`${window.location.href.split('#')[0]}#block=${block.id}`).catch(() => undefined); close(); }}>Copy link to block</button>
        <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => { if (block) editor.insertBlocks([block] as never, block.id, 'after'); close(); }}>Duplicate</button>
        <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => move(-1)}>Move up</button>
        <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => move(1)}>Move down</button>
        <button type="button" className="is-danger" onMouseDown={(event) => event.preventDefault()} onClick={() => { if (block) editor.removeBlocks([block.id]); close(); }}>Delete</button>
      </div>
      <div className="mobile-action-card">
        <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => { close(); onComment(); }}>Comment</button>
      </div>
      <div className="mobile-action-footer">Last edited · {profileName}</div>
    </NotionPopover>
  );
}
