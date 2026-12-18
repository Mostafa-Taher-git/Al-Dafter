import { createContext, useCallback, useContext, useMemo } from 'react';
import { uploadAsset } from './assets';
import { isBlockedEmoji } from '../shared/emoji-filter';
import { normalizeCustomEmojiList } from '../shared/crdt.js';
import type { AppSettings, CustomEmojiEntry } from '../shared/types.js';

export interface AddCustomEmojiInput {
  name: string;
  file?: File;
  icon?: string;
  /** If true, deduplicate colliding names automatically instead of raising an error. */
  autoDeduplicate?: boolean;
}

export interface CustomEmojiContextValue {
  customEmojis: CustomEmojiEntry[];
  addCustomEmoji: (input: AddCustomEmojiInput) => Promise<CustomEmojiEntry | null>;
  renameCustomEmoji: (oldName: string, nextName: string) => Promise<boolean>;
  removeCustomEmoji: (name: string) => Promise<boolean>;
}

const noop = async (): Promise<never> => { throw new Error('CustomEmojiProvider is not mounted.'); };

const CustomEmojiContext = createContext<CustomEmojiContextValue>({
  customEmojis: [],
  addCustomEmoji: async () => null,
  renameCustomEmoji: async () => false,
  removeCustomEmoji: async () => false,
});

export function deriveEmojiName(fileName: string): string {
  const stem = fileName
    .replace(/\.[^.]+$/, '')
    .trim()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-zA-Z0-9\u0600-\u06FF-]+/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return (stem || 'custom-emoji').slice(0, 40).toLowerCase();
}

export function sanitizeEmojiName(raw: string): string {
  return raw
    .trim()
    .replace(/^:+|:+$/g, '')
    .replace(/\s+/g, '-')
    .slice(0, 40);
}

export function CustomEmojiProvider({
  settings,
  onSettings,
  onNotice,
  onError,
  children,
}: {
  settings: AppSettings;
  onSettings: (patch: Partial<AppSettings> | ((current: AppSettings) => Partial<AppSettings>)) => Promise<boolean>;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
  children: React.ReactNode;
}): React.ReactElement {
  const customEmojis = useMemo(
    () => (normalizeCustomEmojiList(settings.customEmoji) ?? []).slice().sort((left, right) => right.addedAt - left.addedAt),
    [settings.customEmoji],
  );

  const addCustomEmoji = useCallback(async (input: AddCustomEmojiInput): Promise<CustomEmojiEntry | null> => {
    const baseName = sanitizeEmojiName(input.name || (input.file ? deriveEmojiName(input.file.name) : ''));
    if (!baseName) {
      onError('Enter a name for the custom emoji.');
      return null;
    }
    let icon = input.icon?.trim() ?? '';
    if (input.file) {
      try {
        icon = await uploadAsset(input.file, { maxDimension: 128, mime: 'image/webp', quality: 0.9 });
      } catch (error) {
        onError(error instanceof Error ? error.message : String(error));
        return null;
      }
    }
    if (!icon || isBlockedEmoji(icon)) {
      onError(isBlockedEmoji(icon) ? 'That emoji is not allowed in this workspace.' : 'Upload an image or enter an emoji first.');
      return null;
    }

    let created: CustomEmojiEntry | null = null;
    let duplicate = false;
    const saved = await onSettings((current) => {
      const existing = normalizeCustomEmojiList(current.customEmoji) ?? [];
      let finalName = baseName;
      const taken = new Set(existing.map((item) => item.name.toLowerCase()));
      if (taken.has(finalName.toLowerCase())) {
        if (!input.autoDeduplicate) {
          duplicate = true;
          return {};
        }
        let suffix = 2;
        while (taken.has(`${baseName.slice(0, 35)}-${suffix}`.toLowerCase())) suffix += 1;
        finalName = `${baseName.slice(0, 35)}-${suffix}`;
      }
      created = { name: finalName, icon, addedAt: Date.now() };
      return { customEmoji: [created, ...existing] };
    });

    if (duplicate) {
      onError('An emoji with that name already exists.');
      return null;
    }
    if (!saved || !created) return null;
    onNotice(`Added :${(created as CustomEmojiEntry).name}: to workspace emojis.`);
    return created;
  }, [onError, onNotice, onSettings]);

  const renameCustomEmoji = useCallback(async (oldName: string, nextRaw: string): Promise<boolean> => {
    const nextName = sanitizeEmojiName(nextRaw);
    if (!nextName) {
      onError('Enter a valid emoji name.');
      return false;
    }
    if (nextName === oldName) return true;
    let duplicate = false;
    const saved = await onSettings((current) => {
      const existing = normalizeCustomEmojiList(current.customEmoji) ?? [];
      const oldLower = oldName.toLowerCase();
      const nextLower = nextName.toLowerCase();
      if (oldLower !== nextLower && existing.some((item) => item.name.toLowerCase() === nextLower)) {
        duplicate = true;
        return {};
      }
      return {
        customEmoji: existing.map((item) => item.name.toLowerCase() === oldLower ? { ...item, name: nextName } : item),
      };
    });
    if (duplicate) {
      onError('An emoji with that name already exists.');
      return false;
    }
    if (saved) onNotice(`Renamed emoji to :${nextName}:.`);
    return saved;
  }, [onError, onNotice, onSettings]);

  const removeCustomEmoji = useCallback(async (name: string): Promise<boolean> => {
    const targetLower = name.toLowerCase();
    const saved = await onSettings((current) => {
      const existing = normalizeCustomEmojiList(current.customEmoji) ?? [];
      return { customEmoji: existing.filter((item) => item.name.toLowerCase() !== targetLower) };
    });
    if (saved) onNotice(`Removed :${name}: from workspace emojis.`);
    return saved;
  }, [onNotice, onSettings]);

  const value = useMemo<CustomEmojiContextValue>(() => ({
    customEmojis,
    addCustomEmoji,
    renameCustomEmoji,
    removeCustomEmoji,
  }), [addCustomEmoji, customEmojis, removeCustomEmoji, renameCustomEmoji]);

  void noop;
  return <CustomEmojiContext.Provider value={value}>{children}</CustomEmojiContext.Provider>;
}

export function useCustomEmoji(): CustomEmojiContextValue {
  return useContext(CustomEmojiContext);
}
