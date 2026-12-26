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

/** Touch and pen always use the move-then-confirm placement flow; only mouse uses hover + click. */
export function isTouchLikePointer(pointerType: string): boolean {
  return pointerType !== 'mouse';
}

/** True when a world-space point touches a footprint (expanded slightly so a fingertip can grab a 1×1 ghost). */
export function pointHitsFootprint(worldX: number, worldY: number, fp: Footprint, padding = 0.55): boolean {
  // Circular distance to the footprint rectangle: corners of adjacent diagonal cells do not count as touching.
  const nx = Math.max(fp.x, Math.min(worldX, fp.x + fp.w));
  const ny = Math.max(fp.y, Math.min(worldY, fp.y + fp.h));
  return Math.hypot(worldX - nx, worldY - ny) <= padding;
}

/** Cell that a drag/drop at a world position refers to. */
export function ghostCellFromWorld(worldX: number, worldY: number): CellLike {
  return { x: Math.floor(worldX), y: Math.floor(worldY) };
}

/**
 * Computes the placement cell while dragging a ghost, preserving the grabbed offset so the structure
 * stays under the finger. `centered` footprints (Airbase 4×3) are anchored around the cell instead of top-left.
 */
export function draggedGhostCell(
  pointerX: number,
  pointerY: number,
  grabOffsetX: number,
  grabOffsetY: number,
  footprintW: number,
  footprintH: number,
  centered: boolean,
): CellLike {
  // Small epsilon avoids float noise (e.g. 2.9999999) dropping a ghost into the neighbouring cell.
  const eps = 1e-4;
  const left = pointerX - grabOffsetX;
  const top = pointerY - grabOffsetY;
  if (centered) {
    return { x: Math.floor(left + footprintW / 2 + eps), y: Math.floor(top + footprintH / 2 + eps) };
  }
  return { x: Math.floor(left + eps), y: Math.floor(top + eps) };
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
