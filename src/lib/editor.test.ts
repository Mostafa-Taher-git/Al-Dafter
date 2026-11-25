import { describe, expect, it } from 'vitest';
import { formatSelection, linkIsResolved } from './editor';

describe('hybrid editor formatting', () => {
  it('inserts H1 at the caret and preserves the rest of the document', () => {
    const result = formatSelection('body', '# ', '', 0, 0);
    expect(result.content).toBe('# body');
    expect(result.selectionStart).toBe(2);
    expect(result.selectionEnd).toBe(2);
  });

  it('wraps a selection for bold and keeps it selected', () => {
    const result = formatSelection('hello world', '**', '**', 6, 11);
    expect(result.content).toBe('hello **world**');
    expect(result.selectionStart).toBe(8);
    expect(result.selectionEnd).toBe(13);
  });

  it('inserts a checklist and a wiki link at the caret', () => {
    expect(formatSelection('', '- [ ] ', '', 0, 0).content).toBe('- [ ] ');
    expect(formatSelection('', '[[', ']]', 0, 0).content).toBe('[[]]');
  });

  it('resolves wiki links only against known objects', () => {
    expect(linkIsResolved('Maple', ['Maple', 'Journal'])).toBe(true);
    expect(linkIsResolved('Missing', ['Maple'])).toBe(false);
  });

  it('handles mixed Arabic and English content without corrupting it', () => {
    const source = 'ملاحظة عن Tauri 2';
    const result = formatSelection(source, '**', '**', 0, source.length);
    expect(result.content).toBe(`**${source}**`);
    expect(result.selectionEnd).toBe(2 + source.length);
  });
});
