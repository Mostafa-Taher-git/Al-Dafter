/**
 * Pure Unicode BiDi direction detection for mixed Arabic + English documents.
 *
 * Follows UAX #9 (first strong directional character P2/P3), skipping neutral
 * characters (whitespace, numbers, punctuation, emojis, markdown markers) so
 * every block and list item naturally resolves to RTL or LTR — matching
 * Obsidian's mixed-script writing experience and adding explicit overrides.
 */

export type TextDirection = 'auto' | 'ltr' | 'rtl';
export type ResolvedDirection = 'ltr' | 'rtl';

// Strong RTL scripts: Arabic, Arabic Supplement, Arabic Extended-A/B,
// Arabic Presentation Forms A/B, Syriac, Thaana, NKo, Hebrew.
const STRONG_RTL_RE = /[\u0590-\u05FF\u0600-\u06FF\u0700-\u074F\u0750-\u077F\u0780-\u07BF\u07C0-\u07FF\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

// Strong LTR scripts: Latin, Greek, Cyrillic, Armenian, Georgian, Devanagari, CJK, Hangul, Kana.
const STRONG_LTR_RE = /[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u052F\u10A0-\u10FF\u1E00-\u1EFF\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]/;

// Arabic script specifically (used for Arabic typography tuning such as line-height).
const ARABIC_SCRIPT_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

// Leading invisible/neutral characters or markdown markers that should never determine direction.
const IGNORED_PREFIX_RE = /^[\s\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]+/;

/**
 * Detect the strong base direction of a text string using the first strong
 * directional character (UAX #9 P2/P3). Returns `null` when the text is empty
 * or contains only neutral characters (numbers, emojis, punctuation).
 */
export function detectTextDirection(text: string): ResolvedDirection | null {
  if (!text) return null;
  const cleaned = text.replace(IGNORED_PREFIX_RE, '');
  if (!cleaned) return null;
  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i]!;
    if (STRONG_RTL_RE.test(ch)) return 'rtl';
    if (STRONG_LTR_RE.test(ch)) return 'ltr';
  }
  return null;
}

/**
 * Resolve a block's effective visual direction given an optional explicit
 * override (`'ltr' | 'rtl'`), its live text content, and the fallback
 * container/UI direction.
 */
export function resolveBlockDirection(
  text: string,
  explicit: TextDirection | undefined,
  fallback: ResolvedDirection = 'ltr',
): ResolvedDirection {
  if (explicit === 'rtl' || explicit === 'ltr') return explicit;
  return detectTextDirection(text) ?? fallback;
}

/** Returns true when the text contains any Arabic script characters. */
export function hasArabicScript(text: string): boolean {
  return Boolean(text) && ARABIC_SCRIPT_RE.test(text);
}

/** Block types that should always stay strictly LTR regardless of page/UI direction. */
export const ALWAYS_LTR_BLOCK_TYPES = new Set<string>([
  'codeBlock',
  'equation',
  'mermaid',
  'htmlEmbed',
]);

// Runtime registry of per-block explicit direction overrides (kept outside
// ProseMirror's DOM so ProseMirror's DOMObserver never strips custom attributes).
const explicitDirectionRegistry = new Map<string, TextDirection>();

export function getBlockDirectionMode(blockId: string): TextDirection {
  return explicitDirectionRegistry.get(blockId) ?? 'auto';
}

export function setBlockDirectionRegistry(entries: ReadonlyMap<string, TextDirection>): void {
  explicitDirectionRegistry.clear();
  for (const [id, dir] of entries) {
    if (dir === 'ltr' || dir === 'rtl') explicitDirectionRegistry.set(id, dir);
  }
}
