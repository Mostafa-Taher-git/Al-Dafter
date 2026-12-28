import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight, ChevronDown, ChevronRight, Columns3, Copy, CornerUpRight, FileText,
  Link2, Maximize2, MessageSquare, PanelRightOpen, SlidersHorizontal, Smile, Star, Trash2,
} from 'lucide-react';
import type { DatabaseColumn, DatabaseRowRecord, PageRecord } from '../../../shared/types.js';
import { api } from '../../api';
import { COLUMN_TYPE_ICONS, READ_ONLY_PROPERTY_TYPES, TITLE_COLUMN_ICON } from '../database-shared';
import { IconPicker } from '../IconPicker';
import { NotionMoveToContent } from '../NotionMoveToPopover';
import { NotionPopover } from '../RadixUI';
import { useSubmenuIntent } from '../submenu-intent';
import { useMobilePlatform } from '../../viewport';
import { PropertyIconGlyph } from './PropertyIconPicker';

export interface DatabaseRowMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  anchor: Element | { getBoundingClientRect: () => DOMRect } | null;
  row: DatabaseRowRecord;
  columns: DatabaseColumn[];
  titleColumnId?: string;
  profileName?: string;
  onOpenPeek?: (pageId: string, mode: 'side' | 'center') => void;
  onOpenPage?: (pageId: string) => void;
  onFocusCell?: (rowId: string, columnId: string) => void;
  onUpdateRowIcon: (row: DatabaseRowRecord, icon: string) => Promise<void>;
  onDuplicateRow: (row: DatabaseRowRecord) => Promise<void>;
  onDeleteRow: (rowId: string) => Promise<void>;
  onMoved?: () => Promise<void>;
  onError: (message: string) => void;
}

function rectAnchor(rect: DOMRect): { getBoundingClientRect: () => DOMRect } {
  return { getBoundingClientRect: () => rect };
}

/**
 * 1:1 Notion Table Row Page Menu triggered by clicking the left row `⋮⋮` grip handle.
 * Anchors cleanly to the LEFT of the grip dots (mirrored in RTL, viewport-safe),
 * shares the exact unified Notion menu design + signature blue `>` chevrons,
 * and opens as a bottom sheet on Mobile.
 */
