import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  filterAllowedEmojis,
  isBlockedEmoji,
  isBlockedEmojiEntry,
  sanitizeIconValue,
} from '../src/shared/emoji-filter.js';
import { normalizeCustomEmojiList } from '../src/shared/crdt.js';
import { emojiLabel, emojiMatches, EMOJI_SHORTCODES } from '../src/renderer/components/emoji-shortcodes.js';
import { isUnicodeEmoji, searchPickerEmojis } from '../src/renderer/components/emoji-search.js';
import { loadFrimousseData, searchEmojis } from '@blocknote/core/emoji-data';

const BANNED_SAMPLES = [
  '\u{1F1EE}\u{1F1F1}',                     // IL flag
  '\u{1F3F3}\uFE0F\u200D\u{1F308}',         // Rainbow flag (with VS16)
  '\u{1F3F3}\u200D\u{1F308}',               // Rainbow flag (without VS16)
  '\u{1F3F3}\uFE0F\u200D\u26A7\uFE0F',      // Transgender flag (with VS16)
  '\u{1F3F3}\u200D\u26A7',                  // Transgender flag (without VS16)
  '\u26A7',                                 // Transgender symbol
  '\u26A7\uFE0F',                           // Transgender symbol (with VS16)
  '\u{1F308}',                              // Rainbow
  '\u2721',                                 // Star of David
  '\u2721\uFE0F',                           // Star of David (with VS16)
  '\u{1F52F}',                              // Dotted six-pointed star
  '\u{1F54E}',                              // Menorah
  '\u{1F54D}',                              // Synagogue
  '\u{1F46C}',                              // Men holding hands
  '\u{1F46D}',                              // Women holding hands
  '\u{1FAC3}',                              // Pregnant man
  '\u{1FAC4}',                              // Pregnant person
];

describe('permanent emoji exclusion policy', () => {
  it('blocks every excluded emoji and all presentation/skin-tone variants while keeping normal emojis', () => {
    for (const sample of BANNED_SAMPLES) {
      expect(isBlockedEmoji(sample)).toBe(true);
      expect(sanitizeIconValue(sample)).toBe('');
    }
    // Skin-tone variant check
    expect(isBlockedEmoji('\u{1F46C}\u{1F3FD}')).toBe(true);
    expect(isBlockedEmoji('\u{1FAC3}\u{1F3FB}')).toBe(true);

    // Allowed emojis stay unaffected
    for (const ok of ['🚀', '📝', '💡', '🔥', '🇵🇸', '🇪🇬', '🏳️', '🏁', '👍', '❤️']) {
      expect(isBlockedEmoji(ok)).toBe(false);
      expect(sanitizeIconValue(ok)).toBe(ok);
    }

    expect(filterAllowedEmojis(['🚀', ...BANNED_SAMPLES, '📝'])).toEqual(['🚀', '📝']);
  });

  it('keeps IconPicker.tsx and emoji-shortcodes.ts permanently free of banned emojis', () => {
    const iconPickerSource = readFileSync(resolve('src/renderer/components/IconPicker.tsx'), 'utf8');
    const shortcodesSource = readFileSync(resolve('src/renderer/components/emoji-shortcodes.ts'), 'utf8');
    for (const sample of BANNED_SAMPLES) {
      expect(iconPickerSource.includes(sample)).toBe(false);
      expect(shortcodesSource.includes(sample)).toBe(false);
    }
    for (const glyph of Object.values(EMOJI_SHORTCODES)) {
      expect(isBlockedEmoji(glyph)).toBe(false);
    }
    expect(emojiMatches('rainbow')).toEqual([]);
    expect(emojiMatches('israel')).toEqual([]);
    expect(emojiMatches('transgender')).toEqual([]);
    expect(emojiLabel('\u{1F308}')).toBe('');
  });

  it('filters BlockNote/Frimousse emoji-data across locales and search queries', async () => {
    for (const locale of ['en', 'ar', 'he']) {
      const data = await loadFrimousseData(locale);
      expect(data.emojis.length).toBeGreaterThan(500);
      for (const entry of data.emojis) {
        expect(isBlockedEmojiEntry(entry)).toBe(false);
      }
      for (const query of ['israel', 'rainbow', 'transgender', 'pride', 'menorah', 'star of david', 'synagogue']) {
        const hits = searchEmojis(data.emojis, query, locale);
        for (const hit of hits) {
          expect(isBlockedEmojiEntry(hit)).toBe(false);
        }
      }
    }
  });

  it('rejects banned emojis in CRDT custom emoji normalization', () => {
    const normalized = normalizeCustomEmojiList([
      { name: 'ok', icon: '🚀', addedAt: 1 },
      { name: 'bad1', icon: '\u{1F1EE}\u{1F1F1}', addedAt: 2 },
      { name: 'bad2', icon: '\u{1F3F3}\uFE0F\u200D\u{1F308}', addedAt: 3 },
      { name: 'bad3', icon: '\u{1F3F3}\uFE0F\u200D\u26A7\uFE0F', addedAt: 4 },
      { name: 'bad4', icon: '\u26A7', addedAt: 5 },
    ]);
    expect(normalized).toEqual([{ name: 'ok', icon: '🚀', addedAt: 1 }]);
  });

  it('searches IconPicker emojis by English name, shortcode, and Arabic name while excluding banned emojis', async () => {
    const en = await loadFrimousseData('en');
    const ar = await loadFrimousseData('ar');

    const football = searchPickerEmojis('football', en.emojis, []);
    const footballGlyphs = football.map((item) => item.icon.replace(/[\uFE0E\uFE0F]/gu, ''));
    expect(footballGlyphs).toContain('🏈');
    expect(footballGlyphs).toContain('⚽');

    const fire = searchPickerEmojis('fire', en.emojis, []);
    expect(fire[0]?.icon.replace(/[\uFE0E\uFE0F]/gu, '')).toBe('🔥');

    const arabicBall = searchPickerEmojis('كرة', en.emojis, ar.emojis);
    expect(arabicBall.length).toBeGreaterThan(0);
    // Whole-word Arabic matches ("كرة ...") must outrank loose substring hits ("مفكرة" / "فكرة").
    expect(arabicBall.slice(0, 6).every((item) => !['📝', '💡'].includes(item.icon))).toBe(true);
    expect(isUnicodeEmoji('🇪🇬')).toBe(true);
    expect(isUnicodeEmoji('icon:star:blue')).toBe(false);
    expect(isUnicodeEmoji('asset:abcdef123456')).toBe(false);

    for (const blockedQuery of ['israel', 'rainbow', 'transgender', 'pride', 'menorah', 'synagogue']) {
      const hits = searchPickerEmojis(blockedQuery, en.emojis, ar.emojis);
      for (const hit of hits) {
        expect(isBlockedEmoji(hit.icon)).toBe(false);
      }
    }
  });
});
