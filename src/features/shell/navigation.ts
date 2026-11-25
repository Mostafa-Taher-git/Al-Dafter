export type Destination =
  | 'home' | 'inbox' | 'tasks' | 'calendar' | 'graph' | 'page'
  | 'space' | 'databases' | 'favorites' | 'trash'
  | 'recovery' | 'templates' | 'schema' | 'journal'
  | 'files' | 'documents' | 'research' | 'whiteboard' | 'office'
  | 'automation' | 'p2p' | 'conflicts' | 'backup'
  | 'importexport' | 'migration' | 'system' | 'settings';

export interface NavItem {
  id: Destination;
  labelKey: string;
  group: 'global' | 'library';
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'home', labelKey: 'home', group: 'global' },
  { id: 'inbox', labelKey: 'inbox', group: 'global' },
  { id: 'tasks', labelKey: 'tasks', group: 'global' },
  { id: 'calendar', labelKey: 'calendar', group: 'global' },
  { id: 'graph', labelKey: 'graph', group: 'global' },
  { id: 'space', labelKey: 'spaces', group: 'global' },
  { id: 'databases', labelKey: 'databases', group: 'global' },
  { id: 'favorites', labelKey: 'favorites', group: 'library' },
  { id: 'trash', labelKey: 'trash', group: 'library' },
  { id: 'files', labelKey: 'files', group: 'library' },
  { id: 'documents', labelKey: 'documents', group: 'library' },
  { id: 'research', labelKey: 'research', group: 'library' },
  { id: 'whiteboard', labelKey: 'whiteboard', group: 'library' },
  { id: 'templates', labelKey: 'templates', group: 'library' },
  { id: 'journal', labelKey: 'journal', group: 'library' },
  // System tools live inside the Settings page, not as a sidebar category.
  { id: 'settings', labelKey: 'settings', group: 'library' },
];

export const AVAILABLE: ReadonlySet<Destination> = new Set([
  'home', 'inbox', 'tasks', 'space', 'databases', 'favorites', 'trash', 'templates',
  'journal', 'automation', 'files', 'p2p', 'backup', 'recovery', 'settings', 'importexport', 'system', 'graph', 'page',
]);
