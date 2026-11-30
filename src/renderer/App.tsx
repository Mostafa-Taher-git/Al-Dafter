import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, X } from 'lucide-react';
import logo from './assets/al-dafter-logo.png';
import { api, waitForPendingMutations } from './api';
import type {
  AppSettings, BlockKind, BlockMoveOptions, BlockRecord, DatabaseRecord, DatabaseViewType, NewBlockInput, PageDetail, PagePatch, PageRecord, P2PSyncStatus, SidebarGroup, VaultStatus,
} from '../shared/types.js';
import { Sidebar, type SidebarTemplate } from './components/Sidebar';
import { Topbar, WorkspaceTabs, workspaceTabId, type WorkspaceTabItem } from './components/Topbar';
import { Editor } from './components/Editor';
import { DatabaseView } from './components/DatabaseView';
import { SettingsView } from './components/SettingsView';
import { GraphView } from './components/GraphView';
import { MeetingsView } from './components/MeetingsView';
import { OperationHistory, type HistoryOperation } from './history';
import { createApiP2PStore, P2PSyncEngine } from './p2p-sync';
import { PageListView, SearchDialog, ShareDialog, pageToMarkdown } from './components/Overlays';
import { HomeView } from './components/HomeView';
import './styles.css';

type SpecialView = 'home' | 'favorites' | 'trash' | 'graph' | 'meetings' | 'settings';
type View = { kind: 'page'; id: string } | { kind: 'database'; id: string } | { kind: SpecialView } | null;
type TabKind = 'page' | 'database' | 'home' | 'favorites' | 'trash' | 'graph' | 'meetings';
interface WorkspaceTab { id: string; kind: TabKind }
interface NavigationHistory { entries: string[]; index: number }
interface Toast { kind: 'error' | 'notice'; text: string }

function viewMatchesTab(view: View, tab: WorkspaceTab): boolean {
  if (view?.kind !== tab.kind) return false;
  if (tab.kind === 'page' || tab.kind === 'database') return view.kind === tab.kind && view.id === tab.id;
  return true;
}

const DEFAULT_SETTINGS: AppSettings = {
  language: 'en',
  theme: 'dark',
  sidebarCollapsed: false,
  sidebarWidth: 270,
  profileName: 'Local user',
  workspaceName: 'My workspace',
  workspaceIcon: 'logo',
  landingPageId: null,
  sidebarTabs: ['home', 'graph', 'favorites', 'private', 'databases', 'trash'],
  sidebarGroups: [],
  customEmoji: [],
  notificationsEnabled: true,
  home: {
    greeting: 'Welcome back, {name}',
    quickNote: '',
    widgets: [
      { id: 'recent', type: 'recent', enabled: true },
      { id: 'tasks', type: 'tasks', enabled: true },
      { id: 'quick-note', type: 'quickNote', enabled: true },
      { id: 'favorites', type: 'favorites', enabled: true },
    ],
  },
};

