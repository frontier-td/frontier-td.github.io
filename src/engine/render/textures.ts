import * as THREE from 'three';
import type { EnemyType, FrameId, WeaponId } from '../../sim/types';

// All battlefield artwork is generated procedurally into canvases at startup.
// No external art assets are required and every sprite is a crisp top-down 2D view.

type Ctx = CanvasRenderingContext2D;

function canvasTex(w: number, h: number, draw: (ctx: Ctx, w: number, h: number) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (ctx) draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function poly(ctx: Ctx, pts: number[][], fill?: string | CanvasGradient, stroke?: string, lineWidth = 2): void {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

function rr(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  const rad = Math.min(r, w / 2, h / 2);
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

function fillRR(ctx: Ctx, x: number, y: number, w: number, h: number, r: number, fill: string | CanvasGradient, stroke?: string, lw = 2): void {
  rr(ctx, x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

function circle(ctx: Ctx, x: number, y: number, r: number, fill?: string | CanvasGradient, stroke?: string, lw = 2): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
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

function glowDot(ctx: Ctx, x: number, y: number, r: number, color: string, core = '#ffffff'): void {
  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = r * 2.2;
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, core);
  g.addColorStop(0.35, color);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Terrain pieces
// ---------------------------------------------------------------------------

function drawRock(ctx: Ctx, s: number): void {
  const cx = s / 2;
  const cy = s / 2;
  const radii = [0.4, 0.36, 0.41, 0.33, 0.38, 0.34, 0.4, 0.35, 0.37, 0.3];
  const pts: number[][] = [];
  for (let i = 0; i < radii.length; i++) {
    const a = (i / radii.length) * Math.PI * 2 + 0.25;
    const r = radii[i] * s;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = s * 0.08;
  ctx.shadowOffsetY = s * 0.03;
  const g = ctx.createLinearGradient(cx - s * 0.35, cy - s * 0.35, cx + s * 0.3, cy + s * 0.35);
  g.addColorStop(0, '#3a4854');
  g.addColorStop(0.45, '#222d37');
  g.addColorStop(1, '#0d141b');
  poly(ctx, pts, g, '#4a5d6c', s * 0.022);
  ctx.restore();
  // Facets
  poly(
    ctx,
    [
      [cx - s * 0.22, cy - s * 0.1],
      [cx - s * 0.02, cy - s * 0.27],
      [cx + s * 0.17, cy - s * 0.08],
      [cx - s * 0.04, cy + s * 0.03],
    ],
    'rgba(124,152,172,0.28)',
    'rgba(160,190,205,0.25)',
    s * 0.012,
  );
  poly(
    ctx,
    [
      [cx - s * 0.04, cy + s * 0.03],
      [cx + s * 0.17, cy - s * 0.08],
      [cx + s * 0.24, cy + s * 0.14],
      [cx + s * 0.02, cy + s * 0.24],
    ],
    'rgba(8,12,16,0.35)',
  );
  // Cracks
  ctx.strokeStyle = 'rgba(6,10,14,0.7)';
  ctx.lineWidth = s * 0.018;
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.02, cy - s * 0.12);
  ctx.lineTo(cx - s * 0.12, cy + s * 0.04);
  ctx.lineTo(cx - s * 0.05, cy + s * 0.16);
  ctx.stroke();
  // Faint cyan rim light
  ctx.strokeStyle = 'rgba(110,220,245,0.22)';
  ctx.lineWidth = s * 0.012;
  ctx.beginPath();
  ctx.arc(cx - s * 0.02, cy - s * 0.02, s * 0.3, Math.PI * 1.05, Math.PI * 1.55);
  ctx.stroke();
}

function drawCrystal(ctx: Ctx, s: number): void {
  ctx.save();
  ctx.shadowColor = 'rgba(80, 235, 255, 0.7)';
  ctx.shadowBlur = s * 0.12;
  const shards: [number, number, number, number, string][] = [
    [0.5, 0.52, 0.34, 0.1, '#3dd6ef'],
    [0.36, 0.6, 0.26, -0.45, '#7c8cff'],
    [0.66, 0.6, 0.25, 0.55, '#36b7de'],
    [0.52, 0.36, 0.22, -0.2, '#a8f7ff'],
  ];
  for (const [ux, uy, len, ang, col] of shards) {
    ctx.save();
    ctx.translate(ux * s, uy * s);
    ctx.rotate(ang);
    const L = len * s;
    const W = L * 0.32;
    const g = ctx.createLinearGradient(0, -L * 0.5, 0, L * 0.5);
    g.addColorStop(0, '#e6fdff');
    g.addColorStop(0.35, col);
    g.addColorStop(1, 'rgba(10, 42, 70, 0.9)');
    poly(ctx, [[-W, L * 0.42], [-W * 0.7, -L * 0.25], [0, -L * 0.55], [W * 0.7, -L * 0.25], [W, L * 0.42], [0, L * 0.56]], g, 'rgba(190,250,255,0.85)', s * 0.015);
    ctx.strokeStyle = 'rgba(230,255,255,0.55)';
    ctx.lineWidth = s * 0.012;
    ctx.beginPath();
    ctx.moveTo(0, -L * 0.52);
    ctx.lineTo(0, L * 0.5);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Base, walls, airbase, gates
// ---------------------------------------------------------------------------

function drawWall(ctx: Ctx, s: number): void {
  const pad = s * 0.035;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = s * 0.05;
  const g = ctx.createLinearGradient(pad, pad, s - pad, s - pad);
  g.addColorStop(0, '#56778c');
  g.addColorStop(0.2, '#2a4253');
  g.addColorStop(0.75, '#172836');
  g.addColorStop(1, '#0e1a24');
  fillRR(ctx, pad, pad, s - pad * 2, s - pad * 2, s * 0.08, g, '#6b90a4', s * 0.03);
  ctx.restore();
  // Inner plate
  const ip = s * 0.2;
  const ig = ctx.createLinearGradient(ip, ip, s - ip, s - ip);
  ig.addColorStop(0, '#22394b');
  ig.addColorStop(1, '#0f1d28');
  fillRR(ctx, ip, ip, s - ip * 2, s - ip * 2, s * 0.035, ig, 'rgba(0,0,0,0.5)', s * 0.025);
  // Central armoured chevron
  ctx.strokeStyle = 'rgba(130,175,200,0.5)';
  ctx.lineWidth = s * 0.03;
  ctx.beginPath();
  ctx.moveTo(s * 0.36, s * 0.62);
  ctx.lineTo(s * 0.5, s * 0.4);
  ctx.lineTo(s * 0.64, s * 0.62);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(10,16,22,0.8)';
  ctx.lineWidth = s * 0.02;
  ctx.beginPath();
  ctx.moveTo(s * 0.36, s * 0.68);
  ctx.lineTo(s * 0.5, s * 0.46);
  ctx.lineTo(s * 0.64, s * 0.68);
  ctx.stroke();
  // Cyan conduit lights on each edge
  ctx.save();
  ctx.shadowColor = '#5fe3ff';
  ctx.shadowBlur = s * 0.05;
  ctx.fillStyle = '#74e9ff';
  const seg = s * 0.16;
  const t = s * 0.075;
  ctx.fillRect(s * 0.5 - seg, t, seg * 2, t * 0.55);
  ctx.fillRect(s * 0.5 - seg, s - t * 1.55, seg * 2, t * 0.55);
  ctx.fillRect(t, s * 0.5 - seg, t * 0.55, seg * 2);
  ctx.fillRect(s - t * 1.55, s * 0.5 - seg, t * 0.55, seg * 2);
  ctx.restore();
  // Bolts
  const bolts: [number, number][] = [
    [0.14, 0.14],
    [0.86, 0.14],
    [0.14, 0.86],
    [0.86, 0.86],
  ];
  for (const [bx, by] of bolts) circle(ctx, bx * s, by * s, s * 0.035, '#8eaebe', '#0d1820', s * 0.015);
}

function drawBase(ctx: Ctx, s: number): void {
  const m = s * 0.02;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.7)';
  ctx.shadowBlur = s * 0.04;
  const hull = ctx.createLinearGradient(0, 0, s, s);
  hull.addColorStop(0, '#2c4a5e');
  hull.addColorStop(0.35, '#152a3a');
  hull.addColorStop(0.8, '#0c1a25');
  hull.addColorStop(1, '#081118');
  fillRR(ctx, m, m, s - m * 2, s - m * 2, s * 0.06, hull, '#5b8399', s * 0.014);
  ctx.restore();
  // Corner armour brackets
  const b = s * 0.13;
  ctx.fillStyle = '#3d6178';
  ctx.strokeStyle = '#6a95ab';
  ctx.lineWidth = s * 0.006;
  const corners: [number, number, number, number][] = [
    [m * 2.2, m * 2.2, 1, 1],
    [s - m * 2.2, m * 2.2, -1, 1],
    [m * 2.2, s - m * 2.2, 1, -1],
    [s - m * 2.2, s - m * 2.2, -1, -1],
  ];
  for (const [x, y, sx, sy] of corners) {
    poly(ctx, [[x, y], [x + sx * b, y], [x + sx * b, y + sy * s * 0.035], [x + sx * s * 0.035, y + sy * s * 0.035], [x + sx * s * 0.035, y + sy * b], [x, y + sy * b]], '#3a5b70', '#6f9ab0', s * 0.006);
    glowDot(ctx, x + sx * s * 0.045, y + sy * s * 0.045, s * 0.022, '#5fe3ff');
  }
  // Deck panel seams (4x4 cells)
  ctx.strokeStyle = 'rgba(105,160,190,0.18)';
  ctx.lineWidth = s * 0.005;
  for (let i = 1; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo((i * s) / 4, s * 0.07);
    ctx.lineTo((i * s) / 4, s * 0.93);
    ctx.moveTo(s * 0.07, (i * s) / 4);
    ctx.lineTo(s * 0.93, (i * s) / 4);
    ctx.stroke();
  }
  // Recessed deck panels
  for (const [px, py] of [
    [0.24, 0.24],
    [0.76, 0.24],
    [0.24, 0.76],
    [0.76, 0.76],
  ]) {
    ctx.save();
    ctx.translate(px * s, py * s);
    ctx.rotate(Math.PI / 4);
    fillRR(ctx, -s * 0.095, -s * 0.095, s * 0.19, s * 0.19, s * 0.025, '#122430', '#3c5f75', s * 0.007);
    fillRR(ctx, -s * 0.06, -s * 0.06, s * 0.12, s * 0.12, s * 0.015, '#1e394b', undefined);
    ctx.restore();
    glowDot(ctx, px * s, py * s, s * 0.02, '#ffb648');
  }
  // Command superstructure ring
  const c = s / 2;
  const r = s * 0.29;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = s * 0.03;
  circle(ctx, c, c, r, '#1d3444', '#5b86a0', s * 0.013);
  ctx.restore();
  circle(ctx, c, c, r * 0.8, '#0e1d29', '#3d6078', s * 0.008);
  // Radial struts
  ctx.strokeStyle = '#436a82';
  ctx.lineWidth = s * 0.012;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * r * 0.5, c + Math.sin(a) * r * 0.5);
    ctx.lineTo(c + Math.cos(a) * r * 0.95, c + Math.sin(a) * r * 0.95);
    ctx.stroke();
  }
  // Reactor core
  ctx.save();
  ctx.shadowColor = '#5fe3ff';
  ctx.shadowBlur = s * 0.07;
  const rg = ctx.createRadialGradient(c, c, 0, c, c, r * 0.52);
  rg.addColorStop(0, '#ffffff');
  rg.addColorStop(0.25, '#9ef4ff');
  rg.addColorStop(0.55, '#2ab8e0');
  rg.addColorStop(1, 'rgba(8, 38, 58, 0.95)');
  circle(ctx, c, c, r * 0.5, rg, '#7fe9ff', s * 0.01);
  ctx.restore();
  // Hexagon pattern around core
  ctx.strokeStyle = 'rgba(120,225,250,0.7)';
  ctx.lineWidth = s * 0.006;
  for (let i = 0; i < 6; i++) {
    const a1 = (i / 6) * Math.PI * 2;
    const a2 = ((i + 1) / 6) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a1) * r * 0.5, c + Math.sin(a1) * r * 0.5);
    ctx.lineTo(c + Math.cos(a2) * r * 0.5, c + Math.sin(a2) * r * 0.5);
    ctx.stroke();
  }
  // Landing pad marker (upper-left)
  ctx.strokeStyle = 'rgba(255,182,72,0.7)';
  ctx.lineWidth = s * 0.009;
  ctx.beginPath();
  ctx.arc(s * 0.22, s * 0.22, s * 0.075, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(s * 0.2, s * 0.195);
  ctx.lineTo(s * 0.2, s * 0.245);
  ctx.moveTo(s * 0.24, s * 0.195);
  ctx.lineTo(s * 0.24, s * 0.245);
  ctx.moveTo(s * 0.2, s * 0.22);
  ctx.lineTo(s * 0.24, s * 0.22);
  ctx.stroke();
  // Radar / sensor dish in upper right
  circle(ctx, s * 0.79, s * 0.2, s * 0.05, '#244456', '#75a6be', s * 0.008);
  ctx.strokeStyle = 'rgba(130,235,255,0.8)';
  ctx.beginPath();
  ctx.moveTo(s * 0.79, s * 0.2);
  ctx.lineTo(s * 0.83, s * 0.16);
  ctx.stroke();
  // Hazard stripes strips along mid edges
  for (const [x, y, w, h] of [
    [s * 0.38, s * 0.035, s * 0.24, s * 0.02],
    [s * 0.38, s * 0.945, s * 0.24, s * 0.02],
    [s * 0.035, s * 0.38, s * 0.02, s * 0.24],
    [s * 0.945, s * 0.38, s * 0.02, s * 0.24],
  ]) {
    ctx.fillStyle = 'rgba(255,182,72,0.55)';
    ctx.fillRect(x, y, w, h);
  }
}

function drawAirbase(ctx: Ctx, w: number, h: number): void {
  const pad = Math.min(w, h) * 0.04;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = 20;
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#3a5062');
  g.addColorStop(0.4, '#1b2f3f');
  g.addColorStop(1, '#0c1821');
  fillRR(ctx, pad, pad, w - pad * 2, h - pad * 2, 20, g, '#6d94aa', 6);
  ctx.restore();
  // Deck plating
  fillRR(ctx, pad + 16, pad + 16, w - pad * 2 - 32, h - pad * 2 - 32, 12, '#12222e', '#3f6278', 3);
  // Runway line
  ctx.strokeStyle = 'rgba(255,182,72,0.65)';
  ctx.lineWidth = 4;
  ctx.setLineDash([18, 14]);
  ctx.beginPath();
  ctx.moveTo(w * 0.16, h * 0.5);
  ctx.lineTo(w * 0.84, h * 0.5);
  ctx.stroke();
  ctx.setLineDash([]);
  // Landing H
  ctx.strokeStyle = '#9fd9ee';
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(w * 0.2, h * 0.34);
  ctx.lineTo(w * 0.2, h * 0.66);
  ctx.moveTo(w * 0.3, h * 0.34);
  ctx.lineTo(w * 0.3, h * 0.66);
  ctx.moveTo(w * 0.2, h * 0.5);
  ctx.lineTo(w * 0.3, h * 0.5);
  ctx.stroke();
  // Hangar bay (right side)
  fillRR(ctx, w * 0.6, h * 0.24, w * 0.27, h * 0.52, 8, '#1e3749', '#57829a', 4);
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(95,227,255,0.4)' : 'rgba(8,16,22,0.5)';
    ctx.fillRect(w * 0.63, h * (0.31 + i * 0.13), w * 0.21, h * 0.07);
  }
  // Control tower
  circle(ctx, w * 0.12, h * 0.22, 24, '#27465a', '#7aa9c0', 4);
  glowDot(ctx, w * 0.12, h * 0.22, 14, '#5fe3ff');
  // Warning lights
  for (const [lx, ly] of [
    [w * 0.08, h * 0.86],
    [w * 0.92, h * 0.86],
    [w * 0.92, h * 0.14],
  ]) {
    glowDot(ctx, lx, ly, 12, '#ffb648');
  }
  // Small parked aircraft silhouette
  ctx.save();
  ctx.translate(w * 0.46, h * 0.3);
  ctx.scale(0.5, 0.5);
  ctx.rotate(Math.PI / 2);
  poly(ctx, [[-26, 0], [4, -30], [8, -8], [30, -6], [30, 6], [8, 8], [4, 30], [-26, 0]], '#2f5d78', '#79b3ce', 3);
  ctx.restore();
}

function drawGate(ctx: Ctx, s: number): void {
  const c = s / 2;
  ctx.save();
  ctx.shadowColor = '#ff4d5e';
  ctx.shadowBlur = 14;
  ctx.strokeStyle = 'rgba(255,90,100,0.9)';
  ctx.lineWidth = s * 0.05;
  ctx.setLineDash([s * 0.1, s * 0.07]);
  ctx.beginPath();
  ctx.arc(c, c, s * 0.38, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = 'rgba(255,170,110,0.85)';
  ctx.lineWidth = s * 0.035;
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    ctx.beginPath();
    ctx.arc(c, c, s * 0.28, a - 0.3, a + 0.3);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,80,90,0.85)';
  poly(ctx, [[c - s * 0.1, c - s * 0.07], [c + s * 0.1, c - s * 0.07], [c, c + s * 0.17]], '#ff5a66', 'rgba(255,200,200,0.8)', s * 0.02);
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Player turrets
// ---------------------------------------------------------------------------

function drawTurretBase(frame: FrameId, ctx: Ctx, s: number): void {
  const c = s / 2;
  const accent = frame === 'bastion' ? '#ffb648' : frame === 'aegis' ? '#9f8cff' : '#5fe3ff';
  const radius = frame === 'bastion' ? s * 0.43 : frame === 'aegis' ? s * 0.4 : s * 0.38;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = 10;
  if (frame === 'bastion') {
    fillRR(ctx, c - radius, c - radius, radius * 2, radius * 2, s * 0.12, '#1e2c36', '#6b889a', s * 0.035);
    ctx.restore();
    fillRR(ctx, c - radius * 0.8, c - radius * 0.8, radius * 1.6, radius * 1.6, s * 0.09, '#2a3c48', '#8a6a3e', s * 0.02);
  } else {
    const sides = frame === 'aegis' ? 8 : 8;
    const pts: number[][] = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2 + Math.PI / 8;
      pts.push([c + Math.cos(a) * radius, c + Math.sin(a) * radius]);
    }
    const g = ctx.createLinearGradient(c - radius, c - radius, c + radius, c + radius);
    g.addColorStop(0, frame === 'aegis' ? '#31435e' : '#2d4252');
    g.addColorStop(1, '#0d161e');
    poly(ctx, pts, g, frame === 'aegis' ? '#8796c8' : '#6f93a8', s * 0.035);
    ctx.restore();
    const inner: number[][] = pts.map(([x, y]) => [c + (x - c) * 0.72, c + (y - c) * 0.72]);
    poly(ctx, inner, '#162530', 'rgba(0,0,0,0.5)', s * 0.02);
  }
  // Rotating collar ring
  ctx.strokeStyle = accent;
  ctx.globalAlpha = 0.75;
  ctx.lineWidth = s * 0.025;
  ctx.beginPath();
  ctx.arc(c, c, s * 0.27, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;
  // Accent lights
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    glowDot(ctx, c + Math.cos(a) * radius * 0.8, c + Math.sin(a) * radius * 0.8, s * 0.032, accent);
  }
  circle(ctx, c, c, s * 0.19, '#111d26', '#3b586b', s * 0.02);
}

function drawTurretHead(weapon: WeaponId, ctx: Ctx, s: number): void {
  // Everything is drawn pointing right (+X) and rotates around the canvas centre.
  const cx = s * 0.47;
  const cy = s / 2;
  ctx.save();
  ctx.translate(cx, cy);
  const metal = ctx.createLinearGradient(-s * 0.16, -s * 0.2, s * 0.16, s * 0.2);
  metal.addColorStop(0, '#587a8f');
  metal.addColorStop(0.4, '#263c4c');
  metal.addColorStop(1, '#0f1a23');
  const steel = '#7ea3b8';

  if (weapon === 'autocannon') {
    // Twin barrels
    for (const y of [-0.11, 0.11]) {
      fillRR(ctx, s * 0.1, cy + y * s - s * 0.045, s * 0.4, s * 0.09, s * 0.02, '#1c2c38', steel, s * 0.02);
      fillRR(ctx, s * 0.42, cy + y * s - s * 0.05, s * 0.09, s * 0.1, s * 0.02, '#31495a', '#9ab5c5', s * 0.018);
    }
    fillRR(ctx, -s * 0.17, -s * 0.16, s * 0.36, s * 0.32, s * 0.08, metal, '#7ea3b8', s * 0.028);
    fillRR(ctx, -s * 0.08, -s * 0.1, s * 0.22, s * 0.2, s * 0.05, '#1c303f', 'rgba(0,0,0,0.4)', s * 0.02);
    glowDot(ctx, s * 0.45, cy - s * 0.11, s * 0.035, '#ffd166');
    glowDot(ctx, s * 0.45, cy + s * 0.11, s * 0.035, '#ffd166');
  } else if (weapon === 'railcannon') {
    // Long twin rails with glowing accel coils
    fillRR(ctx, s * 0.05, cy - s * 0.1, s * 0.48, s * 0.055, s * 0.02, '#2a3d4c', '#94b3c5', s * 0.018);
    fillRR(ctx, s * 0.05, cy + s * 0.045, s * 0.48, s * 0.055, s * 0.02, '#2a3d4c', '#94b3c5', s * 0.018);
    ctx.save();
    ctx.shadowColor = '#ffb347';
    ctx.shadowBlur = s * 0.06;
    ctx.fillStyle = '#ffcf7a';
    ctx.fillRect(s * 0.12, cy - s * 0.018, s * 0.44, s * 0.036);
    ctx.restore();
    for (const x of [0.18, 0.27, 0.36, 0.45]) {
      circle(ctx, s * x, cy - s * 0.072, s * 0.028, '#ffb347', '#fff0c9', s * 0.012);
      circle(ctx, s * x, cy + s * 0.072, s * 0.028, '#ffb347', '#fff0c9', s * 0.012);
    }
    fillRR(ctx, -s * 0.19, -s * 0.13, s * 0.36, s * 0.26, s * 0.06, metal, '#7ea3b8', s * 0.028);
    fillRR(ctx, -s * 0.1, -s * 0.075, s * 0.2, s * 0.15, s * 0.035, '#1c303f', undefined);
    glowDot(ctx, -s * 0.02, 0, s * 0.045, '#ffb347');
  } else if (weapon === 'pulse_laser') {
    // Emitter housing and focusing lens
    fillRR(ctx, -s * 0.17, -s * 0.17, s * 0.37, s * 0.34, s * 0.09, metal, '#7ea3b8', s * 0.028);
    fillRR(ctx, s * 0.08, -s * 0.085, s * 0.17, s * 0.17, s * 0.04, '#1a2c3a', '#5f93ab', s * 0.02);
    poly(ctx, [[-s * 0.02, -s * 0.15], [-s * 0.02, s * 0.15], [-s * 0.15, s * 0.1], [-s * 0.15, -s * 0.1]], '#213849', '#6f9ab0', s * 0.02);
    glowDot(ctx, s * 0.235, 0, s * 0.085, '#5fe3ff', '#e8fdff');
    circle(ctx, s * 0.235, 0, s * 0.11, undefined, 'rgba(160,240,255,0.65)', s * 0.022);
    ctx.strokeStyle = 'rgba(95,227,255,0.8)';
    ctx.lineWidth = s * 0.016;
    for (const y of [-s * 0.13, s * 0.13]) {
      ctx.beginPath();
      ctx.moveTo(-s * 0.12, y);
      ctx.lineTo(s * 0.06, y);
      ctx.stroke();
    }
    glowDot(ctx, -s * 0.06, 0, s * 0.04, '#5fe3ff');
  } else if (weapon === 'flamethrower') {
    // Pressurised fuel tanks behind a wide burner nozzle.
    circle(ctx, -s * 0.14, -s * 0.17, s * 0.1, '#5e2415', '#ff9b4a', s * 0.026);
    circle(ctx, -s * 0.14, s * 0.17, s * 0.1, '#5e2415', '#ff9b4a', s * 0.026);
    fillRR(ctx, -s * 0.2, -s * 0.17, s * 0.28, s * 0.34, s * 0.09, metal, '#7ea3b8', s * 0.028);
    fillRR(ctx, -s * 0.02, -s * 0.1, s * 0.34, s * 0.2, s * 0.055, '#2a3238', '#b88a5c', s * 0.026);
    fillRR(ctx, s * 0.28, -s * 0.13, s * 0.08, s * 0.26, s * 0.03, '#3a3a35', '#d7c19d', s * 0.022);
    ctx.save();
    ctx.shadowColor = '#ff7a2f';
    ctx.shadowBlur = s * 0.09;
    poly(ctx, [[s * 0.34, -s * 0.09], [s * 0.46, -s * 0.12], [s * 0.43, 0], [s * 0.46, s * 0.12], [s * 0.34, s * 0.09]], '#ff7a2f', '#ffd59a', s * 0.02);
    ctx.restore();
    glowDot(ctx, s * 0.32, 0, s * 0.06, '#ff7a2f', '#fff3d6');
  } else if (weapon === 'cryo_emitter') {
    // Cryogenic projector: three focusing prongs around a frost crystal.
    fillRR(ctx, -s * 0.19, -s * 0.18, s * 0.32, s * 0.36, s * 0.09, metal, '#89b6cf', s * 0.028);
    for (const y of [-s * 0.14, s * 0.14]) {
      fillRR(ctx, s * 0.06, y - s * 0.03, s * 0.28, s * 0.06, s * 0.02, '#2b4a5d', '#a8dcf2', s * 0.02);
    }
    ctx.save();
    ctx.shadowColor = '#8fe9ff';
    ctx.shadowBlur = s * 0.08;
    poly(ctx, [[s * 0.05, -s * 0.13], [s * 0.27, 0], [s * 0.05, s * 0.13], [s * 0.12, 0]], '#4fb8d8', '#dff8ff', s * 0.022);
    ctx.restore();
    glowDot(ctx, s * 0.3, 0, s * 0.083, '#8fe9ff', '#f4fdff');
    circle(ctx, s * 0.3, 0, s * 0.115, undefined, 'rgba(160,235,255,0.65)', s * 0.022);
    glowDot(ctx, -s * 0.07, 0, s * 0.04, '#8fe9ff');
  } else if (weapon === 'saw_blades') {
    // Launcher cradle holding a spinning toothed blade.
    fillRR(ctx, -s * 0.19, -s * 0.18, s * 0.34, s * 0.36, s * 0.09, metal, '#8ea8b8', s * 0.028);
    const bx = s * 0.17;
    const br = s * 0.23;
    ctx.save();
    ctx.translate(bx, 0);
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = s * 0.05;
    const teeth = 12;
    for (let i = 0; i < teeth; i++) {
      const a = (i / teeth) * Math.PI * 2;
      const a2 = a + (Math.PI / teeth) * 0.45;
      const a3 = a + (Math.PI / teeth) * 0.95;
      poly(ctx, [[Math.cos(a) * br, Math.sin(a) * br], [Math.cos(a2) * (br + s * 0.075), Math.sin(a2) * (br + s * 0.075)], [Math.cos(a3) * br, Math.sin(a3) * br]], '#cddbe4', '#ffffff', s * 0.016);
    }
    circle(ctx, 0, 0, br, '#64798a', '#f1f8fc', s * 0.028);
    ctx.strokeStyle = 'rgba(190,220,235,0.65)';
    ctx.lineWidth = s * 0.018;
    ctx.beginPath();
    ctx.arc(0, 0, br * 0.68, 0, Math.PI * 2);
    ctx.stroke();
    circle(ctx, 0, 0, br * 0.3, '#22303b', '#9db7c7', s * 0.022);
    ctx.restore();
    glowDot(ctx, -s * 0.04, 0, s * 0.04, '#e8f1f5');
  } else if (weapon === 'tesla_coil') {
    // Copper induction coil topped with a crackling electrode sphere.
    fillRR(ctx, -s * 0.17, -s * 0.2, s * 0.34, s * 0.4, s * 0.09, metal, '#8fa9bb', s * 0.028);
    ctx.strokeStyle = '#d9a36a';
    ctx.lineWidth = s * 0.036;
    for (const x of [-0.07, 0.02, 0.11]) {
      ctx.beginPath();
      ctx.moveTo(s * x, -s * 0.15);
      ctx.lineTo(s * x, s * 0.15);
      ctx.stroke();
    }
    fillRR(ctx, s * 0.1, -s * 0.045, s * 0.2, s * 0.09, s * 0.03, '#1b3042', '#9fdcff', s * 0.022);
    ctx.save();
    ctx.shadowColor = '#7fd0ff';
    ctx.shadowBlur = s * 0.09;
    for (const a of [-0.65, 0, 0.65]) {
      ctx.strokeStyle = '#c8efff';
      ctx.lineWidth = s * 0.025;
      ctx.beginPath();
      ctx.moveTo(s * 0.3, 0);
      ctx.lineTo(s * 0.36, Math.sin(a) * s * 0.1);
      ctx.lineTo(s * 0.43, -Math.sin(a) * s * 0.06);
      ctx.stroke();
    }
    ctx.restore();
    glowDot(ctx, s * 0.29, 0, s * 0.1, '#9fdcff', '#f2fbff');
    circle(ctx, s * 0.29, 0, s * 0.13, undefined, 'rgba(150,220,255,0.62)', s * 0.02);
  } else if (weapon === 'rocket_battery') {
    // Twin-tube rocket pod with orange-tipped warheads.
    fillRR(ctx, -s * 0.19, -s * 0.2, s * 0.36, s * 0.4, s * 0.08, metal, '#8fa9bb', s * 0.028);
    for (const y of [-0.12, 0.12]) {
      fillRR(ctx, -s * 0.08, y * s - s * 0.07, s * 0.4, s * 0.14, s * 0.035, '#26343e', '#c3d2dd', s * 0.024);
      poly(ctx, [[s * 0.32, y * s - s * 0.055], [s * 0.42, y * s], [s * 0.32, y * s + s * 0.055]], '#ff8e4a', '#ffe1c2', s * 0.02);
      glowDot(ctx, s * 0.37, y * s, s * 0.05, '#ff9d5c', '#fff1dc');
    }
    glowDot(ctx, -s * 0.08, 0, s * 0.035, '#ff9d5c');
  } else if (weapon === 'ray_gun') {
    // Retro-futuristic ray gun: ribbed barrel, dish emitter and green energy coil.
    fillRR(ctx, -s * 0.2, -s * 0.16, s * 0.3, s * 0.32, s * 0.1, metal, '#9ab6c6', s * 0.026);
    circle(ctx, -s * 0.07, 0, s * 0.1, '#173428', '#7dffb2', s * 0.024);
    glowDot(ctx, -s * 0.07, 0, s * 0.055, '#7dffb2', '#effff6');
    fillRR(ctx, 0, -s * 0.055, s * 0.3, s * 0.11, s * 0.04, '#1d332d', '#86e8b6', s * 0.022);
    for (const x of [0.06, 0.13, 0.2]) {
      ctx.strokeStyle = '#7dffb2';
      ctx.lineWidth = s * 0.028;
      ctx.beginPath();
      ctx.moveTo(s * x, -s * 0.075);
      ctx.lineTo(s * x, s * 0.075);
      ctx.stroke();
    }
    poly(ctx, [[s * 0.29, -s * 0.1], [s * 0.42, -s * 0.15], [s * 0.39, 0], [s * 0.42, s * 0.15], [s * 0.29, s * 0.1]], '#183b2f', '#8dffbe', s * 0.022);
    ctx.save();
    ctx.shadowColor = '#7dffb2';
    ctx.shadowBlur = s * 0.09;
    glowDot(ctx, s * 0.39, 0, s * 0.07, '#7dffb2', '#f2fff8');
    ctx.restore();
    // antenna dish
    ctx.strokeStyle = '#9ab6c6';
    ctx.lineWidth = s * 0.024;
    ctx.beginPath();
    ctx.arc(-s * 0.09, -s * 0.18, s * 0.065, Math.PI * 0.15, Math.PI * 1.2);
    ctx.stroke();
  } else if (weapon === 'tornado_tower') {
    // Storm turbine: three curved vanes around a teal vortex core.
    fillRR(ctx, -s * 0.2, -s * 0.17, s * 0.36, s * 0.34, s * 0.1, metal, '#8fb8b5', s * 0.026);
    ctx.save();
    ctx.shadowColor = '#9ff5e3';
    ctx.shadowBlur = s * 0.08;
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 - Math.PI / 2;
      ctx.save();
      ctx.translate(s * 0.13, 0);
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(s * 0.05, 0);
      ctx.quadraticCurveTo(s * 0.17, -s * 0.19, s * 0.29, -s * 0.07);
      ctx.quadraticCurveTo(s * 0.16, -s * 0.03, s * 0.05, 0);
      ctx.closePath();
      ctx.fillStyle = 'rgba(159,245,227,0.75)';
      ctx.fill();
      ctx.strokeStyle = '#d9fff8';
      ctx.lineWidth = s * 0.018;
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
    glowDot(ctx, s * 0.13, 0, s * 0.095, '#9ff5e3', '#f2fffc');
    circle(ctx, s * 0.13, 0, s * 0.125, undefined, 'rgba(159,245,227,0.55)', s * 0.02);
    for (const [x, y] of [[-0.11, -0.09], [-0.11, 0.09]] as const) {
      circle(ctx, s * x, s * y, s * 0.035, '#1f4a48', '#9ff5e3', s * 0.016);
    }
  } else if (weapon === 'lava_coater') {
    // Armoured crucible on a short, wide spout, brimming with molten rock.
    fillRR(ctx, -s * 0.2, -s * 0.19, s * 0.36, s * 0.38, s * 0.1, metal, '#9a7a6a', s * 0.028);
    fillRR(ctx, s * 0.04, -s * 0.135, s * 0.3, s * 0.27, s * 0.08, '#2b1c16', '#ff8a4a', s * 0.03);
    ctx.save();
    ctx.shadowColor = '#ff5a1f';
    ctx.shadowBlur = s * 0.09;
    circle(ctx, s * 0.12, 0, s * 0.105, '#ff7a2f', '#ffe0a8', s * 0.026);
    circle(ctx, s * 0.19, -s * 0.03, s * 0.04, '#ffd166', '#fff4d4', s * 0.015);
    poly(ctx, [[s * 0.34, -s * 0.075], [s * 0.41, 0], [s * 0.34, s * 0.075]], '#ff5a1f', '#ffd9a0', s * 0.02);
    ctx.restore();
    for (const y of [-0.16, 0.16]) circle(ctx, -s * 0.12, s * y, s * 0.045, '#3b241b', '#c98b62', s * 0.018);
    // Drip streaks over the lip.
    ctx.strokeStyle = 'rgba(255,122,47,0.8)';
    ctx.lineWidth = s * 0.03;
    ctx.beginPath();
    ctx.moveTo(s * 0.2, s * 0.085);
    ctx.lineTo(s * 0.2, s * 0.15);
    ctx.stroke();
  } else {
    // Plasma mortar: fat barrel with magnetic rings
    fillRR(ctx, -s * 0.18, -s * 0.19, s * 0.34, s * 0.38, s * 0.1, metal, '#7ea3b8', s * 0.03);
    const barrel = ctx.createLinearGradient(0, -s * 0.15, 0, s * 0.15);
    barrel.addColorStop(0, '#3c4a6a');
    barrel.addColorStop(0.5, '#1c2236');
    barrel.addColorStop(1, '#0d101b');
    fillRR(ctx, s * 0.02, -s * 0.14, s * 0.36, s * 0.28, s * 0.06, barrel, '#8c7bd8', s * 0.028);
    ctx.save();
    ctx.shadowColor = '#c77dff';
    ctx.shadowBlur = s * 0.07;
    for (const x of [0.1, 0.21, 0.32]) {
      ctx.strokeStyle = '#c77dff';
      ctx.lineWidth = s * 0.035;
      ctx.beginPath();
      ctx.moveTo(s * x, -s * 0.13);
      ctx.lineTo(s * x, s * 0.13);
      ctx.stroke();
    }
    ctx.restore();
    glowDot(ctx, s * 0.38, 0, s * 0.09, '#c77dff', '#f6e9ff');
    circle(ctx, -s * 0.04, 0, s * 0.085, '#171d2e', '#8c7bd8', s * 0.03);
    glowDot(ctx, -s * 0.04, 0, s * 0.045, '#c77dff');
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Enemies
// ---------------------------------------------------------------------------

function drawScout(ctx: Ctx, s: number): void {
  ctx.save();
  ctx.translate(s / 2, s / 2);
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = s * 0.06;
  // Thruster pods
  fillRR(ctx, -s * 0.36, -s * 0.3, s * 0.28, s * 0.12, s * 0.05, '#3a2226', '#ff7a59', s * 0.02);
  fillRR(ctx, -s * 0.36, s * 0.18, s * 0.28, s * 0.12, s * 0.05, '#3a2226', '#ff7a59', s * 0.02);
  // Nose body
  const g = ctx.createLinearGradient(-s * 0.3, 0, s * 0.42, 0);
  g.addColorStop(0, '#3a1f24');
  g.addColorStop(0.5, '#6b2f2f');
  g.addColorStop(1, '#c44d3a');
  poly(ctx, [[-s * 0.34, -s * 0.09], [-s * 0.06, -s * 0.19], [s * 0.4, 0], [-s * 0.06, s * 0.19], [-s * 0.34, s * 0.09]], g, '#ffb08f', s * 0.022);
  poly(ctx, [[s * 0.02, -s * 0.07], [s * 0.3, 0], [s * 0.02, s * 0.07]], '#1a1116', '#ff7a59', s * 0.015);
  // Orange racing stripes
  ctx.strokeStyle = '#ffb648';
  ctx.lineWidth = s * 0.026;
  ctx.beginPath();
  ctx.moveTo(-s * 0.2, -s * 0.11);
  ctx.lineTo(s * 0.12, -s * 0.045);
  ctx.moveTo(-s * 0.2, s * 0.11);
  ctx.lineTo(s * 0.12, s * 0.045);
  ctx.stroke();
  glowDot(ctx, -s * 0.36, -s * 0.24, s * 0.06, '#ff7a59');
  glowDot(ctx, -s * 0.36, s * 0.24, s * 0.06, '#ff7a59');
  glowDot(ctx, s * 0.06, 0, s * 0.045, '#ffd166');
  ctx.restore();
}

function drawSwarm(ctx: Ctx, s: number): void {
  ctx.save();
  ctx.translate(s / 2, s / 2);
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = s * 0.05;
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.rotate((i / 4) * Math.PI * 2 + Math.PI / 4);
    const g = ctx.createLinearGradient(0, 0, s * 0.34, 0);
    g.addColorStop(0, '#5b2d2a');
    g.addColorStop(1, '#a43e33');
    poly(ctx, [[s * 0.08, -s * 0.06], [s * 0.36, 0], [s * 0.08, s * 0.06]], g, '#ff9a7a', s * 0.018);
    ctx.restore();
  }
  const g = ctx.createRadialGradient(-s * 0.04, -s * 0.04, 0, 0, 0, s * 0.24);
  g.addColorStop(0, '#a34a3a');
  g.addColorStop(0.6, '#5a2626');
  g.addColorStop(1, '#2a1216');
  circle(ctx, 0, 0, s * 0.22, g, '#ff9a7a', s * 0.025);
  // Mandibles
  poly(ctx, [[s * 0.15, -s * 0.07], [s * 0.32, -s * 0.02], [s * 0.15, s * 0.02]], '#ffb648', '#3a1a18', s * 0.015);
  poly(ctx, [[s * 0.15, s * 0.07], [s * 0.32, s * 0.02], [s * 0.15, -s * 0.02]], '#ffb648', '#3a1a18', s * 0.015);
  glowDot(ctx, s * 0.05, 0, s * 0.09, '#ff5a3c', '#fff0d0');
  ctx.restore();
}

function drawTank(ctx: Ctx, s: number): void {
  ctx.save();
  ctx.translate(s / 2, s / 2);
  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = s * 0.06;
  // Tracks
  for (const side of [-1, 1]) {
    fillRR(ctx, -s * 0.38, side * s * 0.27 - s * 0.085, s * 0.76, s * 0.17, s * 0.045, '#1c1a1c', '#5b4d4d', s * 0.025);
    ctx.fillStyle = 'rgba(255,154,122,0.35)';
    for (let i = 0; i < 7; i++) ctx.fillRect(-s * 0.34 + i * s * 0.1, side * s * 0.27 - s * 0.05, s * 0.035, s * 0.1);
  }
  // Hull
  const g = ctx.createLinearGradient(-s * 0.3, -s * 0.2, s * 0.28, s * 0.2);
  g.addColorStop(0, '#6a3c37');
  g.addColorStop(0.5, '#452322');
  g.addColorStop(1, '#261316');
  poly(ctx, [[-s * 0.36, -s * 0.2], [s * 0.24, -s * 0.22], [s * 0.36, -s * 0.1], [s * 0.36, s * 0.1], [s * 0.24, s * 0.22], [-s * 0.36, s * 0.2]], g, '#d0775f', s * 0.025);
  // Armour plates
  fillRR(ctx, -s * 0.3, -s * 0.13, s * 0.18, s * 0.26, s * 0.03, '#3a2226', '#8a5148', s * 0.018);
  // Barrel
  fillRR(ctx, s * 0.12, -s * 0.045, s * 0.36, s * 0.09, s * 0.02, '#221c20', '#8b6b6b', s * 0.022);
  fillRR(ctx, s * 0.4, -s * 0.062, s * 0.09, s * 0.124, s * 0.02, '#3d2b2c', '#c9917a', s * 0.018);
  // Turret
  const tg = ctx.createRadialGradient(s * 0.02, -s * 0.04, 0, s * 0.02, 0, s * 0.18);
  tg.addColorStop(0, '#8a4c3e');
  tg.addColorStop(0.6, '#4e2827');
  tg.addColorStop(1, '#2a1417');
  circle(ctx, s * 0.02, 0, s * 0.17, tg, '#e08a70', s * 0.026);
  circle(ctx, s * 0.07, 0, s * 0.055, '#1a1114', '#ffb08f', s * 0.015);
  glowDot(ctx, -s * 0.06, 0, s * 0.05, '#ff5a3c');
  ctx.restore();
}

function drawSiege(ctx: Ctx, s: number): void {
  ctx.save();
  ctx.translate(s / 2, s / 2);
  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = s * 0.06;
  // Wide tracks
  for (const side of [-1, 1]) {
    fillRR(ctx, -s * 0.42, side * s * 0.33 - s * 0.09, s * 0.84, s * 0.18, s * 0.05, '#1b191d', '#645252', s * 0.024);
    ctx.fillStyle = 'rgba(255,182,72,0.35)';
    for (let i = 0; i < 8; i++) ctx.fillRect(-s * 0.38 + i * s * 0.1, side * s * 0.33 - s * 0.05, s * 0.035, s * 0.1);
  }
  const g = ctx.createLinearGradient(-s * 0.36, -s * 0.25, s * 0.3, s * 0.25);
  g.addColorStop(0, '#7a4a37');
  g.addColorStop(0.55, '#4a2b24');
  g.addColorStop(1, '#261619');
  poly(ctx, [[-s * 0.4, -s * 0.24], [s * 0.2, -s * 0.26], [s * 0.36, -s * 0.12], [s * 0.36, s * 0.12], [s * 0.2, s * 0.26], [-s * 0.4, s * 0.24]], g, '#e09a70', s * 0.025);
  // Rear ammunition drums
  for (const y of [-s * 0.12, s * 0.12]) {
    circle(ctx, -s * 0.27, y, s * 0.075, '#2a1b1c', '#b07a52', s * 0.02);
    glowDot(ctx, -s * 0.27, y, s * 0.04, '#ffb648');
  }
  // Heavy mortar barrel
  fillRR(ctx, s * 0.08, -s * 0.085, s * 0.48, s * 0.17, s * 0.035, '#231b1e', '#a37a68', s * 0.026);
  fillRR(ctx, s * 0.44, -s * 0.12, s * 0.12, s * 0.24, s * 0.035, '#3f2c2b', '#ffb08f', s * 0.024);
  ctx.strokeStyle = 'rgba(255,182,72,0.7)';
  ctx.lineWidth = s * 0.028;
  for (const x of [0.2, 0.32]) {
    ctx.beginPath();
    ctx.moveTo(s * x, -s * 0.08);
    ctx.lineTo(s * x, s * 0.08);
    ctx.stroke();
  }
  // Turret block
  fillRR(ctx, -s * 0.14, -s * 0.19, s * 0.24, s * 0.38, s * 0.06, '#3b2425', '#d49472', s * 0.026);
  glowDot(ctx, -s * 0.02, 0, s * 0.055, '#ff7a3c');
  // Front dozer blade
  poly(ctx, [[s * 0.34, -s * 0.24], [s * 0.42, -s * 0.16], [s * 0.42, s * 0.16], [s * 0.34, s * 0.24]], '#2d2022', '#c98562', s * 0.022);
  ctx.restore();
}

function drawSaboteur(ctx: Ctx, s: number): void {
  ctx.save();
  ctx.translate(s / 2, s / 2);
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = s * 0.05;
  // Four rugged wheels
  for (const [x, y] of [
    [-s * 0.2, -s * 0.25],
    [-s * 0.2, s * 0.25],
    [s * 0.17, -s * 0.25],
    [s * 0.17, s * 0.25],
  ]) {
    fillRR(ctx, x - s * 0.1, y - s * 0.07, s * 0.2, s * 0.14, s * 0.04, '#19181b', '#6c6560', s * 0.02);
  }
  // Frame
  const g = ctx.createLinearGradient(-s * 0.25, 0, s * 0.3, 0);
  g.addColorStop(0, '#5c4a20');
  g.addColorStop(0.5, '#a57c2a');
  g.addColorStop(1, '#e0a83a');
  poly(ctx, [[-s * 0.28, -s * 0.1], [s * 0.2, -s * 0.15], [s * 0.35, 0], [s * 0.2, s * 0.15], [-s * 0.28, s * 0.1]], g, '#ffe08a', s * 0.024);
  // Hazard stripes
  ctx.strokeStyle = '#1b1510';
  ctx.lineWidth = s * 0.035;
  for (const x of [-0.14, -0.02, 0.1]) {
    ctx.beginPath();
    ctx.moveTo(s * x, -s * 0.09);
    ctx.lineTo(s * (x + 0.05), s * 0.09);
    ctx.stroke();
  }
  // Cutting arms / charges
  poly(ctx, [[s * 0.25, -s * 0.14], [s * 0.42, -s * 0.1], [s * 0.42, -s * 0.04], [s * 0.26, -s * 0.05]], '#3a2c1c', '#ffb648', s * 0.018);
  poly(ctx, [[s * 0.25, s * 0.14], [s * 0.42, s * 0.1], [s * 0.42, s * 0.04], [s * 0.26, s * 0.05]], '#3a2c1c', '#ffb648', s * 0.018);
  glowDot(ctx, s * 0.4, -s * 0.07, s * 0.055, '#ff5a3c');
  glowDot(ctx, s * 0.4, s * 0.07, s * 0.055, '#ff5a3c');
  circle(ctx, -s * 0.02, 0, s * 0.085, '#241c14', '#ffd98a', s * 0.022);
  glowDot(ctx, -s * 0.02, 0, s * 0.04, '#ffb648');
  ctx.restore();
}

function drawBomber(ctx: Ctx, s: number): void {
  ctx.save();
  ctx.translate(s / 2, s / 2);
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = s * 0.06;
  // Swept wings
  const wg = ctx.createLinearGradient(-s * 0.1, -s * 0.4, s * 0.1, s * 0.4);
  wg.addColorStop(0, '#5a2a2e');
  wg.addColorStop(0.5, '#3a1d22');
  wg.addColorStop(1, '#231217');
  poly(ctx, [[-s * 0.08, -s * 0.06], [-s * 0.34, -s * 0.4], [-s * 0.2, -s * 0.4], [s * 0.08, -s * 0.1]], wg, '#ff8a6a', s * 0.02);
  poly(ctx, [[-s * 0.08, s * 0.06], [-s * 0.34, s * 0.4], [-s * 0.2, s * 0.4], [s * 0.08, s * 0.1]], wg, '#ff8a6a', s * 0.02);
  // Tail fins
  poly(ctx, [[-s * 0.34, -s * 0.05], [-s * 0.43, -s * 0.17], [-s * 0.3, -s * 0.03]], '#7a3a36', '#ffb08f', s * 0.016);
  poly(ctx, [[-s * 0.34, s * 0.05], [-s * 0.43, s * 0.17], [-s * 0.3, s * 0.03]], '#7a3a36', '#ffb08f', s * 0.016);
  // Fuselage
  const fg = ctx.createLinearGradient(-s * 0.36, 0, s * 0.42, 0);
  fg.addColorStop(0, '#3a1c20');
  fg.addColorStop(0.5, '#743436');
  fg.addColorStop(1, '#c05444');
  poly(ctx, [[-s * 0.38, -s * 0.065], [-s * 0.02, -s * 0.1], [s * 0.42, 0], [-s * 0.02, s * 0.1], [-s * 0.38, s * 0.065]], fg, '#ffb08f', s * 0.024);
  // Cockpit
  poly(ctx, [[s * 0.04, -s * 0.045], [s * 0.22, 0], [s * 0.04, s * 0.045]], '#1c1520', '#ffd166', s * 0.016);
  // Engine glow
  glowDot(ctx, -s * 0.38, -s * 0.04, s * 0.065, '#ff7a3c');
  glowDot(ctx, -s * 0.38, s * 0.04, s * 0.065, '#ff7a3c');
  // Under-wing ordinance
  for (const y of [-0.26, 0.26]) {
    fillRR(ctx, -s * 0.2, s * y - s * 0.03, s * 0.16, s * 0.06, s * 0.025, '#241a1c', '#ffb648', s * 0.016);
  }
  ctx.restore();
}

function drawColossus(ctx: Ctx, s: number): void {
  ctx.save();
  ctx.translate(s / 2, s / 2);
  ctx.shadowColor = 'rgba(0,0,0,0.7)';
  ctx.shadowBlur = s * 0.035;
  // Super-heavy tracks
  for (const side of [-1, 1]) {
    fillRR(ctx, -s * 0.42, side * s * 0.33 - s * 0.095, s * 0.84, s * 0.19, s * 0.05, '#18161c', '#5d4b58', s * 0.02);
    ctx.fillStyle = 'rgba(255,120,90,0.32)';
    for (let i = 0; i < 9; i++) ctx.fillRect(-s * 0.39 + i * s * 0.093, side * s * 0.33 - s * 0.055, s * 0.032, s * 0.11);
  }
  // Main hull
  const g = ctx.createLinearGradient(-s * 0.4, -s * 0.3, s * 0.36, s * 0.3);
  g.addColorStop(0, '#4b445e');
  g.addColorStop(0.35, '#2b2638');
  g.addColorStop(0.75, '#1b1726');
  g.addColorStop(1, '#110e18');
  poly(
    ctx,
    [
      [-s * 0.4, -s * 0.25],
      [s * 0.2, -s * 0.3],
      [s * 0.38, -s * 0.16],
      [s * 0.4, 0],
      [s * 0.38, s * 0.16],
      [s * 0.2, s * 0.3],
      [-s * 0.4, s * 0.25],
      [-s * 0.44, 0],
    ],
    g,
    '#8b7a9e',
    s * 0.018,
  );
  // Rear engine deck
  fillRR(ctx, -s * 0.4, -s * 0.16, s * 0.16, s * 0.32, s * 0.04, '#1f1a2c', '#7a6a8e', s * 0.014);
  // Forward glacis armour
  poly(ctx, [[s * 0.24, -s * 0.26], [s * 0.37, -s * 0.14], [s * 0.37, s * 0.14], [s * 0.24, s * 0.26]], '#3a334d', '#a08bb8', s * 0.014);
  // Side sponsons
  for (const side of [-1, 1]) {
    fillRR(ctx, -s * 0.16, side * s * 0.2 - s * 0.06, s * 0.28, s * 0.12, s * 0.03, '#3d3550', '#9a86b0', s * 0.012);
    glowDot(ctx, -s * 0.1, side * s * 0.2, s * 0.03, '#ff5a6a');
    glowDot(ctx, s * 0.06, side * s * 0.2, s * 0.03, '#ff5a6a');
  }
  // Armour ribs
  ctx.strokeStyle = 'rgba(170,150,195,0.3)';
  ctx.lineWidth = s * 0.012;
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(-s * 0.22 + i * s * 0.09, -s * 0.24);
    ctx.lineTo(-s * 0.22 + i * s * 0.09, s * 0.24);
    ctx.stroke();
  }
  // Reactor housing
  circle(ctx, 0, 0, s * 0.17, '#15121f', '#8c79a8', s * 0.015);
  circle(ctx, 0, 0, s * 0.12, '#1e1930', '#ff6a5a', s * 0.012);
  glowDot(ctx, 0, 0, s * 0.085, '#ff5a3c', '#fff1d6');
  // Warning chevrons
  ctx.strokeStyle = 'rgba(255,170,74,0.65)';
  ctx.lineWidth = s * 0.018;
  ctx.beginPath();
  ctx.moveTo(s * 0.28, -s * 0.12);
  ctx.lineTo(s * 0.33, -s * 0.06);
  ctx.lineTo(s * 0.33, s * 0.06);
  ctx.lineTo(s * 0.28, s * 0.12);
  ctx.stroke();
  // Corner sensor lights
  for (const [x, y] of [
    [0.28, -0.22],
    [0.28, 0.22],
    [-0.34, -0.2],
    [-0.34, 0.2],
  ]) {
    glowDot(ctx, s * x, s * y, s * 0.022, '#ff8a5a');
  }
  ctx.restore();
}

function drawBossComponent(kind: string, ctx: Ctx, s: number): void {
  ctx.save();
  ctx.translate(s / 2, s / 2);
  const glow = kind === 'shield' ? '#5fe3ff' : kind === 'engine' ? '#ff9a3c' : kind === 'cannon' ? '#ff5a7a' : '#ffe066';
  ctx.shadowColor = glow;
  ctx.shadowBlur = s * 0.12;
  if (kind === 'engine') {
    fillRR(ctx, -s * 0.3, -s * 0.24, s * 0.56, s * 0.48, s * 0.1, '#2b2536', '#a894c0', s * 0.035);
    for (const y of [-0.12, 0.12]) fillRR(ctx, -s * 0.36, s * y - s * 0.075, s * 0.22, s * 0.15, s * 0.04, '#ff8a3c', '#ffe0b0', s * 0.025);
    glowDot(ctx, -s * 0.34, 0, s * 0.16, '#ff9a3c', '#fff3d6');
  } else if (kind === 'shield') {
    circle(ctx, 0, 0, s * 0.34, 'rgba(40, 150, 190, 0.55)', '#8ff0ff', s * 0.05);
    circle(ctx, 0, 0, s * 0.22, 'rgba(20, 70, 100, 0.8)', '#c8fbff', s * 0.035);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * s * 0.1, Math.sin(a) * s * 0.1);
      ctx.lineTo(Math.cos(a) * s * 0.32, Math.sin(a) * s * 0.32);
      ctx.strokeStyle = 'rgba(150,240,255,0.8)';
      ctx.lineWidth = s * 0.025;
      ctx.stroke();
    }
    glowDot(ctx, 0, 0, s * 0.17, '#5fe3ff', '#f0feff');
  } else if (kind === 'cannon') {
    fillRR(ctx, -s * 0.3, -s * 0.26, s * 0.42, s * 0.52, s * 0.08, '#2c2638', '#a894c0', s * 0.035);
    fillRR(ctx, s * 0.04, -s * 0.095, s * 0.42, s * 0.19, s * 0.04, '#1c1827', '#ff8a9a', s * 0.035);
    fillRR(ctx, s * 0.38, -s * 0.13, s * 0.11, s * 0.26, s * 0.035, '#ff5a7a', '#ffe0e6', s * 0.028);
    glowDot(ctx, -s * 0.04, 0, s * 0.11, '#ff5a7a', '#fff0f3');
  } else {
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, s * 0.34);
    g.addColorStop(0, '#fffbe0');
    g.addColorStop(0.3, '#ffd84a');
    g.addColorStop(0.65, '#ff7a3c');
    g.addColorStop(1, 'rgba(60, 20, 10, 0.9)');
    circle(ctx, 0, 0, s * 0.34, g, '#ffe9a8', s * 0.045);
    circle(ctx, 0, 0, s * 0.18, 'rgba(30,16,12,0.55)', '#ffcf70', s * 0.03);
    glowDot(ctx, 0, 0, s * 0.28, '#ffb648', '#fffbe8');
  }
  ctx.restore();
}

