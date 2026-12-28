import { useRef } from 'react';
import { ALargeSmall, ArrowLeftRight, Link2, Lock, MessageSquare } from 'lucide-react';
import type { PageFontStyle, PagePatch, PageRecord } from '../../shared/types.js';
import { WorkspacePopover } from './RadixUI';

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
  const returnFocusRef = useRef<HTMLElement | null>(document.activeElement instanceof HTMLElement ? document.activeElement : null);
  const left = typeof style.left === 'number' ? style.left : 0;
  const top = typeof style.top === 'number' ? style.top : 0;
  const anchor = {
    getBoundingClientRect: () => ({ x: left, y: top, top, left, right: left, bottom: top, width: 0, height: 0, toJSON: () => ({}) }) as DOMRect,
  };

  const change = (patch: PagePatch): void => { void onChange(patch); };

  return (
    <WorkspacePopover
      open
      onOpenChange={(open) => { if (!open) onClose(); }}
      anchor={anchor}
      className="page-appearance-menu"
      role="dialog"
      ariaLabel="Appearance and layout"
      side="bottom"
      align="start"
      sideOffset={0}
      mobileSheet
      onCloseAutoFocus={(event) => { event.preventDefault(); returnFocusRef.current?.focus(); }}
      onFocusOutside={(event) => event.preventDefault()}
    >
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
    </WorkspacePopover>
  );
}
