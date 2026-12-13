/**
 * Shared block transform options for the mobile action sheet and the desktop
 * drag-handle menu. BlockNote accepts these partial blocks in `updateBlock`.
 */
export const BLOCK_COLORS = ['default', 'gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'] as const;

export const BLOCK_TURN_INTO: Array<{ label: string; block: Record<string, unknown> }> = [
  { label: 'Text', block: { type: 'paragraph' } },
  { label: 'Heading 1', block: { type: 'heading', props: { level: 1 } } },
  { label: 'Heading 2', block: { type: 'heading', props: { level: 2 } } },
  { label: 'Heading 3', block: { type: 'heading', props: { level: 3 } } },
  { label: 'Bulleted list', block: { type: 'bulletListItem' } },
  { label: 'Numbered list', block: { type: 'numberedListItem' } },
  { label: 'To-do list', block: { type: 'checkListItem' } },
  { label: 'Toggle list', block: { type: 'toggle' } },
  { label: 'Quote', block: { type: 'quote' } },
  { label: 'Code', block: { type: 'codeBlock' } },
  { label: 'Callout', block: { type: 'callout' } },
  { label: 'Block equation', block: { type: 'equation' } },
  { label: 'Toggle heading 1', block: { type: 'toggle', props: { headingLevel: 1 } } },
  { label: 'Toggle heading 2', block: { type: 'toggle', props: { headingLevel: 2 } } },
];
