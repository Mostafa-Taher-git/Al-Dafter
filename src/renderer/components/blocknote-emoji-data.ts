import {
  loadFrimousseData as rawLoadFrimousseData,
  searchEmojis as rawSearchEmojis,
  type FrimousseData,
  type FrimousseEmoji,
} from '@blocknote-core-emoji-data-raw';
import { isBlockedEmojiEntry } from '../../shared/emoji-filter.js';

const filteredCache = new Map<string, Promise<FrimousseData>>();

/**
 * Filtered wrapper around `@blocknote/core/emoji-data` (wired via Vite/Vitest
 * alias) so BlockNote's `:` inline emoji picker and Frimousse picker permanently
 * exclude blocked emojis across every locale.
 */
export async function loadFrimousseData(locale: string): Promise<FrimousseData> {
  const normalizedLocale = locale.toLowerCase().startsWith('he') ? 'en' : locale;
  const cached = filteredCache.get(normalizedLocale);
  if (cached) return cached;
  const pending = rawLoadFrimousseData(normalizedLocale)
    .then((data) => ({
      ...data,
      emojis: data.emojis.filter((entry) => !isBlockedEmojiEntry(entry)),
    }))
    .catch((error) => {
      filteredCache.delete(normalizedLocale);
      throw error;
    });
  filteredCache.set(normalizedLocale, pending);
  return pending;
}

export function searchEmojis(emojis: FrimousseEmoji[], query: string, locale = 'en'): FrimousseEmoji[] {
  const allowed = emojis.filter((entry) => !isBlockedEmojiEntry(entry));
  const normalizedLocale = locale.toLowerCase().startsWith('he') ? 'en' : locale;
  return rawSearchEmojis(allowed, query, normalizedLocale);
}
