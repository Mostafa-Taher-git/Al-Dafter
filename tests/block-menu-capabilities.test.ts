import { describe, expect, it } from 'vitest';
import {
  blockTypeDisplayLabel,
  classifyBlockFamily,
  getBlockMenuCapabilities,
} from '../src/renderer/components/editor/block-menu-capabilities.js';

describe('per-block-family menu capabilities', () => {
  it('gives text/heading/list blocks Turn into, Color, and Delete (never Move to Trash)', () => {
    const caps = getBlockMenuCapabilities({ type: 'heading', props: { level: 2 } });
    expect(caps.family).toBe('text');
    expect(caps.typeLabel).toBe('Heading 2');
    expect(caps.canTurnInto).toBe(true);
    expect(caps.canColor).toBe(true);
    expect(caps.canTextColor).toBe(true);
    expect(caps.destructiveKind).toBe('delete');
  });

  it('gives EX Table blocks Rename + Delete only (no Turn into, no Color)', () => {
    const caps = getBlockMenuCapabilities({ type: 'textTable', props: {} });
    expect(caps.family).toBe('exTable');
    expect(caps.typeLabel).toBe('EX Table');
    expect(caps.canRenameExTable).toBe(true);
    expect(caps.canTurnInto).toBe(false);
    expect(caps.canColor).toBe(false);
    expect(caps.destructiveKind).toBe('delete');
  });

  it('gives inline Page blocks linked-page controls and Move to Trash (recoverable)', () => {
    const caps = getBlockMenuCapabilities({ type: 'inlinePage', props: { pageId: 'p-1' } }, [], true);
    expect(caps.family).toBe('page');
    expect(caps.canManageLinkedPage).toBe(true);
    expect(caps.canTurnInto).toBe(false);
    expect(caps.canColor).toBe(false);
    expect(caps.destructiveKind).toBe('trash');
  });

  it('gives visual media background-only color + align/fullscreen, never Turn into or text color', () => {
    const caps = getBlockMenuCapabilities({ type: 'image', props: { url: 'asset:1' } });
    expect(caps.family).toBe('visualMedia');
    expect(caps.canTurnInto).toBe(false);
    expect(caps.canColor).toBe(true);
    expect(caps.canTextColor).toBe(false);
    expect(caps.canAlignMedia).toBe(true);
    expect(caps.canFullScreenMedia).toBe(true);
    expect(caps.canDownloadFile).toBe(false);
    expect(caps.destructiveKind).toBe('delete');
  });

  it('restricts non-convertible structural blocks (whiteboard, table, divider, embed, equation)', () => {
    for (const type of ['whiteboard', 'table', 'divider', 'embed', 'equation', 'bookmark', 'htmlEmbed', 'mermaid', 'tabs']) {
      const caps = getBlockMenuCapabilities({ type, props: {} });
      expect(caps.canTurnInto, type).toBe(false);
      expect(caps.canColor, type).toBe(false);
      expect(caps.destructiveKind, type).toBe('delete');
    }
    expect(classifyBlockFamily('codeBlock')).toBe('code');
    expect(blockTypeDisplayLabel({ type: 'textTable', props: {} })).toBe('EX Table');
  });

  it('disables single-block actions on heterogeneous multi-block selections', () => {
    const multi = [
      { type: 'paragraph', props: {} },
      { type: 'textTable', props: {} },
    ];
    const caps = getBlockMenuCapabilities(multi[0]!, multi);
    expect(caps.isMulti).toBe(true);
    expect(caps.typeLabel).toBe('2 blocks');
    expect(caps.canTurnInto).toBe(false);
    expect(caps.canColor).toBe(false);
    expect(caps.canRenameExTable).toBe(false);
    expect(caps.destructiveKind).toBe('delete');
  });
});
