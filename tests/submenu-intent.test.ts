import { describe, expect, it } from 'vitest';
import { isMovingTowardRect } from '../src/renderer/components/submenu-intent.js';

describe('isMovingTowardRect safe-triangle hover intent', () => {
  const rightFlyout = { left: 320, right: 540, top: 200, bottom: 520 };
  const leftFlyout = { left: 20, right: 240, top: 200, bottom: 520 };

  it('returns false when moving straight down onto a sibling menu item', () => {
    expect(isMovingTowardRect({ x: 200, y: 215 }, { x: 200, y: 260 }, rightFlyout)).toBe(false);
    expect(isMovingTowardRect({ x: 200, y: 215 }, { x: 200, y: 450 }, rightFlyout)).toBe(false);
  });

  it('returns false when moving away horizontally from the flyout', () => {
    expect(isMovingTowardRect({ x: 200, y: 215 }, { x: 160, y: 250 }, rightFlyout)).toBe(false);
    expect(isMovingTowardRect({ x: 300, y: 215 }, { x: 340, y: 250 }, leftFlyout)).toBe(false);
  });

  it('returns true when moving diagonally toward a right-side flyout across sibling rows', () => {
    expect(isMovingTowardRect({ x: 200, y: 215 }, { x: 250, y: 270 }, rightFlyout)).toBe(true);
    expect(isMovingTowardRect({ x: 200, y: 215 }, { x: 295, y: 400 }, rightFlyout)).toBe(true);
  });

  it('returns false when moving steeply down past the bottom of a short flyout', () => {
    const shortAlignFlyout = { left: 320, right: 450, top: 300, bottom: 390 };
    expect(isMovingTowardRect({ x: 200, y: 310 }, { x: 220, y: 460 }, shortAlignFlyout)).toBe(false);
  });

  it('supports RTL / flipped left-side flyouts', () => {
    expect(isMovingTowardRect({ x: 300, y: 215 }, { x: 265, y: 310 }, leftFlyout)).toBe(true);
    expect(isMovingTowardRect({ x: 300, y: 215 }, { x: 300, y: 310 }, leftFlyout)).toBe(false);
  });

  it('returns true when pointer is already inside the flyout', () => {
    expect(isMovingTowardRect({ x: 330, y: 250 }, { x: 350, y: 300 }, rightFlyout)).toBe(true);
  });
});
