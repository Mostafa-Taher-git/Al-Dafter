/**
 * Shared block transform options for the mobile action sheet and the desktop
 * drag-handle menu. BlockNote accepts these partial blocks in `updateBlock`.
 *
 * Page and 2 columns need dedicated flows (page creation, column wrapping)
 * and are handled by the desktop menu rather than this simple shared list.
 * Non-text targets like Divider are intentionally omitted because converting
 * a text block into a divider silently destroys its text.
 */
export const BLOCK_COLORS = ['default', 'gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'] as const;

export const BLOCK_TURN_INTO: Array<{ label: string; block: Record<string, unknown> }> = [
  { label: 'Text', block: { type: 'paragraph' } },
  { label: 'Heading 1', block: { type: 'heading', props: { level: 1 } } },
  { label: 'Heading 2', block: { type: 'heading', props: { level: 2 } } },
  { label: 'Heading 3', block: { type: 'heading', props: { level: 3 } } },
  { label: 'Heading 4', block: { type: 'heading', props: { level: 4 } } },
  { label: 'Bulleted list', block: { type: 'bulletListItem' } },
  { label: 'Numbered list', block: { type: 'numberedListItem' } },
  { label: 'To-do list', block: { type: 'checkListItem' } },
  { label: 'Toggle list', block: { type: 'toggle' } },
  { label: 'Code', block: { type: 'codeBlock' } },
  { label: 'Quote', block: { type: 'quote' } },
  { label: 'Callout', block: { type: 'callout' } },
  { label: 'Block equation', block: { type: 'equation' } },
  { label: 'Synced block', block: { type: 'syncedBlock' } },
  { label: 'Toggle heading 1', block: { type: 'toggle', props: { headingLevel: 1 } } },
  { label: 'Toggle heading 2', block: { type: 'toggle', props: { headingLevel: 2 } } },
  { label: 'Toggle heading 3', block: { type: 'toggle', props: { headingLevel: 3 } } },
  { label: 'Toggle heading 4', block: { type: 'toggle', props: { headingLevel: 4 } } },
];

/** True when a Turn-into entry matches the block's current type (for the ✓). */
export function isCurrentBlockType(block: { type: string; props: Record<string, unknown> }, entry: Record<string, unknown>): boolean {
  if (entry.type !== block.type) return false;
  const props = (entry.props ?? {}) as Record<string, unknown>;
  if (block.type === 'heading') return Number(block.props.level ?? 1) === Number(props.level ?? 1);
  if (block.type === 'toggle') return Number(block.props.headingLevel ?? 0) === Number(props.headingLevel ?? 0);
  return true;
}

/** Numbered-list label helpers (Notion: numbers at top level, letters, roman). */
export function toListLetters(value: number): string {
  let remaining = Math.max(1, Math.floor(value));
  let output = '';
  while (remaining > 0) {
    const remainder = (remaining - 1) % 26;
    output = String.fromCharCode(97 + remainder) + output;
    remaining = Math.floor((remaining - 1) / 26);
  }
  return output || 'a';
}

export function toListRoman(value: number): string {
  const remaining = Math.max(1, Math.floor(value));
  const pairs: Array<[number, string]> = [
    [1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'],
    [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i'],
  ];
  let left = remaining;
  let output = '';
  for (const [amount, glyph] of pairs) {
    while (left >= amount) { output += glyph; left -= amount; }
  }
  return output;
}
