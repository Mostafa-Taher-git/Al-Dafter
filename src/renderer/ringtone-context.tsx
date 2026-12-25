import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  ALLOWED_RINGTONE_EXTENSIONS, ALLOWED_RINGTONE_MIME, MAX_CUSTOM_RINGTONES, MAX_RINGTONE_SIZE,
} from '../shared/asset-limits.js';
import { BUILTIN_RINGTONES, DEFAULT_RINGTONE_ID, formatFileSizeShort } from '../shared/calendar.js';
import { normalizeCustomRingtoneList } from '../shared/crdt.js';
import { fileExtension } from '../shared/file-signatures.js';
import type { AppSettings, CustomRingtoneEntry } from '../shared/types.js';
import { uploadBytesAsset } from './assets';
import { playRingtone, probeAudioDuration, stopRingtone, subscribeRingtonePlayback } from './ringtone-audio';

const EXTENSION_AUDIO_MIME: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  webm: 'audio/webm',
};

export function sanitizeRingtoneName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').slice(0, 80);
}

export function deriveRingtoneName(fileName: string): string {
  return sanitizeRingtoneName(fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ')) || 'Custom ringtone';
}

export interface RingtoneContextValue {
  customRingtones: CustomRingtoneEntry[];
  defaultRingtoneId: string;
  playingId: string | null;
  uploadRingtone: (file: File, customName?: string) => Promise<CustomRingtoneEntry | null>;
  renameRingtone: (id: string, nextName: string) => Promise<boolean>;
  removeRingtone: (id: string) => Promise<boolean>;
  setDefaultRingtone: (id: string) => Promise<boolean>;
  togglePreview: (id: string) => void;
  stopPreview: () => void;
}

const RingtoneContext = createContext<RingtoneContextValue>({
  customRingtones: [],
  defaultRingtoneId: DEFAULT_RINGTONE_ID,
  playingId: null,
  uploadRingtone: async () => null,
  renameRingtone: async () => false,
  removeRingtone: async () => false,
  setDefaultRingtone: async () => false,
  togglePreview: () => undefined,
  stopPreview: () => undefined,
});

export function RingtoneProvider({
  settings, onSettings, onNotice, onError, children,
}: {
  settings: AppSettings;
  onSettings: (patch: Partial<AppSettings> | ((current: AppSettings) => Partial<AppSettings>)) => Promise<boolean>;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
  children: React.ReactNode;
}): React.ReactElement {
  const [playingId, setPlayingId] = useState<string | null>(null);
  useEffect(() => subscribeRingtonePlayback(setPlayingId), []);

  const customRingtones = useMemo(
    () => (normalizeCustomRingtoneList(settings.customRingtones) ?? [])
      .slice()
      .sort((left, right) => right.addedAt - left.addedAt || left.id.localeCompare(right.id)),
    [settings.customRingtones],
  );

  const defaultRingtoneId = useMemo(() => {
    const raw = settings.defaultRingtoneId;
    if (!raw) return DEFAULT_RINGTONE_ID;
    if (BUILTIN_RINGTONES.some((item) => item.id === raw)) return raw;
    if (customRingtones.some((item) => item.id === raw)) return raw;
    return DEFAULT_RINGTONE_ID;
  }, [customRingtones, settings.defaultRingtoneId]);

  const uploadRingtone = useCallback(async (file: File, customName?: string): Promise<CustomRingtoneEntry | null> => {
    const ext = fileExtension(file.name);
    const rawMime = (file.type || '').toLowerCase();
    const resolvedMime = (rawMime && ALLOWED_RINGTONE_MIME.has(rawMime))
      ? (rawMime === 'audio/mp3' ? 'audio/mpeg' : rawMime === 'audio/x-m4a' ? 'audio/mp4' : rawMime === 'audio/x-wav' || rawMime === 'audio/wave' ? 'audio/wav' : rawMime)
      : (ext && ALLOWED_RINGTONE_EXTENSIONS.has(ext) ? EXTENSION_AUDIO_MIME[ext] : null);

    if (!resolvedMime) {
      onError('Choose an MP3, WAV, OGG, M4A, or WebM audio file.');
      return null;
    }
    if (file.size <= 0) {
      onError('That audio file is empty.');
      return null;
    }
    if (file.size > MAX_RINGTONE_SIZE) {
      onError(`Ringtones must be ${formatFileSizeShort(MAX_RINGTONE_SIZE)} or smaller (selected file is ${formatFileSizeShort(file.size)}).`);
      return null;
    }
    if (customRingtones.length >= MAX_CUSTOM_RINGTONES) {
      onError(`You can store up to ${MAX_CUSTOM_RINGTONES} custom ringtones. Delete an unused one first.`);
      return null;
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.byteLength > MAX_RINGTONE_SIZE) {
      onError(`Ringtones must be ${formatFileSizeShort(MAX_RINGTONE_SIZE)} or smaller.`);
      return null;
    }
    const [asset, durationSec] = await Promise.all([
      uploadBytesAsset(bytes, resolvedMime),
      probeAudioDuration(file),
    ]);

    let created: CustomRingtoneEntry | null = null;
    let duplicate: CustomRingtoneEntry | null = null;
    const saved = await onSettings((current) => {
      const list = normalizeCustomRingtoneList(current.customRingtones) ?? [];
      const existing = list.find((item) => item.asset.toLowerCase() === asset.toLowerCase());
      if (existing) { duplicate = existing; return {}; }
      if (list.length >= MAX_CUSTOM_RINGTONES) return {};
      created = {
        id: `ring-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        name: sanitizeRingtoneName(customName ?? '') || deriveRingtoneName(file.name),
        asset,
        mime: resolvedMime,
        size: bytes.byteLength,
        ...(durationSec !== undefined ? { durationSec } : {}),
        addedAt: Date.now(),
      };
      return { customRingtones: [created, ...list] };
    });

    if (duplicate) {
      onNotice('That ringtone is already in your workspace.');
      return duplicate;
    }
    if (!saved || !created) return null;
    onNotice('Ringtone saved to your workspace.');
    return created;
  }, [customRingtones.length, onError, onNotice, onSettings]);

  const renameRingtone = useCallback(async (id: string, nextName: string): Promise<boolean> => {
    const name = sanitizeRingtoneName(nextName);
    if (!name) {
      onError('Enter a name for the ringtone.');
      return false;
    }
    const saved = await onSettings((current) => ({
      customRingtones: (normalizeCustomRingtoneList(current.customRingtones) ?? [])
        .map((item) => item.id === id ? { ...item, name } : item),
    }));
    if (saved) onNotice('Ringtone renamed.');
    return saved;
  }, [onError, onNotice, onSettings]);

  const removeRingtone = useCallback(async (id: string): Promise<boolean> => {
    if (playingId === id) stopRingtone();
    const saved = await onSettings((current) => {
      const next = (normalizeCustomRingtoneList(current.customRingtones) ?? []).filter((item) => item.id !== id);
      return {
        customRingtones: next,
        ...(current.defaultRingtoneId === id ? { defaultRingtoneId: DEFAULT_RINGTONE_ID } : {}),
      };
    });
    if (saved) onNotice('Ringtone removed.');
    return saved;
  }, [onNotice, onSettings, playingId]);

  const setDefaultRingtone = useCallback(async (id: string): Promise<boolean> => {
    const saved = await onSettings({ defaultRingtoneId: id });
    if (saved) onNotice('Default alert ringtone updated.');
    return saved;
  }, [onNotice, onSettings]);

  const togglePreview = useCallback((id: string): void => {
    if (playingId === id) {
      stopRingtone();
      return;
    }
    void playRingtone(id, customRingtones, { loop: false });
  }, [customRingtones, playingId]);

  const stopPreview = useCallback((): void => {
    stopRingtone();
  }, []);

  const value = useMemo<RingtoneContextValue>(() => ({
    customRingtones, defaultRingtoneId, playingId,
    uploadRingtone, renameRingtone, removeRingtone, setDefaultRingtone,
    togglePreview, stopPreview,
  }), [customRingtones, defaultRingtoneId, playingId, removeRingtone, renameRingtone, setDefaultRingtone, stopPreview, togglePreview, uploadRingtone]);

  return <RingtoneContext.Provider value={value}>{children}</RingtoneContext.Provider>;
}

export function useRingtones(): RingtoneContextValue {
  return useContext(RingtoneContext);
}
