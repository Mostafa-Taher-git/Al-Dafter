import { describe, expect, it } from 'vitest';
import { htmlToPlainText, markdownToHtml, normalizeSearch, sanitizeContent } from '../src/shared/content.js';

describe('content helpers', () => {
  it('sanitizes untrusted HTML and preserves safe formatting', () => {
    const clean = sanitizeContent('<p><strong>سلام</strong></p><script>alert(1)</script><a href="javascript:bad()">x</a>');
    expect(clean).toContain('<strong>سلام</strong>');
    expect(sanitizeContent('<strike>done</strike>')).toContain('<strike>done</strike>');
    expect(clean).not.toContain('script');
    expect(clean).not.toContain('javascript:');
  });

  it('preserves canonical mention tokens and safe KaTeX markup', () => {
    const clean = sanitizeContent('<p><a class="notion-page-mention-token" data-page-id="page-1" href="#page=page-1">Home</a><span class="inline-equation" data-equation="x^2" style="vertical-align: -0.25em"><math><msup><mi>x</mi><mn>2</mn></msup></math></span></p>');
    expect(clean).toContain('data-page-id="page-1"');
    expect(clean).toContain('data-equation="x^2"');
    expect(clean).toContain('vertical-align:-0.25em');
    expect(clean).toContain('<math>');
    expect(sanitizeContent('<span style="position:fixed;background-image:url(javascript:bad)">x</span>')).not.toContain('javascript');
  });

  it('converts Markdown and HTML to searchable plain text', () => {
    const html = markdownToHtml('# عنوان\n\n**نص**');
    expect(html).toContain('<h1>');
    expect(htmlToPlainText(html)).toContain('عنوان');
    expect(htmlToPlainText(html)).toContain('نص');
  });

  it('normalizes Arabic variants and diacritics', () => {
    expect(normalizeSearch('أَلْف')).toBe(normalizeSearch('الف'));
    expect(normalizeSearch('مَرَاجَعَة')).toBe(normalizeSearch('مراجعه'));
  });
});
