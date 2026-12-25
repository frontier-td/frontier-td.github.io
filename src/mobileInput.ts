/** Small pure gesture helpers shared by the battlefield session and unit tests. */

export interface CellLike {
  x: number;
  y: number;
}

export interface Footprint {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** True when a world-space point touches a footprint (expanded slightly so a fingertip can grab a 1×1 ghost). */
export function pointHitsFootprint(worldX: number, worldY: number, fp: Footprint, padding = 0.55): boolean {
  return worldX >= fp.x - padding && worldX <= fp.x + fp.w + padding && worldY >= fp.y - padding && worldY <= fp.y + fp.h + padding;
}

/** Cell that a drag/drop at a world position refers to. */
export function ghostCellFromWorld(worldX: number, worldY: number): CellLike {
  return { x: Math.floor(worldX), y: Math.floor(worldY) };
}

/**
 * Decides whether releasing a dragged sheet should dismiss it.
 * `dy` is downward travel in CSS pixels, `elapsedMs` the gesture duration.
 */
export function shouldDismissSheet(dy: number, elapsedMs: number, minDistance = 84, minVelocity = 0.55): boolean {
  if (dy <= 0 || !Number.isFinite(dy)) return false;
  if (dy >= minDistance) return true;
  // A quick flick that travels at least 24px also dismisses.
  return dy >= 24 && dy / Math.max(1, elapsedMs) >= minVelocity;
}
