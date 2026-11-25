export type Destination =
  | 'home' | 'inbox' | 'tasks' | 'calendar'
  | 'space' | 'databases' | 'favorites' | 'trash'
  | 'recovery' | 'templates' | 'schema' | 'journal'
  | 'files' | 'documents' | 'research' | 'whiteboard' | 'office'
  | 'automation' | 'p2p' | 'conflicts' | 'backup'
  | 'importexport' | 'migration' | 'system' | 'settings';

export interface NavItem {
  id: Destination;
  labelKey: string;
  group: 'global' | 'library' | 'system';
}

export const NAV_ITEMS: NavItem[] = [
  { id: 'home', labelKey: 'home', group: 'global' },
  { id: 'inbox', labelKey: 'inbox', group: 'global' },
  { id: 'tasks', labelKey: 'tasks', group: 'global' },
  { id: 'calendar', labelKey: 'calendar', group: 'global' },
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
  { id: 'recovery', labelKey: 'recovery', group: 'system' },
  { id: 'automation', labelKey: 'automation', group: 'system' },
  { id: 'p2p', labelKey: 'devices', group: 'system' },
  { id: 'backup', labelKey: 'backup', group: 'system' },
  { id: 'importexport', labelKey: 'importExport', group: 'system' },
  { id: 'system', labelKey: 'onboarding', group: 'system' },
  { id: 'settings', labelKey: 'settings', group: 'system' },
];

export const AVAILABLE: ReadonlySet<Destination> = new Set([
  'home', 'inbox', 'tasks', 'space', 'databases', 'favorites', 'trash', 'templates',
  'journal', 'automation', 'files', 'p2p', 'backup', 'recovery', 'settings', 'importexport', 'system',
]);
