import { Search, SquarePen } from 'lucide-react';

/** Floating mobile action bar: Search, Quick switcher, New page. No AI. */
export function MobileBottomBar({
  onSearch, onQuickSwitcher, onNewPage,
}: {
  onSearch: () => void;
  onQuickSwitcher: () => void;
  onNewPage: () => void;
}): React.ReactElement {
  return (
    <div className="mobile-bottom-bar" role="toolbar" aria-label="Mobile quick actions" data-testid="mobile-bottom-bar">
      <button type="button" className="mobile-bottom-circle" aria-label="Search workspace" onClick={onSearch}><Search size={19} /></button>
      <button type="button" className="mobile-bottom-pill" aria-label="Quick switcher" onClick={onQuickSwitcher}>Jump to page…</button>
      <button type="button" className="mobile-bottom-circle" aria-label="New page" onClick={onNewPage}><SquarePen size={19} /></button>
    </div>
  );
}