function drawPlayerAircraft(ctx: Ctx, s: number): void {
  ctx.save();
  ctx.translate(s / 2, s / 2);
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = s * 0.06;
  const wg = ctx.createLinearGradient(-s * 0.1, -s * 0.4, s * 0.1, s * 0.4);
  wg.addColorStop(0, '#3d7b9b');
  wg.addColorStop(0.5, '#244f6b');
  wg.addColorStop(1, '#122c3e');
  poly(ctx, [[-s * 0.02, -s * 0.07], [-s * 0.26, -s * 0.38], [-s * 0.1, -s * 0.38], [s * 0.14, -s * 0.1]], wg, '#8fe8ff', s * 0.02);
  poly(ctx, [[-s * 0.02, s * 0.07], [-s * 0.26, s * 0.38], [-s * 0.1, s * 0.38], [s * 0.14, s * 0.1]], wg, '#8fe8ff', s * 0.02);
  poly(ctx, [[-s * 0.28, -s * 0.06], [-s * 0.42, -s * 0.17], [-s * 0.3, -s * 0.02]], '#35708f', '#9feaff', s * 0.018);
  poly(ctx, [[-s * 0.28, s * 0.06], [-s * 0.42, s * 0.17], [-s * 0.3, s * 0.02]], '#35708f', '#9feaff', s * 0.018);
  const fg = ctx.createLinearGradient(-s * 0.38, 0, s * 0.42, 0);
  fg.addColorStop(0, '#16374c');
  fg.addColorStop(0.5, '#2d6b8d');
  fg.addColorStop(1, '#8fe8ff');
  poly(ctx, [[-s * 0.38, -s * 0.06], [-s * 0.04, -s * 0.095], [s * 0.43, 0], [-s * 0.04, s * 0.095], [-s * 0.38, s * 0.06]], fg, '#c4f6ff', s * 0.024);
  poly(ctx, [[s * 0.04, -s * 0.04], [s * 0.23, 0], [s * 0.04, s * 0.04]], '#0f2230', '#bff3ff', s * 0.016);
  glowDot(ctx, -s * 0.38, 0, s * 0.075, '#5fe3ff', '#f0feff');
  ctx.restore();
}

