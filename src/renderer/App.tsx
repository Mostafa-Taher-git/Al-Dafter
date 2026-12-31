import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import logo from './assets/al-dafter-logo.png';
import { api, waitForPendingMutations } from './api';
import { PeekHeader, type DatabasePeekDefault, type PeekMode } from './components/PeekHeader';
import type {
  AppSettings, BlockKind, BlockMoveOptions, BlockRecord, CalendarEventEntry, DatabaseRecord, DatabaseViewType, NewBlockInput, PageDetail, PagePatch, PageRecord, P2PSyncStatus, SidebarGroup, VaultStatus, InboxItem } from '../shared/types.js';
import { formatMissedElapsed, getDueCalendarAlerts, getMissedCalendarAlerts } from '../shared/calendar.js';
import { syncNativeCalendarNotifications } from './native-notifications';
import { normalizeCalendarEventList } from '../shared/crdt.js';
import { Sidebar, type SidebarTemplate } from './components/Sidebar';
import { Topbar, workspaceTabId, type WorkspaceTabItem } from './components/Topbar';
import { NewTabDialog } from './components/NewTabDialog';
import { MobileTopPills } from './components/mobile/MobileTopPills.js';
import { isMobilePlatform, subscribeImeOpen, useMobilePlatform } from './viewport';
import { Editor } from './components/Editor';
import { CommentsPanel, COMMENTS_CHANGED_EVENT, countOpenComments } from './components/CommentsPanel';
import { SettingsView, type SettingsSectionId } from './components/SettingsView';
import { SectionUnlockDialog } from './components/SectionLockDialogs';
import { dedupeSidebarGroups, getLockedSectionForDatabase, getLockedSectionForPage, isSectionUnlocked } from '../shared/section-lock.js';
import {
  buildQuickNoteArchiveBlocks,
  DEFAULT_HOME_SETTINGS,
  isQuickNoteArchiveDue,
  resolveHomePreferences,
} from '../shared/home-settings.js';

const LibraryView = lazy(() => import('./components/LibraryView').then((mod) => ({ default: mod.LibraryView })));
const LayoutEditor = lazy(() => import('./components/LayoutEditor').then((mod) => ({ default: mod.LayoutEditor })));
const DatabaseView = lazy(() => import('./components/DatabaseView').then((mod) => ({ default: mod.DatabaseView })));
const GraphView = lazy(() => import('./components/GraphView').then((mod) => ({ default: mod.GraphView })));
const MeetingsView = lazy(() => import('./components/MeetingsView').then((mod) => ({ default: mod.MeetingsView })));
import { OperationHistory, type HistoryOperation } from './history';
import type { P2PSyncEngine } from './p2p-sync';
import { PageListView, SearchDialog, ShareDialog, pageToMarkdown } from './components/Overlays';
import { CustomEmojiProvider } from './custom-emoji-context';
import { CoverAlbumProvider } from './cover-album-context';
import { RingtoneProvider } from './ringtone-context';
import { playRingtone, stopRingtone } from './ringtone-audio';
import { CalendarAlertOverlay, type ActiveCalendarAlert } from './components/CalendarAlertOverlay';
import { HomeView } from './components/HomeView';
import { AppBanners } from './components/AppBanners';
import { EditorContextMenu } from './components/EditorContextMenu';
import { DEFAULT_SETTINGS, viewMatchesTab, type NavigationHistory, type SpecialView, type TabKind, type Toast, type View, type WorkspaceTab } from './app-defaults';
import { resolvedTheme, syncSettingsSnapshot } from './settings-snapshot';
import { useWorkspaceZoom } from './hooks/useWorkspaceZoom';
import { isDescendantOf } from './workspace-helpers';
import type { PageDragPayload } from './page-drag';
// BlockNote's own UI stylesheet must load before our theme so the Notion
// overrides in styles.css win the cascade (slash menu, side menu, toolbars).
import '@blocknote/ariakit/style.css';
import './styles.css';
import './mobile.css';

/**
 * A block can be removed by another action (undo, duplicate cleanup, sync)
 * between the editor collecting a change and the save landing. Treat that as
 * "nothing left to save" instead of surfacing a VaultError toast.
 */
function isMissingBlockError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  // Desktop IPC: "Block <id> was not found." Browser/mobile: "Block not found."
  return /block/i.test(message) && /not[_ ]found/i.test(message);
}

