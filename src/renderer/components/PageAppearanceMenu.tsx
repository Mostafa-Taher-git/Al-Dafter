import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ALargeSmall, ArrowLeftRight, Link2, Lock, MessageSquare } from 'lucide-react';
import type { PageFontStyle, PagePatch, PageRecord } from '../../shared/types.js';

interface Props {
  page: PageRecord;
  style: React.CSSProperties;
  onClose: () => void;
  onChange: (patch: PagePatch) => Promise<void>;
}

const FONTS: Array<{ id: PageFontStyle; label: string; sample: string }> = [
  { id: 'default', label: 'Default', sample: 'Ag' },
  { id: 'serif', label: 'Serif', sample: 'Ag' },
  { id: 'mono', label: 'Mono', sample: 'Ag' },
];

export function PageAppearanceMenu({ page, style, onClose, onChange }: Props): React.ReactElement {
  const menuRef = useRef<HTMLDivElement>(null);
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

  const change = (patch: PagePatch): void => { void onChange(patch); };

  return createPortal(
    <div ref={menuRef} className="page-appearance-menu" style={style} role="dialog" aria-modal="false" aria-label="Appearance and layout">
      <div className="appearance-section-title">Font style</div>
      <div className="font-style-grid" role="group" aria-label="Font style">
        {FONTS.map((font) => (
          <button
            type="button"
            key={font.id}
            className={`font-style-tile font-${font.id} ${page.fontStyle === font.id ? 'is-selected' : ''}`}
            aria-pressed={page.fontStyle === font.id}
            onClick={() => change({ fontStyle: font.id })}
          >
            <span>{font.sample}</span>
            <small>{font.label}</small>
          </button>
        ))}
      </div>
      <div className="appearance-section-title">Appearance</div>
      <button type="button" className="appearance-row" role="switch" aria-checked={page.smallText} onClick={() => change({ smallText: !page.smallText })}>
        <ALargeSmall size={17} /><span>Small text</span><span className={`appearance-switch ${page.smallText ? 'is-on' : ''}`}><span /></span>
      </button>
      <button type="button" className="appearance-row" role="switch" aria-checked={page.fullWidth} onClick={() => change({ fullWidth: !page.fullWidth })}>
        <ArrowLeftRight size={17} /><span>Full width</span><span className={`appearance-switch ${page.fullWidth ? 'is-on' : ''}`}><span /></span>
      </button>
      <button type="button" className="appearance-row" role="switch" aria-checked={page.pageDiscussions} aria-label="Page discussions" onClick={() => change({ pageDiscussions: !page.pageDiscussions })}>
        <MessageSquare size={17} /><span>Page discussions</span><span className={`appearance-switch ${page.pageDiscussions ? 'is-on' : ''}`}><span /></span>
      </button>
      <button type="button" className="appearance-row" role="switch" aria-checked={page.showBacklinks} aria-label="Show backlinks" onClick={() => change({ showBacklinks: !page.showBacklinks })}>
        <Link2 size={17} /><span>Show backlinks</span><span className={`appearance-switch ${page.showBacklinks ? 'is-on' : ''}`}><span /></span>
      </button>
      <button type="button" className="appearance-row" role="switch" aria-checked={page.locked} onClick={() => change({ locked: !page.locked })}>
        <Lock size={17} /><span>Lock page</span><span className={`appearance-switch ${page.locked ? 'is-on' : ''}`}><span /></span>
      </button>
    </div>,
    document.body,
  );
}
