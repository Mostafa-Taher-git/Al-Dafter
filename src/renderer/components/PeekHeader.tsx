import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check, ChevronDown, ChevronRight, ChevronUp, ChevronsRight, Copy,
  LayoutTemplate, Link2, Maximize2, MoreHorizontal, Search, SlidersHorizontal,
  Star, Trash2, X,
} from 'lucide-react';
import type { PageRecord } from '../../shared/types.js';
import { normalizeSearch } from '../../shared/content.js';
import { PageIcon } from './PageIcon';
import { WorkspacePopover, WorkspaceTooltip } from './RadixUI';
import { shouldAutoFocusInput, useMobilePlatform } from '../viewport';

export type PeekMode = 'side' | 'center';
export type DatabasePeekDefault = 'side' | 'center' | 'full';

export interface PeekHeaderProps {
  mode: PeekMode;
  pageId: string;
  page: PageRecord | null;
  pages: PageRecord[];
  isNew: boolean;
  nav?: string[];
  isPageLocked?: (pageId: string) => boolean;
  onMenuOpenChange?: (open: boolean) => void;
  onClose: () => void;
  onOpenFullPage: () => void;
  onOpenNewTab: () => void;
  onSwitchMode: (mode: PeekMode) => void;
  onNavigateSibling?: (targetPageId: string) => void;
  onMoveToParent: (parentId: string | null) => Promise<void>;
  onShare: () => void;
  onCopyLink: () => void;
  onToggleFavorite: () => void;
  onDuplicate: () => void;
  onCustomizeLayout: (anchor: { left: number; top: number }) => void;
  onTrash: () => void;
  databaseDefaultPeekMode?: DatabasePeekDefault;
  onChangeDatabaseDefaultPeekMode?: (mode: DatabasePeekDefault) => void;
}

