import { describe, expect, it } from 'vitest';
import { defaultPageLayout, normalizePageLayout } from '../src/shared/types.js';

describe('page layout', () => {
  it('keeps the Notion panel modules and section order', () => {
    const layout = normalizePageLayout({
      sections: ['heading', 'content', 'properties'],
      panelSections: ['discussions', 'properties'],
      structure: 'tabbed',
      inlineComments: true,
      propertyIcons: false,
      databaseTemplates: false,
    });
    expect(layout.sections).toEqual(['heading', 'content', 'properties']);
    expect(layout.panelSections).toEqual(['discussions', 'properties']);
    expect(layout.structure).toBe('tabbed');
    expect(layout.inlineComments).toBe(true);
    expect(layout.propertyIcons).toBe(false);
    expect(layout.databaseTemplates).toBe(false);
  });

  it('drops unknown or duplicated panel modules and falls back to defaults', () => {
    const layout = normalizePageLayout({
      sections: ['heading', 'nope', 'content'],
      panelSections: ['discussions', 'discussions', 'heading', 'content', 'bogus'],
    });
    expect(layout.sections).toEqual(['heading', 'content']);
    expect(layout.panelSections).toEqual(['discussions']);
    expect(layout.structure).toBe(defaultPageLayout().structure);
  });

  it('defaults to a simple page with no side-panel modules', () => {
    expect(normalizePageLayout(null)).toMatchObject({
      sections: ['heading', 'properties', 'discussions', 'content'],
      panelSections: [],
      structure: 'simple',
      inlineComments: true,
    });
  });
});