function drawWarning(ctx: Ctx, s: number): void {
  ctx.save();
  ctx.translate(s / 2, s / 2);
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = s * 0.06;
  const r = s * 0.38;
  // White triangle so the material colour can tint it amber (warning) or red (critical).
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.lineTo(r * 0.95, r * 0.72);
  ctx.lineTo(-r * 0.95, r * 0.72);
  ctx.closePath();
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(12,16,20,0.9)';
  ctx.lineWidth = s * 0.065;
  ctx.lineJoin = 'round';
  ctx.stroke();
  // Exclamation mark
  ctx.fillStyle = '#10161c';
  ctx.beginPath();
  ctx.roundRect(-s * 0.045, -r * 0.48, s * 0.09, r * 0.74, s * 0.04);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, r * 0.52, s * 0.055, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawRoadway(ctx: Ctx, s: number): void {
  // Disguised "road" trap tile: dark tarmac plate with worn lane markings and hazard chevrons.
  ctx.save();
  ctx.translate(s / 2, s / 2);
  fillRR(ctx, -s * 0.47, -s * 0.47, s * 0.94, s * 0.94, s * 0.09, '#1b242b', '#516672', s * 0.035);
  ctx.save();
  ctx.beginPath();
  ctx.rect(-s * 0.43, -s * 0.43, s * 0.86, s * 0.86);
  ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,0.035)';
  for (let i = -4; i < 6; i++) ctx.fillRect(-s * 0.48 + i * s * 0.18, -s * 0.5, s * 0.07, s);
  // Center lane dashes.
  ctx.fillStyle = 'rgba(240, 214, 140, 0.62)';
  ctx.fillRect(-s * 0.035, -s * 0.36, s * 0.07, s * 0.19);
  ctx.fillRect(-s * 0.035, -s * 0.07, s * 0.07, s * 0.19);
  ctx.fillRect(-s * 0.035, s * 0.22, s * 0.07, s * 0.17);
  // Hazard chevrons pointing off the edges to hint at the folding plate.
  ctx.strokeStyle = 'rgba(255, 181, 71, 0.8)';
  ctx.lineWidth = s * 0.055;
  ctx.lineJoin = 'miter';
  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(dir * s * 0.44, -s * 0.16);
    ctx.lineTo(dir * s * 0.3, 0);
    ctx.lineTo(dir * s * 0.44, s * 0.16);
    ctx.stroke();
  }
  // Hinge seams near the outer edges.
  ctx.strokeStyle = 'rgba(8, 12, 16, 0.8)';
  ctx.lineWidth = s * 0.03;
  for (const x of [-0.34, 0.34]) {
    ctx.beginPath();
    ctx.moveTo(s * x, -s * 0.43);
    ctx.lineTo(s * x, s * 0.43);
    ctx.stroke();
  }
  ctx.restore();
  circle(ctx, s * 0.38, -s * 0.38, s * 0.035, '#9ff5e3', '#effffb', s * 0.014);
  circle(ctx, -s * 0.38, s * 0.38, s * 0.035, '#9ff5e3', '#effffb', s * 0.014);
  ctx.restore();
}