export function DatabaseRowMenu({
  open,
  onOpenChange,
  anchor,
  row,
  columns,
  titleColumnId,
  profileName,
  onOpenPeek,
  onOpenPage,
  onFocusCell,
  onUpdateRowIcon,
  onDuplicateRow,
  onDeleteRow,
  onMoved,
  onError,
}: DatabaseRowMenuProps): React.ReactElement {
  const isMobile = useMobilePlatform();
  const [favorite, setFavorite] = useState(false);
  const [pages, setPages] = useState<PageRecord[]>([]);
  const [iconOpen, setIconOpen] = useState(false);
  const [iconAnchor, setIconAnchor] = useState<HTMLElement | null>(null);

  type FlyoutId = 'editProp' | 'openIn' | 'moveTo';
  const [flyout, setFlyout] = useState<{ id: FlyoutId; rect: DOMRect } | null>(null);
  const [mobileSection, setMobileSection] = useState<FlyoutId | null>(null);
  const flyoutNodesRef = useRef(new Map<string, HTMLDivElement | null>());

  const editableColumns = useMemo(
    () => columns.filter((col) => !READ_ONLY_PROPERTY_TYPES.has(col.type)),
    [columns],
  );

  // Determine left-of-grip placement in LTR (mirrored in RTL) with viewport safety.
  const menuSide = useMemo<'left' | 'right'>(() => {
    if (!anchor) return 'left';
    const rect = anchor.getBoundingClientRect();
    const isRtl = typeof document !== 'undefined' && document.documentElement.dir === 'rtl';
    if (isRtl) {
      return window.innerWidth - rect.right >= 260 ? 'right' : 'left';
    }
    return rect.left >= 256 ? 'left' : 'right';
  }, [anchor, open]);

  useEffect(() => {
    if (!open) {
      setFlyout(null);
      setMobileSection(null);
      setIconOpen(false);
      return;
    }
    if (row.pageId) {
      void api.pages.get(row.pageId)
        .then((detail) => setFavorite(detail.page.favorite))
        .catch(() => setFavorite(false));
    } else {
      setFavorite(false);
    }
  }, [open, row.pageId]);

  const loadPagesForMove = (): void => {
    if (pages.length > 0) return;
    void api.pages.list(false)
      .then((list) => setPages(list))
      .catch(() => setPages([]));
  };

  const flyoutRefCallbacks = useMemo(() => {
    const ids: readonly FlyoutId[] = ['editProp', 'openIn', 'moveTo'];
    return Object.fromEntries(ids.map((id) => [
      id,
      (node: HTMLDivElement | null) => {
        if (node) flyoutNodesRef.current.set(id, node);
        else flyoutNodesRef.current.delete(id);
      },
    ])) as Record<FlyoutId, (node: HTMLDivElement | null) => void>;
  }, []);

  const flyoutIntent = useSubmenuIntent<FlyoutId>({
    activeId: flyout?.id ?? null,
    getSubmenuElement: () => (flyout ? flyoutNodesRef.current.get(flyout.id) ?? null : null),
    onOpen: (id, triggerEl) => {
      if (id === 'moveTo') loadPagesForMove();
      setFlyout((curr) => (curr?.id === id ? curr : { id, rect: triggerEl.getBoundingClientRect() }));
    },
    onClose: () => setFlyout(null),
  });

  const closeAll = (): void => {
    setFlyout(null);
    setMobileSection(null);
    setIconOpen(false);
    onOpenChange(false);
  };

  const toggleFavorite = (): void => {
    if (!row.pageId) return;
    const next = !favorite;
    setFavorite(next);
    closeAll();
    void api.pages.update(row.pageId, { favorite: next })
      .then(() => onMoved?.())
      .catch((error) => onError(error instanceof Error ? error.message : String(error)));
  };

  const moveRowPageTo = (targetPageId: string | null): void => {
    if (!row.pageId) return;
    closeAll();
    void api.pages.move(row.pageId, targetPageId, null)
      .then(() => onMoved?.())
      .catch((error) => onError(error instanceof Error ? error.message : String(error)));
  };

  const copyLink = (): void => {
    closeAll();
    const target = row.pageId ? `#page=${row.pageId}` : `#row=${row.id}`;
    void navigator.clipboard.writeText(`${window.location.href.split('#')[0]}${target}`).catch(() => onError('Could not copy the link.'));
  };

  const excludeIds = useMemo(() => {
    const set = new Set<string>();
    if (row.pageId) set.add(row.pageId);
    return set;
  }, [row.pageId]);

  const triggerSub = (id: FlyoutId, el: HTMLElement): void => {
    if (id === 'moveTo') loadPagesForMove();
    if (isMobile) setMobileSection((curr) => (curr === id ? null : id));
    else flyoutIntent.openImmediately(id, el);
  };

  const renderEditPropList = (): React.ReactElement => (
    <div className="prop-sub-list" role="menu" aria-label="Edit row property">
      {editableColumns.map((col) => (
        <button
          key={col.id}
          type="button"
          role="menuitem"
          className="notion-block-menu-item"
          onClick={() => {
            closeAll();
            onFocusCell?.(row.id, col.id);
          }}
        >
          <span className="notion-block-menu-glyph" aria-hidden="true">
            {PropertyIconGlyph({ icon: col.icon, size: 13 }) ?? (col.id === titleColumnId ? TITLE_COLUMN_ICON : COLUMN_TYPE_ICONS[col.type])}
          </span>
          <span>{col.name}</span>
        </button>
      ))}
    </div>
  );

  const renderOpenInList = (): React.ReactElement => (
    <div className="prop-sub-list" role="menu" aria-label="Open page in">
      {row.pageId && onOpenPeek && (
        <>
          <button
            type="button"
            role="menuitem"
            className="notion-block-menu-item"
            onClick={() => { closeAll(); onOpenPeek(row.pageId!, 'side'); }}
          >
            <span className="notion-block-menu-glyph" aria-hidden="true"><PanelRightOpen size={13} /></span>
            <span>Side peek</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="notion-block-menu-item"
            onClick={() => { closeAll(); onOpenPeek(row.pageId!, 'center'); }}
          >
            <span className="notion-block-menu-glyph" aria-hidden="true"><Columns3 size={13} /></span>
            <span>Center peek</span>
          </button>
        </>
      )}
      {row.pageId && onOpenPage && (
        <button
          type="button"
          role="menuitem"
          className="notion-block-menu-item"
          onClick={() => { closeAll(); onOpenPage(row.pageId!); }}
        >
          <span className="notion-block-menu-glyph" aria-hidden="true"><Maximize2 size={13} /></span>
          <span>Full page</span>
        </button>
      )}
    </div>
  );

  return (
    <>
      <NotionPopover
        open={open}
        onOpenChange={(next) => { if (!next) closeAll(); else onOpenChange(true); }}
        anchor={anchor ?? undefined}
        className="notion-block-menu notion-row-menu"
        role="menu"
        ariaLabel="Row actions"
        side={menuSide}
        align="start"
        sideOffset={6}
        mobileSheet
        onMouseMove={isMobile ? undefined : flyoutIntent.onMenuMouseMove}
        onMouseLeave={isMobile ? undefined : flyoutIntent.onMenuMouseLeave}
        onOpenAutoFocus={(event) => event.preventDefault()}
        onFocusOutside={(event) => {
          if (flyout || iconOpen) event.preventDefault();
        }}
        onPointerDownOutside={(event) => {
          const target = event.target as HTMLElement | null;
          if (iconOpen || target?.closest('.notion-block-flyout, .icon-picker')) event.preventDefault();
        }}
      >
        <div className="notion-block-menu-type">Page</div>

        {row.pageId && (
          <button type="button" role="menuitem" className="notion-block-menu-item" onClick={toggleFavorite}>
            <span className="notion-block-menu-glyph" aria-hidden="true"><Star size={13} /></span>
            <span>{favorite ? 'Remove from Favorites' : 'Add to Favorites'}</span>
          </button>
        )}

        <button
          type="button"
          role="menuitem"
          className="notion-block-menu-item"
          onClick={(event) => {
            setFlyout(null);
            setIconAnchor(event.currentTarget);
            setIconOpen(true);
          }}
        >
          <span className="notion-block-menu-glyph" aria-hidden="true"><Smile size={13} /></span>
          <span>Edit icon</span>
        </button>

        {editableColumns.length > 0 && onFocusCell && (
          <>
            <button
              type="button"
              role="menuitem"
              className="notion-block-menu-item"
              data-submenu-trigger="editProp"
              aria-expanded={isMobile ? mobileSection === 'editProp' : flyout?.id === 'editProp'}
              onMouseEnter={isMobile ? undefined : (event) => flyoutIntent.handleTriggerEnter('editProp', event)}
              onClick={(event) => triggerSub('editProp', event.currentTarget)}
            >
              <span className="notion-block-menu-glyph" aria-hidden="true"><SlidersHorizontal size={13} /></span>
              <span>Edit property</span>
              {isMobile && mobileSection === 'editProp'
                ? <ChevronDown size={13} className="notion-block-menu-chevron" />
                : <ChevronRight size={13} className="notion-block-menu-chevron" />}
            </button>
            {isMobile && mobileSection === 'editProp' && (
              <div className="prop-mobile-inline-sub">{renderEditPropList()}</div>
            )}
          </>
        )}

        {row.pageId && (onOpenPeek || onOpenPage) && (
          <>
            <button
              type="button"
              role="menuitem"
              className="notion-block-menu-item"
              data-submenu-trigger="openIn"
              aria-expanded={isMobile ? mobileSection === 'openIn' : flyout?.id === 'openIn'}
              onMouseEnter={isMobile ? undefined : (event) => flyoutIntent.handleTriggerEnter('openIn', event)}
              onClick={(event) => triggerSub('openIn', event.currentTarget)}
            >
              <span className="notion-block-menu-glyph" aria-hidden="true"><ArrowUpRight size={13} /></span>
              <span>Open in</span>
              {isMobile && mobileSection === 'openIn'
                ? <ChevronDown size={13} className="notion-block-menu-chevron" />
                : <ChevronRight size={13} className="notion-block-menu-chevron" />}
            </button>
            {isMobile && mobileSection === 'openIn' && (
              <div className="prop-mobile-inline-sub">{renderOpenInList()}</div>
            )}
          </>
        )}

        {row.pageId && (onOpenPeek || onOpenPage) && (
          <button
            type="button"
            role="menuitem"
            className="notion-block-menu-item"
            onClick={() => {
              closeAll();
              if (onOpenPeek) onOpenPeek(row.pageId!, 'side');
              else onOpenPage?.(row.pageId!);
            }}
          >
            <span className="notion-block-menu-glyph" aria-hidden="true"><MessageSquare size={13} /></span>
            <span>Comment</span>
          </button>
        )}

        <div className="prop-menu-divider" />

        <button type="button" role="menuitem" className="notion-block-menu-item" onClick={copyLink}>
          <span className="notion-block-menu-glyph" aria-hidden="true"><Link2 size={13} /></span>
          <span>Copy link</span>
        </button>

        <button
          type="button"
          role="menuitem"
          className="notion-block-menu-item"
          onClick={() => { closeAll(); void onDuplicateRow(row); }}
        >
          <span className="notion-block-menu-glyph" aria-hidden="true"><Copy size={13} /></span>
          <span>Duplicate</span>
        </button>

        {row.pageId && (
          <>
            <button
              type="button"
              role="menuitem"
              className="notion-block-menu-item"
              data-submenu-trigger="moveTo"
              aria-expanded={isMobile ? mobileSection === 'moveTo' : flyout?.id === 'moveTo'}
              onMouseEnter={isMobile ? undefined : (event) => flyoutIntent.handleTriggerEnter('moveTo', event)}
              onClick={(event) => triggerSub('moveTo', event.currentTarget)}
            >
              <span className="notion-block-menu-glyph" aria-hidden="true"><CornerUpRight size={13} /></span>
              <span>Move to</span>
              {isMobile && mobileSection === 'moveTo'
                ? <ChevronDown size={13} className="notion-block-menu-chevron" />
                : <ChevronRight size={13} className="notion-block-menu-chevron" />}
            </button>
            {isMobile && mobileSection === 'moveTo' && (
              <div className="prop-mobile-inline-sub">
                <NotionMoveToContent
                  pages={pages}
                  excludeIds={excludeIds}
                  allowRoot
                  placeholder="Move page to..."
                  onSelect={moveRowPageTo}
                />
              </div>
            )}
          </>
        )}

        <button
          type="button"
          role="menuitem"
          className="notion-block-menu-item danger-menu-item is-danger"
          onClick={() => { closeAll(); void onDeleteRow(row.id); }}
        >
          <span className="notion-block-menu-glyph" aria-hidden="true"><Trash2 size={13} /></span>
          <span>Move to Trash</span>
        </button>

        <div className="notion-block-menu-footer">
          <span className="notion-block-menu-footer-label">Last edited</span>
          <span className="notion-block-menu-footer-meta">
            {profileName || 'Local user'} · {new Date(row.updatedAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
          </span>
        </div>
      </NotionPopover>

      {!isMobile && open && (
        <>
          <NotionPopover
            open={flyout?.id === 'editProp'}
            onOpenChange={(next) => { if (!next) setFlyout((curr) => (curr?.id === 'editProp' ? null : curr)); }}
            anchor={flyout?.id === 'editProp' ? rectAnchor(flyout.rect) : null}
            contentRef={flyoutRefCallbacks.editProp}
            className="bn-drag-handle-submenu notion-block-flyout notion-row-flyout"
            role="menu"
            ariaLabel="Edit property"
            side="right"
            align="start"
            onMouseEnter={flyoutIntent.onSubmenuMouseEnter}
            onMouseLeave={flyoutIntent.onSubmenuMouseLeave}
            onOpenAutoFocus={(event) => event.preventDefault()}
            onFocusOutside={(event) => event.preventDefault()}
          >
            {renderEditPropList()}
          </NotionPopover>

          <NotionPopover
            open={flyout?.id === 'openIn'}
            onOpenChange={(next) => { if (!next) setFlyout((curr) => (curr?.id === 'openIn' ? null : curr)); }}
            anchor={flyout?.id === 'openIn' ? rectAnchor(flyout.rect) : null}
            contentRef={flyoutRefCallbacks.openIn}
            className="bn-drag-handle-submenu notion-block-flyout notion-row-flyout"
            role="menu"
            ariaLabel="Open in"
            side="right"
            align="start"
            onMouseEnter={flyoutIntent.onSubmenuMouseEnter}
            onMouseLeave={flyoutIntent.onSubmenuMouseLeave}
            onOpenAutoFocus={(event) => event.preventDefault()}
            onFocusOutside={(event) => event.preventDefault()}
          >
            {renderOpenInList()}
          </NotionPopover>

          <NotionPopover
            open={flyout?.id === 'moveTo'}
            onOpenChange={(next) => { if (!next) setFlyout((curr) => (curr?.id === 'moveTo' ? null : curr)); }}
            anchor={flyout?.id === 'moveTo' ? rectAnchor(flyout.rect) : null}
            contentRef={flyoutRefCallbacks.moveTo}
            className="bn-drag-handle-submenu notion-block-flyout notion-move-submenu"
            role="dialog"
            ariaLabel="Move page to"
            side="right"
            align="start"
            onMouseEnter={flyoutIntent.onSubmenuMouseEnter}
            onMouseLeave={flyoutIntent.onSubmenuMouseLeave}
            onOpenAutoFocus={(event) => event.preventDefault()}
            onFocusOutside={(event) => event.preventDefault()}
          >
            <NotionMoveToContent
              pages={pages}
              excludeIds={excludeIds}
              allowRoot
              placeholder="Move page to..."
              onSelect={moveRowPageTo}
            />
          </NotionPopover>
        </>
      )}

      {open && iconOpen && (
        <IconPicker
          ariaLabel="Choose row icon"
          value={row.icon || ''}
          anchor={iconAnchor ?? undefined}
          onSelect={(icon) => {
            setIconOpen(false);
            closeAll();
            void onUpdateRowIcon(row, icon);
          }}
          onRemove={() => {
            setIconOpen(false);
            closeAll();
            void onUpdateRowIcon(row, '');
          }}
          onClose={() => setIconOpen(false)}
          onError={onError}
        />
      )}
    </>
  );
}