export default function App(): React.ReactElement {
  const [loading, setLoading] = useState(true);
  const [pages, setPages] = useState<PageRecord[]>([]);
  const pagesRef = useRef<PageRecord[]>([]);
  pagesRef.current = pages;
  const [trashedPages, setTrashedPages] = useState<PageRecord[]>([]);
  const [databases, setDatabases] = useState<DatabaseRecord[]>([]);
  const databasesRef = useRef<DatabaseRecord[]>([]);
  databasesRef.current = databases;
  const [unlockedSections, setUnlockedSections] = useState<Map<string, number>>(() => new Map());
  const unlockedSectionsRef = useRef<Map<string, number>>(unlockedSections);
  unlockedSectionsRef.current = unlockedSections;
  const [unlockPrompt, setUnlockPrompt] = useState<{ section: SidebarGroup; reason?: string; onUnlocked?: () => void } | null>(null);
  const [detail, setDetail] = useState<PageDetail | null>(null);
  const [view, setView] = useState<View>(null);
  const [peek, setPeek] = useState<{ pageId: string; mode: PeekMode; nav?: string[]; isNew?: boolean; databaseId?: string } | null>(null);
  const [peekDetail, setPeekDetail] = useState<PageDetail | null>(null);
  const [peekWidth, setPeekWidth] = useState(50);
  const [peekMenuOpen, setPeekMenuOpen] = useState(false);
  const [customizeLayoutFor, setCustomizeLayoutFor] = useState<{ pageId: string; anchor: { left: number; top: number } } | null>(null);
  const peekResizeRef = useRef<{ startX: number; startWidth: number } | null>(null);
  const [tabs, setTabs] = useState<WorkspaceTab[]>([{ id: 'home', kind: 'home' }]);
  const closedTabsRef = useRef<WorkspaceTab[]>([]);
  const [navigationHistory, setNavigationHistory] = useState<NavigationHistory>({ entries: [], index: -1 });
  const navigationHistoryRef = useRef<NavigationHistory>({ entries: [], index: -1 });
  const historyNavigationRef = useRef<number | null>(null);
  const historySequenceRef = useRef(0);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const settingsRef = useRef<AppSettings>(DEFAULT_SETTINGS);
  settingsRef.current = settings;
  useEffect(() => {
    document.documentElement.dir = settings.language === 'ar' ? 'rtl' : 'ltr';
  }, [settings.language]);
  useEffect(() => subscribeImeOpen(setImeOpen), []);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSectionId>('general');
  const [activeCalendarAlert, setActiveCalendarAlert] = useState<ActiveCalendarAlert | null>(null);
  const [queuedCalendarAlerts, setQueuedCalendarAlerts] = useState<ActiveCalendarAlert[]>([]);
  const firedCalendarAlertsRef = useRef<Set<string>>(new Set());
  const firedAlertsLoadedRef = useRef(false);
  const snoozedAlertsRef = useRef<Map<string, { event: CalendarEventEntry; occurrenceDate: string; fireAt: number }>>(new Map());
  const [status, setStatus] = useState<VaultStatus | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarInstantToggle, setSidebarInstantToggle] = useState(false);
  const sidebarInstantTimerRef = useRef<number | null>(null);
  const sidebarCollapsedRef = useRef(false);
  sidebarCollapsedRef.current = sidebarCollapsed;
  const sidebarAutoCollapsedForPeekRef = useRef(false);
  const setSidebarCollapsedInstant = useCallback((collapsed: boolean): void => {
    setSidebarInstantToggle(true);
    setSidebarCollapsed(collapsed);
    if (sidebarInstantTimerRef.current) window.clearTimeout(sidebarInstantTimerRef.current);
    sidebarInstantTimerRef.current = window.setTimeout(() => {
      sidebarInstantTimerRef.current = null;
      setSidebarInstantToggle(false);
    }, 180);
  }, []);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const isMobileViewport = useMobilePlatform();
  const [imeOpen, setImeOpen] = useState(false);
  const [sidebarPeekOpen, setSidebarPeekOpen] = useState(false);
  const sidebarPeekOpenTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sidebarPeekCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [newTabOpen, setNewTabOpen] = useState(false);
  const [shareTarget, setShareTarget] = useState<'main' | 'peek' | null>(null);
  const shareOpen = shareTarget !== null;
  const [commentCount, setCommentCount] = useState(0);
  const [discussionsSidebarOpen, setDiscussionsSidebarOpen] = useState(false);
  const [focusDiscussionId, setFocusDiscussionId] = useState<string | null>(null);
  const [commentsRequest, setCommentsRequest] = useState<{ pageId: string; token: number } | null>(null);
  const consumeCommentsRequest = useCallback((): void => setCommentsRequest(null), []);
  const [saving, setSaving] = useState(false);
  const editorDirtyRef = useRef(false);
  const [focusBlockId, setFocusBlockId] = useState<string | null>(null);
  const [focusTitleId, setFocusTitleId] = useState<string | null>(null);
  const [editorEpoch, setEditorEpoch] = useState(0);
  const [peekEpoch, setPeekEpoch] = useState(0);
  const [toast, setToast] = useState<Toast | null>(null);
  const [updateReady, setUpdateReady] = useState<string | null>(null);
  const [p2pStatus, setP2pStatus] = useState<P2PSyncStatus>({ state: 'offline', peers: 0, lastSyncedAt: null, message: null });
  const p2pEngineRef = useRef<P2PSyncEngine | null>(null);
  const changeVersionRef = useRef(-1);
  const workspaceRefreshRef = useRef(false);
  const pageRequestRef = useRef(0);
  const activePageIdRef = useRef<string | null>(null);
  const pageMutationRef = useRef<Promise<void>>(Promise.resolve());
  const settingsMutationRef = useRef<Promise<void>>(Promise.resolve());
  const settingsMutationVersionRef = useRef(0);
  const settingsSaveDepthRef = useRef(0);
  const saveDepthRef = useRef(0);
  const detailRef = useRef<PageDetail | null>(null);
  detailRef.current = detail;
  const peekRef = useRef<{ pageId: string; mode: 'side' | 'center' } | null>(null);
  peekRef.current = peek;
  const peekRequestRef = useRef(0);
  const operationHistoryRef = useRef(new OperationHistory());
  const [historyVersion, setHistoryVersion] = useState(0);
  const [editorHistory, setEditorHistory] = useState({ canUndo: false, canRedo: false });
  const historyApplyingRef = useRef(false);

  useEffect(() => {
    const onHistoryState = (event: Event): void => {
      const detail = (event as CustomEvent<{ canUndo?: boolean; canRedo?: boolean }>).detail;
      if (!detail) return;
      setEditorHistory({ canUndo: Boolean(detail.canUndo), canRedo: Boolean(detail.canRedo) });
    };
    document.addEventListener('al-dafter:editor-history-state', onHistoryState);
    return () => document.removeEventListener('al-dafter:editor-history-state', onHistoryState);
  }, []);

  const showError = useCallback((message: string): void => {
    const cleaned = message
      .replace(/^Error invoking remote method '[^']+':\s*/i, '')
      .replace(/^(VaultError|Error):\s*/i, '')
      .trim();
    setToast({ kind: 'error', text: cleaned || 'Something went wrong.' });
  }, []);
  const showNotice = useCallback((message: string): void => setToast({ kind: 'notice', text: message }), []);

  // The vault caps each blocks:insert IPC call at 200 blocks; chunk larger batches cleanly.
  const insertBlocksBatched = useCallback(async (pageId: string, blocks: NewBlockInput[]): Promise<BlockRecord[]> => {
    const BATCH = 150;
    const inserted: BlockRecord[] = [];
    for (let offset = 0; offset < blocks.length; offset += BATCH) {
      const chunk = blocks.slice(offset, offset + BATCH);
      const created = await api.blocks.insert(pageId, chunk);
      inserted.push(...created);
    }
    return inserted;
  }, []);

  // Detail routing: a peeked page updates `peekDetail`, the open page updates `detail`.
  const applyFreshDetail = useCallback((fresh: PageDetail): void => {
    const pageId = fresh.page.id;
    if (peekRef.current?.pageId === pageId) { setPeekDetail(fresh); return; }
    if (activePageIdRef.current === pageId) setDetail(fresh);
  }, []);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onFlushed = (): void => {
      if (timer) clearTimeout(timer);
      // The synchronous flush can land while the editor is still dirty (more
      // keystrokes queued). Keep retrying until it is idle so the open page
      // detail always refreshes once the save drains.
      let attempts = 0;
      const attempt = (): void => {
        const pageId = activePageIdRef.current;
        if (!pageId) return;
        if (editorDirtyRef.current) {
          attempts += 1;
          if (attempts <= 40) timer = setTimeout(attempt, 250);
          return;
        }
        void api.pages.get(pageId).then((fresh) => { if (!editorDirtyRef.current) applyFreshDetail(fresh); }).catch(() => undefined);
      };
      timer = setTimeout(attempt, 0);
    };
    document.addEventListener('al-dafter:blocks-flushed', onFlushed);
    return () => {
      document.removeEventListener('al-dafter:blocks-flushed', onFlushed);
      if (timer) clearTimeout(timer);
    };
  }, [applyFreshDetail]);

  const applyDetailPatch = useCallback((pageId: string, patch: (current: PageDetail) => PageDetail): void => {
    if (peekRef.current?.pageId === pageId) {
      setPeekDetail((current) => current?.page.id === pageId ? patch(current) : current);
    }
    if (activePageIdRef.current === pageId) {
      setDetail((current) => current?.page.id === pageId ? patch(current) : current);
    }
  }, []);
  const isDetailTargetActive = useCallback((pageId: string): boolean =>
    peekRef.current?.pageId === pageId || activePageIdRef.current === pageId, []);
  useEffect(() => {
    const apply = (status: Awaited<ReturnType<typeof api.updates.status>>): void => {
      if (status.downloaded && status.version) setUpdateReady(status.version);
    };
    const unsubscribe = api.updates.onStatus(apply);
    void api.updates.status().then(apply).catch(() => undefined);
    return unsubscribe;
  }, []);
  useEffect(() => {
    const ready = (event: Event): void => {
      const version = (event as CustomEvent<{ version?: string }>).detail?.version;
      if (version) showNotice(`AL-Dafter ${version} is ready and will load when you leave the app.`);
    };
    window.addEventListener('al-dafter:ota-ready', ready);
    return () => window.removeEventListener('al-dafter:ota-ready', ready);
  }, [showNotice]);
  const changeEditorDirty = useCallback((dirty: boolean): void => {
    editorDirtyRef.current = dirty;
  }, []);

  const beginSave = useCallback((): void => {
    saveDepthRef.current += 1;
    if (saveDepthRef.current === 1) setSaving(true);
  }, []);

  const endSave = useCallback((): void => {
    saveDepthRef.current = Math.max(0, saveDepthRef.current - 1);
    if (saveDepthRef.current === 0) setSaving(false);
  }, []);

  const mutatePage = useCallback((
    pageId: string,
    operation: (current: PageRecord) => Promise<PageRecord>,
  ): Promise<PageRecord> => {
    const run = pageMutationRef.current.then(async () => {
      const current = await api.pages.get(pageId);
      return operation(current.page);
    });
    pageMutationRef.current = run.then(() => undefined, () => undefined);
    return run;
  }, []);

  const refreshPages = useCallback(async (includeTrash = true): Promise<void> => {
    const active = await api.pages.list(false);
    setPages(active);
    // Lightweight refreshes must never clear the Trash list: it is only
    // repopulated by a full refresh (or the Trash view opening).
    if (!includeTrash) return;
    const trash = await api.pages.list(true);
    setTrashedPages(trash.filter((page) => page.trashedAt !== null));
  }, []);

  /** Patch one page in the local list instead of re-fetching 1,600 pages over IPC. */
  const patchPageInList = useCallback((page: PageRecord): void => {
    setPages((current) => {
      const index = current.findIndex((item) => item.id === page.id);
      if (index < 0) return [...current, page];
      if (current[index] === page) return current;
      const next = current.slice();
      next[index] = page;
      return next;
    });
  }, []);

  const refreshDatabases = useCallback(async (): Promise<void> => {
    setDatabases(await api.databases.list());
  }, []);

  const bumpOperationHistory = useCallback((): void => setHistoryVersion((value) => value + 1), []);

  const recordOperation = useCallback((operation: Omit<HistoryOperation, 'time'>): void => {
    if (historyApplyingRef.current) return;
    operationHistoryRef.current.record({ ...operation, time: Date.now() });
    bumpOperationHistory();
  }, [bumpOperationHistory]);

  const refreshActiveDetail = useCallback(async (pageId: string): Promise<void> => {
    if (!isDetailTargetActive(pageId)) return;
    try {
      const fresh = await api.pages.get(pageId);
      applyFreshDetail(fresh);
    } catch {
      // The page may have been closed or trashed by another operation.
    }
  }, [applyFreshDetail, isDetailTargetActive]);

  const restoreBlockSnapshot = useCallback(async (id: string, snapshot: Pick<BlockRecord, 'kind' | 'content' | 'checked' | 'data'>): Promise<void> => {
    let latest: BlockRecord;
    try {
      latest = await api.blocks.get(id);
    } catch (error) {
      if (isMissingBlockError(error)) return;
      throw error;
    }
    await api.blocks.update(id, {
      kind: snapshot.kind,
      content: snapshot.content,
      checked: snapshot.checked,
      data: snapshot.data,
      expectedRevision: latest.revision,
    });
  }, []);

  const recordBlockEdit = useCallback((_id: string, _before: BlockRecord, _after: BlockRecord): void => {
    // Text/block editing undo is owned natively by BlockNote/ProseMirror so Ctrl+Z never
    // runs two competing undo stacks or races on block expectedRevision.
  }, []);

  const undoOperation = useCallback(async (): Promise<void> => {
    if (view?.kind === 'page' && editorHistory.canUndo) {
      document.dispatchEvent(new Event('al-dafter:editor-undo'));
      return;
    }
    if (historyApplyingRef.current) return;
    historyApplyingRef.current = true;
    try {
      const changed = await operationHistoryRef.current.undo();
      if (changed) {
        await refreshPages(false);
        const pageId = activePageIdRef.current;
        if (pageId) await refreshActiveDetail(pageId);
        window.requestAnimationFrame(() => document.dispatchEvent(new Event('al-dafter:history-applied')));
      }
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
    } finally {
      historyApplyingRef.current = false;
      bumpOperationHistory();
    }
  }, [bumpOperationHistory, editorHistory.canUndo, refreshActiveDetail, refreshPages, showError, view?.kind]);

  const redoOperation = useCallback(async (): Promise<void> => {
    if (view?.kind === 'page' && editorHistory.canRedo) {
      document.dispatchEvent(new Event('al-dafter:editor-redo'));
      return;
    }
    if (historyApplyingRef.current) return;
    historyApplyingRef.current = true;
    try {
      const changed = await operationHistoryRef.current.redo();
      if (changed) {
        await refreshPages(false);
        const pageId = activePageIdRef.current;
        if (pageId) await refreshActiveDetail(pageId);
        window.requestAnimationFrame(() => document.dispatchEvent(new Event('al-dafter:history-applied')));
      }
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
    } finally {
      historyApplyingRef.current = false;
      bumpOperationHistory();
    }
  }, [bumpOperationHistory, editorHistory.canRedo, refreshActiveDetail, refreshPages, showError, view?.kind]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey)) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      // BlockNote/ProseMirror natively owns Ctrl+Z / Ctrl+Y inside the editor, and native
      // form inputs own their own undo stack. Never run OperationHistory on top of them.
      if (target?.closest('.blocknote-workspace, [contenteditable="true"], input, textarea, select')) return;
      const key = event.key.toLowerCase();
      if (key === 'z' && !event.shiftKey && operationHistoryRef.current.canUndo) {
        event.preventDefault(); void undoOperation();
      } else if ((key === 'y' || (key === 'z' && event.shiftKey)) && operationHistoryRef.current.canRedo) {
        event.preventDefault(); void redoOperation();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [redoOperation, undoOperation]);

  const pendingSettingsRefreshRef = useRef(false);
  const refreshSettings = useCallback(async (): Promise<boolean> => {
    if (settingsSaveDepthRef.current > 0) {
      pendingSettingsRefreshRef.current = true;
      return false;
    }
    const mutationVersion = settingsMutationVersionRef.current;
    const next = await api.settings.get<AppSettings>('app-settings', DEFAULT_SETTINGS);
    if (mutationVersion !== settingsMutationVersionRef.current) {
      pendingSettingsRefreshRef.current = true;
      return false;
    }
    pendingSettingsRefreshRef.current = false;
    const merged = {
      ...DEFAULT_SETTINGS,
      ...next,
      sidebarGroups: dedupeSidebarGroups(Array.isArray(next.sidebarGroups) ? next.sidebarGroups : DEFAULT_SETTINGS.sidebarGroups),
    };
    settingsRef.current = merged;
    setSettings(merged);
    setSidebarCollapsed(merged.sidebarCollapsed);
    return true;
  }, []);

  const refreshWorkspaceData = useCallback(async (): Promise<void> => {
    await Promise.all([refreshPages(), refreshDatabases(), refreshSettings()]);
  }, [refreshDatabases, refreshPages, refreshSettings]);

  const signalingKey = JSON.stringify(settings.p2pSignalingUrls ?? []);
  const iceKey = JSON.stringify(settings.p2pIceServers ?? []);

  useEffect(() => {
    const roomId = settings.p2pRoomId?.trim() ?? '';
    const encryptionKey = settings.p2pEncryptionKey?.trim() ?? '';
    if (!roomId || !encryptionKey) {
      const offlineStatus: P2PSyncStatus = { state: 'offline', peers: 0, lastSyncedAt: null, message: null };
      setP2pStatus(offlineStatus);
      api.desktop?.reportSyncStatus(offlineStatus);
      return;
    }
    let cancelled = false;
    let engine: P2PSyncEngine | null = null;
    let unsubscribe: (() => void) | null = null;
    let unsubResume: (() => void) | undefined;
    void import('./p2p-sync').then(({ createApiP2PStore, P2PSyncEngine: SyncEngine }) => {
      if (cancelled) return;
      engine = new SyncEngine(createApiP2PStore(api), { allowBackgroundReconnect: Boolean(api.desktop) });
      p2pEngineRef.current = engine;
      unsubscribe = engine.subscribe((next) => {
        setP2pStatus(next);
        api.desktop?.reportSyncStatus(next);
      });
      unsubResume = api.desktop?.onSystemResume(() => engine?.handleSystemResume());
      const signalingUrls = settings.p2pSignalingUrls?.length ? settings.p2pSignalingUrls : undefined;
      const iceServers = settings.p2pIceServers?.length ? settings.p2pIceServers : undefined;
      void engine.configure({ roomId, encryptionKey, signalingUrls, iceServers })
        .catch((error) => showError(error instanceof Error ? error.message : String(error)));
    }).catch((error) => {
      if (!cancelled) showError(error instanceof Error ? error.message : String(error));
    });
    return () => {
      cancelled = true;
      unsubResume?.();
      unsubscribe?.();
      engine?.dispose();
      if (engine && p2pEngineRef.current === engine) p2pEngineRef.current = null;
    };
  }, [iceKey, settings.p2pEncryptionKey, settings.p2pRoomId, showError, signalingKey]);

  useEffect(() => {
    return api.desktop?.onSettingsChanged((patch) => {
      setSettings((current) => {
        const merged = { ...current, ...patch };
        settingsRef.current = merged;
        return merged;
      });
    });
  }, []);

  useEffect(() => {
    const refresh = (): void => {
      void refreshWorkspaceData();
      // Remote CRDT updates already landed in the vault: refresh the open page
      // detail in place so the editor reconciles the document instead of
      // waiting for a page switch or a full editor reload.
      const pageId = activePageIdRef.current;
      if (pageId && !editorDirtyRef.current) void refreshActiveDetail(pageId);
    };
    window.addEventListener('al-dafter:p2p-synced', refresh);
    window.addEventListener('al-dafter:workspace-changed', refresh);
    return () => {
      window.removeEventListener('al-dafter:p2p-synced', refresh);
      window.removeEventListener('al-dafter:workspace-changed', refresh);
    };
  }, [refreshActiveDetail, refreshWorkspaceData]);

  const forceP2PSync = useCallback(async (): Promise<void> => {
    if (!p2pEngineRef.current) return;
    try {
      await p2pEngineRef.current.forceSync();
      showNotice('Full workspace state offered to connected peers.');
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
    }
  }, [showError, showNotice]);

  const reconnectP2P = useCallback((): void => p2pEngineRef.current?.reconnect(), []);

  const closeMobileSidebar = useCallback((): void => setMobileSidebarOpen(false), []);

  useEffect(() => {
    if (view?.kind !== 'page') {
      setCommentCount(0);
      setDiscussionsSidebarOpen(false);
      setFocusDiscussionId(null);
      return;
    }
    const pageId = view.id;
    let cancelled = false;
    const refreshCount = async (): Promise<void> => {
      try {
        const list = await api.comments.list(pageId);
        if (!cancelled) setCommentCount(countOpenComments(list));
      } catch { /* non-fatal */ }
    };
    void refreshCount();
    const onChanged = (event: Event): void => {
      const changedPageId = (event as CustomEvent<{ pageId?: string }>).detail?.pageId;
      if (!changedPageId || changedPageId === pageId) void refreshCount();
    };
    window.addEventListener(COMMENTS_CHANGED_EVENT, onChanged);
    window.addEventListener('al-dafter:p2p-synced', onChanged);
    return () => {
      cancelled = true;
      window.removeEventListener(COMMENTS_CHANGED_EVENT, onChanged);
      window.removeEventListener('al-dafter:p2p-synced', onChanged);
    };
  }, [view]);

  useEffect(() => {
    let frame = 0;
    const handleResize = (): void => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        if (!isMobilePlatform()) setMobileSidebarOpen(false);
        const scroller = document.querySelector<HTMLElement>('.main-scroll');
        if (scroller) scroller.scrollLeft = 0;
      });
    };
    window.addEventListener('resize', handleResize);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  const openSettings = useCallback((section: SettingsSectionId = 'general'): void => {
    setSettingsSection(section);
    setSettingsOpen(true);
    closeMobileSidebar();
  }, [closeMobileSidebar]);

  const closeSettings = useCallback((): void => {
    setSettingsOpen(false);
    window.setTimeout(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      const fallback = document.querySelector<HTMLElement>('.workspace-button, .topbar-sidebar-toggle, .workspace-tab.is-active .workspace-tab-select');
      fallback?.focus();
    }, 0);
  }, []);

  const mainScrollRef = useRef<HTMLDivElement>(null);
  const tabScrollRef = useRef<Map<string, number>>(new Map());
  const activeViewKeyRef = useRef<string>('');
  const isViewReadyRef = useRef<boolean>(false);
  const restoringScrollRef = useRef<boolean>(false);

  const rememberTabScroll = useCallback((key: string, top: number): void => {
    if (!key) return;
    if (tabScrollRef.current.size >= 32 && !tabScrollRef.current.has(key)) {
      const oldest = tabScrollRef.current.keys().next().value;
      if (oldest) tabScrollRef.current.delete(oldest);
    }
    tabScrollRef.current.delete(key);
    tabScrollRef.current.set(key, Math.max(0, Math.round(top)));
  }, []);

  const captureCurrentTabScroll = useCallback((): void => {
    const scroller = mainScrollRef.current;
    if (scroller && isViewReadyRef.current && !restoringScrollRef.current && activeViewKeyRef.current) {
      rememberTabScroll(activeViewKeyRef.current, scroller.scrollTop);
    }
    isViewReadyRef.current = false;
  }, [rememberTabScroll]);

  const addTab = useCallback((kind: TabKind, id: string): void => {
    setTabs((current) => current.some((tab) => tab.kind === kind && tab.id === id) ? current : [...current, { kind, id }]);
  }, []);

  const recordHistory = useCallback((kind: TabKind, id: string, historyToken?: number): void => {
    if (historyToken === undefined) historyNavigationRef.current = null;
    else if (historyNavigationRef.current === historyToken) return;
    const key = `${kind}:${id}`;
    const current = navigationHistoryRef.current;
    if (current.entries[current.index] === key) return;
    const entries = [...current.entries.slice(0, current.index + 1), key].slice(-100);
    const next = { entries, index: entries.length - 1 };
    navigationHistoryRef.current = next;
    setNavigationHistory(next);
  }, []);

  // Recent-page order is tracked locally for other features; the sidebar no
  // longer renders a Recents section (owner ruling). Never record locked pages.
  const noteRecent = useCallback((id: string): void => {
    if (getLockedSectionForPage(id, pagesRef.current, settingsRef.current.sidebarGroups, unlockedSectionsRef.current)) return;
    try {
      const current = JSON.parse(localStorage.getItem('al-dafter-recents') ?? '[]') as string[];
      localStorage.setItem('al-dafter-recents', JSON.stringify([id, ...current.filter((item) => item !== id)].slice(0, 32)));
    } catch { /* local-only best effort */ }
  }, []);

  const requestUnlockSection = useCallback((section: SidebarGroup, onUnlocked?: () => void, reason?: string): void => {
    setUnlockPrompt({ section, reason, onUnlocked });
  }, []);

  const lockSection = useCallback((sectionId: string): void => {
    tabScrollRef.current.clear();
    setUnlockedSections((current) => {
      if (!current.has(sectionId)) return current;
      const next = new Map(current);
      next.delete(sectionId);
      unlockedSectionsRef.current = next;
      return next;
    });
  }, []);

  const handleSectionUnlocked = useCallback((section: SidebarGroup): void => {
    if (!section.passwordLock) return;
    const next = new Map(unlockedSectionsRef.current);
    next.set(section.id, section.passwordLock.updatedAt);
    unlockedSectionsRef.current = next;
    setUnlockedSections(next);
    const pending = unlockPrompt?.onUnlocked;
    setUnlockPrompt(null);
    pending?.();
  }, [unlockPrompt]);

  const isPageLocked = useCallback((pageId: string): boolean => (
    getLockedSectionForPage(pageId, pagesRef.current, settingsRef.current.sidebarGroups, unlockedSectionsRef.current) !== null
  ), []);

  const requireUnlockPage = useCallback((pageId: string, onUnlocked: () => void, reason?: string): boolean => {
    const locked = getLockedSectionForPage(pageId, pagesRef.current, settingsRef.current.sidebarGroups, unlockedSectionsRef.current);
    if (!locked) return false;
    requestUnlockSection(locked, onUnlocked, reason ?? `Enter the password for "${locked.name}" to continue.`);
    return true;
  }, [requestUnlockSection]);

  // Enforce locks immediately whenever sections/passwords change locally or via P2P sync:
  // 1) Prune unlock sessions whose passwordLock.updatedAt changed on another device.
  // 2) Close any currently-open page, database, peek, or tab that now belongs to a locked section.
  useEffect(() => {
    const groups = settings.sidebarGroups;
    let nextUnlocked = unlockedSectionsRef.current;
    let pruned = false;
    for (const [sectionId, stamp] of nextUnlocked.entries()) {
      const group = groups.find((item) => item.id === sectionId);
      if (!group?.passwordLock || group.passwordLock.updatedAt !== stamp) {
        if (!pruned) { nextUnlocked = new Map(nextUnlocked); pruned = true; }
        nextUnlocked.delete(sectionId);
      }
    }
    if (pruned) {
      unlockedSectionsRef.current = nextUnlocked;
      setUnlockedSections(nextUnlocked);
    }

    // Remove any open tabs pointing to locked pages or locked databases so stale
    // titles never linger in the tab strip after locking a section.
    setTabs((current) => {
      const filtered = current.filter((tab) => {
        if (tab.kind === 'page') return !getLockedSectionForPage(tab.id, pages, groups, nextUnlocked);
        if (tab.kind === 'database') {
          const db = databases.find((item) => item.id === tab.id);
          return !getLockedSectionForDatabase(db, pages, groups, nextUnlocked);
        }
        return true;
      });
      if (filtered.length === current.length) return current;
      return filtered.length > 0 ? filtered : [{ id: 'home', kind: 'home' }];
    });

    if (view?.kind === 'page') {
      const locked = getLockedSectionForPage(view.id, pages, groups, nextUnlocked);
      if (locked) {
        pageRequestRef.current += 1;
        activePageIdRef.current = null;
        setDetail(null);
        changeEditorDirty(false);
        setView({ kind: 'home' });
        addTab('home', 'home');
      }
    } else if (view?.kind === 'database') {
      const db = databases.find((item) => item.id === view.id);
      const locked = getLockedSectionForDatabase(db, pages, groups, nextUnlocked);
      if (locked) {
        setView({ kind: 'home' });
        addTab('home', 'home');
      }
    }
    if (peek) {
      const locked = getLockedSectionForPage(peek.pageId, pages, groups, nextUnlocked);
      if (locked) {
        setPeek(null);
        setPeekDetail(null);
        peekRequestRef.current += 1;
      }
    }
  }, [addTab, changeEditorDirty, databases, pages, peek, settings.sidebarGroups, unlockedSections, view]);

  const openPage = useCallback(async (id: string, historyToken?: number): Promise<void> => {
    const lockedSection = getLockedSectionForPage(id, pagesRef.current, settingsRef.current.sidebarGroups, unlockedSectionsRef.current);
    if (lockedSection) {
      requestUnlockSection(
        lockedSection,
        () => { void openPage(id, historyToken); },
        `Enter the password for "${lockedSection.name}" to open this page.`,
      );
      return;
    }
    captureCurrentTabScroll();
    noteRecent(id);
    if (sidebarAutoCollapsedForPeekRef.current) {
      sidebarAutoCollapsedForPeekRef.current = false;
      setSidebarCollapsedInstant(false);
    }
    setPeek(null);
    setPeekDetail(null);
    setPeekMenuOpen(false);
    peekRequestRef.current += 1;
    addTab('page', id);
    const request = ++pageRequestRef.current;
    activePageIdRef.current = id;
    setView({ kind: 'page', id });
    setDetail(null);
    changeEditorDirty(false);
    setFocusTitleId(null);
    closeMobileSidebar();
    try {
      const nextDetail = await api.pages.get(id);
      if (request !== pageRequestRef.current) return;
      setEditorEpoch((value) => value + 1);
      setDetail(nextDetail);
      recordHistory('page', id, historyToken);
    } catch (error) {
      if (request !== pageRequestRef.current) return;
      showError(error instanceof Error ? error.message : String(error));
      activePageIdRef.current = null;
      pageRequestRef.current += 1;
      setDetail(null);
      changeEditorDirty(false);
      setView({ kind: 'home' });
      addTab('home', 'home');
      recordHistory('home', 'home');
      closeMobileSidebar();
    }
  }, [addTab, changeEditorDirty, closeMobileSidebar, recordHistory, requestUnlockSection, setSidebarCollapsedInstant, showError, noteRecent]);

  const openPeek = useCallback(async (
    id: string,
    mode: PeekMode = 'side',
    nav?: string[],
    options?: { isNew?: boolean; databaseId?: string },
  ): Promise<void> => {
    const lockedSection = getLockedSectionForPage(id, pagesRef.current, settingsRef.current.sidebarGroups, unlockedSectionsRef.current);
    if (lockedSection) {
      requestUnlockSection(
        lockedSection,
        () => { void openPeek(id, mode, nav, options); },
        `Enter the password for "${lockedSection.name}" to preview this page.`,
      );
      return;
    }
    // Auto-collapse the desktop left sidebar without a multi-frame width reflow
    // when Side Peek opens so the workspace and preview open crisply at 60fps.
    if (mode === 'side' && !isMobilePlatform() && !sidebarCollapsedRef.current) {
      sidebarAutoCollapsedForPeekRef.current = true;
      setSidebarCollapsedInstant(true);
    }
    setPeek({ pageId: id, mode, nav, isNew: options?.isNew, databaseId: options?.databaseId });
    if (mode === 'side') setPeekWidth(50);
    const request = ++peekRequestRef.current;
    setPeekDetail(null);
    try {
      const nextDetail = await api.pages.get(id);
      if (request !== peekRequestRef.current) return;
      // Bump only `peekEpoch` so opening or navigating Peek never remounts the background editor.
      setPeekEpoch((value) => value + 1);
      setPeekDetail(nextDetail);
    } catch (error) {
      if (request !== peekRequestRef.current) return;
      setPeek(null);
      if (sidebarAutoCollapsedForPeekRef.current) {
        sidebarAutoCollapsedForPeekRef.current = false;
        setSidebarCollapsedInstant(false);
      }
      showError(error instanceof Error ? error.message : String(error));
    }
  }, [requestUnlockSection, setSidebarCollapsedInstant, showError]);

  const closePeek = useCallback((): void => {
    setPeek(null);
    setPeekDetail(null);
    setPeekMenuOpen(false);
    setShareTarget((curr) => (curr === 'peek' ? null : curr));
    peekRequestRef.current += 1;
    if (sidebarAutoCollapsedForPeekRef.current) {
      sidebarAutoCollapsedForPeekRef.current = false;
      setSidebarCollapsedInstant(false);
    }
  }, [setSidebarCollapsedInstant]);

  const switchPeekMode = useCallback((nextMode: PeekMode): void => {
    setPeek((current) => (current ? { ...current, mode: nextMode } : null));
    if (nextMode === 'side') {
      setPeekWidth(50);
      if (!isMobilePlatform() && !sidebarCollapsedRef.current) {
        sidebarAutoCollapsedForPeekRef.current = true;
        setSidebarCollapsedInstant(true);
      }
    } else if (sidebarAutoCollapsedForPeekRef.current) {
      sidebarAutoCollapsedForPeekRef.current = false;
      setSidebarCollapsedInstant(false);
    }
  }, [setSidebarCollapsedInstant]);

  const movePeekPage = async (parentId: string | null): Promise<void> => {
    if (!peek) return;
    try {
      await api.pages.move(peek.pageId, parentId);
      await refreshPages(false);
      setPeekDetail(await api.pages.get(peek.pageId));
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
    }
  };

  const togglePeekFavorite = async (): Promise<void> => {
    if (!peekDetail) return;
    const pageId = peekDetail.page.id;
    try {
      const page = await mutatePage(pageId, (current) => api.pages.update(pageId, {
        favorite: !current.favorite, expectedRevision: current.revision,
      }));
      setPeekDetail((current) => current?.page.id === pageId ? { ...current, page } : current);
      patchPageInList(page);
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
    }
  };

  useEffect(() => {
    if (!peek) return;
    // Nested overlays (popovers, menus, selects, modals) handle their own Escape;
    // yield only when a nested overlay or active drag exists so @dnd-kit's 50ms
    // post-click PointerSensor detach timer cannot swallow Escape on a freshly opened peek.
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      if (document.querySelector('.board-card.is-dragging')) return;
      // Escape belongs to an open peek menu first (state is still true during
      // this event even if Radix has already requested the close).
      if (peekMenuOpen) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('[data-radix-popper-content-wrapper], .is-mobile-sheet')) return;
      const hasNestedOverlay = Boolean(document.querySelector(
        '[role="menu"], [role="listbox"], [role="dialog"]:not(.page-peek), [role="alertdialog"], [data-radix-popper-content-wrapper], .is-mobile-sheet, .mobile-sheet-backdrop, [data-peek-menu-open="true"], .peek-parent-menu, .peek-mode-menu, .peek-more-menu, .layout-editor, .paste-as-menu, .database-search, .bn-suggestion-menu, .ws-slash-menu, .find-in-page-bar',
      ));
      if (hasNestedOverlay) return;
      // ProseMirror calls preventDefault() on Escape merely to blur `.bn-editor`
      // even when no slash menu or popover is open; allow Escape to close Peek cleanly.
      const preventedOnlyByEditor = event.defaultPrevented && Boolean(target?.closest('.bn-editor'));
      if (event.defaultPrevented && !preventedOnlyByEditor) return;
      closePeek();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [closePeek, peek, peekMenuOpen]);

  const openDatabase = useCallback((id: string): void => {
    const database = databasesRef.current.find((item) => item.id === id);
    const lockedSection = getLockedSectionForDatabase(database, pagesRef.current, settingsRef.current.sidebarGroups, unlockedSectionsRef.current);
    if (lockedSection) {
      requestUnlockSection(
        lockedSection,
        () => openDatabase(id),
        `Enter the password for "${lockedSection.name}" to open this database.`,
      );
      return;
    }
    captureCurrentTabScroll();
    setPeek(null);
    setPeekDetail(null);
    peekRequestRef.current += 1;
    addTab('database', id);
    recordHistory('database', id);
    pageRequestRef.current += 1;
    activePageIdRef.current = null;
    setDetail(null);
    changeEditorDirty(false);
    setView({ kind: 'database', id });
    closeMobileSidebar();
  }, [addTab, changeEditorDirty, closeMobileSidebar, recordHistory, requestUnlockSection]);

  const openSpecial = useCallback((kind: SpecialView): void => {
    // Belt and braces: the Trash view always re-reads trashed pages on open.
    if (kind === 'trash') void refreshPages(true);
    captureCurrentTabScroll();
    setPeek(null);
    setPeekDetail(null);
    peekRequestRef.current += 1;
    if (kind !== 'settings') {
      addTab(kind, kind);
      recordHistory(kind, kind);
    }
    pageRequestRef.current += 1;
    activePageIdRef.current = null;
    setDetail(null);
    changeEditorDirty(false);
    setView({ kind });
    closeMobileSidebar();
  }, [addTab, changeEditorDirty, closeMobileSidebar, recordHistory, refreshPages]);

  const goHistory = useCallback(async (direction: -1 | 1): Promise<void> => {
    const current = navigationHistoryRef.current;
    const index = current.index + direction;
    const key = current.entries[index];
    if (index < 0 || index >= current.entries.length || !key) return;
    const separator = key.indexOf(':');
    const kind = key.slice(0, separator) as TabKind;
    const id = key.slice(separator + 1);
    navigationHistoryRef.current = { ...current, index };
    setNavigationHistory(navigationHistoryRef.current);
    const historyToken = ++historySequenceRef.current;
    historyNavigationRef.current = historyToken;
    try {
      if (kind === 'page') await openPage(id, historyToken);
      else if (kind === 'database') openDatabase(id);
      else openSpecial(kind);
    } finally {
      if (historyNavigationRef.current === historyToken) historyNavigationRef.current = null;
    }
  }, [openDatabase, openPage, openSpecial]);

  useEffect(() => {
    const win = window as unknown as { __alDafterHandleBack?: () => boolean };
    const dispatchEscape = (): void => {
      const event = new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true });
      const active = document.activeElement;
      if (active && active !== document.body) active.dispatchEvent(event);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
    };
    win.__alDafterHandleBack = (): boolean => {
      // 1) Close topmost Radix popover / menu / sheet / viewer side drawer before full modals.
      const viewerDrawerClose = document.querySelector<HTMLButtonElement>(
        '.pdf-notes-panel button[aria-label="Close notes panel"], .psd-layers-panel button[aria-label="Close layers panel"], .psd-layers-panel button[aria-label="Close artboards panel"]',
      );
      if (viewerDrawerClose) {
        viewerDrawerClose.click();
        return true;
      }
      const floating = Array.from(document.querySelectorAll<HTMLElement>(
        '[data-radix-popper-content-wrapper], [role="menu"], [role="listbox"], .is-mobile-sheet, .mobile-sheet-backdrop',
      )).find((el) => !el.closest('[aria-hidden="true"], [inert]') && el.getBoundingClientRect().width > 0);
      if (floating) {
        dispatchEscape();
        return true;
      }
      // 1b) Close any nested sub-dialog / alertdialog stacked ABOVE Settings/Search/Peek
      // (e.g. Section lock password dialog, Confirm delete, Move page, Export) before closing its parent overlay.
      const nestedDialogs = Array.from(document.querySelectorAll<HTMLElement>(
        '[role="alertdialog"], .section-lock-dialog, .confirm-dialog, .move-page-dialog, .link-dialog, [role="dialog"]:not(.settings-modal):not(.search-dialog):not(.new-tab-dialog):not(.page-peek)',
      ));
      const topNestedDialog = nestedDialogs.at(-1);
      if (topNestedDialog) {
        const escapeEvent = new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true });
        const focusTarget = topNestedDialog.contains(document.activeElement) ? document.activeElement : topNestedDialog;
        focusTarget?.dispatchEvent(escapeEvent);
        // If Radix DismissableLayer has not attached its Escape listener yet on a freshly mounted nested dialog,
        // fall back to clicking the dialog's own Close button so Back never drops silently.
        if (!escapeEvent.defaultPrevented && topNestedDialog.isConnected) {
          const closeBtn = topNestedDialog.querySelector<HTMLButtonElement>(
            'button[aria-label^="Close"], button[aria-label*="Close" i]',
          );
          if (closeBtn && !closeBtn.disabled) closeBtn.click();
        }
        return true;
      }
      // 2) Close controlled workspace overlays explicitly (guarantees Back closes Search / New Tab / Settings / Peek / Drawer).
      if (searchOpen) { setSearchOpen(false); return true; }
      if (newTabOpen) { setNewTabOpen(false); return true; }
      if (settingsOpen) { closeSettings(); return true; }
      if (peek) { setPeek(null); return true; }
      if (mobileSidebarOpen) { setMobileSidebarOpen(false); return true; }
      // 3) Close any other open dialog / alertdialog (e.g. Move, Confirm, Icon/Cover modal).
      const dialog = document.querySelector('[role="dialog"], [role="alertdialog"], .modal-backdrop, .settings-backdrop');
      if (dialog) {
        dispatchEscape();
        return true;
      }
      // 4) Navigate workspace history only when no overlay is open.
      if (navigationHistoryRef.current.index > 0) {
        void goHistory(-1);
        return true;
      }
      return false;
    };
    return () => { delete win.__alDafterHandleBack; };
  }, [goHistory, mobileSidebarOpen, newTabOpen, peek, searchOpen, settingsOpen]);

  const openWorkspaceTab = useCallback((tab: WorkspaceTab): void => {
    if (tab.kind === 'page') void openPage(tab.id);
    else if (tab.kind === 'database') openDatabase(tab.id);
    else openSpecial(tab.kind);
  }, [openDatabase, openPage, openSpecial]);

  const selectTab = useCallback((key: string): void => {
    const tab = tabs.find((item) => `${item.kind}:${item.id}` === key);
    if (tab) openWorkspaceTab(tab);
  }, [openWorkspaceTab, tabs]);

  const openLandingView = useCallback(async (availablePages?: PageRecord[]): Promise<void> => {
    const list = availablePages ?? pagesRef.current;
    const landingId = settingsRef.current.landingPageId;
    const landing = landingId ? list.find((page) => page.id === landingId && !page.trashedAt) : undefined;
    const landingUnlocked = landing
      && !getLockedSectionForPage(landing.id, list, settingsRef.current.sidebarGroups, unlockedSectionsRef.current)
      ? landing
      : null;
    if (landingUnlocked) {
      await openPage(landingUnlocked.id);
      return;
    }
    openSpecial('home');
  }, [openPage, openSpecial]);

  const navigateAfterRemovingPages = useCallback(async (
    removedIds: ReadonlySet<string>,
    remainingPages: PageRecord[],
  ): Promise<void> => {
    // Close Peek if the peeked page was trashed/deleted.
    if (peekRef.current && !remainingPages.some((p) => p.id === peekRef.current!.pageId)) {
      closePeek();
    }
    // Purge trashed pages from back/forward navigation history.
    const survivingPageIds = new Set(remainingPages.map((p) => p.id));
    const history = navigationHistoryRef.current;
    const nextHistoryEntries = history.entries.filter((entry) => {
      if (!entry.startsWith('page:')) return true;
      return survivingPageIds.has(entry.slice('page:'.length));
    });
    if (nextHistoryEntries.length !== history.entries.length) {
      const currentEntry = history.entries[history.index];
      const nextIndex = currentEntry && nextHistoryEntries.includes(currentEntry)
        ? nextHistoryEntries.indexOf(currentEntry)
        : nextHistoryEntries.length - 1;
      const updatedHistory = { entries: nextHistoryEntries, index: Math.max(-1, nextIndex) };
      navigationHistoryRef.current = updatedHistory;
      setNavigationHistory(updatedHistory);
    }

    const activePageRemoved = view?.kind === 'page' && (removedIds.has(view.id) || !survivingPageIds.has(view.id));
    const activeIndex = tabs.findIndex((tab) => viewMatchesTab(view, tab));
    const survivingTabs = tabs.filter((tab) => tab.kind !== 'page' || survivingPageIds.has(tab.id));

    if (!activePageRemoved) return;

    pageRequestRef.current += 1;
    activePageIdRef.current = null;
    setDetail(null);
    setView(null);
    changeEditorDirty(false);

    if (survivingTabs.length > 0) {
      // Switch to the immediately preceding open tab (or the next tab if the deleted tab was first),
      // never opening an unrelated page the user never had open.
      const targetIndex = activeIndex > 0 ? Math.min(activeIndex - 1, survivingTabs.length - 1) : 0;
      const targetTab = survivingTabs[targetIndex]!;
      setTabs(survivingTabs);
      openWorkspaceTab(targetTab);
      return;
    }

    setTabs([]);
    await openLandingView(remainingPages);
  }, [changeEditorDirty, closePeek, openLandingView, openWorkspaceTab, tabs, view]);

  const closeTab = useCallback((key: string): void => {
    const index = tabs.findIndex((item) => `${item.kind}:${item.id}` === key);
    if (index < 0) return;
    const closing = tabs[index]!;
    tabScrollRef.current.delete(key);
    closedTabsRef.current = [...closedTabsRef.current.filter((tab) => `${tab.kind}:${tab.id}` !== key), closing].slice(-20);
    const remaining = tabs.filter((_, tabIndex) => tabIndex !== index);
    const isActive = viewMatchesTab(view, closing);
    setTabs(remaining);
    if (!isActive) return;
    const next = remaining[Math.min(index, remaining.length - 1)];
    if (next) openWorkspaceTab(next);
    else void openLandingView();
  }, [openLandingView, openWorkspaceTab, tabs, view]);

  /** Permanently remove a standalone database (import or leftover) and its rows. */
  const deleteDatabase = useCallback(async (id: string): Promise<void> => {
    try {
      await api.databases.delete(id);
      await refreshDatabases();
      // Purge stale navigation entries so Back/Forward cannot reopen a deleted
      // database and surface a not-found error. Open tabs are filtered by the
      // databases effect above once the list refreshes.
      const key = `database:${id}`;
      const history = navigationHistoryRef.current;
      if (history.entries.includes(key)) {
        const entries = history.entries.filter((entry) => entry !== key);
        const currentKey = history.entries[history.index];
        const index = currentKey && currentKey !== key ? entries.indexOf(currentKey) : entries.length - 1;
        const next = { entries, index: Math.max(-1, index) };
        navigationHistoryRef.current = next;
        setNavigationHistory(next);
      }
      if (view?.kind === 'database' && view.id === id) openSpecial('home');
      showNotice('Database deleted.');
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
    }
  }, [openSpecial, refreshDatabases, showError, showNotice, view]);

  useEffect(() => {
    setTabs((current) => {
      const next = current.filter((tab) => tab.kind === 'page'
        ? pages.some((page) => page.id === tab.id)
        : tab.kind === 'database'
          ? databases.some((database) => database.id === tab.id)
          : true);
      return next.length > 0 ? next : [{ id: 'home', kind: 'home' }];
    });
  }, [databases, pages]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [nextStatus, nextPages, nextTrashed, nextDatabases, nextSettings] = await Promise.all([
          api.status(), api.pages.list(false), api.pages.list(true), api.databases.list(),
          api.settings.get<AppSettings>('app-settings', DEFAULT_SETTINGS),
        ]);
        if (cancelled) return;
        const storedGroups = Array.isArray(nextSettings.sidebarGroups) ? nextSettings.sidebarGroups : [];
        const sidebarGroups: SidebarGroup[] = dedupeSidebarGroups(storedGroups.length > 0
          ? storedGroups
          : [{ id: 'private', name: 'Private', pageIds: nextPages.filter((page) => !page.hiddenInTree && !page.parentId).map((page) => page.id) }]);
        const mergedSettings = { ...DEFAULT_SETTINGS, ...nextSettings, sidebarGroups };
        if (storedGroups.length === 0) void api.settings.merge<AppSettings>('app-settings', { sidebarGroups }, DEFAULT_SETTINGS).catch(() => undefined);
        setStatus(nextStatus);
        changeVersionRef.current = nextStatus.changeVersion;
        setPages(nextPages);
        setTrashedPages(nextTrashed.filter((page) => page.trashedAt !== null));
        setDatabases(nextDatabases);
        settingsRef.current = mergedSettings;
        setSettings(mergedSettings);
        setSidebarCollapsed(mergedSettings.sidebarCollapsed);
        const hashParams = new URLSearchParams(window.location.hash.slice(1));
        const linkedId = hashParams.get('page');
        const linkedBlockId = hashParams.get('block');
        const linkedPdfPage = Number(hashParams.get('pdfPage') ?? '');
        const scheduleDocJump = (targetPageId: string): void => {
          if (!linkedBlockId || !Number.isFinite(linkedPdfPage) || linkedPdfPage < 1) return;
          const detail = { pageId: targetPageId, blockId: linkedBlockId, page: Math.round(linkedPdfPage), ts: Date.now() };
          (window as unknown as { __alDafterPendingDocJump?: typeof detail }).__alDafterPendingDocJump = detail;
          window.setTimeout(() => window.dispatchEvent(new CustomEvent('al-dafter:jump-document-page', { detail })), 180);
        };
        const requested = nextPages.find((page) => page.id === linkedId);
        const requestedLock = requested ? getLockedSectionForPage(requested.id, nextPages, mergedSettings.sidebarGroups, unlockedSectionsRef.current) : null;
        const landing = mergedSettings.landingPageId
          ? nextPages.find((page) => page.id === mergedSettings.landingPageId)
          : null;
        const landingUnlocked = landing && !getLockedSectionForPage(landing.id, nextPages, mergedSettings.sidebarGroups, unlockedSectionsRef.current) ? landing : null;
        pagesRef.current = nextPages;
        databasesRef.current = nextDatabases;
        if (requested && !requestedLock) {
          await openPage(requested.id);
          scheduleDocJump(requested.id);
        } else if (requested && requestedLock) {
          setView({ kind: 'home' });
          setTabs([{ id: 'home', kind: 'home' }]);
          recordHistory('home', 'home');
          requestUnlockSection(requestedLock, () => { void openPage(requested.id).then(() => scheduleDocJump(requested.id)); }, `Enter the password for "${requestedLock.name}" to open this page.`);
        } else if (landingUnlocked) {
          await openPage(landingUnlocked.id);
        } else {
          // Strict landing-page policy: always open Home when no custom landing page is set
          // (or if the configured page was trashed/locked) instead of an arbitrary user page.
          setView({ kind: 'home' });
          setTabs([{ id: 'home', kind: 'home' }]);
          recordHistory('home', 'home');
        }
      } catch (error) {
        if (!cancelled) showError(error instanceof Error ? error.message : String(error));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [openPage, recordHistory, showError]);

  useEffect(() => {
    const navigateHash = (rawHash: string): boolean => {
      const clean = rawHash.startsWith('#') ? rawHash.slice(1) : rawHash;
      const params = new URLSearchParams(clean);
      const linkedPageId = params.get('page');
      const linkedBlockId = params.get('block');
      const linkedPdfPage = Number(params.get('pdfPage') ?? '');
      if (linkedPageId) {
        const target = pagesRef.current.find((page) => page.id === linkedPageId);
        if (target) {
          const dispatchJump = (): void => {
            if (!linkedBlockId || !Number.isFinite(linkedPdfPage) || linkedPdfPage < 1) return;
            const detail = { pageId: target.id, blockId: linkedBlockId, page: Math.round(linkedPdfPage), ts: Date.now() };
            (window as unknown as { __alDafterPendingDocJump?: typeof detail }).__alDafterPendingDocJump = detail;
            window.dispatchEvent(new CustomEvent('al-dafter:jump-document-page', { detail }));
          };
          if (activePageIdRef.current === target.id) {
            dispatchJump();
          } else {
            void openPage(target.id).then(() => window.setTimeout(dispatchJump, 180));
          }
          return true;
        }
      }
      const linkedDbId = params.get('db');
      if (linkedDbId) {
        const targetDb = databasesRef.current.find((database) => database.id === linkedDbId);
        if (targetDb) {
          openDatabase(targetDb.id);
          return true;
        }
      }
      return false;
    };
    const onHashChange = (): void => { navigateHash(window.location.hash); };
    // Intercept internal `#page=...` / `#db=...` links inside BlockNote (which default to target="_blank" and get blocked by Electron main).
    const onInternalHashLinkClick = (event: MouseEvent): void => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as HTMLElement | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!anchor) return;
      const href = anchor.getAttribute('href') ?? '';
      if (!/^#(?:page|db)=/i.test(href)) return;
      event.preventDefault();
      event.stopPropagation();
      navigateHash(href);
    };
    window.addEventListener('hashchange', onHashChange);
    document.addEventListener('click', onInternalHashLinkClick, true);
    return () => {
      window.removeEventListener('hashchange', onHashChange);
      document.removeEventListener('click', onInternalHashLinkClick, true);
    };
  }, [openDatabase, openPage]);

  useEffect(() => {
    syncSettingsSnapshot(settings);
  }, [settings]);

  useEffect(() => {
    const colorScheme = window.matchMedia('(prefers-color-scheme: dark)');
    document.documentElement.classList.toggle('has-titlebar-overlay', Boolean(api.windowChrome?.overlay));
    const unsubscribeFullscreen = api.windowChrome?.onFullscreenChange?.((full) => {
      document.documentElement.classList.toggle('is-fullscreen', full);
    });
    const applyTheme = (): void => {
      const activeTheme = resolvedTheme(settings.theme);
      document.documentElement.dataset.theme = activeTheme;
      document.documentElement.dataset.colorScheme = activeTheme;
      api.windowChrome?.setTheme(activeTheme);
      const themeMeta = document.querySelector('meta[name="theme-color"]');
      if (themeMeta) themeMeta.setAttribute('content', activeTheme === 'light' ? '#ffffff' : '#191919');
      (window as unknown as { ALDafterNativeBars?: { setTheme?: (mode: string) => void } }).ALDafterNativeBars?.setTheme?.(activeTheme);
    };
    applyTheme();
    colorScheme.addEventListener('change', applyTheme);
    document.documentElement.lang = settings.language;
    document.documentElement.dir = settings.language === 'ar' ? 'rtl' : 'ltr';
    document.title = 'AL-Dafter';
    return () => {
      colorScheme.removeEventListener('change', applyTheme);
      unsubscribeFullscreen?.();
    };
  }, [settings.language, settings.theme]);

  // Native mobile edge-swipe gesture: swipe inward from start edge (left in LTR, right in RTL)
  // to open the sidebar drawer, and swipe outward on the open drawer to close it.
  useEffect(() => {
    if (!isMobileViewport) return;
    let startX = 0;
    let startY = 0;
    let startTime = 0;
    let mode: 'open' | 'close' | null = null;

    const onTouchStart = (event: TouchEvent): void => {
      if (event.touches.length !== 1) { mode = null; return; }
      const target = event.target as HTMLElement | null;
      if (target?.closest('.doc-fullscreen-backdrop, .search-dialog, .settings-modal, .calendar-composer-dialog, .calendar-alert-modal, .is-mobile-sheet, .whiteboard-svg, .graph-canvas')) {
        mode = null;
        return;
      }
      const touch = event.touches[0]!;
      const isRtl = document.documentElement.dir === 'rtl';
      startX = touch.clientX;
      startY = touch.clientY;
      startTime = Date.now();
      if (mobileSidebarOpen) {
        mode = 'close';
        return;
      }
      const nearStartEdge = isRtl ? startX >= window.innerWidth - 28 : startX <= 28;
      if (!nearStartEdge) { mode = null; return; }
      if (target?.closest('.table-scroll, .text-table-scroll, .board-view, .database-board, .mobile-editor-toolbar, .mobile-pill-nav, pre, .code-block-shell, .code-block-wrap, .ex-sheet-tabs, .timeline-scroll, .calendar-view, [data-content-type="table"], [data-content-type="codeBlock"]')) {
        mode = null;
        return;
      }
      mode = 'open';
    };

    const onTouchEnd = (event: TouchEvent): void => {
      if (!mode) return;
      const currentMode = mode;
      mode = null;
      const touch = event.changedTouches[0];
      if (!touch) return;
      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;
      const elapsed = Date.now() - startTime;
      if (elapsed > 700 || Math.abs(dx) < 52 || Math.abs(dx) <= Math.abs(dy) * 1.4) return;
      const isRtl = document.documentElement.dir === 'rtl';
      if (currentMode === 'open') {
        if ((!isRtl && dx > 0) || (isRtl && dx < 0)) setMobileSidebarOpen(true);
      } else if (currentMode === 'close') {
        if ((!isRtl && dx < 0) || (isRtl && dx > 0)) setMobileSidebarOpen(false);
      }
    };

    const onTouchCancel = (): void => { mode = null; };
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchCancel, { passive: true });
    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchCancel);
    };
  }, [mobileSidebarOpen, isMobileViewport]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), toast.kind === 'error' ? 6000 : 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // A→Z Inbox feed (help/updates-and-notifications#inbox): every local notice
  // or error is appended to the persisted Inbox list. The write is silent —
  // surfacing a failure as a toast would loop (toast → inbox → error → toast).
  const inboxPushRef = useRef<Promise<void>>(Promise.resolve());
  const inboxSeenRef = useRef<Toast | null>(null);
  useEffect(() => {
    if (!toast || inboxSeenRef.current === toast) return;
    inboxSeenRef.current = toast;
    const item: InboxItem = {
      id: `inbox-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      text: toast.text,
      kind: toast.kind,
      read: false,
      archived: false,
      createdAt: Date.now(),
    };
    // Chain behind every queued settings update so a concurrent archive/read
    // toggle and this push cannot overwrite each other.
    const run = settingsMutationRef.current.then(async (): Promise<void> => {
      try {
        const current = settingsRef.current.inboxItems ?? [];
        const deduped = current.filter((existing) => existing.archived || existing.text !== item.text || existing.kind !== item.kind);
        const next = [item, ...deduped].slice(0, 100);
        const saved = await api.settings.merge<AppSettings>('app-settings', { inboxItems: next }, DEFAULT_SETTINGS);
        const merged = { ...DEFAULT_SETTINGS, ...saved };
        settingsRef.current = merged;
        setSettings(merged);
      } catch {
        // Inbox is best-effort; keep the last known settings.
      }
    });
    settingsMutationRef.current = run.then(() => undefined, () => undefined);
    inboxPushRef.current = run;
  }, [toast]);

  const updateSettingsValue = useCallback(async (compute: (current: AppSettings) => Partial<AppSettings>): Promise<boolean> => {
    settingsMutationVersionRef.current += 1;
    settingsSaveDepthRef.current += 1;
    const run = settingsMutationRef.current.then(async (): Promise<boolean> => {
      try {
        const patch = compute(settingsRef.current);
        const saved = await api.settings.merge<AppSettings>('app-settings', patch, DEFAULT_SETTINGS);
        const merged = { ...DEFAULT_SETTINGS, ...saved };
        settingsRef.current = merged;
        setSettings(merged);
        if ('sidebarCollapsed' in patch || !sidebarAutoCollapsedForPeekRef.current) {
          setSidebarCollapsed(merged.sidebarCollapsed);
        }
        return true;
      } catch (error) {
        try {
          const latest = await api.settings.get<AppSettings>('app-settings', DEFAULT_SETTINGS);
          const merged = { ...DEFAULT_SETTINGS, ...latest };
          settingsRef.current = merged;
          setSettings(merged);
          setSidebarCollapsed(merged.sidebarCollapsed);
        } catch {
          // Preserve the last known settings when the vault is unavailable.
        }
        showError(error instanceof Error ? error.message : String(error));
        return false;
      }
    });
    settingsMutationRef.current = run.then(() => undefined, () => undefined);
    try {
      return await run;
    } finally {
      settingsSaveDepthRef.current = Math.max(0, settingsSaveDepthRef.current - 1);
      if (settingsSaveDepthRef.current === 0 && pendingSettingsRefreshRef.current) {
        pendingSettingsRefreshRef.current = false;
        void refreshSettings();
      }
    }
  }, [refreshSettings, showError]);

  const updateSettings = useCallback((patch: Partial<AppSettings> | ((current: AppSettings) => Partial<AppSettings>)): Promise<boolean> => updateSettingsValue((current) => typeof patch === 'function' ? patch(current) : patch), [updateSettingsValue]);

  const archivingQuickNotesRef = useRef(false);
  const archiveQuickNotes = useCallback(async (options?: { manual?: boolean; noteText?: string }): Promise<boolean> => {
    if (archivingQuickNotesRef.current) return false;
    const currentSettings = settingsRef.current;
    const home = currentSettings.home ?? DEFAULT_HOME_SETTINGS;
    const noteText = (options?.noteText ?? home.quickNote).trim();
    if (!noteText) {
      if (options?.manual) showNotice('Quick notes is empty.');
      return false;
    }
    const prefs = resolveHomePreferences(home).quickNotes;
    const groups = currentSettings.sidebarGroups ?? [];
    const activePages = pagesRef.current;
    const isAccessible = (page: PageRecord | undefined): boolean => Boolean(
      page
      && !page.trashedAt
      && !page.locked
      && !getLockedSectionForPage(page.id, activePages, groups, unlockedSectionsRef.current),
    );

    archivingQuickNotesRef.current = true;
    try {
      let targetPage: PageRecord | undefined;
      let nextAutoArchivePageId = prefs.autoArchivePageId;

      if (prefs.destinationMode === 'page') {
        const chosen = prefs.targetPageId ? activePages.find((page) => page.id === prefs.targetPageId) : undefined;
        if (!chosen || !isAccessible(chosen)) {
          if (options?.manual) {
            showError(chosen?.locked
              ? 'The Quick notes archive target page is locked. Unlock it or choose another page in Settings → Home.'
              : 'Choose an unlocked target page in Settings → Home before archiving Quick notes.');
          }
          return false;
        }
        targetPage = chosen;
      } else {
        const byId = prefs.autoArchivePageId
          ? activePages.find((page) => page.id === prefs.autoArchivePageId)
          : undefined;
        if (byId && isAccessible(byId)) {
          targetPage = byId;
        } else {
          const byTitle = activePages.find((page) => page.title.trim().toLowerCase() === 'quick notes archive' && isAccessible(page));
          if (byTitle) {
            targetPage = byTitle;
            nextAutoArchivePageId = byTitle.id;
          } else {
            const created = await api.pages.create({ title: 'Quick Notes Archive', icon: '📝', parentId: null });
            targetPage = created.page;
            nextAutoArchivePageId = created.page.id;
            patchPageInList(created.page);
          }
        }
      }

      const existingDetail = await api.pages.get(targetPage.id);
      const hasExistingContent = existingDetail.blocks.some((block) => (
        block.content.replace(/<[^>]*>/g, '').trim().length > 0 || block.kind !== 'paragraph'
      ));
      const archiveBlocks = buildQuickNoteArchiveBlocks(noteText, Date.now(), hasExistingContent);
      if (archiveBlocks.length === 0) return false;

      // Safety-first order: write blocks to the archive page FIRST, and clear
      // Quick notes ONLY after the archive write succeeds.
      await insertBlocksBatched(targetPage.id, archiveBlocks);

      await updateSettings((latest) => {
        const latestHome = latest.home ?? DEFAULT_HOME_SETTINGS;
        const latestQuickNotes = resolveHomePreferences(latestHome).quickNotes;
        return {
          home: {
            ...latestHome,
            quickNote: '',
            quickNoteUpdatedAt: undefined,
            quickNotes: {
              ...latestQuickNotes,
              autoArchivePageId: nextAutoArchivePageId,
            },
          },
        };
      });

      await refreshPages(false);
      if (activePageIdRef.current === targetPage.id || peekRef.current?.pageId === targetPage.id) {
        const fresh = await api.pages.get(targetPage.id);
        applyFreshDetail(fresh);
        if (activePageIdRef.current === targetPage.id) setEditorEpoch((value) => value + 1);
        if (peekRef.current?.pageId === targetPage.id) setPeekEpoch((value) => value + 1);
      }
      showNotice(`Archived Quick notes to "${targetPage.title || 'Quick Notes Archive'}".`);
      return true;
    } catch (error) {
      if (options?.manual) showError(error instanceof Error ? error.message : String(error));
      return false;
    } finally {
      archivingQuickNotesRef.current = false;
    }
  }, [applyFreshDetail, insertBlocksBatched, patchPageInList, refreshPages, showError, showNotice, updateSettings]);

  // Automatic timed archival for Quick notes (runs once after load, when schedule changes, and every 5 minutes).
  useEffect(() => {
    if (loading) return;
    const checkDue = (): void => {
      if (isQuickNoteArchiveDue(settingsRef.current.home, Date.now())) {
        void archiveQuickNotes({ manual: false });
      }
    };
    checkDue();
    const interval = window.setInterval(checkDue, 5 * 60_000);
    return () => window.clearInterval(interval);
  }, [loading, settings.home?.quickNotes?.archiveAfter, settings.home?.quickNoteUpdatedAt, archiveQuickNotes]);

  const saveZoomFactor = useCallback((zoomFactor: number): void => {
    void updateSettings({ zoomFactor });
  }, [updateSettings]);
  const { zoomIndicator, persistZoom } = useWorkspaceZoom({
    loading,
    zoomFactor: settings.zoomFactor,
    onPersistZoom: saveZoomFactor,
  });
  const updateSidebarTabs = useCallback((updater: (tabs: string[]) => string[]): Promise<boolean> => updateSettingsValue((current) => ({ sidebarTabs: updater(current.sidebarTabs) })), [updateSettingsValue]);
  const updateSidebarGroups = useCallback((updater: (groups: SidebarGroup[]) => SidebarGroup[]): Promise<boolean> => updateSettingsValue((current) => ({ sidebarGroups: dedupeSidebarGroups(updater(current.sidebarGroups)) })), [updateSettingsValue]);

  useEffect(() => api.updates.onFlushRequest(() => {
    void (async () => {
      try {
        document.dispatchEvent(new Event('al-dafter:flush-blocks'));
        await Promise.all([pageMutationRef.current, settingsMutationRef.current]);
        await waitForPendingMutations();
        await p2pEngineRef.current?.flushLocalNow();
        if (editorDirtyRef.current) throw new Error('The editor still has unsaved changes. Save them before installing the update.');
        api.updates.ackFlushRequest();
      } catch (error) {
        api.updates.ackFlushRequest(error instanceof Error ? error.message : String(error));
      }
    })();
  }), []);

  // Unified Desktop close/quit handshake: flush BOTH pending title edits AND
  // block/settings mutations (even when Home/Settings is active) before acking.
  useEffect(() => api.lifecycle?.onBeforeClose(() => {
    void (async () => {
      try {
        document.dispatchEvent(new Event('al-dafter:flush-blocks'));
        const deadline = Date.now() + 1600;
        while (Date.now() < deadline) {
          await Promise.allSettled([pageMutationRef.current, settingsMutationRef.current, waitForPendingMutations()]);
          if (!editorDirtyRef.current && saveDepthRef.current === 0 && settingsSaveDepthRef.current === 0) break;
          await new Promise((resolve) => setTimeout(resolve, 60));
        }
        await Promise.race([
          p2pEngineRef.current?.flushLocalNow() ?? Promise.resolve(),
          new Promise((resolve) => setTimeout(resolve, 400)),
        ]);
      } finally {
        api.lifecycle?.ackBeforeClose();
      }
    })();
  }), []);

  const clearSidebarPeekTimers = useCallback((): void => {
    if (sidebarPeekOpenTimerRef.current) clearTimeout(sidebarPeekOpenTimerRef.current);
    if (sidebarPeekCloseTimerRef.current) clearTimeout(sidebarPeekCloseTimerRef.current);
    sidebarPeekOpenTimerRef.current = null;
    sidebarPeekCloseTimerRef.current = null;
  }, []);

  const openSidebarPeek = useCallback((): void => {
    if (!sidebarCollapsed || isMobilePlatform() || mobileSidebarOpen) return;
    if (sidebarPeekCloseTimerRef.current) clearTimeout(sidebarPeekCloseTimerRef.current);
    sidebarPeekCloseTimerRef.current = null;
    if (sidebarPeekOpenTimerRef.current) return;
    sidebarPeekOpenTimerRef.current = setTimeout(() => {
      sidebarPeekOpenTimerRef.current = null;
      setSidebarPeekOpen(true);
    }, 220);
  }, [mobileSidebarOpen, sidebarCollapsed]);

  const closeSidebarPeek = useCallback((): void => {
    if (sidebarPeekOpenTimerRef.current) clearTimeout(sidebarPeekOpenTimerRef.current);
    sidebarPeekOpenTimerRef.current = null;
    if (sidebarPeekCloseTimerRef.current) clearTimeout(sidebarPeekCloseTimerRef.current);
    sidebarPeekCloseTimerRef.current = setTimeout(() => setSidebarPeekOpen(false), 180);
  }, []);

  useEffect(() => {
    clearSidebarPeekTimers();
    setSidebarPeekOpen(false);
  }, [clearSidebarPeekTimers, mobileSidebarOpen, sidebarCollapsed, view]);

  useEffect(() => () => clearSidebarPeekTimers(), [clearSidebarPeekTimers]);

  const toggleSidebar = useCallback((): void => {
    clearSidebarPeekTimers();
    setSidebarPeekOpen(false);
    if (isMobilePlatform()) {
      setMobileSidebarOpen((open) => !open);
      return;
    }
    sidebarAutoCollapsedForPeekRef.current = false;
    const next = !sidebarCollapsedRef.current;
    setSidebarCollapsed(next);
    void updateSettings({ sidebarCollapsed: next });
  }, [clearSidebarPeekTimers, updateSettings]);

  useEffect(() => {
    const handler = (event: KeyboardEvent): void => {
      if (settingsOpen) return;
      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      // A→Z Letter K — help/keyboard-shortcuts.
      // Alt+K / Alt+J or Ctrl(+Shift)+K / Ctrl(+Shift)+J in a database peek
      // walks the rows in view order ("previous/next database page").
      const peekNavKey = (key === 'k' || key === 'j') && ((event.altKey && !mod) || (mod && !event.altKey));
      if (peek?.nav && peek.nav.length > 1 && peekNavKey) {
        const index = peek.nav.indexOf(peek.pageId);
        if (index >= 0) {
          const next = key === 'k' ? peek.nav[index - 1] : peek.nav[index + 1];
          if (next) {
            event.preventDefault();
            void openPeek(next, peek.mode, peek.nav, { databaseId: peek.databaseId });
            return;
          }
        }
      }
      // cmd/ctrl + L copies the page's local URL.
      if (mod && !event.shiftKey && !event.altKey && key === 'l') {
        event.preventDefault();
        void copyPageLink();
        return;
      }
      // cmd/ctrl + shift + U goes up one level in the page hierarchy.
      if (mod && event.shiftKey && key === 'u') {
        event.preventDefault();
        const parent = detail?.page.parentId;
        if (parent) void openPage(parent);
        return;
      }
      // cmd/ctrl + / - / 0 zoom the app (Ctrl+Shift+0 stays a block-kind shortcut).
      if (mod && !event.altKey && (key === '=' || key === '+')) {
        event.preventDefault();
        persistZoom(api.zoom.in());
        return;
      }
      if (mod && !event.altKey && key === '-') {
        event.preventDefault();
        persistZoom(api.zoom.out());
        return;
      }
      if (mod && !event.shiftKey && !event.altKey && key === '0') {
        event.preventDefault();
        persistZoom(api.zoom.reset());
        return;
      }
      // cmd/ctrl + K adds a link over selected text, otherwise opens search;
      // cmd/ctrl + P always opens search.
      if (mod && (key === 'k' || key === 'p')) {
        const selection = window.getSelection();
        // A range over a whole block anchors on the editor ELEMENT itself, so
        // test the node as well as its ancestors.
        const anchorElement = selection?.anchorNode instanceof Node
          ? (selection.anchorNode instanceof Element ? selection.anchorNode : selection.anchorNode.parentElement)
          : null;
        const inEditor = Boolean(anchorElement?.closest('[contenteditable="true"]'));
        if (key === 'k' && selection && !selection.isCollapsed && inEditor) {
          event.preventDefault();
          document.dispatchEvent(new CustomEvent('al-dafter:request-link'));
          return;
        }
        event.preventDefault();
        setSearchOpen(true);
        return;
      }
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'n') {
        event.preventDefault();
        void createPage('', null);
      }
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 't') {
        event.preventDefault();
        setNewTabOpen(true);
      }
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 't') {
        event.preventDefault();
        const tab = closedTabsRef.current.pop();
        if (tab) {
          addTab(tab.kind, tab.id);
          openWorkspaceTab(tab);
        }
      }
      if ((event.ctrlKey || event.metaKey) && event.key === '[') {
        event.preventDefault(); void goHistory(-1);
      }
      if ((event.ctrlKey || event.metaKey) && event.key === ']') {
        event.preventDefault(); void goHistory(1);
      }
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'l') {
        event.preventDefault();
        const current = settingsRef.current.theme === 'system' ? resolvedTheme('system') : settingsRef.current.theme;
        void updateSettings({ theme: current === 'dark' ? 'light' : 'dark' });
      }
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && (event.key === '\\' || event.key === '|')) {
        event.preventDefault();
        if (activePageIdRef.current) setDiscussionsSidebarOpen((open) => !open);
        return;
      }
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key === '\\') {
        event.preventDefault();
        toggleSidebar();
      }
      if (event.altKey && !event.ctrlKey && !event.metaKey) {
        if (event.key === '1') { event.preventDefault(); openSpecial('home'); }
        else if (event.key === '2') { event.preventDefault(); openSpecial('graph'); }
        else if (event.key === '3') { event.preventDefault(); openSpecial('meetings'); }
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  });

  useEffect(() => {
    const onPagesRemoved = (event: Event): void => {
      const ids = (event as CustomEvent<{ pageIds?: string[] }>).detail?.pageIds;
      if (!Array.isArray(ids) || ids.length === 0) return;
      const removed = new Set(ids);
      if (peekRef.current && removed.has(peekRef.current.pageId)) {
        closePeek();
      }
    };
    window.addEventListener('al-dafter:pages-removed', onPagesRemoved);
    return () => window.removeEventListener('al-dafter:pages-removed', onPagesRemoved);
  }, [closePeek]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible' || workspaceRefreshRef.current) return;
      void (async () => {
        workspaceRefreshRef.current = true;
        try {
          const version = await api.changeVersion();
          if (version === changeVersionRef.current) return;
          // While unsaved editor work is pending, skip the heavy workspace list
          // refresh, EXCEPT verify the active/peek page was not externally trashed
          // so a trashed page closes immediately without resurrecting stale drafts.
          if (editorDirtyRef.current) {
            const currentId = activePageIdRef.current;
            if (currentId) {
              try {
                await api.pages.get(currentId);
              } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                if (/not found|deleted|trash/i.test(message) && activePageIdRef.current === currentId) {
                  changeEditorDirty(false);
                  const remaining = await api.pages.list(false);
                  await refreshPages();
                  const fallback = remaining.find((page) => !page.hiddenInTree);
                  if (fallback) await openPage(fallback.id);
                  else openSpecial('home');
                  changeVersionRef.current = version;
                }
              }
            }
            const openPeekId = peekRef.current?.pageId;
            if (openPeekId) {
              try {
                await api.pages.get(openPeekId);
              } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                if (/not found|deleted|trash/i.test(message) && peekRef.current?.pageId === openPeekId) {
                  changeEditorDirty(false);
                  closePeek();
                }
              }
            }
            return;
          }
          const [, , settingsRefreshed] = await Promise.all([refreshPages(), refreshDatabases(), refreshSettings()]);
          if (!settingsRefreshed) return;
          const currentId = activePageIdRef.current;
          const current = detailRef.current;
          if (currentId && current) {
            const request = pageRequestRef.current;
            try {
              const listed = await api.pages.get(currentId);
              if (activePageIdRef.current !== currentId || pageRequestRef.current !== request) return;
              // Never remount the editor while the user is working inside it:
              // the dirty flag can lag a fast keystroke, and focus itself is a
              // reliable signal that a delayed refresh must wait.
              const activeElement = document.activeElement;
              const editorFocused = activeElement instanceof Element && Boolean(activeElement.closest('.blocknote-workspace'));
              if (!editorDirtyRef.current && !editorFocused && listed.page.revision !== current.page.revision) await openPage(currentId);
            } catch (error) {
              if (activePageIdRef.current !== currentId || pageRequestRef.current !== request) return;
              const message = error instanceof Error ? error.message : String(error);
              if (!/not found|deleted|trash/i.test(message)) throw error;
              const remaining = await api.pages.list(false);
              if (activePageIdRef.current !== currentId || pageRequestRef.current !== request) return;
              const fallback = remaining.find((page) => !page.hiddenInTree);
              if (fallback) await openPage(fallback.id);
              else openSpecial('home');
            }
          }
          const openPeekId = peekRef.current?.pageId;
          if (openPeekId) {
            try {
              await api.pages.get(openPeekId);
            } catch (error) {
              const message = error instanceof Error ? error.message : String(error);
              if (/not found|deleted|trash/i.test(message) && peekRef.current?.pageId === openPeekId) {
                closePeek();
              }
            }
          }
          changeVersionRef.current = version;
        } finally {
          workspaceRefreshRef.current = false;
        }
      })().catch(() => undefined);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [changeEditorDirty, closePeek, openPage, openSpecial, refreshDatabases, refreshPages, refreshSettings]);

  const createPage = async (title = '', parentId: string | null = null, groupId?: string, starterBlocks?: NewBlockInput[], openInPeek = false): Promise<void> => {
    try {
      const created = await api.pages.create({ title, icon: '', parentId });
      const blocks = starterBlocks?.length
        ? await insertBlocksBatched(created.page.id, starterBlocks)
        : await api.blocks.insert(created.page.id, [{ kind: 'paragraph', content: '' }]);
      const nextDetail = { ...created, blocks };
      addTab('page', created.page.id);
      recordHistory('page', created.page.id);
      pageRequestRef.current += 1;
      activePageIdRef.current = created.page.id;
      setDetail(nextDetail);
      setView({ kind: 'page', id: created.page.id });
      setEditorEpoch((value) => value + 1);
      changeEditorDirty(false);
      setFocusTitleId(created.page.id);
      closeMobileSidebar();
      await refreshPages(false);
      if (openInPeek) {
        await openPeek(created.page.id, 'center', undefined, { isNew: true });
        return;
      }
      if (groupId) {
        await updateSidebarGroups((groups) => groups.some((group) => group.id === groupId)
          ? groups.map((group) => {
            const without = group.pageIds.filter((id) => id !== created.page.id);
            return group.id === groupId ? { ...group, pageIds: [...without, created.page.id] } : { ...group, pageIds: without };
          })
          : [...groups.map((group) => ({ ...group, pageIds: group.pageIds.filter((id) => id !== created.page.id) })), { id: groupId, name: 'Private', pageIds: [created.page.id] }]);
      }
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
      throw error;
    }
  };

  const calendarEvents = useMemo(
    () => normalizeCalendarEventList(settings.calendarEvents) ?? [],
    [settings.calendarEvents],
  );

  const saveCalendarEvent = useCallback(async (entry: CalendarEventEntry): Promise<void> => {
    const saved = await updateSettings((current) => {
      const list = normalizeCalendarEventList(current.calendarEvents) ?? [];
      const exists = list.some((item) => item.id === entry.id);
      const next = exists
        ? list.map((item) => item.id === entry.id ? entry : item)
        : [entry, ...list];
      return { calendarEvents: next };
    });
    if (saved) {
      showNotice(entry.kind === 'reminder' ? 'Reminder saved.' : 'Event saved.');
      const wantsAlert = entry.alertMinutes !== null || (entry.kind === 'reminder' && Boolean(entry.startTime));
      if (wantsAlert) {
        const latest = normalizeCalendarEventList(settingsRef.current.calendarEvents) ?? [entry];
        void syncNativeCalendarNotifications(latest, { requestPermissionIfNeeded: true });
      }
    }
  }, [showNotice, updateSettings]);

  const deleteCalendarEvent = useCallback(async (id: string): Promise<void> => {
    const saved = await updateSettings((current) => ({
      calendarEvents: (normalizeCalendarEventList(current.calendarEvents) ?? []).filter((item) => item.id !== id),
    }));
    if (saved) showNotice('Calendar item deleted.');
  }, [showNotice, updateSettings]);

  const toggleReminderComplete = useCallback(async (id: string): Promise<void> => {
    await updateSettings((current) => ({
      calendarEvents: (normalizeCalendarEventList(current.calendarEvents) ?? []).map((item) =>
        item.id === id ? { ...item, completed: !item.completed, updatedAt: Date.now() } : item),
    }));
  }, [updateSettings]);

  const openOrCreateLinkedMeetingPage = useCallback(async (entry: CalendarEventEntry): Promise<void> => {
    const existing = entry.linkedPageId ? pages.find((item) => item.id === entry.linkedPageId && !item.trashedAt) : null;
    if (existing) {
      await saveCalendarEvent(entry);
      await openPage(existing.id);
      return;
    }
    const pageTitle = entry.title.trim() || `Meeting — ${entry.startDate}`;
    const starter: NewBlockInput[] = [
      { kind: 'heading2', content: 'Meeting details' },
      { kind: 'bulleted', content: `Date: ${entry.startDate}${entry.startTime ? ` · ${entry.startTime}${entry.endTime ? ` – ${entry.endTime}` : ''}` : ''}` },
      ...(entry.location ? [{ kind: 'bulleted' as const, content: `Location: ${entry.location}` }] : []),
      ...(entry.participants?.length ? [{ kind: 'bulleted' as const, content: `Participants: ${entry.participants.join(', ')}` }] : []),
      { kind: 'heading2', content: 'Notes' },
      { kind: 'paragraph', content: entry.notes?.trim() || '' },
    ];
    try {
      const created = await api.pages.create({ title: pageTitle, icon: entry.icon || '📅', parentId: null });
      const blocks = await insertBlocksBatched(created.page.id, starter);
      const updatedEntry: CalendarEventEntry = {
        ...entry,
        title: pageTitle,
        linkedPageId: created.page.id,
        updatedAt: Date.now(),
      };
      await saveCalendarEvent(updatedEntry);
      addTab('page', created.page.id);
      recordHistory('page', created.page.id);
      pageRequestRef.current += 1;
      activePageIdRef.current = created.page.id;
      setDetail({ ...created, blocks });
      setView({ kind: 'page', id: created.page.id });
      setEditorEpoch((value) => value + 1);
      changeEditorDirty(false);
      closeMobileSidebar();
      await refreshPages(false);
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
    }
  }, [addTab, changeEditorDirty, closeMobileSidebar, insertBlocksBatched, openPage, pages, recordHistory, refreshPages, saveCalendarEvent, showError]);

  const advanceCalendarAlert = useCallback((): void => {
    stopRingtone();
    setQueuedCalendarAlerts((queue) => {
      if (queue.length === 0) {
        setActiveCalendarAlert(null);
        return queue;
      }
      const [next, ...rest] = queue;
      setActiveCalendarAlert(next ?? null);
      return rest;
    });
  }, []);

  useEffect(() => {
    const FIRED_STORAGE_KEY = 'al-dafter:fired-calendar-alerts-v1';
    const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

    if (!firedAlertsLoadedRef.current) {
      firedAlertsLoadedRef.current = true;
      try {
        const raw = window.localStorage.getItem(FIRED_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as Record<string, number>;
          const cutoff = Date.now() - SEVEN_DAYS_MS;
          const pruned: Record<string, number> = {};
          for (const [k, ts] of Object.entries(parsed)) {
            if (typeof ts === 'number' && ts >= cutoff) {
              pruned[k] = ts;
              firedCalendarAlertsRef.current.add(k);
            }
          }
          window.localStorage.setItem(FIRED_STORAGE_KEY, JSON.stringify(pruned));
        }
      } catch { /* ignore private/unavailable localStorage */ }
    }

    const persistFiredKey = (key: string): void => {
      firedCalendarAlertsRef.current.add(key);
      try {
        const raw = window.localStorage.getItem(FIRED_STORAGE_KEY);
        const map = raw ? (JSON.parse(raw) as Record<string, number>) : {};
        const nowTs = Date.now();
        const cutoff = nowTs - SEVEN_DAYS_MS;
        for (const existing of Object.keys(map)) {
          if ((map[existing] ?? 0) < cutoff) delete map[existing];
        }
        map[key] = nowTs;
        window.localStorage.setItem(FIRED_STORAGE_KEY, JSON.stringify(map));
      } catch { /* ignore storage quota errors */ }
    };

    const enqueueOverlayAlert = (next: ActiveCalendarAlert): void => {
      setActiveCalendarAlert((current) => {
        if (!current) return next;
        if (current.key === next.key) return current;
        setQueuedCalendarAlerts((queue) => (queue.some((item) => item.key === next.key) ? queue : [...queue, next]));
        return current;
      });
    };

    const sendOsNotification = (title: string, body: string, eventId: string, silent: boolean): void => {
      if (!settingsRef.current.notificationsEnabled) return;
      if (api.desktop?.showNotification) {
        void api.desktop.showNotification({ title, body, silent, eventId });
        return;
      }
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try {
          new Notification(title, { body, silent });
        } catch { /* ignore notification errors on unsupported hosts */ }
      }
    };

    const fireAlert = (
      key: string,
      event: CalendarEventEntry,
      occurrenceDate: string,
      scheduledAt: number,
      triggerAt: number,
      missed = false,
    ): void => {
      persistFiredKey(key);
      const customRings = settingsRef.current.customRingtones ?? [];
      const prefix = missed
        ? (event.kind === 'reminder' ? 'Missed reminder' : 'Missed event')
        : (event.kind === 'reminder' ? 'Reminder' : 'Event');
      const label = `${prefix}: ${event.title}`;
      const bodyText = missed
        ? `${formatMissedElapsed(triggerAt)} · ${event.location || event.notes || occurrenceDate}`
        : (event.location || event.notes || occurrenceDate);

      if (missed) {
        // Surface missed alarms cleanly via CalendarAlertOverlay without spawning an overlapping bottom toast.
        enqueueOverlayAlert({ key, event, occurrenceDate, scheduledAt, triggerAt, missed: true });
        return;
      }

      const isFullscreenAlert = event.alertStyle === 'fullscreen_short' || event.alertStyle === 'fullscreen_long';
      const loop = isFullscreenAlert || event.kind === 'reminder';
      void playRingtone(event.ringtoneId, customRings, { loop });
      if (isFullscreenAlert) {
        enqueueOverlayAlert({ key, event, occurrenceDate, scheduledAt, triggerAt, missed: false });
        // Also deliver a native Desktop OS notification if the window is minimized/hidden in tray.
        if (document.visibilityState === 'hidden') {
          sendOsNotification(label, bodyText, event.id, true);
        }
      } else {
        showNotice(label);
        sendOsNotification(label, bodyText, event.id, true);
      }
    };

    const checkDue = (): void => {
      const now = Date.now();
      for (const [snoozeKey, snoozed] of Array.from(snoozedAlertsRef.current.entries())) {
        if (snoozed.fireAt <= now) {
          snoozedAlertsRef.current.delete(snoozeKey);
          fireAlert(snoozeKey, snoozed.event, snoozed.occurrenceDate, snoozed.fireAt, snoozed.fireAt, false);
        }
      }
      const due = getDueCalendarAlerts(calendarEvents, now, firedCalendarAlertsRef.current);
      for (const item of due) {
        fireAlert(item.key, item.event, item.occurrenceDate, item.scheduledAt, item.triggerAt, false);
      }
      const missed = getMissedCalendarAlerts(calendarEvents, now, firedCalendarAlertsRef.current);
      for (const item of missed) {
        fireAlert(item.key, item.event, item.occurrenceDate, item.scheduledAt, item.triggerAt, true);
      }
    };

    // Run immediately on startup/data change so missed alarms surface right away.
    checkDue();
    void syncNativeCalendarNotifications(calendarEvents, {
      onOpenMeetings: () => openSpecial('meetings'),
    });

    const timer = window.setInterval(checkDue, 15_000);
    const onVis = (): void => { if (document.visibilityState === 'visible') checkDue(); };
    document.addEventListener('visibilitychange', onVis);
    const unsubscribeResume = api.desktop?.onSystemResume ? api.desktop.onSystemResume(() => checkDue()) : undefined;
    const unsubscribeNoteClick = api.desktop?.onNotificationClick
      ? api.desktop.onNotificationClick(() => openSpecial('meetings'))
      : undefined;
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
      unsubscribeResume?.();
      unsubscribeNoteClick?.();
    };
  }, [calendarEvents, openSpecial, showNotice]);

  const addSidebarGroup = (): void => {
    const name = window.prompt('Name this sidebar section', 'New section')?.trim();
    if (!name) return;
    const group: SidebarGroup = { id: `group-${Date.now().toString(36)}`, name, pageIds: [] };
    void updateSidebarGroups((groups) => [...groups, group]).then((saved) => {
      if (saved) showNotice('Sidebar section added.');
    });
  };

  const saveTitle = async (target: PageDetail, title: string, icon: string): Promise<void> => {
    const pageId = target.page.id;
    beginSave();
    try {
      const page = await mutatePage(pageId, (current) => api.pages.update(pageId, {
        title, icon, expectedRevision: current.revision,
      }));
      applyDetailPatch(pageId, (current) => ({ ...current, page }));
      patchPageInList(page);
      window.dispatchEvent(new CustomEvent('al-dafter:page-updated', { detail: { pageId, page } }));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/not found|deleted|trash/i.test(message)) {
        if (peekRef.current?.pageId === pageId) closePeek();
        return;
      }
      try {
        applyFreshDetail(await api.pages.get(pageId));
        if (isDetailTargetActive(pageId)) setEditorEpoch((value) => value + 1);
      } catch {
        if (peekRef.current?.pageId === pageId) closePeek();
      }
      showError(message);
      throw error;
    } finally {
      endSave();
    }
  };

  const saveCover = async (target: PageDetail, cover: string | null, coverPosition: string | null): Promise<void> => {
    const pageId = target.page.id;
    beginSave();
    try {
      const page = await mutatePage(pageId, (current) => api.pages.update(pageId, {
        cover, coverPosition, expectedRevision: current.revision,
      }));
      applyDetailPatch(pageId, (current) => ({ ...current, page }));
      patchPageInList(page);
      window.dispatchEvent(new CustomEvent('al-dafter:page-updated', { detail: { pageId, page } }));
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
      throw error;
    } finally {
      endSave();
    }
  };

  const updatePageAppearance = async (patch: PagePatch): Promise<void> => {
    if (!detail) return;
    const pageId = detail.page.id;
    try {
      document.dispatchEvent(new Event('al-dafter:flush-blocks'));
      await pageMutationRef.current;
      const flushedDetail = await api.pages.get(pageId);
      if (activePageIdRef.current === pageId) setDetail(flushedDetail);
      const page = await mutatePage(pageId, (current) => api.pages.update(pageId, { ...patch, expectedRevision: current.revision }));
      if (activePageIdRef.current === pageId) {
        setDetail((current) => current?.page.id === pageId ? { ...current, page } : current);
      }
      patchPageInList(page);
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
      throw error;
    }
  };

  const applyLayoutPatch = async (pageId: string, patch: PagePatch): Promise<void> => {
    try {
      document.dispatchEvent(new Event('al-dafter:flush-blocks'));
      await pageMutationRef.current;
      // Merge partial layout changes into the freshest saved layout so rapid
      // consecutive toggles cannot overwrite each other with stale copies.
      const { layoutPatch, ...rest } = patch;
      const page = await mutatePage(pageId, (current) => api.pages.update(pageId, {
        ...rest,
        ...(layoutPatch ? { layout: { ...current.layout, ...layoutPatch } } : {}),
        expectedRevision: current.revision,
      }));
      if (activePageIdRef.current === pageId) setDetail((current) => current?.page.id === pageId ? { ...current, page } : current);
      if (peekDetail?.page.id === pageId) setPeekDetail((current) => current?.page.id === pageId ? { ...current, page } : current);
      patchPageInList(page);
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
    }
  };

  const saveDatabaseLayout = async (databaseId: string, viewConfig: Record<string, unknown>): Promise<void> => {
    try {
      const database = databases.find((item) => item.id === databaseId);
      const fresh = await api.databases.get(databaseId);
      await api.databases.setView(databaseId, database?.viewType ?? fresh.database.viewType, { ...fresh.database.viewConfig, ...viewConfig });
      await refreshDatabases();
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
    }
  };

  const togglePageLock = async (): Promise<void> => {
    if (!detail) return;
    await updatePageAppearance({ locked: !detail.page.locked });
  };

  const toggleFavoritePage = async (pageId: string): Promise<void> => {
    try {
      const page = await mutatePage(pageId, (current) => api.pages.update(pageId, {
        favorite: !current.favorite, expectedRevision: current.revision,
      }));
      if (activePageIdRef.current === pageId) {
        setDetail((current) => current?.page.id === pageId ? { ...current, page } : current);
      }
      patchPageInList(page);
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
    }
  };

  const toggleFavorite = async (): Promise<void> => {
    if (detail) await toggleFavoritePage(detail.page.id);
  };

  const trashCurrentPage = async (): Promise<void> => {
    if (!detail) return;
    const targetId = detail.page.id;
    try {
      await pageMutationRef.current;
      await api.pages.trash(targetId);
      window.dispatchEvent(new CustomEvent('al-dafter:pages-removed', { detail: { pageIds: [targetId] } }));
      const remaining = await api.pages.list(false);
      await refreshPages();
      await navigateAfterRemovingPages(new Set([targetId]), remaining);
      showNotice('Page moved to Trash.');
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
    }
  };

  const trashPage = async (id: string): Promise<void> => {
    const lockedSection = getLockedSectionForPage(id, pagesRef.current, settingsRef.current.sidebarGroups, unlockedSectionsRef.current);
    if (lockedSection) {
      requestUnlockSection(lockedSection, () => { void trashPage(id); }, `Unlock "${lockedSection.name}" before moving its page to Trash.`);
      return;
    }
    try {
      await api.pages.trash(id);
      window.dispatchEvent(new CustomEvent('al-dafter:pages-removed', { detail: { pageIds: [id] } }));
      const remaining = await api.pages.list(false);
      await refreshPages();
      await navigateAfterRemovingPages(new Set([id]), remaining);
      showNotice('Page moved to Trash.');
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
    }
  };

  const restorePage = async (id: string): Promise<void> => {
    try {
      await api.pages.restore(id);
      await refreshPages();
      window.dispatchEvent(new CustomEvent('al-dafter:page-updated', { detail: { pageId: id } }));
      showNotice('Page restored.');
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
    }
  };

  const deletePage = async (id: string): Promise<void> => {
    const lockedSection = getLockedSectionForPage(id, pagesRef.current, settingsRef.current.sidebarGroups, unlockedSectionsRef.current);
    if (lockedSection) {
      requestUnlockSection(lockedSection, () => { void deletePage(id); }, `Unlock "${lockedSection.name}" before permanently deleting its page.`);
      return;
    }
    try {
      await api.pages.delete(id);
      await refreshPages();
      showNotice('Page permanently deleted.');
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
    }
  };

  const emptyTrash = async (): Promise<number> => {
    try {
      const count = await api.pages.emptyTrash();
      await refreshPages();
      showNotice(`${count} page${count === 1 ? '' : 's'} permanently deleted.`);
      return count;
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
      return 0;
    }
  };

  const insertBlock = async (target: PageDetail, afterId: string | null, kind: BlockKind = 'paragraph', data?: Record<string, unknown>): Promise<string | null> => {
    if (target.page.locked) return null;
    const pageId = target.page.id;
    try {
      const [block] = await api.blocks.insert(pageId, [{ kind, content: '', data, afterId }]);
      const fresh = await api.pages.get(pageId);
      applyFreshDetail(fresh);
        if (isDetailTargetActive(pageId)) setFocusBlockId(block?.id ?? null);
      await refreshPages(false);
      if (block) {
        const inserted = block;
        recordOperation({
          undo: async () => {
            await api.blocks.delete(inserted.id);
            await refreshActiveDetail(pageId);
          },
          redo: async () => {
            await api.blocks.insert(pageId, [{ kind, content: '', data, afterId }]);
            await refreshActiveDetail(pageId);
          },
        });
      }
      return block?.id ?? null;
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
      return null;
    }
  };

  const insertBlocksBatch = async (target: PageDetail, blocks: NewBlockInput[]): Promise<BlockRecord[] | null> => {
    if (target.page.locked || blocks.length === 0) return null;
    const pageId = target.page.id;
    setSaving(true);
    try {
      const BATCH = 150;
      const inserted: BlockRecord[] = [];
      let carryAnchor: string | null = null;
      for (let offset = 0; offset < blocks.length; offset += BATCH) {
        const chunk = blocks.slice(offset, offset + BATCH).map((block, index) => {
          if (offset > 0 && index === 0 && block.afterId === '__prev__' && carryAnchor) {
            return { ...block, afterId: carryAnchor };
          }
          return block;
        });
        const created = await api.blocks.insert(pageId, chunk);
        inserted.push(...created);
        carryAnchor = created[created.length - 1]?.id ?? carryAnchor;
      }
      const fresh = await api.pages.get(pageId);
      applyFreshDetail(fresh);
      await refreshPages(false);
      return inserted;
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
      return null;
    } finally {
      setSaving(false);
    }
  };

  const insertBlocks = async (target: PageDetail, blocks: NewBlockInput[]): Promise<void> => {
    if (target.page.locked) return;
    const pageId = target.page.id;
    try {
      const inserted = await insertBlocksBatched(pageId, blocks);
      const fresh = await api.pages.get(pageId);
      applyFreshDetail(fresh);
        if (isDetailTargetActive(pageId)) setFocusBlockId(inserted[0]?.id ?? null);
      await refreshPages(false);
      const insertedIds = inserted.map((block) => block.id);
      recordOperation({
        undo: async () => {
          for (const id of insertedIds) await api.blocks.delete(id);
          await refreshActiveDetail(pageId);
        },
        redo: async () => {
          await insertBlocksBatched(pageId, blocks);
          await refreshActiveDetail(pageId);
        },
      });
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
    }
  };

  const createChildPage = async (target: PageDetail): Promise<PageRecord | null> => {
    try {
      const created = await api.pages.create({ title: '', icon: '', parentId: target.page.id });
      patchPageInList(created.page);
      void refreshPages(false);
      void openPeek(created.page.id, 'center', undefined, { isNew: true });
      return created.page;
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
      return null;
    }
  };

  const createPageDatabase = async (target: PageDetail, viewType: DatabaseViewType = 'table'): Promise<void> => {
    const pageId = target.page.id;
    try {
      // A page owns at most one database. Reuse the existing one instead of
      // stacking duplicate "Untitled database" records on repeated clicks.
      const existing = (await api.databases.list()).find((database) => database.pageId === pageId);
      if (existing) {
        // Stay on the page: the embedded database re-renders from the refreshed
        // list, exactly like the create path below. Never stack a second record.
        await refreshDatabases();
        return;
      }
      await api.databases.create({
        name: !target.page.title || target.page.title === 'Untitled' ? 'Untitled database' : target.page.title,
        description: '',
        icon: '📊',
        pageId,
        viewType,
        viewConfig: viewType === 'board'
          ? { groupBy: 'status', boardColumns: ['Not started', 'In progress', 'Done'] }
          : {},
        columns: [
          { id: 'title', name: 'Name', type: 'text' },
          { id: 'status', name: 'Status', type: 'status', options: ['Not started', 'In progress', 'Done'] },
        ],
      });
      await refreshDatabases();
      await refreshPages(false);
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
    }
  };

  const saveBlock = async (
    target: PageDetail,
    id: string, content: string, kind?: BlockKind, checked?: boolean, expectedRevision?: number,
    data?: Record<string, unknown>,
  ): Promise<number> => {
    // Zero-width markers used only as live typing anchors (inline markdown
    // conversion) never enter stored content.
    content = content.replace(/\u200B/g, '');
    const pageId = target.page.id;
    beginSave();
    try {
      let before: BlockRecord;
      try {
        before = await api.blocks.get(id);
      } catch (error) {
        if (isMissingBlockError(error)) return 0;
        throw error;
      }
      // Clearing the last characters of a new page produced a stale revision
      // (the editor re-renders into its blank state mid-save). An empty paragraph
      // has no concurrent content to protect, so save against the fresh revision.
      const emptyDraft = !content.replace(/<[^>]*>/g, '').trim();
      const revision = emptyDraft ? before.revision : expectedRevision;
      const updated = await api.blocks.update(id, { content, kind, checked, data, expectedRevision: revision });
      const needsFullPageRefresh = updated.kind === 'syncedBlock' || Boolean(updated.data?.syncGroupId);
      if (needsFullPageRefresh) {
        try {
          const fresh = await api.pages.get(pageId);
          applyFreshDetail(fresh);
        } catch (error) {
          showNotice(`Saved locally. The page preview will refresh on the next poll: ${error instanceof Error ? error.message : String(error)}`);
        }
      } else {
        applyDetailPatch(pageId, (current) => ({
          ...current,
          blocks: current.blocks.some((block) => block.id === updated.id)
            ? current.blocks.map((block) => block.id === updated.id ? updated : block)
            : [...current.blocks, updated],
        }));
      }
      return updated.revision;
    } catch (error) {
      // The block disappeared mid-save (removed elsewhere). Nothing to write.
      if (isMissingBlockError(error)) return 0;
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(/changed in another window|conflict/i.test(message) ? `CONFLICT: ${message}` : message);
    } finally {
      endSave();
    }
  };

  const moveBlock = async (target: PageDetail, id: string, afterId: string | null, options?: BlockMoveOptions): Promise<void> => {
    const pageId = target.page.id;
    try {
      document.dispatchEvent(new Event('al-dafter:flush-blocks'));
      let moveOptions = options;
      if (options?.data) {
        let latest: BlockRecord;
        try {
          latest = await api.blocks.get(id);
        } catch (error) {
          if (isMissingBlockError(error)) { await refreshActiveDetail(pageId); return; }
          throw error;
        }
        const data = { ...latest.data };
        for (const key of ['columnListId', 'columnId'] as const) {
          if (!(key in options.data)) continue;
          const value = options.data[key];
          if (typeof value === 'string' && value) data[key] = value;
          else delete data[key];
        }
        moveOptions = { ...options, data, expectedRevision: latest.revision };
      }
      await api.blocks.move(id, afterId, moveOptions);
      const fresh = await api.pages.get(pageId);
      applyFreshDetail(fresh);
      recordOperation({
        undo: async () => {
          let latest: BlockRecord;
          try {
            latest = await api.blocks.get(id);
          } catch (error) {
            if (isMissingBlockError(error)) { await refreshActiveDetail(pageId); return; }
            throw error;
          }
          await api.blocks.move(id, afterId, { ...options, expectedRevision: latest.revision });
          await refreshActiveDetail(pageId);
        },
        redo: async () => {
          let latest: BlockRecord;
          try {
            latest = await api.blocks.get(id);
          } catch (error) {
            if (isMissingBlockError(error)) { await refreshActiveDetail(pageId); return; }
            throw error;
          }
          await api.blocks.move(id, moveOptions?.beforeId ? null : afterId, { ...moveOptions, expectedRevision: latest.revision });
          await refreshActiveDetail(pageId);
        },
      });
    } catch (error) {
      if (isMissingBlockError(error)) return;
      showError(error instanceof Error ? error.message : String(error));
    }
  };

  const deleteBlock = async (target: PageDetail, id: string): Promise<void> => {
    const pageId = target.page.id;
    try {
      let before: BlockRecord;
      try {
        before = await api.blocks.get(id);
      } catch (error) {
        if (isMissingBlockError(error)) { await refreshActiveDetail(pageId); return; }
        throw error;
      }
      const index = target.blocks.findIndex((block) => block.id === id);
      const previousId = index > 0 ? target.blocks[index - 1]?.id ?? null : null;
      await api.blocks.delete(id);
      const fresh = await api.pages.get(pageId);
      applyFreshDetail(fresh);
      let restoredId: string | null = null;
      recordOperation({
        undo: async () => {
          const [restored] = await api.blocks.insert(pageId, [{
            kind: before.kind,
            content: before.content,
            checked: before.checked,
            data: before.data,
            afterId: previousId,
          }]);
          restoredId = restored?.id ?? null;
          await refreshActiveDetail(pageId);
        },
        redo: async () => {
          if (restoredId) await api.blocks.delete(restoredId);
          await refreshActiveDetail(pageId);
        },
      });
    } catch (error) {
      if (isMissingBlockError(error)) return;
      showError(error instanceof Error ? error.message : String(error));
    }
  };

  const duplicateBlock = async (target: PageDetail, id: string): Promise<void> => {
    const pageId = target.page.id;
    try {
      document.dispatchEvent(new Event('al-dafter:flush-blocks'));
      const freshSource = await api.pages.get(pageId);
      const source = freshSource.blocks.find((block) => block.id === id);
      if (!source) return;
      const [duplicate] = await api.blocks.insert(pageId, [{
        kind: source.kind,
        content: source.content,
        checked: source.checked,
        data: source.data,
        afterId: source.id,
      }]);
      const fresh = await api.pages.get(pageId);
      applyFreshDetail(fresh);
        if (isDetailTargetActive(pageId)) setFocusBlockId(duplicate?.id ?? null);
      await refreshPages(false);
      if (duplicate) {
        const duplicated = duplicate;
        recordOperation({
          undo: async () => {
            await api.blocks.delete(duplicated.id);
            await refreshActiveDetail(pageId);
          },
          redo: async () => {
            await api.blocks.insert(pageId, [{
              kind: source.kind,
              content: source.content,
              checked: source.checked,
              data: source.data,
              afterId: source.id,
            }]);
            await refreshActiveDetail(pageId);
          },
        });
      }
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
    }
  };

  // Editor callbacks bound to the page they edit: the open page (detail) or a peeked page (peekDetail).
  const bindEditorHandlers = (target: PageDetail | null) => ({
    onTitleSave: (title: string, icon: string) => (target ? saveTitle(target, title, icon) : Promise.resolve()),
    onCoverSave: (cover: string | null, coverPosition: string | null) => (target ? saveCover(target, cover, coverPosition) : Promise.resolve()),
    onInsert: (afterId: string | null, kind?: BlockKind, data?: Record<string, unknown>) => (target ? insertBlock(target, afterId, kind, data) : Promise.resolve(null)),
    onInsertBatch: (blocks: NewBlockInput[]) => (target ? insertBlocksBatch(target, blocks) : Promise.resolve(null)),
    onInsertBlocks: (blocks: NewBlockInput[]) => (target ? insertBlocks(target, blocks) : Promise.resolve()),
    onCreateChildPage: () => (target ? createChildPage(target) : Promise.resolve(null)),
    onCreateDatabase: (viewType?: DatabaseViewType) => (target ? createPageDatabase(target, viewType) : Promise.resolve()),
    onSaveBlock: (id: string, content: string, kind?: BlockKind, checked?: boolean, expectedRevision?: number, data?: Record<string, unknown>) =>
      (target ? saveBlock(target, id, content, kind, checked, expectedRevision, data) : Promise.resolve(0)),
    onMoveBlock: (id: string, afterId: string | null, options?: BlockMoveOptions) => (target ? moveBlock(target, id, afterId, options) : Promise.resolve()),
    onDeleteBlock: (id: string) => (target ? deleteBlock(target, id) : Promise.resolve()),
    onDuplicateBlock: (id: string) => (target ? duplicateBlock(target, id) : Promise.resolve()),
    onPageDrop: (pageId: string, afterBlockId: string | null) => (target ? dropSidebarPageIntoEditor(target.page.id, pageId, afterBlockId) : undefined),
  });

  // The topbar 💬 button must always open the inline comment bar, even when
  const openDiscussionsSidebar = useCallback((focusId?: string): void => {
    if (!detail) return;
    setFocusDiscussionId(focusId ?? null);
    setDiscussionsSidebarOpen(true);
  }, [detail]);

  const copyPageLinkById = async (pageId: string): Promise<void> => {
    const link = `${window.location.href.split('#')[0]}#page=${encodeURIComponent(pageId)}`;
    try {
      await navigator.clipboard.writeText(link);
      showNotice('Local page link copied.');
    } catch {
      showError('Could not copy the local page link.');
    }
  };

  const copyPageLink = async (): Promise<void> => {
    if (detail) await copyPageLinkById(detail.page.id);
  };

  const copyPageContents = async (): Promise<void> => {
    if (!detail) return;
    const pageId = detail.page.id;
    try {
      document.dispatchEvent(new Event('al-dafter:flush-blocks'));
      await pageMutationRef.current;
      const fresh = await api.pages.get(pageId);
      await navigator.clipboard.writeText(pageToMarkdown(fresh));
      showNotice('Page contents copied.');
    } catch {
      showError('Could not copy the page contents. Try Export & help instead.');
    }
  };

  const duplicatePage = async (pageId: string, options?: { navigate?: boolean }): Promise<string | null> => {
    const lockedSection = getLockedSectionForPage(pageId, pagesRef.current, settingsRef.current.sidebarGroups, unlockedSectionsRef.current);
    if (lockedSection) {
      requestUnlockSection(lockedSection, () => { void duplicatePage(pageId, options); }, `Unlock "${lockedSection.name}" before duplicating its page.`);
      return null;
    }
    const navigate = options?.navigate !== false;
    let source = await api.pages.get(pageId);
    let createdId: string | null = null;
    beginSave();
    try {
      if (detail?.page.id === pageId) document.dispatchEvent(new Event('al-dafter:flush-blocks'));
      await pageMutationRef.current;
      source = await api.pages.get(pageId);
      const created = await api.pages.create({
        title: `${source.page.title} copy`,
        icon: source.page.icon,
        parentId: source.page.parentId,
      });
      createdId = created.page.id;
      for (let offset = 0; offset < source.blocks.length; offset += 200) {
        await api.blocks.insert(createdId, source.blocks.slice(offset, offset + 200).map((block) => ({
          kind: block.kind,
          content: block.content,
          checked: block.checked,
          data: block.data,
        })));
      }
      const sourceDatabase = databases.find((database) => database.pageId === source.page.id);
      if (sourceDatabase) {
        const databaseDetail = await api.databases.get(sourceDatabase.id);
        await api.databases.create({
          name: `${sourceDatabase.name} copy`,
          description: sourceDatabase.description,
          icon: sourceDatabase.icon,
          pageId: createdId,
          viewType: sourceDatabase.viewType,
          viewConfig: sourceDatabase.viewConfig,
          columns: sourceDatabase.columns,
          rows: databaseDetail.rows.map((row) => row.cells),
        });
      }
      let duplicatedPage = created.page;
      if (source.page.cover || source.page.fontStyle !== 'default' || source.page.smallText || source.page.fullWidth) {
        duplicatedPage = await api.pages.update(createdId, {
          cover: source.page.cover,
          coverPosition: source.page.coverPosition,
          fontStyle: source.page.fontStyle,
          smallText: source.page.smallText,
          fullWidth: source.page.fullWidth,
          pageDiscussions: source.page.pageDiscussions,
          showBacklinks: source.page.showBacklinks,
          layout: source.page.layout,
          expectedRevision: duplicatedPage.revision,
        });
      }
      const fresh = await api.pages.get(createdId);
      if (navigate) {
        addTab('page', createdId);
        recordHistory('page', createdId);
        pageRequestRef.current += 1;
        activePageIdRef.current = createdId;
        setDetail(fresh);
        setView({ kind: 'page', id: createdId });
        setEditorEpoch((value) => value + 1);
        setFocusTitleId(createdId);
        changeEditorDirty(false);
        closeMobileSidebar();
      }
      await Promise.all([refreshPages(false), refreshDatabases()]);
      showNotice('Page duplicated.');
      return createdId;
    } catch (error) {
      if (createdId) await api.pages.trash(createdId).catch(() => undefined);
      showError(error instanceof Error ? error.message : String(error));
      return null;
    } finally {
      endSave();
    }
  };

  const duplicateCurrentPage = async (): Promise<void> => {
    if (detail) await duplicatePage(detail.page.id);
  };

  const renamePage = async (pageId: string): Promise<void> => {
    const lockedSection = getLockedSectionForPage(pageId, pagesRef.current, settingsRef.current.sidebarGroups, unlockedSectionsRef.current);
    if (lockedSection) {
      requestUnlockSection(lockedSection, () => { void renamePage(pageId); }, `Unlock "${lockedSection.name}" before renaming its page.`);
      return;
    }
    await openPage(pageId);
    setFocusTitleId(pageId);
  };

  const movePage = async (pageId: string, parentId: string | null, position?: number | null): Promise<void> => {
    const sourceLocked = getLockedSectionForPage(pageId, pagesRef.current, settingsRef.current.sidebarGroups, unlockedSectionsRef.current);
    if (sourceLocked) {
      requestUnlockSection(sourceLocked, () => { void movePage(pageId, parentId, position); }, `Unlock "${sourceLocked.name}" before moving its page.`);
      return;
    }
    const targetLocked = parentId ? getLockedSectionForPage(parentId, pagesRef.current, settingsRef.current.sidebarGroups, unlockedSectionsRef.current) : null;
    if (targetLocked) {
      requestUnlockSection(targetLocked, () => { void movePage(pageId, parentId, position); }, `Unlock "${targetLocked.name}" before moving a page into it.`);
      return;
    }
    try {
      await performPageMove(pageId, parentId, position);
      showNotice('Page moved.');
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
      throw error;
    }
  };

  const performPageMove = async (pageId: string, parentId: string | null, position?: number | null): Promise<void> => {
    const move = pageMutationRef.current.then(() => api.pages.move(pageId, parentId, position ?? null));
    pageMutationRef.current = move.then(() => undefined, () => undefined);
    const page = await move;
    if (activePageIdRef.current === pageId) {
      setDetail((current) => current?.page.id === pageId ? { ...current, page } : current);
    }
    await refreshPages(false);
  };

  const assignPagesToSection = async (ids: string[], groupId: string): Promise<void> => {
    await updateSidebarGroups((groups) => groups.map((group) => {
      const pageIds = group.pageIds.filter((id) => !ids.includes(id));
      return groupId !== '__other' && group.id === groupId
        ? { ...group, pageIds: [...new Set([...pageIds, ...ids])] }
        : { ...group, pageIds };
    }));
  };

  const moveCurrentPage = async (parentId: string | null): Promise<void> => {
    if (detail) await movePage(detail.page.id, parentId);
  };

  const trashPages = async (ids: string[]): Promise<void> => {
    if (ids.length === 0) return;
    const locked = ids.map((id) => getLockedSectionForPage(id, pagesRef.current, settingsRef.current.sidebarGroups, unlockedSectionsRef.current)).find(Boolean);
    if (locked) {
      requestUnlockSection(locked, () => { void trashPages(ids); }, `Unlock "${locked.name}" before moving its pages to Trash.`);
      return;
    }
    try {
      for (const id of ids) await api.pages.trash(id);
      const remaining = await api.pages.list(false);
      await refreshPages();
      await navigateAfterRemovingPages(new Set(ids), remaining);
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
    }
  };

  const movePagesToSection = async (ids: string[], groupId: string, position?: number | null): Promise<void> => {
    if (ids.length === 0) return;
    const lockedSource = ids.map((id) => getLockedSectionForPage(id, pagesRef.current, settingsRef.current.sidebarGroups, unlockedSectionsRef.current)).find(Boolean);
    if (lockedSource) {
      requestUnlockSection(lockedSource, () => { void movePagesToSection(ids, groupId, position); }, `Unlock "${lockedSource.name}" before moving its pages.`);
      return;
    }
    const targetGroup = groupId === '__other' ? undefined : settingsRef.current.sidebarGroups.find((item) => item.id === groupId);
    if (targetGroup?.passwordLock && unlockedSectionsRef.current.get(targetGroup.id) !== targetGroup.passwordLock.updatedAt) {
      requestUnlockSection(targetGroup, () => { void movePagesToSection(ids, groupId, position); }, `Unlock "${targetGroup.name}" before moving pages into it.`);
      return;
    }
    try {
      for (const id of ids) await performPageMove(id, null, position);
      await assignPagesToSection(ids, groupId);
      showNotice(groupId === '__other' ? 'Page removed from section.' : 'Pages moved to section.');
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
    }
  };

  /** An inline subpage block dragged out of the editor back into the Sidebar. */
  const relocateEditorPage = async (payload: PageDragPayload, parentId: string | null, position?: number | null, groupId?: string | null): Promise<void> => {
    const lockedDragged = getLockedSectionForPage(payload.pageId, pagesRef.current, settingsRef.current.sidebarGroups, unlockedSectionsRef.current);
    if (lockedDragged) {
      requestUnlockSection(lockedDragged, () => { void relocateEditorPage(payload, parentId, position, groupId); }, `Unlock "${lockedDragged.name}" before moving this page.`);
      return;
    }
    if (parentId) {
      const lockedParent = getLockedSectionForPage(parentId, pagesRef.current, settingsRef.current.sidebarGroups, unlockedSectionsRef.current);
      if (lockedParent) {
        requestUnlockSection(lockedParent, () => { void relocateEditorPage(payload, parentId, position, groupId); }, `Unlock "${lockedParent.name}" before moving a page into it.`);
        return;
      }
    }
    if (groupId) {
      const targetGroup = settingsRef.current.sidebarGroups.find((item) => item.id === groupId);
      if (targetGroup?.passwordLock && !isSectionUnlocked(targetGroup, unlockedSectionsRef.current)) {
        requestUnlockSection(targetGroup, () => { void relocateEditorPage(payload, parentId, position, groupId); }, `Unlock "${targetGroup.name}" before moving a page into it.`);
        return;
      }
    }
    try {
      let moved = false;
      if (payload.pageId !== parentId) { await performPageMove(payload.pageId, parentId, position); moved = true; }
      if (groupId) await assignPagesToSection([payload.pageId], groupId);
      if (payload.sourceBlockId) {
        if (payload.sourcePageId) {
          const source = await api.pages.get(payload.sourcePageId);
          // The BlockNote id can differ from the stored record id after a
          // reconciliation, so match the inline page block by its page id too.
          const stale = source.blocks.filter((block) => block.kind === 'page'
            && (block.id === payload.sourceBlockId || block.data.pageId === payload.pageId));
          for (const block of stale) {
            try { await api.blocks.delete(block.id); } catch { /* block already gone */ }
          }
          const fresh = await api.pages.get(payload.sourcePageId);
          if (activePageIdRef.current === payload.sourcePageId) { applyFreshDetail(fresh); setEditorEpoch((value) => value + 1); }
        }
      }
      await refreshPages(false);
      if (!moved) showNotice('Page moved.');
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
    }
  };

  /** A Sidebar page dragged into the open editor: become a child + inline page block at the drop slot. */
  const dropSidebarPageIntoEditor = async (targetPageId: string, pageId: string, afterBlockId: string | null): Promise<void> => {
    if (pageId === targetPageId || isDescendantOf(targetPageId, pageId, pages)) {
      showError('A page cannot be moved inside itself.');
      return;
    }
    const lockedSource = getLockedSectionForPage(pageId, pagesRef.current, settingsRef.current.sidebarGroups, unlockedSectionsRef.current);
    if (lockedSource) {
      requestUnlockSection(lockedSource, () => { void dropSidebarPageIntoEditor(targetPageId, pageId, afterBlockId); }, `Unlock "${lockedSource.name}" before moving this page.`);
      return;
    }
    const lockedTarget = getLockedSectionForPage(targetPageId, pagesRef.current, settingsRef.current.sidebarGroups, unlockedSectionsRef.current);
    if (lockedTarget) {
      requestUnlockSection(lockedTarget, () => { void dropSidebarPageIntoEditor(targetPageId, pageId, afterBlockId); }, `Unlock "${lockedTarget.name}" before moving pages into it.`);
      return;
    }
    const targetLocked = Boolean(
      pages.find((item) => item.id === targetPageId)?.locked
      || (detailRef.current?.page.id === targetPageId && detailRef.current.page.locked)
      || (peekDetail?.page.id === targetPageId && peekDetail.page.locked),
    );
    if (targetLocked) {
      showError('This page is locked. Unlock it before editing.');
      return;
    }
    try {
      await performPageMove(pageId, targetPageId);
      await api.blocks.insert(targetPageId, [{
        kind: 'page',
        data: { pageId },
        ...(afterBlockId ? { afterId: afterBlockId } : {}),
      }]);
      const fresh = await api.pages.get(targetPageId);
      applyFreshDetail(fresh);
      setEditorEpoch((value) => value + 1);
      await refreshPages(false);
      showNotice('Page moved into this page.');
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
    }
  };

  const unlockedPages = useMemo(
    () => pages.filter((page) => !getLockedSectionForPage(page.id, pages, settings.sidebarGroups, unlockedSections)),
    [pages, settings.sidebarGroups, unlockedSections],
  );
  const unlockedDatabases = useMemo(
    () => databases.filter((database) => !getLockedSectionForDatabase(database, pages, settings.sidebarGroups, unlockedSections)),
    [databases, pages, settings.sidebarGroups, unlockedSections],
  );
  const unlockedGroups = useMemo(
    () => settings.sidebarGroups.filter((group) => !group.passwordLock || isSectionUnlocked(group, unlockedSections)),
    [settings.sidebarGroups, unlockedSections],
  );
  const unlockedTrashedPages = useMemo(() => {
    const combined = [...pages, ...trashedPages];
    return trashedPages.filter((page) => !getLockedSectionForPage(page.id, combined, settings.sidebarGroups, unlockedSections));
  }, [pages, settings.sidebarGroups, trashedPages, unlockedSections]);
  // Multi-tab scroll memory (bounded LRU, max 32 tabs). Inactive tabs never mount
  // editors/DOM trees (automatic background tab hibernation), while returning to
  // an open tab restores its exact scroll position smoothly once content lays out.
  const activeViewKey = view
    ? (view.kind === 'page' || view.kind === 'database' ? `${view.kind}:${view.id}` : `${view.kind}:${view.kind}`)
    : '';
  const isViewReady = Boolean(activeViewKey) && (view?.kind !== 'page' || detail?.page.id === view.id);
  activeViewKeyRef.current = activeViewKey;
  isViewReadyRef.current = isViewReady;

  useEffect(() => {
    const scroller = mainScrollRef.current;
    if (!scroller) return;
    const onScroll = (): void => {
      if (!isViewReadyRef.current || restoringScrollRef.current) return;
      rememberTabScroll(activeViewKeyRef.current, scroller.scrollTop);
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => scroller.removeEventListener('scroll', onScroll);
  }, [rememberTabScroll, loading]);

  useEffect(() => {
    const scroller = mainScrollRef.current;
    if (!scroller || !isViewReady || !activeViewKey) return;
    const savedTop = tabScrollRef.current.get(activeViewKey) ?? 0;
    if (savedTop <= 0) {
      restoringScrollRef.current = true;
      scroller.scrollTop = 0;
      const frame = window.requestAnimationFrame(() => { restoringScrollRef.current = false; });
      return () => { window.cancelAnimationFrame(frame); restoringScrollRef.current = false; };
    }
    restoringScrollRef.current = true;
    let done = false;
    let observer: ResizeObserver | null = null;
    const stop = (): void => {
      if (done) return;
      done = true;
      restoringScrollRef.current = false;
      observer?.disconnect();
      observer = null;
      scroller.removeEventListener('wheel', stop);
      scroller.removeEventListener('pointerdown', stop);
      scroller.removeEventListener('touchstart', stop);
    };
    const applyScroll = (): void => {
      if (done) return;
      scroller.scrollTop = savedTop;
      const maxTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      if (maxTop >= savedTop - 2 && Math.abs(scroller.scrollTop - savedTop) <= 2) {
        stop();
      }
    };
    scroller.addEventListener('wheel', stop, { passive: true });
    scroller.addEventListener('pointerdown', stop, { passive: true });
    scroller.addEventListener('touchstart', stop, { passive: true });
    const frame1 = window.requestAnimationFrame(() => {
      applyScroll();
      if (!done && typeof ResizeObserver !== 'undefined') {
        observer = new ResizeObserver(applyScroll);
        const child = scroller.firstElementChild;
        if (child) observer.observe(child);
        observer.observe(scroller);
      }
    });
    const timer = window.setTimeout(() => { applyScroll(); stop(); }, 450);
    return () => {
      window.cancelAnimationFrame(frame1);
      window.clearTimeout(timer);
      stop();
    };
  }, [activeViewKey, isViewReady, editorEpoch]);
  const favoritePages = useMemo(() => unlockedPages.filter((page) => page.favorite), [unlockedPages]);
  const currentDatabase = view?.kind === 'database'
    ? databases.find((database) => database.id === view.id) ?? null
    : null;
  const pageDatabase = detail
    ? databases.find((database) => database.pageId === detail.page.id) ?? null
    : null;
  const peekDatabase = peekDetail
    ? databases.find((database) => database.pageId === peekDetail.page.id) ?? null
    : null;
  const currentTitle = view?.kind === 'page'
    ? detail?.page.title ?? 'Page'
    : view?.kind === 'database'
      ? currentDatabase?.name ?? 'Database'
      : view?.kind === 'settings' ? 'Settings'
        : view?.kind === 'favorites' ? 'Favorites'
          : view?.kind === 'trash' ? 'Trash'
            : view?.kind === 'meetings' ? 'Meetings'
              : view?.kind === 'graph' ? 'Graph'
                : view?.kind === 'library' ? 'Library' : 'Home';

  const currentWordCount = useMemo(() => {
    if (!detail) return 0;
    const text = detail.blocks.map((block) => block.content.replace(/<[^>]*>/g, ' ')).join(' ').trim();
    return text ? text.split(/\s+/).length : 0;
  }, [detail]);

  const tabItems: WorkspaceTabItem[] = tabs.map((tab) => {
    const active = viewMatchesTab(view, tab);
    if (tab.kind === 'page') {
      const page = pages.find((item) => item.id === tab.id) ?? (active && detail?.page.id === tab.id ? detail.page : undefined);
      return { key: `page:${tab.id}`, title: page?.title || 'Untitled', icon: page?.icon || 'file-text', active };
    }
    if (tab.kind === 'database') {
      const database = databases.find((item) => item.id === tab.id);
      return { key: `database:${tab.id}`, title: database?.name || 'Database', icon: database?.icon || 'table-2', active };
    }
    const labels: Record<Exclude<TabKind, 'page' | 'database'>, { title: string; icon: string }> = {
      home: { title: 'Home', icon: 'home' },
      graph: { title: 'Graph', icon: 'network' },
      favorites: { title: 'Favorites', icon: 'star' },
      trash: { title: 'Trash', icon: 'trash-2' },
      meetings: { title: 'Meetings', icon: 'calendar-days' },
      library: { title: 'Library', icon: 'book-open' },
    };
    return { key: `${tab.kind}:${tab.id}`, ...labels[tab.kind], active };
  });

  const activeTabId = tabItems.find((item) => item.active)?.key;
  const content = (() => {
    if (view?.kind === 'page' && detail) {
      return (
        <Editor
          key={`${detail.page.id}-${editorEpoch}`}
          detail={detail} pages={pages} databases={databases} profileName={settings.profileName} database={pageDatabase} saving={saving}
          focusTitle={focusTitleId === detail.page.id} focusBlockId={focusBlockId}
          onFocused={() => setFocusBlockId(null)} onDirtyChange={changeEditorDirty}
          {...bindEditorHandlers(detail)}
          onRecordEdit={recordBlockEdit}
          commentsRequest={commentsRequest} onConsumeCommentsRequest={consumeCommentsRequest} onCommentCountChange={setCommentCount}
          onOpenPage={(id) => void openPage(id)} onOpenDatabase={openDatabase} onOpenPeek={(id, mode, nav, databaseId) => void openPeek(id, mode, nav, { databaseId })} activePeekPageId={peek?.pageId ?? null} onError={showError} onNotice={showNotice}
          onRefreshPages={async () => { await refreshPages(false); }}
          onDuplicatePage={(id) => duplicatePage(id, { navigate: false })}
          onDatabaseChanged={async () => { await Promise.all([refreshDatabases(), refreshPages(false)]); }}
          onCustomizeLayout={(anchor) => setCustomizeLayoutFor({ pageId: detail.page.id, anchor })}
          onImport={() => openSettings('import')}
          isPageLocked={isPageLocked}
          onRequireUnlockPage={requireUnlockPage}
        />
      );
    }
    if (view?.kind === 'page') return <div className="view-loading">Opening page…</div>;
    if (view?.kind === 'database' && currentDatabase) {
      return (
        <Suspense fallback={<div className="view-loading">Loading database…</div>}>
          <DatabaseView key={currentDatabase.id} databaseId={currentDatabase.id} onError={showError} onChanged={async () => { await Promise.all([refreshDatabases(), refreshPages(false)]); }} onOpenPage={(id) => void openPage(id)} onOpenDatabase={openDatabase} onOpenPeek={(id, mode, nav, databaseId) => void openPeek(id, mode, nav, { databaseId })} activePeekPageId={peek?.pageId ?? null} profileName={settings.profileName} isPageLocked={isPageLocked} onRequireUnlockPage={requireUnlockPage}
            onCustomizeLayout={currentDatabase.pageId ? () => setCustomizeLayoutFor({ pageId: currentDatabase.pageId!, anchor: { left: window.innerWidth / 2 - 160, top: 120 } }) : undefined} />
        </Suspense>
      );
    }
    if (view?.kind === 'graph') {
      const unlockedGraphSections = settings.sidebarGroups.filter((group) => !group.passwordLock || isSectionUnlocked(group, unlockedSections));
      return (
        <Suspense fallback={<div className="view-loading">Loading graph…</div>}>
          <GraphView
            pages={unlockedPages.filter((page) => !page.hiddenInTree)}
            sections={unlockedGraphSections}
            graphSettings={settings.graphSettings}
            onGraphSettingsChange={(patch) => void updateSettings((current) => ({
              graphSettings: { ...(current.graphSettings ?? DEFAULT_SETTINGS.graphSettings!), ...patch },
            }))}
            onOpenPage={(id) => void openPage(id)}
            onError={showError}
          />
        </Suspense>
      );
    }
    if (view?.kind === 'meetings') {
      return (
        <Suspense fallback={<div className="view-loading">Loading meetings…</div>}>
          <MeetingsView
            pages={unlockedPages}
            events={calendarEvents}
            onOpenPage={(id) => void openPage(id)}
            onCreateLinkedPage={openOrCreateLinkedMeetingPage}
            onSaveEvent={saveCalendarEvent}
            onDeleteEvent={deleteCalendarEvent}
            onToggleReminderComplete={toggleReminderComplete}
            onOpenRingtoneSettings={() => openSettings('ringtones')}
            onError={showError}
          />
        </Suspense>
      );
    }
    if (view?.kind === 'library') {
      return (
        <Suspense fallback={<div className="view-loading">Loading library…</div>}>
          <LibraryView
            pages={unlockedPages} databases={unlockedDatabases} groups={unlockedGroups}
            onOpenPage={(id) => void openPage(id)} onOpenDatabase={openDatabase}
            onCreatePage={() => void createPage('', null)}
            onTrashPages={trashPages} onToggleFavorite={toggleFavoritePage}
            onMoveToSection={movePagesToSection} onNotice={showNotice}
          />
        </Suspense>
      );
    }
    if (view?.kind === 'favorites' || view?.kind === 'trash') {
      return (
        <PageListView
          kind={view.kind} pages={view.kind === 'trash' ? unlockedTrashedPages : favoritePages}
          isPageLocked={isPageLocked}
          onOpenPage={(id) => void openPage(id)} onRestore={restorePage}
          onDelete={deletePage} onEmptyTrash={emptyTrash}
          onClose={() => { void openLandingView(); }}
        />
      );
    }
    return (
      <HomeView
        settings={settings} pages={pages} databases={databases} profileName={settings.profileName}
        unlockedSections={unlockedSections}
        onOpenPage={(id) => void openPage(id)} onOpenDatabase={openDatabase}
        onNewPage={() => void createPage()} onSearch={() => setSearchOpen(true)}
        onOpenHomeSettings={() => openSettings('home')}
        onArchiveQuickNotes={(noteText) => archiveQuickNotes({ manual: true, noteText })}
        onSettings={updateSettings} onError={showError}
      />
    );
  })();

  const peekSourceDatabase = peek?.databaseId ? databases.find((item) => item.id === peek.databaseId) ?? null : null;
  const peekDatabaseDefault: DatabasePeekDefault | undefined = peekSourceDatabase
    ? (() => {
      const cfg = (peekSourceDatabase.viewConfig ?? {}) as Record<string, unknown>;
      const raw = cfg.peekMode;
      if (raw === 'side' || raw === 'center' || raw === 'full') return raw;
      return peekSourceDatabase.viewType === 'gallery' ? 'center' : 'side';
    })()
    : undefined;

  const updateDatabasePeekDefault = useCallback(async (databaseId: string, nextMode: DatabasePeekDefault): Promise<void> => {
    const db = databasesRef.current.find((item) => item.id === databaseId);
    if (!db) return;
    try {
      const existingConfig = (db.viewConfig ?? {}) as Record<string, unknown>;
      const existingViews = Array.isArray(existingConfig.views) ? existingConfig.views as Array<Record<string, unknown>> : null;
      const activeViewId = typeof existingConfig.activeViewId === 'string' ? existingConfig.activeViewId : existingViews?.[0]?.id;
      const nextViews = existingViews
        ? existingViews.map((entry) => entry.id === activeViewId
          ? { ...entry, config: { ...(entry.config as Record<string, unknown> | undefined ?? {}), peekMode: nextMode } }
          : entry)
        : undefined;
      await api.databases.setView(databaseId, db.viewType, {
        ...existingConfig,
        peekMode: nextMode,
        ...(nextViews ? { views: nextViews } : {}),
      });
      await refreshDatabases();
      showNotice(`Default open mode set to ${nextMode === 'side' ? 'Side peek' : nextMode === 'center' ? 'Center peek' : 'Full page'}.`);
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
    }
  }, [refreshDatabases, showError, showNotice]);

  const peekBody = peek ? (
    <>
      {peek.mode === 'side' && (
        <div
          className="peek-resizer" role="separator" aria-label="Resize Side Peek" aria-orientation="vertical" tabIndex={0}
          onPointerDown={(event) => {
            event.preventDefault();
            peekResizeRef.current = { startX: event.clientX, startWidth: peekWidth };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            const resize = peekResizeRef.current;
            if (!resize) return;
            const sign = document.documentElement.dir === 'rtl' ? -1 : 1;
            const next = Math.max(25, Math.min(75, resize.startWidth + sign * (resize.startX - event.clientX) / window.innerWidth * 100));
            setPeekWidth(next);
          }}
          onPointerUp={() => { peekResizeRef.current = null; }}
          onPointerCancel={() => { peekResizeRef.current = null; }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
              event.preventDefault(); setPeekWidth((width) => Math.max(25, Math.min(75, width + (event.key === 'ArrowLeft' ? 2 : -2))));
            }
          }}
        />
      )}
      <PeekHeader
        mode={peek.mode}
        pageId={peek.pageId}
        page={peekDetail?.page ?? null}
        pages={pages}
        isNew={Boolean(peek.isNew)}
        nav={peek.nav}
        isPageLocked={isPageLocked}
        onMenuOpenChange={setPeekMenuOpen}
        onClose={closePeek}
        onOpenFullPage={() => void openPage(peek.pageId)}
        onOpenNewTab={() => void openPage(peek.pageId)}
        onSwitchMode={switchPeekMode}
        onNavigateSibling={peek.nav && peek.nav.length > 1
          ? (targetId) => void openPeek(targetId, peek.mode, peek.nav, { databaseId: peek.databaseId })
          : undefined}
        onMoveToParent={movePeekPage}
        onShare={() => setShareTarget('peek')}
        onCopyLink={() => void copyPageLinkById(peek.pageId)}
        onToggleFavorite={() => void togglePeekFavorite()}
        onDuplicate={() => void duplicatePage(peek.pageId, { navigate: false })}
        onCustomizeLayout={(anchor) => setCustomizeLayoutFor({ pageId: peek.pageId, anchor })}
        onTrash={() => void trashPage(peek.pageId)}
        databaseDefaultPeekMode={peekDatabaseDefault}
        onChangeDatabaseDefaultPeekMode={peek.databaseId
          ? (nextMode) => void updateDatabasePeekDefault(peek.databaseId!, nextMode)
          : undefined}
      />
      <div className="peek-content">
        {peekDetail?.page.id === peek.pageId ? (
          <Editor
            key={`peek-${peekDetail.page.id}-${peekEpoch}`}
            detail={peekDetail} pages={pages} databases={databases} rowDatabaseId={peek.databaseId} profileName={settings.profileName} database={peekDatabase} saving={saving}
            focusTitle={false} focusBlockId={focusBlockId}
            onFocused={() => setFocusBlockId(null)} onDirtyChange={changeEditorDirty}
            {...bindEditorHandlers(peekDetail)}
            onRecordEdit={recordBlockEdit}
            commentsRequest={null} onCommentCountChange={() => undefined}
            onOpenPage={(id) => void openPage(id)} onOpenDatabase={openDatabase} onOpenPeek={(id, mode, nav, databaseId) => void openPeek(id, mode, nav, { databaseId })} activePeekPageId={peek?.pageId ?? null} onError={showError} onNotice={showNotice}
            onRefreshPages={async () => { await refreshPages(false); }}
            onDuplicatePage={(id) => duplicatePage(id, { navigate: false })}
            onDatabaseChanged={async () => { await Promise.all([refreshDatabases(), refreshPages(false)]); }}
            onCustomizeLayout={(anchor) => setCustomizeLayoutFor({ pageId: peekDetail.page.id, anchor })}
            onImport={() => openSettings('import')}
            isPageLocked={isPageLocked}
            onRequireUnlockPage={requireUnlockPage}
          />
        ) : <div className="view-loading">Opening page…</div>}
      </div>
    </>
  ) : null;
  const peekPanel = peek?.mode === 'side' ? (
    <section className="page-peek side-peek" aria-label="Side Peek">{peekBody}</section>
  ) : null;

  if (loading) {
    return (
      <div className="app-loading">
        <img src={logo} alt="AL-Dafter" />
        <strong>AL-Dafter</strong>
        <span>Opening your local workspace…</span>
      </div>
    );
  }

  const activeSpecial = settingsOpen
    ? 'settings'
    : view && ['home', 'favorites', 'trash', 'graph', 'meetings', 'library', 'settings'].includes(view.kind)
      ? view.kind as SpecialView : null;

  const isHubView = Boolean(view && ['home', 'graph', 'library', 'meetings', 'favorites', 'trash'].includes(view.kind));
  const topbarProps: React.ComponentProps<typeof Topbar> = {
    title: currentTitle, page: view?.kind === 'page' ? detail?.page ?? null : null, pages, groups: settings.sidebarGroups,
    viewKind: view?.kind ?? 'home', saving, editedAt: detail?.page.updatedAt ?? currentDatabase?.updatedAt ?? 0,
    favorite: detail?.page.favorite ?? false, commentCount, profileName: settings.profileName, discussionsOpen: discussionsSidebarOpen, wordCount: currentWordCount,
    canGoBack: navigationHistory.index > 0, canGoForward: navigationHistory.index >= 0 && navigationHistory.index < navigationHistory.entries.length - 1,
    canUndo: (view?.kind === 'page' && editorHistory.canUndo) || (historyVersion >= 0 && operationHistoryRef.current.canUndo),
    canRedo: (view?.kind === 'page' && editorHistory.canRedo) || (historyVersion >= 0 && operationHistoryRef.current.canRedo),
    sidebarCollapsed, mobileSidebarOpen,
    tabs: tabItems, onSelectTab: selectTab, onCloseTab: closeTab, onNewTab: () => setNewTabOpen(true),
    onSidebarPeekOpen: openSidebarPeek, onSidebarPeekClose: closeSidebarPeek,
    onBack: () => void goHistory(-1), onForward: () => void goHistory(1),
    onUndo: () => void undoOperation(), onRedo: () => void redoOperation(),
    onToggleSidebar: toggleSidebar, onOpenPage: (id) => void openPage(id), onShare: () => setShareTarget('main'), onCopyLink: () => void copyPageLink(),
    onCopyContents: () => void copyPageContents(), onFavorite: () => void toggleFavorite(),
    onDuplicate: () => void duplicateCurrentPage(), onMove: moveCurrentPage, isPageLocked, onRequireUnlockPage: requireUnlockPage,
    onAppearanceChange: updatePageAppearance, onToggleLock: togglePageLock,
    onCustomizeLayout: detail ? (anchor) => setCustomizeLayoutFor({ pageId: detail.page.id, anchor }) : undefined,
    onOpenGraph: () => openSpecial('graph'), onHome: () => openSpecial('home'), onOpenDiscussionsSidebar: openDiscussionsSidebar, onError: showError,
    onTrash: () => void trashCurrentPage(), onImport: () => openSettings('import'),
  };

  return (
    <CustomEmojiProvider settings={settings} onSettings={updateSettings} onNotice={showNotice} onError={showError}>
    <CoverAlbumProvider settings={settings} onSettings={updateSettings} onNotice={showNotice} onError={showError}>
    <RingtoneProvider settings={settings} onSettings={updateSettings} onNotice={showNotice} onError={showError}>
    <div
      className={`app-shell ${sidebarCollapsed ? 'sidebar-collapsed' : ''} ${peek ? `has-${peek.mode}-peek` : ''}`}
      style={{ '--peek-width': `${peekWidth}%` } as React.CSSProperties}
      data-modal-open={settingsOpen || shareOpen || searchOpen || Boolean(unlockPrompt) || Boolean(activeCalendarAlert) || peek?.mode === 'center' || Boolean(customizeLayoutFor) ? 'true' : 'false'}
      data-sidebar-home={settings.sidebarTabs.includes('home')}
      data-sidebar-graph={settings.sidebarTabs.includes('graph')}
      data-sidebar-favorites={settings.sidebarTabs.includes('favorites')}
      data-sidebar-private={settings.sidebarTabs.includes('private')}
      data-sidebar-locked={settings.sidebarShowLocked !== false}
      data-sidebar-databases={settings.sidebarTabs.includes('databases')}
    >
      <Sidebar
        pages={pages} databases={databases.filter((database) => !database.pageId)}
        currentPageId={null}
        currentDatabaseId={view?.kind === 'database' ? view.id : null}
        special={activeSpecial} collapsed={sidebarCollapsed} instantToggle={sidebarInstantToggle} mobileOpen={mobileSidebarOpen} peekOpen={sidebarPeekOpen}
        collapseSectionsOnStartup={settings.sidebarSectionsCollapsedOnStartup === true}
        settingsReady={!loading}
        onPeekOpen={openSidebarPeek} onPeekClose={closeSidebarPeek}
        workspaceName={settings.workspaceName} workspaceIcon={settings.workspaceIcon} groups={settings.sidebarGroups} unlockedSections={unlockedSections} onRequestUnlockSection={requestUnlockSection} onLockSection={lockSection} p2pStatus={p2pStatus}
        sidebarWidth={settings.sidebarWidth} onSidebarWidthChange={(width) => updateSettings({ sidebarWidth: width })}
        onToggle={toggleSidebar} onMobileClose={closeMobileSidebar}
        onOpenHome={() => openSpecial('home')} onOpenGraph={() => openSpecial('graph')} onOpenMeetings={() => openSpecial('meetings')} onOpenLibrary={() => openSpecial('library')} onOpenPage={(id) => void openPage(id)}
        onOpenDatabase={openDatabase} onOpenSettings={openSettings} onOpenTrash={() => openSpecial('trash')}
        onDeleteDatabase={deleteDatabase}
        onExport={() => setShareTarget('main')} onUseTemplate={(template: SidebarTemplate) => createPage(template.title, null, undefined, template.blocks)}
        onAddGroup={addSidebarGroup}
        onNewPage={(parentId, groupId) => void createPage('', parentId ?? null, groupId, undefined, Boolean(parentId))}
        onSearch={() => setSearchOpen(true)} onTrashPage={(id) => void trashPage(id)}
        onDuplicatePage={async (id) => { await duplicatePage(id); }} onMovePage={movePage} isPageLocked={isPageLocked} onRequireUnlockPage={requireUnlockPage} onRenamePage={renamePage}
        onMovePageToSection={(id, groupId, position) => movePagesToSection([id], groupId, position)}
        onEditorPageDrop={relocateEditorPage}
        onToggleFavorite={toggleFavoritePage} onCopyPageLink={copyPageLinkById} onError={showError}
        inboxItems={settings.inboxItems ?? []}
        onInboxItemsChange={(updater) => updateSettings((current) => ({ inboxItems: updater(current.inboxItems ?? []) }))}
      />
      {mobileSidebarOpen && <button type="button" className="sidebar-backdrop" aria-label="Close sidebar" onClick={closeMobileSidebar} />}

      <div className="workspace-column" data-mobile-hub={isMobileViewport && isHubView ? 'true' : undefined}>
        {isMobileViewport && isHubView && (
          <MobileTopPills
            active={view && view.kind !== 'page' && view.kind !== 'database' ? view.kind : null}
            inboxItems={settings.inboxItems ?? []}
            onInboxItemsChange={(updater) => updateSettings((current) => ({ inboxItems: updater(current.inboxItems ?? []) }))}
            onToggleSidebar={toggleSidebar}
            onOpenView={(id) => openSpecial(id as SpecialView)}
          />
        )}
        <Topbar row="tabs" {...topbarProps} />
        <div className="workspace-body">
          <main className="main-pane">
            <Topbar row="page" {...topbarProps} />
            <div ref={mainScrollRef} className="main-scroll" id="workspace-tabpanel" role="tabpanel" aria-labelledby={activeTabId ? workspaceTabId(activeTabId) : undefined}>{content}</div>
          </main>

          {discussionsSidebarOpen && view?.kind === 'page' && detail && (
            <CommentsPanel
              pageId={detail.page.id}
              profileName={settings.profileName}
              focusCommentId={focusDiscussionId}
              onClose={() => { setDiscussionsSidebarOpen(false); setFocusDiscussionId(null); }}
              onError={showError}
            />
          )}

          {peek?.mode === 'side' && peekPanel}
        </div>
      </div>

      {peek?.mode === 'center' && createPortal(
        <>
          {/* Center Peek is a preview surface, not a modal: keeping it out of a
              Radix Dialog lets nested popovers (cover, icon, selects) keep focus
              and close on their own Escape instead of dismissing the peek. */}
          <div className="center-peek-backdrop" onClick={closePeek} />
          <section className="page-peek center-peek" role="dialog" aria-label="Center Peek" aria-modal="false">{peekBody}</section>
        </>,
        document.body,
      )}

      {customizeLayoutFor && (() => {
        const target = customizeLayoutFor.pageId === detail?.page.id ? detail
          : customizeLayoutFor.pageId === peekDetail?.page.id ? peekDetail : null;
        if (!target) return null;
        const targetDatabase = databases.find((item) => item.pageId === target.page.id)
          ?? (view?.kind === 'database' ? currentDatabase ?? null : null);
        return (
          <Suspense fallback={null}>
            <LayoutEditor
              page={target.page} database={targetDatabase} pages={unlockedPages}
              onCancel={() => setCustomizeLayoutFor(null)}
              onApply={async (patch, viewConfig) => {
                await applyLayoutPatch(target.page.id, patch);
                if (targetDatabase && viewConfig) await saveDatabaseLayout(targetDatabase.id, viewConfig);
                setCustomizeLayoutFor(null);
              }}
              onError={showError}
            />
          </Suspense>
        );
      })()}

      {settingsOpen && (
        <SettingsView
          settings={settings} pages={pages.filter((page) => !page.hiddenInTree)} databases={databases} initialSection={settingsSection}
          unlockedSections={unlockedSections} onRequestUnlockSection={requestUnlockSection} onLockSection={lockSection}
          onSettings={updateSettings}
          onSidebarTabsChange={updateSidebarTabs} onSidebarGroupsChange={updateSidebarGroups}
          onDataChanged={refreshWorkspaceData}
          onArchiveQuickNotes={async () => { await archiveQuickNotes({ manual: true }); }}
          onOpenPage={(id) => { closeSettings(); void openPage(id); }}
          onClose={closeSettings}
          onError={showError} onNotice={showNotice}
          p2pStatus={p2pStatus} onP2PReconnect={reconnectP2P} onP2PForceSync={forceP2PSync}
        />
      )}
      {searchOpen && (
        <SearchDialog
          workspaceName={settings.workspaceName}
          pages={pages}
          groups={settings.sidebarGroups}
          databases={databases}
          unlockedSections={unlockedSections}
          onClose={() => setSearchOpen(false)}
          onOpenPage={(id) => void openPage(id)}
          onOpenDatabase={openDatabase}
        />
      )}
      {newTabOpen && (
        <NewTabDialog
          pages={pages} databases={databases} groups={settings.sidebarGroups} unlockedSections={unlockedSections}
          onClose={() => setNewTabOpen(false)}
          onOpenPage={(id) => { setNewTabOpen(false); void openPage(id); }}
          onOpenDatabase={(id) => { setNewTabOpen(false); openDatabase(id); }}
          onCreatePage={() => { setNewTabOpen(false); void createPage('', null); }}
          onCopyLink={(id) => void copyPageLinkById(id)}
          onError={showError}
        />
      )}
      <SectionUnlockDialog
        section={unlockPrompt ? settings.sidebarGroups.find((group) => group.id === unlockPrompt.section.id) ?? unlockPrompt.section : null}
        reason={unlockPrompt?.reason}
        onClose={() => setUnlockPrompt(null)}
        onUnlocked={handleSectionUnlocked}
      />
      {shareOpen && (
        <ShareDialog
          detail={shareTarget === 'peek' ? peekDetail : detail} onClose={() => setShareTarget(null)} onError={showError} onNotice={showNotice}
        />
      )}
      <AppBanners
        updateReady={updateReady} onDismissUpdate={() => setUpdateReady(null)}
        toast={toast} onDismissToast={() => setToast(null)}
        notificationsEnabled={settings.notificationsEnabled}
      />
      <CalendarAlertOverlay
        alert={activeCalendarAlert}
        queuedCount={queuedCalendarAlerts.length}
        onDismiss={advanceCalendarAlert}
        onSnooze={(minutes) => {
          if (activeCalendarAlert) {
            const snoozeKey = `${activeCalendarAlert.key}::snooze::${Date.now()}`;
            snoozedAlertsRef.current.set(snoozeKey, {
              event: activeCalendarAlert.event,
              occurrenceDate: activeCalendarAlert.occurrenceDate,
              fireAt: Date.now() + minutes * 60_000,
            });
            showNotice(`Snoozed "${activeCalendarAlert.event.title}" for ${minutes} minutes.`);
          }
          advanceCalendarAlert();
        }}
        onComplete={(eventId) => {
          advanceCalendarAlert();
          void toggleReminderComplete(eventId);
        }}
        onOpenNotes={(pageId) => {
          advanceCalendarAlert();
          void openPage(pageId);
        }}
        onOpenMeetings={() => {
          advanceCalendarAlert();
          openSpecial('meetings');
        }}
      />
      <EditorContextMenu onNotice={showNotice} />
      {zoomIndicator && <div className="zoom-indicator" role="status" aria-live="polite">{zoomIndicator}</div>}
      <span className="schema-note" title={`Schema ${status?.schemaVersion ?? 1}`} />
      {settings.developerMode && detail && (
        <div className="dev-bar" role="status" aria-label="Developer bar">
          <span>Page ID</span>
          <code>{detail.page.id}</code>
          <button type="button" className="text-button" onClick={() => { void navigator.clipboard.writeText(detail.page.id).catch(() => undefined); showNotice('Page ID copied.'); }}>Copy</button>
        </div>
      )}
    </div>
    </RingtoneProvider>
    </CoverAlbumProvider>
    </CustomEmojiProvider>
  );
}