function drawTarPit(ctx: Ctx, s: number): void {
  ctx.save();
  ctx.translate(s / 2, s / 2);
  fillRR(ctx, -s * 0.47, -s * 0.47, s * 0.94, s * 0.94, s * 0.16, '#0d0f12', '#6c5a3c', s * 0.035);
  // Thick tar blobs with glossy highlights.
  const blobs: [number, number, number][] = [
    [-0.16, 0.1, 0.24],
    [0.14, -0.06, 0.27],
    [0.02, 0.22, 0.2],
    [-0.22, -0.2, 0.17],
    [0.26, 0.2, 0.15],
  ];
  for (const [bx, by, br] of blobs) {
    const g = ctx.createRadialGradient((bx - 0.35 * br) * s, (by - 0.35 * br) * s, s * 0.02, bx * s, by * s, br * s);
    g.addColorStop(0, '#3d3a36');
    g.addColorStop(0.45, '#151416');
    g.addColorStop(1, 'rgba(6,6,8,0.92)');
    circle(ctx, s * bx, s * by, s * br, g, '#7a6647', s * 0.022);
    ctx.fillStyle = 'rgba(255,220,160,0.3)';
    ctx.beginPath();
    ctx.ellipse(s * (bx - br * 0.28), s * (by - br * 0.32), s * br * 0.26, s * br * 0.13, -0.5, 0, Math.PI * 2);
    ctx.fill();
  }
  // Bubble highlights.
  circle(ctx, s * 0.1, s * 0.12, s * 0.035, '#5b4d3a', '#b39a72', s * 0.014);
  circle(ctx, s * -0.14, s * 0.2, s * 0.026, '#4d4032', '#a38a62', s * 0.012);
  ctx.restore();
}

