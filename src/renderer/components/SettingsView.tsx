import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, ArrowRight, Bell, BellRing, BookOpen, CalendarDays, Check, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, CircleHelp, Copy, Database, DatabaseBackup,
  Download, ExternalLink, FileArchive, FileText, FolderInput, FolderLock, FolderOpen, Globe2, Grid2X2, HardDrive, History, Home, Image as ImageIcon, Inbox, KeyRound, Keyboard, Languages,
  Lock, LockKeyhole, Menu, Monitor, Moon, Network, PanelLeft, PanelLeftClose, Plus, RefreshCw, RotateCcw, Search,
  Settings2, ShieldCheck, ShieldOff, Smile, SquarePen, Star, Sun, Trash2, Unlock, Upload, UserRound, Wifi,
  Wrench, X, type LucideIcon,
} from 'lucide-react';
import { api } from '../api';
import { AssetImage, uploadAsset } from '../assets';
import { PageIcon } from './PageIcon';
import { ProfileAvatar } from './ProfileAvatar';
import { htmlToPageBlocks } from '../page-format';
import { importWorkspaceZip, importVaultFolder, insertBlocksChunked, type ImportProgress, type VaultImportFileEntry } from '../workspace-import';
import { parseRichMarkdownToBlocks, parsedPasteBlocksToNewBlocks } from './editor/markdown-paste';
import { importDocx } from '../docx-import';
import { exportVaultAsMarkdownZip } from '../markdown-export';
import { exportFullWorkspaceBackup, restoreFullWorkspaceBackup } from '../workspace-backup';
import { formatFileSizeShort } from '../../shared/calendar.js';
import logo from '../assets/al-dafter-logo.png';
import type {
  AgentAccessConfig, AppSettings, BackupEntry, BackupResult, CellValue, DatabaseColumn, DatabaseRecord,
  DesktopStorageInfo, PageRecord, SectionPasswordLock, SidebarGroup, UpdateStatus, VaultStatus, P2PSyncStatus,
} from '../../shared/types.js';
import { dedupeSidebarGroups, getLockedSectionForPage, isSectionUnlocked } from '../../shared/section-lock.js';
const P2PSyncPanel = lazy(() => import('./P2PSyncPanel.js').then((mod) => ({ default: mod.P2PSyncPanel })));
import { HomeSettingsPanel } from './HomeSettingsPanel';
import { WorkspaceEmojiPanel } from './WorkspaceEmojiPanel';
import { WorkspaceAlbumPanel } from './WorkspaceAlbumPanel';
import { WorkspaceRingtonePanel } from './WorkspaceRingtonePanel';
import { SectionPasswordDialog, type SectionPasswordDialogMode } from './SectionLockDialogs';
import { WorkspaceSelect } from './WorkspaceSelect';
import { WorkspacePagePicker } from './WorkspacePagePicker';
import { WorkspaceAlertDialog, WorkspaceDialog } from './RadixUI';
import { useMobilePlatform } from '../viewport';

interface Props {
  settings: AppSettings;
  pages: PageRecord[];
  databases?: DatabaseRecord[];
  initialSection?: SettingsSectionId;
  unlockedSections?: ReadonlyMap<string, number>;
  onRequestUnlockSection?: (section: SidebarGroup, onUnlocked?: () => void) => void;
  onLockSection?: (sectionId: string) => void;
  onSettings: (patch: Partial<AppSettings>) => Promise<boolean>;
  onSidebarTabsChange: (updater: (tabs: string[]) => string[]) => Promise<boolean>;
  onSidebarGroupsChange: (updater: (groups: SidebarGroup[]) => SidebarGroup[]) => Promise<boolean>;
  onDataChanged: () => Promise<void>;
  onArchiveQuickNotes?: () => Promise<void>;
  onOpenPage?: (id: string) => void;
  onClose: () => void;
  onError: (message: string) => void;
  onNotice: (message: string) => void;
  p2pStatus: P2PSyncStatus;
  onP2PReconnect: () => void;
  onP2PForceSync: () => Promise<void>;
}

export type SettingsSectionId = 'profile' | 'preferences' | 'notifications' | 'help' | 'general' | 'home' | 'sidebar' | 'sections' | 'import' | 'mcp' | 'emoji' | 'album' | 'ringtones' | 'sync' | 'updates';
type SectionId = SettingsSectionId;
type SidebarTabId = 'home' | 'graph' | 'favorites' | 'private' | 'databases';
interface ImportResult { kind: 'page' | 'database' | 'zip' | 'desktop'; name: string; count?: number; folders?: number; pages?: number; databases?: number; assets?: number; resolvedLinks?: number; warnings?: string[] }

interface SectionDefinition {
  id: SectionId;
  label: string;
  description: string;
  group: 'Local' | 'Workspace' | 'Connections';
  icon: LucideIcon;
  keywords: string;
}

const SECTIONS: SectionDefinition[] = [
  { id: 'profile', label: 'Profile & local', description: 'Your local display name and workspace identity.', group: 'Local', icon: UserRound, keywords: 'profile name local user' },
  { id: 'preferences', label: 'Preferences', description: 'Make AL-Dafter look and feel right for you.', group: 'Local', icon: Settings2, keywords: 'preferences appearance theme language light dark' },
  { id: 'notifications', label: 'Notifications', description: 'Choose which in-app notices you want to see.', group: 'Local', icon: Bell, keywords: 'notifications alerts notices save import sync' },
  { id: 'help', label: 'Help & shortcuts', description: 'Keyboard shortcuts and offline workspace guide.', group: 'Local', icon: Keyboard, keywords: 'help shortcuts keyboard hotkeys commands search find zoom copy duplicate sidebar dark light' },
  { id: 'general', label: 'General', description: 'Workspace details, landing page, and local vault.', group: 'Workspace', icon: BookOpen, keywords: 'workspace general name icon landing page home vault backup storage drive folder install location move' },
  { id: 'home', label: 'Home', description: 'Customize Recently visited, Favorites, Quick notes, and My tasks.', group: 'Workspace', icon: Home, keywords: 'home dashboard widgets recently visited favorites quick notes archive auto my tasks checklists display sort' },
  { id: 'sidebar', label: 'Sidebar', description: 'Choose what appears in your sidebar and how it behaves.', group: 'Workspace', icon: PanelLeft, keywords: 'sidebar tabs navigation pages locked favorites databases collapse sections startup preview' },
  { id: 'sections', label: 'Sections', description: 'Organize top-level pages into synced sections and protect them with a password.', group: 'Workspace', icon: FolderLock, keywords: 'sections groups private work password lock protect sync' },
  { id: 'import', label: 'Import', description: 'Bring pages and data into this private workspace.', group: 'Workspace', icon: FolderInput, keywords: 'import text markdown html csv pdf word files drag drop' },
  { id: 'emoji', label: 'Emoji', description: 'See all workspace emojis and add new ones', group: 'Workspace', icon: Smile, keywords: 'emoji custom icons stickers upload workspace' },
  { id: 'album', label: 'Album', description: 'Reusable covers saved across the workspace', group: 'Workspace', icon: ImageIcon, keywords: 'cover album images uploads links workspace' },
  { id: 'ringtones', label: 'Ringtones', description: 'Built-in alert sounds and custom ringtones (max 512 KB).', group: 'Workspace', icon: BellRing, keywords: 'ringtones rings sounds alarm alert audio calendar reminders notifications upload' },
  { id: 'mcp', label: 'AL-Dafter MCP', description: 'Connect compatible desktop tools to your local workspace.', group: 'Connections', icon: Wrench, keywords: 'mcp agent tools stdio server pause disable disconnect config' },
  { id: 'sync', label: 'Sync & devices', description: 'Pair devices directly with encrypted peer-to-peer sync.', group: 'Connections', icon: Wifi, keywords: 'sync devices mobile pairing qr code webrtc p2p encrypted room peers offline' },
  { id: 'updates', label: 'Updates', description: 'Keep the desktop app current with published GitHub releases.', group: 'Connections', icon: Download, keywords: 'updates update release install download version' },
];

const SIDEBAR_TABS: Array<{ id: SidebarTabId; label: string; description?: string; icon: LucideIcon }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'graph', label: 'Graph', icon: Network },
  { id: 'favorites', label: 'Favorites', icon: Star },
  { id: 'private', label: 'Pages', description: 'Show your page sections in the sidebar.', icon: FileText },
  { id: 'databases', label: 'Databases', icon: Database },
];

const TEXT_IMPORT_ACCEPT = '.txt,.md,.markdown,.html,.htm,.csv,.tsv,.docx,.zip,text/plain,text/markdown,text/html,text/csv,application/zip,application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const ALL_IMPORT_ACCEPT = TEXT_IMPORT_ACCEPT;
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function initials(name: string): string {
  return name.trim().charAt(0).toUpperCase() || 'A';
}

function fileTitle(file: File): string {
  return file.name.replace(/\.[^.]+$/, '').trim() || 'Imported';
}

function delimiterFor(text: string): string {
  const sample = text.slice(0, 4096);
  const counts = new Map([[',', 0], [';', 0], ['\t', 0]] as Array<[string, number]>);
  let quoted = false;
  for (const character of sample) {
    if (character === '"') quoted = !quoted;
    if (quoted) continue;
    if (character === '\n') break;
    const current = counts.get(character);
    if (current !== undefined) counts.set(character, current + 1);
  }
  const [best] = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  return best?.[1] ? best[0] : ',';
}

function parseDelimited(text: string): string[][] {
  const delimiter = delimiterFor(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index] ?? '';
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') { cell += '"'; index += 1; }
      else if (character === '"') quoted = false;
      else cell += character;
      continue;
    }
    if (character === '"' && cell.length === 0) quoted = true;
    else if (character === delimiter) { row.push(cell); cell = ''; }
    else if (character === '\n' || character === '\r') {
      if (character === '\r' && text[index + 1] === '\n') index += 1;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += character;
  }
  if (cell.length > 0 || row.length > 0) { row.push(cell); rows.push(row); }
  return rows.filter((items) => items.some((item) => item.trim().length > 0));
}

function columnType(values: string[]): DatabaseColumn['type'] {
  const present = values.filter((value) => value.trim().length > 0);
  if (present.length === 0) return 'text';
  if (present.every((value) => /^(true|false)$/i.test(value.trim()))) return 'checkbox';
  const numeric = present.every((value) => {
    const trimmed = value.trim();
    if (!/^-?\d+(?:\.\d+)?$/.test(trimmed) || /^-?0\d+/.test(trimmed)) return false;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) && (!Number.isInteger(parsed) || Number.isSafeInteger(parsed));
  });
  return numeric ? 'number' : 'text';
}

function cellValue(value: string, type: DatabaseColumn['type']): CellValue {
  if (type === 'number') return value.trim() ? Number(value) : null;
  if (type === 'checkbox') return /^true$/i.test(value.trim());
  return value;
}

