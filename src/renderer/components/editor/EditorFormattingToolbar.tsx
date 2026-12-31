import {
  blockHasType,
  defaultProps,
  editorHasBlockWithType,
  mapTableCell,
  type BlockSchema,
  type DefaultProps,
  type InlineContentSchema,
  type StyleSchema,
  type TableContent,
} from '@blocknote/core';
import { TableHandlesExtension } from '@blocknote/core/extensions';
import {
  BasicTextStyleButton,
  BlockTypeSelect,
  ColorStyleButton,
  CreateLinkButton,
  FileCaptionButton,
  FileDeleteButton,
  FileReplaceButton,
  FormattingToolbar,
  TableCellMergeButton,
  useBlockNoteEditor,
  useEditorState,
} from '@blocknote/react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Check,
  ChevronDown,
  Code,
  Copy,
  Download,
  Eraser,
  IndentDecrease,
  IndentIncrease,
  MessageSquarePlus,
  MoreVertical,
  Strikethrough,
  Underline,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useEditorUI } from './editor-context.js';
import { downloadMediaAsset } from './image-actions.js';

type TextAlignment = DefaultProps['textAlignment'];
type OpenMenu = 'align' | 'more' | null;

const FILE_BLOCK_TYPES = new Set(['image', 'video', 'audio', 'file']);

const ALIGN_OPTIONS: Array<{ value: TextAlignment; label: string; Icon: typeof AlignLeft }> = [
  { value: 'left', label: 'Align left', Icon: AlignLeft },
  { value: 'center', label: 'Align center', Icon: AlignCenter },
  { value: 'right', label: 'Align right', Icon: AlignRight },
  { value: 'justify', label: 'Justify', Icon: AlignJustify },
];

function useAvailableToolbarWidth(): number {
  const [width, setWidth] = useState<number>(() => (typeof window === 'undefined' ? 1024 : window.innerWidth));

  useEffect(() => {
    const measure = (): void => {
      const workspace = document.querySelector<HTMLElement>('.blocknote-workspace');
      const rectWidth = workspace?.getBoundingClientRect().width ?? 0;
      const vw = window.innerWidth;
      setWidth(rectWidth > 120 ? Math.min(rectWidth, vw) : vw);
    };
    measure();
    window.addEventListener('resize', measure);
    const workspace = document.querySelector<HTMLElement>('.blocknote-workspace');
    const ro = workspace && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (ro && workspace) ro.observe(workspace);
    return () => {
      window.removeEventListener('resize', measure);
      ro?.disconnect();
    };
  }, []);

  return width;
}

