import { describe, expect, it } from 'vitest';
import { galleryPreviewLines, galleryPreviewText, htmlToPreviewText } from '../src/renderer/components/database/gallery-preview.js';

describe('gallery card content preview', () => {
  it('extracts plain text from sanitized block HTML', () => {
    expect(htmlToPreviewText('<p>Hello&nbsp;<strong>world</strong></p>')).toBe('Hello world');
    expect(htmlToPreviewText('<p>line one</p><p>line two</p>')).toBe('line one line two');
    expect(htmlToPreviewText('<p>&lt;tag&gt; &amp; &quot;quotes&quot;</p>')).toBe('<tag> & "quotes"');
    expect(htmlToPreviewText('')).toBe('');
  });

  it('renders the first meaningful blocks with list decoration and skips media', () => {
    const lines = galleryPreviewLines([
      { kind: 'heading1', content: '<p>Chapter</p>' },
      { kind: 'paragraph', content: '<p>Intro text</p>' },
      { kind: 'image', content: '<img src="x" />' },
      { kind: 'checklist', content: '<p>Task</p>' },
      { kind: 'bulleted', content: '<p>Point</p>' },
      { kind: 'paragraph', content: '' },
    ]);
    expect(lines).toEqual([
      { kind: 'heading1', text: 'Chapter' },
      { kind: 'paragraph', text: 'Intro text' },
      { kind: 'checklist', text: '☐ Task' },
      { kind: 'bulleted', text: '• Point' },
    ]);
  });

  it('caps the preview so a card never overflows', () => {
    const blocks = Array.from({ length: 20 }, (_, index) => ({ kind: 'paragraph', content: `<p>Line ${index}</p>` }));
    expect(galleryPreviewLines(blocks, 5)).toHaveLength(5);
    expect(galleryPreviewText(blocks, 3)).toBe('Line 0\nLine 1\nLine 2');
  });
});
