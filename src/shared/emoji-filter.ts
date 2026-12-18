/**
 * Permanent owner-configured emoji exclusion list for AL-Dafter.
 * Strips variation selectors (U+FE0E/U+FE0F) and Fitzpatrick skin-tone
 * modifiers before matching so every presentation or skin-tone variant is
 * excluded across IconPicker, BlockNote's `:` emoji picker, reactions,
 * custom emojis, callouts, and CRDT normalization.
 */

const VARIATION_AND_TONE_RE = /[\uFE0E\uFE0F\u{1F3FB}-\u{1F3FF}]/gu;

function normalizeEmojiKey(value: string): string {
  return value.trim().replace(VARIATION_AND_TONE_RE, '');
}

const BLOCKED_NORMALIZED = new Set<string>([
  // Regional indicator / flag & directly related symbols
  '\u{1F1EE}\u{1F1F1}', // Flag: Israel
  '\u2721',             // Star of David
  '\u{1F52F}',          // Dotted six-pointed star
  '\u{1F54E}',          // Menorah
  '\u{1F54D}',          // Synagogue

  // Rainbow flag, Transgender flag, Transgender symbol & related symbols/sequences
  '\u{1F3F3}\u200D\u{1F308}', // Rainbow flag
  '\u{1F3F3}\u200D\u26A7',    // Transgender flag
  '\u26A7',                   // Transgender symbol
  '\u{1F308}',                // Rainbow
  '\u{1F46C}',                // Men holding hands
  '\u{1F46D}',                // Women holding hands
  '\u{1F468}\u200D\u2764\u200D\u{1F468}',           // Couple with heart: man, man
  '\u{1F469}\u200D\u2764\u200D\u{1F469}',           // Couple with heart: woman, woman
  '\u{1F468}\u200D\u2764\u200D\u{1F48B}\u200D\u{1F468}', // Kiss: man, man
  '\u{1F469}\u200D\u2764\u200D\u{1F48B}\u200D\u{1F469}', // Kiss: woman, woman
  '\u{1F468}\u200D\u{1F468}\u200D\u{1F466}',        // Family: man, man, boy
  '\u{1F468}\u200D\u{1F468}\u200D\u{1F467}',        // Family: man, man, girl
  '\u{1F468}\u200D\u{1F468}\u200D\u{1F467}\u200D\u{1F466}', // Family: man, man, girl, boy
  '\u{1F468}\u200D\u{1F468}\u200D\u{1F466}\u200D\u{1F466}', // Family: man, man, boy, boy
  '\u{1F468}\u200D\u{1F468}\u200D\u{1F467}\u200D\u{1F467}', // Family: man, man, girl, girl
  '\u{1F469}\u200D\u{1F469}\u200D\u{1F466}',        // Family: woman, woman, boy
  '\u{1F469}\u200D\u{1F469}\u200D\u{1F467}',        // Family: woman, woman, girl
  '\u{1F469}\u200D\u{1F469}\u200D\u{1F467}\u200D\u{1F466}', // Family: woman, woman, girl, boy
  '\u{1F469}\u200D\u{1F469}\u200D\u{1F466}\u200D\u{1F466}', // Family: woman, woman, boy, boy
  '\u{1F469}\u200D\u{1F469}\u200D\u{1F467}\u200D\u{1F467}', // Family: woman, woman, girl, girl
  '\u{1FAC3}',          // Pregnant man
  '\u{1FAC4}',          // Pregnant person
  '\u{1F935}\u200D\u2640', // Woman in tuxedo
  '\u{1F470}\u200D\u2642', // Man with veil
]);

const BLOCKED_CONTAINS: readonly string[] = [
  '\u{1F1EE}\u{1F1F1}',
  '\u26A7',
  '\u2721',
  '\u{1F52F}',
  '\u{1F54E}',
  '\u{1F54D}',
  '\u{1F308}',
];

const BLOCKED_TAG_RE = /\b(israel|flag-il|rainbow-flag|rainbow_flag|transgender|pride|lgbt|lgbtq|star_of_david|star-of-david|menorah|synagogue|six_pointed_star)\b/i;

export function isBlockedEmoji(value: string): boolean {
  if (!value) return false;
  const normalized = normalizeEmojiKey(value);
  if (!normalized) return false;
  if (BLOCKED_NORMALIZED.has(normalized)) return true;
  for (const token of BLOCKED_CONTAINS) {
    if (normalized.includes(token)) return true;
  }
  return false;
}

export function isBlockedEmojiEntry(entry: { emoji: string; label?: string; tags?: readonly string[] }): boolean {
  if (isBlockedEmoji(entry.emoji)) return true;
  if (entry.label && BLOCKED_TAG_RE.test(entry.label)) return true;
  if (entry.tags?.some((tag) => BLOCKED_TAG_RE.test(tag))) return true;
  return false;
}

export function filterAllowedEmojis(list: readonly string[]): string[] {
  return list.filter((item) => !isBlockedEmoji(item));
}

export function sanitizeIconValue(value: string): string {
  return isBlockedEmoji(value) ? '' : value;
}

export const BLOCKED_EMOJI_KEYS: readonly string[] = Array.from(BLOCKED_NORMALIZED);