async function importOne(file: File, onProgress?: (progress: ImportProgress) => void): Promise<ImportResult> {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (extension === 'pdf' || extension === 'doc') {
    throw new Error(`${file.name}: .pdf and .doc are not supported. Use .docx, .md, .txt, .html, .csv or .zip.`);
  }
  if (extension === 'docx') {
    const result = await importDocx(file);
    const created = await api.pages.create({ title: result.title.slice(0, 500), icon: '📄', parentId: null });
    await insertBlocksChunked(created.page.id, result.blocks);
    return { kind: 'page', name: file.name, count: result.blocks.length, warnings: result.warnings };
  }
  if (extension === 'zip') {
    const result = await importWorkspaceZip(file, onProgress);
    return {
      kind: 'zip',
      name: file.name,
      folders: result.folders,
      pages: result.pages,
      databases: result.databases,
      assets: result.assets,
      resolvedLinks: result.resolvedLinks,
      warnings: result.warnings,
    };
  }
  if (!['txt', 'md', 'markdown', 'html', 'htm', 'csv', 'tsv'].includes(extension)) {
    throw new Error(`${file.name} is not a supported import file.`);
  }
  if (file.size > 10 * 1024 * 1024) throw new Error(`${file.name} is larger than the 10 MB import limit.`);
  const text = await file.text();
  if (extension === 'csv' || extension === 'tsv') {
    const rows = parseDelimited(text.replace(/^\uFEFF/, ''));
    const headers = rows.shift();
    if (!headers || headers.length === 0) throw new Error(`${file.name} does not contain a header row.`);
    const columns: DatabaseColumn[] = headers.map((header, index) => ({
      id: index === 0 ? 'title' : `column-${index + 1}`,
      name: header.trim() || `Column ${index + 1}`,
      type: columnType(rows.map((row) => row[index] ?? '')),
    }));
    const importedRows = rows.map((row) => {
      const cells: Record<string, CellValue> = {};
      columns.forEach((column, index) => { cells[column.id] = cellValue(row[index] ?? '', column.type); });
      return cells;
    });
    await api.databases.create({
      name: fileTitle(file), description: `Imported from ${file.name}`, icon: '📊', pageId: null,
      viewType: 'table', columns, rows: importedRows,
    });
    return { kind: 'database', name: file.name, count: rows.length };
  }
  let pageTitle = fileTitle(file);
  let blocks;
  if (extension === 'html' || extension === 'htm') {
    const parsedHtml = htmlToPageBlocks(text);
    if (parsedHtml.title) pageTitle = parsedHtml.title;
    blocks = parsedHtml.blocks;
  } else {
    const parsedMd = parseRichMarkdownToBlocks(text, [], { includeFrontmatterSummary: true });
    // Only an explicit YAML frontmatter `title:` overrides the imported filename;
    // an inline H1 stays as the document's heading block.
    if (parsedMd.frontmatter.title) pageTitle = parsedMd.frontmatter.title;
    blocks = parsedPasteBlocksToNewBlocks(parsedMd.blocks);
  }
  // Long Notion/Obsidian Markdown documents routinely exceed the vault's per-call
  // block limit, so create the page first and insert its blocks in accepted chunks.
  const created = await api.pages.create({
    title: pageTitle.slice(0, 500),
    icon: extension === 'html' || extension === 'htm' ? '🌐' : extension === 'md' || extension === 'markdown' ? '📝' : '📄',
    parentId: null,
  });
  await insertBlocksChunked(created.page.id, blocks);
  return { kind: 'page', name: file.name, count: blocks.length };
}

function ToggleSwitch({ checked, onChange, label, disabled = false }: {
  checked: boolean; onChange: () => void; label: string; disabled?: boolean;
}): React.ReactElement {
  return <button type="button" className={`toggle-switch ${checked ? 'is-on' : ''}`} role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={onChange}><span /></button>;
}

function SettingRow({ title, description, children }: {
  title: string; description?: string; children: React.ReactNode;
}): React.ReactElement {
  return <div className="setting-row"><div><strong dir="auto">{title}</strong>{description && <span dir="auto">{description}</span>}</div><div className="setting-row-control">{children}</div></div>;
}

function SettingsGroup({ title, description, children }: {
  title: string; description?: string; children: React.ReactNode;
}): React.ReactElement {
  return <section className="settings-group"><h2 dir="auto">{title}</h2>{description && <p className="settings-group-description" dir="auto">{description}</p>}{children}</section>;
}

function WorkspaceGlyph({ icon, size = 22 }: { icon: string; size?: number }): React.ReactElement {
  if (icon === 'logo') return <img className="workspace-glyph" src={logo} alt="" style={{ width: size, height: size }} />;
  return <span className="workspace-glyph" style={{ width: size, height: size }}><PageIcon name={icon} size={size} /></span>;
}

function SidebarPreview({ tabs, showLocked, sectionsCollapsed, name, icon, groups, pages }: {
  tabs: SidebarTabId[];
  showLocked: boolean;
  sectionsCollapsed: boolean;
  name: string;
  icon: string;
  groups: SidebarGroup[];
  pages: PageRecord[];
}): React.ReactElement {
  const showHome = tabs.includes('home');
  const showGraph = tabs.includes('graph');
  const showFavorites = tabs.includes('favorites');
  const showPages = tabs.includes('private');
  const showDatabases = tabs.includes('databases');
  const pageById = useMemo(() => new Map(pages.map((page) => [page.id, page])), [pages]);
  const unlockedGroups = groups.filter((group) => !group.passwordLock);
  const lockedGroups = groups.filter((group) => Boolean(group.passwordLock));
  const favoritePages = pages.filter((page) => page.favorite && !page.hiddenInTree && !lockedGroups.some((group) => group.pageIds.includes(page.id))).slice(0, 2);
  const previewUnlockedGroups = unlockedGroups.length > 0
    ? unlockedGroups.slice(0, 2)
    : (groups.length === 0 ? [{ id: 'preview-default', name: 'Workspace', pageIds: [] as string[] }] : []);
  const previewLockedGroups = lockedGroups.length > 0
    ? lockedGroups.slice(0, 2)
    : [{ id: 'preview-locked', name: 'Private', pageIds: [] as string[] }];

  return (
    <div className="sidebar-preview-shell" aria-label={`Sidebar preview for ${name}`}>
      <div className="sidebar-preview">
        <div className="sidebar-preview-header">
          <img className="sidebar-preview-logo" src={logo} alt="" width={15} height={15} />
          <PanelLeftClose size={12} aria-hidden="true" />
          <span className="sidebar-preview-spacer" />
          <Inbox size={12} aria-hidden="true" />
          <SquarePen size={12} aria-hidden="true" />
        </div>

        <div className="sidebar-preview-search">
          <Search size={11} aria-hidden="true" />
          <span>Search</span>
          <kbd>Ctrl K</kbd>
        </div>

        <div className="sidebar-preview-nav">
          {showHome && <span className="sidebar-preview-nav-item"><Home size={11} aria-hidden="true" /><span>Home</span></span>}
          {showGraph && <span className="sidebar-preview-nav-item"><Network size={11} aria-hidden="true" /><span>Graph</span></span>}
          <span className="sidebar-preview-nav-item"><BookOpen size={11} aria-hidden="true" /><span>Library</span></span>
          <span className="sidebar-preview-nav-item"><CalendarDays size={11} aria-hidden="true" /><span>Meetings</span></span>
        </div>

        <div className="sidebar-preview-body">
          {showFavorites && (
            <div className="sidebar-preview-section">
              <div className="sidebar-preview-section-title">
                {sectionsCollapsed ? <ChevronRight size={10} aria-hidden="true" /> : <ChevronDown size={10} aria-hidden="true" />}
                <span>Favorites</span>
              </div>
              {!sectionsCollapsed && (favoritePages.length > 0 ? favoritePages.map((page) => (
                <div className="sidebar-preview-row" key={page.id}>
                  <PageIcon name={page.icon} size={11} />
                  <span dir="auto">{page.title || 'Untitled'}</span>
                </div>
              )) : (
                <div className="sidebar-preview-row">
                  <Star size={11} aria-hidden="true" />
                  <span>Pinned page</span>
                </div>
              ))}
            </div>
          )}

          {showPages && (
            <>
              {showLocked && previewLockedGroups.map((group) => (
                <div className="sidebar-preview-section" key={group.id}>
                  <div className="sidebar-preview-section-title is-locked">
                    {sectionsCollapsed ? <ChevronRight size={10} aria-hidden="true" /> : <ChevronDown size={10} aria-hidden="true" />}
                    <Lock size={10} aria-hidden="true" />
                    <span dir="auto">{group.name}</span>
                  </div>
                  {!sectionsCollapsed && (
                    <div className="sidebar-preview-locked-pill">
                      <Lock size={10} aria-hidden="true" />
                      <span>Locked · Enter password</span>
                    </div>
                  )}
                </div>
              ))}

              {previewUnlockedGroups.map((group) => {
                const items = group.pageIds
                  .map((id) => pageById.get(id))
                  .filter((item): item is PageRecord => Boolean(item && !item.hiddenInTree))
                  .slice(0, 2);
                return (
                  <div className="sidebar-preview-section" key={group.id}>
                    <div className="sidebar-preview-section-title">
                      {sectionsCollapsed ? <ChevronRight size={10} aria-hidden="true" /> : <ChevronDown size={10} aria-hidden="true" />}
                      <span dir="auto">{group.name}</span>
                    </div>
                    {!sectionsCollapsed && (items.length > 0 ? items.map((page) => (
                      <div className="sidebar-preview-row" key={page.id}>
                        <PageIcon name={page.icon} size={11} />
                        <span dir="auto">{page.title || 'Untitled'}</span>
                      </div>
                    )) : (
                      <div className="sidebar-preview-row">
                        <FileText size={11} aria-hidden="true" />
                        <span>Project notes</span>
                      </div>
                    ))}
                  </div>
                );
              })}
            </>
          )}

          {showDatabases && (
            <div className="sidebar-preview-section">
              <div className="sidebar-preview-row">
                <Database size={11} aria-hidden="true" />
                <span>Databases</span>
              </div>
            </div>
          )}

          {!showFavorites && !showPages && !showDatabases && (
            <span className="sidebar-preview-empty">All page sections hidden</span>
          )}
        </div>

        <div className="sidebar-preview-footer">
          <div className="sidebar-preview-workspace-btn">
            <WorkspaceGlyph icon={icon} size={14} />
            <span dir="auto">{name}</span>
            <ChevronsUpDown size={10} aria-hidden="true" />
          </div>
          <div className="sidebar-preview-footer-icons">
            <CircleHelp size={12} aria-hidden="true" />
            <Grid2X2 size={12} aria-hidden="true" />
          </div>
        </div>
      </div>
      <div className="sidebar-preview-badge">Preview</div>
    </div>
  );
}

function UpdatesPanel({ onError, onNotice }: { onError: (message: string) => void; onNotice: (message: string) => void }): React.ReactElement {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionError, setActionError] = useState<string | null>(null);
  const refresh = useCallback(async (): Promise<void> => {
    try {
      const next = await api.updates.status();
      setStatus(next);
      setActionError(next.error);
    } catch (error) {
      setActionError(messageOf(error));
    }
  }, []);
  useEffect(() => {
    const unsubscribe = api.updates.onStatus((next) => { setStatus(next); setActionError(next.error); });
    void refresh().finally(() => setLoading(false));
    return unsubscribe;
  }, [refresh]);
  useEffect(() => {
    if (!status?.checking && !status?.downloading) return;
    const timer = window.setInterval(() => void refresh(), 1000);
    return () => window.clearInterval(timer);
  }, [refresh, status?.checking, status?.downloading]);
  const check = async (): Promise<void> => {
    setActionError(null);
    try {
      const next = await api.updates.check();
      setStatus(next);
      if (next.supported && !next.available && !next.error) onNotice('AL-Dafter is up to date.');
    } catch (error) { setActionError(messageOf(error)); onError(messageOf(error)); }
  };
  const download = async (): Promise<void> => {
    setActionError(null);
    try { setStatus(await api.updates.download()); }
    catch (error) { setActionError(messageOf(error)); onError(messageOf(error)); }
  };
  const install = async (): Promise<void> => {
    if (!window.confirm('Back up the local vault, restart AL-Dafter, and install the downloaded update?')) return;
    setActionError(null);
    try { await api.updates.install(); }
    catch (error) { setActionError(messageOf(error)); onError(messageOf(error)); }
  };
  return (
    <SettingsGroup title="Desktop updates" description="AL-Dafter checks public GitHub Releases over HTTPS. Choose Restart and install when a download is ready.">
      {loading ? <div className="settings-empty-state" role="status">Checking update status…</div> : !status ? (
        <div className="settings-inline-error" role="alert">Update status is unavailable. {actionError}</div>
      ) : !status.supported ? (
        <div className="settings-info-card"><Download size={19} /><div><strong>Updates are managed by the desktop app</strong><p>Open the installed Windows or Linux app to check for updates. The mobile web app refreshes through the browser.</p></div></div>
      ) : (
        <div className="update-status">
          <div><strong>Current version</strong><span>{status.currentVersion}</span></div>
          <div><strong>Latest status</strong><span>{status.downloaded ? `Version ${status.version} is ready to install` : status.available ? `Version ${status.version} is available` : status.checking ? 'Checking for updates…' : status.error ? 'Update check failed' : 'No update available'}</span></div>
          {status.downloading && <div className="update-progress" role="status" aria-label={`Downloading update ${status.progress} percent`}><span style={{ width: `${status.progress}%` }} /><small>{status.progress}%</small></div>}
          {(status.error || actionError) && <div className="settings-inline-error" role="alert">{status.error || actionError}</div>}
          <div className="settings-actions-row">
            {status.downloaded
              ? <button type="button" className="primary-button" onClick={() => void install()}><Download size={15} />Restart and install</button>
              : status.available
                ? <button type="button" className="primary-button" disabled={status.downloading} onClick={() => void download()}><Download size={15} />{status.downloading ? 'Downloading…' : 'Download update'}</button>
                : <button type="button" className="secondary-button" disabled={status.checking || status.downloading} onClick={() => void check()}><RefreshCw size={15} className={status.checking ? 'is-spinning' : ''} />{status.checking ? 'Checking…' : 'Check for updates'}</button>}
          </div>
        </div>
      )}
    </SettingsGroup>
  );
}

