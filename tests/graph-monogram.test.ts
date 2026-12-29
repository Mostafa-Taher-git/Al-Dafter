import { describe, expect, it } from 'vitest';
import { sectionMonogram } from '../src/renderer/components/GraphView.js';

describe('GraphView sectionMonogram', () => {
  it('returns first uppercase letter for single-word sections', () => {
    expect(sectionMonogram('Work')).toBe('W');
    expect(sectionMonogram('Crafting')).toBe('C');
    expect(sectionMonogram('projects')).toBe('P');
  });

  it('returns initials for 2 and 3 word sections, capped at 3 words', () => {
    expect(sectionMonogram('My Collections')).toBe('MC');
    expect(sectionMonogram('My Personal Project')).toBe('MPP');
    expect(sectionMonogram('My Very Long Section Name')).toBe('MVL');
    expect(sectionMonogram('work-life/balance_extra')).toBe('WLB');
  });

  it('handles Arabic multi-word sections cleanly (stripping definite article ال) and falls back when empty', () => {
    expect(sectionMonogram('مشاريع شخصية')).toBe('م\u2009ش');
    expect(sectionMonogram('مشاريع العمل اليومية')).toBe('م\u2009ع\u2009ي');
    expect(sectionMonogram('')).toBe('S');
    expect(sectionMonogram('---')).toBe('S');
  });
});