export default function App(): React.ReactElement {
  const [loading, setLoading] = useState(true);
  const [pages, setPages] = useState<PageRecord[]>([]);
  const [trashedPages, setTrashedPages] = useState<PageRecord[]>([]);
  const [databases, setDatabases] = useState<DatabaseRecord[]>([]);
  const [detail, setDetail] = useState<PageDetail | null>(null);
  const [view, setView] = useState<View>(null);
  const [peek, setPeek] = useState<{ pageId: string; mode: 'side' | 'center' } | null>(null);
  const [peekWidth, setPeekWidth] = useState(50);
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
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<'general' | 'sidebar' | 'import' | 'sync' | 'updates' | 'notifications'>('general');
  const [status, setStatus] = useState<VaultStatus | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [sidebarPeekOpen, setSidebarPeekOpen] = useState(false);
  const sidebarPeekOpenTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sidebarPeekCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [commentCount, setCommentCount] = useState(0);
  const [commentsRequest, setCommentsRequest] = useState<{ pageId: string; token: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const editorDirtyRef = useRef(false);
  const [focusBlockId, setFocusBlockId] = useState<string | null>(null);
  const [focusTitleId, setFocusTitleId] = useState<string | null>(null);
  const [editorEpoch, setEditorEpoch] = useState(0);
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
  const operationHistoryRef = useRef(new OperationHistory());
  const [historyVersion, setHistoryVersion] = useState(0);
  const historyApplyingRef = useRef(false);

  const showError = useCallback((message: string): void => setToast({ kind: 'error', text: message }), []);
  const showNotice = useCallback((message: string): void => setToast({ kind: 'notice', text: message }), []);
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
    const [active, trash] = await Promise.all([
      api.pages.list(false),
      includeTrash ? api.pages.list(true) : Promise.resolve([]),
    ]);
    setPages(active);
    setTrashedPages(trash.filter((page) => page.trashedAt !== null));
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
    if (activePageIdRef.current !== pageId) return;
    try {
      const fresh = await api.pages.get(pageId);
      if (activePageIdRef.current === pageId) setDetail(fresh);
    } catch {
      // The page may have been closed or trashed by another operation.
    }
  }, []);

  const restoreBlockSnapshot = useCallback(async (id: string, snapshot: Pick<BlockRecord, 'kind' | 'content' | 'checked' | 'data'>): Promise<void> => {
    const latest = await api.blocks.get(id);
    await api.blocks.update(id, {
      kind: snapshot.kind,
      content: snapshot.content,
      checked: snapshot.checked,
      data: snapshot.data,
      expectedRevision: latest.revision,
    });
  }, []);

  const recordBlockEdit = useCallback((id: string, before: BlockRecord, after: BlockRecord): void => {
    const pageId = before.pageId;
    recordOperation({
      key: `edit:${id}`,
      undo: async () => {
        await restoreBlockSnapshot(id, before);
        await refreshActiveDetail(pageId);
      },
      redo: async () => {
        await restoreBlockSnapshot(id, after);
        await refreshActiveDetail(pageId);
      },
    });
  }, [recordOperation, refreshActiveDetail, restoreBlockSnapshot]);

  const undoOperation = useCallback(async (): Promise<void> => {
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
  }, [bumpOperationHistory, refreshActiveDetail, refreshPages, showError]);

  const redoOperation = useCallback(async (): Promise<void> => {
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
  }, [bumpOperationHistory, refreshActiveDetail, refreshPages, showError]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey)) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (!target?.closest('[contenteditable="true"]') && target?.closest('input, textarea, select')) return;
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

  const refreshSettings = useCallback(async (): Promise<boolean> => {
    if (settingsSaveDepthRef.current > 0) return false;
    const mutationVersion = settingsMutationVersionRef.current;
    const next = await api.settings.get<AppSettings>('app-settings', DEFAULT_SETTINGS);
    if (mutationVersion !== settingsMutationVersionRef.current) return false;
    const merged = { ...DEFAULT_SETTINGS, ...next };
    settingsRef.current = merged;
    setSettings(merged);
    setSidebarCollapsed(merged.sidebarCollapsed);
    return true;
  }, []);

  const refreshWorkspaceData = useCallback(async (): Promise<void> => {
    await Promise.all([refreshPages(), refreshDatabases(), refreshSettings()]);
  }, [refreshDatabases, refreshPages, refreshSettings]);

  useEffect(() => {
    const engine = new P2PSyncEngine(createApiP2PStore(api));
    p2pEngineRef.current = engine;
    const unsubscribe = engine.subscribe(setP2pStatus);
    const credentials = settings.p2pRoomId && settings.p2pEncryptionKey
      ? { roomId: settings.p2pRoomId, encryptionKey: settings.p2pEncryptionKey }
      : null;
    void engine.configure(credentials).catch((error) => showError(error instanceof Error ? error.message : String(error)));
    return () => {
      unsubscribe();
      engine.dispose();
      if (p2pEngineRef.current === engine) p2pEngineRef.current = null;
    };
  }, [settings.p2pRoomId, settings.p2pEncryptionKey, showError]);

  useEffect(() => {
    const refresh = (): void => { void refreshWorkspaceData(); };
    window.addEventListener('al-dafter:p2p-synced', refresh);
    return () => window.removeEventListener('al-dafter:p2p-synced', refresh);
  }, [refreshWorkspaceData]);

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

  useEffect(() => { setCommentCount(0); }, [view]);

  useEffect(() => {
    let frame = 0;
    const handleResize = (): void => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        if (window.innerWidth > 760) setMobileSidebarOpen(false);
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

  const openSettings = useCallback((section: 'general' | 'sidebar' | 'import' | 'sync' | 'updates' | 'notifications' = 'general'): void => {
    setSettingsSection(section);
    setSettingsOpen(true);
    closeMobileSidebar();
  }, [closeMobileSidebar]);

  const closeSettings = useCallback((): void => setSettingsOpen(false), []);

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

  const openPage = useCallback(async (id: string, historyToken?: number): Promise<void> => {
    setPeek(null);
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
  }, [addTab, changeEditorDirty, closeMobileSidebar, recordHistory, showError]);

  const openPeek = useCallback(async (id: string, mode: 'side' | 'center' = 'side'): Promise<void> => {
    setPeek({ pageId: id, mode });
    if (mode === 'side') setPeekWidth(50);
    const request = ++pageRequestRef.current;
    activePageIdRef.current = id;
    setDetail(null);
    changeEditorDirty(false);
    setFocusTitleId(null);
    try {
      const nextDetail = await api.pages.get(id);
      if (request !== pageRequestRef.current) return;
      setEditorEpoch((value) => value + 1);
      setDetail(nextDetail);
    } catch (error) {
      if (request !== pageRequestRef.current) return;
      setPeek(null);
      activePageIdRef.current = null;
      setDetail(null);
      showError(error instanceof Error ? error.message : String(error));
    }
  }, [changeEditorDirty, showError]);

  const closePeek = useCallback((): void => {
    setPeek(null);
    pageRequestRef.current += 1;
    activePageIdRef.current = null;
    setDetail(null);
    changeEditorDirty(false);
  }, [changeEditorDirty]);

  useEffect(() => {
    if (!peek) return;
    const onKeyDown = (event: KeyboardEvent): void => { if (event.key === 'Escape') closePeek(); };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [closePeek, peek]);

  const openDatabase = useCallback((id: string): void => {
    setPeek(null);
    addTab('database', id);
    recordHistory('database', id);
    pageRequestRef.current += 1;
    activePageIdRef.current = null;
    setDetail(null);
    changeEditorDirty(false);
    setView({ kind: 'database', id });
    closeMobileSidebar();
  }, [addTab, changeEditorDirty, closeMobileSidebar, recordHistory]);

  const openSpecial = useCallback((kind: SpecialView): void => {
    setPeek(null);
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
  }, [addTab, changeEditorDirty, closeMobileSidebar, recordHistory]);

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

  const openWorkspaceTab = useCallback((tab: WorkspaceTab): void => {
    if (tab.kind === 'page') void openPage(tab.id);
    else if (tab.kind === 'database') openDatabase(tab.id);
    else openSpecial(tab.kind);
  }, [openDatabase, openPage, openSpecial]);

  const selectTab = useCallback((key: string): void => {
    const tab = tabs.find((item) => `${item.kind}:${item.id}` === key);
    if (tab) openWorkspaceTab(tab);
  }, [openWorkspaceTab, tabs]);

  const closeTab = useCallback((key: string): void => {
    const index = tabs.findIndex((item) => `${item.kind}:${item.id}` === key);
    if (index < 0) return;
    const closing = tabs[index]!;
    closedTabsRef.current = [...closedTabsRef.current.filter((tab) => `${tab.kind}:${tab.id}` !== key), closing].slice(-20);
    const remaining = tabs.filter((_, tabIndex) => tabIndex !== index);
    const isActive = viewMatchesTab(view, closing);
    setTabs(remaining);
    if (!isActive) return;
    const next = remaining[Math.min(index, remaining.length - 1)];
    if (next) openWorkspaceTab(next);
    else {
      setTabs([{ id: 'home', kind: 'home' }]);
      openSpecial('home');
    }
  }, [openSpecial, openWorkspaceTab, tabs, view]);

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
        const [nextStatus, nextPages, nextDatabases, nextSettings] = await Promise.all([
          api.status(), api.pages.list(false), api.databases.list(),
          api.settings.get<AppSettings>('app-settings', DEFAULT_SETTINGS),
        ]);
        if (cancelled) return;
        const storedGroups = Array.isArray(nextSettings.sidebarGroups) ? nextSettings.sidebarGroups : [];
        const sidebarGroups: SidebarGroup[] = storedGroups.length > 0
          ? storedGroups
          : [{ id: 'private', name: 'Private', pageIds: nextPages.filter((page) => !page.hiddenInTree && !page.parentId).map((page) => page.id) }];
        const mergedSettings = { ...DEFAULT_SETTINGS, ...nextSettings, sidebarGroups };
        if (storedGroups.length === 0) void api.settings.merge<AppSettings>('app-settings', { sidebarGroups }, DEFAULT_SETTINGS).catch(() => undefined);
        setStatus(nextStatus);
        changeVersionRef.current = nextStatus.changeVersion;
        setPages(nextPages);
        setDatabases(nextDatabases);
        settingsRef.current = mergedSettings;
        setSettings(mergedSettings);
        setSidebarCollapsed(mergedSettings.sidebarCollapsed);
        const linkedId = new URLSearchParams(window.location.hash.slice(1)).get('page');
        const initial = nextPages.find((page) => page.id === linkedId)
          ?? nextPages.find((page) => page.id === mergedSettings.landingPageId)
          ?? nextPages.find((page) => !page.hiddenInTree);
        if (initial) await openPage(initial.id);
        else {
          setView({ kind: 'home' });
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
    document.documentElement.dataset.theme = settings.theme;
    document.documentElement.lang = settings.language;
    document.documentElement.dir = 'ltr';
    document.title = 'AL-Dafter';
  }, [settings.language, settings.theme]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), toast.kind === 'error' ? 6000 : 3200);
    return () => window.clearTimeout(timer);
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
        setSidebarCollapsed(merged.sidebarCollapsed);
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
    }
  }, [showError]);

  const updateSettings = useCallback((patch: Partial<AppSettings> | ((current: AppSettings) => Partial<AppSettings>)): Promise<boolean> => updateSettingsValue((current) => typeof patch === 'function' ? patch(current) : patch), [updateSettingsValue]);
  const updateSidebarTabs = useCallback((updater: (tabs: string[]) => string[]): Promise<boolean> => updateSettingsValue((current) => ({ sidebarTabs: updater(current.sidebarTabs) })), [updateSettingsValue]);
  const updateSidebarGroups = useCallback((updater: (groups: SidebarGroup[]) => SidebarGroup[]): Promise<boolean> => updateSettingsValue((current) => ({ sidebarGroups: updater(current.sidebarGroups) })), [updateSettingsValue]);

  useEffect(() => api.updates.onFlushRequest(() => {
    void (async () => {
      try {
        document.dispatchEvent(new Event('al-dafter:flush-blocks'));
        await Promise.all([pageMutationRef.current, settingsMutationRef.current]);
        await waitForPendingMutations();
        if (editorDirtyRef.current) throw new Error('The editor still has unsaved changes. Save them before installing the update.');
        api.updates.ackFlushRequest();
      } catch (error) {
        api.updates.ackFlushRequest(error instanceof Error ? error.message : String(error));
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
    if (!sidebarCollapsed || window.innerWidth <= 760 || mobileSidebarOpen) return;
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
    if (window.innerWidth <= 760) {
      setMobileSidebarOpen((open) => !open);
      return;
    }
    const next = !sidebarCollapsed;
    void updateSettings({ sidebarCollapsed: next });
  }, [clearSidebarPeekTimers, sidebarCollapsed, updateSettings]);

  useEffect(() => {
    const handler = (event: KeyboardEvent): void => {
      if (settingsOpen) return;
      if ((event.ctrlKey || event.metaKey) && (event.key.toLowerCase() === 'k' || event.key.toLowerCase() === 'p')) {
        event.preventDefault();
        setSearchOpen(true);
      }
      if ((event.ctrlKey || event.metaKey) && (event.key.toLowerCase() === 'n' || event.key.toLowerCase() === 't') && !event.shiftKey) {
        event.preventDefault();
        void createPage('Untitled', null);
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
        void updateSettings({ theme: settingsRef.current.theme === 'dark' ? 'light' : 'dark' });
      }
      if ((event.ctrlKey || event.metaKey) && event.key === '\\') {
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
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible' || workspaceRefreshRef.current) return;
      void (async () => {
        workspaceRefreshRef.current = true;
        try {
          const version = await api.changeVersion();
          if (version === changeVersionRef.current) return;
          const [, , settingsRefreshed] = await Promise.all([refreshPages(), refreshDatabases(), refreshSettings()]);
          if (!settingsRefreshed) return;
          const currentId = activePageIdRef.current;
          const current = detailRef.current;
          if (currentId && current) {
            const request = pageRequestRef.current;
            try {
              const listed = await api.pages.get(currentId);
              if (activePageIdRef.current !== currentId || pageRequestRef.current !== request) return;
              if (!editorDirtyRef.current && listed.page.revision !== current.page.revision) await openPage(currentId);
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
          changeVersionRef.current = version;
        } finally {
          workspaceRefreshRef.current = false;
        }
      })().catch(() => undefined);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [openPage, refreshDatabases, refreshPages, refreshSettings]);

  const createPage = async (title = 'Untitled', parentId: string | null = null, groupId?: string, starterBlocks?: NewBlockInput[]): Promise<void> => {
    try {
      const created = await api.pages.create({ title, icon: '', parentId });
      const blocks = await api.blocks.insert(created.page.id, starterBlocks?.length ? starterBlocks : [{ kind: 'paragraph', content: '' }]);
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
      if (groupId) {
        await updateSidebarGroups((groups) => groups.some((group) => group.id === groupId)
          ? groups.map((group) => group.id === groupId ? { ...group, pageIds: [...new Set([...group.pageIds, created.page.id])] } : group)
          : [...groups, { id: groupId, name: 'Private', pageIds: [created.page.id] }]);
      }
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
      throw error;
    }
  };

  const addSidebarGroup = (): void => {
    const name = window.prompt('Name this sidebar section', 'New section')?.trim();
    if (!name) return;
    const group: SidebarGroup = { id: `group-${Date.now().toString(36)}`, name, pageIds: [] };
    void updateSidebarGroups((groups) => [...groups, group]).then((saved) => {
      if (saved) showNotice('Sidebar section added.');
    });
  };

  const saveTitle = async (title: string, icon: string): Promise<void> => {
    if (!detail) return;
    const pageId = detail.page.id;
    beginSave();
    try {
      const page = await mutatePage(pageId, (current) => api.pages.update(pageId, {
        title, icon, expectedRevision: current.revision,
      }));
      if (activePageIdRef.current === pageId) {
        setDetail((current) => current?.page.id === pageId ? { ...current, page } : current);
      }
      await refreshPages(false);
    } catch (error) {
      if (activePageIdRef.current === pageId) {
        setDetail(await api.pages.get(pageId));
        setEditorEpoch((value) => value + 1);
      }
      showError(error instanceof Error ? error.message : String(error));
      throw error;
    } finally {
      endSave();
    }
  };

  const saveCover = async (cover: string | null, coverPosition: string | null): Promise<void> => {
    if (!detail) return;
    const pageId = detail.page.id;
    beginSave();
    try {
      const page = await mutatePage(pageId, (current) => api.pages.update(pageId, {
        cover, coverPosition, expectedRevision: current.revision,
      }));
      if (activePageIdRef.current === pageId) {
        setDetail((current) => current?.page.id === pageId ? { ...current, page } : current);
      }
      await refreshPages(false);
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
      await refreshPages(false);
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
      throw error;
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
      await refreshPages(false);
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
    }
  };

  const toggleFavorite = async (): Promise<void> => {
    if (detail) await toggleFavoritePage(detail.page.id);
  };

  const trashCurrentPage = async (): Promise<void> => {
    if (!detail) return;
    try {
      await pageMutationRef.current;
      await api.pages.trash(detail.page.id);
      await refreshPages();
      const remaining = await api.pages.list(false);
      pageRequestRef.current += 1;
      activePageIdRef.current = null;
      setDetail(null);
      setView(null);
      const next = remaining.find((page) => !page.hiddenInTree);
      if (next) await openPage(next.id);
      else setView({ kind: 'home' });
      showNotice('Page moved to Trash.');
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
    }
  };

  const trashPage = async (id: string): Promise<void> => {
    try {
      await api.pages.trash(id);
      await refreshPages();
      if (view?.kind === 'page') {
        let stillOpen = true;
        try { await api.pages.get(view.id); } catch { stillOpen = false; }
        if (!stillOpen) {
          const remaining = await api.pages.list(false);
          pageRequestRef.current += 1;
          activePageIdRef.current = null;
          setDetail(null);
          setView(null);
          const next = remaining.find((page) => !page.hiddenInTree);
          if (next) await openPage(next.id);
        }
      }
      showNotice('Page moved to Trash.');
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
    }
  };

  const restorePage = async (id: string): Promise<void> => {
    try {
      await api.pages.restore(id);
      await refreshPages();
      showNotice('Page restored.');
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
    }
  };

  const deletePage = async (id: string): Promise<void> => {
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

  const insertBlock = async (afterId: string | null, kind: BlockKind = 'paragraph', data?: Record<string, unknown>): Promise<string | null> => {
    if (!detail) return null;
    const pageId = detail.page.id;
    try {
      const [block] = await api.blocks.insert(pageId, [{ kind, content: '', data, afterId }]);
      const fresh = await api.pages.get(pageId);
      if (activePageIdRef.current === pageId) {
        setDetail(fresh);
        setFocusBlockId(block?.id ?? null);
      }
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

  const insertBlocks = async (blocks: NewBlockInput[]): Promise<void> => {
    if (!detail) return;
    const pageId = detail.page.id;
    try {
      const inserted = await api.blocks.insert(pageId, blocks);
      const fresh = await api.pages.get(pageId);
      if (activePageIdRef.current === pageId) {
        setDetail(fresh);
        setFocusBlockId(inserted[0]?.id ?? null);
      }
      await refreshPages(false);
      const insertedIds = inserted.map((block) => block.id);
      recordOperation({
        undo: async () => {
          for (const id of insertedIds) await api.blocks.delete(id);
          await refreshActiveDetail(pageId);
        },
        redo: async () => {
          await api.blocks.insert(pageId, blocks);
          await refreshActiveDetail(pageId);
        },
      });
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
    }
  };

  const createChildPage = async (): Promise<PageRecord | null> => {
    if (!detail) return null;
    try {
      const created = await api.pages.create({ title: 'Untitled', icon: '', parentId: detail.page.id });
      await api.blocks.insert(created.page.id, [{ kind: 'paragraph', content: '' }]);
      await refreshPages(false);
      return created.page;
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
      return null;
    }
  };

  const createPageDatabase = async (viewType: DatabaseViewType = 'table'): Promise<void> => {
    if (!detail) return;
    const pageId = detail.page.id;
    try {
      await api.databases.create({
        name: detail.page.title === 'Untitled' ? 'Untitled database' : detail.page.title,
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
    id: string, content: string, kind?: BlockKind, checked?: boolean, expectedRevision?: number,
    data?: Record<string, unknown>,
  ): Promise<number> => {
    if (!detail) return 0;
    const pageId = detail.page.id;
    beginSave();
    try {
      const before = await api.blocks.get(id);
      const updated = await api.blocks.update(id, { content, kind, checked, data, expectedRevision });
      recordOperation({
        key: `edit:${id}`,
        undo: async () => {
          await restoreBlockSnapshot(id, before);
          await refreshActiveDetail(pageId);
        },
        redo: async () => {
          await restoreBlockSnapshot(id, updated);
          await refreshActiveDetail(pageId);
        },
      });
      try {
        const fresh = await api.pages.get(pageId);
        if (activePageIdRef.current === pageId) setDetail(fresh);
      } catch (error) {
        showNotice(`Saved locally. The page preview will refresh on the next poll: ${error instanceof Error ? error.message : String(error)}`);
      }
      return updated.revision;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(/changed in another window|conflict/i.test(message) ? `CONFLICT: ${message}` : message);
    } finally {
      endSave();
    }
  };

  const moveBlock = async (id: string, afterId: string | null, options?: BlockMoveOptions): Promise<void> => {
    if (!detail) return;
    const pageId = detail.page.id;
    try {
      document.dispatchEvent(new Event('al-dafter:flush-blocks'));
      let moveOptions = options;
      if (options?.data) {
        const latest = await api.blocks.get(id);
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
      if (activePageIdRef.current === pageId) setDetail(fresh);
      recordOperation({
        undo: async () => {
          const latest = await api.blocks.get(id);
          await api.blocks.move(id, afterId, { ...options, expectedRevision: latest.revision });
          await refreshActiveDetail(pageId);
        },
        redo: async () => {
          const latest = await api.blocks.get(id);
          await api.blocks.move(id, moveOptions?.beforeId ? null : afterId, { ...moveOptions, expectedRevision: latest.revision });
          await refreshActiveDetail(pageId);
        },
      });
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
    }
  };

  const deleteBlock = async (id: string): Promise<void> => {
    if (!detail) return;
    const pageId = detail.page.id;
    try {
      const before = await api.blocks.get(id);
      const index = detail.blocks.findIndex((block) => block.id === id);
      const previousId = index > 0 ? detail.blocks[index - 1]?.id ?? null : null;
      await api.blocks.delete(id);
      const fresh = await api.pages.get(pageId);
      if (activePageIdRef.current === pageId) setDetail(fresh);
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
      showError(error instanceof Error ? error.message : String(error));
    }
  };

  const duplicateBlock = async (id: string): Promise<void> => {
    if (!detail) return;
    const pageId = detail.page.id;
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
      if (activePageIdRef.current === pageId) {
        setDetail(fresh);
        setFocusBlockId(duplicate?.id ?? null);
      }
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

  const focusPageComments = useCallback((): void => {
    if (!detail) return;
    setCommentsRequest({ pageId: detail.page.id, token: Date.now() });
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

  const duplicatePage = async (pageId: string): Promise<void> => {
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
          expectedRevision: duplicatedPage.revision,
        });
      }
      const fresh = await api.pages.get(createdId);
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
      await Promise.all([refreshPages(false), refreshDatabases()]);
      showNotice('Page duplicated.');
    } catch (error) {
      if (createdId) await api.pages.trash(createdId).catch(() => undefined);
      showError(error instanceof Error ? error.message : String(error));
    } finally {
      endSave();
    }
  };

  const duplicateCurrentPage = async (): Promise<void> => {
    if (detail) await duplicatePage(detail.page.id);
  };

  const renamePage = async (pageId: string): Promise<void> => {
    await openPage(pageId);
    setFocusTitleId(pageId);
  };

  const movePage = async (pageId: string, parentId: string | null): Promise<void> => {
    try {
      const move = pageMutationRef.current.then(() => api.pages.move(pageId, parentId));
      pageMutationRef.current = move.then(() => undefined, () => undefined);
      const page = await move;
      if (activePageIdRef.current === pageId) {
        setDetail((current) => current?.page.id === pageId ? { ...current, page } : current);
      }
      await refreshPages(false);
      showNotice('Page moved.');
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
      throw error;
    }
  };

  const moveCurrentPage = async (parentId: string | null): Promise<void> => {
    if (detail) await movePage(detail.page.id, parentId);
  };

  const favoritePages = useMemo(() => pages.filter((page) => page.favorite), [pages]);
  const currentDatabase = view?.kind === 'database'
    ? databases.find((database) => database.id === view.id) ?? null
    : null;
  const pageDatabase = detail
    ? databases.find((database) => database.pageId === detail.page.id) ?? null
    : null;
  const currentTitle = view?.kind === 'page'
    ? detail?.page.title ?? 'Page'
    : view?.kind === 'database'
      ? currentDatabase?.name ?? 'Database'
      : view?.kind === 'settings' ? 'Settings'
        : view?.kind === 'favorites' ? 'Favorites'
          : view?.kind === 'trash' ? 'Trash'
            : view?.kind === 'meetings' ? 'Meetings'
              : view?.kind === 'graph' ? 'Graph' : 'Home';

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
    };
    return { key: `${tab.kind}:${tab.id}`, ...labels[tab.kind], active };
  });

  const activeTabId = tabItems.find((item) => item.active)?.key;
  const content = (() => {
    if (view?.kind === 'page' && detail) {
      return (
        <Editor
          key={`${detail.page.id}-${editorEpoch}`}
          detail={detail} pages={pages} profileName={settings.profileName} database={pageDatabase} saving={saving}
          focusTitle={focusTitleId === detail.page.id} focusBlockId={focusBlockId}
          onFocused={() => setFocusBlockId(null)} onDirtyChange={changeEditorDirty}
          onTitleSave={saveTitle} onCoverSave={saveCover}
          onInsert={insertBlock} onInsertBlocks={insertBlocks} onCreateChildPage={createChildPage} onCreateDatabase={createPageDatabase}
          onSaveBlock={saveBlock} onRecordEdit={recordBlockEdit} onMoveBlock={moveBlock} onDeleteBlock={deleteBlock} onDuplicateBlock={duplicateBlock}
          commentsRequest={commentsRequest} onCommentCountChange={setCommentCount}
          onOpenPage={(id) => void openPage(id)} onError={showError}
          onDatabaseChanged={async () => { await Promise.all([refreshDatabases(), refreshPages(false)]); }}
        />
      );
    }
    if (view?.kind === 'page') return <div className="view-loading">Opening page…</div>;
    if (view?.kind === 'database' && currentDatabase) {
      return <DatabaseView key={currentDatabase.id} databaseId={currentDatabase.id} onError={showError} onChanged={refreshDatabases} onOpenPage={(id) => void openPage(id)} onOpenPeek={(id, mode) => void openPeek(id, mode)} />;
    }
    if (view?.kind === 'graph') {
      return <GraphView pages={pages.filter((page) => !page.hiddenInTree)} onOpenPage={(id) => void openPage(id)} onError={showError} />;
    }
    if (view?.kind === 'meetings') {
      return <MeetingsView pages={pages} onOpenPage={(id) => void openPage(id)} onNewMeeting={(title) => void createPage(title)} />;
    }
    if (view?.kind === 'favorites' || view?.kind === 'trash') {
      return (
        <PageListView
          kind={view.kind} pages={view.kind === 'favorites' ? favoritePages : trashedPages}
          onOpenPage={(id) => void openPage(id)} onRestore={restorePage}
          onDelete={deletePage} onEmptyTrash={emptyTrash}
          onClose={() => { if (pages[0]) void openPage(pages[0].id); else setView({ kind: 'home' }); }}
        />
      );
    }
    return (
      <HomeView
        settings={settings} pages={pages} databases={databases} profileName={settings.profileName}
        onOpenPage={(id) => void openPage(id)} onOpenDatabase={openDatabase}
        onNewPage={() => void createPage()} onSearch={() => setSearchOpen(true)}
        onSettings={updateSettings} onError={showError}
      />
    );
  })();

  const peekPanel = peek ? (
    <section
      className={`page-peek ${peek.mode}-peek`}
      aria-label={peek.mode === 'side' ? 'Side Peek' : 'Center Peek'}
    >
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
            const next = Math.max(25, Math.min(75, resize.startWidth + (resize.startX - event.clientX) / window.innerWidth * 100));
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
      <header className="peek-header">
        <button type="button" aria-label="Close peek" onClick={closePeek}>×</button>
        <button type="button" aria-label="Open in full page" onClick={() => void openPage(peek.pageId)}>Open in full page</button>
        <span className="peek-mode-switch">
          <button type="button" className={peek.mode === 'side' ? 'is-active' : ''} onClick={() => setPeek({ pageId: peek.pageId, mode: 'side' })}>Side peek</button>
          <button type="button" className={peek.mode === 'center' ? 'is-active' : ''} onClick={() => setPeek({ pageId: peek.pageId, mode: 'center' })}>Center peek</button>
        </span>
      </header>
      <div className="peek-content">
        {detail?.page.id === peek.pageId ? (
          <Editor
            key={`peek-${detail.page.id}-${editorEpoch}`}
            detail={detail} pages={pages} profileName={settings.profileName} database={pageDatabase} saving={saving}
            focusTitle={false} focusBlockId={focusBlockId}
            onFocused={() => setFocusBlockId(null)} onDirtyChange={changeEditorDirty}
            onTitleSave={saveTitle} onCoverSave={saveCover}
            onInsert={insertBlock} onInsertBlocks={insertBlocks} onCreateChildPage={createChildPage} onCreateDatabase={createPageDatabase}
            onSaveBlock={saveBlock} onRecordEdit={recordBlockEdit} onMoveBlock={moveBlock} onDeleteBlock={deleteBlock} onDuplicateBlock={duplicateBlock}
            commentsRequest={null} onCommentCountChange={setCommentCount}
            onOpenPage={(id) => void openPage(id)} onError={showError}
            onDatabaseChanged={async () => { await Promise.all([refreshDatabases(), refreshPages(false)]); }}
          />
        ) : <div className="view-loading">Opening page…</div>}
      </div>
    </section>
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
    : view && ['home', 'favorites', 'trash', 'graph', 'meetings', 'settings'].includes(view.kind)
      ? view.kind as SpecialView : null;

  return (
    <div
      className={`app-shell ${sidebarCollapsed ? 'sidebar-collapsed' : ''} ${peek ? `has-${peek.mode}-peek` : ''}`}
      style={{ '--peek-width': `${peekWidth}%` } as React.CSSProperties}
      data-modal-open={settingsOpen || shareOpen ? 'true' : 'false'}
      data-sidebar-home={settings.sidebarTabs.includes('home')}
      data-sidebar-graph={settings.sidebarTabs.includes('graph')}
      data-sidebar-favorites={settings.sidebarTabs.includes('favorites')}
      data-sidebar-private={settings.sidebarTabs.includes('private')}
      data-sidebar-databases={settings.sidebarTabs.includes('databases')}
      data-sidebar-trash={settings.sidebarTabs.includes('trash')}
    >
      <Sidebar
        pages={pages} databases={databases.filter((database) => !database.pageId)}
        currentPageId={view?.kind === 'page' ? view.id : null}
        currentDatabaseId={view?.kind === 'database' ? view.id : null}
        special={activeSpecial} collapsed={sidebarCollapsed} mobileOpen={mobileSidebarOpen} peekOpen={sidebarPeekOpen}
        onPeekOpen={openSidebarPeek} onPeekClose={closeSidebarPeek}
        workspaceName={settings.workspaceName} workspaceIcon={settings.workspaceIcon} groups={settings.sidebarGroups} p2pStatus={p2pStatus}
        sidebarWidth={settings.sidebarWidth} onSidebarWidthChange={(width) => updateSettings({ sidebarWidth: width })}
        onToggle={toggleSidebar} onMobileClose={closeMobileSidebar}
        onOpenHome={() => openSpecial('home')} onOpenGraph={() => openSpecial('graph')} onOpenMeetings={() => openSpecial('meetings')} onOpenPage={(id) => void openPage(id)}
        onOpenDatabase={openDatabase} onOpenSettings={openSettings} onOpenTrash={() => openSpecial('trash')}
        onExport={() => setShareOpen(true)} onUseTemplate={(template: SidebarTemplate) => createPage(template.title, null, undefined, template.blocks)}
        onAddGroup={addSidebarGroup}
        onNewPage={(parentId, groupId) => void createPage('Untitled', parentId ?? null, groupId)}
        onSearch={() => setSearchOpen(true)} onTrashPage={(id) => void trashPage(id)}
        onDuplicatePage={duplicatePage} onMovePage={movePage} onRenamePage={renamePage}
        onToggleFavorite={toggleFavoritePage} onCopyPageLink={copyPageLinkById} onError={showError}
      />
      {mobileSidebarOpen && <button type="button" className="sidebar-backdrop" aria-label="Close sidebar" onClick={closeMobileSidebar} />}

      <main className="main-pane">
        <Topbar
          title={currentTitle} page={view?.kind === 'page' ? detail?.page ?? null : null} pages={pages}
          viewKind={view?.kind ?? 'home'} saving={saving} editedAt={detail?.page.updatedAt ?? currentDatabase?.updatedAt ?? 0}
          favorite={detail?.page.favorite ?? false} commentCount={commentCount} wordCount={currentWordCount}
          canGoBack={navigationHistory.index > 0} canGoForward={navigationHistory.index >= 0 && navigationHistory.index < navigationHistory.entries.length - 1}
          canUndo={historyVersion >= 0 && operationHistoryRef.current.canUndo} canRedo={historyVersion >= 0 && operationHistoryRef.current.canRedo}
          sidebarCollapsed={sidebarCollapsed} mobileSidebarOpen={mobileSidebarOpen}
          onSidebarPeekOpen={openSidebarPeek} onSidebarPeekClose={closeSidebarPeek}
          onBack={() => void goHistory(-1)} onForward={() => void goHistory(1)}
          onUndo={() => void undoOperation()} onRedo={() => void redoOperation()}
          onToggleSidebar={toggleSidebar} onOpenPage={(id) => void openPage(id)} onShare={() => setShareOpen(true)} onCopyLink={() => void copyPageLink()}
          onCopyContents={() => void copyPageContents()} onFavorite={() => void toggleFavorite()}
          onDuplicate={() => void duplicateCurrentPage()} onMove={moveCurrentPage}
          onAppearanceChange={updatePageAppearance} onToggleLock={togglePageLock}
          onOpenGraph={() => openSpecial('graph')} onComments={focusPageComments} onError={showError}
          onTrash={() => void trashCurrentPage()} onImport={() => openSettings('import')}
        />
        <WorkspaceTabs items={tabItems} onSelect={selectTab} onClose={closeTab} onNew={() => void createPage('Untitled', null)} />
        <div className="main-scroll" id="workspace-tabpanel" role="tabpanel" aria-labelledby={activeTabId ? workspaceTabId(activeTabId) : undefined}>{content}</div>
      </main>

      {peek?.mode === 'side' && peekPanel}
      {peek?.mode === 'center' && (
        <div className="center-peek-backdrop" onPointerDown={(event) => { if (event.target === event.currentTarget) closePeek(); }}>
          {peekPanel}
        </div>
      )}

      {settingsOpen && (
        <SettingsView
          settings={settings} pages={pages.filter((page) => !page.hiddenInTree)} initialSection={settingsSection} onSettings={updateSettings}
          onSidebarTabsChange={updateSidebarTabs} onSidebarGroupsChange={updateSidebarGroups}
          onDataChanged={refreshWorkspaceData} onClose={closeSettings}
          onError={showError} onNotice={showNotice}
          p2pStatus={p2pStatus} onP2PReconnect={reconnectP2P} onP2PForceSync={forceP2PSync}
        />
      )}
      {searchOpen && <SearchDialog profileName={settings.profileName} onClose={() => setSearchOpen(false)} onOpenPage={(id) => void openPage(id)} />}
      {shareOpen && (
        <ShareDialog
          detail={detail} onClose={() => setShareOpen(false)} onError={showError} onNotice={showNotice}
        />
      )}
      {updateReady && (
        <div className="update-ready-banner" role="status">
          <Download size={17} />
          <div><strong>AL-Dafter {updateReady} is ready</strong><span>The update will install when you restart.</span></div>
          <button type="button" className="secondary-button" onClick={() => {
            if (!window.confirm('Restart AL-Dafter and install the downloaded update?')) return;
            void api.updates.install();
          }}>Restart now</button>
          <button type="button" className="icon-button small" aria-label="Dismiss update ready" onClick={() => setUpdateReady(null)}><X size={15} /></button>
        </div>
      )}
      {toast && (toast.kind === 'error' || settings.notificationsEnabled) && createPortal(
        <div className={`toast ${toast.kind}`} role={toast.kind === 'error' ? 'alert' : 'status'}>
          <span>{toast.text}</span>
          <button type="button" className="icon-button small" onClick={() => setToast(null)} aria-label="Dismiss notification">×</button>
        </div>,
        document.body,
      )}
      <span className="schema-note" title={`Schema ${status?.schemaVersion ?? 1}`} />
    </div>
  );
}