/** Crisp 16x16 vector glyphs matching Notion-grade peek layout icons. */
function PeekModeGlyph({ kind }: { kind: 'side' | 'center' | 'full' | 'tab' }): React.ReactElement {
  if (kind === 'side') {
    return (
      <svg className="peek-mode-glyph" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="2" stroke="currentColor" strokeWidth="1.3" />
        <rect x="8.25" y="3.25" width="5.5" height="9.5" rx="1.2" fill="currentColor" fillOpacity="0.32" />
        <line x1="8.25" y1="3" x2="8.25" y2="13" stroke="currentColor" strokeWidth="1.2" />
      </svg>
    );
  }
  if (kind === 'center') {
    return (
      <svg className="peek-mode-glyph" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="2" stroke="currentColor" strokeWidth="1.3" />
        <rect x="4.5" y="4.75" width="7" height="6.5" rx="1" fill="currentColor" fillOpacity="0.32" stroke="currentColor" strokeWidth="1.1" />
      </svg>
    );
  }
  if (kind === 'full') {
    return (
      <svg className="peek-mode-glyph" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="2" stroke="currentColor" strokeWidth="1.3" />
        <rect x="3.5" y="4.5" width="9" height="7" rx="1" fill="currentColor" fillOpacity="0.28" />
      </svg>
    );
  }
  return (
    <svg className="peek-mode-glyph" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="1.75" y="3" width="12.5" height="10" rx="2" stroke="currentColor" strokeWidth="1.3" />
      <path d="M5.75 3V6H1.75" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

function collectDescendantIds(rootId: string, pages: PageRecord[]): Set<string> {
  const result = new Set<string>([rootId]);
  const childrenByParent = new Map<string, string[]>();
  for (const item of pages) {
    if (!item.parentId) continue;
    const list = childrenByParent.get(item.parentId);
    if (list) list.push(item.id);
    else childrenByParent.set(item.parentId, [item.id]);
  }
  const queue = [rootId];
  while (queue.length > 0) {
    const id = queue.shift()!;
    for (const child of childrenByParent.get(id) ?? []) {
      if (!result.has(child)) {
        result.add(child);
        queue.push(child);
      }
    }
  }
  return result;
}

export function PeekHeader({
  mode,
  pageId,
  page,
  pages,
  isNew,
  nav,
  isPageLocked,
  onMenuOpenChange,
  onClose,
  onOpenFullPage,
  onOpenNewTab,
  onSwitchMode,
  onNavigateSibling,
  onMoveToParent,
  onShare,
  onCopyLink,
  onToggleFavorite,
  onDuplicate,
  onCustomizeLayout,
  onTrash,
  databaseDefaultPeekMode,
  onChangeDatabaseDefaultPeekMode,
}: PeekHeaderProps): React.ReactElement {
  const isMobile = useMobilePlatform();
  const [parentOpen, setParentOpen] = useState(false);
  const [parentQuery, setParentQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [modeOpen, setModeOpen] = useState(false);
  const [defaultSubOpen, setDefaultSubOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const parentSearchRef = useRef<HTMLInputElement>(null);
  const moreBtnRef = useRef<HTMLButtonElement>(null);

  const anyMenuOpen = parentOpen || modeOpen || moreOpen;

  useEffect(() => {
    onMenuOpenChange?.(anyMenuOpen);
  }, [anyMenuOpen, onMenuOpenChange]);

  useEffect(() => () => { onMenuOpenChange?.(false); }, [onMenuOpenChange]);

  useEffect(() => {
    setParentOpen(false);
    setModeOpen(false);
    setDefaultSubOpen(false);
    setMoreOpen(false);
    setParentQuery('');
  }, [pageId, mode]);

  useEffect(() => {
    if (!parentOpen) {
      setParentQuery('');
      setExpandedIds(new Set());
      return;
    }
    if (!shouldAutoFocusInput()) return;
    const frame = window.requestAnimationFrame(() => parentSearchRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [parentOpen]);

  const parentPage = useMemo(
    () => (page?.parentId ? pages.find((item) => item.id === page.parentId) ?? null : null),
    [page?.parentId, pages],
  );

  // Eligible destination pages for "Add to" (zero-leak: excludes locked sections,
  // trashed, hidden, the page itself, and any descendants of the page).
  const { eligiblePages, childrenByParent, topLevelPages } = useMemo(() => {
    const blocked = collectDescendantIds(pageId, pages);
    const eligible = pages.filter((item) => (
      !item.trashedAt
      && !item.hiddenInTree
      && !blocked.has(item.id)
      && !isPageLocked?.(item.id)
    ));
    const eligibleSet = new Set(eligible.map((item) => item.id));
    const byParent = new Map<string | null, PageRecord[]>();
    for (const item of eligible) {
      const key = item.parentId && eligibleSet.has(item.parentId) ? item.parentId : null;
      const bucket = byParent.get(key);
      if (bucket) bucket.push(item);
      else byParent.set(key, [item]);
    }
    for (const bucket of byParent.values()) {
      bucket.sort((a, b) => a.position - b.position || a.title.localeCompare(b.title));
    }
    return {
      eligiblePages: eligible,
      childrenByParent: byParent,
      topLevelPages: byParent.get(null) ?? [],
    };
  }, [isPageLocked, pageId, pages]);

  const filteredMatches = useMemo(() => {
    const needle = normalizeSearch(parentQuery);
    if (!needle) return null;
    return eligiblePages
      .filter((item) => normalizeSearch(item.title || 'Untitled').includes(needle))
      .slice(0, 60);
  }, [eligiblePages, parentQuery]);

  const navIndex = nav ? nav.indexOf(pageId) : -1;
  const hasSiblingNav = Boolean(nav && nav.length > 1 && navIndex >= 0 && onNavigateSibling);
  const prevPageId = hasSiblingNav && nav && navIndex > 0 ? nav[navIndex - 1] ?? null : null;
  const nextPageId = hasSiblingNav && nav && navIndex >= 0 && navIndex < nav.length - 1 ? nav[navIndex + 1] ?? null : null;

  const handleCopy = (): void => {
    onCopyLink();
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  const renderTreeRows = (items: PageRecord[], depth: number): React.ReactNode => items.map((item) => {
    const kids = childrenByParent.get(item.id) ?? [];
    const hasKids = kids.length > 0;
    const isExpanded = expandedIds.has(item.id);
    const isCurrentParent = page?.parentId === item.id;
    return (
      <div key={item.id} className="peek-parent-node">
        <div className={`peek-parent-row${isCurrentParent ? ' is-current' : ''}`} style={{ paddingInlineStart: `${6 + depth * 16}px` }}>
          <button
            type="button"
            className={`peek-parent-caret${hasKids ? '' : ' is-leaf'}${isExpanded ? ' is-open' : ''}`}
            aria-label={hasKids ? (isExpanded ? `Collapse ${item.title || 'Untitled'}` : `Expand ${item.title || 'Untitled'}`) : undefined}
            aria-hidden={hasKids ? undefined : true}
            tabIndex={hasKids ? 0 : -1}
            disabled={!hasKids}
            onClick={(event) => {
              event.stopPropagation();
              if (!hasKids) return;
              setExpandedIds((curr) => {
                const next = new Set(curr);
                if (next.has(item.id)) next.delete(item.id);
                else next.add(item.id);
                return next;
              });
            }}
          >
            <ChevronRight size={13} />
          </button>
          <button
            type="button"
            role="menuitem"
            className="peek-parent-pick"
            onClick={() => {
              setParentOpen(false);
              void onMoveToParent(item.id);
            }}
          >
            <PageIcon name={item.icon} size={15} />
            <span className="peek-parent-title" dir="auto">{item.title || 'Untitled'}</span>
            {isCurrentParent && <Check size={13} className="peek-parent-check" aria-hidden="true" />}
          </button>
        </div>
        {hasKids && isExpanded && renderTreeRows(kids, depth + 1)}
      </div>
    );
  });

  return (
    <header
      className={`peek-header peek-header-${mode}${anyMenuOpen ? ' has-open-menu' : ''}`}
      data-peek-menu-open={anyMenuOpen ? 'true' : undefined}
    >
      <div className="peek-header-left">
        {mode === 'side' && (
          <WorkspaceTooltip label="Close · Esc" side="bottom">
            <button
              type="button"
              className="peek-icon-btn peek-close-btn"
              aria-label="Close peek"
              onClick={onClose}
            >
              <ChevronsRight size={16} aria-hidden="true" />
            </button>
          </WorkspaceTooltip>
        )}

        <WorkspaceTooltip label="Open in full page" side="bottom">
          <button
            type="button"
            className="peek-icon-btn peek-expand-btn"
            aria-label="Open in full page"
            onClick={onOpenFullPage}
          >
            <Maximize2 size={15} aria-hidden="true" />
          </button>
        </WorkspaceTooltip>

        {isNew && (
          <>
            <span className="peek-header-divider" aria-hidden="true" />
            <div className="peek-parent-wrap">
              <WorkspacePopover
                open={parentOpen}
                onOpenChange={(next) => {
                  setParentOpen(next);
                  if (next) { setModeOpen(false); setMoreOpen(false); }
                }}
                className="peek-parent-menu"
                role="dialog"
                ariaLabel="Add page to"
                side="bottom"
                align="start"
                sideOffset={6}
                mobileSheet
                trigger={(
                  <button
                    type="button"
                    className={`peek-parent-trigger${parentOpen ? ' is-active' : ''}`}
                    aria-label="Add to parent page"
                    aria-expanded={parentOpen}
                    aria-haspopup="dialog"
                  >
                    <span className="peek-parent-prefix">Add to</span>
                    <PageIcon name={parentPage?.icon || ''} size={14} />
                    <strong dir="auto">{parentPage?.title || 'Workspace'}</strong>
                    <ChevronDown size={13} aria-hidden="true" />
                  </button>
                )}
              >
                {isMobile && <div className="mobile-sheet-handle" aria-hidden="true" />}
                <div className="peek-parent-search">
                  <Search size={14} aria-hidden="true" />
                  <input
                    ref={parentSearchRef}
                    type="text"
                    value={parentQuery}
                    onChange={(event) => setParentQuery(event.target.value)}
                    placeholder="Search page to add to…"
                    aria-label="Search page to add to"
                    dir="auto"
                  />
                  {parentQuery && (
                    <button
                      type="button"
                      className="peek-parent-clear"
                      aria-label="Clear search"
                      onClick={() => { setParentQuery(''); parentSearchRef.current?.focus(); }}
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
                <div className="peek-parent-section-label">Pages</div>
                <div className="peek-parent-list" role="menu" aria-label="Destination pages">
                  {!filteredMatches && (
                    <button
                      type="button"
                      role="menuitem"
                      className={`peek-parent-root-item${!page?.parentId ? ' is-current' : ''}`}
                      onClick={() => {
                        setParentOpen(false);
                        void onMoveToParent(null);
                      }}
                    >
                      <PageIcon name="" size={15} />
                      <span className="peek-parent-title">Workspace (top level)</span>
                      {!page?.parentId && <Check size={13} className="peek-parent-check" aria-hidden="true" />}
                    </button>
                  )}
                  {filteredMatches ? (
                    filteredMatches.length > 0 ? filteredMatches.map((item) => {
                      const isCurrentParent = page?.parentId === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          role="menuitem"
                          className={`peek-parent-root-item${isCurrentParent ? ' is-current' : ''}`}
                          onClick={() => {
                            setParentOpen(false);
                            void onMoveToParent(item.id);
                          }}
                        >
                          <PageIcon name={item.icon} size={15} />
                          <span className="peek-parent-title" dir="auto">{item.title || 'Untitled'}</span>
                          {isCurrentParent && <Check size={13} className="peek-parent-check" aria-hidden="true" />}
                        </button>
                      );
                    }) : (
                      <div className="peek-parent-empty">No matching pages</div>
                    )
                  ) : (
                    topLevelPages.length > 0
                      ? renderTreeRows(topLevelPages, 0)
                      : <div className="peek-parent-empty">No other pages</div>
                  )}
                </div>
              </WorkspacePopover>
            </div>
          </>
        )}

        <div className="peek-header-hover-tools">
          <span className="peek-header-divider" aria-hidden="true" />
          <WorkspacePopover
            open={modeOpen}
            onOpenChange={(next) => {
              setModeOpen(next);
              if (!next) setDefaultSubOpen(false);
              if (next) { setParentOpen(false); setMoreOpen(false); }
            }}
            className="peek-mode-menu"
            role="menu"
            ariaLabel="Switch peek mode"
            side="bottom"
            align="start"
            sideOffset={6}
            mobileSheet
            trigger={(
              <button
                type="button"
                className={`peek-icon-btn peek-mode-trigger${modeOpen ? ' is-active' : ''}`}
                aria-label="Switch peek mode"
                title="Switch peek mode"
                aria-haspopup="menu"
                aria-expanded={modeOpen}
              >
                <PeekModeGlyph kind={mode} />
              </button>
            )}
          >
            {isMobile && <div className="mobile-sheet-handle" aria-hidden="true" />}
            <button
              type="button"
              role="menuitemradio"
              aria-checked={mode === 'side'}
              className={mode === 'side' ? 'is-active' : undefined}
              onClick={() => { setModeOpen(false); onSwitchMode('side'); }}
            >
              <PeekModeGlyph kind="side" />
              <span>Side peek</span>
              {mode === 'side' && <Check size={14} className="peek-mode-check" aria-hidden="true" />}
            </button>
            <button
              type="button"
              role="menuitemradio"
              aria-checked={mode === 'center'}
              className={mode === 'center' ? 'is-active' : undefined}
              onClick={() => { setModeOpen(false); onSwitchMode('center'); }}
            >
              <PeekModeGlyph kind="center" />
              <span>Center peek</span>
              {mode === 'center' && <Check size={14} className="peek-mode-check" aria-hidden="true" />}
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => { setModeOpen(false); onOpenFullPage(); }}
            >
              <PeekModeGlyph kind="full" />
              <span>Full page</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => { setModeOpen(false); onOpenNewTab(); }}
            >
              <PeekModeGlyph kind="tab" />
              <span>New tab</span>
            </button>
            {onChangeDatabaseDefaultPeekMode && (
              <>
                <div className="menu-separator" />
                <button
                  type="button"
                  role="menuitem"
                  aria-expanded={defaultSubOpen}
                  onClick={() => setDefaultSubOpen((curr) => !curr)}
                >
                  <SlidersHorizontal size={14} aria-hidden="true" />
                  <span>Edit view default</span>
                  <ChevronDown size={13} className={`peek-mode-chevron${defaultSubOpen ? ' is-open' : ''}`} aria-hidden="true" />
                </button>
                {defaultSubOpen && (
                  <div className="peek-default-mode-group" role="group" aria-label="Default view open mode">
                    {(['side', 'center', 'full'] as const).map((choice) => {
                      const active = databaseDefaultPeekMode === choice;
                      const label = choice === 'side' ? 'Side peek' : choice === 'center' ? 'Center peek' : 'Full page';
                      return (
                        <button
                          key={choice}
                          type="button"
                          role="menuitemradio"
                          aria-checked={active}
                          className={`peek-default-mode-item${active ? ' is-active' : ''}`}
                          onClick={() => {
                            onChangeDatabaseDefaultPeekMode(choice);
                            setDefaultSubOpen(false);
                            setModeOpen(false);
                          }}
                        >
                          <PeekModeGlyph kind={choice} />
                          <span>{label}</span>
                          {active && <Check size={13} className="peek-mode-check" aria-hidden="true" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </WorkspacePopover>

          {hasSiblingNav && (
            <>
              <span className="peek-header-divider" aria-hidden="true" />
              <div className="peek-sibling-nav" role="group" aria-label="Navigate database rows">
                <WorkspaceTooltip label="Previous page · Alt+K" side="bottom">
                  <button
                    type="button"
                    className="peek-icon-btn peek-nav-btn"
                    aria-label="Previous page"
                    disabled={!prevPageId}
                    onClick={() => { if (prevPageId) onNavigateSibling?.(prevPageId); }}
                  >
                    <ChevronUp size={16} aria-hidden="true" />
                  </button>
                </WorkspaceTooltip>
                <WorkspaceTooltip label="Next page · Alt+J" side="bottom">
                  <button
                    type="button"
                    className="peek-icon-btn peek-nav-btn"
                    aria-label="Next page"
                    disabled={!nextPageId}
                    onClick={() => { if (nextPageId) onNavigateSibling?.(nextPageId); }}
                  >
                    <ChevronDown size={16} aria-hidden="true" />
                  </button>
                </WorkspaceTooltip>
              </div>
            </>
          )}
        </div>
      </div>

      <span className="peek-header-spacer" />

      <div className="peek-header-right">
        <button
          type="button"
          className="peek-share-btn"
          aria-label="Share"
          onClick={onShare}
        >
          Share
        </button>

        <WorkspaceTooltip label={copied ? 'Link copied' : 'Copy link'} side="bottom">
          <button
            type="button"
            className="peek-icon-btn peek-copy-btn"
            aria-label="Copy local page link"
            onClick={handleCopy}
          >
            {copied ? <Check size={15} aria-hidden="true" /> : <Link2 size={15} aria-hidden="true" />}
          </button>
        </WorkspaceTooltip>

        <WorkspaceTooltip label={page?.favorite ? 'Remove from Favorites' : 'Add to Favorites'} side="bottom">
          <button
            type="button"
            className={`peek-icon-btn${page?.favorite ? ' is-favorite' : ''}`}
            aria-label={page?.favorite ? 'Remove from Favorites' : 'Add to Favorites'}
            onClick={onToggleFavorite}
          >
            <Star size={15} fill={page?.favorite ? 'currentColor' : 'none'} aria-hidden="true" />
          </button>
        </WorkspaceTooltip>

        <div className="peek-more-wrap">
          <WorkspacePopover
            open={moreOpen}
            onOpenChange={(next) => {
              setMoreOpen(next);
              if (next) { setParentOpen(false); setModeOpen(false); }
            }}
            className="peek-more-menu"
            role="menu"
            ariaLabel="More peek page actions"
            side="bottom"
            align="end"
            sideOffset={6}
            mobileSheet
            trigger={(
              <button
                ref={moreBtnRef}
                type="button"
                className={`peek-icon-btn${moreOpen ? ' is-active' : ''}`}
                aria-label="More peek page actions"
                title="More"
                aria-expanded={moreOpen}
                aria-haspopup="menu"
              >
                <MoreHorizontal size={16} aria-hidden="true" />
              </button>
            )}
          >
            {isMobile && <div className="mobile-sheet-handle" aria-hidden="true" />}
            {isMobile && (
              <button type="button" role="menuitem" onClick={() => { setMoreOpen(false); onShare(); }}>
                <Link2 size={14} aria-hidden="true" />
                <span>Share &amp; export</span>
              </button>
            )}
            <button type="button" role="menuitem" onClick={() => { setMoreOpen(false); handleCopy(); }}>
              <Copy size={14} aria-hidden="true" />
              <span>Copy link</span>
            </button>
            <button type="button" role="menuitem" onClick={() => { setMoreOpen(false); onDuplicate(); }}>
              <Copy size={14} aria-hidden="true" />
              <span>Duplicate</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMoreOpen(false);
                const rect = moreBtnRef.current?.getBoundingClientRect();
                onCustomizeLayout(rect ? { left: Math.max(8, rect.right - 300), top: rect.bottom + 6 } : { left: 24, top: 80 });
              }}
            >
              <LayoutTemplate size={14} aria-hidden="true" />
              <span>Customize layout</span>
            </button>
            <div className="menu-separator" />
            <button
              type="button"
              role="menuitem"
              className="danger-menu-item"
              onClick={() => { setMoreOpen(false); onTrash(); }}
            >
              <Trash2 size={14} aria-hidden="true" />
              <span>Move to Trash</span>
            </button>
          </WorkspacePopover>
        </div>

        {mode === 'center' && (
          <WorkspaceTooltip label="Close · Esc" side="bottom">
            <button
              type="button"
              className="peek-icon-btn peek-center-close-btn"
              aria-label="Close peek"
              onClick={onClose}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </WorkspaceTooltip>
        )}
      </div>
    </header>
  );
}
