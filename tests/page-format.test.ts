import { describe, expect, it } from 'vitest';
import { markdownToBlocks } from '../src/renderer/page-format.js';

describe('Markdown import safety', () => {
  it('returns oversized imports completely instead of silently truncating blocks', () => {
    const markdown = Array.from({ length: 501 }, (_, index) => `Paragraph ${index + 1}`).join('\n\n');
    const blocks = markdownToBlocks(markdown);
    expect(blocks).toHaveLength(501);
    expect(blocks[0]?.content).toContain('Paragraph 1');
    expect(blocks[500]?.content).toContain('Paragraph 501');
  });
});
