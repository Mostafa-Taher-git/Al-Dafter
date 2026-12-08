import { BlockNoteSchema, defaultBlockSpecs, defaultInlineContentSpecs } from '@blocknote/core';
import type { BlockNoteEditor } from '@blocknote/core';
import {
  bookmarkSpec, breadcrumbSpec, calloutSpec, columnListSpec, embedSpec, equationSpec,
  inlinePageSpec, syncedBlockSpec, tocSpec, toggleSpec,
} from './blocks.js';
import { mentionSpec, pageLinkSpec } from './inline-content.js';
import { whiteboardSpec } from './WhiteboardBlock.js';

/**
 * AL-Dafter's clean-slate BlockNote schema.
 *
 * The standard BlockNote blocks keep their native behaviour, and the AL-Dafter
 * blocks are native BlockNote blocks too (no legacy contenteditable adapters):
 * whiteboard, callout, toggle, equation, bookmark, embed, table of contents,
 * synced block, inline page, breadcrumb and a multi-column layout.
 */
export const alDafterSchema = BlockNoteSchema.create({
  blockSpecs: {
    ...defaultBlockSpecs,
    whiteboard: whiteboardSpec,
    callout: calloutSpec,
    toggle: toggleSpec,
    equation: equationSpec,
    bookmark: bookmarkSpec,
    embed: embedSpec,
    toc: tocSpec,
    syncedBlock: syncedBlockSpec,
    inlinePage: inlinePageSpec,
    breadcrumb: breadcrumbSpec,
    columnList: columnListSpec,
  },
  inlineContentSpecs: {
    ...defaultInlineContentSpecs,
    mention: mentionSpec,
    pageLink: pageLinkSpec,
  },
});

export type AlDafterSchema = typeof alDafterSchema;
export type AlDafterEditor = BlockNoteEditor<
  AlDafterSchema['blockSchema'],
  AlDafterSchema['inlineContentSchema'],
  AlDafterSchema['styleSchema']
>;
export type AlDafterBlock = AlDafterEditor['document'][number];
export type AlDafterPartialBlock = Parameters<AlDafterEditor['insertBlocks']>[0][number];
