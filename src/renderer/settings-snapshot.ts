import type { AppSettings } from '../shared/types';

/**
 * Tiny module snapshot of the handful of settings deep components need at render
 * time (date pickers, calendar grids, avatars) without threading props through
 * every layer. App.tsx syncs it whenever settings change.
 */
export interface SettingsSnapshot {
  theme: AppSettings['theme'];
  weekStartsOnMonday: boolean;
  profileAvatar: string;
  developerMode: boolean;
}

let snapshot: SettingsSnapshot = { theme: 'dark', weekStartsOnMonday: false, profileAvatar: '', developerMode: false };

export function syncSettingsSnapshot(settings: AppSettings): void {
  snapshot = {
    theme: settings.theme,
    weekStartsOnMonday: settings.weekStartsOnMonday === true,
    profileAvatar: settings.profileAvatar ?? '',
    developerMode: settings.developerMode === true,
  };
}

export function settingsSnapshot(): SettingsSnapshot {
  return snapshot;
}

export function weekStartsOnMonday(): boolean {
  return snapshot.weekStartsOnMonday;
}

/** Resolved light/dark for the current theme mode ('system' follows prefers-color-scheme). */
export function resolvedTheme(theme: SettingsSnapshot['theme'] = snapshot.theme): 'light' | 'dark' {
  if (theme !== 'system') return theme;
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
