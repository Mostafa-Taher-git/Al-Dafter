import { describe, expect, it } from 'vitest';
import { stripNotionUuid } from '../src/shared/notion-import-shared.js';

describe('Notion importer', () => {
  it('strips Notion 32-hex UUID suffixes from page and folder names', () => {
    expect(stripNotionUuid('My Page-1234567890abcdef1234567890abcdef')).toBe('My Page');
    expect(stripNotionUuid('صفحتي-abcdefabcdefabcdefabcdefabcdef01.md')).toBe('صفحتي');
    expect(stripNotionUuid('Plain Page')).toBe('Plain Page');
  });
});
