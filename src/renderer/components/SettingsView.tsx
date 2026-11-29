import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, Bell, BookOpen, Check, ChevronRight, Copy, Database, DatabaseBackup,
  Download, ExternalLink, FileText, FolderInput, Globe2, HardDrive, Home, Laptop, Languages,
  LockKeyhole, Menu, Monitor, Moon, Network, PanelLeft, Plus, QrCode, RefreshCw, Search,
  Settings2, ShieldCheck, Smartphone, Smile, Star, Sun, Trash2, Upload, UserRound, Wifi,
  Wrench, X, type LucideIcon,
} from 'lucide-react';
import { api } from '../api';
import logo from '../assets/al-dafter-logo.png';
import type {
  AgentAccessConfig, AppSettings, BackupResult, CellValue, DatabaseColumn,
  MobileAccessStatus, NewBlockInput, PageRecord, SidebarGroup, SyncDevice, SyncMode, UpdateStatus, VaultStatus,
} from '../../shared/types.js';

interface Props {
  settings: AppSettings;
  pages: PageRecord[];
  initialSection?: 'general' | 'sidebar';
  onSettings: (patch: Partial<AppSettings>) => Promise<boolean>;
  onSidebarTabsChange: (updater: (tabs: string[]) => string[]) => Promise<boolean>;
  onSidebarGroupsChange: (updater: (groups: SidebarGroup[]) => SidebarGroup[]) => Promise<boolean>;
  onDataChanged: () => Promise<void>;
  onClose: () => void;
  onError: (message: string) => void;
  onNotice: (message: string) => void;
}

type SectionId = 'account' | 'preferences' | 'notifications' | 'general' | 'sidebar' | 'import' | 'mcp' | 'emoji' | 'sync' | 'updates';
type SidebarTabId = 'home' | 'graph' | 'favorites' | 'private' | 'databases' | 'trash';
type CustomEmojiEntry = AppSettings['customEmoji'][number];
interface ImportResult { kind: 'page' | 'database' | 'desktop'; name: string; count?: number }

interface SectionDefinition {
  id: SectionId;
  label: string;
  description: string;
  group: 'Account' | 'Workspace' | 'Connections';
  icon: LucideIcon;
  keywords: string;
}

const SECTIONS: SectionDefinition[] = [
  { id: 'account', label: 'Account', description: 'Your local profile and workspace identity.', group: 'Account', icon: UserRound, keywords: 'account profile name local user' },
  { id: 'preferences', label: 'Preferences', description: 'Make AL-Dafter look and feel right for you.', group: 'Account', icon: Settings2, keywords: 'preferences appearance theme language light dark' },
  { id: 'notifications', label: 'Notifications', description: 'Choose which in-app notices you want to see.', group: 'Account', icon: Bell, keywords: 'notifications alerts notices save import sync' },
  { id: 'general', label: 'General', description: 'Workspace details, landing page, and local vault.', group: 'Workspace', icon: BookOpen, keywords: 'workspace general name icon landing page home vault backup' },
  { id: 'sidebar', label: 'Sidebar', description: 'Choose the tabs and navigation shown in your workspace.', group: 'Workspace', icon: PanelLeft, keywords: 'sidebar tabs navigation presets collapse preview' },
  { id: 'import', label: 'Import', description: 'Bring pages and data into this private workspace.', group: 'Workspace', icon: FolderInput, keywords: 'import text markdown html csv pdf word files drag drop' },
  { id: 'mcp', label: 'AL-Dafter MCP', description: 'Connect compatible desktop tools to your local workspace.', group: 'Connections', icon: Wrench, keywords: 'mcp agent tools claude codex cursor gemini devin figma config' },
  { id: 'emoji', label: 'Emoji', description: 'Add custom emoji for your pages and workspace.', group: 'Connections', icon: Smile, keywords: 'emoji custom symbols icons table add remove' },
  { id: 'sync', label: 'Sync & devices', description: 'Pair devices on your network and control what they can access.', group: 'Connections', icon: Wifi, keywords: 'sync devices mobile pairing qr code revoke pages network vpn' },
  { id: 'updates', label: 'Updates', description: 'Keep the desktop app current with published GitHub releases.', group: 'Connections', icon: Download, keywords: 'updates update release install download version' },
];

const SIDEBAR_TABS: Array<{ id: SidebarTabId; label: string; icon: LucideIcon }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'graph', label: 'Graph', icon: Network },
  { id: 'favorites', label: 'Favorites', icon: Star },
  { id: 'private', label: 'Private pages', icon: BookOpen },
  { id: 'databases', label: 'Databases', icon: Database },
  { id: 'trash', label: 'Trash', icon: Trash2 },
];

const SIDEBAR_PRESETS: Array<{ id: string; label: string; tabs: SidebarTabId[] }> = [
  { id: 'all', label: 'All tabs', tabs: ['home', 'graph', 'favorites', 'private', 'databases', 'trash'] },
  { id: 'notion', label: 'Notion', tabs: ['home', 'graph', 'favorites', 'private', 'trash'] },
  { id: 'focused', label: 'Focused', tabs: ['home', 'graph', 'private'] },
];

const MCP_CLIENTS = ['Claude', 'Codex', 'Cursor', 'Gemini', 'Devin', 'Figma'];
const TEXT_IMPORT_ACCEPT = '.txt,.md,.markdown,.html,.htm,.csv,.tsv,text/plain,text/markdown,text/html,text/csv';
const ALL_IMPORT_ACCEPT = TEXT_IMPORT_ACCEPT;

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function initials(name: string): string {
  return name.trim().charAt(0).toUpperCase() || 'A';
}

