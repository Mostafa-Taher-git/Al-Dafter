import { Fragment, Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CalendarCheck2, CalendarDays, ChevronDown, ClipboardList, Database as DatabaseIcon, Download, Image, ListChecks, MessageSquare, PenTool, Smile, Upload } from 'lucide-react';
import { api } from '../api';
import type { BlockKind, NewBlockInput, PageRecord } from '../../shared/types.js';
import { defaultPageLayout, normalizePageLayout } from '../../shared/types.js';
import { coverUrl, isCoverGradient, PageIcon } from './PageIcon';
import { IconPicker } from './IconPicker';
import { DatabaseRowProperties } from './database/DatabaseRowProperties';
import { uploadAsset, useAssetUrl } from '../assets';
import { useCoverAlbum } from '../cover-album-context';
import { shouldAutoFocusInput } from '../viewport';
const DatabaseView = lazy(() => import('./DatabaseView').then((mod) => ({ default: mod.DatabaseView })));
import { PageComments } from './PageComments';
import {
  Backlinks, COVER_GALLERY_SECTIONS, COVER_GRADIENTS, COVER_OPTIONS,
  TEMPLATES, databaseDescription, plainText,
} from './page-chrome.js';
import type { EditorProps } from './page-chrome.js';
import { WorkspaceDialog, WorkspacePopover, WorkspaceTooltip } from './RadixUI';
import { FindInPageBar } from './FindInPage.js';
import { BlockNoteWorkspaceEditor } from './editor/BlockNoteWorkspaceEditor.js';
import { parseRichMarkdownToBlocks } from './editor/markdown-paste.js';


interface GetStartedItem { id: string; label: string; icon: React.ReactNode; onSelect: () => void }

/**
 * Notion-style circular get-started actions. The row measures its real
 * container width (ResizeObserver, RTL-safe clientWidth) and moves only the
 * items that do not fit into a circular overflow popover.
 */
function GetStartedBar({ items }: { items: GetStartedItem[] }): React.ReactElement {
  const containerRef = useRef<HTMLDivElement>(null);
  const [visibleCount, setVisibleCount] = useState(items.length);
  const [overflowOpen, setOverflowOpen] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const measure = (): void => {
      const available = container.clientWidth;
      if (available <= 0 && container.offsetParent === null) return;
      const circle = container.querySelector<HTMLElement>('.get-started-circle');
      const size = circle?.getBoundingClientRect().width || 34;
      const gap = Number.parseFloat(getComputedStyle(container).columnGap || '') || 8;
      const fits = (count: number): boolean => {
        const width = count === items.length
          ? count * size + Math.max(0, count - 1) * gap
          : count * size + count * gap + size;
        return width <= available;
      };
      let count = items.length;
      while (count > 0 && !fits(count)) count -= 1;
      setVisibleCount(count);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    window.addEventListener('resize', measure);
    window.addEventListener('orientationchange', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('orientationchange', measure);
    };
  }, [items.length]);

  const visible = items.slice(0, visibleCount);
  const overflow = items.slice(visibleCount);
  return (
    <div className="get-started-icons" ref={containerRef}>
      {visible.map((item) => (
        <WorkspaceTooltip key={item.id} label={item.label} side="top">
          <button type="button" className="get-started-circle" aria-label={item.label} onClick={item.onSelect}>{item.icon}</button>
        </WorkspaceTooltip>
      ))}
      {overflow.length > 0 && (
        <WorkspacePopover
          open={overflowOpen}
          onOpenChange={setOverflowOpen}
          className="get-started-overflow-menu"
          role="menu"
          ariaLabel="More get started options"
          side="top"
          align="center"
          trigger={<button type="button" className="get-started-circle" aria-label="More get started options" aria-expanded={overflowOpen}>•••</button>}
        >
          {overflow.map((item) => (
            <button type="button" role="menuitem" key={item.id} onClick={() => { setOverflowOpen(false); item.onSelect(); }}>
              <span className="get-started-overflow-icon" aria-hidden="true">{item.icon}</span>
              <span>{item.label}</span>
            </button>
          ))}
        </WorkspacePopover>
      )}
    </div>
  );
}