function drawCaltrops(ctx: Ctx, s: number): void {
  ctx.save();
  ctx.translate(s / 2, s / 2);
  fillRR(ctx, -s * 0.47, -s * 0.47, s * 0.94, s * 0.94, s * 0.09, '#232b31', '#8a4b45', s * 0.035);
  // Retracted slot lines.
  ctx.strokeStyle = 'rgba(255,110,110,0.4)';
  ctx.lineWidth = s * 0.028;
  for (const y of [-0.24, 0.0, 0.24]) {
    ctx.beginPath();
    ctx.moveTo(-s * 0.36, s * y);
    ctx.lineTo(s * 0.36, s * y);
    ctx.stroke();
  }
  // Sharp spikes.
  const spikes: [number, number][] = [
    [-0.2, -0.2],
    [0.18, -0.22],
    [-0.03, 0.02],
    [0.24, 0.16],
    [-0.24, 0.22],
  ];
  for (const [sx, sy] of spikes) {
    poly(
      ctx,
      [
        [s * (sx - 0.085), s * (sy + 0.075)],
        [s * sx, s * (sy - 0.12)],
        [s * (sx + 0.085), s * (sy + 0.075)],
      ],
      '#c9d6de',
      '#ffffff',
      s * 0.022,
    );
    ctx.fillStyle = 'rgba(15,22,28,0.65)';
    ctx.beginPath();
    ctx.moveTo(s * sx, s * (sy - 0.12));
    ctx.lineTo(s * (sx + 0.085), s * (sy + 0.075));
    ctx.lineTo(s * (sx + 0.02), s * (sy + 0.075));
    ctx.closePath();
    ctx.fill();
  }
  // Hazard stripes at the edges.
  for (const dir of [-1, 1]) {
    ctx.fillStyle = 'rgba(255,120,90,0.55)';
    for (let i = 0; i < 4; i++) ctx.fillRect(-s * 0.32 + i * s * 0.18, dir * s * 0.41 - s * 0.02, s * 0.09, s * 0.04);
  }
  ctx.restore();
}