function formatTimestamp(value: number | null | undefined): string {
  if (!value) return 'Never';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

function normalizeCustomEmoji(value: AppSettings['customEmoji'] | undefined): CustomEmojiEntry[] {
  const candidate: unknown = value;
  if (Array.isArray(candidate)) {
    return candidate.flatMap((item, index) => {
      if (typeof item === 'string') return [{ name: `Emoji ${index + 1}`, icon: item, addedAt: Date.now() }];
      if (!item || typeof item !== 'object') return [];
      const record = item as Record<string, unknown>;
      const name = record.name ?? record.title;
      const icon = record.icon ?? record.emoji ?? record.value ?? record.character;
      const addedAt = record.addedAt;
      return typeof name === 'string' && typeof icon === 'string'
        ? [{ name, icon, addedAt: typeof addedAt === 'number' ? addedAt : Date.now() }]
        : [];
    });
  }
  if (candidate && typeof candidate === 'object') {
    return Object.entries(candidate).flatMap(([name, icon]) => typeof icon === 'string' ? [{ name, icon, addedAt: Date.now() }] : []);
  }
  return [];
}

function fileTitle(file: File): string {
  return file.name.replace(/\.[^.]+$/, '').trim() || 'Imported';
}

function markdownToBlocks(text: string): NewBlockInput[] {
  const blocks: NewBlockInput[] = [];
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    if (/^```/.test(line.trim())) {
      const codeLines: string[] = [];
      index += 1;
      while (index < lines.length && !/^```/.test(lines[index]?.trim() ?? '')) {
        codeLines.push(lines[index] ?? '');
        index += 1;
      }
      blocks.push({ kind: 'code', content: codeLines.join('\n') });
      continue;
    }
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    if (heading) {
      blocks.push({ kind: `heading${heading[1]?.length ?? 1}` as NewBlockInput['kind'], content: heading[2]?.trim() ?? '' });
    } else if (/^[-*+]\s+\[[ xX]\]\s+/.test(line)) {
      blocks.push({ kind: 'checklist', content: line.replace(/^[-*+]\s+\[[ xX]\]\s+/, ''), checked: /\[[xX]\]/.test(line) });
    } else if (/^[-*+]\s+/.test(line)) {
      blocks.push({ kind: 'bulleted', content: line.replace(/^[-*+]\s+/, '') });
    } else if (/^\d+[.)]\s+/.test(line)) {
      blocks.push({ kind: 'numbered', content: line.replace(/^\d+[.)]\s+/, '') });
    } else if (/^>\s?/.test(line)) {
      blocks.push({ kind: 'quote', content: line.replace(/^>\s?/, '') });
    } else if (/^(-{3,}|\*{3,}|_{3,})$/.test(line.trim())) {
      blocks.push({ kind: 'divider' });
    } else if (line.trim()) {
      blocks.push({ kind: 'paragraph', content: line.trim() });
    }
  }
  return blocks;
}

