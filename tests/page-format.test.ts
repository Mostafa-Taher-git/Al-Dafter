import { describe, expect, it } from 'vitest';
import { markdownToBlocks } from '../src/renderer/page-format.js';

describe('Markdown import safety', () => {
  it('rejects oversized imports instead of silently truncating blocks', () => {
    const markdown = Array.from({ length: 501 }, (_, index) => `Paragraph ${index + 1}`).join('\n\n');
    expect(() => markdownToBlocks(markdown)).toThrow(/limited to 500 blocks/);
  });
});
