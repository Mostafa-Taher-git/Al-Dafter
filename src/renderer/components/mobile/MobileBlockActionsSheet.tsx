import { useState } from 'react';
import type { AlDafterEditor } from '../editor/schema.js';
import { BLOCK_COLORS, BLOCK_TURN_INTO } from '../editor/block-transforms.js';
import { NotionPopover } from '../RadixUI';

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
            {BLOCK_TURN_INTO.map((entry) => (
              <button type="button" key={entry.label} onMouseDown={(event) => event.preventDefault()} onClick={() => { update(entry.block); setTurnOpen(false); }}>{entry.label}</button>
            ))}
          </div>
        )}
        <div className="mobile-color-row" role="group" aria-label="Color">
          <span>Color</span>
          <div className="mobile-color-swatches">
            {BLOCK_COLORS.map((color) => (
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