function normalizedText(node: globalThis.Node): string {
  return (node.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function htmlToBlocks(html: string): { title: string; blocks: NewBlockInput[] } {
  const document = new DOMParser().parseFromString(html, 'text/html');
  document.querySelectorAll('script,style,noscript,svg,canvas,iframe').forEach((node) => node.remove());
  const title = (document.querySelector('title')?.textContent ?? document.querySelector('h1')?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const blocks: NewBlockInput[] = [];
  const visit = (node: globalThis.Node): void => {
    if (node.nodeType === 3) {
      const text = normalizedText(node);
      if (text) blocks.push({ kind: 'paragraph', content: text });
      return;
    }
    if (!(node instanceof HTMLElement)) return;
    const tag = node.tagName.toLowerCase();
    if (/^h[1-3]$/.test(tag)) {
      const content = normalizedText(node);
      if (content) blocks.push({ kind: `heading${tag.slice(1)}` as NewBlockInput['kind'], content });
      return;
    }
    if (tag === 'p') {
      const content = normalizedText(node);
      if (content) blocks.push({ kind: 'paragraph', content });
      return;
    }
    if (tag === 'ul' || tag === 'ol') {
      Array.from(node.children).filter((child) => child.tagName.toLowerCase() === 'li').forEach((child) => {
        const content = normalizedText(child);
        if (content) blocks.push({ kind: tag === 'ul' ? 'bulleted' : 'numbered', content });
      });
      return;
    }
    if (tag === 'blockquote' || tag === 'pre') {
      const content = (node.textContent ?? '').trim();
      if (content) blocks.push({ kind: tag === 'pre' ? 'code' : 'quote', content });
      return;
    }
    if (tag === 'hr') {
      blocks.push({ kind: 'divider' });
      return;
    }
    if (tag === 'table') {
      Array.from(node.querySelectorAll('tr')).forEach((row) => {
        const content = Array.from(row.querySelectorAll('th,td')).map(normalizedText).filter(Boolean).join(' · ');
        if (content) blocks.push({ kind: 'paragraph', content });
      });
      return;
    }
    if (tag === 'br') return;
    Array.from(node.childNodes).forEach(visit);
  };
  Array.from(document.body.childNodes).forEach(visit);
  return { title, blocks };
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
  if (present.every((value) => Number.isFinite(Number(value)))) return 'number';
  return 'text';
}

function cellValue(value: string, type: DatabaseColumn['type']): CellValue {
  if (type === 'number') return value.trim() ? Number(value) : null;
  if (type === 'checkbox') return /^true$/i.test(value.trim());
  return value;
}

async function importOne(file: File): Promise<ImportResult> {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (extension === 'pdf' || extension === 'doc' || extension === 'docx') {
    throw new Error(`${file.name}: PDF and Word import are not available in local mode yet.`);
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
  const parsed = extension === 'html' || extension === 'htm'
    ? htmlToBlocks(text)
    : { title: '', blocks: markdownToBlocks(text) };
  const created = await api.pages.create({
    title: parsed.title || fileTitle(file),
    icon: extension === 'html' || extension === 'htm' ? '🌐' : extension === 'md' || extension === 'markdown' ? '📝' : '📄',
    parentId: null,
  });
  try {
    for (let index = 0; index < parsed.blocks.length; index += 200) {
      await api.blocks.insert(created.page.id, parsed.blocks.slice(index, index + 200));
    }
  } catch (error) {
    await api.pages.trash(created.page.id).catch(() => undefined);
    throw error;
  }
  return { kind: 'page', name: file.name, count: parsed.blocks.length };
}

function ToggleSwitch({ checked, onChange, label, disabled = false }: {
  checked: boolean; onChange: () => void; label: string; disabled?: boolean;
}): React.ReactElement {
  return <button type="button" className={`toggle-switch ${checked ? 'is-on' : ''}`} role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={onChange}><span /></button>;
}

function SettingRow({ title, description, children }: {
  title: string; description?: string; children: React.ReactNode;
}): React.ReactElement {
  return <div className="setting-row"><div><strong>{title}</strong>{description && <span>{description}</span>}</div><div className="setting-row-control">{children}</div></div>;
}

function SettingsGroup({ title, description, children }: {
  title: string; description?: string; children: React.ReactNode;
}): React.ReactElement {
  return <section className="settings-group"><h2>{title}</h2>{description && <p className="settings-group-description">{description}</p>}{children}</section>;
}

function WorkspaceGlyph({ icon, size = 22 }: { icon: string; size?: number }): React.ReactElement {
  if (icon === 'logo' || icon.startsWith('data:image/')) {
    return <img className="workspace-glyph" src={icon === 'logo' ? logo : icon} alt="" style={{ width: size, height: size }} />;
  }
  return <span className="workspace-glyph" style={{ fontSize: size }}>{icon || '📓'}</span>;
}

function SidebarPreview({ tabs, name, icon }: { tabs: SidebarTabId[]; name: string; icon: string }): React.ReactElement {
  return (
    <div className="sidebar-preview" aria-label={`Sidebar preview for ${name}`}>
      <div className="sidebar-preview-workspace"><WorkspaceGlyph icon={icon} /><strong dir="auto">{name}</strong></div>
      <div className="sidebar-preview-search"><Search size={11} /><span>Search</span></div>
      <div className="sidebar-preview-body">
        {SIDEBAR_TABS.filter((tab) => tabs.includes(tab.id)).map((tab) => {
          const Icon = tab.icon;
          return <div className="sidebar-preview-row" key={tab.id}><Icon size={12} /><span>{tab.label}</span></div>;
        })}
        {tabs.includes('private') && <div className="sidebar-preview-pages"><span>📄 Project notes</span><span>📚 Reading list</span></div>}
        {tabs.length === 0 && <span className="sidebar-preview-empty">No tabs selected</span>}
      </div>
      <div className="sidebar-preview-footer"><span className="profile-avatar tiny">{initials(name)}</span><span>Local profile</span><Settings2 size={11} /></div>
    </div>
  );
}

function SyncDevicesPanel({ pages, onDataChanged, onError, onNotice }: {
  pages: PageRecord[];
  onDataChanged: () => Promise<void>;
  onError: (message: string) => void;
  onNotice: (message: string) => void;
}): React.ReactElement {
  const [sync, setSync] = useState<MobileAccessStatus | null>(null);
  const [devices, setDevices] = useState<SyncDevice[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyDevice, setBusyDevice] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now());
  const [regenerating, setRegenerating] = useState(false);
  const hostControlled = !window.alDafter;

  const refresh = useCallback(async (): Promise<void> => {
    if (!api.sync) throw new Error('Sync is not available in this version of AL-Dafter.');
    const nextSync = await api.sync.status();
    setSync(nextSync);
    if (hostControlled) {
      setDevices([]);
    } else {
      setDevices(await api.sync.listDevices());
    }
    setError('');
  }, [hostControlled]);

  useEffect(() => {
    setLoading(true);
    void refresh().catch((cause) => {
      const message = messageOf(cause);
      setError(message);
      onError(message);
    }).finally(() => setLoading(false));
  }, [onError, refresh]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!sync?.enabled || hostControlled) return;
    const timer = window.setInterval(() => { void refresh().catch((cause) => setError(messageOf(cause))); }, 5000);
    return () => window.clearInterval(timer);
  }, [hostControlled, refresh, sync?.enabled]);

  const regeneratePairing = async (): Promise<void> => {
    if (!api.sync) return;
    setRegenerating(true);
    try {
      setSync(await api.sync.regeneratePairing());
      onNotice('A new pairing QR code was generated.');
    } catch (cause) {
      onError(messageOf(cause));
    } finally {
      setRegenerating(false);
    }
  };

  const toggleSync = async (): Promise<void> => {
    if (!api.sync || !sync) return;
    setRefreshing(true);
    try {
      const enabled = !sync.enabled;
      setSync(await api.sync.setEnabled(enabled));
      await refresh();
      onNotice(enabled ? 'Local sync enabled.' : 'Local sync disabled.');
    } catch (cause) {
      onError(messageOf(cause));
    } finally {
      setRefreshing(false);
    }
  };

  const syncNow = async (): Promise<void> => {
    setRefreshing(true);
    try {
      await Promise.all([refresh(), onDataChanged()]);
      onNotice('Sync status and workspace refreshed.');
    } catch (cause) {
      setError(messageOf(cause));
      onError(messageOf(cause));
    } finally {
      setRefreshing(false);
    }
  };

  const updateDevice = async (device: SyncDevice, patch: { name?: string; mode?: SyncMode; pageIds?: string[] }): Promise<void> => {
    if (!api.sync) return;
    setBusyDevice(device.id);
    try {
      const updated = await api.sync.updateDevice(device.id, patch);
      setDevices((current) => current.map((item) => item.id === updated.id ? updated : item));
      onNotice('Device access updated.');
    } catch (cause) {
      onError(messageOf(cause));
      await refresh().catch(() => undefined);
    } finally {
      setBusyDevice(null);
    }
  };

  const revokeDevice = async (device: SyncDevice): Promise<void> => {
    if (!api.sync) return;
    if (!window.confirm(`Revoke access for ${device.name}? This device will need to be paired again.`)) return;
    setBusyDevice(device.id);
    try {
      await api.sync.revokeDevice(device.id);
      setDevices((current) => current.filter((item) => item.id !== device.id));
      onNotice(`${device.name} was revoked.`);
    } catch (cause) {
      onError(messageOf(cause));
    } finally {
      setBusyDevice(null);
    }
  };

  const connected = devices.filter((device) => !device.revokedAt);
  const pairingExpired = Boolean(sync?.pairingExpiresAt && sync.pairingExpiresAt <= now);
  const statusTitle = !sync
    ? loading ? 'Checking sync…' : 'Sync status unavailable'
    : sync.enabled ? 'Sync is on' : 'Sync is off';
  const statusDescription = !sync
    ? loading ? 'Checking the desktop host and paired devices.' : 'AL-Dafter could not load the current sync status.'
    : hostControlled
      ? 'This device is paired. Sync is managed by the desktop host.'
      : sync.enabled
        ? 'The desktop host is accepting paired devices on this network.'
        : 'Enable sync to pair a phone, tablet, or another computer.';
  return (
    <>
      <SettingsGroup title="Local sync" description="Pair another device without creating an account or uploading your vault to a cloud service.">
        <div className="sync-status-card">
          <span className="sync-status-icon"><Wifi size={21} /></span>
          <div><strong>{statusTitle}</strong><p>{statusDescription}</p></div>
          <ToggleSwitch checked={sync?.enabled ?? false} onChange={() => void toggleSync()} label="Enable local sync" disabled={loading || refreshing || !sync || hostControlled} />
        </div>
        <div className="sync-explainer">
          <span><LockKeyhole size={15} /><span><strong>No account needed.</strong> Pairing creates a device token stored only in this browser.</span></span>
          <span><Wifi size={15} /><span><strong>Same network or VPN.</strong> Both devices must be able to reach the desktop host.</span></span>
          <span><Monitor size={15} /><span><strong>Keep the desktop host running.</strong> AL-Dafter must be open to sync changes.</span></span>
        </div>
        {sync?.enabled && !hostControlled && (
          <div className={`pairing-card ${pairingExpired ? 'is-expired' : ''}`}>
            {pairingExpired
              ? <span className="pairing-expired-icon"><QrCode size={30} /></span>
              : sync.qrDataUrl && <img src={sync.qrDataUrl} alt="QR code to pair a device" />}
            <div className="pairing-details">
              <strong>{pairingExpired ? 'Pairing link expired' : 'Pair a new device'}</strong>
              <p>{pairingExpired ? 'Generate a new QR code to pair another device.' : 'Scan the QR code or open this address on the other device.'}</p>
              {!pairingExpired && sync.url && <code dir="ltr">{sync.url}</code>}
              {!pairingExpired && <small>The one-time pairing link is exchanged for a device token automatically.</small>}
              {!pairingExpired && sync.pairingExpiresAt && <small>Link expires in {Math.floor(Math.max(0, sync.pairingExpiresAt - now) / 60000)}:{String(Math.floor(Math.max(0, sync.pairingExpiresAt - now) / 1000) % 60).padStart(2, '0')}</small>}
              <button type="button" className="secondary-button" disabled={regenerating} onClick={() => void regeneratePairing()}>{regenerating ? 'Generating…' : 'Generate new QR'}</button>
            </div>
          </div>
        )}
        <div className="settings-actions-row">
          <button type="button" className="secondary-button" disabled={refreshing || loading} onClick={() => void syncNow()}><RefreshCw size={15} className={refreshing ? 'is-spinning' : ''} />{refreshing ? 'Refreshing…' : 'Sync now'}</button>
        </div>
        {error && <div className="settings-inline-error" role="alert">{error}</div>}
      </SettingsGroup>

      <SettingsGroup title="Connected devices" description={hostControlled ? 'Device access is managed on the desktop host.' : 'Control how much of the vault each paired device can access.'}>
        {hostControlled ? <div className="settings-empty-state"><Monitor size={25} /><strong>Managed on the desktop host</strong><span>Open AL-Dafter on the host to change full or selected-page access.</span></div> : error ? <div className="settings-empty-state" role="alert"><Wifi size={25} /><strong>Couldn’t load paired devices</strong><span>Use Sync now to retry. Your existing device access has not been changed.</span></div> : loading ? <div className="settings-empty-state" role="status">Loading paired devices…</div> : connected.length === 0 ? (
          <div className="settings-empty-state"><QrCode size={25} /><strong>No connected devices</strong><span>{sync?.enabled ? 'Pair a device using the QR code above to see it here.' : 'Enable sync and pair a device to see it here.'}</span></div>
        ) : (
          <div className="device-list">
            {connected.map((device) => {
              const DeviceIcon = /phone|android|ios|mobile/i.test(device.platform) ? Smartphone : Laptop;
              const selected = device.mode === 'selected';
              return (
                <article className="device-card" key={device.id}>
                  <div className="device-card-header">
                    <span className="device-icon"><DeviceIcon size={19} /></span>
                    <div className="device-identity"><strong dir="auto">{device.name}</strong><span>{device.platform} · Last seen {formatTimestamp(device.lastSeenAt)}</span></div>
                    <button type="button" className="text-button danger-text" disabled={busyDevice === device.id} onClick={() => void revokeDevice(device)}>Revoke</button>
                  </div>
                  <div className="device-access-row">
                    <label htmlFor={`sync-mode-${device.id}`}>Access</label>
                    <select id={`sync-mode-${device.id}`} value={device.mode} disabled={busyDevice === device.id} onChange={(event) => void updateDevice(device, { mode: event.target.value as SyncMode })}>
                      <option value="full">Full vault</option>
                      <option value="selected">Selected pages</option>
                    </select>
                    <span>{selected ? `${device.pageIds.length} page${device.pageIds.length === 1 ? '' : 's'} selected` : 'All pages and databases'}</span>
                  </div>
                  <p className="device-scope-help">{selected ? 'Child pages and their database rows are included automatically. Selecting no pages gives this device no content access.' : 'This device can read and change every page, database, comment, and workspace setting.'}</p>
                  {selected && (
                    <div className="device-page-picker">
                      <div className="device-page-picker-heading"><strong>Pages available to {device.name}</strong><span>{device.pageIds.length} selected</span></div>
                      {pages.length === 0 ? <p className="settings-muted">No pages are available yet.</p> : (
                        <div className="device-page-checklist">
                          {pages.map((page) => {
                            const checked = device.pageIds.includes(page.id);
                            return <label key={page.id}><input type="checkbox" checked={checked} disabled={busyDevice === device.id} onChange={() => void updateDevice(device, { pageIds: checked ? device.pageIds.filter((id) => id !== page.id) : [...device.pageIds, page.id] })} /><span className="page-icon-emoji">{page.icon}</span><span dir="auto">{page.title || 'Untitled'}</span></label>;
                          })}
                        </div>
                      )}
                    </div>
                  )}
                  <div className="device-card-footer">Paired {formatTimestamp(device.createdAt)}</div>
                </article>
              );
            })}
          </div>
        )}
      </SettingsGroup>
    </>
  );
}

function UpdatesPanel({ onError, onNotice }: { onError: (message: string) => void; onNotice: (message: string) => void }): React.ReactElement {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(async (): Promise<void> => {
    setStatus(await api.updates.status());
  }, []);
  useEffect(() => {
    void refresh().catch((error) => onError(messageOf(error))).finally(() => setLoading(false));
  }, [onError, refresh]);
  useEffect(() => {
    if (!status?.checking && !status?.downloading) return;
    const timer = window.setInterval(() => void refresh().catch(() => undefined), 1000);
    return () => window.clearInterval(timer);
  }, [refresh, status?.checking, status?.downloading]);
  const check = async (): Promise<void> => {
    try {
      const next = await api.updates.check();
      setStatus(next);
      if (next.supported && !next.available && !next.error) onNotice('AL-Dafter is up to date.');
    } catch (error) { onError(messageOf(error)); }
  };
  const download = async (): Promise<void> => {
    try { setStatus(await api.updates.download()); }
    catch (error) { onError(messageOf(error)); }
  };
  const install = (): void => {
    if (!window.confirm('Restart AL-Dafter and install the downloaded update?')) return;
    void api.updates.install();
  };
  return (
    <SettingsGroup title="Desktop updates" description="AL-Dafter checks GitHub Releases automatically and installs downloaded updates when you restart.">
      {loading ? <div className="settings-empty-state" role="status">Checking update status…</div> : !status?.supported ? (
        <div className="settings-info-card"><Download size={19} /><div><strong>Updates are managed by the desktop app</strong><p>Open the installed Windows or Linux app to check for updates. The mobile web app refreshes through the browser.</p></div></div>
      ) : (
        <div className="update-status">
          <div><strong>Current version</strong><span>{status.currentVersion}</span></div>
          <div><strong>Latest status</strong><span>{status.downloaded ? `Version ${status.version} is ready to install` : status.available ? `Version ${status.version} is available` : status.checking ? 'Checking for updates…' : status.error ? 'Update check failed' : 'No update available'}</span></div>
          {status.downloading && <div className="update-progress" role="status" aria-label={`Downloading update ${status.progress} percent`}><span style={{ width: `${status.progress}%` }} /><small>{status.progress}%</small></div>}
          {status.error && <div className="settings-inline-error" role="alert">{status.error}</div>}
          <div className="settings-actions-row">
            {status.downloaded
              ? <button type="button" className="primary-button" onClick={install}><Download size={15} />Restart and install</button>
              : status.available
                ? <button type="button" className="primary-button" disabled={status.downloading} onClick={() => void download()}><Download size={15} />{status.downloading ? 'Downloading…' : 'Download update'}</button>
                : <button type="button" className="secondary-button" disabled={status.checking || status.downloading} onClick={() => void check()}><RefreshCw size={15} className={status.checking ? 'is-spinning' : ''} />{status.checking ? 'Checking…' : 'Check for updates'}</button>}
          </div>
        </div>
      )}
    </SettingsGroup>
  );
}

export function SettingsView({ settings, pages, initialSection = 'general', onSettings, onSidebarTabsChange, onSidebarGroupsChange, onDataChanged, onClose, onError, onNotice }: Props): React.ReactElement {
  const [activeSection, setActiveSection] = useState<SectionId>(initialSection);
  const [query, setQuery] = useState('');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [profileName, setProfileName] = useState(settings.profileName);
  const [workspaceName, setWorkspaceName] = useState(settings.workspaceName);
  const [workspaceIcon, setWorkspaceIcon] = useState(settings.workspaceIcon);
  const [emojiName, setEmojiName] = useState('');
  const [emojiValue, setEmojiValue] = useState('');
  const [status, setStatus] = useState<VaultStatus | null>(null);
  const [integrity, setIntegrity] = useState('');
  const [agent, setAgent] = useState<AgentAccessConfig | null>(null);
  const [copied, setCopied] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [importing, setImporting] = useState(false);
  const [emojiSaving, setEmojiSaving] = useState(false);
  const [workspaceIconSaving, setWorkspaceIconSaving] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [dragging, setDragging] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const contentHeadingRef = useRef<HTMLHeadingElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const workspaceIconInputRef = useRef<HTMLInputElement>(null);
  const profileDirtyRef = useRef(false);
  const workspaceNameDirtyRef = useRef(false);
  const workspaceIconDirtyRef = useRef(false);

  useEffect(() => { if (!profileDirtyRef.current) setProfileName(settings.profileName); }, [settings.profileName]);
  useEffect(() => { if (!workspaceNameDirtyRef.current) setWorkspaceName(settings.workspaceName); }, [settings.workspaceName]);
  useEffect(() => { if (!workspaceIconDirtyRef.current) setWorkspaceIcon(settings.workspaceIcon); }, [settings.workspaceIcon]);

  useEffect(() => {
    void Promise.all([api.status(), api.integrity(), api.agentConfig()])
      .then(([nextStatus, nextIntegrity, nextAgent]) => { setStatus(nextStatus); setIntegrity(nextIntegrity); setAgent(nextAgent); })
      .catch((error) => onError(messageOf(error)));
  }, [onError]);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = window.requestAnimationFrame(() => closeRef.current?.focus());
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') { event.preventDefault(); onClose(); return; }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])'))
        .filter((element) => element.tabIndex >= 0 && element.offsetParent !== null)
        .filter((element) => !(window.innerWidth <= 760 && element.closest('.settings-nav') && !element.closest('.settings-nav.is-open')));
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('keydown', onKeyDown);
      previous?.focus();
    };
  }, [onClose]);

  const filteredSections = useMemo(() => {
    const term = query.trim().toLowerCase();
    return term ? SECTIONS.filter((section) => `${section.label} ${section.keywords}`.toLowerCase().includes(term)) : SECTIONS;
  }, [query]);

  useEffect(() => {
    if (filteredSections.length > 0 && !filteredSections.some((section) => section.id === activeSection)) {
      setActiveSection(filteredSections[0]?.id ?? 'account');
    }
  }, [activeSection, filteredSections]);

  const activeDefinition = SECTIONS.find((section) => section.id === activeSection) ?? SECTIONS[0]!;
  const ActiveIcon = activeDefinition.icon;
  const customEmoji = useMemo(() => normalizeCustomEmoji(settings.customEmoji), [settings.customEmoji]);
  const sidebarTabs = (Array.isArray(settings.sidebarTabs) ? settings.sidebarTabs : []) as SidebarTabId[];
  const sidebarGroups = Array.isArray(settings.sidebarGroups) ? settings.sidebarGroups : [];
  const groupPages = pages.filter((page) => !page.hiddenInTree && !page.parentId);
  const config = agent ? JSON.stringify({ mcpServers: { 'al-dafter': { command: agent.command, args: agent.args, env: agent.env } } }, null, 2) : '';

  const saveProfile = async (): Promise<void> => {
    const next = profileName.trim() || settings.profileName || 'Local user';
    setProfileName(next);
    profileDirtyRef.current = false;
    if (next !== settings.profileName) await onSettings({ profileName: next });
  };

  const saveWorkspaceName = async (): Promise<void> => {
    const next = workspaceName.trim() || 'AL-Dafter';
    setWorkspaceName(next);
    workspaceNameDirtyRef.current = false;
    if (next !== settings.workspaceName) await onSettings({ workspaceName: next });
  };

  const saveWorkspaceIcon = async (): Promise<void> => {
    const next = workspaceIcon.trim() || 'logo';
    setWorkspaceIcon(next);
    workspaceIconDirtyRef.current = false;
    if (next !== settings.workspaceIcon) await onSettings({ workspaceIcon: next });
  };

  const uploadWorkspaceIcon = (file: File): void => {
    if (!file.type.startsWith('image/')) { onError('Choose an image file.'); return; }
    if (file.size > 2 * 1024 * 1024) { onError('Workspace images must be 2 MB or smaller.'); return; }
    setWorkspaceIconSaving(true);
    const reader = new FileReader();
    reader.onerror = () => { setWorkspaceIconSaving(false); onError('Could not read that image.'); };
    reader.onload = () => {
      const dataUrl = String(reader.result ?? '');
      setWorkspaceIcon(dataUrl);
      workspaceIconDirtyRef.current = false;
      void onSettings({ workspaceIcon: dataUrl }).then((saved) => {
        setWorkspaceIconSaving(false);
        if (saved) onNotice('Workspace image updated.');
        else setWorkspaceIcon(settings.workspaceIcon);
      });
    };
    reader.readAsDataURL(file);
  };

  const saveGroups = async (updater: (groups: SidebarGroup[]) => SidebarGroup[]): Promise<void> => {
    if (await onSidebarGroupsChange(updater)) onNotice('Sidebar sections updated.');
  };

  const addGroup = (event: React.FormEvent): void => {
    event.preventDefault();
    const name = newGroupName.trim();
    if (!name) { onError('Enter a section name.'); return; }
    const group: SidebarGroup = { id: `group-${Date.now().toString(36)}`, name, pageIds: [] };
    setNewGroupName('');
    void saveGroups((groups) => [...groups, group]);
  };

  const renameGroup = (id: string, name: string): void => {
    const nextName = name.trim();
    if (!nextName) return;
    const group = sidebarGroups.find((item) => item.id === id);
    if (!group || group.name === nextName) return;
    void saveGroups((groups) => groups.map((item) => item.id === id ? { ...item, name: nextName } : item));
  };

  const toggleGroupPage = (id: string, pageId: string): void => {
    const group = sidebarGroups.find((item) => item.id === id);
    if (!group) return;
    void saveGroups((groups) => groups.map((item) => {
      if (item.id !== id) return item;
      const pageIds = item.pageIds.includes(pageId) ? item.pageIds.filter((page) => page !== pageId) : [...item.pageIds, pageId];
      return { ...item, pageIds };
    }));
  };

  const removeGroup = (id: string): void => {
    void saveGroups((groups) => groups.filter((item) => item.id !== id));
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
    try {
      const result: BackupResult = await api.backup();
      await api.showBackup(result.path);
      onNotice('Local backup created.');
    } catch (error) {
      onError(messageOf(error));
    } finally {
      setBackingUp(false);
    }
  };

  const setTabs = (updater: (tabs: SidebarTabId[]) => SidebarTabId[]): void => {
    void onSidebarTabsChange((tabs) => updater(tabs as SidebarTabId[]) as AppSettings['sidebarTabs']);
  };

  const addEmoji = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (emojiSaving) return;
    const name = emojiName.trim();
    const emoji = emojiValue.trim();
    if (!name || !emoji) { onError('Enter a name and an emoji.'); return; }
    if (customEmoji.some((item) => item.name.toLowerCase() === name.toLowerCase())) { onError('An emoji with that name already exists.'); return; }
    const next = [...customEmoji, { name, icon: emoji, addedAt: Date.now() }];
    setEmojiSaving(true);
    try {
      if (await onSettings({ customEmoji: next })) {
        setEmojiName('');
        setEmojiValue('');
        onNotice('Custom emoji added.');
      }
    } finally {
      setEmojiSaving(false);
    }
  };

  const removeEmoji = async (name: string): Promise<void> => {
    if (emojiSaving) return;
    const next = customEmoji.filter((item) => item.name !== name);
    setEmojiSaving(true);
    try {
      if (await onSettings({ customEmoji: next })) onNotice('Custom emoji removed.');
    } finally {
      setEmojiSaving(false);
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
    const errors: string[] = [];
    const imported: ImportResult[] = [];
    const desktop: ImportResult[] = [];
    for (const file of files) {
      try {
        const result = await importOne(file);
        if (result.kind === 'desktop') desktop.push(result); else imported.push(result);
      } catch (error) {
        errors.push(messageOf(error));
      }
    }
    if (imported.length > 0) await onDataChanged().catch((error) => errors.push(messageOf(error)));
    const pageCount = imported.filter((item) => item.kind === 'page').length;
    const databaseCount = imported.filter((item) => item.kind === 'database').length;
    const rowCount = imported.reduce((total, item) => total + (item.count ?? 0), 0);
    const summary = [pageCount > 0 ? `${pageCount} page${pageCount === 1 ? '' : 's'}` : '', databaseCount > 0 ? `${databaseCount} database${databaseCount === 1 ? '' : 's'} (${rowCount} rows)` : '', desktop.length > 0 ? `${desktop.length} PDF/Word file${desktop.length === 1 ? '' : 's'} selected for the desktop picker` : ''].filter(Boolean).join(', ');
    if (summary) onNotice(`Import finished: ${summary}.`);
    if (errors.length > 0) onError(errors.join(' '));
    setImporting(false);
  };

  const selectSection = (id: SectionId): void => {
    const wasMobileNavOpen = mobileNavOpen;
    setActiveSection(id);
    setMobileNavOpen(false);
    contentRef.current?.scrollTo({ top: 0 });
    if (wasMobileNavOpen) window.requestAnimationFrame(() => contentHeadingRef.current?.focus());
  };

  const renderSection = (): React.ReactElement => {
    switch (activeSection) {
      case 'account':
        return (
          <>
            <SettingsGroup title="Your profile" description="This name is stored locally and appears in your workspace. AL-Dafter does not require an account, email, or password.">
              <div className="profile-settings-row">
                <span className="profile-avatar large">{initials(profileName)}</span>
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
                <button type="button" className={settings.theme === 'light' ? 'is-active' : ''} onClick={() => void onSettings({ theme: 'light' })}><span className="theme-preview light"><Sun size={16} /></span><span>Light</span>{settings.theme === 'light' && <Check size={14} />}</button>
                <button type="button" className={settings.theme === 'dark' ? 'is-active' : ''} onClick={() => void onSettings({ theme: 'dark' })}><span className="theme-preview dark"><Moon size={16} /></span><span>Dark</span>{settings.theme === 'dark' && <Check size={14} />}</button>
              </div>
            </SettingsGroup>
            <SettingsGroup title="Language & region">
              <SettingRow title="Language" description="Page content keeps its natural reading direction.">
                <select value={settings.language} onChange={(event) => void onSettings({ language: event.target.value as AppSettings['language'] })} aria-label="Language"><option value="en">English</option><option value="ar">العربية</option></select>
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
              <SettingsGroup title="Custom landing page" description="Choose the first page you see when AL-Dafter opens.">
                <label className="settings-select-field" htmlFor="landing-page"><span>Landing page</span><select id="landing-page" value={settings.landingPageId ?? ''} onChange={(event) => void onSettings({ landingPageId: event.target.value || null })}><option value="">Home</option>{pages.map((page) => <option key={page.id} value={page.id}>{page.icon} {page.title || 'Untitled'}</option>)}</select><small>Used when no page link is open.</small></label>
                <div className="settings-info-card"><BookOpen size={18} /><div><strong>Start where you left off</strong><p>Pick a page, or keep Home as your default.</p></div></div>
              </SettingsGroup>
            </div>
            <SettingsGroup title="Local vault" description="Your pages are stored on this computer.">
              <div className="vault-facts">
                <div><HardDrive size={17} /><span>Data location</span><code dir="ltr">{status?.dataDir ?? '—'}</code></div>
                <div><BookOpen size={17} /><span>Pages</span><strong>{status?.pageCount ?? '—'}</strong></div>
                <div><ShieldCheck size={17} /><span>Integrity</span><strong>{integrity === 'ok' ? 'Healthy' : integrity || 'Checking…'}</strong></div>
              </div>
              <button type="button" className="secondary-button" disabled={backingUp} onClick={() => void backup()}><DatabaseBackup size={16} />{backingUp ? 'Creating backup…' : 'Create local backup'}</button>
            </SettingsGroup>
          </>
        );
      case 'sidebar':
        return (
          <>
            <SettingsGroup title="Sidebar tabs" description="Pick a preset or show only the navigation you use.">
              <div className="sidebar-presets">{SIDEBAR_PRESETS.map((preset) => {
                const active = preset.tabs.length === sidebarTabs.length && preset.tabs.every((tab) => sidebarTabs.includes(tab));
                return <button type="button" key={preset.id} className={active ? 'is-active' : ''} onClick={() => setTabs(() => preset.tabs)}>{preset.label}{active && <Check size={13} />}</button>;
              })}</div>
              <div className="sidebar-tab-settings">{SIDEBAR_TABS.map((tab) => {
                const Icon = tab.icon;
                const checked = sidebarTabs.includes(tab.id);
                return <SettingRow key={tab.id} title={tab.label}><ToggleSwitch checked={checked} onChange={() => setTabs((current) => checked ? current.filter((id) => id !== tab.id) : [...current, tab.id])} label={`Show ${tab.label} in sidebar`} /></SettingRow>;
              })}</div>
              <SettingRow title="Collapse sidebar" description="Keep more room for your pages."><ToggleSwitch checked={settings.sidebarCollapsed} onChange={() => void onSettings({ sidebarCollapsed: !settings.sidebarCollapsed })} label="Collapse sidebar" /></SettingRow>
            </SettingsGroup>
            <SettingsGroup title="Sidebar sections" description="Create sections like Private and choose which top-level pages appear in each one.">
              <form className="sidebar-group-add-form" onSubmit={addGroup}>
                <label htmlFor="new-sidebar-group">New section<input id="new-sidebar-group" value={newGroupName} onChange={(event) => setNewGroupName(event.target.value)} placeholder="e.g. Research" maxLength={40} /></label>
                <button type="submit" className="secondary-button"><Plus size={15} />Add section</button>
              </form>
              {sidebarGroups.length === 0 ? <div className="settings-empty-state"><PanelLeft size={24} /><strong>No custom sections yet</strong><span>Add a section to organize your sidebar.</span></div> : (
                <div className="sidebar-group-settings">
                  {sidebarGroups.map((group) => (
                    <section className="sidebar-group-setting" key={group.id}>
                      <div className="sidebar-group-setting-header">
                        <input key={`${group.id}-${group.name}`} defaultValue={group.name} aria-label={`Section name ${group.name}`} maxLength={40} onBlur={(event) => renameGroup(group.id, event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
                        <button type="button" className="icon-button small danger-text" aria-label={`Delete ${group.name} section`} onClick={() => removeGroup(group.id)}><Trash2 size={15} /></button>
                      </div>
                      <div className="sidebar-group-page-list">
                        {groupPages.map((page) => {
                          const checked = group.pageIds.includes(page.id);
                          return <label key={page.id}><input type="checkbox" checked={checked} onChange={() => toggleGroupPage(group.id, page.id)} /><span>{page.icon}</span><span dir="auto">{page.title || 'Untitled'}</span></label>;
                        })}
                      </div>
                    </section>
                  ))}
                </div>
              )}
            </SettingsGroup>
            <SettingsGroup title="Preview" description="This is how your sidebar navigation will be arranged."><SidebarPreview tabs={sidebarTabs} name={settings.workspaceName} icon={settings.workspaceIcon} /></SettingsGroup>
          </>
        );
      case 'import':
        return (
          <>
            <SettingsGroup title="Import files" description="Add files from your computer. Nothing is uploaded to a cloud service.">
              <div className="import-ready-badge"><Check size={13} />Local import ready</div>
              <div className={`import-dropzone ${dragging ? 'is-dragging' : ''}`} onDragEnter={(event) => { event.preventDefault(); setDragging(true); }} onDragOver={(event) => event.preventDefault()} onDragLeave={(event) => { const related = event.relatedTarget; if (!(related instanceof Node) || !event.currentTarget.contains(related)) setDragging(false); }} onDrop={(event) => { event.preventDefault(); setDragging(false); void importFiles(Array.from(event.dataTransfer.files)); }}>
                <span className="import-dropzone-icon"><Upload size={23} /></span><strong>Drag and drop files here</strong><p>Text, Markdown, HTML, or CSV</p><button type="button" className="secondary-button" disabled={importing} onClick={() => pickFiles(ALL_IMPORT_ACCEPT)}>{importing ? 'Importing…' : 'Choose files'}</button>
              </div>
              <input ref={fileInputRef} className="visually-hidden" type="file" multiple tabIndex={-1} aria-label="Choose files to import" onChange={(event) => { const files = Array.from(event.target.files ?? []); event.target.value = ''; void importFiles(files); }} />
              <div className="import-format-grid">
                <button type="button" onClick={() => pickFiles('.txt,.md,.markdown,text/plain,text/markdown')}><FileText size={20} /><span><strong>Text & Markdown</strong><small>Pages with headings and lists</small></span><ChevronRight size={15} /></button>
                <button type="button" onClick={() => pickFiles('.html,.htm,text/html')}><Globe2 size={20} /><span><strong>HTML</strong><small>Headings, lists, and quotes</small></span><ChevronRight size={15} /></button>
                <button type="button" onClick={() => pickFiles('.csv,.tsv,text/csv,text/tab-separated-values')}><Database size={20} /><span><strong>CSV</strong><small>A new table database</small></span><ChevronRight size={15} /></button>
                <button type="button" disabled title="PDF import is not available in local mode yet"><FileText size={20} /><span><strong>PDF</strong><small>Not available yet</small></span></button>
                <button type="button" disabled title="Word import is not available in local mode yet"><BookOpen size={20} /><span><strong>Word</strong><small>Not available yet</small></span></button>
              </div>
            </SettingsGroup>
            <SettingsGroup title="Before you import">
              <div className="settings-info-card"><FolderInput size={18} /><div><strong>Imports are added, not merged</strong><p>Text, Markdown, and HTML create new pages. CSV creates a new database. PDF and Word import are not available yet.</p></div></div>
            </SettingsGroup>
          </>
        );
      case 'mcp':
        return (
          <>
            <SettingsGroup title="MCP connection" description="Use AL-Dafter as a local tool connection in MCP-compatible desktop apps.">
              <div className="agent-card-heading"><span className="agent-symbol"><Wrench size={20} /></span><div><strong>AL-Dafter local server</strong><p>{agent?.mode === 'packaged' ? 'Ready in the installed app. Node.js is not required.' : 'Source mode requires Node.js and the desktop host.'}</p></div><span className="protocol-badge">Local only</span></div>
              <textarea className="agent-config" value={config} readOnly dir="ltr" aria-label="AL-Dafter MCP connection settings" />
              <div className="agent-card-footer"><button type="button" className="secondary-button" disabled={!config} onClick={() => void copyConfig()}>{copied ? <Check size={15} /> : <Copy size={15} />}{copied ? 'Copied' : 'Copy settings'}</button><span>{agent?.mode === 'packaged' ? <ExternalLink size={13} /> : <Monitor size={13} />}{agent?.mode === 'packaged' ? 'Works while AL-Dafter is closed.' : 'Keep AL-Dafter running while using source mode.'}</span></div>
              <p className="security-note"><LockKeyhole size={13} />This is not a cloud login or built-in AI. Any process using these settings can access your local vault.</p>
            </SettingsGroup>
            <SettingsGroup title="Supported clients" description="Copy the settings above into the MCP configuration of a compatible client.">
              <div className="mcp-client-grid">{MCP_CLIENTS.map((client) => <div key={client}><span className="client-monogram">{client.charAt(0)}</span><strong>{client}</strong><span>MCP client</span></div>)}</div>
            </SettingsGroup>
          </>
        );
      case 'emoji':
        return (
          <>
            <SettingsGroup title="Custom emoji" description="Create named emoji for your workspace. They are saved in your local settings.">
              <form className="emoji-add-form" onSubmit={addEmoji}>
                <label htmlFor="custom-emoji-name">Name<input id="custom-emoji-name" value={emojiName} onChange={(event) => setEmojiName(event.target.value)} placeholder="e.g. ship" maxLength={40} /></label>
                <label htmlFor="custom-emoji-value">Emoji<input id="custom-emoji-value" value={emojiValue} onChange={(event) => setEmojiValue(event.target.value)} placeholder="🚢" maxLength={16} /></label>
                <button type="submit" className="secondary-button" disabled={emojiSaving}><Plus size={15} />{emojiSaving ? 'Saving…' : 'Add emoji'}</button>
              </form>
              {customEmoji.length === 0 ? <div className="settings-empty-state"><Smile size={25} /><strong>No custom emoji yet</strong><span>Add a name and an emoji to create your first one.</span></div> : (
                <div className="emoji-table-wrap"><table className="emoji-table"><thead><tr><th>Name</th><th>Emoji</th><th><span className="visually-hidden">Actions</span></th></tr></thead><tbody>{customEmoji.map((emoji) => <tr key={emoji.name}><td dir="auto">{emoji.name}</td><td><span className="custom-emoji-preview">{emoji.icon}</span><code dir="ltr">{emoji.icon}</code></td><td><button type="button" className="icon-button small" aria-label={`Remove ${emoji.name} emoji`} disabled={emojiSaving} onClick={() => void removeEmoji(emoji.name)}><Trash2 size={15} /></button></td></tr>)}</tbody></table></div>
              )}
            </SettingsGroup>
          </>
        );
      case 'sync':
        return <SyncDevicesPanel pages={pages} onDataChanged={onDataChanged} onError={onError} onNotice={onNotice} />;
      case 'updates':
        return <UpdatesPanel onError={onError} onNotice={onNotice} />;
    }
  };

  return (
    <div className="settings-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="settings-modal" role="dialog" aria-modal="true" aria-labelledby="settings-dialog-title" ref={dialogRef}>
        <header className="settings-modal-header">
          <button type="button" className="icon-button settings-mobile-menu" ref={menuRef} aria-label="Open settings navigation" aria-controls="settings-navigation" aria-expanded={mobileNavOpen} onClick={() => { setMobileNavOpen(true); window.requestAnimationFrame(() => searchRef.current?.focus()); }}><Menu size={19} /></button>
          <div className="settings-modal-breadcrumb"><WorkspaceGlyph icon={settings.workspaceIcon} size={18} /><strong dir="auto">{settings.workspaceName}</strong><ChevronRight size={13} /><h1 id="settings-dialog-title">{activeDefinition.label}</h1></div>
          <button type="button" className="icon-button settings-close" ref={closeRef} aria-label="Close settings" onClick={onClose}><X size={19} /></button>
        </header>

        <div className="settings-modal-body">
          {mobileNavOpen && <button type="button" className="settings-nav-backdrop" aria-label="Close settings navigation" onClick={() => setMobileNavOpen(false)} />}
          <aside id="settings-navigation" className={`settings-nav ${mobileNavOpen ? 'is-open' : ''}`} aria-label="Settings navigation">
            <div className="settings-nav-profile"><span className="profile-avatar">{initials(profileName)}</span><div><strong dir="auto">{profileName || 'Local user'}</strong><span>Local profile</span></div><button type="button" className="icon-button small settings-nav-close" aria-label="Close settings navigation" onClick={() => setMobileNavOpen(false)}><ArrowLeft size={17} /></button></div>
            <label className="settings-search"><Search size={15} /><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search settings" aria-label="Search settings" />{query && <button type="button" aria-label="Clear settings search" onClick={() => setQuery('')}><X size={13} /></button>}</label>
            <nav className="settings-nav-links">
              {(['Account', 'Workspace', 'Connections'] as const).map((group) => {
                const items = filteredSections.filter((section) => section.group === group);
                if (items.length === 0) return null;
                return <div className="settings-nav-group" key={group}><h2>{group}</h2>{items.map((section) => {
                  const Icon = section.icon;
                  return <button type="button" key={section.id} className={activeSection === section.id ? 'is-active' : ''} aria-current={activeSection === section.id ? 'page' : undefined} onClick={() => selectSection(section.id)}><Icon size={16} /><span>{section.label}</span></button>;
                })}</div>;
              })}
              {filteredSections.length === 0 && <p className="settings-search-empty">No settings found.</p>}
            </nav>
            <div className="settings-nav-footer"><LockKeyhole size={13} /><span>Private & local</span></div>
          </aside>

          <main className="settings-content" ref={contentRef}>
            <header className="settings-content-header"><span className="settings-section-icon"><ActiveIcon size={21} /></span><div><h2>{activeDefinition.label}</h2><p>{activeDefinition.description}</p></div></header>
            <div className="settings-content-sections">{renderSection()}</div>
            <footer className="settings-content-footer"><span>AL-Dafter</span><span>Local-first workspace</span></footer>
          </main>
        </div>
      </div>
    </div>
  );
}
