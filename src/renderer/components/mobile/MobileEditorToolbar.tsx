import { useEffect, useState } from 'react';
import { CheckSquare, Code2, EyeOff, List, ListOrdered, Plus, Redo2, Undo2 } from 'lucide-react';
import type { AlDafterEditor } from '../editor/schema.js';
import { NotionPopover } from '../RadixUI';
import { MobileBlockActionsSheet } from './MobileBlockActionsSheet.js';

const INSERT_ITEMS: Array<{ label: string; block: Record<string, unknown> }> = [
  { label: 'Heading 1', block: { type: 'heading', props: { level: 1 } } },
  { label: 'Heading 2', block: { type: 'heading', props: { level: 2 } } },
  { label: 'Heading 3', block: { type: 'heading', props: { level: 3 } } },
  { label: 'Paragraph', block: { type: 'paragraph' } },
  { label: 'To-do', block: { type: 'checkListItem' } },
  { label: 'Bulleted list', block: { type: 'bulletListItem' } },
  { label: 'Numbered list', block: { type: 'numberedListItem' } },
  { label: 'Toggle', block: { type: 'toggle' } },
  { label: 'Callout', block: { type: 'callout', props: { icon: '💡', color: 'yellow' } } },
  { label: 'Quote', block: { type: 'quote' } },
  { label: 'Code', block: { type: 'codeBlock' } },
  { label: 'Divider', block: { type: 'divider' } },
  { label: 'Equation', block: { type: 'equation' } },
  { label: 'Text Table', block: { type: 'textTable' } },
  { label: 'Whiteboard', block: { type: 'whiteboard', props: { data: '{"elements":[]}' } } },
];

/**
 * Above-keyboard mobile editing toolbar. Every control prevents mousedown
 * default so tapping never blurs the editor or dismisses the keyboard.
 */
export function MobileEditorToolbar({
  editor, profileName, onComment,
}: {
  editor: AlDafterEditor;
  profileName: string;
  onComment: () => void;
}): React.ReactElement | null {
  const [focused, setFocused] = useState(false);
  const [insertOpen, setInsertOpen] = useState(false);

  useEffect(() => {
    const onFocusIn = (event: FocusEvent): void => {
      const target = event.target as HTMLElement | null;
      setFocused(Boolean(target?.closest('.blocknote-workspace')));
    };
    const onFocusOut = (event: FocusEvent): void => {
      const next = event.relatedTarget as HTMLElement | null;
      if (!next || !next.closest('.blocknote-workspace')) setFocused(false);
    };
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
    };
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('is-mobile-editor-focused', focused);
    return () => { document.documentElement.classList.remove('is-mobile-editor-focused'); };
  }, [focused]);

  const current = (): ReturnType<typeof editor.getTextCursorPosition>['block'] => editor.getTextCursorPosition().block;
  const keepFocus = (event: React.MouseEvent | React.PointerEvent): void => event.preventDefault();
  const toggleType = (type: string): void => {
    const block = current();
    try { editor.updateBlock(block.id, { type: block.type === type ? 'paragraph' : type } as never); } catch { /* unsupported */ }
  };
  const cycleHeading = (): void => {
    const block = current();
    if (block.type !== 'heading') { editor.updateBlock(block.id, { type: 'heading', props: { level: 1 } } as never); return; }
    const level = Number(block.props.level ?? 1);
    if (level >= 3) editor.updateBlock(block.id, { type: 'paragraph' } as never);
    else editor.updateBlock(block.id, { type: 'heading', props: { level: level + 1 } } as never);
  };
  const toggleStyle = (style: 'bold' | 'italic' | 'underline' | 'code'): void => {
    try { editor.toggleStyles({ [style]: true } as never); } catch { /* no selection */ }
  };
  const history = (direction: 'undo' | 'redo'): void => {
    const command = (editor as unknown as { _tiptapEditor?: { commands?: Record<string, (() => boolean) | undefined> } })._tiptapEditor?.commands;
    command?.[direction]?.();
  };
  const applyBlock = (block: Record<string, unknown>): void => {
    const target = current();
    try { editor.updateBlock(target.id, block as never); }
    catch { editor.insertBlocks([block] as never, target.id, 'after'); }
    setInsertOpen(false);
  };

  return (
    <div className={`mobile-editor-toolbar${focused ? '' : ' is-idle'}`} role="toolbar" aria-label="Mobile editor actions" data-testid="mobile-editor-toolbar">
      <div className="mobile-editor-tools-scroll">
        <NotionPopover
          open={insertOpen}
          onOpenChange={setInsertOpen}
          className="mobile-insert-menu"
          role="menu"
          ariaLabel="Insert block"
          mobileSheet
          trigger={<button type="button" className="mobile-editor-tool" aria-label="Insert block" onMouseDown={keepFocus} onPointerDown={keepFocus}><Plus size={17} /></button>}
        >
          <div className="mobile-sheet-title">Insert block<span className="mobile-sheet-grip" aria-hidden="true" /></div>
          <div className="mobile-insert-grid">
            {INSERT_ITEMS.map((item) => (
              <button type="button" key={item.label} onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={() => applyBlock(item.block)}>{item.label}</button>
            ))}
          </div>
        </NotionPopover>
        <button type="button" className="mobile-editor-tool is-letter" aria-label="Cycle heading" onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={cycleHeading}>H</button>
        <button type="button" className="mobile-editor-tool" aria-label="Toggle to-do" onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={() => toggleType('checkListItem')}><CheckSquare size={16} /></button>
        <button type="button" className="mobile-editor-tool" aria-label="Toggle bulleted list" onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={() => toggleType('bulletListItem')}><List size={16} /></button>
        <button type="button" className="mobile-editor-tool" aria-label="Toggle numbered list" onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={() => toggleType('numberedListItem')}><ListOrdered size={16} /></button>
        <button type="button" className="mobile-editor-tool is-letter" aria-label="Bold" onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={() => toggleStyle('bold')}>B</button>
        <button type="button" className="mobile-editor-tool is-letter is-italic" aria-label="Italic" onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={() => toggleStyle('italic')}>I</button>
        <button type="button" className="mobile-editor-tool is-letter is-underline" aria-label="Underline" onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={() => toggleStyle('underline')}>U</button>
        <button type="button" className="mobile-editor-tool" aria-label="Inline code" onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={() => toggleStyle('code')}><Code2 size={16} /></button>
        <button type="button" className="mobile-editor-tool" aria-label="Undo" onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={() => history('undo')}><Undo2 size={16} /></button>
        <button type="button" className="mobile-editor-tool" aria-label="Redo" onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={() => history('redo')}><Redo2 size={16} /></button>
      </div>
      <div className="mobile-editor-tools-pinned">
        <MobileBlockActionsSheet editor={editor} profileName={profileName} onComment={onComment} />
        <button type="button" className="mobile-editor-tool mobile-hide-keyboard" aria-label="Hide keyboard" onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={() => (document.activeElement as HTMLElement | null)?.blur()}><EyeOff size={16} /></button>
      </div>
    </div>
  );
}
