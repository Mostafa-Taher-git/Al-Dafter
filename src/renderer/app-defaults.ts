import type { AppSettings, GraphSettings } from '../shared/types.js';

export const DEFAULT_GRAPH_SETTINGS: GraphSettings = {
  showSections: true,
  showLinks: true,
  showLabels: true,
  orphansOnly: false,
  physicsEnabled: true,
  linkDistance: 112,
  repelStrength: 1,
};

export type SpecialView = 'home' | 'favorites' | 'trash' | 'graph' | 'meetings' | 'library' | 'settings';
export type View = { kind: 'page'; id: string } | { kind: 'database'; id: string } | { kind: SpecialView } | null;
export type TabKind = 'page' | 'database' | 'home' | 'favorites' | 'trash' | 'graph' | 'meetings' | 'library';
export interface WorkspaceTab { id: string; kind: TabKind }
export interface NavigationHistory { entries: string[]; index: number }
export interface Toast { kind: 'error' | 'notice'; text: string }

export function viewMatchesTab(view: View, tab: WorkspaceTab): boolean {
  if (view?.kind !== tab.kind) return false;
  if (tab.kind === 'page' || tab.kind === 'database') return view.kind === tab.kind && view.id === tab.id;
  return true;
}

export const DEFAULT_SETTINGS: AppSettings = {
  language: 'en',
  theme: 'dark',
  sidebarCollapsed: false,
  sidebarWidth: 270,
  zoomFactor: 1,
  profileName: 'Local user',
  workspaceName: 'My workspace',
  workspaceIcon: 'logo',
  landingPageId: null,
  sidebarTabs: ['home', 'graph', 'favorites', 'private', 'databases'],
  sidebarShowLocked: true,
  sidebarSectionsCollapsedOnStartup: false,
  sidebarGroups: [],
  customEmoji: [],
  coverAlbum: [],
  customRingtones: [],
  defaultRingtoneId: 'builtin:chime',
  calendarEvents: [],
  notificationsEnabled: true,
  keepInBackground: true,
  launchAtLogin: false,
  inboxItems: [],
  graphSettings: DEFAULT_GRAPH_SETTINGS,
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