function drawMagnetMine(ctx: Ctx, s: number): void {
  ctx.save();
  ctx.translate(s / 2, s / 2);
  fillRR(ctx, -s * 0.47, -s * 0.47, s * 0.94, s * 0.94, s * 0.14, '#101a22', '#3b6a80', s * 0.035);
  circle(ctx, 0, 0, s * 0.34, '#1c2c38', '#7fd0ff', s * 0.035);
  ctx.save();
  ctx.shadowColor = '#7fd0ff';
  ctx.shadowBlur = s * 0.08;
  // Horseshoe magnet.
  ctx.strokeStyle = '#ff6b6b';
  ctx.lineWidth = s * 0.11;
  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.arc(0, s * 0.02, s * 0.16, Math.PI * 0.05, Math.PI * 0.95, true);
  ctx.stroke();
  ctx.strokeStyle = '#c6d6e0';
  ctx.lineWidth = s * 0.11;
  ctx.beginPath();
  ctx.moveTo(-s * 0.155, s * 0.035);
  ctx.lineTo(-s * 0.155, -s * 0.13);
  ctx.moveTo(s * 0.155, s * 0.035);
  ctx.lineTo(s * 0.155, -s * 0.13);
  ctx.stroke();
  ctx.restore();
  glowDot(ctx, 0, s * 0.04, s * 0.06, '#9ff5e3', '#f1fffb');
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    circle(ctx, Math.cos(a) * s * 0.4, Math.sin(a) * s * 0.4, s * 0.028, '#ff6b6b', '#ffd2d2', s * 0.012);
  }
  circle(ctx, 0, 0, s * 0.41, undefined, 'rgba(127,208,255,0.35)', s * 0.022);
  ctx.restore();
}

