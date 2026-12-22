import { describe, expect, it } from 'vitest';
import { computeImeMetrics } from '../src/renderer/viewport.js';

describe('IME viewport metrics', () => {
  it('reports the keyboard inset when only the visual viewport shrinks (iOS / non-adjustResize)', () => {
    const metrics = computeImeMetrics(844, 460, 0);
    expect(metrics.keyboardInset).toBe(384);
    expect(metrics.keyboardHeight).toBe(384);
    expect(metrics.visibleHeight).toBe(460);
    expect(metrics.keyboardOpen).toBe(true);
  });

  it('is closed when both viewports match', () => {
    expect(computeImeMetrics(844, 844, 0)).toEqual({
      keyboardInset: 0,
      keyboardHeight: 0,
      visibleHeight: 844,
      visibleTop: 0,
      keyboardOpen: false,
    });
  });

  it('accounts for a scrolled visual viewport offset', () => {
    expect(computeImeMetrics(844, 380, 20).keyboardInset).toBe(444);
  });

  it('clamps impossible and non-finite values', () => {
    expect(computeImeMetrics(0, 0, 0).keyboardInset).toBe(0);
    expect(computeImeMetrics(400, 900, 0).visibleHeight).toBe(400);
    expect(computeImeMetrics(Number.NaN, 300, Number.NaN)).toMatchObject({ visibleHeight: 300, visibleTop: 0 });
    expect(computeImeMetrics(800, 600, 0, 100).keyboardOpen).toBe(true);
    expect(computeImeMetrics(800, 720, 0, 100).keyboardOpen).toBe(false);
  });

  it('NEVER double-subtracts Android adjustResize: keeps keyboardInset=0 while reporting keyboardOpen=true', () => {
    const metrics = computeImeMetrics(460, 460, 0, 120, 844);
    expect(metrics.visibleHeight).toBe(460);
    expect(metrics.keyboardInset).toBe(0);
    expect(metrics.keyboardHeight).toBe(384);
    expect(metrics.keyboardOpen).toBe(true);
  });

  it('honors Android native IME bridge even before baseline height stabilizes', () => {
    const metrics = computeImeMetrics(504, 504, 0, 120, 504, { open: true, height: 340 });
    expect(metrics.keyboardInset).toBe(0);
    expect(metrics.keyboardHeight).toBe(340);
    expect(metrics.keyboardOpen).toBe(true);
  });
});
