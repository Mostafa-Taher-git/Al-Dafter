import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Copy, FolderOpen, Pencil, Star, Trash2 } from 'lucide-react';
import type { PageRecord } from '../../shared/types.js';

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
  const returnFocusRef = useRef<HTMLElement | null>(document.activeElement instanceof HTMLElement ? document.activeElement : null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => menuRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus());
    const onPointerDown = (event: PointerEvent): void => {
      if (!menuRef.current?.contains(event.target as Node)) onCloseRef.current();
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
        returnFocusRef.current?.focus();
        return;
      }
      const buttons = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
      const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
      let next = current;
      if (event.key === 'ArrowDown') next = (current + 1) % buttons.length;
      else if (event.key === 'ArrowUp') next = (current - 1 + buttons.length) % buttons.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = buttons.length - 1;
      else return;
      event.preventDefault();
      buttons[next]?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const run = (action: () => void): void => {
    onClose();
    action();
  };

  return createPortal(
    <div ref={menuRef} className="sidebar-page-menu" style={style} role="menu" aria-label={`${page.title || 'Untitled'} actions`} aria-orientation="vertical">
      <button type="button" role="menuitem" onClick={() => run(onFavorite)}><Star size={15} />{page.favorite ? 'Remove from Favorites' : 'Add to Favorites'}</button>
      <button type="button" role="menuitem" onClick={() => run(onCopyLink)}><Copy size={15} />Copy link</button>
      <button type="button" role="menuitem" onClick={() => run(onDuplicate)}><Copy size={15} />Duplicate</button>
      <button type="button" role="menuitem" onClick={() => run(onRename)}><Pencil size={15} />Rename<small>Ctrl Shift R</small></button>
      <button type="button" role="menuitem" onClick={() => run(onMove)}><FolderOpen size={15} />Move to<small>Ctrl Shift P</small></button>
      <button type="button" role="menuitem" className="danger-menu-item" onClick={() => run(onTrash)}><Trash2 size={15} />Move to Trash</button>
    </div>,
    document.body,
  );
}