function drawSawBlade(ctx: Ctx, s: number): void {
  ctx.save();
  ctx.translate(s / 2, s / 2);
  const r = s * 0.36;
  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = s * 0.05;
  const teeth = 14;
  for (let i = 0; i < teeth; i++) {
    const a = (i / teeth) * Math.PI * 2;
    const a2 = a + (Math.PI / teeth) * 0.42;
    const a3 = a + (Math.PI / teeth) * 0.94;
    poly(ctx, [[Math.cos(a) * r, Math.sin(a) * r], [Math.cos(a2) * (r + s * 0.105), Math.sin(a2) * (r + s * 0.105)], [Math.cos(a3) * r, Math.sin(a3) * r]], '#d7e4ec', '#ffffff', s * 0.016);
  }
  ctx.shadowBlur = 0;
  circle(ctx, 0, 0, r, '#7f95a6', '#f5fbff', s * 0.028);
  ctx.strokeStyle = 'rgba(230,244,252,0.7)';
  ctx.lineWidth = s * 0.024;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.66, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.48, a - 0.45, a + 0.45);
    ctx.strokeStyle = 'rgba(20,32,42,0.8)';
    ctx.lineWidth = s * 0.045;
    ctx.stroke();
  }
  circle(ctx, 0, 0, r * 0.24, '#1a2732', '#d7e4ec', s * 0.025);
  circle(ctx, 0, 0, r * 0.09, '#ffb547', '#fff3d6', s * 0.015);
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Public texture bank
// ---------------------------------------------------------------------------

