import { describe, expect, it } from 'vitest';
import { ghostCellFromWorld, pointHitsFootprint, shouldDismissSheet } from './mobileInput';

describe('mobile drag gesture helpers', () => {
  it('detects touches on the ghost tower footprint plus a fingertip padding', () => {
    const ghost = { x: 3, y: 2, w: 1, h: 1 };
    expect(pointHitsFootprint(3.5, 2.5, ghost)).toBe(true); // dead centre
    expect(pointHitsFootprint(4.0, 2.5, ghost)).toBe(true); // right edge
    expect(pointHitsFootprint(4.4, 2.5, ghost)).toBe(true); // within 0.55 padding
    expect(pointHitsFootprint(4.7, 2.5, ghost)).toBe(false); // outside padding → pans the camera
    expect(pointHitsFootprint(2.2, 2.5, ghost)).toBe(false);
    // Larger footprints (Airbase 4×3) use the same test.
    const airbase = { x: 2, y: 1, w: 4, h: 3 };
    expect(pointHitsFootprint(5.5, 3.5, airbase)).toBe(true);
    expect(pointHitsFootprint(6.8, 3.5, airbase)).toBe(false);
  });

  it('ignores events outside the current ghost and supports custom padding', () => {
    const ghost = { x: 0, y: 0, w: 1, h: 1 };
    expect(pointHitsFootprint(2, 0.5, ghost)).toBe(false);
    expect(pointHitsFootprint(1.8, 0.5, ghost, 0.85)).toBe(true);
    expect(pointHitsFootprint(-0.6, -0.6, ghost)).toBe(false);
  });

  it('converts world positions to grid cells including negative coordinates', () => {
    expect(ghostCellFromWorld(4.99, 1.01)).toEqual({ x: 4, y: 1 });
    expect(ghostCellFromWorld(-0.01, -3.2)).toEqual({ x: -1, y: -4 });
    expect(ghostCellFromWorld(0, 0)).toEqual({ x: 0, y: 0 });
  });

  it('dismisses a sheet on a long drag or a quick flick, but springs back on small slow drags', () => {
    // Long drag: always dismisses.
    expect(shouldDismissSheet(90, 900)).toBe(true);
    expect(shouldDismissSheet(84, 2000)).toBe(true);
    // Quick flick: 30px in 40ms (0.75 px/ms) dismisses.
    expect(shouldDismissSheet(30, 40)).toBe(true);
    // Short or slow drags spring back.
    expect(shouldDismissSheet(40, 400)).toBe(false); // 0.1 px/ms, short
    expect(shouldDismissSheet(80, 100)).toBe(true);
    expect(shouldDismissSheet(10, 16)).toBe(false); // too small even when fast
    expect(shouldDismissSheet(60, 130)).toBe(false); // 0.46 px/ms, under distance threshold
    // Upward drags or bad timings never dismiss.
    expect(shouldDismissSheet(-120, 100)).toBe(false);
    expect(shouldDismissSheet(0, 100)).toBe(false);
    expect(shouldDismissSheet(Number.NaN, 100)).toBe(false);
  });
});
