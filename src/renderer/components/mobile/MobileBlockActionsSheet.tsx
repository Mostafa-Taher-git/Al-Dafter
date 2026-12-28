import { useState } from 'react';
import type { AlDafterEditor } from '../editor/schema.js';
import { BLOCK_COLORS, BLOCK_TURN_INTO } from '../editor/block-transforms.js';
import { WorkspacePopover } from '../RadixUI';

const MOBILE_NON_CONVERTIBLE = new Set([
  'divider', 'equation', 'whiteboard', 'table', 'textTable', 'bookmark',
  'embed', 'image', 'video', 'audio', 'file', 'toc', 'breadcrumb',
  'columnList', 'htmlEmbed', 'mermaid', 'tabs', 'inlinePage',
]);
const MOBILE_NO_COLOR = new Set([...MOBILE_NON_CONVERTIBLE, 'codeBlock']);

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
  const canTurn = Boolean(block && !MOBILE_NON_CONVERTIBLE.has(block.type));
  const canColor = Boolean(block && !MOBILE_NO_COLOR.has(block.type));

  const openSheet = (): void => {
    try {
      setBlockId(editor.getTextCursorPosition().block.id);
    } catch {
      setBlockId(editor.document[editor.document.length - 1]?.id ?? null);
    }
    setTurnOpen(false);
    setOpen(true);
  };
  const update = (patch: Record<string, unknown>): void => {
    if (!block) return;
    try {
      if (patch.type === 'equation') {
        const content = (block as { content?: unknown }).content;
        const expression = Array.isArray(content)
          ? content.map((item: { text?: string }) => item?.text ?? '').join('').trim()
          : typeof content === 'string'
            ? content.trim()
            : '';
        editor.updateBlock(block.id, { type: 'equation', props: { expression } } as never);
        return;
      }
      editor.updateBlock(block.id, patch as never);
    } catch { /* unsupported target */ }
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
    <WorkspacePopover
      open={open}
      onOpenChange={(next) => { if (next) openSheet(); else close(); }}
      className="mobile-block-actions"
      role="dialog"
      ariaLabel="Block actions"
      mobileSheet
      trigger={(
        <button
          type="button"
          className="mobile-editor-tool"
          aria-label="Block actions"
          onMouseDown={(event) => event.preventDefault()}
          onPointerDown={(event) => event.preventDefault()}
          onClick={openSheet}
        >•••</button>
      )}
    >
      <div className="mobile-sheet-title">Actions<span className="mobile-sheet-grip" aria-hidden="true" /></div>
      <div className="mobile-action-card">
        <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => { if (block) editor.insertBlocks([{ type: 'paragraph' }] as never, block.id, 'after'); close(); }}>Insert below</button>
        {canTurn && (
          <button type="button" aria-expanded={turnOpen} onMouseDown={(event) => event.preventDefault()} onClick={() => setTurnOpen((value) => !value)}>Turn into{turnOpen ? ' ▴' : ' ▾'}</button>
        )}
        {canTurn && turnOpen && (
          <div className="mobile-turn-into" role="group" aria-label="Turn into">
            {BLOCK_TURN_INTO.map((entry) => (
              <button type="button" key={entry.label} onMouseDown={(event) => event.preventDefault()} onClick={() => { update(entry.block); setTurnOpen(false); }}>{entry.label}</button>
            ))}
          </div>
        )}
        {canColor && (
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
        )}
      </div>
      <div className="mobile-action-card">
        <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => { if (block) void navigator.clipboard.writeText(`${window.location.href.split('#')[0]}#block=${block.id}`).catch(() => undefined); close(); }}>Copy link to block</button>
        <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => {
          if (block) {
            const rawProps = (block.props ?? {}) as Record<string, unknown>;
            const nextProps: Record<string, unknown> = { ...rawProps };
            if (block.type === 'syncedBlock') {
              nextProps.syncSourceId = String(rawProps.syncSourceId || block.id);
              nextProps.syncOriginal = false;
            }
            const partial = { type: block.type, props: nextProps, content: block.content, children: block.children };
            editor.insertBlocks([partial] as never, block.id, 'after');
          }
          close();
        }}>Duplicate</button>
        <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => move(-1)}>Move up</button>
        <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => move(1)}>Move down</button>
        <button type="button" className="is-danger" onMouseDown={(event) => event.preventDefault()} onClick={() => { if (block) editor.removeBlocks([block.id]); close(); }}>Delete</button>
      </div>
      <div className="mobile-action-card">
        <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => { close(); onComment(); }}>Comment</button>
      </div>
      <div className="mobile-action-footer">Last edited · {profileName}</div>
    </WorkspacePopover>
  );
}