export interface SpriteTextures {
  rock: THREE.Texture;
  crystal: THREE.Texture;
  wall: THREE.Texture;
  base: THREE.Texture;
  airbase: THREE.Texture;
  gate: THREE.Texture;
  glow: THREE.Texture;
  warning: THREE.Texture;
  pipFilled: THREE.Texture;
  pipEmpty: THREE.Texture;
  sawBlade: THREE.Texture;
  roadway: THREE.Texture;
  tarpit: THREE.Texture;
  caltrops: THREE.Texture;
  magnetMine: THREE.Texture;
  turretBases: Record<FrameId, THREE.Texture>;
  turretHeads: Record<WeaponId, THREE.Texture>;
  enemies: Record<EnemyType, THREE.Texture>;
  playerAircraft: THREE.Texture;
  bossComponents: Record<string, THREE.Texture>;
  all: THREE.Texture[];
}

export function createTextures(): SpriteTextures {
  const rock = canvasTex(128, 128, drawRock);
  const crystal = canvasTex(128, 128, drawCrystal);
  const wall = canvasTex(128, 128, drawWall);
  const base = canvasTex(512, 512, drawBase);
  const airbase = canvasTex(512, 384, drawAirbase);
  const gate = canvasTex(128, 128, drawGate);
  const warning = canvasTex(128, 128, drawWarning);
  const pipFilled = canvasTex(64, 64, (ctx, s) => {
    const c = s / 2;
    const g = ctx.createRadialGradient(c, c, 0, c, c, s * 0.4);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.62, 'rgba(255,255,255,0.96)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(c, c, s * 0.42, 0, Math.PI * 2);
    ctx.fill();
  });
  const pipEmpty = canvasTex(64, 64, (ctx, s) => {
    const c = s / 2;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = s * 0.13;
    ctx.beginPath();
    ctx.arc(c, c, s * 0.31, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath();
    ctx.arc(c, c, s * 0.25, 0, Math.PI * 2);
    ctx.fill();
  });
  const sawBlade = canvasTex(128, 128, drawSawBlade);
  const roadway = canvasTex(128, 128, drawRoadway);
  const tarpit = canvasTex(128, 128, drawTarPit);
  const caltrops = canvasTex(128, 128, drawCaltrops);
  const magnetMine = canvasTex(128, 128, drawMagnetMine);
  const glow = canvasTex(64, 64, (ctx, s) => {
    const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, 'rgba(255,255,255,0.85)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.3)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  });
  const turretBases: Record<FrameId, THREE.Texture> = {
    sentry: canvasTex(256, 256, (c, s) => drawTurretBase('sentry', c, s)),
    bastion: canvasTex(256, 256, (c, s) => drawTurretBase('bastion', c, s)),
    aegis: canvasTex(256, 256, (c, s) => drawTurretBase('aegis', c, s)),
  };
  const turretHeads: Record<WeaponId, THREE.Texture> = {
    autocannon: canvasTex(256, 256, (c, s) => drawTurretHead('autocannon', c, s)),
    railcannon: canvasTex(256, 256, (c, s) => drawTurretHead('railcannon', c, s)),
    pulse_laser: canvasTex(256, 256, (c, s) => drawTurretHead('pulse_laser', c, s)),
    plasma_mortar: canvasTex(256, 256, (c, s) => drawTurretHead('plasma_mortar', c, s)),
    flamethrower: canvasTex(256, 256, (c, s) => drawTurretHead('flamethrower', c, s)),
    cryo_emitter: canvasTex(256, 256, (c, s) => drawTurretHead('cryo_emitter', c, s)),
    saw_blades: canvasTex(256, 256, (c, s) => drawTurretHead('saw_blades', c, s)),
    tesla_coil: canvasTex(256, 256, (c, s) => drawTurretHead('tesla_coil', c, s)),
    rocket_battery: canvasTex(256, 256, (c, s) => drawTurretHead('rocket_battery', c, s)),
    ray_gun: canvasTex(256, 256, (c, s) => drawTurretHead('ray_gun', c, s)),
    tornado_tower: canvasTex(256, 256, (c, s) => drawTurretHead('tornado_tower', c, s)),
    lava_coater: canvasTex(256, 256, (c, s) => drawTurretHead('lava_coater', c, s)),
  };
  const enemies: Record<EnemyType, THREE.Texture> = {
    scout: canvasTex(128, 128, drawScout),
    swarm: canvasTex(128, 128, drawSwarm),
    tank: canvasTex(128, 128, drawTank),
    siege: canvasTex(128, 128, drawSiege),
    saboteur: canvasTex(128, 128, drawSaboteur),
    bomber: canvasTex(128, 128, drawBomber),
    colossus: canvasTex(256, 256, drawColossus),
  };
  const playerAircraft = canvasTex(128, 128, drawPlayerAircraft);
  const bossComponents: Record<string, THREE.Texture> = {};
  for (const id of ['engine', 'shield', 'cannon', 'core']) {
    bossComponents[id] = canvasTex(128, 128, (c, s) => drawBossComponent(id, c, s));
  }
  const all = [
    rock,
    crystal,
    wall,
    base,
    airbase,
    gate,
    warning,
    pipFilled,
    pipEmpty,
    sawBlade,
    roadway,
    tarpit,
    caltrops,
    magnetMine,
    glow,
    playerAircraft,
    ...Object.values(turretBases),
    ...Object.values(turretHeads),
    ...Object.values(enemies),
    ...Object.values(bossComponents),
  ];
  return { rock, crystal, wall, base, airbase, gate, warning, pipFilled, pipEmpty, sawBlade, roadway, tarpit, caltrops, magnetMine, glow, turretBases, turretHeads, enemies, playerAircraft, bossComponents, all };
}
