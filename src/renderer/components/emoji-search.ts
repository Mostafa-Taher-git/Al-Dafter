import { searchEmojis, type FrimousseEmoji } from '@blocknote/core/emoji-data';
import { isBlockedEmoji } from '../../shared/emoji-filter.js';
import { EMOJI_SHORTCODES } from './emoji-shortcodes.js';

const VS_RE = /[\uFE0E\uFE0F]/gu;

export interface SearchableEmojiItem {
  icon: string;
  label: string;
  skinToneVariations?: Partial<Record<string, string>>;
}

export interface EmojiLabelHint {
  icon: string;
  label: string;
}

/** Only real Unicode emoji belong in Unicode search/recents; asset/vector refs live elsewhere. */
export function isUnicodeEmoji(value: string): boolean {
  if (!value || value.length > 32) return false;
  if (/^(asset:|icon:|https?:|data:)/i.test(value)) return false;
  if (/[\\/]/.test(value)) return false;
  return /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(value);
}

function hasExactWord(text: string, word: string): boolean {
  if (!text || !word) return false;
  return text.split(/[\s_,.:;()/-]+/).some((token) => token === word);
}

export function emojiKey(icon: string): string {
  return icon.replace(VS_RE, '');
}

/**
 * Offline name/keyword emoji search for IconPicker.
 * Combines instant curated shortcodes + optional page icon labels with the full bundled
 * Unicode CLDR catalog (English + Arabic on demand) while permanently excluding
 * every blocked emoji in `src/shared/emoji-filter.ts`.
 */
export function searchPickerEmojis(
  query: string,
  enCatalog: readonly FrimousseEmoji[],
  arCatalog: readonly FrimousseEmoji[] = [],
  options?: {
    fallbackEmojis?: readonly string[];
    labelHints?: readonly EmojiLabelHint[];
    catalogByKey?: ReadonlyMap<string, FrimousseEmoji>;
    limit?: number;
  },
): SearchableEmojiItem[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return [];
  const limit = options?.limit ?? 96;
  const fallbackEmojis = options?.fallbackEmojis ?? [];
  const labelHints = (options?.labelHints ?? []).filter((item) => isUnicodeEmoji(item.icon) && !isBlockedEmoji(item.icon));

  const spaced = normalized.replace(/[_-]+/g, ' ');
  const underscored = normalized.replace(/[\s-]+/g, '_');

  let catalogByKey = options?.catalogByKey;
  if (!catalogByKey) {
    const built = new Map<string, FrimousseEmoji>();
    for (const entry of enCatalog) {
      if (isBlockedEmoji(entry.emoji)) continue;
      const key = emojiKey(entry.emoji);
      if (!built.has(key)) built.set(key, entry);
    }
    catalogByKey = built;
  }

  const seen = new Set<string>();
  const results: SearchableEmojiItem[] = [];
  const push = (icon: string, fallbackLabel = '', entry?: FrimousseEmoji): void => {
    if (results.length >= limit || !isUnicodeEmoji(icon) || isBlockedEmoji(icon)) return;
    const key = emojiKey(icon);
    if (seen.has(key)) return;
    seen.add(key);
    const matched = entry ?? catalogByKey.get(key);
    results.push({
      icon: matched?.emoji ?? icon,
      label: matched?.label || fallbackLabel || icon,
      skinToneVariations: matched?.skins as Partial<Record<string, string>> | undefined,
    });
  };

  const shortcodeEntries = Object.entries(EMOJI_SHORTCODES).filter(([, glyph]) => !isBlockedEmoji(glyph));

  // 1. Exact matches (e.g. "fire" -> 🔥, "football" -> 🏈, "rocket" -> 🚀)
  for (const [key, glyph] of shortcodeEntries) {
    if (key === normalized || key === underscored || key.replace(/_/g, ' ') === spaced) {
      push(glyph, key.replace(/_/g, ' '));
    }
  }
  for (const item of labelHints) {
    if (item.label.toLowerCase() === spaced) push(item.icon, item.label);
  }
  for (const entry of enCatalog) {
    if (entry.label.toLowerCase() === spaced) push(entry.emoji, entry.label, entry);
  }
  for (const entry of arCatalog) {
    if (entry.label.toLowerCase() === spaced) push(entry.emoji, entry.label, entry);
  }

  // 2. Prefix & whole-word matches on shortcodes, label hints, and English/Arabic catalog labels/tags
  for (const [key, glyph] of shortcodeEntries) {
    if (key.startsWith(underscored) || key.replace(/_/g, ' ').startsWith(spaced)) {
      push(glyph, key.replace(/_/g, ' '));
    }
  }
  for (const item of labelHints) {
    if (item.label.toLowerCase().startsWith(spaced)) push(item.icon, item.label);
  }
  for (const entry of enCatalog) {
    const label = entry.label.toLowerCase();
    if (label.startsWith(spaced) || hasExactWord(label, spaced) || entry.tags.some((tag) => tag.toLowerCase() === spaced || tag.toLowerCase() === underscored)) {
      push(entry.emoji, entry.label, entry);
    }
  }
  for (const entry of arCatalog) {
    const label = entry.label.toLowerCase();
    if (label.startsWith(spaced) || hasExactWord(label, spaced) || entry.tags.some((tag) => tag.toLowerCase() === spaced || hasExactWord(tag.toLowerCase(), spaced))) {
      push(entry.emoji, entry.label, entry);
    }
  }

  // 3. Full CLDR label + keyword search (English + Arabic)
  if (enCatalog.length > 0) {
    for (const hit of searchEmojis(enCatalog as FrimousseEmoji[], spaced, 'en')) {
      push(hit.emoji, hit.label, hit);
    }
    if (underscored !== spaced) {
      for (const hit of searchEmojis(enCatalog as FrimousseEmoji[], underscored, 'en')) {
        push(hit.emoji, hit.label, hit);
      }
    }
  }
  if (arCatalog.length > 0) {
    for (const hit of searchEmojis(arCatalog as FrimousseEmoji[], spaced, 'ar')) {
      push(hit.emoji, hit.label, hit);
    }
  }

  // 4. Substring fallback on shortcodes, label hints, and raw emoji paste
  for (const [key, glyph] of shortcodeEntries) {
    if (key.includes(underscored) || key.replace(/_/g, ' ').includes(spaced)) {
      push(glyph, key.replace(/_/g, ' '));
    }
  }
  for (const item of labelHints) {
    if (item.label.toLowerCase().includes(spaced) || item.icon.includes(normalized)) {
      push(item.icon, item.label);
    }
  }
  for (const icon of fallbackEmojis) {
    if (icon.includes(normalized)) push(icon);
  }

  return results;
}
