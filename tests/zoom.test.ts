import { describe, expect, it } from 'vitest';
import { ZOOM_MAX, ZOOM_MIN, clampZoom, zoomPercent } from '../src/renderer/zoom.js';

describe('app zoom', () => {
  it('clamps to Notion/Obsidian bounds 60%–200%', () => {
    expect(clampZoom(0.2)).toBe(ZOOM_MIN);
    expect(clampZoom(0.6)).toBe(0.6);
    expect(clampZoom(1)).toBe(1);
    expect(clampZoom(1.25)).toBe(1.3);
    expect(clampZoom(9)).toBe(ZOOM_MAX);
  });

  it('rounds to exact 10% steps so repeated zooming never drifts', () => {
    let factor = 1;
    for (let index = 0; index < 7; index += 1) factor = clampZoom(factor + 0.1);
    expect(factor).toBe(1.7);
    for (let index = 0; index < 20; index += 1) factor = clampZoom(factor - 0.1);
    expect(factor).toBe(0.6);
  });

  it('formats the temporary indicator pill', () => {
    expect(zoomPercent(1)).toBe('100%');
    expect(zoomPercent(1.1)).toBe('110%');
    expect(zoomPercent(0.6)).toBe('60%');
  });
});