export function Editor({
  detail, pages, databases = [], rowDatabaseId, profileName, database, saving, focusTitle, focusBlockId, onFocused, onDirtyChange,
  onTitleSave, onCoverSave, onInsert, onInsertBatch, onInsertBlocks, onCreateChildPage, onCreateDatabase,
  onSaveBlock, onRecordEdit, onMoveBlock, onDeleteBlock, onDuplicateBlock, commentsRequest, onConsumeCommentsRequest, onCommentCountChange, onOpenPage, onOpenDatabase, onOpenPeek, activePeekPageId, onError, onNotice, onDatabaseChanged,
  onCustomizeLayout, onImport, onPageDrop, onRefreshPages, onDuplicatePage, isPageLocked, onRequireUnlockPage,
}: EditorProps): React.ReactElement {
  const layout = detail.page.layout ?? defaultPageLayout();
  const rawDbLayout = (database?.viewConfig as Record<string, unknown> | undefined)?.layout;
  const databaseLayout = database && database.pageId === detail.page.id
    ? layout
    : (rawDbLayout ? normalizePageLayout(rawDbLayout) : layout);
  const [title, setTitle] = useState(detail.page.title);
  const [icon, setIcon] = useState(detail.page.icon);
  const [iconMenu, setIconMenu] = useState(false);
  const [iconAnchor, setIconAnchor] = useState<HTMLElement | null>(null);
  const [coverMenu, setCoverMenu] = useState(false);
  const [coverAnchor, setCoverAnchor] = useState<HTMLElement | null>(null);
  const [coverUploading, setCoverUploading] = useState(false);
  const [coverTab, setCoverTab] = useState<'gallery' | 'upload' | 'link' | 'album'>('gallery');
  const [albumQuery, setAlbumQuery] = useState('');
  const albumInputRef = useRef<HTMLInputElement>(null);
  const { coverAlbum, addCoverToAlbum } = useCoverAlbum();
  const [coverLink, setCoverLink] = useState('');
  const [repositioning, setRepositioning] = useState(false);
  const [coverPosition, setCoverPosition] = useState(detail.page.coverPosition ?? 'center 50%');
  const coverAssetUrl = useAssetUrl(detail.page.cover);
  const [fullscreenBlock, setFullscreenBlock] = useState<{ url: string; kind: string } | null>(null);
  const [commentsOpen, setCommentsOpen] = useState(false);
  // Explicit user request (topbar 💬 or "Add comment") force-shows the
  // discussions module even when the page has it disabled or hosts an
  // embedded database. Reset when navigating to another page.
  const [commentsForced, setCommentsForced] = useState(false);
  const [panelTab, setPanelTab] = useState<'properties' | 'discussions'>('properties');
  const [pendingCommentAnchor, setPendingCommentAnchor] = useState<{ blockId: string; text: string } | null>(null);
  const [localText, setLocalText] = useState<string | null>(null);
  const [marqueeBox, setMarqueeBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const articleRef = useRef<HTMLElement>(null);
  const blocksRef = useRef<HTMLDivElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);
  const repositionRef = useRef<{ startY: number; startPosition: number; height: number } | null>(null);
  const titleDirtyRef = useRef(false);
  const titleGenerationRef = useRef(0);
  const titleSaveTimerRef = useRef<number | null>(null);
  const titleCommitRef = useRef<(options?: { normalizeInput?: boolean }) => Promise<void>>(async () => undefined);
  const titleSnapshotRef = useRef({ title, icon, pageId: detail.page.id, pageTitle: detail.page.title, onTitleSave, onError });
  const dirtySourcesRef = useRef(new Set<string>());
  const handledCommentTokenRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    setPendingCommentAnchor(null);
    setCommentsOpen(false);
    setCommentsForced(false);
  }, [detail.page.id]);

  useEffect(() => {
    const container = blocksRef.current;
    if (!container) return;
    const update = (): void => setLocalText((container.innerText ?? '').replace(/\u200B/g, '').trim());
    update();
    const observer = new MutationObserver(update);
    observer.observe(container, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [detail.page.id, database?.id]);

  useEffect(() => {
    setIcon(detail.page.icon);
    setCoverPosition(detail.page.coverPosition ?? 'center 50%');
    const titleFocused = document.activeElement === titleRef.current;
    if (!titleDirtyRef.current && !(titleFocused && titleSnapshotRef.current.title.trim() === detail.page.title)) {
      setTitle(detail.page.title);
    }
  }, [detail.page.id, detail.page.title, detail.page.icon, detail.page.coverPosition, detail.page.revision]);

  useEffect(() => {
    if (!focusTitle) return;
    titleRef.current?.focus();
    titleRef.current?.select();
  }, [focusTitle, detail.page.id]);

  // Auto-size the unlocked multi-line page title so long English/Arabic titles
  // wrap cleanly instead of clipping horizontally on mobile or narrow desktop.
  useLayoutEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    const resize = (): void => {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    };
    resize();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [title, detail.page.id, detail.page.locked]);

  useEffect(() => {
    if (!commentsRequest || commentsRequest.pageId !== detail.page.id) return;
    if (handledCommentTokenRef.current === commentsRequest.token) return;
    handledCommentTokenRef.current = commentsRequest.token;
    setCommentsForced(true);
    setCommentsOpen(true);
    const timer = window.setTimeout(() => {
      document.querySelector('.page-comments')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      document.querySelector<HTMLTextAreaElement>('.page-comments-composer textarea')?.focus();
      onConsumeCommentsRequest?.();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [commentsRequest, detail.page.id, onConsumeCommentsRequest]);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const markDirty = useCallback((source: string, dirty: boolean): void => {
    if (!mountedRef.current) return;
    if (dirty) dirtySourcesRef.current.add(source);
    else dirtySourcesRef.current.delete(source);
    onDirtyChange(dirtySourcesRef.current.size > 0);
  }, [onDirtyChange]);

  const markTitleDirty = (dirty: boolean): void => {
    titleDirtyRef.current = dirty;
    markDirty('title', dirty);
  };

  titleSnapshotRef.current = { title, icon, pageId: detail.page.id, pageTitle: detail.page.title, onTitleSave, onError };
  const commitTitle = async (options?: { normalizeInput?: boolean }): Promise<void> => {
    const normalizeInput = options?.normalizeInput !== false;
    if (titleSaveTimerRef.current) {
      window.clearTimeout(titleSaveTimerRef.current);
      titleSaveTimerRef.current = null;
    }
    if (!titleDirtyRef.current) return;
    const snapshot = titleSnapshotRef.current;
    const generation = titleGenerationRef.current;
    const next = snapshot.title.trim() || 'Untitled';
    if (normalizeInput && next !== snapshot.title) setTitle(next);
    if (normalizeInput || snapshot.title === next) {
      titleDirtyRef.current = false;
      markTitleDirty(false);
    }
    if (next === snapshot.pageTitle) return;
    try {
      await snapshot.onTitleSave(next, snapshot.icon);
      if (generation === titleGenerationRef.current && normalizeInput) {
        titleDirtyRef.current = false;
        markTitleDirty(false);
      }
    } catch (error) {
      if (generation === titleGenerationRef.current) {
        titleDirtyRef.current = true;
        markTitleDirty(true);
        snapshot.onError(error instanceof Error ? error.message : String(error));
      }
    }
  };
  titleCommitRef.current = commitTitle;

  useEffect(() => {
    const flushTitle = (): void => { void titleCommitRef.current({ normalizeInput: true }); };
    document.addEventListener('al-dafter:flush-blocks', flushTitle);
    window.addEventListener('pagehide', flushTitle);
    return () => {
      document.removeEventListener('al-dafter:flush-blocks', flushTitle);
      window.removeEventListener('pagehide', flushTitle);
    };
  }, []);

  useEffect(() => () => {
    if (titleSaveTimerRef.current) {
      window.clearTimeout(titleSaveTimerRef.current);
      titleSaveTimerRef.current = null;
    }
    void titleCommitRef.current({ normalizeInput: true });
  }, []);

  const selectIcon = (next: string): void => {
    setIcon(next);
    setIconMenu(false);
    const liveTitle = title.trim() || 'Untitled';
    window.dispatchEvent(new CustomEvent('al-dafter:page-title-live', {
      detail: { pageId: detail.page.id, title: liveTitle, icon: next },
    }));
    void onTitleSave(liveTitle, next).catch((error) => onError(error instanceof Error ? error.message : String(error)));
  };
  const removeIcon = (): void => {
    setIcon('');
    setIconMenu(false);
    const liveTitle = title.trim() || 'Untitled';
    window.dispatchEvent(new CustomEvent('al-dafter:page-title-live', {
      detail: { pageId: detail.page.id, title: liveTitle, icon: '' },
    }));
    void onTitleSave(liveTitle, '').catch((error) => onError(error instanceof Error ? error.message : String(error)));
  };

  // Starter reference pages (`Studue Web`, `Notes & drafts`, `Graphic Design`) seed an
  // intro paragraph that duplicates `databaseDescription(database)`. Only suppress those
  // exact seeded intro blocks — NEVER hide user-authored blocks above/below a database!
  const SEEDED_DB_INTRO_TEXTS = new Set([
    'Click into a course card to view lecture notes, homework, and course details. Use the New button when you need to add new courses to your semester.',
    'Click through the different database tabs to see other views.',
    'Design queue',
    'Current experiments and the weekly routine behind them.',
  ]);
  const sourceBlocks = database
    ? detail.blocks.filter((block, index) => {
      if (index >= 2) return true;
      if (block.kind !== 'paragraph' && !(index === 0 && block.kind === 'heading2')) return true;
      const text = plainText(block.content);
      return !(text && SEEDED_DB_INTRO_TEXTS.has(text));
    })
    : detail.blocks;
  // Customize layout → Subpages: Off hides inline subpage blocks (the sidebar tree remains intact).
  const visibleBlocks = layout.subpages === 'off' ? sourceBlocks.filter((block) => block.kind !== 'page') : sourceBlocks;
  const specialBlocks = visibleBlocks.some((block) => ['whiteboard', 'table', 'image', 'audio', 'embed', 'equation', 'columnList', 'page', 'video', 'file', 'bookmark', 'syncedBlock'].includes(block.kind));
  const blocksBlank = localText === null ? visibleBlocks.every((block) => !plainText(block.content) && !specialBlocks) : !localText && !specialBlocks;
  const isBlank = !database && !detail.page.locked && !detail.page.cover && blocksBlank && !detail.children.length;

  const positionValue = Number.parseInt(coverPosition.match(/(\d+)%/)?.[1] ?? '50', 10);
  const albumNeedle = albumQuery.trim().toLowerCase();
  const savedCovers = albumNeedle
    ? coverAlbum.filter((entry) => entry.name.toLowerCase().includes(albumNeedle) || entry.cover.toLowerCase().includes(albumNeedle))
    : coverAlbum;
  const curatedCovers = albumNeedle
    ? COVER_OPTIONS.filter((cover) => cover.name.toLowerCase().includes(albumNeedle))
    : COVER_OPTIONS;
  const uploadCover = async (file: File): Promise<void> => {
    if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') { onError('Choose a PNG, JPG, GIF, or WebP cover image.'); return; }
    setCoverUploading(true);
    try {
      const reference = await uploadAsset(file, { maxDimension: 1920, mime: 'image/webp', quality: 0.86 });
      await onCoverSave(reference, 'center 50%');
      void addCoverToAlbum({ cover: reference, source: 'upload', name: file.name.replace(/\.[^.]+$/, '') }).catch(() => undefined);
      setCoverMenu(false);
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    } finally {
      setCoverUploading(false);
    }
  };
  const applyCoverLink = (): void => {
    const url = coverLink.trim();
    if (!/^https?:\/\//i.test(url)) { onError('Enter a valid http or https cover image URL.'); return; }
    void onCoverSave(url, 'center 50%')
      .then(() => {
        let host = 'Linked cover';
        try { host = new URL(url).hostname.replace(/^www\./, ''); } catch { /* keep default */ }
        void addCoverToAlbum({ cover: url, source: 'link', name: host }).catch(() => undefined);
        setCoverLink('');
        setCoverMenu(false);
      })
      .catch((error) => onError(error instanceof Error ? error.message : String(error)));
  };
  const startReposition = (event: React.PointerEvent<HTMLDivElement>): void => {
    event.preventDefault();
    const height = event.currentTarget.getBoundingClientRect().height;
    repositionRef.current = { startY: event.clientY, startPosition: positionValue, height };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveReposition = (event: React.PointerEvent<HTMLDivElement>): void => {
    const start = repositionRef.current;
    if (!start) return;
    const next = Math.max(0, Math.min(100, start.startPosition - ((event.clientY - start.startY) / start.height) * 100));
    setCoverPosition(`center ${next.toFixed(2)}%`);
  };
  const finishReposition = (): void => { repositionRef.current = null; };
  const saveReposition = (): void => {
    void onCoverSave(detail.page.cover, coverPosition)
      .then(() => setRepositioning(false))
      .catch((error) => onError(error instanceof Error ? error.message : String(error)));
  };

  const focusComments = (): void => {
    setCommentsForced(true);
    setCommentsOpen(true);
    window.setTimeout(() => {
      document.querySelector('.page-comments')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      document.querySelector<HTMLTextAreaElement>('.page-comments-composer textarea')?.focus();
    }, 0);
  };

  // Help (customize page): ctrl+shift+M adds a comment to the selection.
  useEffect(() => {
    if (!detail.page.pageDiscussions) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!event.ctrlKey || !event.shiftKey || event.key.toLowerCase() !== 'm') return;
      event.preventDefault();
      const selection = window.getSelection();
      const selectedText = selection && !selection.isCollapsed ? selection.toString().replace(/\u200B/g, '').trim() : '';
      let blockId: string | null = null;
      if (selection && selection.rangeCount > 0) {
        const node = selection.getRangeAt(0).startContainer;
        const element = node instanceof Element ? node : node.parentElement;
        const holder = element?.closest<HTMLElement>('[data-block-id], [data-id]');
        blockId = holder?.getAttribute('data-block-id') ?? holder?.getAttribute('data-id') ?? null;
      }
      setPendingCommentAnchor(selectedText && blockId ? { blockId, text: selectedText.slice(0, 500) } : null);
      setCommentsOpen(true);
      window.setTimeout(() => {
        document.querySelector('.page-comments')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        document.querySelector<HTMLTextAreaElement>('.page-comments-composer textarea')?.focus();
      }, 0);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [detail.page.pageDiscussions]);

  useEffect(() => {
    const onFullscreen = (event: Event): void => {
      const value = (event as CustomEvent<{ url?: string; kind?: string }>).detail;
      if (value?.url) setFullscreenBlock({ url: value.url, kind: value.kind ?? 'image' });
    };
    document.addEventListener('al-dafter:fullscreen-block', onFullscreen);
    return () => document.removeEventListener('al-dafter:fullscreen-block', onFullscreen);
  }, []);

  const fullscreenUrl = useAssetUrl(fullscreenBlock ? fullscreenBlock.url : null);

  const coverPicker = coverMenu && coverAnchor ? (
    <WorkspacePopover
      open
      onOpenChange={(open) => { if (!open) setCoverMenu(false); }}
      anchor={coverAnchor}
      className="cover-menu"
      role="dialog"
      ariaLabel="Page cover"
      side="bottom"
      align="end"
      mobileSheet
    >
      <div className="cover-menu-tabs">
        <div className="cover-menu-tab-list" role="tablist" aria-label="Cover source">
          {(['gallery', 'upload', 'link', 'album'] as const).map((tab) => (
            <button key={tab} type="button" role="tab" aria-selected={coverTab === tab} className={coverTab === tab ? 'is-active' : ''} onClick={() => setCoverTab(tab)}>
              {tab === 'gallery' ? 'Gallery' : tab === 'upload' ? 'Upload' : tab === 'link' ? 'Link' : 'Album'}
            </button>
          ))}
        </div>
        <button type="button" className="cover-menu-remove" onClick={() => { void onCoverSave(null, null).then(() => setCoverMenu(false)).catch((error) => onError(error instanceof Error ? error.message : String(error))); }}>Remove</button>
      </div>
      <div className="cover-menu-body">
      {coverTab === 'gallery' && (
        <>
          <div className="cover-gallery-heading">Color &amp; Gradient</div>
          <div className="cover-grid">
            {COVER_GRADIENTS.map((cover) => (
              <button type="button" key={cover.value} onClick={() => { void onCoverSave(cover.value, 'center 50%').then(() => setCoverMenu(false)).catch((error) => onError(error instanceof Error ? error.message : String(error))); }} title={cover.name}>
                <img src={coverUrl(cover.value)} alt={cover.name} loading="lazy" />
              </button>
            ))}
          </div>
          {COVER_GALLERY_SECTIONS.map((section) => (
            <Fragment key={section.title}>
              <div className="cover-gallery-heading">{section.title}</div>
              <div className="cover-grid">
                {section.items.map((cover) => (
                  <button type="button" key={cover.value} onClick={() => { void onCoverSave(cover.value, 'center 50%').then(() => setCoverMenu(false)).catch((error) => onError(error instanceof Error ? error.message : String(error))); }} title={cover.name}>
                    <img src={coverUrl(cover.value)} alt={cover.name} loading="lazy" />
                  </button>
                ))}
              </div>
            </Fragment>
          ))}
        </>
      )}
      {coverTab === 'album' && (
        <>
          <div className="cover-album-search">
            <input value={albumQuery} onChange={(event) => setAlbumQuery(event.target.value)} placeholder="Filter album…" aria-label="Filter album" autoFocus={shouldAutoFocusInput()} />
            <button type="button" className="cover-album-add" onClick={() => albumInputRef.current?.click()}><span aria-hidden="true">+</span>Add cover</button>
          </div>
          <div className="cover-gallery-heading">Saved covers</div>
          {savedCovers.length === 0
            ? <p className="cover-album-empty">Uploaded and linked covers appear here for one-click reuse.</p>
            : (
              <div className="cover-grid cover-album-grid">
                {savedCovers.map((entry) => (
                  <div className="cover-album-item" key={entry.id}>
                    <button type="button" title={entry.name} onClick={() => { void onCoverSave(entry.cover, 'center 50%').then(() => setCoverMenu(false)).catch((error) => onError(error instanceof Error ? error.message : String(error))); }}>
                      <AlbumCover cover={entry.cover} alt={entry.name} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          <div className="cover-gallery-heading">Curated</div>
          <div className="cover-grid">
            {curatedCovers.map((cover) => (
              <button type="button" key={`museum-${cover.value}`} onClick={() => { void onCoverSave(cover.value, 'center 50%').then(() => setCoverMenu(false)).catch((error) => onError(error instanceof Error ? error.message : String(error))); }} title={cover.name}>
                <img src={coverUrl(cover.value)} alt={cover.name} />
              </button>
            ))}
          </div>
          <input ref={albumInputRef} className="visually-hidden" type="file" accept="image/*" tabIndex={-1} aria-label="Upload a cover to the album" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void uploadCover(file); }} />
        </>
      )}
      {coverTab === 'upload' && (
        <button type="button" className="cover-upload" onClick={() => coverInputRef.current?.click()} disabled={coverUploading}><Upload size={22} /><strong>{coverUploading ? 'Uploading…' : 'Upload image'}</strong><span>PNG, JPG, GIF, or WebP · processed locally</span></button>
      )}
      {coverTab === 'link' && (
        <div className="cover-link-form"><input value={coverLink} onChange={(event) => setCoverLink(event.target.value)} placeholder="Paste an image link…" aria-label="Cover image link" dir="ltr" onKeyDown={(event) => { if (event.key === 'Enter') applyCoverLink(); }} /><button type="button" className="primary-button" onClick={applyCoverLink}>Apply</button></div>
      )}
      </div>
      <input ref={coverInputRef} className="visually-hidden" type="file" accept="image/*" tabIndex={-1} aria-label="Upload cover image" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) uploadCover(file); }} />
    </WorkspacePopover>
  ) : null;

  // Place the caret in the BlockNote document and focus its real editable
  // root (the ProseMirror element), not an individual inline-content node:
  // focusing a child does not give the editor a usable selection.
  const focusBlocks = (position: 'start' | 'end'): void => {
    const root = blocksRef.current?.querySelector<HTMLElement>('.bn-editor');
    const inline = blocksRef.current?.querySelectorAll<HTMLElement>('.bn-inline-content');
    const target = position === 'start' ? inline?.[0] : inline?.[inline.length - 1];
    if (root && target) {
      const range = document.createRange();
      range.selectNodeContents(target);
      range.collapse(position === 'end');
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      root.focus();
      return;
    }
    root?.focus();
  };

  const focusEditorAtStart = (): void => {
    if (blocksRef.current?.querySelector('.bn-inline-content')) {
      focusBlocks('start');
      return;
    }
    void onInsert(null, 'paragraph');
  };

  const startCanvasMarquee = (event: PointerEvent | React.PointerEvent<HTMLElement>, hostEl: HTMLElement): void => {
    if (event.button !== 0 || detail.page.locked) return;
    const target = event.target as HTMLElement | null;
    // Ignore events bubbling out of portaled popovers, dialogs, or menus.
    if (!target || !hostEl.contains(target)) return;
    // Never intercept clicks on a native scrollbar track or thumb.
    if (target.scrollHeight > target.clientHeight || target.scrollWidth > target.clientWidth) {
      const rect = target.getBoundingClientRect();
      const scrollbarWidth = target.offsetWidth - target.clientWidth;
      const isRtl = getComputedStyle(target).direction === 'rtl';
      const onVerticalScrollbar = scrollbarWidth > 0 && (isRtl ? event.clientX <= rect.left + scrollbarWidth : event.clientX >= rect.left + target.clientWidth);
      const onHorizontalScrollbar = target.offsetHeight - target.clientHeight > 0 && event.clientY >= rect.top + target.clientHeight;
      if (onVerticalScrollbar || onHorizontalScrollbar) return;
    }
    if (target.closest('button, a, input, textarea, select, label, [contenteditable="true"], [role="dialog"], [role="menu"], [role="listbox"], [data-radix-popper-content-wrapper], .bn-side-menu, .bn-drag-handle-menu, .bn-formatting-toolbar, .bn-suggestion-menu, .editor-header, .page-cover, .database-view, .page-comments, .subpages, .editor-save-indicator, .image-crop-stage, .whiteboard, .text-table-block, .code-block-wrap, .embed-block, .mermaid-block, .html-embed-block, .tabs-block, .equation-block, .callout-block, .toc-block, .breadcrumb-block, .inline-page-wrap, .page-outline-rail, .find-in-page-bar')) return;
    event.preventDefault();

    // Touch devices keep immediate click-to-focus; Desktop/pointer devices support
    // Notion-style rubber-band marquee multi-block selection when dragging > 6px.
    if (event.pointerType === 'touch') {
      if (!database) focusBlocks('end');
      return;
    }
    // Anchor marquee start in scroll-container content coordinates so scrolling down
    // (via mouse wheel or edge auto-scroll) keeps all blocks above the viewport selected.
    const scroller = hostEl.matches('.main-scroll, .peek-content')
      ? hostEl
      : hostEl.closest<HTMLElement>('.main-scroll, .peek-content');
    const getScrollerBox = (): { left: number; top: number; right: number; bottom: number; scrollLeft: number; scrollTop: number } => {
      if (scroller) {
        const r = scroller.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, scrollLeft: scroller.scrollLeft, scrollTop: scroller.scrollTop };
      }
      return { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight, scrollLeft: window.scrollX, scrollTop: window.scrollY };
    };
    const initialBox = getScrollerBox();
    const startContentX = event.clientX - initialBox.left + initialBox.scrollLeft;
    const startContentY = event.clientY - initialBox.top + initialBox.scrollTop;
    let latestClientX = event.clientX;
    let latestClientY = event.clientY;
    const activePageId = detail.page.id;
    let dragging = false;
    let autoScrollRaf = 0;

    const updateMarquee = (): void => {
      const box = getScrollerBox();
      const curContentX = latestClientX - box.left + box.scrollLeft;
      const curContentY = latestClientY - box.top + box.scrollTop;
      const cLeft = Math.min(startContentX, curContentX);
      const cRight = Math.max(startContentX, curContentX);
      const cTop = Math.min(startContentY, curContentY);
      const cBottom = Math.max(startContentY, curContentY);

      // Visual fixed rectangle clipped cleanly to the scroll container's visible bounds.
      const anchorClientX = startContentX - box.scrollLeft + box.left;
      const anchorClientY = startContentY - box.scrollTop + box.top;
      const visLeft = Math.max(box.left, Math.min(anchorClientX, latestClientX));
      const visRight = Math.min(box.right, Math.max(anchorClientX, latestClientX));
      const visTop = Math.max(box.top, Math.min(anchorClientY, latestClientY));
      const visBottom = Math.min(box.bottom, Math.max(anchorClientY, latestClientY));
      setMarqueeBox({
        left: visLeft,
        top: visTop,
        width: Math.max(0, visRight - visLeft),
        height: Math.max(0, visBottom - visTop),
      });

      const container = blocksRef.current;
      const blockIds: string[] = [];
      if (container) {
        for (const el of Array.from(container.querySelectorAll<HTMLElement>('.bn-block-outer[data-id]'))) {
          const r = el.getBoundingClientRect();
          if (r.width <= 0 || r.height <= 0) continue;
          const elLeft = r.left - box.left + box.scrollLeft;
          const elRight = r.right - box.left + box.scrollLeft;
          const elTop = r.top - box.top + box.scrollTop;
          const elBottom = r.bottom - box.top + box.scrollTop;
          if (elRight >= cLeft && elLeft <= cRight && elBottom >= cTop && elTop <= cBottom) {
            const id = el.getAttribute('data-id');
            if (id) blockIds.push(id);
          }
        }
      }
      document.dispatchEvent(new CustomEvent('al-dafter:marquee-select', { detail: { pageId: activePageId, blockIds } }));
    };

    const stopAutoScroll = (): void => {
      if (autoScrollRaf) {
        window.cancelAnimationFrame(autoScrollRaf);
        autoScrollRaf = 0;
      }
    };

    const stepAutoScroll = (): void => {
      autoScrollRaf = 0;
      if (!dragging || !scroller) return;
      const r = scroller.getBoundingClientRect();
      const EDGE = 56;
      const MAX_STEP = 18;
      let delta = 0;
      if (latestClientY > r.bottom - EDGE) {
        const ratio = Math.min(1, (latestClientY - (r.bottom - EDGE)) / EDGE);
        delta = Math.max(2, Math.round(ratio * MAX_STEP));
      } else if (latestClientY < r.top + EDGE) {
        const ratio = Math.min(1, ((r.top + EDGE) - latestClientY) / EDGE);
        delta = -Math.max(2, Math.round(ratio * MAX_STEP));
      }
      if (delta !== 0) {
        const before = scroller.scrollTop;
        scroller.scrollTop = before + delta;
        if (scroller.scrollTop !== before) updateMarquee();
        autoScrollRaf = window.requestAnimationFrame(stepAutoScroll);
      }
    };

    const onMove = (moveEvent: PointerEvent): void => {
      latestClientX = moveEvent.clientX;
      latestClientY = moveEvent.clientY;
      const box = getScrollerBox();
      const curContentX = latestClientX - box.left + box.scrollLeft;
      const curContentY = latestClientY - box.top + box.scrollTop;
      if (!dragging && Math.hypot(curContentX - startContentX, curContentY - startContentY) < 6) return;
      dragging = true;
      updateMarquee();
      if (scroller) {
        const r = scroller.getBoundingClientRect();
        if (latestClientY > r.bottom - 56 || latestClientY < r.top + 56) {
          if (!autoScrollRaf) autoScrollRaf = window.requestAnimationFrame(stepAutoScroll);
        } else {
          stopAutoScroll();
        }
      }
    };

    const onScroll = (): void => {
      if (dragging) updateMarquee();
    };

    const onUp = (): void => {
      stopAutoScroll();
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onUp, true);
      scroller?.removeEventListener('scroll', onScroll);
      setMarqueeBox(null);
      if (!dragging) {
        document.dispatchEvent(new CustomEvent('al-dafter:marquee-select', { detail: { pageId: activePageId, blockIds: [] } }));
        if (!database) focusBlocks('end');
      }
    };

    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onUp, true);
    scroller?.addEventListener('scroll', onScroll, { passive: true });
  };

  const startCanvasMarqueeRef = useRef(startCanvasMarquee);
  startCanvasMarqueeRef.current = startCanvasMarquee;

  // Allow starting marquee selection from the empty side margins of .main-scroll / .peek-content
  // (outside the centered max-width: 1000px .editor-page column on widescreen monitors).
  useEffect(() => {
    const article = articleRef.current;
    const scroller = article?.closest<HTMLElement>('.main-scroll, .peek-content');
    if (!scroller) return;
    const onScrollerPointerDown = (event: PointerEvent): void => {
      if (event.target !== scroller) return;
      startCanvasMarqueeRef.current(event, scroller);
    };
    scroller.addEventListener('pointerdown', onScrollerPointerDown);
    return () => scroller.removeEventListener('pointerdown', onScrollerPointerDown);
  }, [detail.page.id]);

  return (
    <article ref={articleRef} className={`editor-page font-${detail.page.fontStyle} ${detail.page.smallText ? 'small-text' : ''} ${detail.page.fullWidth ? 'full-width' : ''} ${detail.page.locked ? 'is-locked' : ''} ${isBlank ? 'is-blank' : ''} ${detail.page.cover ? 'has-cover' : 'has-no-cover'} ${icon ? 'has-icon' : ''} ${database ? 'has-database' : ''}`} onPointerDown={(event) => startCanvasMarquee(event, event.currentTarget)}>
      <FindInPageBar />
      {marqueeBox && (
        <div
          className="ws-marquee-box"
          aria-hidden="true"
          style={{ left: marqueeBox.left, top: marqueeBox.top, width: marqueeBox.width, height: marqueeBox.height }}
        />
      )}
      {detail.page.cover && layout.showCover && (
        <section className={`page-cover ${repositioning ? 'is-repositioning' : ''}`} aria-label="Page cover">
          <div
            className="page-cover-image"
            style={isCoverGradient(detail.page.cover) ? { backgroundImage: detail.page.cover, backgroundPosition: coverPosition } : { backgroundImage: `url("${coverAssetUrl ?? coverUrl(detail.page.cover)}")`, backgroundPosition: coverPosition }}
            tabIndex={repositioning ? 0 : -1}
            role={repositioning ? 'button' : undefined}
            aria-label={repositioning ? 'Drag image to reposition' : undefined}
            onPointerDown={repositioning ? startReposition : undefined}
            onPointerMove={repositioning ? moveReposition : undefined}
            onPointerUp={repositioning ? finishReposition : undefined}
            onPointerCancel={repositioning ? finishReposition : undefined}
            onKeyDown={repositioning ? (event) => {
              if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                event.preventDefault();
                const next = Math.max(0, Math.min(100, positionValue + (event.key === 'ArrowUp' ? 2 : -2)));
                setCoverPosition(`center ${next}%`);
              }
            } : undefined}
          />
          {!repositioning && !detail.page.locked && (
            <div className="cover-actions">
              <button type="button" onClick={(event) => { setCoverAnchor(event.currentTarget); setCoverMenu((open) => !open); }}>Change</button>
              <button type="button" onClick={() => { setRepositioning(true); setCoverMenu(false); }}>Reposition</button>
              <button type="button" aria-label="Download cover" title="Download cover" onClick={() => {
                const anchor = document.createElement('a');
                anchor.href = coverAssetUrl ?? coverUrl(detail.page.cover!);
                anchor.download = 'al-dafter-cover';
                anchor.click();
              }}><Download size={14} /></button>
            </div>
          )}
          {repositioning && (
            <div className="reposition-control"><span>Drag image to reposition</span><button type="button" className="text-button" onClick={() => { setCoverPosition(detail.page.coverPosition ?? 'center 50%'); setRepositioning(false); }}>Cancel</button><button type="button" className="primary-button" onClick={saveReposition}>Save</button></div>
          )}
          {coverPicker}
        </section>
      )}

      <header className="editor-header">
        <div className="editor-header-inner">
          {!detail.page.cover && layout.showCover && coverPicker}
          <div className={`editor-icon-wrap ${(icon && layout.showIcon) || iconMenu ? '' : 'is-empty'}`}>
            {icon && layout.showIcon && !detail.page.locked && (
              <button type="button" className="page-icon-button" onClick={(event) => { setIconAnchor(event.currentTarget); setIconMenu(true); }} aria-label="Change page icon" title="Change page icon">
                <PageIcon name={icon} size={78} />
              </button>
            )}
            {icon && layout.showIcon && detail.page.locked && <PageIcon name={icon} size={78} />}
            {iconMenu && !detail.page.locked && (
              <IconPicker
                value={icon}
                anchor={iconAnchor}
                onSelect={selectIcon}
                onRemove={removeIcon}
                onClose={() => setIconMenu(false)}
                onError={onError}
              />
            )}
          </div>
          {/* Dedicated flow row above the title — never absolutely positioned over it. */}
          <div className="page-header-actions">
            {!detail.page.locked && (!icon || !layout.showIcon) && <button type="button" className="add-icon-button" onClick={(event) => { setIconAnchor(event.currentTarget); setIconMenu(true); }}><Smile size={15} aria-hidden="true" />Add icon</button>}
            {!detail.page.locked && !detail.page.cover && <button type="button" className="add-cover-button" onClick={(event) => { setCoverAnchor(event.currentTarget); setCoverMenu((open) => !open); }}><Image size={15} aria-hidden="true" />Add cover</button>}
            {detail.page.showBacklinks && layout.backlinks !== 'off' && <Backlinks pageId={detail.page.id} revision={detail.page.revision} mode={layout.backlinks === 'expanded' ? 'expanded' : 'popover'} onOpenPage={onOpenPage} onError={onError} isPageLocked={isPageLocked} />}
            {!database && <button type="button" className="add-comment-button" onClick={focusComments}><MessageSquare size={15} aria-hidden="true" />Add comment</button>}
          </div>
          {detail.page.locked ? (
            <h1 className="editor-title locked-title" dir="auto">{title || 'Untitled'}</h1>
          ) : (
            <textarea
              ref={titleRef} rows={1} className="editor-title" value={title}
              onChange={(event) => {
                const nextTitle = event.target.value.replace(/\r?\n/g, ' ');
                titleGenerationRef.current += 1;
                titleSnapshotRef.current = { ...titleSnapshotRef.current, title: nextTitle };
                setTitle(nextTitle);
                markTitleDirty(true);
                window.dispatchEvent(new CustomEvent('al-dafter:page-title-live', {
                  detail: { pageId: detail.page.id, title: nextTitle.trim() || 'Untitled', icon },
                }));
                if (titleSaveTimerRef.current) window.clearTimeout(titleSaveTimerRef.current);
                titleSaveTimerRef.current = window.setTimeout(() => {
                  titleSaveTimerRef.current = null;
                  void titleCommitRef.current({ normalizeInput: false });
                }, 240);
              }}
              onBlur={() => void commitTitle({ normalizeInput: true })}
              onPaste={(event) => {
                const rawText = event.clipboardData?.getData('text/plain') ?? '';
                if (!rawText || !/\r?\n/.test(rawText)) return;
                const input = event.currentTarget;
                const currentTrimmed = title.trim();
                const allSelected = input.selectionStart === 0 && input.selectionEnd === input.value.length;
                const titleIsEmptyOrDefault = !currentTrimmed || currentTrimmed === 'Untitled' || allSelected;
                if (!titleIsEmptyOrDefault) return;
                event.preventDefault();
                const parsed = parseRichMarkdownToBlocks(rawText, pages);
                let bodyBlocks = parsed.blocks;
                if (parsed.title) {
                  titleGenerationRef.current += 1;
                  titleSnapshotRef.current = { ...titleSnapshotRef.current, title: parsed.title };
                  setTitle(parsed.title);
                  markTitleDirty(true);
                  if (!parsed.hadFrontmatter && bodyBlocks.length > 1 && bodyBlocks[0]?.type === 'heading' && bodyBlocks[0].props?.level === 1) {
                    bodyBlocks = bodyBlocks.slice(1);
                  }
                  void commitTitle();
                }
                if (bodyBlocks.length > 0) {
                  focusBlocks('start');
                  window.setTimeout(() => {
                    document.dispatchEvent(new CustomEvent('al-dafter:paste-blocks', {
                      detail: { pageId: detail.page.id, blocks: bodyBlocks },
                    }));
                  }, 0);
                }
              }}
              onScroll={(event) => { if (event.currentTarget.scrollTop !== 0) event.currentTarget.scrollTop = 0; }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault(); event.currentTarget.blur();
                  focusEditorAtStart();
                }
              }}
              dir="auto" aria-label="Page title" placeholder="New page"
            />
          )}
          {database && layout.showDescription && <p className="editor-description" dir="auto">{databaseDescription(database)}</p>}
          {!database && (rowDatabaseId || detail.page.hiddenInTree) && (
            <DatabaseRowProperties
              pageId={detail.page.id}
              parentPageId={detail.page.parentId}
              hiddenInTree={Boolean(detail.page.hiddenInTree)}
              locked={detail.page.locked}
              profileName={profileName}
              databases={databases}
              preferredDatabaseId={rowDatabaseId}
              onDatabaseChanged={onDatabaseChanged}
              onError={onError}
            />
          )}
        </div>
      </header>

      {(() => {
        // An explicit 💬 / Add comment request always shows the discussions
        // module, even when the page has it off or hosts an embedded database.
        const showDiscussions = commentsForced || (!database && detail.page.pageDiscussions && layout.discussions !== 'off');
        const isDatabaseRowPage = Boolean(!database && (rowDatabaseId || detail.page.hiddenInTree));
        const commentsSection = showDiscussions ? (
          <div className={`comments-section comments-${layout.discussions}`} key="discussions">
            <PageComments
              pageId={detail.page.id}
              profileName={profileName}
              open={commentsOpen}
              alwaysShowPlaceholder={isDatabaseRowPage}
              onRequestOpen={() => setCommentsOpen(true)}
              onError={onError}
              onCountChange={onCommentCountChange}
              pendingAnchor={pendingCommentAnchor}
              onClearPendingAnchor={() => setPendingCommentAnchor(null)}
              onDismiss={() => {
                setCommentsOpen(false);
                setCommentsForced(false);
                setPendingCommentAnchor(null);
                onConsumeCommentsRequest?.();
              }}
            />
          </div>
        ) : null;
        const blocksSection = (!database || visibleBlocks.length > 0) ? (
          <div className="page-blocks" ref={blocksRef}>
            <BlockNoteWorkspaceEditor
              pageId={detail.page.id}
              blocks={visibleBlocks}
              pages={pages}
              locked={detail.page.locked}
              inlineComments={layout.inlineComments}
              focusBlockId={focusBlockId}
              onFocused={onFocused}
              onDirtyChange={(dirty) => markDirty('blocks', dirty)}
              onSaveBlock={onSaveBlock}
              onInsert={onInsert}
              onInsertBatch={onInsertBatch}
              onMoveBlock={onMoveBlock}
              onDeleteBlock={onDeleteBlock}
              onDuplicateBlock={onDuplicateBlock}
              onRecordEdit={onRecordEdit}
              onOpenPage={onOpenPage}
              onRefreshPages={onRefreshPages}
              onDuplicatePage={onDuplicatePage}
              onOpenPeek={onOpenPeek}
              onCreatePage={onCreateChildPage}
              onCreateDatabase={onCreateDatabase}
              onComment={focusComments}
              profileName={profileName}
              onError={onError}
              onNotice={onNotice}
              onPageDrop={onPageDrop}
              isPageLocked={isPageLocked}
              onRequireUnlockPage={onRequireUnlockPage}
            />
          </div>
        ) : null;
        const propertiesSection = database ? (
          <Suspense fallback={<div className="view-loading">Loading database…</div>}>
            <DatabaseView key={database.id} databaseId={database.id} embedded onError={onError} onChanged={onDatabaseChanged} onOpenPage={onOpenPage} onOpenDatabase={onOpenDatabase} onOpenPeek={onOpenPeek} activePeekPageId={activePeekPageId} profileName={profileName} isPageLocked={isPageLocked} onRequireUnlockPage={onRequireUnlockPage}
              layoutConfig={{ mode: databaseLayout.propertiesMode, properties: databaseLayout.properties, propertyIcons: databaseLayout.propertyIcons, templates: databaseLayout.databaseTemplates }}
              onAddBlockBelow={async () => {
                const anchor = detail.blocks[detail.blocks.length - 1]?.id ?? null;
                await onInsert(anchor, 'paragraph');
                // The new block mounts asynchronously (vault -> page refresh -> editor
                // reconcile), so retry focusing the document end until the caret lands.
                for (let attempt = 0; attempt < 50; attempt += 1) {
                  focusBlocks('end');
                  if (blocksRef.current?.contains(document.activeElement)) break;
                  await new Promise((resolve) => window.setTimeout(resolve, 100));
                }
              }}
              onCustomizeLayout={() => onCustomizeLayout?.({ left: window.innerWidth / 2 - 160, top: 120 })} />
          </Suspense>
        ) : null;
        const sectionNodes: Record<'properties' | 'discussions' | 'content', React.ReactNode> = {
          properties: propertiesSection,
          discussions: commentsSection,
          content: blocksSection,
        };
        const panel = layout.panelSections;
        const activePanelTab = commentsForced && panel.includes('discussions') ? 'discussions' : (panel.includes(panelTab) ? panelTab : panel[0]);
        // A forced comment request also re-inserts a discussions section that
        // the stored layout dropped, so 💬 can never silently do nothing.
        const sectionsToRender = [...layout.sections.filter((section) => section !== 'heading')];
        if (showDiscussions && !sectionsToRender.includes('discussions') && !panel.includes('discussions')) sectionsToRender.push('discussions');
        return (
          <>
            {sectionsToRender.map((section) => {
              if (section === 'properties' || section === 'discussions') {
                if (panel.includes(section)) return null;
                return <Fragment key={section}>{sectionNodes[section]}</Fragment>;
              }
              return (
                <div className="editor-body" key={section}>
                  {sectionNodes.content}
                  {isBlank && (
                    <div className="get-started">
                      <span className="get-started-label">Get started with</span>
                      {/* Offline-only: 7 circular icon buttons; overflow is measured, never hidden. */}
                      <GetStartedBar
                        items={[
                          { id: 'database', label: 'Database', icon: <DatabaseIcon size={17} />, onSelect: () => void onCreateDatabase() },
                          { id: 'meeting', label: 'Meeting notes', icon: <CalendarDays size={17} />, onSelect: () => void onInsertBlocks(TEMPLATES.find((template) => template.name === 'Meeting notes')?.blocks ?? []) },
                          { id: 'project', label: 'Project plan', icon: <ListChecks size={17} />, onSelect: () => void onInsertBlocks(TEMPLATES.find((template) => template.name === 'Project plan')?.blocks ?? []) },
                          { id: 'weekly', label: 'Weekly review', icon: <CalendarCheck2 size={17} />, onSelect: () => void onInsertBlocks(TEMPLATES.find((template) => template.name === 'Weekly review')?.blocks ?? []) },
                          { id: 'import', label: 'Import', icon: <Upload size={17} />, onSelect: () => onImport?.() },
                          { id: 'whiteboard', label: 'Whiteboard', icon: <PenTool size={17} />, onSelect: () => void onInsertBlocks([{ kind: 'whiteboard', data: { elements: [] } }]) },
                          { id: 'form', label: 'Form', icon: <ClipboardList size={17} />, onSelect: () => void onInsertBlocks([
                            { kind: 'heading2', content: '<p>Form</p>' },
                            { kind: 'paragraph', content: '<p>Add a short description for your form.</p>' },
                            { kind: 'checklist', content: '<p>Question 1</p>' },
                            { kind: 'checklist', content: '<p>Question 2</p>' },
                          ]) },
                        ]}
                      />
                    </div>
                  )}
                  <span className="editor-save-indicator">{saving ? 'Saving…' : 'Saved locally'}</span>
                </div>
              );
            })}
            {panel.length > 0 && (
              <div className={`editor-panel${layout.structure === 'tabbed' ? ' is-tabbed' : ' is-stacked'}`}>
                {layout.structure === 'tabbed' && (
                  <div className="editor-panel-tablist" role="tablist" aria-label="Page panel">
                    {panel.map((section) => (
                      <button key={section} type="button" role="tab" aria-selected={activePanelTab === section}
                        className={activePanelTab === section ? 'is-active' : ''} onClick={() => setPanelTab(section)}>
                        {section === 'properties' ? 'Properties' : 'Discussions'}
                      </button>
                    ))}
                  </div>
                )}
                {layout.structure === 'tabbed'
                  ? <div className="editor-panel-body" role="tabpanel">{activePanelTab ? sectionNodes[activePanelTab] : null}</div>
                  : panel.map((section) => <Fragment key={section}>{sectionNodes[section]}</Fragment>)}
              </div>
            )}
          </>
        );
      })()}

      {fullscreenBlock && fullscreenUrl && (
        <WorkspaceDialog
          open
          onOpenChange={(open) => { if (!open) setFullscreenBlock(null); }}
          className="image-lightbox"
          overlayClassName="image-lightbox-backdrop"
          ariaLabel="Full-screen preview"
          title="Full-screen preview"
        >
          <div className="image-lightbox-frame">
            {fullscreenBlock.kind === 'embed'
              ? <iframe src={fullscreenUrl} title="Full-screen embed" sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox" referrerPolicy="strict-origin-when-cross-origin" allow="fullscreen; encrypted-media" />
              : <img src={fullscreenUrl} alt="" />}
          </div>
          <button type="button" className="image-lightbox-close" aria-label="Close full-screen" onClick={() => setFullscreenBlock(null)}>✕ Exit</button>
        </WorkspaceDialog>
      )}
    </article>
  );
}

/** Album thumbnail: local assets resolve through the asset store, links load directly. */
function AlbumCover({ cover, alt }: { cover: string; alt: string }): React.ReactElement {
  const isAsset = cover.startsWith('asset:');
  const resolved = useAssetUrl(isAsset ? cover : null);
  const src = isAsset ? resolved : coverUrl(cover);
  if (!src) return <div className="album-thumb-loading" aria-label={alt} />;
  return <img src={src} alt={alt} loading="lazy" />;
}