export function EditorFormattingToolbar() {
  const { inlineComments, onComment, onError, onNotice } = useEditorUI();
  const editor = useBlockNoteEditor<BlockSchema, InlineContentSchema, StyleSchema>();
  const availableWidth = useAvailableToolbarWidth();
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const alignWrapRef = useRef<HTMLDivElement>(null);
  const moreWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target as Node | null;
      if (target && (alignWrapRef.current?.contains(target) || moreWrapRef.current?.contains(target))) return;
      setOpenMenu(null);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpenMenu(null);
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [openMenu]);

  const state = useEditorState({
    editor,
    selector: ({ editor: ed }) => {
      if (!ed.isEditable) return null;
      const selectedBlocks = ed.getSelection()?.blocks || [ed.getTextCursorPosition().block];
      const firstBlock = selectedBlocks[0];
      if (!firstBlock) return null;

      const hasInlineText = selectedBlocks.some((block) => block.content !== undefined);
      const isFileBlock = selectedBlocks.length === 1 && FILE_BLOCK_TYPES.has(firstBlock.type);
      const isTableBlock = selectedBlocks.length === 1 && firstBlock.type === 'table';

      if (!hasInlineText && !isFileBlock && !isTableBlock) return null;

      let textAlignment: TextAlignment | null = null;
      let alignableBlocks: typeof selectedBlocks = [];
      if (blockHasType(firstBlock, ed, firstBlock.type, { textAlignment: defaultProps.textAlignment })) {
        textAlignment = firstBlock.props.textAlignment;
        alignableBlocks = selectedBlocks;
      } else if (isTableBlock) {
        const cellSelection = ed.getExtension(TableHandlesExtension)?.getCellSelection();
        const firstCell = (firstBlock.content as TableContent<any, any>).rows[0]?.cells[0];
        if (cellSelection && firstCell !== undefined) {
          textAlignment = mapTableCell(firstCell).props.textAlignment;
          alignableBlocks = [firstBlock];
        }
      }

      const activeStyles = hasInlineText ? (ed.getActiveStyles() as Record<string, unknown>) : {};
      const hasAnyStyle = Boolean(
        activeStyles.bold || activeStyles.italic || activeStyles.underline || activeStyles.strike
        || activeStyles.code || activeStyles.textColor || activeStyles.backgroundColor,
      );

      return {
        hasInlineText,
        isFileBlock,
        fileBlockType: isFileBlock ? firstBlock.type : null,
        fileBlockProps: isFileBlock ? (firstBlock.props as Record<string, unknown>) : null,
        isTableBlock,
        textAlignment,
        alignableBlocks,
        activeStyles,
        hasAnyStyle,
        canNest: ed.canNestBlock(),
        canUnnest: ed.canUnnestBlock(),
        selectedText: hasInlineText ? ed.getSelectedText() : '',
      };
    },
  });

  const applyAlignment = useCallback((alignment: TextAlignment) => {
    if (!state || !state.alignableBlocks.length) return;
    setOpenMenu(null);
    editor.focus();
    for (const block of state.alignableBlocks) {
      if (
        blockHasType(block, editor, block.type, { textAlignment: defaultProps.textAlignment })
        && editorHasBlockWithType(editor, block.type, { textAlignment: defaultProps.textAlignment })
      ) {
        editor.updateBlock(block, { props: { textAlignment: alignment } });
      } else if (block.type === 'table') {
        const cellSelection = editor.getExtension(TableHandlesExtension)?.getCellSelection();
        if (!cellSelection) continue;
        const newTable = (block.content as TableContent<any, any>).rows.map((row) => ({
          ...row,
          cells: row.cells.map((cell) => mapTableCell(cell)),
        }));
        cellSelection.cells.forEach(({ row, col }) => {
          const targetCell = newTable[row]?.cells[col];
          if (targetCell) targetCell.props.textAlignment = alignment;
        });
        editor.updateBlock(block, {
          type: 'table',
          content: {
            ...(block.content as TableContent<any, any>),
            type: 'tableContent',
            rows: newTable,
          } as any,
        });
        editor.setTextCursorPosition(block);
      }
    }
  }, [editor, state]);

  const toggleStyle = useCallback((style: 'underline' | 'strike' | 'code') => {
    setOpenMenu(null);
    editor.focus();
    editor.toggleStyles({ [style]: true } as any);
  }, [editor]);

  const clearFormatting = useCallback(() => {
    setOpenMenu(null);
    editor.focus();
    const toRemove: Record<string, unknown> = {};
    const active = editor.getActiveStyles() as Record<string, unknown>;
    for (const key of ['bold', 'italic', 'underline', 'strike', 'code', 'textColor', 'backgroundColor']) {
      if (active[key]) toRemove[key] = active[key];
    }
    if (Object.keys(toRemove).length > 0) editor.removeStyles(toRemove as any);
  }, [editor]);

  const copySelection = useCallback(() => {
    setOpenMenu(null);
    const text = editor.getSelectedText();
    if (text && navigator.clipboard?.writeText) void navigator.clipboard.writeText(text).catch(() => undefined);
  }, [editor]);

  if (!state) return null;

  // Contextual media/file block toolbar (no text buttons or empty dividers).
  // Image and Document File blocks render their own rich first-party toolbars
  // with Copy/Download/Fullscreen/Caption/Align/Replace/Delete.
  if (state.isFileBlock && !state.hasInlineText) {
    if (state.fileBlockType === 'image' || state.fileBlockType === 'file') {
      return null;
    }
    const rawMediaUrl = String(state.fileBlockProps?.url ?? '');
    const mediaName = String(state.fileBlockProps?.name ?? '');
    const fallbackMime = state.fileBlockType === 'video' ? 'video/mp4' : 'audio/mpeg';
    return (
      <FormattingToolbar>
        <FileCaptionButton key="fileCaptionButton" />
        <FileReplaceButton key="replaceFileButton" />
        {rawMediaUrl && (
          <button
            type="button"
            className="bn-ak-button bn-ak-secondary bn-button"
            aria-label="Download media"
            title="Download"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              void downloadMediaAsset(rawMediaUrl, mediaName, fallbackMime)
                .then((filename) => onNotice?.(`Downloaded "${filename}".`))
                .catch((error) => onError(error instanceof Error ? error.message : String(error)));
            }}
          >
            <Download size={15} strokeWidth={1.9} />
          </button>
        )}
        <FileDeleteButton key="fileDeleteButton" />
      </FormattingToolbar>
    );
  }

  // Responsive breakpoints: keep the floating pill slim with zero scrollbars;
  // anything that doesn't fit moves automatically under the ⋮ overflow dropdown.
  const showFullInline = availableWidth >= 480;
  const showUnderlineInline = availableWidth >= 360;
  const showAlignInline = availableWidth >= 480 && state.textAlignment !== null;

  const ActiveAlignIcon = ALIGN_OPTIONS.find((item) => item.value === state.textAlignment)?.Icon ?? AlignLeft;
  const hasOverflowInline = !showFullInline || !showUnderlineInline;
  const hasOverflowAlign = !showAlignInline && state.textAlignment !== null;

  return (
    <FormattingToolbar>
      <BlockTypeSelect key="blockTypeSelect" />
      <TableCellMergeButton key="tableCellMergeButton" />

      <span className="bn-toolbar-sep" aria-hidden="true" />

      <BasicTextStyleButton basicTextStyle="bold" key="boldStyleButton" />
      <BasicTextStyleButton basicTextStyle="italic" key="italicStyleButton" />
      {showUnderlineInline && <BasicTextStyleButton basicTextStyle="underline" key="underlineStyleButton" />}
      {showFullInline && <BasicTextStyleButton basicTextStyle="strike" key="strikeStyleButton" />}
      {showFullInline && <BasicTextStyleButton basicTextStyle="code" key="codeStyleButton" />}

      <span className="bn-toolbar-sep" aria-hidden="true" />

      {showAlignInline && (
        <div className="bn-toolbar-dropdown-wrap" ref={alignWrapRef}>
          <button
            type="button"
            className="bn-ak-button bn-ak-secondary bn-button bn-formatting-align-trigger"
            data-test="alignMenu"
            aria-label="Text alignment"
            title="Text alignment"
            aria-haspopup="menu"
            aria-expanded={openMenu === 'align'}
            data-selected={openMenu === 'align' ? 'true' : undefined}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setOpenMenu((current) => (current === 'align' ? null : 'align'))}
          >
            <ActiveAlignIcon size={15} strokeWidth={1.9} />
            <ChevronDown size={11} strokeWidth={2} className="bn-toolbar-chevron" />
          </button>
          {openMenu === 'align' && (
            <div
              className="bn-toolbar-dropdown bn-formatting-align-menu"
              role="menu"
              aria-label="Text alignment"
              onMouseDown={(event) => event.preventDefault()}
            >
              {ALIGN_OPTIONS.map(({ value, label, Icon }) => {
                const active = state.textAlignment === value;
                return (
                  <button
                    key={value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={active}
                    className={`bn-toolbar-dropdown-item${active ? ' is-active' : ''}`}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => applyAlignment(value)}
                  >
                    <Icon size={14} strokeWidth={1.9} />
                    <span>{label}</span>
                    {active && <Check size={13} strokeWidth={2.2} className="bn-toolbar-check" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      <CreateLinkButton key="createLinkButton" />

      <span className="bn-toolbar-sep" aria-hidden="true" />

      <ColorStyleButton key="colorStyleButton" />

      <span className="bn-toolbar-sep" aria-hidden="true" />

      <div className="bn-toolbar-dropdown-wrap" ref={moreWrapRef}>
        <button
          type="button"
          className="bn-ak-button bn-ak-secondary bn-button bn-formatting-more-trigger"
          data-test="formattingMore"
          aria-label="More formatting"
          title="More formatting"
          aria-haspopup="menu"
          aria-expanded={openMenu === 'more'}
          data-selected={openMenu === 'more' ? 'true' : undefined}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setOpenMenu((current) => (current === 'more' ? null : 'more'))}
        >
          <MoreVertical size={15} strokeWidth={1.9} />
        </button>
        {openMenu === 'more' && (
          <div
            className="bn-toolbar-dropdown bn-toolbar-dropdown-end bn-formatting-more-menu"
            role="menu"
            aria-label="More formatting"
            onMouseDown={(event) => event.preventDefault()}
          >
            {hasOverflowInline && (
              <>
                <div className="bn-toolbar-dropdown-label">Format</div>
                {!showUnderlineInline && (
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={state.activeStyles.underline === true}
                    className={`bn-toolbar-dropdown-item${state.activeStyles.underline === true ? ' is-active' : ''}`}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => toggleStyle('underline')}
                  >
                    <Underline size={14} strokeWidth={1.9} />
                    <span>Underline</span>
                    {state.activeStyles.underline === true && <Check size={13} strokeWidth={2.2} className="bn-toolbar-check" />}
                  </button>
                )}
                {!showFullInline && (
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={state.activeStyles.strike === true}
                    className={`bn-toolbar-dropdown-item${state.activeStyles.strike === true ? ' is-active' : ''}`}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => toggleStyle('strike')}
                  >
                    <Strikethrough size={14} strokeWidth={1.9} />
                    <span>Strikethrough</span>
                    {state.activeStyles.strike === true && <Check size={13} strokeWidth={2.2} className="bn-toolbar-check" />}
                  </button>
                )}
                {!showFullInline && (
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={state.activeStyles.code === true}
                    className={`bn-toolbar-dropdown-item${state.activeStyles.code === true ? ' is-active' : ''}`}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => toggleStyle('code')}
                  >
                    <Code size={14} strokeWidth={1.9} />
                    <span>Inline code</span>
                    {state.activeStyles.code === true && <Check size={13} strokeWidth={2.2} className="bn-toolbar-check" />}
                  </button>
                )}
                <div className="bn-toolbar-dropdown-sep" role="separator" />
              </>
            )}

            {hasOverflowAlign && (
              <>
                <div className="bn-toolbar-dropdown-label">Align</div>
                {ALIGN_OPTIONS.map(({ value, label, Icon }) => {
                  const active = state.textAlignment === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      className={`bn-toolbar-dropdown-item${active ? ' is-active' : ''}`}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => applyAlignment(value)}
                    >
                      <Icon size={14} strokeWidth={1.9} />
                      <span>{label}</span>
                      {active && <Check size={13} strokeWidth={2.2} className="bn-toolbar-check" />}
                    </button>
                  );
                })}
                <div className="bn-toolbar-dropdown-sep" role="separator" />
              </>
            )}

            <button
              type="button"
              role="menuitem"
              className="bn-toolbar-dropdown-item"
              disabled={!state.canNest}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => { setOpenMenu(null); editor.focus(); editor.nestBlock(); }}
            >
              <IndentIncrease size={14} strokeWidth={1.9} />
              <span>Indent</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="bn-toolbar-dropdown-item"
              disabled={!state.canUnnest}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => { setOpenMenu(null); editor.focus(); editor.unnestBlock(); }}
            >
              <IndentDecrease size={14} strokeWidth={1.9} />
              <span>Outdent</span>
            </button>

            {inlineComments && (
              <>
                <div className="bn-toolbar-dropdown-sep" role="separator" />
                <button
                  type="button"
                  role="menuitem"
                  className="bn-toolbar-dropdown-item"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => { setOpenMenu(null); onComment(); }}
                >
                  <MessageSquarePlus size={14} strokeWidth={1.9} />
                  <span>Comment</span>
                </button>
              </>
            )}

            <div className="bn-toolbar-dropdown-sep" role="separator" />

            <button
              type="button"
              role="menuitem"
              className="bn-toolbar-dropdown-item"
              disabled={!state.hasAnyStyle}
              onMouseDown={(event) => event.preventDefault()}
              onClick={clearFormatting}
            >
              <Eraser size={14} strokeWidth={1.9} />
              <span>Clear formatting</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="bn-toolbar-dropdown-item"
              disabled={!state.selectedText}
              onMouseDown={(event) => event.preventDefault()}
              onClick={copySelection}
            >
              <Copy size={14} strokeWidth={1.9} />
              <span>Copy text</span>
            </button>
          </div>
        )}
      </div>
    </FormattingToolbar>
  );
}