export function SettingsView({ settings, pages, databases = [], initialSection = 'general', unlockedSections, onRequestUnlockSection, onLockSection, onSettings, onSidebarTabsChange, onSidebarGroupsChange, onDataChanged, onArchiveQuickNotes, onOpenPage, onClose, onError, onNotice, p2pStatus, onP2PReconnect, onP2PForceSync }: Props): React.ReactElement {
  const [activeSection, setActiveSection] = useState<SectionId>(initialSection);
  const [query, setQuery] = useState('');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const isMobile = useMobilePlatform();
  const [isNarrowDrawer, setIsNarrowDrawer] = useState(() => (
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 760px)').matches
      : false
  ));
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 760px)');
    const sync = (): void => {
      setIsNarrowDrawer(mq.matches);
      if (!mq.matches) setMobileNavOpen(false);
    };
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  const [profileName, setProfileName] = useState(settings.profileName);
  const [workspaceName, setWorkspaceName] = useState(settings.workspaceName);
  const [workspaceIcon, setWorkspaceIcon] = useState(settings.workspaceIcon);
  const [status, setStatus] = useState<VaultStatus | null>(null);
  const [storageInfo, setStorageInfo] = useState<DesktopStorageInfo | null>(null);
  const [storageBusy, setStorageBusy] = useState(false);
  const [storageConfirm, setStorageConfirm] = useState<null | 'move-data' | 'reset-data' | 'move-app'>(null);
  const [traySupported, setTraySupported] = useState(true);
  useEffect(() => {
    if (isMobile || !api.desktop) return;
    let active = true;
    void api.desktop.getSettings().then((info) => {
      if (active) setTraySupported(info.traySupported);
    }).catch(() => undefined);
    if (api.desktop.getStorageInfo) {
      void api.desktop.getStorageInfo().then((info) => {
        if (active) setStorageInfo(info);
      }).catch(() => undefined);
    }
    return () => { active = false; };
  }, [isMobile]);
  const [integrity, setIntegrity] = useState('');
  const [agent, setAgent] = useState<AgentAccessConfig | null>(null);
  const [copied, setCopied] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [backupBusyLabel, setBackupBusyLabel] = useState('');
  const [localBackups, setLocalBackups] = useState<BackupEntry[]>([]);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState('');
  const [workspaceIconSaving, setWorkspaceIconSaving] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [passwordDialog, setPasswordDialog] = useState<{ sectionId: string; mode: SectionPasswordDialogMode } | null>(null);
  const [dragging, setDragging] = useState(false);
  const unlockedMap = unlockedSections ?? new Map<string, number>();
  const closeRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const contentHeadingRef = useRef<HTMLHeadingElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const backupRestoreInputRef = useRef<HTMLInputElement>(null);
  const workspaceIconInputRef = useRef<HTMLInputElement>(null);
  const profileDirtyRef = useRef(false);
  const workspaceNameDirtyRef = useRef(false);
  const workspaceIconDirtyRef = useRef(false);

  useEffect(() => {
    if (!profileDirtyRef.current) setProfileName(settings.profileName);
  }, [settings.profileName]);
  useEffect(() => { if (!workspaceNameDirtyRef.current) setWorkspaceName(settings.workspaceName); }, [settings.workspaceName]);
  useEffect(() => { if (!workspaceIconDirtyRef.current) setWorkspaceIcon(settings.workspaceIcon); }, [settings.workspaceIcon]);

  const refreshBackups = useCallback(async (): Promise<void> => {
    try {
      const list = await api.backups.list();
      setLocalBackups(list);
    } catch {
      // Ignore if backup listing is temporarily unavailable.
    }
  }, []);

  useEffect(() => {
    void Promise.all([api.status(), api.integrity(), api.agentConfig(), api.backups.list().catch(() => [] as BackupEntry[])])
      .then(([nextStatus, nextIntegrity, nextAgent, nextBackups]) => {
        setStatus(nextStatus);
        setIntegrity(nextIntegrity);
        setAgent(nextAgent);
        setLocalBackups(nextBackups);
      })
      .catch((error) => onError(messageOf(error)));
  }, [onDataChanged, onError]);

  const availableSections = useMemo(
    () => (isMobile ? SECTIONS.filter((section) => section.id !== 'mcp') : SECTIONS),
    [isMobile],
  );
  const filteredSections = useMemo(() => {
    const term = query.trim().toLowerCase();
    return term ? availableSections.filter((section) => `${section.label} ${section.keywords}`.toLowerCase().includes(term)) : availableSections;
  }, [availableSections, query]);

  useEffect(() => {
    if (filteredSections.length > 0 && !filteredSections.some((section) => section.id === activeSection)) {
      setActiveSection(filteredSections[0]?.id ?? 'profile');
      contentRef.current?.scrollTo({ top: 0 });
      window.requestAnimationFrame(() => contentHeadingRef.current?.focus());
    }
  }, [activeSection, filteredSections]);

  const activeDefinition = SECTIONS.find((section) => section.id === activeSection) ?? SECTIONS[0]!;
  const ActiveIcon = activeDefinition.icon;
  const sidebarTabs = (Array.isArray(settings.sidebarTabs) ? settings.sidebarTabs : []) as SidebarTabId[];
  const sidebarGroups = Array.isArray(settings.sidebarGroups) ? settings.sidebarGroups : [];
  const groupPages = pages.filter((page) => !page.hiddenInTree && !page.parentId);
  const ownerByPageId = useMemo(() => {
    const map = new Map<string, string>();
    for (const group of sidebarGroups) {
      for (const pageId of group.pageIds) {
        if (!map.has(pageId)) map.set(pageId, group.id);
      }
    }
    return map;
  }, [sidebarGroups]);
  const config = agent ? JSON.stringify({ mcpServers: { 'al-dafter': { command: agent.command, args: agent.args, env: agent.env } } }, null, 2) : '';

  const saveProfile = async (): Promise<void> => {
    const next = profileName.trim() || settings.profileName || 'Local user';
    setProfileName(next);
    if (next !== settings.profileName) {
      const saved = await onSettings({ profileName: next });
      if (!saved) { setProfileName(settings.profileName); profileDirtyRef.current = true; return; }
    }
    profileDirtyRef.current = false;
  };

  const saveWorkspaceName = async (): Promise<void> => {
    const next = workspaceName.trim() || 'AL-Dafter';
    setWorkspaceName(next);
    if (next !== settings.workspaceName) {
      const saved = await onSettings({ workspaceName: next });
      if (!saved) { setWorkspaceName(settings.workspaceName); workspaceNameDirtyRef.current = true; return; }
    }
    workspaceNameDirtyRef.current = false;
  };

  const saveWorkspaceIcon = async (): Promise<void> => {
    const next = workspaceIcon.trim() || 'logo';
    setWorkspaceIcon(next);
    if (next !== settings.workspaceIcon) {
      const saved = await onSettings({ workspaceIcon: next });
      if (!saved) { setWorkspaceIcon(settings.workspaceIcon); workspaceIconDirtyRef.current = true; return; }
    }
    workspaceIconDirtyRef.current = false;
  };

  const uploadWorkspaceIcon = (file: File): void => {
    if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') { onError('Choose a PNG, JPG, GIF, or WebP image.'); return; }
    setWorkspaceIconSaving(true);
    void uploadAsset(file, { maxDimension: 256, mime: 'image/webp', quality: 0.9 })
      .then(async (reference) => {
        const saved = await onSettings({ workspaceIcon: reference });
        if (saved) { setWorkspaceIcon(reference); workspaceIconDirtyRef.current = false; onNotice('Workspace image updated.'); }
        else setWorkspaceIcon(settings.workspaceIcon);
      })
      .catch((error) => onError(error instanceof Error ? error.message : String(error)))
      .finally(() => setWorkspaceIconSaving(false));
  };

  // A→Z Account settings — profile photo (help/account-settings#change-your-profile-photo):
  // a local image stored with the workspace; no account or cloud upload.
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const [avatarSaving, setAvatarSaving] = useState(false);
  const uploadProfileAvatar = (file: File): void => {
    if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') { onError('Choose a PNG, JPG, GIF, or WebP image.'); return; }
    setAvatarSaving(true);
    void uploadAsset(file, { maxDimension: 256, mime: 'image/webp', quality: 0.9 })
      .then(async (reference) => {
        const saved = await onSettings({ profileAvatar: reference });
        if (saved) onNotice('Profile photo updated.');
      })
      .catch((error) => onError(error instanceof Error ? error.message : String(error)))
      .finally(() => setAvatarSaving(false));
  };

  const saveGroups = async (updater: (groups: SidebarGroup[]) => SidebarGroup[], notice = 'Sections updated and queued for sync.'): Promise<boolean> => {
    const saved = await onSidebarGroupsChange(updater);
    if (saved) onNotice(notice);
    return saved;
  };

  const addGroup = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    const name = newGroupName.trim();
    if (!name) { onError('Enter a section name.'); return; }
    const group: SidebarGroup = { id: `group-${Date.now().toString(36)}`, name, pageIds: [] };
    if (await saveGroups((groups) => [...groups, group])) setNewGroupName('');
  };

  const renameGroup = async (id: string, name: string): Promise<boolean> => {
    const nextName = name.trim();
    if (!nextName) return false;
    const group = sidebarGroups.find((item) => item.id === id);
    if (!group || group.name === nextName) return true;
    if (group.passwordLock && !isSectionUnlocked(group, unlockedMap)) {
      onError(`Unlock "${group.name}" before renaming it.`);
      return false;
    }
    return saveGroups((groups) => groups.map((item) => item.id === id ? { ...item, name: nextName } : item));
  };

  const toggleGroupPage = (id: string, pageId: string): void => {
    const group = sidebarGroups.find((item) => item.id === id);
    if (!group) return;
    if (group.passwordLock && !isSectionUnlocked(group, unlockedMap)) {
      onRequestUnlockSection?.(group);
      return;
    }
    // Also prevent moving a page out of another locked section without unlocking it first.
    const otherLocked = sidebarGroups.find((candidate) => candidate.id !== id && candidate.passwordLock && !isSectionUnlocked(candidate, unlockedMap) && candidate.pageIds.includes(pageId));
    if (otherLocked) {
      onRequestUnlockSection?.(otherLocked);
      return;
    }
    // Single-section exclusivity: checking a page into a section atomically removes it
    // from every other section so a page can never belong to both a locked and an unlocked section.
    const currentlyInTarget = group.pageIds.includes(pageId);
    void saveGroups((groups) => dedupeSidebarGroups(groups.map((item) => {
      if (item.id === id) {
        const pageIds = currentlyInTarget
          ? item.pageIds.filter((page) => page !== pageId)
          : [...item.pageIds.filter((page) => page !== pageId), pageId];
        return { ...item, pageIds };
      }
      if (!currentlyInTarget && item.pageIds.includes(pageId)) {
        return { ...item, pageIds: item.pageIds.filter((page) => page !== pageId) };
      }
      return item;
    })));
  };

  const removeGroup = (id: string): void => {
    const group = sidebarGroups.find((item) => item.id === id);
    if (!group) return;
    if (group.passwordLock && !isSectionUnlocked(group, unlockedMap)) {
      onRequestUnlockSection?.(group, () => {
        void saveGroups((groups) => groups.filter((item) => item.id !== id));
      });
      return;
    }
    void saveGroups((groups) => groups.filter((item) => item.id !== id));
  };

  const saveSectionLock = async (sectionId: string, nextLock: SectionPasswordLock | undefined): Promise<boolean> => {
    const notice = nextLock
      ? 'Section password saved and synced to all devices.'
      : 'Section password removed across all devices.';
    const saved = await saveGroups(
      (groups) => groups.map((item) => {
        if (item.id !== sectionId) return item;
        if (!nextLock) {
          const { passwordLock: _removed, ...rest } = item;
          return rest;
        }
        return { ...item, passwordLock: nextLock };
      }),
      notice,
    );
    if (saved) onLockSection?.(sectionId);
    return saved;
  };

  const copyConfig = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(config);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      onError('Could not copy the connection settings.');
    }
  };

  const backup = async (): Promise<void> => {
    setBackingUp(true);
    setBackupBusyLabel('Creating local backup…');
    try {
      const result: BackupResult = await api.backup();
      if (!result.path.startsWith('AL-Dafter IndexedDB backup')) await api.showBackup(result.path);
      await refreshBackups();
      onNotice('Local backup created.');
    } catch (error) {
      onError(messageOf(error));
    } finally {
      setBackingUp(false);
      setBackupBusyLabel('');
    }
  };

  const exportFullBackupZip = async (): Promise<void> => {
    setBackingUp(true);
    setBackupBusyLabel('Preparing workspace archive…');
    try {
      const exported = await exportFullWorkspaceBackup({
        onProgress: (label) => setBackupBusyLabel(label),
      });
      const url = URL.createObjectURL(exported.blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = exported.filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      onNotice(`Exported full workspace backup (${exported.pageCount} pages, ${exported.assetCount} attachments, ${formatFileSizeShort(exported.totalBytes)}).`);
    } catch (error) {
      onError(messageOf(error));
    } finally {
      setBackingUp(false);
      setBackupBusyLabel('');
    }
  };

  const restoreFromBackupZip = async (file: File): Promise<void> => {
    if (!window.confirm('Restore workspace from this backup archive? A safety backup of your current workspace will be created automatically before restoring.')) return;
    setBackingUp(true);
    setBackupBusyLabel('Validating backup archive…');
    try {
      const result = await restoreFullWorkspaceBackup(file, {
        onProgress: (label) => setBackupBusyLabel(label),
      });
      await onDataChanged();
      await refreshBackups();
      onNotice(`Workspace restored (${result.pages} pages, ${result.databases} databases, ${result.assets} attachments). Safety backup saved.`);
    } catch (error) {
      onError(messageOf(error));
    } finally {
      setBackingUp(false);
      setBackupBusyLabel('');
    }
  };

  const restoreLocalBackup = async (entry: BackupEntry): Promise<void> => {
    const formattedDate = new Date(entry.createdAt).toLocaleString();
    if (!window.confirm(`Restore the local backup from ${formattedDate}? A safety backup of your current workspace will be created first.`)) return;
    setBackingUp(true);
    setBackupBusyLabel('Creating safety backup and restoring…');
    try {
      await api.backups.restore(entry.path);
      await onDataChanged();
      await refreshBackups();
      onNotice('Workspace restored from local backup. A safety backup of your previous data was saved.');
    } catch (error) {
      onError(messageOf(error));
    } finally {
      setBackingUp(false);
      setBackupBusyLabel('');
    }
  };

  const restoreSqliteFile = async (): Promise<void> => {
    if (!api.backups.restoreSqliteFile) return;
    if (!window.confirm('Choose a .sqlite AL-Dafter backup file to restore? A safety backup of your current vault will be created automatically before restoring.')) return;
    setBackingUp(true);
    setBackupBusyLabel('Restoring SQLite backup…');
    try {
      const result = await api.backups.restoreSqliteFile();
      if (!result) return;
      await onDataChanged();
      await refreshBackups();
      onNotice('Workspace restored from SQLite backup file. A safety backup of your previous vault was saved.');
    } catch (error) {
      onError(messageOf(error));
    } finally {
      setBackingUp(false);
      setBackupBusyLabel('');
    }
  };

  const setTabs = (updater: (tabs: SidebarTabId[]) => SidebarTabId[]): void => {
    void onSidebarTabsChange((tabs) => updater(tabs as SidebarTabId[]) as AppSettings['sidebarTabs']);
  };

  const exportMarkdownVault = async (): Promise<void> => {
    setBackingUp(true);
    setBackupBusyLabel('Exporting Markdown vault…');
    try {
      const exported = await exportVaultAsMarkdownZip({
        onProgress: (label) => setBackupBusyLabel(label),
      });
      const url = URL.createObjectURL(exported.blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = exported.filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      onNotice(`Exported Markdown vault (${exported.pages} pages, ${exported.databases} databases, ${exported.assets} attachments).`);
    } catch (error) {
      onError(messageOf(error));
    } finally {
      setBackingUp(false);
      setBackupBusyLabel('');
    }
  };

  const formatVaultImportSummary = (result: { folders?: number; pages?: number; databases?: number; assets?: number; resolvedLinks?: number; warnings?: string[] }): string => {
    const parts = [
      (result.folders ?? 0) > 0 ? `${result.folders} folder${result.folders === 1 ? '' : 's'}` : '',
      (result.pages ?? 0) > 0 ? `${result.pages} page${result.pages === 1 ? '' : 's'}` : '',
      (result.databases ?? 0) > 0 ? `${result.databases} database${result.databases === 1 ? '' : 's'}` : '',
      (result.assets ?? 0) > 0 ? `${result.assets} attachment${result.assets === 1 ? '' : 's'}` : '',
      (result.resolvedLinks ?? 0) > 0 ? `${result.resolvedLinks} link${result.resolvedLinks === 1 ? '' : 's'} resolved` : '',
    ].filter(Boolean).join(', ');
    const warnings = result.warnings ?? [];
    const warningTail = warnings.length > 0 ? ` (${warnings.length} warning${warnings.length === 1 ? '' : 's'}: ${warnings.slice(0, 2).join(' ')})` : '';
    return parts ? `Import finished: ${parts}.${warningTail}` : `Import finished.${warningTail}`;
  };

  const importDesktopOrWebFolder = async (): Promise<void> => {
    if (importing) return;
    if (api.desktop?.pickImportFolder) {
      setImporting(true);
      setImportProgress('Scanning folder…');
      try {
        const picked = await api.desktop.pickImportFolder();
        if (!picked) return;
        const result = await importVaultFolder(
          picked.files,
          picked.folderName,
          (progress) => setImportProgress(`${progress.current}/${progress.total} · ${progress.label}`),
        );
        await onDataChanged();
        onNotice(formatVaultImportSummary(result));
      } catch (error) {
        onError(messageOf(error));
      } finally {
        setImportProgress('');
        setImporting(false);
      }
      return;
    }
    folderInputRef.current?.click();
  };

  const importSelectedWebFolder = async (fileList: File[]): Promise<void> => {
    if (fileList.length === 0 || importing) return;
    setImporting(true);
    setImportProgress('Reading folder files…');
    try {
      const entries: VaultImportFileEntry[] = [];
      let totalBytes = 0;
      for (const file of fileList) {
        const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
        totalBytes += file.size;
        if (totalBytes > 250 * 1024 * 1024) throw new Error('Selected folder exceeds the 250 MB import limit.');
        entries.push({ path: rel, data: new Uint8Array(await file.arrayBuffer()) });
      }
      const folderName = entries[0]?.path.split('/')[0] || 'Imported folder';
      const result = await importVaultFolder(
        entries,
        folderName,
        (progress) => setImportProgress(`${progress.current}/${progress.total} · ${progress.label}`),
      );
      await onDataChanged();
      onNotice(formatVaultImportSummary(result));
    } catch (error) {
      onError(messageOf(error));
    } finally {
      setImportProgress('');
      setImporting(false);
    }
  };

  const pickFiles = (accept: string): void => {
    if (!fileInputRef.current) return;
    fileInputRef.current.accept = accept;
    fileInputRef.current.click();
  };

  const importFiles = async (files: File[]): Promise<void> => {
    if (files.length === 0 || importing) return;
    setImporting(true);
    setImportProgress('Preparing local import…');
    const errors: string[] = [];
    const imported: ImportResult[] = [];
    const desktop: ImportResult[] = [];
    for (const file of files) {
      try {
        const result = await importOne(file, (progress) => setImportProgress(`${progress.current}/${progress.total} · ${progress.label}`));
        if (result.kind === 'desktop') desktop.push(result); else imported.push(result);
      } catch (error) {
        errors.push(messageOf(error));
      }
    }
    if (imported.length > 0) await onDataChanged().catch((error) => errors.push(messageOf(error)));
    const folderCount = imported.reduce((total, item) => total + (item.folders ?? 0), 0);
    const pageCount = imported.reduce((total, item) => total + (item.kind === 'page' ? 1 : item.kind === 'zip' ? (item.pages ?? 0) : 0), 0);
    const databaseCount = imported.reduce((total, item) => total + (item.kind === 'database' ? 1 : item.kind === 'zip' ? (item.databases ?? 0) : 0), 0);
    const rowCount = imported.filter((item) => item.kind === 'database').reduce((total, item) => total + (item.count ?? 0), 0);
    const assetCount = imported.reduce((total, item) => total + (item.kind === 'zip' ? (item.assets ?? 0) : 0), 0);
    const linkCount = imported.reduce((total, item) => total + (item.resolvedLinks ?? 0), 0);
    const summary = [
      folderCount > 0 ? `${folderCount} folder${folderCount === 1 ? '' : 's'}` : '',
      pageCount > 0 ? `${pageCount} page${pageCount === 1 ? '' : 's'}` : '',
      databaseCount > 0 ? `${databaseCount} database${databaseCount === 1 ? '' : 's'}${rowCount > 0 ? ` (${rowCount} rows)` : ''}` : '',
      assetCount > 0 ? `${assetCount} attachment${assetCount === 1 ? '' : 's'}` : '',
      linkCount > 0 ? `${linkCount} link${linkCount === 1 ? '' : 's'} resolved` : '',
      desktop.length > 0 ? `${desktop.length} PDF/Word file${desktop.length === 1 ? '' : 's'} selected for the desktop picker` : '',
    ].filter(Boolean).join(', ');
    const warnings = imported.flatMap((item) => item.warnings ?? []);
    if (summary) onNotice(`Import finished: ${summary}.${warnings.length > 0 ? ` ${warnings.length} file${warnings.length === 1 ? '' : 's'} skipped with a warning: ${warnings.slice(0, 3).join(' ')}` : ''}`);
    else if (warnings.length > 0) onNotice(`Import finished with ${warnings.length} warning${warnings.length === 1 ? '' : 's'}: ${warnings.slice(0, 3).join(' ')}`);
    if (errors.length > 0) onError(errors.join(' '));
    setImportProgress('');
    setImporting(false);
  };

  const selectSection = (id: SectionId): void => {
    const wasMobileNavOpen = mobileNavOpen;
    setActiveSection(id);
    setMobileNavOpen(false);
    contentRef.current?.scrollTo({ top: 0 });
    if (wasMobileNavOpen) window.requestAnimationFrame(() => contentHeadingRef.current?.focus());
    else contentRef.current?.scrollTo({ top: 0 });
  };

  const renderSection = (): React.ReactElement => {
    switch (activeSection) {
      case 'profile':
        return (
          <>
            <SettingsGroup title="Your profile" description="This name is stored locally and appears in your workspace. AL-Dafter does not require an account, email, or password.">
              <div className="profile-settings-row">
                <div className="profile-photo">
                  {settings.profileAvatar
                    ? <AssetImage reference={settings.profileAvatar} className="profile-avatar large" alt="" />
                    : <span className="profile-avatar large">{initials(profileName)}</span>}
                  <div className="profile-photo-actions">
                    <button type="button" className="text-button small" disabled={avatarSaving} onClick={() => avatarInputRef.current?.click()}>{settings.profileAvatar ? 'Change photo' : 'Add photo'}</button>
                    {settings.profileAvatar && <button type="button" className="text-button small danger-text" disabled={avatarSaving} onClick={() => void onSettings({ profileAvatar: '' })}>Remove</button>}
                  </div>
                  <input ref={avatarInputRef} className="visually-hidden" type="file" accept="image/*" tabIndex={-1} aria-label="Choose profile photo" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) uploadProfileAvatar(file); }} />
                </div>
                <label htmlFor="local-profile-name">Preferred name<input id="local-profile-name" value={profileName} onChange={(event) => { profileDirtyRef.current = true; setProfileName(event.target.value); }} onBlur={() => void saveProfile()} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }} dir="auto" autoComplete="off" /></label>
              </div>
            </SettingsGroup>
            <SettingsGroup title="Local by design">
              <div className="settings-info-card"><ShieldCheck size={19} /><div><strong>Your workspace stays on your devices</strong><p>There is no cloud account, billing, or account security to manage. Sync only pairs devices that you approve.</p></div></div>
            </SettingsGroup>
          </>
        );
      case 'preferences':
        return (
          <>
            <SettingsGroup title="Appearance" description="Choose a theme for this device.">
              <div className="theme-options large">
                <button type="button" aria-pressed={settings.theme === 'light'} className={settings.theme === 'light' ? 'is-active' : ''} onClick={() => void onSettings({ theme: 'light' })}><span className="theme-preview light"><Sun size={16} /></span><span>Light</span>{settings.theme === 'light' && <Check size={14} />}</button>
                <button type="button" aria-pressed={settings.theme === 'dark'} className={settings.theme === 'dark' ? 'is-active' : ''} onClick={() => void onSettings({ theme: 'dark' })}><span className="theme-preview dark"><Moon size={16} /></span><span>Dark</span>{settings.theme === 'dark' && <Check size={14} />}</button>
                <button type="button" aria-pressed={settings.theme === 'system'} className={settings.theme === 'system' ? 'is-active' : ''} onClick={() => void onSettings({ theme: 'system' })}><span className="theme-preview system"><Monitor size={16} /></span><span>System</span>{settings.theme === 'system' && <Check size={14} />}</button>
              </div>
            </SettingsGroup>
            <SettingsGroup title="Language & region">
              <SettingRow title="Interface direction" description="Choose left-to-right or right-to-left layout for the whole interface. Typed content keeps its own reading direction.">
                <WorkspaceSelect value={settings.language} onChange={(event) => void onSettings({ language: event.target.value as AppSettings['language'] })} aria-label="Interface direction"><option value="en">English · LTR</option><option value="ar">العربية · RTL</option></WorkspaceSelect>
              </SettingRow>
              <SettingRow title="Start week on Monday" description="Date pickers and calendar views begin the week on Monday instead of Sunday.">
                <ToggleSwitch checked={settings.weekStartsOnMonday === true} onChange={() => void onSettings({ weekStartsOnMonday: !(settings.weekStartsOnMonday === true) })} label="Start week on Monday" />
              </SettingRow>
            </SettingsGroup>
          </>
        );
      case 'notifications':
        return (
          <SettingsGroup title="In-app notifications" description="These notices appear inside AL-Dafter. There are no cloud email digests.">
            <SettingRow title="Show notifications" description="Show save, import, backup, and sync confirmations. Errors are always shown.">
              <ToggleSwitch checked={settings.notificationsEnabled} onChange={() => void onSettings({ notificationsEnabled: !settings.notificationsEnabled })} label="Show in-app notifications" />
            </SettingRow>
            <div className="settings-info-card"><Bell size={18} /><div><strong>Quiet when you need it</strong><p>Turning notifications off hides success messages, but never hides save failures or pairing errors.</p></div></div>
          </SettingsGroup>
        );
      case 'help':
        return (
          <>
            <SettingsGroup title="Navigation" description="Jump between pages, tabs, and views quickly from the keyboard.">
              <div className="settings-shortcut-list">
                <div><span>Search</span><span className="settings-shortcut-keys"><kbd>Ctrl</kbd><kbd>K</kbd></span></div>
                <div><span>Find in page</span><span className="settings-shortcut-keys"><kbd>Ctrl</kbd><kbd>F</kbd></span></div>
                <div><span>New page</span><span className="settings-shortcut-keys"><kbd>Ctrl</kbd><kbd>N</kbd></span></div>
                <div><span>Open in new tab</span><span className="settings-shortcut-keys"><kbd>Ctrl</kbd><kbd>T</kbd></span></div>
                <div><span>Copy page link</span><span className="settings-shortcut-keys"><kbd>Ctrl</kbd><kbd>L</kbd></span></div>
                <div><span>Back / forward</span><span className="settings-shortcut-keys"><kbd>Ctrl</kbd><kbd>[</kbd><kbd>]</kbd></span></div>
                <div><span>Up one level</span><span className="settings-shortcut-keys"><kbd>Ctrl</kbd><kbd>Shift</kbd><kbd>U</kbd></span></div>
                <div><span>Toggle sidebar</span><span className="settings-shortcut-keys"><kbd>Ctrl</kbd><kbd>\</kbd></span></div>
                <div><span>Toggle discussions panel</span><span className="settings-shortcut-keys"><kbd>Ctrl</kbd><kbd>Shift</kbd><kbd>\</kbd></span></div>
              </div>
            </SettingsGroup>
            <SettingsGroup title="Editing & blocks" description="Local editor commands, block actions, and text shortcuts.">
              <div className="settings-shortcut-list">
                <div><span>Block commands</span><span className="settings-shortcut-keys"><kbd>/</kbd></span></div>
                <div><span>Copy link to block</span><span className="settings-shortcut-keys"><kbd>Alt</kbd><kbd>Shift</kbd><kbd>L</kbd></span></div>
                <div><span>Duplicate block</span><span className="settings-shortcut-keys"><kbd>Ctrl</kbd><kbd>D</kbd></span></div>
                <div><span>Delete block</span><span className="settings-shortcut-keys"><kbd>Del</kbd></span></div>
                <div><span>Comment on block or selection</span><span className="settings-shortcut-keys"><kbd>Ctrl</kbd><kbd>Shift</kbd><kbd>M</kbd></span></div>
                <div><span>Rename page or item</span><span className="settings-shortcut-keys"><kbd>Ctrl</kbd><kbd>Shift</kbd><kbd>R</kbd></span></div>
                <div><span>Move to another page</span><span className="settings-shortcut-keys"><kbd>Ctrl</kbd><kbd>Shift</kbd><kbd>P</kbd></span></div>
                <div><span>Repeat last color</span><span className="settings-shortcut-keys"><kbd>Ctrl</kbd><kbd>Shift</kbd><kbd>H</kbd></span></div>
                <div><span>Expand or collapse all toggles</span><span className="settings-shortcut-keys"><kbd>Ctrl</kbd><kbd>Alt</kbd><kbd>T</kbd></span></div>
                <div><span>Toggle to-do checkbox</span><span className="settings-shortcut-keys"><kbd>Ctrl</kbd><kbd>Enter</kbd></span></div>
                <div><span>Paste as plain text</span><span className="settings-shortcut-keys"><kbd>Ctrl</kbd><kbd>Shift</kbd><kbd>V</kbd></span></div>
                <div><span>Undo / redo</span><span className="settings-shortcut-keys"><kbd>Ctrl</kbd><kbd>Z</kbd><kbd>Ctrl</kbd><kbd>Y</kbd></span></div>
              </div>
            </SettingsGroup>
            <SettingsGroup title="Formatting & EX Table" description="Inline formatting and EX Table spreadsheet navigation.">
              <div className="settings-shortcut-list">
                <div><span>Bold / italic / underline</span><span className="settings-shortcut-keys"><kbd>Ctrl</kbd><kbd>B</kbd><kbd>I</kbd><kbd>U</kbd></span></div>
                <div><span>Add link to selection</span><span className="settings-shortcut-keys"><kbd>Ctrl</kbd><kbd>K</kbd></span></div>
                <div><span>EX Table move between cells</span><span className="settings-shortcut-keys"><kbd>Tab</kbd><kbd>Shift</kbd><kbd>Tab</kbd><kbd>Arrows</kbd></span></div>
                <div><span>EX Table commit or cancel cell</span><span className="settings-shortcut-keys"><kbd>Enter</kbd><kbd>Esc</kbd></span></div>
              </div>
            </SettingsGroup>
            <SettingsGroup title="Appearance & view">
              <div className="settings-shortcut-list">
                <div><span>Dark or light mode</span><span className="settings-shortcut-keys"><kbd>Ctrl</kbd><kbd>Shift</kbd><kbd>L</kbd></span></div>
                <div><span>Zoom in / out</span><span className="settings-shortcut-keys"><kbd>Ctrl</kbd><kbd>=</kbd><kbd>-</kbd></span></div>
                <div><span>Reset zoom</span><span className="settings-shortcut-keys"><kbd>Ctrl</kbd><kbd>0</kbd></span></div>
              </div>
            </SettingsGroup>
            <SettingsGroup title="Help & feedback" description="Found a bug or have a suggestion? Open an issue directly on GitHub.">
              <SettingRow title="Report an issue on GitHub" description="Opens the AL-Dafter GitHub issue tracker in your browser. Nothing is sent automatically.">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => void api.openExternal('https://github.com/Mostafa-Taher-git/Al-Dafter/issues/new')}
                >
                  <ExternalLink size={14} />Report an issue
                </button>
              </SettingRow>
              <SettingRow title="Project repository & releases" description="Browse source code, changelogs, and release downloads on GitHub.">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => void api.openExternal('https://github.com/Mostafa-Taher-git/Al-Dafter')}
                >
                  <ExternalLink size={14} />Open GitHub
                </button>
              </SettingRow>
            </SettingsGroup>
            <SettingsGroup title="Offline workspace">
              <div className="settings-info-card">
                <CircleHelp size={18} />
                <div>
                  <strong>Everything stays local</strong>
                  <p>AL-Dafter works completely offline with no account or cloud workspace. Create local backups in General, manage password-locked sections in Sections, or pair devices directly in Sync &amp; devices.</p>
                </div>
              </div>
            </SettingsGroup>
          </>
        );
      case 'general':
        return (
          <>
            <div className="settings-two-column">
              <SettingsGroup title="Workspace settings" description="Name this private workspace and choose its icon.">
                <div className="workspace-icon-row"><span className="workspace-icon-preview"><WorkspaceGlyph icon={workspaceIcon || 'logo'} size={30} /></span><div><strong>Workspace icon</strong><span>Upload an image from this device, or use the AL-Dafter logo.</span></div></div>
                <div className="workspace-icon-actions">
                  <input ref={workspaceIconInputRef} className="visually-hidden" type="file" accept="image/*" tabIndex={-1} aria-label="Upload workspace image" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) uploadWorkspaceIcon(file); }} />
                  <button type="button" className="secondary-button" disabled={workspaceIconSaving} onClick={() => workspaceIconInputRef.current?.click()}><Upload size={15} />{workspaceIconSaving ? 'Uploading…' : 'Upload image'}</button>
                  <button type="button" className="text-button" onClick={() => { setWorkspaceIcon('logo'); workspaceIconDirtyRef.current = false; void onSettings({ workspaceIcon: 'logo' }); }}>Use logo</button>
                </div>
                <div className="settings-field-grid">
                  <label htmlFor="workspace-name">Workspace name<input id="workspace-name" value={workspaceName} onChange={(event) => { workspaceNameDirtyRef.current = true; setWorkspaceName(event.target.value); }} onBlur={() => void saveWorkspaceName()} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }} dir="auto" /></label>
                  {!workspaceIcon.startsWith('data:image/') && <label htmlFor="workspace-icon">Icon<input id="workspace-icon" value={workspaceIcon} onChange={(event) => { workspaceIconDirtyRef.current = true; setWorkspaceIcon(event.target.value); }} onBlur={() => void saveWorkspaceIcon()} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }} maxLength={16} /></label>}
                </div>
              </SettingsGroup>
              <SettingsGroup title="Developer Mode" description="Local ID tools: show the developer bar with the current page ID and copy IDs from the block menu.">
                <SettingRow title="Turn on Developer Mode" description="Stored locally on this device only.">
                  <ToggleSwitch checked={settings.developerMode === true} onChange={() => void onSettings({ developerMode: !(settings.developerMode === true) })} label="Turn on Developer Mode" />
                </SettingRow>
              </SettingsGroup>
              <SettingsGroup title="Custom landing page" description="Choose the exact page AL-Dafter opens every time it starts.">
                <div className="settings-select-field">
                  <label htmlFor="landing-page">Landing page</label>
                  <WorkspacePagePicker
                    id="landing-page"
                    ariaLabel="Landing page"
                    value={settings.landingPageId ?? null}
                    pages={pages}
                    isPageLocked={(pageId) => Boolean(getLockedSectionForPage(pageId, pages, sidebarGroups, unlockedMap))}
                    emptyLabel="Home"
                    emptyIcon={<Home size={14} aria-hidden="true" />}
                    allowClear
                    clearLabel="Home"
                    clearIcon={<Home size={15} className="ws-move-root-icon" aria-hidden="true" />}
                    placeholder="Search pages…"
                    align="start"
                    onChange={(pageId) => void onSettings({ landingPageId: pageId })}
                  />
                  <small>Always opened on startup unless a direct page link is opened.</small>
                </div>
                <div className="settings-info-card"><BookOpen size={18} /><div><strong>Consistent start on every device</strong><p>Opens Home by default, or your chosen page. Synced across paired devices.</p></div></div>
              </SettingsGroup>
              {!isMobile && api.desktop && (
                <SettingsGroup title="Background & startup" description="Keep peer-to-peer sync running in the system tray when you close the window.">
                  <SettingRow
                    title="Keep running in background"
                    description={traySupported
                      ? 'Closing the window hides AL-Dafter to the system tray so edits from other devices sync immediately. Right-click the tray icon to quit.'
                      : 'System tray is not available in this desktop environment, so closing the window will quit AL-Dafter.'}
                  >
                    <ToggleSwitch
                      checked={traySupported && settings.keepInBackground !== false}
                      disabled={!traySupported}
                      onChange={() => {
                        const next = !(settings.keepInBackground !== false);
                        void onSettings({ keepInBackground: next }).then(() => api.desktop?.setKeepInBackground(next));
                      }}
                      label="Keep running in background"
                    />
                  </SettingRow>
                  <SettingRow
                    title="Launch on system startup"
                    description="Start AL-Dafter silently in the system tray when your computer starts."
                  >
                    <ToggleSwitch
                      checked={settings.launchAtLogin === true}
                      onChange={() => {
                        const next = !(settings.launchAtLogin === true);
                        void onSettings({ launchAtLogin: next }).then(() => api.desktop?.setLaunchAtLogin(next));
                      }}
                      label="Launch on system startup"
                    />
                  </SettingRow>
                  <div className="settings-tray-actions">
                    <button type="button" className="secondary-button" disabled={!traySupported} onClick={() => void api.desktop?.hideToTray()}>Minimize to tray</button>
                    <button type="button" className="secondary-button" onClick={() => void api.desktop?.quit()}>Quit AL-Dafter</button>
                  </div>
                </SettingsGroup>
              )}
            </div>
            <SettingsGroup title="Local vault & backups" description="Your pages and attachments stay on this device. Export portable backups or restore safely — AL-Dafter always creates a safety backup before restoring.">
              <div className="vault-facts">
                <div><HardDrive size={17} /><span>Data location</span><code dir="ltr">{storageInfo?.dataDir ?? status?.dataDir ?? '—'}</code></div>
                <div><BookOpen size={17} /><span>Pages</span><strong>{status?.pageCount ?? '—'}</strong></div>
                <div><ShieldCheck size={17} /><span>Integrity</span><strong>{integrity === 'ok' || /^[a-f0-9]{64}$/i.test(integrity) ? 'Healthy' : integrity || 'Checking…'}</strong></div>
              </div>
              {!isMobile && storageInfo && (
                <div className="storage-location-card" aria-label="Desktop storage and installation location">
                  <div className="storage-location-row">
                    <div className="storage-location-meta">
                      <div className="storage-location-title-line">
                        <strong>Workspace data folder</strong>
                        <span className={`storage-location-badge${storageInfo.isCustomDataDir ? ' is-custom' : ''}`}>
                          {storageInfo.envOverride ? 'Env override' : storageInfo.isCustomDataDir ? 'Custom drive' : 'Default'}
                        </span>
                        {storageInfo.databaseSizeBytes > 0 && (
                          <span className="storage-location-size" dir="ltr">{formatFileSizeShort(storageInfo.databaseSizeBytes)}</span>
                        )}
                      </div>
                      <code className="storage-location-path" dir="ltr">{storageInfo.dataDir}</code>
                      <p className="storage-location-hint">
                        Store your SQLite database, attachments, and backups on any drive or folder outside the installation directory so your system drive stays free.
                      </p>
                    </div>
                    <div className="storage-location-actions">
                      <button
                        type="button"
                        className="secondary-button small"
                        disabled={storageBusy}
                        onClick={() => void api.desktop?.openDataDir?.().catch((error) => onError(messageOf(error)))}
                      >
                        <FolderOpen size={14} />Open folder
                      </button>
                      <button
                        type="button"
                        className="secondary-button small"
                        disabled={storageBusy || storageInfo.envOverride}
                        title={storageInfo.envOverride ? 'Overridden by AL_DAFTER_DATA_DIR' : 'Choose another drive or folder for workspace data'}
                        onClick={() => setStorageConfirm('move-data')}
                      >
                        <HardDrive size={14} />Move to another drive…
                      </button>
                      {storageInfo.isCustomDataDir && !storageInfo.envOverride && (
                        <button
                          type="button"
                          className="text-button small"
                          disabled={storageBusy}
                          onClick={() => setStorageConfirm('reset-data')}
                        >
                          <RotateCcw size={13} />Reset to default
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="storage-location-row">
                    <div className="storage-location-meta">
                      <div className="storage-location-title-line">
                        <strong>App installation folder</strong>
                        <span className="storage-location-badge">
                          {storageInfo.canRelocateApp ? 'AppImage' : storageInfo.platform === 'win32' ? 'Windows' : storageInfo.platform === 'linux' ? 'Linux' : 'Desktop'}
                        </span>
                      </div>
                      <code className="storage-location-path" dir="ltr">{storageInfo.appImagePath ?? storageInfo.installDir}</code>
                      <p className="storage-location-hint">
                        {storageInfo.canRelocateApp
                          ? 'Running as a portable AppImage. Move it to any drive or mount and automatic updates will install in place on that same drive.'
                          : storageInfo.platform === 'win32'
                            ? 'Choose any drive during Windows Setup. Updates automatically install in place on this same drive without touching your notes.'
                            : 'Use the Linux AppImage (or install-linux.sh from GitHub Releases) to install and auto-update AL-Dafter on any drive or mount.'}
                      </p>
                    </div>
                    <div className="storage-location-actions">
                      <button
                        type="button"
                        className="secondary-button small"
                        disabled={storageBusy}
                        onClick={() => void api.desktop?.openInstallDir?.().catch((error) => onError(messageOf(error)))}
                      >
                        <FolderOpen size={14} />Open install folder
                      </button>
                      {storageInfo.canRelocateApp && (
                        <button
                          type="button"
                          className="secondary-button small"
                          disabled={storageBusy}
                          onClick={() => setStorageConfirm('move-app')}
                        >
                          <FolderInput size={14} />Move app to another drive…
                        </button>
                      )}
                    </div>
                  </div>
                  <WorkspaceAlertDialog
                    open={storageConfirm !== null}
                    onOpenChange={(open) => { if (!open) setStorageConfirm(null); }}
                    title={storageConfirm === 'move-data'
                      ? 'Move workspace data to another drive or folder?'
                      : storageConfirm === 'reset-data'
                        ? 'Reset workspace data to the default folder?'
                        : 'Move AL-Dafter AppImage to another drive or folder?'}
                    confirmLabel={storageConfirm === 'reset-data' ? 'Move & restart' : 'Choose folder…'}
                    confirmClassName="primary-button"
                    onConfirm={() => {
                      const action = storageConfirm;
                      setStorageConfirm(null);
                      if (!action || storageBusy) return;
                      setStorageBusy(true);
                      void (async () => {
                        try {
                          if (action === 'move-data') {
                            const result = await api.desktop?.chooseAndMoveDataDir?.();
                            if (result?.moved) {
                              onNotice(`Moved workspace data to ${result.targetDir ?? 'the selected folder'}.`);
                              const nextInfo = await api.desktop?.getStorageInfo?.();
                              if (nextInfo) setStorageInfo(nextInfo);
                            }
                          } else if (action === 'reset-data') {
                            const result = await api.desktop?.resetDataDirToDefault?.();
                            if (result?.moved) {
                              onNotice(`Moved workspace data back to ${result.targetDir ?? 'the default folder'}.`);
                              const nextInfo = await api.desktop?.getStorageInfo?.();
                              if (nextInfo) setStorageInfo(nextInfo);
                            }
                          } else if (action === 'move-app') {
                            const result = await api.desktop?.relocateLinuxAppImage?.();
                            if (result?.relocated) {
                              onNotice(`Installed AL-Dafter at ${result.targetPath ?? 'the selected drive'}.`);
                              const nextInfo = await api.desktop?.getStorageInfo?.();
                              if (nextInfo) setStorageInfo(nextInfo);
                            }
                          }
                        } catch (error) {
                          onError(messageOf(error));
                        } finally {
                          setStorageBusy(false);
                        }
                      })();
                    }}
                  >
                    <p className="confirm-dialog-copy">
                      {storageConfirm === 'move-app'
                        ? 'AL-Dafter will copy itself to your chosen drive as AL-Dafter.AppImage, update your desktop application launcher, and relaunch from the new drive so future updates stay on that drive.'
                        : 'AL-Dafter will flush open editors, create a safety backup, copy your SQLite vault and backups to the destination folder, keep your previous folder intact as a backup, and restart automatically.'}
                    </p>
                  </WorkspaceAlertDialog>
                </div>
              )}
              <input
                ref={backupRestoreInputRef}
                className="visually-hidden"
                type="file"
                accept=".zip,application/zip"
                tabIndex={-1}
                aria-label="Choose workspace backup archive to restore"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file) void restoreFromBackupZip(file);
                }}
              />
              <div className="backup-actions-row">
                <button type="button" className="secondary-button" disabled={backingUp} onClick={() => void backup()}>
                  <DatabaseBackup size={16} />{backingUp && backupBusyLabel ? backupBusyLabel : 'Create local backup'}
                </button>
                <button type="button" className="secondary-button" disabled={backingUp} onClick={() => void exportFullBackupZip()}>
                  <FileArchive size={16} />Export full workspace (.zip)
                </button>
                <button type="button" className="secondary-button" disabled={backingUp} onClick={() => void exportMarkdownVault()}>
                  <FileText size={16} />Export Markdown vault (.zip)
                </button>
                <button type="button" className="secondary-button" disabled={backingUp} onClick={() => backupRestoreInputRef.current?.click()}>
                  <RotateCcw size={16} />Restore backup (.zip)
                </button>
                {!isMobile && api.backups.restoreSqliteFile && (
                  <button type="button" className="text-button" disabled={backingUp} onClick={() => void restoreSqliteFile()}>
                    <FolderOpen size={15} />Restore .sqlite file
                  </button>
                )}
              </div>
              {localBackups.length > 0 && (
                <div className="backup-list-section">
                  <div className="backup-list-heading">
                    <History size={14} />
                    <strong>Saved local backups ({localBackups.length})</strong>
                  </div>
                  <div className="backup-list" role="list">
                    {localBackups.slice(0, 8).map((entry) => {
                      const pageCnt = entry.pageCount ?? 0;
                      const blockCnt = entry.blockCount ?? 0;
                      return (
                      <div className="backup-list-row" key={entry.id} role="listitem">
                        <div className="backup-list-meta">
                          <strong dir="ltr">{new Date(entry.createdAt).toLocaleString()}</strong>
                          <span dir="ltr">
                            {entry.kind === 'sqlite'
                              ? `${formatFileSizeShort(entry.size)} · SQLite`
                              : `${pageCnt} ${pageCnt === 1 ? 'page' : 'pages'} · ${blockCnt} ${blockCnt === 1 ? 'block' : 'blocks'} · Local snapshot`}
                          </span>
                        </div>
                        <div className="backup-list-actions">
                          {entry.kind === 'sqlite' && (
                            <button
                              type="button"
                              className="icon-button small"
                              aria-label={`Show backup ${entry.label} in folder`}
                              title="Show in folder"
                              onClick={() => void api.showBackup(entry.path)}
                            >
                              <FolderOpen size={14} />
                            </button>
                          )}
                          <button
                            type="button"
                            className="secondary-button small"
                            disabled={backingUp}
                            onClick={() => void restoreLocalBackup(entry)}
                          >
                            <RotateCcw size={13} />Restore
                          </button>
                        </div>
                      </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </SettingsGroup>
          </>
        );
      case 'home':
        return (
          <HomeSettingsPanel
            settings={settings}
            pages={pages}
            databases={databases}
            unlockedSections={unlockedMap}
            onSettings={onSettings}
            onArchiveQuickNotes={onArchiveQuickNotes}
            onOpenPage={onOpenPage}
          />
        );
      case 'sidebar': {
        const showLockedInSidebar = settings.sidebarShowLocked !== false;
        return (
          <SettingsGroup title="Sidebar visibility" description="Show or hide items in your sidebar. Changes appear immediately in the preview.">
            <div className="sidebar-settings-layout">
              <div className="sidebar-settings-controls">
                <div className="sidebar-tab-settings">
                  {SIDEBAR_TABS.map((tab) => {
                    const Icon = tab.icon;
                    const checked = sidebarTabs.includes(tab.id);
                    const row = (
                      <SettingRow key={tab.id} title={tab.label} description={tab.description}>
                        <ToggleSwitch
                          checked={checked}
                          onChange={() => setTabs((current) => checked ? current.filter((id) => id !== tab.id) : [...current, tab.id])}
                          label={`Show ${tab.label} in sidebar`}
                        />
                      </SettingRow>
                    );
                    if (tab.id !== 'private') {
                      return (
                        <div className="sidebar-setting-item" key={tab.id}>
                          <span className="sidebar-setting-item-icon" aria-hidden="true"><Icon size={15} /></span>
                          {row}
                        </div>
                      );
                    }
                    return (
                      <div key={tab.id}>
                        <div className="sidebar-setting-item">
                          <span className="sidebar-setting-item-icon" aria-hidden="true"><Icon size={15} /></span>
                          {row}
                        </div>
                        <div className="sidebar-setting-item">
                          <span className="sidebar-setting-item-icon" aria-hidden="true"><Lock size={15} /></span>
                          <SettingRow title="Locked pages" description="Show password-locked sections in the sidebar.">
                            <ToggleSwitch
                              checked={showLockedInSidebar}
                              onChange={() => void onSettings({ sidebarShowLocked: !showLockedInSidebar })}
                              label="Show Locked pages in sidebar"
                            />
                          </SettingRow>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="sidebar-setting-item">
                  <span className="sidebar-setting-item-icon" aria-hidden="true"><ChevronsDownUp size={15} /></span>
                  <SettingRow title="Collapse sections on startup" description="Start with all sidebar sections collapsed when AL-Dafter opens.">
                    <ToggleSwitch
                      checked={settings.sidebarSectionsCollapsedOnStartup === true}
                      onChange={() => void onSettings({ sidebarSectionsCollapsedOnStartup: !(settings.sidebarSectionsCollapsedOnStartup === true) })}
                      label="Collapse sections on startup"
                    />
                  </SettingRow>
                </div>
                <div className="sidebar-setting-item is-collapse">
                  <span className="sidebar-setting-item-icon" aria-hidden="true"><PanelLeftClose size={15} /></span>
                  <SettingRow title="Collapse sidebar" description="Keep more room for your pages.">
                    <ToggleSwitch
                      checked={settings.sidebarCollapsed}
                      onChange={() => void onSettings({ sidebarCollapsed: !settings.sidebarCollapsed })}
                      label="Collapse sidebar"
                    />
                  </SettingRow>
                </div>
              </div>
              <SidebarPreview
                tabs={sidebarTabs}
                showLocked={showLockedInSidebar}
                sectionsCollapsed={settings.sidebarSectionsCollapsedOnStartup === true}
                name={settings.workspaceName}
                icon={settings.workspaceIcon}
                groups={sidebarGroups}
                pages={pages}
              />
            </div>
          </SettingsGroup>
        );
      }
      case 'sections':
        return (
          <>
            <SettingsGroup title="Sections" description="Create sections like Private or Work, assign unassigned top-level pages, or uncheck a page to remove it from a section. You can also drag pages between sections in the sidebar. Sections and password locks sync to all paired devices.">
              <form className="sidebar-group-add-form" onSubmit={addGroup}>
                <label htmlFor="new-sidebar-group">New section<input id="new-sidebar-group" value={newGroupName} onChange={(event) => setNewGroupName(event.target.value)} placeholder="e.g. Research" maxLength={40} /></label>
                <button type="submit" className="secondary-button"><Plus size={15} />Add section</button>
              </form>
              {sidebarGroups.length === 0 ? <div className="settings-empty-state"><FolderLock size={24} /><strong>No sections yet</strong><span>Add a section to organize and optionally password-protect your pages.</span></div> : (
                <div className="sidebar-group-settings">
                  {sidebarGroups.map((group) => {
                    const hasPassword = Boolean(group.passwordLock);
                    const unlocked = isSectionUnlocked(group, unlockedMap);
                    const isLockedNow = hasPassword && !unlocked;
                    const visibleSectionPages = isLockedNow
                      ? []
                      : [
                        ...groupPages.filter((page) => group.pageIds.includes(page.id)),
                        ...groupPages.filter((page) => !ownerByPageId.has(page.id)),
                      ];
                    return (
                      <section className={`sidebar-group-setting${isLockedNow ? ' is-locked' : ''}`} key={group.id} data-section-id={group.id}>
                        <div className="sidebar-group-setting-header">
                          <div className="section-setting-title-wrap">
                            {hasPassword && (
                              <span className={`section-lock-pill${isLockedNow ? ' is-locked' : ' is-unlocked'}`} title={isLockedNow ? 'Locked with password' : 'Unlocked for this session'}>
                                {isLockedNow ? <Lock size={12} /> : <Unlock size={12} />}
                                {isLockedNow ? 'Locked' : 'Unlocked'}
                              </span>
                            )}
                            <input
                              key={`${group.id}-${group.name}`}
                              defaultValue={group.name}
                              aria-label={`Section name ${group.name}`}
                              maxLength={40}
                              disabled={isLockedNow}
                              onBlur={(event) => { void renameGroup(group.id, event.target.value).then((saved) => { if (!saved) event.target.value = group.name; }); }}
                              onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }}
                            />
                          </div>
                          <div className="section-setting-actions">
                            {!hasPassword ? (
                              <button type="button" className="secondary-button small" onClick={() => setPasswordDialog({ sectionId: group.id, mode: 'set' })}>
                                <Lock size={13} />Set password
                              </button>
                            ) : (
                              <>
                                {isLockedNow ? (
                                  <button type="button" className="secondary-button small" onClick={() => onRequestUnlockSection?.(group)}>
                                    <Unlock size={13} />Unlock
                                  </button>
                                ) : (
                                  <button type="button" className="secondary-button small" onClick={() => onLockSection?.(group.id)}>
                                    <Lock size={13} />Lock now
                                  </button>
                                )}
                                <button type="button" className="icon-button small" aria-label={`Change password for ${group.name}`} title="Change password" onClick={() => setPasswordDialog({ sectionId: group.id, mode: 'change' })}>
                                  <KeyRound size={14} />
                                </button>
                                <button type="button" className="icon-button small" aria-label={`Remove password for ${group.name}`} title="Remove password" onClick={() => setPasswordDialog({ sectionId: group.id, mode: 'remove' })}>
                                  <ShieldOff size={14} />
                                </button>
                              </>
                            )}
                            <button type="button" className="icon-button small danger-text" aria-label={`Delete ${group.name} section`} onClick={() => removeGroup(group.id)}><Trash2 size={15} /></button>
                          </div>
                        </div>
                        {isLockedNow ? (
                          <div className="section-locked-body">
                            <Lock size={15} />
                            <span>Pages in <strong>{group.name}</strong> are hidden and cannot be opened anywhere without the password.</span>
                            <button type="button" className="secondary-button small" onClick={() => onRequestUnlockSection?.(group)}>Unlock</button>
                          </div>
                        ) : (
                          <div className="sidebar-group-page-list">
                            {visibleSectionPages.length === 0 ? (
                              <div className="section-pages-empty">No unassigned pages available. Uncheck a page from another section or drag pages in the sidebar to move them here.</div>
                            ) : visibleSectionPages.map((page) => {
                              const checked = group.pageIds.includes(page.id);
                              return (
                                <label key={page.id}>
                                  <input type="checkbox" checked={checked} onChange={() => toggleGroupPage(group.id, page.id)} />
                                  <PageIcon name={page.icon} size={15} />
                                  <span className="section-page-title" dir="auto">{page.title || 'Untitled'}</span>
                                  {!checked && <span className="section-owner-hint">Unassigned</span>}
                                </label>
                              );
                            })}
                          </div>
                        )}
                      </section>
                    );
                  })}
                </div>
              )}
            </SettingsGroup>
          </>
        );
      case 'import':
        return (
          <>
            <SettingsGroup title="Import files & vaults" description="Bring Obsidian vaults, Notion exports, Markdown folders, or individual files into this private workspace. Nothing leaves your device.">
              <div className="import-ready-badge"><Check size={13} />Local import ready</div>
              <div className={`import-dropzone ${dragging ? 'is-dragging' : ''}`} onDragEnter={(event) => { event.preventDefault(); if (!importing) setDragging(true); }} onDragOver={(event) => event.preventDefault()} onDragLeave={(event) => { const related = event.relatedTarget; if (!(related instanceof Node) || !event.currentTarget.contains(related)) setDragging(false); }} onDrop={(event) => { event.preventDefault(); setDragging(false); if (!importing) void importFiles(Array.from(event.dataTransfer.files)); }}>
                <span className="import-dropzone-icon"><Upload size={23} /></span><strong>Drag and drop files here</strong><p>Obsidian &amp; Notion ZIPs, Markdown, HTML, CSV, or DOCX</p>
                <div className="backup-actions-row">
                  <button type="button" className="secondary-button" disabled={importing} onClick={() => pickFiles(ALL_IMPORT_ACCEPT)}>{importing ? (importProgress ? `Importing ${importProgress}` : 'Importing…') : 'Choose files'}</button>
                  <button type="button" className="secondary-button" disabled={importing} onClick={() => void importDesktopOrWebFolder()}><FolderOpen size={15} />Import Obsidian / folder</button>
                </div>
              </div>
              <input ref={fileInputRef} className="visually-hidden" type="file" multiple tabIndex={-1} aria-label="Choose files to import" onChange={(event) => { const files = Array.from(event.target.files ?? []); event.target.value = ''; void importFiles(files); }} />
              <input
                ref={folderInputRef}
                className="visually-hidden"
                type="file"
                multiple
                tabIndex={-1}
                aria-label="Choose Markdown folder to import"
                {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
                onChange={(event) => { const files = Array.from(event.target.files ?? []); event.target.value = ''; void importSelectedWebFolder(files); }}
              />
              <div className="import-format-grid">
                <button type="button" disabled={importing} onClick={() => void importDesktopOrWebFolder()}><FolderOpen size={20} /><span><strong dir="auto">Obsidian vault / folder</strong><small dir="auto">Nested folders, YAML, wikilinks &amp; media</small></span><ChevronRight size={15} /></button>
                <button type="button" disabled={importing} onClick={() => pickFiles('.zip,application/zip')}><FolderInput size={20} /><span><strong dir="ltr">.zip</strong><small dir="auto">Obsidian vaults &amp; Notion exports</small></span><ChevronRight size={15} /></button>
                <button type="button" disabled={importing} onClick={() => pickFiles('.txt,.md,.markdown,text/plain,text/markdown')}><FileText size={20} /><span><strong dir="ltr">.md / .txt</strong><small dir="auto">Obsidian &amp; GFM Markdown notes</small></span><ChevronRight size={15} /></button>
                <button type="button" disabled={importing} onClick={() => pickFiles('.html,.htm,text/html')}><Globe2 size={20} /><span><strong dir="ltr">.html</strong><small dir="auto">HTML documents</small></span><ChevronRight size={15} /></button>
                <button type="button" disabled={importing} onClick={() => pickFiles('.csv,.tsv,text/csv,text/tab-separated-values')}><Database size={20} /><span><strong dir="ltr">.csv / .tsv</strong><small dir="auto">Spreadsheet into a table database</small></span><ChevronRight size={15} /></button>
                <button type="button" disabled={importing} onClick={() => pickFiles(`.docx,${DOCX_MIME}`)}><BookOpen size={20} /><span><strong dir="ltr">.docx</strong><small dir="auto">Rich documents as native blocks</small></span><ChevronRight size={15} /></button>
              </div>
            </SettingsGroup>
            <SettingsGroup title="Export portable Markdown" description="Export your entire AL-Dafter workspace as an Obsidian-compatible folder of Markdown files, wikilinks, CSV databases, and attachments.">
              <div className="backup-actions-row">
                <button type="button" className="secondary-button" disabled={backingUp} onClick={() => void exportMarkdownVault()}>
                  <Download size={15} />{backingUp && backupBusyLabel ? backupBusyLabel : 'Export Markdown vault (.zip)'}
                </button>
              </div>
            </SettingsGroup>
            <SettingsGroup title="Before you import">
              <div className="settings-info-card"><FolderInput size={18} /><div><strong>Imports preserve folders, links &amp; attachments</strong><p>Markdown folders and ZIP vaults recreate nested folders as parent pages, resolve wikilinks and aliases, and embed images, PDFs, and audio files in place using their original format.</p></div></div>
            </SettingsGroup>
          </>
        );
      case 'mcp': {
        const mcpActive = settings.mcpEnabled !== false;
        return (
          <>
            <SettingsGroup title="MCP connection" description="Connect any standard stdio MCP client to your local AL-Dafter workspace.">
              <div className="mcp-access-row">
                <SettingRow
                  title="Allow local MCP access"
                  description="Turn off anytime to immediately pause external MCP clients without removing their configuration."
                >
                  <ToggleSwitch
                    checked={mcpActive}
                    onChange={() => void onSettings({ mcpEnabled: !mcpActive })}
                    label="Allow local MCP access"
                  />
                </SettingRow>
              </div>
              <div className="agent-card-heading">
                <span className="agent-symbol"><Wrench size={20} /></span>
                <div>
                  <strong>AL-Dafter local server</strong>
                  <p>{agent?.mode === 'packaged' ? 'Ready in the installed app. Node.js is not required.' : 'Source mode requires Node.js and the desktop host.'}</p>
                </div>
                <span className={`protocol-badge ${mcpActive ? 'is-active' : 'is-paused'}`}>{mcpActive ? 'Local · Active' : 'Local · Paused'}</span>
              </div>
              <textarea className="agent-config" value={config} readOnly dir="ltr" aria-label="AL-Dafter MCP connection settings" />
              <div className="agent-card-footer"><button type="button" className="secondary-button" disabled={!agent?.command} onClick={() => void copyConfig()}>{copied ? <Check size={15} /> : <Copy size={15} />}{copied ? 'Copied' : 'Copy settings'}</button><span>{agent?.mode === 'packaged' ? <ExternalLink size={13} /> : <Monitor size={13} />}{agent?.mode === 'packaged' ? 'Works while AL-Dafter is closed.' : agent?.command ? 'Keep AL-Dafter running while using source mode.' : 'MCP configuration is available in the desktop app.'}</span></div>
              <p className="security-note"><LockKeyhole size={13} />Works with any standard stdio MCP client. Password-locked sections are never exposed over MCP, and pausing access above immediately blocks all tool calls.</p>
            </SettingsGroup>
          </>
        );
      }
      case 'emoji':
        return <WorkspaceEmojiPanel onError={onError} />;
      case 'album':
        return <WorkspaceAlbumPanel onError={onError} />;
      case 'ringtones':
        return <WorkspaceRingtonePanel onError={onError} />;
      case 'sync':
        return <Suspense fallback={<div className="view-loading">Loading sync settings…</div>}><P2PSyncPanel settings={settings} status={p2pStatus} onSettings={onSettings} onReconnect={onP2PReconnect} onForceSync={onP2PForceSync} onNotice={onNotice} onError={onError} /></Suspense>;
      case 'updates':
        return <UpdatesPanel onError={onError} onNotice={onNotice} />;
    }
  };

  return (
    <>
    <WorkspaceDialog
      open
      onOpenChange={(open) => {
        if (!open) {
          if (passwordDialog) { setPasswordDialog(null); return; }
          onClose();
        }
      }}
      className="settings-modal"
      overlayClassName="settings-backdrop"
      ariaLabelledBy="settings-dialog-title"
      title="Settings"
      initialFocusRef={closeRef}
      onEscapeKeyDown={(event) => {
        if (passwordDialog) {
          event.preventDefault();
          setPasswordDialog(null);
          return;
        }
        if (isNarrowDrawer && mobileNavOpen) {
          event.preventDefault();
          setMobileNavOpen(false);
          menuRef.current?.focus();
        }
      }}
    >
        <header className="settings-modal-header">
          <button type="button" className="icon-button settings-mobile-menu" ref={menuRef} aria-label="Open settings navigation" aria-controls="settings-navigation" aria-expanded={mobileNavOpen} onClick={() => { setMobileNavOpen(true); window.requestAnimationFrame(() => searchRef.current?.focus()); }}><Menu size={19} /></button>
          <div className="settings-modal-breadcrumb"><WorkspaceGlyph icon={settings.workspaceIcon} size={18} /><strong dir="auto">{settings.workspaceName}</strong><ChevronRight size={13} /><h1 id="settings-dialog-title">{activeDefinition.label}</h1></div>
          <button type="button" className="icon-button settings-close" ref={closeRef} aria-label="Close settings" onClick={onClose}><X size={19} /></button>
        </header>

        <div className="settings-modal-body">
          {isNarrowDrawer && mobileNavOpen && <button type="button" className="settings-nav-backdrop" aria-label="Close settings navigation" onClick={() => setMobileNavOpen(false)} />}
          <aside id="settings-navigation" className={`settings-nav ${mobileNavOpen ? 'is-open' : ''}`} aria-label="Settings navigation" inert={isNarrowDrawer && !mobileNavOpen ? true : undefined}>
            <div className="settings-nav-profile"><ProfileAvatar letter={initials(profileName)} /><div><strong dir="auto">{profileName || 'Local user'}</strong><span>Local profile</span></div><button type="button" className="icon-button small settings-nav-close" aria-label="Close settings navigation" onClick={() => setMobileNavOpen(false)}>{settings.language === 'ar' ? <ArrowRight size={17} /> : <ArrowLeft size={17} />}</button></div>
            <label className="settings-search"><Search size={15} /><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search settings" aria-label="Search settings" />{query && <button type="button" aria-label="Clear settings search" onClick={() => setQuery('')}><X size={13} /></button>}</label>
            <nav className="settings-nav-links">
              {(['Local', 'Workspace', 'Connections'] as const).map((group) => {
                const items = filteredSections.filter((section) => section.group === group);
                if (items.length === 0) return null;
                return <div className="settings-nav-group" key={group}><h2>{group}</h2>{items.map((section) => {
                  const Icon = section.icon;
                  return <button type="button" key={section.id} data-settings-section={section.id} aria-label={section.label} className={activeSection === section.id ? 'is-active' : ''} aria-current={activeSection === section.id ? 'page' : undefined} onClick={() => selectSection(section.id)}><Icon size={16} /><span>{section.label}</span></button>;
                })}</div>;
              })}
              {filteredSections.length === 0 && <p className="settings-search-empty">No settings found.</p>}
            </nav>
            <div className="settings-nav-footer"><LockKeyhole size={13} /><span>Private & local</span></div>
          </aside>

          <main className="settings-content" ref={contentRef}>
            <header className="settings-content-header"><span className="settings-section-icon"><ActiveIcon size={21} /></span><div><h2 ref={contentHeadingRef} tabIndex={-1}>{activeDefinition.label}</h2><p>{activeDefinition.description}</p></div></header>
            <div className="settings-content-sections">{renderSection()}</div>
            <footer className="settings-content-footer"><span>AL-Dafter</span><span>Local-first workspace</span></footer>
          </main>
        </div>
    </WorkspaceDialog>
    <SectionPasswordDialog
      section={passwordDialog ? sidebarGroups.find((item) => item.id === passwordDialog.sectionId) ?? null : null}
      mode={passwordDialog?.mode ?? 'set'}
      onClose={() => setPasswordDialog(null)}
      onSaveLock={saveSectionLock}
    />
    </>
  );
}
