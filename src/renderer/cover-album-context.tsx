import { createContext, useCallback, useContext, useMemo } from 'react';
import { isSafeCoverReference, normalizeCoverAlbumList } from '../shared/crdt.js';
import type { AppSettings, CoverAlbumEntry } from '../shared/types.js';

export interface AddCoverAlbumInput {
  name?: string;
  cover: string;
  source: 'upload' | 'link';
}

export interface CoverAlbumContextValue {
  coverAlbum: CoverAlbumEntry[];
  addCoverToAlbum: (input: AddCoverAlbumInput) => Promise<CoverAlbumEntry | null>;
  renameAlbumCover: (id: string, nextName: string) => Promise<boolean>;
  removeAlbumCover: (id: string) => Promise<boolean>;
}

const CoverAlbumContext = createContext<CoverAlbumContextValue>({
  coverAlbum: [],
  addCoverToAlbum: async () => null,
  renameAlbumCover: async () => false,
  removeAlbumCover: async () => false,
});

export function sanitizeCoverName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').slice(0, 120);
}

/** Human label for a saved cover: file stem for links, a friendly default for uploads. */
export function deriveCoverName(cover: string): string {
  if (cover.startsWith('asset:')) return 'Uploaded cover';
  try {
    const url = new URL(cover);
    const file = url.pathname.split('/').filter(Boolean).pop();
    const stem = file ? decodeURIComponent(file).replace(/\.[^.]+$/, '') : '';
    return sanitizeCoverName(stem || url.hostname) || 'Cover';
  } catch {
    return 'Cover';
  }
}

/** Workspace-wide reusable cover album, synced through the same CRDT as custom emojis. */
export function CoverAlbumProvider({
  settings, onSettings, onNotice, onError, children,
}: {
  settings: AppSettings;
  onSettings: (patch: Partial<AppSettings> | ((current: AppSettings) => Partial<AppSettings>)) => Promise<boolean>;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
  children: React.ReactNode;
}): React.ReactElement {
  const coverAlbum = useMemo(
    () => (normalizeCoverAlbumList(settings.coverAlbum) ?? []).slice().sort((left, right) => right.addedAt - left.addedAt || left.id.localeCompare(right.id)),
    [settings.coverAlbum],
  );

  const addCoverToAlbum = useCallback(async (input: AddCoverAlbumInput): Promise<CoverAlbumEntry | null> => {
    const cover = input.cover.trim();
    if (!isSafeCoverReference(cover)) {
      onError('Only uploaded images or http(s) links can be saved to the cover album.');
      return null;
    }
    let created: CoverAlbumEntry | null = null;
    let existing: CoverAlbumEntry | null = null;
    const saved = await onSettings((current) => {
      const album = normalizeCoverAlbumList(current.coverAlbum) ?? [];
      const duplicate = album.find((item) => item.cover.toLowerCase() === cover.toLowerCase());
      if (duplicate) { existing = duplicate; return {}; }
      created = {
        id: `cover-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        name: sanitizeCoverName(input.name ?? '') || deriveCoverName(cover),
        cover,
        source: input.source,
        addedAt: Date.now(),
      };
      return { coverAlbum: [created, ...album] };
    });
    if (existing) return existing;
    if (!saved || !created) return null;
    onNotice('Cover saved to the workspace album.');
    return created as CoverAlbumEntry;
  }, [onError, onNotice, onSettings]);

  const renameAlbumCover = useCallback(async (id: string, nextName: string): Promise<boolean> => {
    const name = sanitizeCoverName(nextName);
    if (!name) {
      onError('Enter a name for the cover.');
      return false;
    }
    const saved = await onSettings((current) => ({
      coverAlbum: (normalizeCoverAlbumList(current.coverAlbum) ?? []).map((item) => item.id === id ? { ...item, name } : item),
    }));
    if (saved) onNotice('Cover renamed.');
    return saved;
  }, [onError, onNotice, onSettings]);

  const removeAlbumCover = useCallback(async (id: string): Promise<boolean> => {
    const saved = await onSettings((current) => ({
      coverAlbum: (normalizeCoverAlbumList(current.coverAlbum) ?? []).filter((item) => item.id !== id),
    }));
    if (saved) onNotice('Cover removed from the album.');
    return saved;
  }, [onNotice, onSettings]);

  const value = useMemo<CoverAlbumContextValue>(() => ({ coverAlbum, addCoverToAlbum, renameAlbumCover, removeAlbumCover }), [addCoverToAlbum, coverAlbum, removeAlbumCover, renameAlbumCover]);
  return <CoverAlbumContext.Provider value={value}>{children}</CoverAlbumContext.Provider>;
}

export function useCoverAlbum(): CoverAlbumContextValue {
  return useContext(CoverAlbumContext);
}
