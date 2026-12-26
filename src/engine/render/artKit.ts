// Shared canvas primitives for the procedural tower art modules.
// All coordinates are plain pixels; callers scale by the sprite size `s`.

export type Ctx = CanvasRenderingContext2D;
export type Fill = string | CanvasGradient;
export type Stop = [number, string];

export const TAU = Math.PI * 2;

export function poly(ctx: Ctx, pts: number[][], fill?: Fill, stroke?: string, lw = 2): void {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

export function rrPath(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export function fillRR(ctx: Ctx, x: number, y: number, w: number, h: number, r: number, fill: Fill, stroke?: string, lw = 2): void {
  rrPath(ctx, x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

export function circle(ctx: Ctx, x: number, y: number, r: number, fill?: Fill, stroke?: string, lw = 2): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

export function ellipse(
  ctx: Ctx,
  x: number,
  y: number,
  rx: number,
  ry: number,
  rot: number,
  fill?: Fill,
  stroke?: string,
  lw = 2,
): void {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, rot, 0, TAU);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

export function glowDot(ctx: Ctx, x: number, y: number, r: number, color: string, core = '#ffffff'): void {
  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = r * 2.4;
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, core);
  g.addColorStop(0.35, color);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
  ctx.restore();
}

export function lin(ctx: Ctx, x0: number, y0: number, x1: number, y1: number, stops: Stop[]): CanvasGradient {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  for (const [at, col] of stops) g.addColorStop(at, col);
  return g;
}

export function radial(
  ctx: Ctx,
  cx: number,
  cy: number,
  r: number,
  stops: Stop[],
  r0 = 0,
  fx = cx,
  fy = cy,
): CanvasGradient {
  const g = ctx.createRadialGradient(fx, fy, r0, cx, cy, r);
  for (const [at, col] of stops) g.addColorStop(at, col);
  return g;
}

/** Dark-outlined rounded armour plate with a soft top bevel highlight. */
export function steelBox(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: Fill,
  stroke = '#071018',
  lw = 3,
  bevel = true,
): void {
  fillRR(ctx, x, y, w, h, r, fill, stroke, lw);
  if (!bevel) return;
  ctx.save();
  rrPath(ctx, x + lw * 0.8, y + lw * 0.8, w - lw * 1.6, h - lw * 1.6, Math.max(0, r - lw * 0.5));
  ctx.clip();
  const hg = ctx.createLinearGradient(x, y, x, y + h * 0.5);
  hg.addColorStop(0, 'rgba(215,238,252,0.34)');
  hg.addColorStop(1, 'rgba(215,238,252,0)');
  ctx.fillStyle = hg;
  ctx.fillRect(x, y, w, h * 0.5);
  const sg = ctx.createLinearGradient(x, y + h * 0.5, x, y + h);
  sg.addColorStop(0, 'rgba(0,0,0,0)');
  sg.addColorStop(1, 'rgba(0,0,0,0.32)');
  ctx.fillStyle = sg;
  ctx.fillRect(x, y + h * 0.5, w, h * 0.5);
  ctx.restore();
}

export function rivet(ctx: Ctx, x: number, y: number, r: number, light = '#c3d5e3'): void {
  circle(ctx, x, y, r, '#0b141c');
  circle(ctx, x - r * 0.25, y - r * 0.25, r * 0.55, light);
}

export function rivets(ctx: Ctx, pts: number[][], r: number, light = '#c3d5e3'): void {
  for (const [x, y] of pts) rivet(ctx, x, y, r, light);
}

export function ringOfBolts(ctx: Ctx, cx: number, cy: number, radius: number, count: number, r: number, start = 0, light = '#c3d5e3'): void {
  for (let i = 0; i < count; i++) {
    const a = start + (i / count) * TAU;
    rivet(ctx, cx + Math.cos(a) * radius, cy + Math.sin(a) * radius, r, light);
  }
}

/** Clipped diagonal hazard stripes inside the given rectangle. */
export function hazardStrip(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  stripe: number,
  a: string,
  b: string,
  radius = 0,
): void {
  ctx.save();
  rrPath(ctx, x, y, w, h, radius);
  ctx.clip();
  ctx.fillStyle = b;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = a;
  const reach = w + h;
  for (let offset = -h; offset < reach; offset += stripe * 2) {
    ctx.beginPath();
    ctx.moveTo(x + offset, y + h);
    ctx.lineTo(x + offset + h, y);
    ctx.lineTo(x + offset + h + stripe, y);
    ctx.lineTo(x + offset + stripe, y + h);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/** Polygon points for a toothed gear / cog. */
export function gearPts(cx: number, cy: number, rOuter: number, rInner: number, teeth: number, phase = 0): number[][] {
  const pts: number[][] = [];
  for (let i = 0; i < teeth; i++) {
    const a = phase + (i / teeth) * TAU;
    const step = TAU / teeth;
    pts.push([cx + Math.cos(a - step * 0.28) * rInner, cy + Math.sin(a - step * 0.28) * rInner]);
    pts.push([cx + Math.cos(a - step * 0.16) * rOuter, cy + Math.sin(a - step * 0.16) * rOuter]);
    pts.push([cx + Math.cos(a + step * 0.16) * rOuter, cy + Math.sin(a + step * 0.16) * rOuter]);
    pts.push([cx + Math.cos(a + step * 0.28) * rInner, cy + Math.sin(a + step * 0.28) * rInner]);
  }
  return pts;
}

/** Regular polygon centred at (cx, cy). */
export function regularPoly(cx: number, cy: number, r: number, sides: number, phase = 0): number[][] {
  const pts: number[][] = [];
  for (let i = 0; i < sides; i++) {
    const a = phase + (i / sides) * TAU;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return pts;
}

/** Soft grounded contact shadow beneath a platform. */
export function groundShadow(ctx: Ctx, cx: number, cy: number, rx: number, ry: number, strength = 0.6): void {
  ctx.save();
  const g = ctx.createRadialGradient(cx, cy, Math.min(rx, ry) * 0.25, cx, cy, Math.max(rx, ry));
  g.addColorStop(0, `rgba(0,0,0,${strength})`);
  g.addColorStop(0.7, `rgba(0,0,0,${strength * 0.62})`);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, TAU);
  ctx.fill();
  ctx.restore();
}
