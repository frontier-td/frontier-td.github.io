import { describe, expect, it } from 'vitest';
import { draggedGhostCell, ghostCellFromWorld, isTouchLikePointer, pointHitsFootprint, shouldDismissSheet } from './engine/input/mobileInput';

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
    // Diagonally adjacent cell centre is 0.707 cells from the corner → a tap (not a ghost grab) with 0.6 padding.
    const tower = { x: 2, y: 1, w: 1, h: 1 };
    expect(pointHitsFootprint(1.5, 2.5, tower, 0.6)).toBe(false);
    expect(pointHitsFootprint(2.5, 1.5, tower, 0.6)).toBe(true);
    expect(pointHitsFootprint(3.5, 1.5, tower, 0.6)).toBe(true); // orthogonally adjacent is still a generous grab zone
  });

  it('converts world positions to grid cells including negative coordinates', () => {
    expect(ghostCellFromWorld(4.99, 1.01)).toEqual({ x: 4, y: 1 });
    expect(ghostCellFromWorld(-0.01, -3.2)).toEqual({ x: -1, y: -4 });
    expect(ghostCellFromWorld(0, 0)).toEqual({ x: 0, y: 0 });
  });

  it('routes every touch/pen pointer through move-then-confirm and only mouse through click-to-place', () => {
    expect(isTouchLikePointer('touch')).toBe(true);
    expect(isTouchLikePointer('pen')).toBe(true);
    expect(isTouchLikePointer('')).toBe(true);
    expect(isTouchLikePointer('mouse')).toBe(false);
  });

  it('keeps the grabbed offset while dragging a tower ghost or a centered 4×3 Airbase ghost', () => {
    // 1×1 tower: grabbed 0.4 right / 0.6 down from its top-left corner, dragged to pointer (5.2, 3.3).
    expect(draggedGhostCell(5.2, 3.3, 0.4, 0.6, 1, 1, false)).toEqual({ x: 4, y: 2 });
    // 4×3 Airbase: grabbed at (1.5, 2.5) from top-left, pointer at (13.2, 10.4) → footprint top-left (11.7, 7.9),
    // centered anchor cell becomes floor(11.7 + 2), floor(7.9 + 1.5).
    expect(draggedGhostCell(13.2, 10.4, 1.5, 2.5, 4, 3, true)).toEqual({ x: 13, y: 9 });
    // Zero offset falls back to the plain cell under the pointer.
    expect(draggedGhostCell(-0.2, 4.9, 0, 0, 1, 1, false)).toEqual({ x: -1, y: 4 });
    // Centre-grabbed ghost dragged to exact cell centres never slips into the neighbouring cell on float noise.
    expect(draggedGhostCell(3.5, 0.5, 0.5, 0.5, 1, 1, false)).toEqual({ x: 3, y: 0 });
    expect(draggedGhostCell(1.4999999, 3.5000001, 0.5, 0.5, 1, 1, false)).toEqual({ x: 1, y: 3 });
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
