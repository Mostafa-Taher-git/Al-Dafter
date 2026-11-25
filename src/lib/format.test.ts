import { describe, expect, it } from 'vitest';
import { displayTitle, typeLabel } from './format';

describe('format helpers', () => {
  it('falls back to Untitled for blank titles', () => {
    expect(displayTitle('   ', null)).toBe('Untitled');
    expect(displayTitle('', '')).toBe('Untitled');
  });

  it('prefers a non-blank placement alias', () => {
    expect(displayTitle('Original', 'Project copy')).toBe('Project copy');
    expect(displayTitle('Original', '   ')).toBe('Original');
    expect(displayTitle('Original', null)).toBe('Original');
  });

  it('turns type slugs into labels', () => {
    expect(typeLabel('note')).toBe('Note');
    expect(typeLabel('journal_entry')).toBe('Journal Entry');
    expect(typeLabel('')).toBe('');
  });
});
