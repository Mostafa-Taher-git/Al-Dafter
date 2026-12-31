/**
 * Explicit per-block-family menu capability matrix for AL-Dafter's block grip menu.
 *
 * Keeps menu behavior logical and auditable: every block type declares its exact
 * supported actions instead of leaking invalid actions (such as "Turn into" on
 * EX Table / Whiteboard / Image / Database blocks) or wrong Trash-vs-Delete wording.
 */

export type BlockMenuFamily =
  | 'text'
  | 'callout'
  | 'code'
  | 'page'
  | 'exTable'
  | 'simpleTable'
  | 'whiteboard'
  | 'equation'
  | 'visualMedia'
  | 'audio'
  | 'file'
  | 'embed'
  | 'bookmark'
  | 'codePreview'
  | 'synced'
  | 'structural';

export interface BlockLike {
  type: string;
  props: Record<string, unknown>;
}

export interface BlockMenuCapabilities {
  family: BlockMenuFamily;
  typeLabel: string;
  isMulti: boolean;
  canTurnInto: boolean;
  canColor: boolean;
  canTextColor: boolean;
  canCopyCode: boolean;
  canEditEquation: boolean;
  canRenameExTable: boolean;
  canToggleSourcePreview: boolean;
  canEditCalloutIcon: boolean;
  canManageLinkedPage: boolean;
  canReplaceMedia: boolean;
  canCopyImage: boolean;
  canDownloadFile: boolean;
  canDownloadMedia: boolean;
  canEditMediaCaption: boolean;
  canRenameFile: boolean;
  canAlignMedia: boolean;
  canFullScreenMedia: boolean;
  canEmbedActions: boolean;
  canBookmarkActions: boolean;
  listKind: 'bulleted' | 'numbered' | null;
  /** 'trash' ONLY when the action actually moves an item to Trash (recoverable); otherwise 'delete'. */
  destructiveKind: 'trash' | 'delete';
}

const TEXT_TYPES = new Set([
  'paragraph',
  'heading',
  'bulletListItem',
  'numberedListItem',
  'checkListItem',
  'toggle',
  'quote',
]);

export function classifyBlockFamily(type: string): BlockMenuFamily {
  if (TEXT_TYPES.has(type)) return 'text';
  if (type === 'callout') return 'callout';
  if (type === 'codeBlock') return 'code';
  if (type === 'inlinePage') return 'page';
  if (type === 'textTable') return 'exTable';
  if (type === 'table') return 'simpleTable';
  if (type === 'whiteboard') return 'whiteboard';
  if (type === 'equation') return 'equation';
  if (type === 'image' || type === 'video') return 'visualMedia';
  if (type === 'audio') return 'audio';
  if (type === 'file') return 'file';
  if (type === 'embed') return 'embed';
  if (type === 'bookmark') return 'bookmark';
  if (type === 'htmlEmbed' || type === 'mermaid') return 'codePreview';
  if (type === 'syncedBlock') return 'synced';
  return 'structural';
}

export function blockTypeDisplayLabel(block: BlockLike): string {
  const labels: Record<string, string> = {
    paragraph: 'Text',
    bulletListItem: 'Bulleted list',
    numberedListItem: 'Numbered list',
    checkListItem: 'To-do list',
    quote: 'Quote',
    codeBlock: 'Code',
    table: 'Table',
    image: 'Image',
    video: 'Video',
    audio: 'Audio',
    file: 'File',
    divider: 'Divider',
    callout: 'Callout',
    equation: 'Block equation',
    whiteboard: 'Whiteboard',
    bookmark: 'Bookmark',
    embed: 'Embed',
    toc: 'Table of contents',
    inlinePage: 'Page',
    breadcrumb: 'Breadcrumb',
    syncedBlock: 'Synced block',
    columnList: 'Columns',
    textTable: 'EX Table',
    htmlEmbed: 'HTML',
    mermaid: 'Mermaid',
    tabs: 'Tabs',
  };
  if (block.type === 'heading') return `Heading ${Number(block.props.level ?? 1)}`;
  if (block.type === 'toggle') {
    const level = Number(block.props.headingLevel ?? 0);
    return level > 0 ? `Toggle heading ${level}` : 'Toggle';
  }
  return labels[block.type] ?? 'Block';
}

const CONVERTIBLE_FAMILIES = new Set<BlockMenuFamily>(['text', 'callout', 'code', 'synced']);
const FULL_COLOR_FAMILIES = new Set<BlockMenuFamily>(['text', 'callout', 'synced']);
const BG_ONLY_COLOR_FAMILIES = new Set<BlockMenuFamily>(['visualMedia', 'audio', 'file']);

export function getBlockMenuCapabilities(
  primaryBlock: BlockLike | null,
  multiBlocks: BlockLike[] = [],
  hasLinkedPage = false,
): BlockMenuCapabilities {
  const isMulti = multiBlocks.length > 1;
  const targets = isMulti ? multiBlocks : primaryBlock ? [primaryBlock] : [];
  const families = targets.map((b) => classifyBlockFamily(b.type));
  const primaryFamily: BlockMenuFamily = primaryBlock ? classifyBlockFamily(primaryBlock.type) : 'structural';
  const homogeneous = !isMulti || targets.every((b) => b.type === targets[0]!.type);

  const canTurnInto = targets.length > 0
    && homogeneous
    && families.every((f) => CONVERTIBLE_FAMILIES.has(f));

  const canColor = targets.length > 0
    && families.every((f) => FULL_COLOR_FAMILIES.has(f) || BG_ONLY_COLOR_FAMILIES.has(f));

  const canTextColor = canColor && families.every((f) => FULL_COLOR_FAMILIES.has(f));

  const single = !isMulti && primaryBlock !== null;
  const listKind: 'bulleted' | 'numbered' | null = homogeneous && primaryBlock
    ? primaryBlock.type === 'bulletListItem'
      ? 'bulleted'
      : primaryBlock.type === 'numberedListItem'
        ? 'numbered'
        : null
    : null;

  const canManageLinkedPage = single && primaryFamily === 'page' && hasLinkedPage;

  return {
    family: primaryFamily,
    typeLabel: isMulti ? `${targets.length} blocks` : primaryBlock ? blockTypeDisplayLabel(primaryBlock) : 'Block',
    isMulti,
    canTurnInto,
    canColor,
    canTextColor,
    canCopyCode: single && primaryFamily === 'code',
    canEditEquation: single && primaryFamily === 'equation',
    canRenameExTable: single && primaryFamily === 'exTable',
    canToggleSourcePreview: single && primaryFamily === 'codePreview',
    canEditCalloutIcon: single && primaryFamily === 'callout',
    canManageLinkedPage,
    canReplaceMedia: single && (primaryFamily === 'visualMedia' || primaryFamily === 'audio' || primaryFamily === 'file'),
    canCopyImage: single && primaryBlock?.type === 'image',
    canDownloadFile: single && primaryFamily === 'file',
    canDownloadMedia: single && (primaryFamily === 'visualMedia' || primaryFamily === 'audio'),
    canEditMediaCaption: single && (primaryFamily === 'visualMedia' || primaryFamily === 'audio' || primaryFamily === 'file'),
    canRenameFile: single && primaryFamily === 'file',
    canAlignMedia: single && primaryFamily === 'visualMedia',
    canFullScreenMedia: single && primaryFamily === 'visualMedia',
    canEmbedActions: single && primaryFamily === 'embed',
    canBookmarkActions: single && primaryFamily === 'bookmark',
    listKind,
    destructiveKind: canManageLinkedPage ? 'trash' : 'delete',
  };
}
