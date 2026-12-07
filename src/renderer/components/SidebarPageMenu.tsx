import { useRef } from 'react';
import { Copy, FolderOpen, Pencil, Star, Trash2 } from 'lucide-react';
import type { PageRecord } from '../../shared/types.js';
import { NotionPopover, useRovingMenuFocus } from './RadixUI';

interface Props {
  page: PageRecord;
  style: React.CSSProperties;
  onClose: () => void;
  onCopyLink: () => void;
  onFavorite: () => void;
  onDuplicate: () => void;
  onRename: () => void;
  onMove: () => void;
  onTrash: () => void;
}

export function SidebarPageMenu({ page, style, onClose, onCopyLink, onFavorite, onDuplicate, onRename, onMove, onTrash }: Props): React.ReactElement {
  const menuRef = useRef<HTMLDivElement>(null);
  const onKeyDown = useRovingMenuFocus(menuRef);
  const returnFocusRef = useRef<HTMLElement | null>(document.activeElement instanceof HTMLElement ? document.activeElement : null);
  const left = typeof style.left === 'number' ? style.left : 0;
  const top = typeof style.top === 'number' ? style.top : 0;
  const anchor = {
    getBoundingClientRect: () => ({ x: left, y: top, top, left, right: left, bottom: top, width: 0, height: 0, toJSON: () => ({}) }) as DOMRect,
  };

  const run = (action: () => void): void => {
    onClose();
    action();
  };

  return (
    <NotionPopover
      open
      onOpenChange={(open) => { if (!open) onClose(); }}
      anchor={anchor}
      className="sidebar-page-menu"
      role="menu"
      ariaLabel={`${page.title || 'Untitled'} actions`}
      side="right"
      align="start"
      sideOffset={4}
      onCloseAutoFocus={(event) => { event.preventDefault(); returnFocusRef.current?.focus(); }}
      onKeyDown={onKeyDown}
      contentRef={menuRef}
    >
      <button type="button" role="menuitem" onClick={() => run(onFavorite)}><Star size={15} />{page.favorite ? 'Remove from Favorites' : 'Add to Favorites'}</button>
      <button type="button" role="menuitem" onClick={() => run(onCopyLink)}><Copy size={15} />Copy link</button>
      <button type="button" role="menuitem" onClick={() => run(onDuplicate)}><Copy size={15} />Duplicate</button>
      <button type="button" role="menuitem" onClick={() => run(onRename)}><Pencil size={15} />Rename<small>Ctrl Shift R</small></button>
      <button type="button" role="menuitem" onClick={() => run(onMove)}><FolderOpen size={15} />Move to<small>Ctrl Shift P</small></button>
      <button type="button" role="menuitem" className="danger-menu-item" onClick={() => run(onTrash)}><Trash2 size={15} />Move to Trash</button>
    </NotionPopover>
  );
}
