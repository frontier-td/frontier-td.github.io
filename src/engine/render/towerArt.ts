// Redesigned top-down turret, wall-mount and emplacement artwork.
// All sprites are procedural canvases so the game ships without image assets.
// Shared visual language: beveled gunmetal hulls, dark ink outlines, painted
// hazard markings and colour-coded energy accents per weapon/frame.

import type { FrameId, WeaponId } from '../../sim/types';
import {
  type Ctx,
  TAU,
  circle,
  ellipse,
  fillRR,
  glowDot,
  groundShadow,
  hazardStrip,
  lin,
  poly,
  radial,
  regularPoly,
  ringOfBolts,
  rivet,
  rrPath,
  rivets,
  steelBox,
} from './artKit';

const OUT = '#071018';

// ---------------------------------------------------------------------------
// Turret frames (bases)
// ---------------------------------------------------------------------------

export function drawTurretBase(frame: FrameId, ctx: Ctx, s: number): void {
  const c = s / 2;
  ctx.save();
  groundShadow(ctx, c, c + s * 0.02, s * 0.5, s * 0.48, 0.66);
  if (frame === 'bastion') drawBastionBase(ctx, s, c);
  else if (frame === 'aegis') drawAegisBase(ctx, s, c);
  else drawSentryBase(ctx, s, c);
  ctx.restore();
}

function drawSentryBase(ctx: Ctx, s: number, c: number): void {
  const accent = '#5fe3ff';
  const R = s * 0.46;
  const oct = regularPoly(c, c, R, 8, Math.PI / 8);
  poly(
    ctx,
    oct,
    lin(ctx, c - R, c - R, c + R, c + R, [
      [0, '#5b7a8f'],
      [0.38, '#2a4254'],
      [0.75, '#152532'],
      [1, '#0c161f'],
    ]),
    '#8db3c8',
    s * 0.024,
  );
  poly(ctx, regularPoly(c, c, R * 0.94, 8, Math.PI / 8), undefined, 'rgba(190,225,245,0.25)', s * 0.012);

  // Recessed deck plate.
  const R2 = R * 0.82;
  poly(
    ctx,
    regularPoly(c, c, R2, 8, Math.PI / 8),
    lin(ctx, c - R2, c - R2, c + R2, c + R2, [
      [0, '#243b4b'],
      [0.55, '#12212c'],
      [1, '#09131b'],
    ]),
    '#050c12',
    s * 0.028,
  );

  // Radial panel seams with a thin edge highlight.
  for (let i = 0; i < 8; i++) {
    const a = Math.PI / 8 + (i / 8) * TAU;
    const x0 = c + Math.cos(a) * s * 0.255;
    const y0 = c + Math.sin(a) * s * 0.255;
    const x1 = c + Math.cos(a) * R2 * 0.96;
    const y1 = c + Math.sin(a) * R2 * 0.96;
    ctx.strokeStyle = 'rgba(3,9,14,0.8)';
    ctx.lineWidth = s * 0.014;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(130,175,205,0.16)';
    ctx.lineWidth = s * 0.006;
    ctx.beginPath();
    ctx.moveTo(x0 + s * 0.01, y0);
    ctx.lineTo(x1 + s * 0.01, y1);
    ctx.stroke();
  }

  // Four cardinal vent / ammo modules.
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate((i * Math.PI) / 2);
    steelBox(
      ctx,
      s * -0.13,
      s * -0.405,
      s * 0.26,
      s * 0.125,
      s * 0.03,
      lin(ctx, 0, s * -0.405, 0, s * -0.28, [
        [0, '#4b6d83'],
        [0.5, '#223a4b'],
        [1, '#0d1a24'],
      ]),
      OUT,
      s * 0.02,
    );
    for (let j = 0; j < 4; j++) fillRR(ctx, s * (-0.105 + j * 0.055), s * -0.385, s * 0.03, s * 0.085, s * 0.012, '#08121a');
    ctx.save();
    ctx.shadowColor = accent;
    ctx.shadowBlur = s * 0.035;
    fillRR(ctx, s * -0.088, s * -0.312, s * 0.176, s * 0.024, s * 0.012, accent);
    ctx.restore();
    rivet(ctx, s * -0.108, s * -0.302, s * 0.012);
    rivet(ctx, s * 0.108, s * -0.302, s * 0.012);
    ctx.restore();
  }

  // Diagonal bumper blocks.
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate(Math.PI / 4 + (i * Math.PI) / 2);
    steelBox(
      ctx,
      s * -0.062,
      s * -0.462,
      s * 0.124,
      s * 0.1,
      s * 0.025,
      lin(ctx, 0, s * -0.462, 0, s * -0.362, [
        [0, '#7c9db4'],
        [0.5, '#34556a'],
        [1, '#152838'],
      ]),
      OUT,
      s * 0.02,
    );
    rivet(ctx, 0, s * -0.425, s * 0.018, '#e1f2ff');
    ctx.restore();
  }

  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    glowDot(ctx, c + Math.cos(a) * R * 0.87, c + Math.sin(a) * R * 0.87, s * 0.03, accent, '#effdff');
  }

  // Turntable.
  circle(
    ctx,
    c,
    c,
    s * 0.255,
    radial(ctx, c, c, s * 0.255, [
      [0, '#233d50'],
      [0.65, '#0e1d29'],
      [1, '#050c12'],
    ]),
    '#04090e',
    s * 0.036,
  );
  ctx.save();
  ctx.shadowColor = accent;
  ctx.shadowBlur = s * 0.045;
  circle(ctx, c, c, s * 0.232, undefined, accent, s * 0.016);
  ctx.restore();
  circle(ctx, c, c, s * 0.2, undefined, '#35566b', s * 0.018);
  ringOfBolts(ctx, c, c, s * 0.216, 8, s * 0.015, Math.PI / 8, '#d6e8f4');
  circle(
    ctx,
    c,
    c,
    s * 0.158,
    radial(ctx, c - s * 0.04, c - s * 0.04, s * 0.19, [
      [0, '#45657c'],
      [0.5, '#21384a'],
      [1, '#0b1721'],
    ]),
    '#061017',
    s * 0.02,
  );
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    ctx.strokeStyle = 'rgba(6,14,20,0.7)';
    ctx.lineWidth = s * 0.012;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * s * 0.07, c + Math.sin(a) * s * 0.07);
    ctx.lineTo(c + Math.cos(a) * s * 0.15, c + Math.sin(a) * s * 0.15);
    ctx.stroke();
  }
  circle(
    ctx,
    c,
    c,
    s * 0.11,
    radial(ctx, c, c, s * 0.11, [
      [0, '#1c3345'],
      [0.7, '#0b1822'],
      [1, '#060e15'],
    ]),
    '#42657c',
    s * 0.016,
  );
  circle(ctx, c, c, s * 0.05, '#060e14', accent, s * 0.012);
}

function drawBastionBase(ctx: Ctx, s: number, c: number): void {
  const accent = '#ffb648';
  const out = '#080f12';
  const scale = (x: number, y: number): [number, number] => [c + x * s, c + y * s];
  const shell = [
    [-0.335, -0.465],
    [0.335, -0.465],
    [0.465, -0.335],
    [0.465, 0.335],
    [0.335, 0.465],
    [-0.335, 0.465],
    [-0.465, 0.335],
    [-0.465, -0.335],
  ].map(([x, y]) => scale(x, y));
  poly(
    ctx,
    shell,
    lin(ctx, c - s * 0.45, c - s * 0.45, c + s * 0.45, c + s * 0.45, [
      [0, '#6c7a72'],
      [0.34, '#3a4746'],
      [0.72, '#1e282b'],
      [1, '#0f1518'],
    ]),
    '#a9b8aa',
    s * 0.024,
  );
  poly(ctx, shell.map(([x, y]) => [c + (x - c) * 0.93, c + (y - c) * 0.93]), undefined, 'rgba(225,240,230,0.2)', s * 0.012);

  // Inner armoured deck.
  const deck = [
    [-0.26, -0.345],
    [0.26, -0.345],
    [0.345, -0.26],
    [0.345, 0.26],
    [0.26, 0.345],
    [-0.26, 0.345],
    [-0.345, 0.26],
    [-0.345, -0.26],
  ].map(([x, y]) => scale(x, y));
  poly(
    ctx,
    deck,
    lin(ctx, c - s * 0.3, c - s * 0.3, c + s * 0.3, c + s * 0.3, [
      [0, '#2e3d3d'],
      [0.6, '#141e21'],
      [1, '#0a1114'],
    ]),
    'rgba(4,9,11,0.85)',
    s * 0.03,
  );
  ctx.strokeStyle = 'rgba(5,11,12,0.7)';
  ctx.lineWidth = s * 0.016;
  ctx.beginPath();
  ctx.moveTo(c - s * 0.26, c - s * 0.12);
  ctx.lineTo(c, c);
  ctx.lineTo(c + s * 0.26, c + s * 0.12);
  ctx.moveTo(c + s * 0.26, c - s * 0.12);
  ctx.lineTo(c, c);
  ctx.lineTo(c - s * 0.26, c + s * 0.12);
  ctx.stroke();

  hazardStrip(ctx, c - s * 0.2, c - s * 0.425, s * 0.4, s * 0.055, s * 0.05, '#ffb648', '#11181b', s * 0.02);
  hazardStrip(ctx, c - s * 0.2, c + s * 0.37, s * 0.4, s * 0.055, s * 0.05, '#ffb648', '#11181b', s * 0.02);

  // Side ammo / power modules.
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate(side > 0 ? 0 : Math.PI);
    steelBox(
      ctx,
      s * -0.115,
      s * -0.4,
      s * 0.23,
      s * 0.13,
      s * 0.028,
      lin(ctx, 0, s * -0.4, 0, s * -0.27, [
        [0, '#65766a'],
        [0.5, '#33423f'],
        [1, '#121b1d'],
      ]),
      out,
      s * 0.022,
    );
    fillRR(ctx, s * -0.07, s * -0.36, s * 0.14, s * 0.03, s * 0.014, '#0b1315');
    ctx.save();
    ctx.shadowColor = accent;
    ctx.shadowBlur = s * 0.04;
    fillRR(ctx, s * -0.05, s * -0.348, s * 0.1, s * 0.02, s * 0.01, accent);
    ctx.restore();
    rivet(ctx, s * -0.095, s * -0.29, s * 0.014);
    rivet(ctx, s * 0.095, s * -0.29, s * 0.014);
    ctx.restore();
  }

  // Corner bastions.
  for (const [sx, sy] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const) {
    const bx = c + sx * s * 0.345;
    const by = c + sy * s * 0.345;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = s * 0.035;
    ctx.shadowOffsetY = s * 0.012;
    steelBox(
      ctx,
      bx - s * 0.105,
      by - s * 0.105,
      s * 0.21,
      s * 0.21,
      s * 0.04,
      lin(ctx, bx - s * 0.1, by - s * 0.1, bx + s * 0.1, by + s * 0.1, [
        [0, '#7d8f84'],
        [0.45, '#41514c'],
        [1, '#172224'],
      ]),
      '#070d0f',
      s * 0.026,
    );
    ctx.restore();
    fillRR(
      ctx,
      bx - s * 0.062,
      by - s * 0.062,
      s * 0.124,
      s * 0.124,
      s * 0.022,
      lin(ctx, bx - s * 0.06, by - s * 0.06, bx + s * 0.06, by + s * 0.06, [
        [0, '#3c4d47'],
        [1, '#131d1e'],
      ]),
      'rgba(0,0,0,0.55)',
      s * 0.016,
    );
    ctx.save();
    ctx.translate(bx, by);
    ctx.scale(sx, sy);
    poly(ctx, [[s * 0.07, s * -0.105], [s * 0.105, s * -0.105], [s * 0.105, s * -0.07]], accent, '#3b2a0c', s * 0.012);
    ctx.restore();
    rivets(
      ctx,
      [
        [bx - s * 0.078, by - s * 0.078],
        [bx + s * 0.078, by - s * 0.078],
        [bx + s * 0.078, by + s * 0.078],
        [bx - s * 0.078, by + s * 0.078],
      ],
      s * 0.014,
      '#dbe6da',
    );
    glowDot(ctx, bx, by, s * 0.028, accent, '#fff3d6');
  }

  // Heavy bolted turntable.
  circle(
    ctx,
    c,
    c,
    s * 0.27,
    radial(ctx, c, c, s * 0.27, [
      [0, '#2e3f3e'],
      [0.7, '#111a1c'],
      [1, '#070c0e'],
    ]),
    '#040809',
    s * 0.05,
  );
  ctx.save();
  ctx.shadowColor = accent;
  ctx.shadowBlur = s * 0.05;
  circle(ctx, c, c, s * 0.242, undefined, accent, s * 0.016);
  ctx.restore();
  circle(ctx, c, c, s * 0.215, undefined, '#5d6f66', s * 0.026);
  ringOfBolts(ctx, c, c, s * 0.23, 12, s * 0.016, 0, '#e7ecdf');
  circle(
    ctx,
    c,
    c,
    s * 0.17,
    radial(ctx, c - s * 0.04, c - s * 0.04, s * 0.2, [
      [0, '#55675f'],
      [0.5, '#263633'],
      [1, '#0c1515'],
    ]),
    '#060d0e',
    s * 0.022,
  );
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    ctx.strokeStyle = 'rgba(4,9,10,0.75)';
    ctx.lineWidth = s * 0.012;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * s * 0.075, c + Math.sin(a) * s * 0.075);
    ctx.lineTo(c + Math.cos(a) * s * 0.16, c + Math.sin(a) * s * 0.16);
    ctx.stroke();
  }
  circle(
    ctx,
    c,
    c,
    s * 0.118,
    radial(ctx, c, c, s * 0.118, [
      [0, '#263633'],
      [0.72, '#0e1818'],
      [1, '#070c0d'],
    ]),
    '#63766b',
    s * 0.018,
  );
  circle(ctx, c, c, s * 0.052, '#0b1212', accent, s * 0.014);
}

function drawAegisBase(ctx: Ctx, s: number, c: number): void {
  const accent = '#9f8cff';
  const R = s * 0.455;
  poly(
    ctx,
    regularPoly(c, c, R, 8, Math.PI / 8),
    lin(ctx, c - R, c - R, c + R, c + R, [
      [0, '#6d6aa8'],
      [0.34, '#3a376c'],
      [0.72, '#1d1b3e'],
      [1, '#0c0b1c'],
    ]),
    '#b3adea',
    s * 0.024,
  );
  poly(ctx, regularPoly(c, c, R * 0.935, 8, Math.PI / 8), undefined, 'rgba(220,215,255,0.25)', s * 0.012);

  const R2 = R * 0.8;
  poly(
    ctx,
    regularPoly(c, c, R2, 8, Math.PI / 8),
    lin(ctx, c - R2, c - R2, c + R2, c + R2, [
      [0, '#23224d'],
      [0.55, '#11102a'],
      [1, '#070614'],
    ]),
    'rgba(4,3,12,0.85)',
    s * 0.028,
  );

  // Four projecting shield fins.
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate(Math.PI / 4 + (i * Math.PI) / 2);
    poly(
      ctx,
      [
        [s * -0.075, s * -0.275],
        [s * -0.095, s * -0.38],
        [0, s * -0.485],
        [s * 0.095, s * -0.38],
        [s * 0.075, s * -0.275],
      ],
      lin(ctx, 0, s * -0.485, 0, s * -0.275, [
        [0, '#c9c2ff'],
        [0.35, '#6e68c9'],
        [1, '#2a2858'],
      ]),
      '#0a081a',
      s * 0.024,
    );
    ctx.save();
    ctx.shadowColor = accent;
    ctx.shadowBlur = s * 0.05;
    poly(ctx, [[s * -0.03, s * -0.31], [0, s * -0.44], [s * 0.03, s * -0.31], [0, s * -0.34]], accent, '#efeaff', s * 0.012);
    ctx.restore();
    rivet(ctx, 0, s * -0.362, s * 0.016, '#e9e4ff');
    ctx.restore();
  }

  // Capacitor nodes and glowing circuit traces.
  ctx.save();
  ctx.shadowColor = accent;
  ctx.shadowBlur = s * 0.03;
  for (let i = 0; i < 8; i++) {
    const a = Math.PI / 8 + (i / 8) * TAU;
    const nx = c + Math.cos(a) * s * 0.36;
    const ny = c + Math.sin(a) * s * 0.36;
    const ax = c + Math.cos(a) * s * 0.26;
    const ay = c + Math.sin(a) * s * 0.26;
    const mx = c + Math.cos(a) * s * 0.31;
    const my = c + Math.sin(a) * s * 0.31;
    ctx.strokeStyle = 'rgba(170,152,255,0.8)';
    ctx.lineWidth = s * 0.013;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(mx, my);
    ctx.lineTo(nx, ny);
    ctx.stroke();
    ctx.save();
    ctx.translate(nx, ny);
    ctx.rotate(a + Math.PI / 4);
    poly(ctx, [[s * -0.04, 0], [0, s * -0.04], [s * 0.04, 0], [0, s * 0.04]], '#1b1840', accent, s * 0.014);
    ctx.restore();
    glowDot(ctx, nx, ny, s * 0.026, accent, '#f4f0ff');
  }
  ctx.restore();

  circle(
    ctx,
    c,
    c,
    s * 0.265,
    radial(ctx, c, c, s * 0.265, [
      [0, '#2a2858'],
      [0.65, '#131232'],
      [1, '#060512'],
    ]),
    '#04030c',
    s * 0.04,
  );
  ctx.save();
  ctx.shadowColor = accent;
  ctx.shadowBlur = s * 0.05;
  circle(ctx, c, c, s * 0.238, undefined, accent, s * 0.016);
  ctx.restore();
  circle(ctx, c, c, s * 0.21, undefined, '#8078c9', s * 0.014);
  ringOfBolts(ctx, c, c, s * 0.224, 8, s * 0.015, Math.PI / 8, '#e6e2ff');
  circle(
    ctx,
    c,
    c,
    s * 0.172,
    radial(ctx, c - s * 0.04, c - s * 0.04, s * 0.2, [
      [0, '#4d4a94'],
      [0.5, '#27265c'],
      [1, '#0e0d28'],
    ]),
    '#080716',
    s * 0.02,
  );
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    ctx.strokeStyle = 'rgba(175,158,255,0.8)';
    ctx.lineWidth = s * 0.014;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * s * 0.085, c + Math.sin(a) * s * 0.085);
    ctx.lineTo(c + Math.cos(a) * s * 0.15, c + Math.sin(a) * s * 0.15);
    ctx.stroke();
  }
  circle(
    ctx,
    c,
    c,
    s * 0.11,
    radial(ctx, c, c, s * 0.11, [
      [0, '#26245e'],
      [0.72, '#100f2e'],
      [1, '#070614'],
    ]),
    '#8d84dd',
    s * 0.016,
  );
  poly(
    ctx,
    [
      [c, c - s * 0.06],
      [c + s * 0.035, c],
      [c, c + s * 0.06],
      [c - s * 0.035, c],
    ],
    radial(ctx, c, c, s * 0.06, [
      [0, '#ffffff'],
      [0.4, '#d8ccff'],
      [1, '#7b5cff'],
    ]),
    '#2a2060',
    s * 0.012,
  );
  glowDot(ctx, c, c, s * 0.05, accent, '#ffffff');
}

// ---------------------------------------------------------------------------
// Turret heads (all drawn pointing right from the canvas centre)
// ---------------------------------------------------------------------------

export function drawTurretHead(weapon: WeaponId, ctx: Ctx, s: number): void {
  ctx.save();
  ctx.translate(s / 2, s / 2);
  switch (weapon) {
    case 'autocannon':
      drawAutocannonHead(ctx, s);
      break;
    case 'railcannon':
      drawRailcannonHead(ctx, s);
      break;
    case 'pulse_laser':
      drawPulseLaserHead(ctx, s);
      break;
    case 'plasma_mortar':
      drawPlasmaMortarHead(ctx, s);
      break;
    case 'flamethrower':
      drawFlamethrowerHead(ctx, s);
      break;
    case 'cryo_emitter':
      drawCryoEmitterHead(ctx, s);
      break;
    case 'saw_blades':
      drawSawBladesHead(ctx, s);
      break;
    case 'tesla_coil':
      drawTeslaCoilHead(ctx, s);
      break;
    case 'rocket_battery':
      drawRocketBatteryHead(ctx, s);
      break;
    case 'ray_gun':
      drawRayGunHead(ctx, s);
      break;
    case 'tornado_tower':
      drawTornadoTowerHead(ctx, s);
      break;
    case 'lava_coater':
      drawLavaCoaterHead(ctx, s);
      break;
    default:
      drawAutocannonHead(ctx, s);
  }
  ctx.restore();
}

function drawAutocannonHead(ctx: Ctx, s: number): void {
  const out = '#061019';
  // Rear ammo drum.
  steelBox(
    ctx,
    s * -0.215,
    s * -0.135,
    s * 0.13,
    s * 0.27,
    s * 0.05,
    lin(ctx, s * -0.215, 0, s * -0.085, 0, [
      [0, '#7b99ad'],
      [0.45, '#324c5e'],
      [1, '#0f1b25'],
    ]),
    out,
    s * 0.026,
  );
  hazardStrip(ctx, s * -0.205, s * -0.1, s * 0.032, s * 0.2, s * 0.028, '#ffb648', '#121a21', s * 0.012);
  rivets(ctx, [[s * -0.115, s * -0.1], [s * -0.115, s * 0.1]], s * 0.014);
  // Brass feed belt.
  for (let i = 0; i < 5; i++) {
    fillRR(ctx, s * (-0.1 + i * 0.03), s * -0.05, s * 0.02, s * 0.1, s * 0.006, i % 2 ? '#e3b959' : '#b58537', '#3b2a10', s * 0.008);
  }
  // Receiver block.
  steelBox(
    ctx,
    s * -0.125,
    s * -0.16,
    s * 0.24,
    s * 0.32,
    s * 0.06,
    lin(ctx, s * -0.125, s * -0.16, s * 0.115, s * 0.16, [
      [0, '#98b8cb'],
      [0.36, '#48697e'],
      [0.75, '#1d3140'],
      [1, '#0d1820'],
    ]),
    out,
    s * 0.03,
  );
  // Raised mantlet plate.
  steelBox(
    ctx,
    s * -0.045,
    s * -0.138,
    s * 0.155,
    s * 0.276,
    s * 0.045,
    lin(ctx, 0, s * -0.138, 0, s * 0.138, [
      [0, '#b3cfdf'],
      [0.32, '#5d7f95'],
      [0.75, '#27404f'],
      [1, '#12222d'],
    ]),
    '#0a1721',
    s * 0.024,
  );
  hazardStrip(ctx, s * -0.108, s * -0.125, s * 0.042, s * 0.11, s * 0.03, '#ffb648', '#111921', s * 0.01);
  fillRR(ctx, s * -0.108, s * 0.025, s * 0.042, s * 0.1, s * 0.01, '#13232f', '#4f6f85', s * 0.012);
  fillRR(ctx, s * -0.098, s * 0.04, s * 0.022, s * 0.07, s * 0.006, '#5fe3ff');
  // Sighting optic.
  steelBox(ctx, s * -0.035, s * -0.115, s * 0.08, s * 0.06, s * 0.018, '#142430', out, s * 0.016, false);
  glowDot(ctx, s * 0.003, s * -0.085, s * 0.03, '#ff9b4a', '#fff1da');
  rivets(
    ctx,
    [
      [s * -0.1, s * -0.138],
      [s * -0.1, s * 0.138],
      [s * 0.075, s * -0.12],
      [s * 0.075, s * 0.12],
    ],
    s * 0.013,
  );
  // Cooling jackets, barrels and muzzle brakes.
  for (const side of [-1, 1]) {
    const y = side * s * 0.08;
    steelBox(
      ctx,
      s * 0.055,
      y - s * 0.057,
      s * 0.165,
      s * 0.114,
      s * 0.036,
      lin(ctx, 0, y - s * 0.057, 0, y + s * 0.057, [
        [0, '#7d9eb2'],
        [0.45, '#314c5d'],
        [1, '#0e1a23'],
      ]),
      out,
      s * 0.024,
    );
    for (let i = 0; i < 3; i++) fillRR(ctx, s * (0.08 + i * 0.042), y - s * 0.04, s * 0.015, s * 0.08, s * 0.006, '#08131b');
    steelBox(
      ctx,
      s * 0.195,
      y - s * 0.035,
      s * 0.19,
      s * 0.07,
      s * 0.02,
      lin(ctx, 0, y - s * 0.035, 0, y + s * 0.035, [
        [0, '#b0cbdb'],
        [0.32, '#5a7b90'],
        [0.78, '#213646'],
        [1, '#0f1c26'],
      ]),
      out,
      s * 0.022,
    );
    fillRR(ctx, s * 0.21, y - s * 0.023, s * 0.155, s * 0.011, s * 0.005, 'rgba(225,243,252,0.55)');
    steelBox(
      ctx,
      s * 0.35,
      y - s * 0.057,
      s * 0.09,
      s * 0.114,
      s * 0.028,
      lin(ctx, 0, y - s * 0.057, 0, y + s * 0.057, [
        [0, '#9ab8ca'],
        [0.45, '#3b5668'],
        [1, '#12212c'],
      ]),
      out,
      s * 0.022,
    );
    for (const x of [0.374, 0.404]) fillRR(ctx, s * x, y - s * 0.043, s * 0.017, s * 0.086, s * 0.006, '#07121a');
    glowDot(ctx, s * 0.442, y, s * 0.025, '#ffb648', '#fff6e0');
  }
  steelBox(
    ctx,
    s * 0.05,
    s * -0.028,
    s * 0.175,
    s * 0.056,
    s * 0.018,
    lin(ctx, 0, s * -0.028, 0, s * 0.028, [
      [0, '#94b3c6'],
      [0.5, '#3d5b6e'],
      [1, '#152531'],
    ]),
    out,
    s * 0.018,
    false,
  );
}

function drawRailcannonHead(ctx: Ctx, s: number): void {
  const out = '#060f1a';
  // Capacitor housing.
  steelBox(
    ctx,
    s * -0.215,
    s * -0.165,
    s * 0.225,
    s * 0.33,
    s * 0.065,
    lin(ctx, s * -0.215, s * -0.165, s * 0.01, s * 0.165, [
      [0, '#a7c3d8'],
      [0.32, '#4c6691'],
      [0.72, '#1c2b4c'],
      [1, '#0a1224'],
    ]),
    out,
    s * 0.03,
  );
  for (let i = 0; i < 4; i++) fillRR(ctx, s * -0.198, s * (-0.125 + i * 0.066), s * 0.06, s * 0.036, s * 0.012, '#070e1a', '#3f5680', s * 0.012);
  hazardStrip(ctx, s * -0.2, s * 0.098, s * 0.13, s * 0.04, s * 0.03, '#ffb648', '#101827', s * 0.012);
  // Capacitor orb.
  circle(
    ctx,
    s * -0.075,
    0,
    s * 0.112,
    undefined,
    '#6d8aa8',
    s * 0.022,
  );
  circle(
    ctx,
    s * -0.075,
    0,
    s * 0.098,
    radial(ctx, s * -0.075, 0, s * 0.1, [
      [0, '#fff0c4'],
      [0.28, '#ffb648'],
      [0.65, '#a85a1f'],
      [1, '#2a1608'],
    ], 0, s * -0.095, -s * 0.03),
    out,
    s * 0.018,
  );
  glowDot(ctx, s * -0.075, 0, s * 0.05, '#ffb648', '#fff7e2');
  ringOfBolts(ctx, s * -0.075, 0, s * 0.108, 6, s * 0.012, Math.PI / 6, '#d7e7f5');
  // Twin rails.
  for (const side of [-1, 1]) {
    const y = side * s * 0.092;
    steelBox(
      ctx,
      0,
      y - s * 0.032,
      s * 0.47,
      s * 0.064,
      s * 0.02,
      lin(ctx, 0, y - s * 0.032, 0, y + s * 0.032, [
        [0, '#b3d0e2'],
        [0.35, '#5c7d96'],
        [0.8, '#22384b'],
        [1, '#0e1c28'],
      ]),
      out,
      s * 0.022,
    );
    fillRR(ctx, s * 0.03, y + (side < 0 ? s * 0.022 : s * -0.037), s * 0.4, s * 0.014, s * 0.006, 'rgba(5,12,20,0.8)');
    steelBox(
      ctx,
      s * 0.415,
      y - s * 0.052,
      s * 0.055,
      s * 0.104,
      s * 0.02,
      lin(ctx, 0, y - s * 0.052, 0, y + s * 0.052, [
        [0, '#9dbbcf'],
        [0.5, '#3a566c'],
        [1, '#12212d'],
      ]),
      out,
      s * 0.022,
    );
    glowDot(ctx, s * 0.452, y, s * 0.022, '#ffb648', '#fff2d0');
  }
  // Glowing acceleration channel.
  fillRR(
    ctx,
    s * 0.02,
    s * -0.04,
    s * 0.4,
    s * 0.08,
    s * 0.03,
    lin(ctx, 0, s * -0.04, 0, s * 0.04, [
      [0, '#3a1e08'],
      [0.5, '#ffb648'],
      [1, '#3a1e08'],
    ]),
    out,
    s * 0.02,
  );
  ctx.save();
  ctx.shadowColor = '#ffb648';
  ctx.shadowBlur = s * 0.06;
  fillRR(
    ctx,
    s * 0.05,
    s * -0.014,
    s * 0.35,
    s * 0.028,
    s * 0.014,
    lin(ctx, s * 0.05, 0, s * 0.4, 0, [
      [0, 'rgba(255,220,150,0.4)'],
      [0.3, '#fff0c8'],
      [0.7, '#ffcf7a'],
      [1, 'rgba(255,220,150,0.4)'],
    ]),
  );
  ctx.restore();
  // Accelerator coils.
  for (const x of [0.095, 0.185, 0.275, 0.36]) {
    steelBox(
      ctx,
      s * (x - 0.026),
      s * -0.125,
      s * 0.052,
      s * 0.25,
      s * 0.018,
      lin(ctx, 0, s * -0.125, 0, s * 0.125, [
        [0, '#a2c0d5'],
        [0.4, '#46657e'],
        [1, '#122231'],
      ]),
      out,
      s * 0.022,
    );
    ctx.save();
    ctx.shadowColor = '#ffb648';
    ctx.shadowBlur = s * 0.035;
    fillRR(ctx, s * (x - 0.007), s * -0.105, s * 0.014, s * 0.21, s * 0.007, '#ffcf7a');
    ctx.restore();
    rivets(ctx, [[s * x, s * -0.1], [s * x, s * 0.1]], s * 0.012);
  }
  // Shoulder braces.
  for (const side of [-1, 1]) {
    poly(
      ctx,
      [
        [s * 0.01, side * s * 0.115],
        [s * 0.06, side * s * 0.09],
        [s * 0.06, side * s * 0.045],
        [s * 0.01, side * s * 0.07],
      ],
      '#314b60',
      out,
      s * 0.02,
    );
  }
}

function drawPulseLaserHead(ctx: Ctx, s: number): void {
  const out = '#061019';
  // Rear power cell.
  steelBox(
    ctx,
    s * -0.215,
    s * -0.145,
    s * 0.165,
    s * 0.29,
    s * 0.06,
    lin(ctx, s * -0.215, s * -0.145, s * -0.05, s * 0.145, [
      [0, '#8fc9e6'],
      [0.35, '#35698a'],
      [0.75, '#173549'],
      [1, '#0a1a26'],
    ]),
    out,
    s * 0.03,
  );
  for (const y of [-0.085, 0.085]) {
    fillRR(ctx, s * -0.2, s * y - s * 0.022, s * 0.135, s * 0.044, s * 0.016, '#0a1a24', '#376d8d', s * 0.014);
    ctx.save();
    ctx.shadowColor = '#5fe3ff';
    ctx.shadowBlur = s * 0.04;
    fillRR(ctx, s * -0.19, s * y - s * 0.009, s * 0.115, s * 0.018, s * 0.009, '#6fe8ff');
    ctx.restore();
  }
  rivets(
    ctx,
    [
      [s * -0.19, s * -0.115],
      [s * -0.19, s * 0.115],
      [s * -0.075, s * -0.115],
      [s * -0.075, s * 0.115],
    ],
    s * 0.013,
  );
  // Heat sink fins.
  for (let i = 0; i < 5; i++) {
    const x = s * (-0.055 + i * 0.046);
    fillRR(
      ctx,
      x,
      s * -0.205,
      s * 0.026,
      s * 0.055,
      s * 0.008,
      lin(ctx, 0, s * -0.205, 0, s * -0.15, [
        [0, '#6d90a8'],
        [1, '#223a4c'],
      ]),
      out,
      s * 0.016,
    );
    fillRR(
      ctx,
      x,
      s * 0.15,
      s * 0.026,
      s * 0.055,
      s * 0.008,
      lin(ctx, 0, s * 0.15, 0, s * 0.205, [
        [0, '#223a4c'],
        [1, '#0d1a24'],
      ]),
      out,
      s * 0.016,
    );
  }
  // Main housing.
  steelBox(
    ctx,
    s * -0.085,
    s * -0.17,
    s * 0.235,
    s * 0.34,
    s * 0.075,
    lin(ctx, s * -0.085, s * -0.17, s * 0.15, s * 0.17, [
      [0, '#b6d6e8'],
      [0.32, '#5a8199'],
      [0.72, '#233d50'],
      [1, '#0f1e29'],
    ]),
    out,
    s * 0.032,
  );
  poly(
    ctx,
    [
      [s * -0.045, s * -0.145],
      [s * 0.125, s * -0.095],
      [s * 0.125, s * 0.095],
      [s * -0.045, s * 0.145],
      [s * 0.01, 0],
    ],
    lin(ctx, s * -0.045, s * -0.145, s * 0.125, s * 0.145, [
      [0, '#d9f0fb'],
      [0.35, '#6d95b0'],
      [1, '#2a465b'],
    ]),
    '#0b1c28',
    s * 0.024,
  );
  for (const x of [0.005, 0.065]) {
    ctx.save();
    ctx.shadowColor = '#5fe3ff';
    ctx.shadowBlur = s * 0.04;
    fillRR(ctx, s * (x - 0.012), s * -0.11, s * 0.024, s * 0.22, s * 0.012, '#7ceaff');
    ctx.restore();
  }
  glowDot(ctx, s * -0.005, 0, s * 0.03, '#5fe3ff', '#f0fdff');
  // Barrel.
  steelBox(
    ctx,
    s * 0.12,
    s * -0.064,
    s * 0.245,
    s * 0.128,
    s * 0.036,
    lin(ctx, 0, s * -0.064, 0, s * 0.064, [
      [0, '#c4e2f2'],
      [0.3, '#5f8aa5'],
      [0.75, '#213f54'],
      [1, '#0f1f2c'],
    ]),
    out,
    s * 0.026,
  );
  for (const x of [0.17, 0.24, 0.31]) {
    ctx.save();
    ctx.shadowColor = '#5fe3ff';
    ctx.shadowBlur = s * 0.05;
    fillRR(ctx, s * (x - 0.012), s * -0.07, s * 0.024, s * 0.14, s * 0.01, '#79ebff');
    ctx.restore();
    rivet(ctx, s * x, s * -0.04, s * 0.011, '#e9fbff');
    rivet(ctx, s * x, s * 0.04, s * 0.011, '#e9fbff');
  }
  fillRR(ctx, s * 0.13, s * -0.036, s * 0.2, s * 0.012, s * 0.006, 'rgba(225,248,255,0.55)');
  // Focusing prongs.
  for (const side of [-1, 1]) {
    poly(
      ctx,
      [
        [s * 0.12, side * s * 0.115],
        [s * 0.33, side * s * 0.145],
        [s * 0.43, side * s * 0.085],
        [s * 0.45, side * s * 0.045],
        [s * 0.33, side * s * 0.098],
        [s * 0.12, side * s * 0.075],
      ],
      lin(ctx, s * 0.12, 0, s * 0.45, 0, [
        [0, '#87adc6'],
        [0.5, '#3e6078'],
        [1, '#1a3243'],
      ]),
      out,
      s * 0.022,
    );
    ctx.save();
    ctx.shadowColor = '#5fe3ff';
    ctx.shadowBlur = s * 0.04;
    fillRR(ctx, s * 0.385, side * s * 0.086 - s * 0.012, s * 0.05, s * 0.024, s * 0.012, '#7ceaff');
    ctx.restore();
  }
  // Focusing lens.
  circle(
    ctx,
    s * 0.405,
    0,
    s * 0.088,
    lin(ctx, 0, s * -0.088, 0, s * 0.088, [
      [0, '#a9c9dc'],
      [0.45, '#43657c'],
      [1, '#122433'],
    ]),
    out,
    s * 0.026,
  );
  ctx.save();
  ctx.shadowColor = '#5fe3ff';
  ctx.shadowBlur = s * 0.07;
  circle(
    ctx,
    s * 0.405,
    0,
    s * 0.066,
    radial(ctx, s * 0.405, 0, s * 0.066, [
      [0, '#ffffff'],
      [0.3, '#b6f4ff'],
      [0.7, '#3fc0e8'],
      [1, '#0f4b70'],
    ]),
    '#e9fdff',
    s * 0.014,
  );
  ctx.restore();
  glowDot(ctx, s * 0.405, 0, s * 0.05, '#5fe3ff', '#ffffff');
}

function drawPlasmaMortarHead(ctx: Ctx, s: number): void {
  const out = '#0a0a1c';
  // Rear capacitor block.
  steelBox(
    ctx,
    s * -0.215,
    s * -0.165,
    s * 0.2,
    s * 0.33,
    s * 0.065,
    lin(ctx, s * -0.215, s * -0.165, s * -0.015, s * 0.165, [
      [0, '#b3b2ec'],
      [0.32, '#5a5fa8'],
      [0.72, '#2a2d63'],
      [1, '#11132e'],
    ]),
    out,
    s * 0.03,
  );
  circle(
    ctx,
    s * -0.105,
    0,
    s * 0.108,
    undefined,
    '#6f6bc4',
    s * 0.022,
  );
  circle(
    ctx,
    s * -0.105,
    0,
    s * 0.092,
    radial(ctx, s * -0.105, 0, s * 0.092, [
      [0, '#fbf3ff'],
      [0.3, '#d9a8ff'],
      [0.65, '#7b3fd0'],
      [1, '#241040'],
    ]),
    out,
    s * 0.018,
  );
  glowDot(ctx, s * -0.105, 0, s * 0.06, '#c77dff', '#ffffff');
  for (const y of [-0.122, 0.122]) {
    ctx.save();
    ctx.shadowColor = '#c77dff';
    ctx.shadowBlur = s * 0.035;
    fillRR(ctx, s * -0.19, s * y - s * 0.014, s * 0.07, s * 0.028, s * 0.012, '#c77dff');
    ctx.restore();
  }
  // Main tube.
  steelBox(
    ctx,
    s * -0.03,
    s * -0.118,
    s * 0.385,
    s * 0.236,
    s * 0.06,
    lin(ctx, 0, s * -0.118, 0, s * 0.118, [
      [0, '#a8bdf2'],
      [0.3, '#4e5a9c'],
      [0.7, '#242a58'],
      [1, '#0e1128'],
    ]),
    out,
    s * 0.03,
  );
  fillRR(
    ctx,
    s * 0.02,
    s * -0.052,
    s * 0.31,
    s * 0.104,
    s * 0.03,
    lin(ctx, 0, s * -0.052, 0, s * 0.052, [
      [0, '#1d1440'],
      [0.5, '#6d3fc0'],
      [1, '#1d1440'],
    ]),
    '#0a0820',
    s * 0.018,
  );
  ctx.save();
  ctx.shadowColor = '#c77dff';
  ctx.shadowBlur = s * 0.06;
  fillRR(
    ctx,
    s * 0.045,
    s * -0.02,
    s * 0.26,
    s * 0.04,
    s * 0.02,
    lin(ctx, s * 0.045, 0, s * 0.305, 0, [
      [0, 'rgba(200,150,255,0.35)'],
      [0.35, '#ead4ff'],
      [0.65, '#c77dff'],
      [1, 'rgba(200,150,255,0.35)'],
    ]),
  );
  ctx.restore();
  // Containment rings.
  for (const x of [0.06, 0.165, 0.27]) {
    steelBox(
      ctx,
      s * (x - 0.027),
      s * -0.155,
      s * 0.054,
      s * 0.31,
      s * 0.02,
      lin(ctx, 0, s * -0.155, 0, s * 0.155, [
        [0, '#c6c4f4'],
        [0.4, '#6267b4'],
        [1, '#1b1f4c'],
      ]),
      out,
      s * 0.022,
    );
    ctx.save();
    ctx.shadowColor = '#c77dff';
    ctx.shadowBlur = s * 0.04;
    fillRR(ctx, s * (x - 0.008), s * -0.132, s * 0.016, s * 0.264, s * 0.008, '#c77dff');
    ctx.restore();
    rivets(ctx, [[s * x, s * -0.128], [s * x, s * 0.128]], s * 0.012, '#f0ecff');
  }
  // Flared muzzle.
  steelBox(
    ctx,
    s * 0.33,
    s * -0.155,
    s * 0.115,
    s * 0.31,
    s * 0.04,
    lin(ctx, 0, s * -0.155, 0, s * 0.155, [
      [0, '#b8b6ec'],
      [0.4, '#565ca6'],
      [1, '#171b44'],
    ]),
    out,
    s * 0.026,
  );
  ellipse(
    ctx,
    s * 0.4,
    0,
    s * 0.048,
    s * 0.1,
    0,
    radial(ctx, s * 0.4, 0, s * 0.1, [
      [0, '#ffffff'],
      [0.3, '#e0b0ff'],
      [0.65, '#7d3fd0'],
      [1, '#1d0d38'],
    ]),
    '#0c0820',
    s * 0.022,
  );
  glowDot(ctx, s * 0.405, 0, s * 0.055, '#c77dff', '#ffffff');
  for (const y of [-0.075, 0.075]) {
    ctx.strokeStyle = 'rgba(220,190,255,0.6)';
    ctx.lineWidth = s * 0.012;
    ctx.beginPath();
    ctx.moveTo(s * -0.01, s * y);
    ctx.lineTo(s * 0.3, s * y);
    ctx.stroke();
  }
}

function drawFlamethrowerHead(ctx: Ctx, s: number): void {
  const out = '#130d0a';
  // Pressurised fuel tanks.
  for (const side of [-1, 1]) {
    const ty = side * s * 0.13;
    ctx.strokeStyle = '#7a6a58';
    ctx.lineWidth = s * 0.026;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(s * -0.1, ty);
    ctx.lineTo(s * -0.045, side * s * 0.07);
    ctx.stroke();
    ctx.strokeStyle = '#2c231c';
    ctx.lineWidth = s * 0.012;
    ctx.beginPath();
    ctx.moveTo(s * -0.1, ty);
    ctx.lineTo(s * -0.045, side * s * 0.07);
    ctx.stroke();
    circle(
      ctx,
      s * -0.135,
      ty,
      s * 0.085,
      radial(ctx, s * -0.135, ty, s * 0.09, [
        [0, '#ffd0a0'],
        [0.28, '#ff8a4a'],
        [0.62, '#a84222'],
        [1, '#3a160d'],
      ], 0, s * -0.16, ty - s * 0.03),
      out,
      s * 0.026,
    );
    circle(ctx, s * -0.135, ty, s * 0.07, undefined, 'rgba(30,20,14,0.85)', s * 0.018);
    ctx.strokeStyle = 'rgba(230,235,240,0.75)';
    ctx.lineWidth = s * 0.022;
    ctx.beginPath();
    ctx.moveTo(s * -0.19, ty - s * 0.04);
    ctx.lineTo(s * -0.145, ty + s * 0.06);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(s * -0.125, ty - s * 0.072);
    ctx.lineTo(s * -0.08, ty + s * 0.035);
    ctx.stroke();
    // Valve cap.
    circle(ctx, s * -0.135, ty, s * 0.036, '#2a221c', '#8f8172', s * 0.018);
    glowDot(ctx, s * -0.135, ty, s * 0.02, '#ffb648', '#fff1d6');
  }
  // Housing.
  steelBox(
    ctx,
    s * -0.1,
    s * -0.135,
    s * 0.245,
    s * 0.27,
    s * 0.06,
    lin(ctx, s * -0.1, s * -0.135, s * 0.145, s * 0.135, [
      [0, '#c9a88e'],
      [0.34, '#7c5a45'],
      [0.74, '#3a2a20'],
      [1, '#1a120d'],
    ]),
    out,
    s * 0.03,
  );
  hazardStrip(ctx, s * -0.085, s * -0.122, s * 0.052, s * 0.244, s * 0.042, '#ffb648', '#1a1410', s * 0.016);
  // Pressure gauge.
  circle(
    ctx,
    s * 0.005,
    0,
    s * 0.052,
    radial(ctx, s * 0.005, 0, s * 0.052, [
      [0, '#fff6e0'],
      [0.7, '#d8c7a8'],
      [1, '#6a5840'],
    ]),
    out,
    s * 0.018,
  );
  ctx.strokeStyle = '#d9482b';
  ctx.lineWidth = s * 0.014;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(s * 0.005, 0);
  ctx.lineTo(s * 0.03, s * -0.025);
  ctx.stroke();
  rivets(
    ctx,
    [
      [s * 0.07, s * -0.105],
      [s * 0.07, s * 0.105],
      [s * -0.025, s * -0.108],
      [s * -0.025, s * 0.108],
    ],
    s * 0.013,
  );
  // External fuel line.
  ctx.strokeStyle = '#9a5a2a';
  ctx.lineWidth = s * 0.026;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(s * 0.03, s * -0.092);
  ctx.lineTo(s * 0.325, s * -0.08);
  ctx.stroke();
  ctx.strokeStyle = '#ffb66b';
  ctx.lineWidth = s * 0.01;
  ctx.beginPath();
  ctx.moveTo(s * 0.03, s * -0.096);
  ctx.lineTo(s * 0.325, s * -0.084);
  ctx.stroke();
  // Perforated barrel shroud.
  steelBox(
    ctx,
    s * 0.115,
    s * -0.072,
    s * 0.24,
    s * 0.144,
    s * 0.05,
    lin(ctx, 0, s * -0.072, 0, s * 0.072, [
      [0, '#9a948c'],
      [0.35, '#4d4740'],
      [0.75, '#26211d'],
      [1, '#0e0c0a'],
    ]),
    out,
    s * 0.026,
  );
  for (let i = 0; i < 5; i++) {
    for (const y of [-0.03, 0.03]) circle(ctx, s * (0.16 + i * 0.043), s * y, s * 0.012, '#0c0907', '#6b6258', s * 0.006);
  }
  // Flared nozzle.
  poly(
    ctx,
    [
      [s * 0.33, s * -0.06],
      [s * 0.45, s * -0.098],
      [s * 0.45, s * 0.098],
      [s * 0.33, s * 0.06],
    ],
    lin(ctx, 0, s * -0.1, 0, s * 0.1, [
      [0, '#b9ad9e'],
      [0.45, '#544c43'],
      [1, '#17130f'],
    ]),
    out,
    s * 0.026,
  );
  ellipse(
    ctx,
    s * 0.425,
    0,
    s * 0.028,
    s * 0.07,
    0,
    radial(ctx, s * 0.425, 0, s * 0.07, [
      [0, '#fff6d0'],
      [0.35, '#ffb648'],
      [0.75, '#d84a1a'],
      [1, '#3a1508'],
    ]),
    '#1a0c06',
    s * 0.016,
  );
  // Pilot igniters.
  for (const y of [-0.07, 0.07]) {
    fillRR(ctx, s * 0.33, s * y - s * 0.02, s * 0.035, s * 0.04, s * 0.012, '#2a211a', out, s * 0.014);
    glowDot(ctx, s * 0.438, s * y, s * 0.03, '#ff8a3c', '#fff3d6');
  }
}

function drawCryoEmitterHead(ctx: Ctx, s: number): void {
  const out = '#07121e';
  // Coolant tanks.
  for (const side of [-1, 1]) {
    const ty = side * s * 0.128;
    ctx.strokeStyle = '#7f9fb5';
    ctx.lineWidth = s * 0.024;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(s * -0.115, ty);
    ctx.lineTo(s * -0.06, side * s * 0.07);
    ctx.stroke();
    steelBox(
      ctx,
      s * -0.215,
      ty - s * 0.062,
      s * 0.13,
      s * 0.124,
      s * 0.05,
      lin(ctx, 0, ty - s * 0.06, 0, ty + s * 0.06, [
        [0, '#e8fbff'],
        [0.3, '#8fd9f2'],
        [0.72, '#357e9f'],
        [1, '#0f3248'],
      ]),
      out,
      s * 0.026,
    );
    fillRR(ctx, s * -0.205, ty - s * 0.06, s * 0.022, s * 0.12, s * 0.01, '#2b4e63', out, s * 0.014);
    fillRR(ctx, s * -0.125, ty - s * 0.06, s * 0.022, s * 0.12, s * 0.01, '#2b4e63', out, s * 0.014);
    fillRR(ctx, s * -0.178, ty - s * 0.026, s * 0.07, s * 0.014, s * 0.007, 'rgba(255,255,255,0.55)');
    glowDot(ctx, s * -0.15, ty, s * 0.025, '#8fe9ff', '#f6feff');
  }
  // Housing.
  steelBox(
    ctx,
    s * -0.175,
    s * -0.165,
    s * 0.275,
    s * 0.33,
    s * 0.07,
    lin(ctx, s * -0.175, s * -0.165, s * 0.1, s * 0.165, [
      [0, '#cfebf7'],
      [0.3, '#6b9cb8'],
      [0.72, '#294b63'],
      [1, '#102433'],
    ]),
    out,
    s * 0.03,
  );
  // Frost vents.
  for (const y of [-0.12, 0.12]) {
    fillRR(ctx, s * -0.155, s * y - s * 0.02, s * 0.1, s * 0.04, s * 0.014, '#0c1d29', '#4c7a94', s * 0.014);
    ctx.save();
    ctx.shadowColor = '#8fe9ff';
    ctx.shadowBlur = s * 0.035;
    fillRR(ctx, s * -0.145, s * y - s * 0.008, s * 0.08, s * 0.016, s * 0.008, '#8fe9ff');
    ctx.restore();
  }
  // Core gem set into the housing.
  ctx.save();
  ctx.translate(s * -0.055, 0);
  poly(
    ctx,
    [
      [0, s * -0.075],
      [s * 0.048, 0],
      [0, s * 0.075],
      [s * -0.048, 0],
    ],
    radial(ctx, 0, 0, s * 0.075, [
      [0, '#ffffff'],
      [0.35, '#c8f7ff'],
      [0.75, '#4fbae0'],
      [1, '#144560'],
    ]),
    out,
    s * 0.022,
  );
  poly(ctx, [[0, s * -0.05], [s * 0.028, 0], [0, s * 0.05], [s * -0.028, 0]], '#e9fdff', 'rgba(255,255,255,0.7)', s * 0.01);
  ctx.restore();
  glowDot(ctx, s * -0.055, 0, s * 0.04, '#8fe9ff', '#ffffff');
  // Ribbed barrel.
  steelBox(
    ctx,
    s * 0.07,
    s * -0.08,
    s * 0.225,
    s * 0.16,
    s * 0.045,
    lin(ctx, 0, s * -0.08, 0, s * 0.08, [
      [0, '#d6f1fb'],
      [0.3, '#76a9c3'],
      [0.72, '#2c5068'],
      [1, '#102535'],
    ]),
    out,
    s * 0.026,
  );
  for (const x of [0.115, 0.17, 0.225]) {
    fillRR(
      ctx,
      s * (x - 0.014),
      s * -0.088,
      s * 0.028,
      s * 0.176,
      s * 0.012,
      lin(ctx, 0, s * -0.088, 0, s * 0.088, [
        [0, '#e7fbff'],
        [1, '#2a5f7e'],
      ]),
      out,
      s * 0.018,
    );
  }
  // Curved focusing prongs.
  for (const side of [-1, 1]) {
    poly(
      ctx,
      [
        [s * 0.06, side * s * 0.125],
        [s * 0.24, side * s * 0.165],
        [s * 0.4, side * s * 0.12],
        [s * 0.445, side * s * 0.062],
        [s * 0.395, side * s * 0.082],
        [s * 0.24, side * s * 0.12],
        [s * 0.06, side * s * 0.085],
      ],
      lin(ctx, s * 0.06, 0, s * 0.45, 0, [
        [0, '#b9dcec'],
        [0.5, '#5b89a5'],
        [1, '#24465d'],
      ]),
      out,
      s * 0.022,
    );
    fillRR(ctx, s * 0.24, side * s * 0.12 - s * 0.014, s * 0.045, s * 0.028, s * 0.01, '#1a3c52', out, s * 0.014);
    glowDot(ctx, s * 0.425, side * s * 0.09, s * 0.032, '#8fe9ff', '#ffffff');
  }
  // Central frost crystal.
  ctx.save();
  ctx.translate(s * 0.315, 0);
  ctx.save();
  ctx.shadowColor = '#8fe9ff';
  ctx.shadowBlur = s * 0.08;
  poly(
    ctx,
    [
      [0, s * -0.135],
      [s * 0.105, 0],
      [0, s * 0.135],
      [s * -0.095, 0],
    ],
    lin(ctx, s * -0.09, s * -0.13, s * 0.1, s * 0.13, [
      [0, '#ffffff'],
      [0.35, '#c9f7ff'],
      [0.72, '#56c3e8'],
      [1, '#1b6385'],
    ]),
    '#e6fcff',
    s * 0.024,
  );
  ctx.restore();
  poly(ctx, [[0, s * -0.085], [s * 0.024, 0], [0, s * 0.085], [s * -0.024, 0]], 'rgba(255,255,255,0.45)');
  ctx.strokeStyle = 'rgba(20,74,102,0.55)';
  ctx.lineWidth = s * 0.014;
  ctx.beginPath();
  ctx.moveTo(s * -0.03, 0);
  ctx.lineTo(s * -0.082, 0);
  ctx.moveTo(s * 0.03, 0);
  ctx.lineTo(s * 0.092, 0);
  ctx.stroke();
  ctx.restore();
  glowDot(ctx, s * 0.315, 0, s * 0.06, '#8fe9ff', '#ffffff');
}

function drawSawBladesHead(ctx: Ctx, s: number): void {
  const out = '#060f16';
  // Industrial cradle.
  steelBox(
    ctx,
    s * -0.2,
    s * -0.175,
    s * 0.255,
    s * 0.35,
    s * 0.07,
    lin(ctx, s * -0.2, s * -0.175, s * 0.055, s * 0.175, [
      [0, '#aebfcc'],
      [0.34, '#536c7e'],
      [0.74, '#223440'],
      [1, '#0d1820'],
    ]),
    out,
    s * 0.03,
  );
  hazardStrip(ctx, s * -0.185, s * -0.158, s * 0.17, s * 0.046, s * 0.032, '#f2b84b', '#12191f', s * 0.012);
  // Hydraulic ram along the top edge.
  steelBox(
    ctx,
    s * -0.17,
    s * -0.213,
    s * 0.22,
    s * 0.04,
    s * 0.018,
    lin(ctx, 0, s * -0.213, 0, s * -0.173, [
      [0, '#c3d6e2'],
      [1, '#3f5666'],
    ]),
    out,
    s * 0.016,
  );
  fillRR(ctx, s * -0.06, s * -0.207, s * 0.1, s * 0.028, s * 0.01, '#d99a4a', out, s * 0.012);
  for (let i = 0; i < 3; i++) fillRR(ctx, s * -0.175, s * (-0.06 + i * 0.05), s * 0.06, s * 0.028, s * 0.01, '#08121a', '#3d5566', s * 0.012);
  rivets(
    ctx,
    [
      [s * -0.17, s * 0.11],
      [s * -0.17, s * 0.155],
      [s * 0.03, s * 0.145],
      [s * 0.03, s * -0.13],
    ],
    s * 0.014,
  );
  // Motor hub.
  circle(
    ctx,
    s * 0.055,
    0,
    s * 0.13,
    radial(ctx, s * 0.03, s * -0.03, s * 0.16, [
      [0, '#b4c8d6'],
      [0.45, '#536d80'],
      [1, '#172631'],
    ]),
    out,
    s * 0.028,
  );
  ringOfBolts(ctx, s * 0.055, 0, s * 0.105, 6, s * 0.014, 0, '#eef6fb');
  // Circular saw blade.
  ctx.save();
  ctx.translate(s * 0.17, 0);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = s * 0.05;
  ctx.shadowOffsetY = s * 0.012;
  const r = s * 0.23;
  const teeth = 14;
  for (let i = 0; i < teeth; i++) {
    const a = (i / teeth) * TAU;
    const a2 = a + (Math.PI / teeth) * 0.42;
    const a3 = a + (Math.PI / teeth) * 0.92;
    poly(
      ctx,
      [
        [Math.cos(a) * r, Math.sin(a) * r],
        [Math.cos(a2) * (r + s * 0.062), Math.sin(a2) * (r + s * 0.062)],
        [Math.cos(a3) * r, Math.sin(a3) * r],
      ],
      lin(
        ctx,
        Math.cos(a2) * r,
        Math.sin(a2) * r,
        Math.cos(a2) * (r + s * 0.07),
        Math.sin(a2) * (r + s * 0.07),
        [
          [0, '#f2fafd'],
          [0.55, '#b3c8d6'],
          [1, '#5d7688'],
        ],
      ),
      '#0b161e',
      s * 0.018,
    );
  }
  ctx.restore();
  circle(
    ctx,
    0,
    0,
    r,
    radial(ctx, s * -0.06, s * -0.06, s * 0.32, [
      [0, '#f4fbfe'],
      [0.35, '#b9cfdd'],
      [0.72, '#6c8799'],
      [1, '#2d414f'],
    ]),
    out,
    s * 0.028,
  );
  for (let i = 0; i < 3; i++) {
    ctx.save();
    ctx.rotate((i / 3) * TAU + 0.3);
    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
    ctx.lineWidth = s * 0.02;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.78, -0.55, 0.35);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = s * 0.014;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.6, 0.35, 1.05);
    ctx.stroke();
    ctx.restore();
  }
  for (let i = 0; i < 3; i++) {
    ctx.save();
    ctx.rotate((i / 3) * TAU + 0.85);
    fillRR(ctx, s * 0.075, s * -0.025, s * 0.09, s * 0.05, s * 0.024, '#13222d', '#4d6c80', s * 0.014);
    ctx.restore();
  }
  circle(
    ctx,
    0,
    0,
    s * 0.078,
    lin(ctx, 0, s * -0.078, 0, s * 0.078, [
      [0, '#92aabd'],
      [0.5, '#3e596c'],
      [1, '#142430'],
    ]),
    out,
    s * 0.022,
  );
  ringOfBolts(ctx, 0, 0, s * 0.055, 5, s * 0.012, 0, '#f1f8fc');
  circle(ctx, 0, 0, s * 0.03, '#0a151d', '#f2b84b', s * 0.012);
  ctx.save();
  ctx.shadowColor = 'rgba(220,240,255,0.8)';
  ctx.shadowBlur = s * 0.025;
  ctx.strokeStyle = 'rgba(230,245,255,0.5)';
  ctx.lineWidth = s * 0.012;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(0, 0, r + s * 0.045, -0.5, 0.15);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, r + s * 0.045, 2.2, 2.85);
  ctx.stroke();
  ctx.restore();
  ctx.restore();
}

function drawTeslaCoilHead(ctx: Ctx, s: number): void {
  const out = '#060e16';
  // Armoured base.
  steelBox(
    ctx,
    s * -0.2,
    s * -0.17,
    s * 0.255,
    s * 0.34,
    s * 0.065,
    lin(ctx, s * -0.2, s * -0.17, s * 0.055, s * 0.17, [
      [0, '#a9c2d4'],
      [0.32, '#4f6d84'],
      [0.72, '#21384c'],
      [1, '#0d1926'],
    ]),
    out,
    s * 0.03,
  );
  ctx.save();
  ctx.shadowColor = '#e0a55a';
  ctx.shadowBlur = s * 0.035;
  for (let i = 0; i < 3; i++) fillRR(ctx, s * -0.18, s * (-0.11 + i * 0.085), s * 0.075, s * 0.03, s * 0.012, '#e0a55a');
  ctx.restore();
  // Ceramic insulators.
  for (const y of [-0.125, 0.125]) {
    for (let i = 0; i < 4; i++) fillRR(ctx, s * (-0.085 + i * 0.028), s * y - s * 0.03, s * 0.022, s * 0.06, s * 0.008, i % 2 ? '#d9d2c0' : '#8f8674', out, s * 0.012);
  }
  hazardStrip(ctx, s * -0.165, s * 0.135, s * 0.1, s * 0.026, s * 0.022, '#f2b84b', '#111922', s * 0.008);
  rivets(
    ctx,
    [
      [s * -0.185, s * -0.15],
      [s * -0.185, s * 0.15],
      [s * 0.035, s * -0.15],
      [s * 0.035, s * 0.15],
    ],
    s * 0.013,
  );
  // Terminal knobs for the arcs.
  for (const side of [-1, 1]) {
    circle(ctx, s * 0.2, side * s * 0.155, s * 0.036, lin(ctx, 0, side * s * 0.12, 0, side * s * 0.19, [
      [0, '#c3d6e4'],
      [1, '#3c566a'],
    ]), out, s * 0.018);
    glowDot(ctx, s * 0.2, side * s * 0.155, s * 0.028, '#9fdcff', '#ffffff');
  }
  // Coil body.
  fillRR(ctx, s * -0.01, s * -0.09, s * 0.3, s * 0.18, s * 0.04, '#1a2733', out, s * 0.028);
  for (let i = 0; i < 7; i++) {
    const x = s * (-0.005 + i * 0.041);
    const bulge = Math.sin(((i + 0.5) / 7) * Math.PI) * 0.035;
    steelBox(
      ctx,
      x,
      s * (-0.09 - bulge),
      s * 0.03,
      s * (0.18 + bulge * 2),
      s * 0.012,
      lin(ctx, 0, s * (-0.09 - bulge), 0, s * (0.09 + bulge), [
        [0, '#ffd9a0'],
        [0.3, '#d9954e'],
        [0.7, '#8a4f24'],
        [1, '#3d2210'],
      ]),
      out,
      s * 0.018,
    );
    fillRR(ctx, x + s * 0.006, s * (-0.08 - bulge * 0.7), s * 0.006, s * (0.16 + bulge * 1.4), s * 0.004, 'rgba(255,235,200,0.45)');
  }
  // Electrode housing and orb.
  circle(
    ctx,
    s * 0.34,
    0,
    s * 0.125,
    lin(ctx, 0, s * -0.125, 0, s * 0.125, [
      [0, '#b0c8db'],
      [0.45, '#46647d'],
      [1, '#122334'],
    ]),
    out,
    s * 0.028,
  );
  ringOfBolts(ctx, s * 0.34, 0, s * 0.102, 6, s * 0.013, Math.PI / 6, '#edf8ff');
  ctx.save();
  ctx.shadowColor = '#7fd0ff';
  ctx.shadowBlur = s * 0.09;
  circle(
    ctx,
    s * 0.34,
    0,
    s * 0.088,
    radial(ctx, s * 0.34, 0, s * 0.088, [
      [0, '#ffffff'],
      [0.3, '#c8f0ff'],
      [0.65, '#63b8f0'],
      [1, '#1b4f88'],
    ]),
  );
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,0.6)';
  ctx.lineWidth = s * 0.014;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(s * 0.34, 0, s * 0.05, 0.2, 2.2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(s * 0.34, 0, s * 0.028, 3.4, 5.2);
  ctx.stroke();
  // Crackling arcs.
  const arcs: [number, number, number, number][] = [
    [0.4, -0.02, 0.465, -0.13],
    [0.4, 0.03, 0.465, 0.12],
    [0.31, -0.09, 0.2, -0.155],
    [0.31, 0.09, 0.2, 0.155],
  ];
  ctx.save();
  ctx.shadowColor = '#7fd0ff';
  ctx.shadowBlur = s * 0.045;
  ctx.lineJoin = 'round';
  arcs.forEach(([x0, y0, x1, y1], idx) => {
    const mx = (x0 + x1) / 2 + (idx % 2 ? 0.018 : -0.018);
    const my = (y0 + y1) / 2 + (idx % 2 ? -0.02 : 0.022);
    ctx.strokeStyle = 'rgba(170,225,255,0.5)';
    ctx.lineWidth = s * 0.026;
    ctx.beginPath();
    ctx.moveTo(x0 * s, y0 * s);
    ctx.lineTo(mx * s, my * s);
    ctx.lineTo(x1 * s, y1 * s);
    ctx.stroke();
    ctx.strokeStyle = '#e8f8ff';
    ctx.lineWidth = s * 0.012;
    ctx.beginPath();
    ctx.moveTo(x0 * s, y0 * s);
    ctx.lineTo(mx * s, my * s);
    ctx.lineTo(x1 * s, y1 * s);
    ctx.stroke();
    glowDot(ctx, x1 * s, y1 * s, s * 0.026, '#9fdcff', '#ffffff');
  });
  ctx.restore();
}

function drawRocketBatteryHead(ctx: Ctx, s: number): void {
  const out = '#080f0e';
  // Rear blast shield.
  steelBox(
    ctx,
    s * -0.19,
    s * -0.19,
    s * 0.095,
    s * 0.38,
    s * 0.035,
    lin(ctx, s * -0.19, 0, s * -0.09, 0, [
      [0, '#a8bab0'],
      [0.4, '#566b62'],
      [1, '#1a2723'],
    ]),
    out,
    s * 0.028,
  );
  hazardStrip(ctx, s * -0.18, s * -0.175, s * 0.032, s * 0.35, s * 0.05, '#ffb648', '#111815', s * 0.012);
  rivets(ctx, [[s * -0.125, s * -0.165], [s * -0.125, s * 0.165], [s * -0.125, 0]], s * 0.014);
  // Targeting pod.
  steelBox(ctx, s * -0.155, s * -0.06, s * 0.085, s * 0.12, s * 0.028, '#223430', out, s * 0.018, false);
  glowDot(ctx, s * -0.115, s * -0.02, s * 0.03, '#ff9b4a', '#fff2d8');
  fillRR(ctx, s * -0.145, s * 0.018, s * 0.06, s * 0.016, s * 0.007, '#ffcf7a');
  // Launcher box.
  steelBox(
    ctx,
    s * -0.1,
    s * -0.182,
    s * 0.415,
    s * 0.364,
    s * 0.06,
    lin(ctx, s * -0.1, s * -0.182, s * 0.315, s * 0.182, [
      [0, '#b6c6b3'],
      [0.3, '#61766a'],
      [0.72, '#2a3a34'],
      [1, '#101a17'],
    ]),
    out,
    s * 0.032,
  );
  fillRR(ctx, s * -0.05, s * -0.165, s * 0.015, s * 0.33, s * 0.006, 'rgba(5,12,10,0.55)');
  fillRR(ctx, s * 0.245, s * -0.165, s * 0.015, s * 0.33, s * 0.006, 'rgba(5,12,10,0.55)');
  rivets(
    ctx,
    [
      [s * -0.08, s * -0.16],
      [s * -0.08, s * 0.16],
      [s * 0.285, s * -0.16],
      [s * 0.285, s * 0.16],
    ],
    s * 0.013,
  );
  // 2x2 launch tubes.
  for (const tx of [0.02, 0.175]) {
    for (const ty of [-0.088, 0.088]) {
      circle(
        ctx,
        s * tx,
        s * ty,
        s * 0.078,
        radial(ctx, s * tx, s * ty, s * 0.078, [
          [0, '#0a1110'],
          [0.7, '#101a18'],
          [1, '#24342f'],
        ]),
        out,
        s * 0.024,
      );
      circle(
        ctx,
        s * tx,
        s * ty,
        s * 0.058,
        radial(ctx, s * tx, s * ty, s * 0.058, [
          [0, '#ffb15c'],
          [0.35, '#b8581c'],
          [0.75, '#2a140a'],
          [1, '#0d0806'],
        ]),
        '#3d5148',
        s * 0.016,
      );
      ctx.save();
      ctx.shadowColor = '#ff8a3c';
      ctx.shadowBlur = s * 0.05;
      circle(ctx, s * tx, s * ty, s * 0.03, '#ff9d4a');
      ctx.restore();
      glowDot(ctx, s * tx, s * ty, s * 0.026, '#ffcf7a', '#fff6e0');
    }
  }
  // Loaded rockets protruding from the front.
  for (const ty of [-0.088, 0.088]) {
    steelBox(
      ctx,
      s * 0.29,
      s * ty - s * 0.041,
      s * 0.1,
      s * 0.082,
      s * 0.024,
      lin(ctx, 0, s * ty - s * 0.04, 0, s * ty + s * 0.04, [
        [0, '#dbe2d0'],
        [0.45, '#7d8a76'],
        [1, '#313d34'],
      ]),
      out,
      s * 0.022,
    );
    poly(
      ctx,
      [
        [s * 0.385, s * ty - s * 0.041],
        [s * 0.465, s * ty],
        [s * 0.385, s * ty + s * 0.041],
      ],
      lin(ctx, s * 0.385, s * ty, s * 0.465, s * ty, [
        [0, '#ffd9a0'],
        [0.45, '#ff9b4a'],
        [1, '#d44d1e'],
      ]),
      out,
      s * 0.022,
    );
    fillRR(ctx, s * 0.38, s * ty - s * 0.043, s * 0.02, s * 0.086, s * 0.008, '#f2b84b', out, s * 0.012);
    glowDot(ctx, s * 0.44, s * ty, s * 0.026, '#ff8a3c', '#fff4dc');
  }
}

function drawRayGunHead(ctx: Ctx, s: number): void {
  const out = '#06110d';
  // Rear power pack.
  steelBox(
    ctx,
    s * -0.215,
    s * -0.14,
    s * 0.175,
    s * 0.28,
    s * 0.06,
    lin(ctx, s * -0.215, s * -0.14, s * -0.04, s * 0.14, [
      [0, '#b0cbbd'],
      [0.32, '#4d7668'],
      [0.72, '#21453a'],
      [1, '#0c221c'],
    ]),
    out,
    s * 0.03,
  );
  for (const x of [-0.19, -0.145, -0.1]) {
    steelBox(
      ctx,
      s * (x - 0.016),
      s * -0.148,
      s * 0.032,
      s * 0.296,
      s * 0.012,
      lin(ctx, 0, s * -0.148, 0, s * 0.148, [
        [0, '#f2d09a'],
        [0.4, '#c98b4a'],
        [1, '#5d3516'],
      ]),
      out,
      s * 0.018,
    );
  }
  ctx.save();
  ctx.shadowColor = '#7dffb2';
  ctx.shadowBlur = s * 0.045;
  fillRR(ctx, s * -0.078, s * -0.085, s * 0.045, s * 0.17, s * 0.016, '#8affbe');
  ctx.restore();
  rivets(ctx, [[s * -0.2, s * -0.115], [s * -0.2, s * 0.115]], s * 0.013);
  // Antenna.
  ctx.strokeStyle = '#9ab6a8';
  ctx.lineWidth = s * 0.024;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(s * -0.11, s * -0.13, s * 0.075, Math.PI * 0.95, Math.PI * 1.65);
  ctx.stroke();
  glowDot(ctx, s * -0.04, s * -0.195, s * 0.03, '#7dffb2', '#f2fff8');
  // Main housing.
  steelBox(
    ctx,
    s * -0.07,
    s * -0.155,
    s * 0.2,
    s * 0.31,
    s * 0.075,
    lin(ctx, s * -0.07, s * -0.155, s * 0.13, s * 0.155, [
      [0, '#c9e6d6'],
      [0.32, '#628f7f'],
      [0.72, '#2a5246'],
      [1, '#102a22'],
    ]),
    out,
    s * 0.03,
  );
  circle(
    ctx,
    s * -0.02,
    0,
    s * 0.06,
    radial(ctx, s * -0.02, 0, s * 0.06, [
      [0, '#f4fff8'],
      [0.35, '#9dffc6'],
      [0.7, '#2e9c6a'],
      [1, '#0c2f21'],
    ]),
    '#0a1e18',
    s * 0.022,
  );
  ringOfBolts(ctx, s * -0.02, 0, s * 0.072, 5, s * 0.011, 0.3, '#eafff4');
  glowDot(ctx, s * -0.02, 0, s * 0.035, '#7dffb2', '#ffffff');
  // Ribbed barrel.
  steelBox(
    ctx,
    s * 0.12,
    s * -0.068,
    s * 0.14,
    s * 0.136,
    s * 0.04,
    lin(ctx, 0, s * -0.068, 0, s * 0.068, [
      [0, '#bfe0d0'],
      [0.35, '#5c8c7c'],
      [0.75, '#254c40'],
      [1, '#0e261f'],
    ]),
    out,
    s * 0.024,
  );
  for (const x of [0.15, 0.195, 0.24]) {
    ctx.save();
    ctx.shadowColor = '#7dffb2';
    ctx.shadowBlur = s * 0.035;
    fillRR(ctx, s * (x - 0.011), s * -0.072, s * 0.022, s * 0.144, s * 0.01, '#7dffb2');
    ctx.restore();
  }
  // Parabolic emitter dish.
  const dx = s * 0.31;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = s * 0.04;
  ctx.shadowOffsetY = s * 0.01;
  circle(
    ctx,
    dx,
    0,
    s * 0.15,
    radial(ctx, dx, 0, s * 0.15, [
      [0, '#3e6b5d'],
      [0.55, '#254a3f'],
      [1, '#0d2620'],
    ], 0, dx - s * 0.04, -s * 0.04),
    out,
    s * 0.028,
  );
  ctx.restore();
  for (const r of [0.132, 0.1, 0.068]) circle(ctx, dx, 0, s * r, undefined, 'rgba(125,255,178,0.55)', s * 0.018);
  ctx.strokeStyle = 'rgba(8,24,19,0.65)';
  ctx.lineWidth = s * 0.016;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + 0.26;
    ctx.beginPath();
    ctx.moveTo(dx + Math.cos(a) * s * 0.055, Math.sin(a) * s * 0.055);
    ctx.lineTo(dx + Math.cos(a) * s * 0.145, Math.sin(a) * s * 0.145);
    ctx.stroke();
  }
  ctx.save();
  ctx.shadowColor = '#7dffb2';
  ctx.shadowBlur = s * 0.08;
  circle(
    ctx,
    dx,
    0,
    s * 0.058,
    radial(ctx, dx, 0, s * 0.058, [
      [0, '#ffffff'],
      [0.35, '#c4ffdd'],
      [0.72, '#58dd9b'],
      [1, '#12583c'],
    ]),
    '#eafff4',
    s * 0.014,
  );
  ctx.restore();
  // Focusing vanes.
  for (const side of [-1, 1]) {
    poly(
      ctx,
      [
        [s * 0.36, side * s * 0.115],
        [s * 0.43, side * s * 0.13],
        [s * 0.465, side * s * 0.055],
        [s * 0.445, side * s * 0.04],
        [s * 0.405, side * s * 0.092],
        [s * 0.345, side * s * 0.085],
      ],
      lin(ctx, s * 0.34, 0, s * 0.47, 0, [
        [0, '#a9cebd'],
        [0.5, '#4c7a6b'],
        [1, '#1c3e34'],
      ]),
      out,
      s * 0.02,
    );
    glowDot(ctx, s * 0.445, side * s * 0.06, s * 0.025, '#7dffb2', '#ffffff');
  }
  glowDot(ctx, s * 0.08, s * -0.12, s * 0.026, '#ffd166', '#fff6dc');
}

function drawTornadoTowerHead(ctx: Ctx, s: number): void {
  const out = '#061416';
  // Turbine nacelle.
  steelBox(
    ctx,
    s * -0.215,
    s * -0.155,
    s * 0.27,
    s * 0.31,
    s * 0.08,
    lin(ctx, s * -0.215, s * -0.155, s * 0.055, s * 0.155, [
      [0, '#c2e3df'],
      [0.32, '#5c8f91'],
      [0.72, '#25484e'],
      [1, '#0d2226'],
    ]),
    out,
    s * 0.03,
  );
  for (let i = 0; i < 3; i++) fillRR(ctx, s * -0.195, s * (-0.09 + i * 0.06), s * 0.085, s * 0.038, s * 0.014, '#08181b', '#4c7a7e', s * 0.014);
  rivets(
    ctx,
    [
      [s * -0.2, s * -0.13],
      [s * -0.2, s * 0.13],
      [s * 0.035, s * -0.135],
      [s * 0.035, s * 0.135],
    ],
    s * 0.013,
  );
  for (const side of [-1, 1]) {
    poly(
      ctx,
      [
        [s * -0.1, side * s * 0.14],
        [s * -0.02, side * s * 0.14],
        [0, side * s * 0.19],
        [s * -0.085, side * s * 0.195],
      ],
      lin(ctx, 0, side * s * 0.14, 0, side * s * 0.195, [
        [0, '#6c9d9f'],
        [1, '#1e3f45'],
      ]),
      out,
      s * 0.022,
    );
  }
  // Turbine housing ring.
  circle(
    ctx,
    s * 0.075,
    0,
    s * 0.19,
    radial(ctx, s * 0.075, 0, s * 0.19, [
      [0, '#2b565c'],
      [0.7, '#17363c'],
      [1, '#0a1e22'],
    ]),
    out,
    s * 0.03,
  );
  circle(ctx, s * 0.075, 0, s * 0.166, undefined, '#8cc5c5', s * 0.024);
  // Swept turbine blades.
  ctx.save();
  ctx.translate(s * 0.075, 0);
  for (let i = 0; i < 3; i++) {
    ctx.save();
    ctx.rotate((i / 3) * TAU - Math.PI / 2);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = s * 0.035;
    ctx.shadowOffsetY = s * 0.01;
    ctx.beginPath();
    ctx.moveTo(s * 0.035, 0);
    ctx.quadraticCurveTo(s * 0.1, s * -0.11, s * 0.245, s * -0.125);
    ctx.quadraticCurveTo(s * 0.335, s * -0.12, s * 0.365, s * -0.03);
    ctx.quadraticCurveTo(s * 0.25, s * -0.045, s * 0.16, s * 0.02);
    ctx.quadraticCurveTo(s * 0.09, s * 0.05, s * 0.035, 0);
    ctx.closePath();
    ctx.fillStyle = lin(ctx, s * 0.05, s * -0.12, s * 0.36, s * 0.02, [
      [0, '#f4fffd'],
      [0.3, '#b4f0e8'],
      [0.65, '#59b7b8'],
      [1, '#1c5963'],
    ]);
    ctx.fill();
    ctx.strokeStyle = out;
    ctx.lineWidth = s * 0.024;
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = 'rgba(240,255,253,0.75)';
    ctx.lineWidth = s * 0.012;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(s * 0.08, s * -0.01);
    ctx.quadraticCurveTo(s * 0.17, s * -0.09, s * 0.325, s * -0.105);
    ctx.stroke();
    ctx.restore();
  }
  // Vortex core.
  ctx.save();
  ctx.shadowColor = '#9ff5e3';
  ctx.shadowBlur = s * 0.08;
  circle(
    ctx,
    0,
    0,
    s * 0.078,
    radial(ctx, 0, 0, s * 0.078, [
      [0, '#ffffff'],
      [0.32, '#d6fff8'],
      [0.68, '#65e2d2'],
      [1, '#146b70'],
    ]),
    '#e6fffb',
    s * 0.018,
  );
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,0.65)';
  ctx.lineWidth = s * 0.012;
  ctx.beginPath();
  ctx.arc(0, 0, s * 0.045, 0.3, 2.4);
  ctx.stroke();
  ctx.restore();
  // Wind swirl arcs.
  ctx.save();
  ctx.shadowColor = '#9ff5e3';
  ctx.shadowBlur = s * 0.03;
  ctx.strokeStyle = 'rgba(175,245,238,0.55)';
  ctx.lineWidth = s * 0.016;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(s * 0.075, 0, s * 0.215, Math.PI * 0.9, Math.PI * 1.4);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(s * 0.075, 0, s * 0.215, Math.PI * 1.9, Math.PI * 2.4);
  ctx.stroke();
  ctx.restore();
  glowDot(ctx, s * -0.04, s * -0.155, s * 0.022, '#9ff5e3', '#f2fffc');
  glowDot(ctx, s * -0.04, s * 0.155, s * 0.022, '#9ff5e3', '#f2fffc');
}

function drawLavaCoaterHead(ctx: Ctx, s: number): void {
  const out = '#120c09';
  // Heat exchanger tanks.
  for (const side of [-1, 1]) {
    const ty = side * s * 0.135;
    steelBox(
      ctx,
      s * -0.2,
      ty - s * 0.06,
      s * 0.115,
      s * 0.12,
      s * 0.045,
      lin(ctx, 0, ty - s * 0.06, 0, ty + s * 0.06, [
        [0, '#9a8474'],
        [0.4, '#5a4235'],
        [1, '#231712'],
      ]),
      out,
      s * 0.026,
    );
    for (let i = 0; i < 3; i++) fillRR(ctx, s * (-0.185 + i * 0.034), ty - s * 0.045, s * 0.016, s * 0.09, s * 0.006, '#160d09');
    ctx.save();
    ctx.shadowColor = '#ff7a2f';
    ctx.shadowBlur = s * 0.035;
    fillRR(ctx, s * -0.115, ty - s * 0.03, s * 0.018, s * 0.06, s * 0.008, '#ff8a3c');
    ctx.restore();
  }
  // Scorched crucible body.
  steelBox(
    ctx,
    s * -0.145,
    s * -0.195,
    s * 0.36,
    s * 0.39,
    s * 0.095,
    lin(ctx, s * -0.145, s * -0.195, s * 0.215, s * 0.195, [
      [0, '#c2a48e'],
      [0.3, '#755544'],
      [0.7, '#39261e'],
      [1, '#160e0b'],
    ]),
    out,
    s * 0.034,
  );
  fillRR(ctx, s * -0.12, s * -0.18, s * 0.3, s * 0.014, s * 0.007, 'rgba(255,190,130,0.28)');
  rivets(
    ctx,
    [
      [s * -0.125, s * -0.172],
      [s * -0.125, s * 0.172],
      [s * 0.195, s * -0.172],
      [s * 0.195, s * 0.172],
    ],
    s * 0.015,
    '#ffd9bd',
  );
  hazardStrip(ctx, s * 0.135, s * -0.188, s * 0.05, s * 0.06, s * 0.026, '#ffb648', '#17100c', s * 0.01);
  hazardStrip(ctx, s * 0.135, s * 0.128, s * 0.05, s * 0.06, s * 0.026, '#ffb648', '#17100c', s * 0.01);
  // Molten pool.
  steelBox(ctx, s * -0.115, s * -0.145, s * 0.275, s * 0.29, s * 0.07, '#0d0806', '#4f372a', s * 0.024, false);
  ctx.save();
  fillRR(ctx, s * -0.098, s * -0.128, s * 0.24, s * 0.256, s * 0.055, '#000');
  ctx.clip();
  ctx.save();
  ctx.shadowColor = '#ff7a2f';
  ctx.shadowBlur = s * 0.06;
  ctx.fillStyle = radial(ctx, s * 0.02, 0, s * 0.19, [
    [0, '#fff6c4'],
    [0.25, '#ffc457'],
    [0.55, '#ff7a2f'],
    [0.82, '#c53a12'],
    [1, '#571608'],
  ], 0, s * 0.005, 0);
  ctx.fillRect(s * -0.12, s * -0.15, s * 0.29, s * 0.3);
  ctx.restore();
  poly(ctx, [[s * -0.06, s * -0.1], [s * 0.02, s * -0.115], [s * 0.05, s * -0.07], [s * -0.015, s * -0.045], [s * -0.075, s * -0.06]], '#3d1e12', '#ffb15c', s * 0.014);
  poly(ctx, [[s * 0.06, s * 0.05], [s * 0.115, s * 0.03], [s * 0.13, s * 0.09], [s * 0.08, s * 0.12], [s * 0.045, s * 0.095]], '#35190f', '#ff9a4a', s * 0.014);
  for (const [bx, by, br] of [
    [-0.045, 0.06, 0.02],
    [0.015, 0.085, 0.014],
    [0.045, -0.04, 0.018],
    [-0.07, 0.0, 0.012],
    [0.1, -0.075, 0.014],
  ] as const) {
    glowDot(ctx, s * bx, s * by, s * br * 1.9, '#ffd166', '#fff8dc');
  }
  ctx.restore();
  // Glowing cracks across the body.
  ctx.save();
  ctx.shadowColor = '#ff7a2f';
  ctx.shadowBlur = s * 0.035;
  ctx.strokeStyle = '#ff8a3c';
  ctx.lineWidth = s * 0.014;
  ctx.lineJoin = 'round';
  const cracks: [number, number][][] = [
    [[-0.115, -0.09], [-0.14, -0.125], [-0.125, -0.155]],
    [[-0.105, 0.1], [-0.135, 0.135], [-0.12, 0.165]],
    [[0.1, -0.14], [0.135, -0.17], [0.17, -0.16]],
    [[0.11, 0.135], [0.145, 0.17], [0.18, 0.155]],
  ];
  cracks.forEach((pts) => {
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x * s, y * s) : ctx.lineTo(x * s, y * s)));
    ctx.stroke();
  });
  ctx.restore();
  // Armoured spout.
  poly(
    ctx,
    [
      [s * 0.19, s * -0.105],
      [s * 0.43, s * -0.135],
      [s * 0.465, s * -0.085],
      [s * 0.465, s * 0.085],
      [s * 0.43, s * 0.135],
      [s * 0.19, s * 0.105],
    ],
    lin(ctx, 0, s * -0.13, 0, s * 0.13, [
      [0, '#b89a84'],
      [0.35, '#6b4d3c'],
      [0.72, '#38251d'],
      [1, '#160e0b'],
    ]),
    out,
    s * 0.03,
  );
  poly(
    ctx,
    [
      [s * 0.2, s * -0.055],
      [s * 0.435, s * -0.068],
      [s * 0.45, 0],
      [s * 0.435, s * 0.068],
      [s * 0.2, s * 0.055],
    ],
    lin(ctx, s * 0.2, 0, s * 0.45, 0, [
      [0, '#8c2c0d'],
      [0.35, '#ff7a2f'],
      [0.7, '#ffc457'],
      [1, '#fff1c2'],
    ]),
    '#2a130a',
    s * 0.018,
  );
  ellipse(
    ctx,
    s * 0.45,
    0,
    s * 0.026,
    s * 0.075,
    0,
    radial(ctx, s * 0.45, 0, s * 0.08, [
      [0, '#fff8d8'],
      [0.4, '#ffb648'],
      [0.8, '#d44d1a'],
      [1, '#541806'],
    ]),
    '#1b0d07',
    s * 0.016,
  );
  glowDot(ctx, s * 0.45, 0, s * 0.058, '#ff8a3c', '#fff8dc');
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.shadowColor = '#ff7a2f';
    ctx.shadowBlur = s * 0.03;
    fillRR(ctx, s * 0.415, side * s * 0.118 - s * 0.012, s * 0.045, s * 0.024, s * 0.012, '#ff9a3c');
    ctx.restore();
    glowDot(ctx, s * 0.4, side * s * 0.13, s * 0.022, '#ff7a2f', '#ffe9c0');
  }
}

// ---------------------------------------------------------------------------
// Wall-mounted weapon pedestal
// ---------------------------------------------------------------------------

export function drawWallMount(ctx: Ctx, s: number): void {
  const c = s / 2;
  ctx.save();
  groundShadow(ctx, c, c + s * 0.015, s * 0.36, s * 0.34, 0.45);
  const R = s * 0.35;
  poly(
    ctx,
    regularPoly(c, c, R, 8, Math.PI / 8),
    lin(ctx, c - R, c - R, c + R, c + R, [
      [0, '#8fb5c9'],
      [0.35, '#3f6074'],
      [0.72, '#1d3444'],
      [1, '#0c1923'],
    ]),
    OUT,
    s * 0.04,
  );
  poly(
    ctx,
    regularPoly(c, c, R * 0.86, 8, Math.PI / 8),
    lin(ctx, c - R * 0.86, c - R * 0.86, c + R * 0.86, c + R * 0.86, [
      [0, '#2b4859'],
      [0.6, '#132430'],
      [1, '#09141c'],
    ]),
    'rgba(3,8,12,0.85)',
    s * 0.03,
  );
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate((i * Math.PI) / 2 + Math.PI / 4);
    ctx.save();
    ctx.shadowColor = '#74e39a';
    ctx.shadowBlur = s * 0.045;
    fillRR(ctx, s * -0.05, s * -0.345, s * 0.1, s * 0.034, s * 0.015, '#74e39a');
    ctx.restore();
    ctx.restore();
  }
  ringOfBolts(ctx, c, c, s * 0.292, 8, s * 0.022, Math.PI / 8, '#def0fb');
  circle(
    ctx,
    c,
    c,
    s * 0.232,
    radial(ctx, c, c, s * 0.232, [
      [0, '#244154'],
      [0.7, '#10212e'],
      [1, '#07111a'],
    ]),
    '#040b11',
    s * 0.04,
  );
  circle(ctx, c, c, s * 0.205, undefined, '#6f8fa3', s * 0.022);
  ringOfBolts(ctx, c, c, s * 0.194, 6, s * 0.016, 0, '#e4f3fc');
  circle(
    ctx,
    c,
    c,
    s * 0.145,
    radial(ctx, c - s * 0.03, c - s * 0.03, s * 0.165, [
      [0, '#3a5c72'],
      [0.6, '#1a3042'],
      [1, '#0b1823'],
    ]),
    '#061019',
    s * 0.022,
  );
  circle(ctx, c, c, s * 0.058, '#0b1822', '#74e39a', s * 0.016);
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Airfield runway (4×2 cells) and player jets
// ---------------------------------------------------------------------------

/** Top-down airfield strip: tarmac, hangar apron, threshold markings, centreline and edge lights. */
export function drawRunway(ctx: Ctx, w: number, h: number): void {
  const out = '#060d12';
  ctx.save();
  // Ground shadow.
  groundShadow(ctx, w / 2, h / 2 + h * 0.035, w * 0.49, h * 0.48, 0.58);

  // Full tarmac plate.
  steelBox(ctx, w * 0.012, h * 0.03, w * 0.976, h * 0.94, h * 0.07, lin(ctx, 0, h * 0.03, 0, h * 0.97, [
    [0, '#2a3742'],
    [0.32, '#1a252f'],
    [0.7, '#121b23'],
    [1, '#0a1117'],
  ]), out, 5);
  // Apron band along the top.
  fillRR(ctx, w * 0.028, h * 0.065, w * 0.944, h * 0.17, h * 0.035, lin(ctx, 0, h * 0.065, 0, h * 0.24, [
    [0, '#4a5b68'],
    [0.6, '#2a3843'],
    [1, '#1a252e'],
  ]), '#0b141b', 3);
  // Taxiway lines on the apron.
  ctx.strokeStyle = 'rgba(240, 196, 92, 0.7)';
  ctx.lineWidth = 3;
  ctx.setLineDash([12, 9]);
  ctx.beginPath();
  ctx.moveTo(w * 0.06, h * 0.15);
  ctx.lineTo(w * 0.94, h * 0.15);
  ctx.stroke();
  ctx.setLineDash([]);

  // Hangar at the right of the apron.
  const hx = w * 0.7;
  const hy = h * 0.06;
  const hw = w * 0.23;
  const hh = h * 0.19;
  steelBox(ctx, hx, hy, hw, hh, 8, lin(ctx, hx, hy, hx + hw, hy + hh, [
    [0, '#768b9b'],
    [0.4, '#405565'],
    [1, '#19262f'],
  ]), out, 3);
  for (let i = 1; i < 4; i++) {
    ctx.strokeStyle = 'rgba(8, 16, 22, 0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(hx + (hw * i) / 4, hy + 4);
    ctx.lineTo(hx + (hw * i) / 4, hy + hh - 4);
    ctx.stroke();
  }
  hazardStrip(ctx, hx + 4, hy + hh - 9, hw - 8, 6, 8, '#ffb648', '#121a21', 2);
  // Control tower beside the hangar.
  circle(ctx, w * 0.655, h * 0.16, h * 0.058, '#16252f', out, 3);
  circle(ctx, w * 0.655, h * 0.16, h * 0.038, radial(ctx, w * 0.655, h * 0.16, h * 0.04, [
    [0, '#e9fbff'],
    [0.45, '#6cd7f2'],
    [1, '#1b5574'],
  ]), '#071018', 2);
  // Fuel tanks at the left of the apron.
  for (let i = 0; i < 2; i++) {
    const tx = w * (0.075 + i * 0.065);
    const ty = h * 0.155;
    circle(ctx, tx, ty, h * 0.048, radial(ctx, tx - h * 0.012, ty - h * 0.012, h * 0.058, [
      [0, '#d9e6ee'],
      [0.45, '#7d94a3'],
      [1, '#233542'],
    ]), out, 3);
    circle(ctx, tx, ty, h * 0.018, '#1a2a35', '#8ca4b5', 2);
  }

  // Runway surface.
  const rx = w * 0.035;
  const ry = h * 0.295;
  const rw = w * 0.93;
  const rh = h * 0.615;
  fillRR(ctx, rx, ry, rw, rh, 10, lin(ctx, 0, ry, 0, ry + rh, [
    [0, '#18232d'],
    [0.5, '#101920'],
    [1, '#0b1319'],
  ]), '#0a1218', 4);
  // Scuffed tyre marks.
  ctx.save();
  rrPath(ctx, rx + 3, ry + 3, rw - 6, rh - 6, 9);
  ctx.clip();
  ctx.strokeStyle = 'rgba(210, 225, 235, 0.07)';
  ctx.lineWidth = 5;
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(rx + rw * 0.36 + i * 7, ry + rh * 0.32);
    ctx.lineTo(rx + rw * 0.72 + i * 7, ry + rh * 0.38);
    ctx.stroke();
  }
  ctx.restore();

  // Centre line dashes.
  const midY = ry + rh / 2;
  ctx.fillStyle = 'rgba(242, 236, 214, 0.85)';
  for (let i = 0; i < 12; i++) {
    const segW = rw * 0.052;
    const x = rx + rw * 0.11 + i * (rw * 0.068);
    if (x + segW > rx + rw * 0.89) break;
    ctx.fillRect(x, midY - 3, segW, 6);
  }
  // Threshold piano keys at both ends.
  for (const side of [-1, 1]) {
    const startX = side < 0 ? rx + rw * 0.035 : rx + rw * 0.965 - rw * 0.07;
    for (let k = 0; k < 6; k++) {
      const ky = ry + rh * (0.13 + k * 0.135);
      ctx.fillStyle = 'rgba(244, 240, 222, 0.88)';
      ctx.fillRect(startX, ky, rw * 0.058, rh * 0.062);
    }
  }
  // Runway designators.
  ctx.save();
  ctx.fillStyle = 'rgba(246, 242, 224, 0.92)';
  ctx.font = `700 ${Math.round(h * 0.15)}px "Avenir Next Condensed", "DIN Alternate", "Arial Narrow", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('09', rx + rw * 0.165, midY);
  ctx.fillText('27', rx + rw * 0.835, midY);
  ctx.restore();
  // Aiming point blocks.
  for (const side of [-1, 1]) {
    const bx = rx + rw * (side < 0 ? 0.33 : 0.61);
    ctx.fillStyle = 'rgba(244, 240, 222, 0.82)';
    for (const sy of [-1, 1]) ctx.fillRect(bx, midY + sy * rh * 0.17 - 3, rw * 0.06, 6);
  }
  // Edge lines.
  ctx.strokeStyle = 'rgba(230, 238, 242, 0.52)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(rx + 10, ry + 8);
  ctx.lineTo(rx + rw - 10, ry + 8);
  ctx.moveTo(rx + 10, ry + rh - 8);
  ctx.lineTo(rx + rw - 10, ry + rh - 8);
  ctx.stroke();
  // Edge lights (alternating amber / cyan).
  for (let i = 0; i <= 18; i++) {
    const lx = rx + (rw * i) / 18;
    glowDot(ctx, lx, ry + 8, h * 0.017, i % 2 === 0 ? '#ffb648' : '#7fecff', '#ffffff');
    glowDot(ctx, lx, ry + rh - 8, h * 0.017, i % 2 === 0 ? '#7fecff' : '#ffb648', '#ffffff');
  }
  // Threshold bars at the runway ends.
  for (const side of [-1, 1]) {
    const ex = side < 0 ? rx + 6 : rx + rw - 10;
    ctx.save();
    ctx.shadowColor = '#9ff5e3';
    ctx.shadowBlur = 10;
    ctx.fillStyle = side < 0 ? '#9ff5e3' : '#ffd166';
    ctx.fillRect(ex, midY - rh * 0.2, 4, rh * 0.16);
    ctx.fillRect(ex, midY + rh * 0.04, 4, rh * 0.16);
    ctx.restore();
  }
  // Corner chevrons.
  for (const [cx, cy] of [[w * 0.985, h * 0.06], [w * 0.985, h * 0.955], [w * 0.015, h * 0.955]] as const) {
    glowDot(ctx, cx, cy, h * 0.018, '#ffb648', '#fff3d6');
  }
  ctx.restore();
}

/** Player jet fighter pointing right (+X), rendered above the battlefield. */
export function drawJetFighter(ctx: Ctx, s: number): void {
  ctx.save();
  ctx.translate(s / 2, s / 2);
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = s * 0.05;
  ctx.shadowOffsetY = s * 0.02;
  // Under-wing missiles.
  for (const side of [-1, 1]) {
    fillRR(ctx, s * -0.1, side * s * 0.27 - s * 0.026, s * 0.26, s * 0.052, s * 0.02, '#5d7385', OUT, s * 0.018);
    poly(ctx, [[s * 0.16, side * s * 0.27 - s * 0.026], [s * 0.23, side * s * 0.27], [s * 0.16, side * s * 0.27 + s * 0.026]], '#ffb648', OUT, s * 0.015);
  }
  // Swept main wings.
  for (const side of [-1, 1]) {
    poly(
      ctx,
      [
        [s * 0.1, side * s * 0.07],
        [s * -0.16, side * s * 0.4],
        [s * -0.31, side * s * 0.4],
        [s * -0.2, side * s * 0.07],
      ],
      lin(ctx, s * -0.2, side * s * 0.07, s * -0.16, side * s * 0.4, [
        [0, '#a8c2d4'],
        [0.4, '#5d7f97'],
        [1, '#22394c'],
      ]),
      OUT,
      s * 0.026,
    );
    // Wing stripe.
    ctx.strokeStyle = 'rgba(126, 236, 255, 0.8)';
    ctx.lineWidth = s * 0.018;
    ctx.beginPath();
    ctx.moveTo(s * 0.01, side * s * 0.14);
    ctx.lineTo(s * -0.17, side * s * 0.36);
    ctx.stroke();
    // Tail stabiliser.
    poly(
      ctx,
      [
        [s * -0.27, side * s * 0.07],
        [s * -0.44, side * s * 0.23],
        [s * -0.36, side * s * 0.23],
        [s * -0.18, side * s * 0.07],
      ],
      lin(ctx, s * -0.44, side * s * 0.1, s * -0.2, side * s * 0.22, [
        [0, '#6f8ca1'],
        [1, '#1f3344'],
      ]),
      OUT,
      s * 0.022,
    );
  }
  // Twin canted tail fins.
  for (const side of [-1, 1]) {
    poly(
      ctx,
      [
        [s * -0.18, side * s * 0.055],
        [s * -0.4, side * s * 0.19],
        [s * -0.43, side * s * 0.14],
        [s * -0.28, side * s * 0.05],
      ],
      lin(ctx, s * -0.4, side * s * 0.05, s * -0.25, side * s * 0.18, [
        [0, '#88a6ba'],
        [1, '#233a4c'],
      ]),
      OUT,
      s * 0.022,
    );
  }
  // Engine nozzles + afterburner glow.
  for (const side of [-1, 1]) {
    fillRR(ctx, s * -0.435, side * s * 0.03 - s * 0.032, s * 0.09, s * 0.064, s * 0.02, '#22313e', OUT, s * 0.02);
    glowDot(ctx, s * -0.455, side * s * 0.03, s * 0.058, '#ff9a3c', '#fff3d6');
  }
  // Fuselage.
  const body = lin(ctx, 0, s * -0.1, 0, s * 0.1, [
    [0, '#d2e2ee'],
    [0.3, '#89a8bf'],
    [0.65, '#42617a'],
    [1, '#142536'],
  ]);
  poly(
    ctx,
    [
      [s * 0.47, 0],
      [s * 0.2, s * -0.075],
      [s * -0.06, s * -0.1],
      [s * -0.4, s * -0.085],
      [s * -0.43, 0],
      [s * -0.4, s * 0.085],
      [s * -0.06, s * 0.1],
      [s * 0.2, s * 0.075],
    ],
    body,
    OUT,
    s * 0.03,
  );
  // Dorsal stripe and panel lines.
  fillRR(ctx, s * -0.32, s * -0.02, s * 0.36, s * 0.04, s * 0.02, 'rgba(126, 236, 255, 0.55)');
  ctx.strokeStyle = 'rgba(8, 18, 26, 0.55)';
  ctx.lineWidth = s * 0.015;
  for (const x of [-0.18, -0.02]) {
    ctx.beginPath();
    ctx.moveTo(s * x, s * -0.075);
    ctx.lineTo(s * x, s * 0.075);
    ctx.stroke();
  }
  // Cockpit canopy.
  ctx.save();
  ctx.shadowColor = '#7fecff';
  ctx.shadowBlur = s * 0.05;
  ellipse(ctx, s * 0.19, 0, s * 0.1, s * 0.052, 0, lin(ctx, 0, s * -0.06, 0, s * 0.06, [
    [0, '#f2ffff'],
    [0.35, '#8fe9ff'],
    [0.72, '#2e8ab5'],
    [1, '#123247'],
  ]), '#061018', s * 0.022);
  ctx.restore();
  ellipse(ctx, s * 0.21, s * -0.016, s * 0.045, s * 0.014, 0, 'rgba(255,255,255,0.6)');
  // Nose cone tip.
  glowDot(ctx, s * 0.43, 0, s * 0.028, '#9fe8ff', '#ffffff');
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Teleporter gate and receiver pads (1×1 drivable warp network)
// ---------------------------------------------------------------------------

/** Entry warp gate: violet/cyan circular pad with inward chevrons and a swirling core. */
export function drawTeleporterPad(ctx: Ctx, w: number, h: number): void {
  const c = Math.min(w, h) / 2;
  ctx.save();
  groundShadow(ctx, c, c + c * 0.035, c * 0.49, c * 0.47, 0.6);

  // Outer steel ring.
  circle(ctx, c, c, c * 0.47, radial(ctx, c - c * 0.12, c - c * 0.16, c * 0.55, [
    [0, '#607d93'],
    [0.36, '#314b60'],
    [0.72, '#172936'],
    [1, '#0b151d'],
  ]), OUT, c * 0.055);
  circle(ctx, c, c, c * 0.41, '#0d1922', OUT, c * 0.03);
  // Rim bolts.
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + Math.PI / 8;
    rivet(ctx, c + Math.cos(a) * c * 0.44, c + Math.sin(a) * c * 0.44, c * 0.022);
  }
  // Glowing field trough.
  ctx.save();
  ctx.shadowColor = '#b388ff';
  ctx.shadowBlur = c * 0.18;
  circle(ctx, c, c, c * 0.36, radial(ctx, c, c, c * 0.36, [
    [0, 'rgba(226, 210, 255, 0.96)'],
    [0.28, 'rgba(173, 120, 255, 0.92)'],
    [0.62, 'rgba(92, 62, 190, 0.86)'],
    [0.88, 'rgba(38, 28, 96, 0.9)'],
    [1, 'rgba(10, 16, 36, 0.96)'],
  ]), '#c7b2ff', c * 0.035);
  ctx.restore();

  // Swirling spiral arms in the energy field.
  ctx.save();
  ctx.globalAlpha = 0.82;
  for (let arm = 0; arm < 3; arm++) {
    const base = (arm / 3) * TAU;
    ctx.beginPath();
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      const r = c * (0.06 + 0.25 * t);
      const a = base + t * 2.5;
      const x = c + Math.cos(a) * r;
      const y = c + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = arm === 0 ? '#f4ecff' : '#bfa4ff';
    ctx.lineWidth = c * 0.035;
    ctx.lineCap = 'round';
    ctx.stroke();
  }
  ctx.restore();
  // Bright core lens.
  ctx.save();
  ctx.shadowColor = '#e6d6ff';
  ctx.shadowBlur = c * 0.25;
  circle(ctx, c, c, c * 0.075, radial(ctx, c, c, c * 0.075, [
    [0, '#ffffff'],
    [0.45, '#d8c4ff'],
    [1, 'rgba(124, 82, 255, 0)'],
  ]));
  ctx.restore();

  // Inward facing violet chevrons on four sides (suction cue).
  ctx.save();
  ctx.translate(c, c);
  for (let k = 0; k < 4; k++) {
    ctx.save();
    ctx.rotate((k * Math.PI) / 2);
    ctx.strokeStyle = '#d9c7ff';
    ctx.lineWidth = c * 0.045;
    ctx.lineJoin = 'round';
    ctx.shadowColor = '#a678ff';
    ctx.shadowBlur = c * 0.1;
    ctx.beginPath();
    ctx.moveTo(-c * 0.13, c * 0.57);
    ctx.lineTo(0, c * 0.43);
    ctx.lineTo(c * 0.13, c * 0.57);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();

  // Corner emitter studs.
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2 + Math.PI / 4;
    glowDot(ctx, c + Math.cos(a) * c * 0.465, c + Math.sin(a) * c * 0.465, c * 0.055, '#9f7bff', '#f4ecff');
  }
  ctx.restore();
}

/** Receiver pad: amber/cyan landing grid with outward chevrons and beacon lugs. */
export function drawReceiverPad(ctx: Ctx, w: number, h: number): void {
  const c = Math.min(w, h) / 2;
  ctx.save();
  groundShadow(ctx, c, c + c * 0.035, c * 0.49, c * 0.47, 0.6);

  // Octagonal landing frame.
  poly(ctx, regularPoly(c, c, c * 0.47, 8, Math.PI / 8), radial(ctx, c - c * 0.1, c - c * 0.14, c * 0.56, [
    [0, '#7b909d'],
    [0.4, '#364e5c'],
    [0.78, '#172a34'],
    [1, '#0a151c'],
  ]), OUT, c * 0.052);

  // Inner deck.
  poly(ctx, regularPoly(c, c, c * 0.385, 8, Math.PI / 8), lin(ctx, 0, c * 0.12, 0, c * 0.88, [
    [0, '#213946'],
    [0.55, '#122631'],
    [1, '#0a161e'],
  ]), '#6c8796', c * 0.028);

  // Amber landing rings.
  ctx.save();
  ctx.shadowColor = '#ffb648';
  ctx.shadowBlur = c * 0.12;
  ctx.strokeStyle = '#ffc45c';
  ctx.lineWidth = c * 0.032;
  ctx.beginPath();
  ctx.arc(c, c, c * 0.31, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(127, 236, 255, 0.85)';
  ctx.lineWidth = c * 0.022;
  ctx.beginPath();
  ctx.arc(c, c, c * 0.21, 0, TAU);
  ctx.stroke();
  ctx.restore();

  // Crosshair landing guides.
  ctx.save();
  ctx.strokeStyle = 'rgba(214, 238, 247, 0.66)';
  ctx.lineWidth = c * 0.026;
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2 + Math.PI / 4;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * c * 0.08, c + Math.sin(a) * c * 0.08);
    ctx.lineTo(c + Math.cos(a) * c * 0.34, c + Math.sin(a) * c * 0.34);
    ctx.stroke();
  }
  ctx.restore();

  // Outward chevrons (arrival cue).
  ctx.save();
  ctx.translate(c, c);
  for (let k = 0; k < 4; k++) {
    ctx.save();
    ctx.rotate((k * Math.PI) / 2);
    ctx.strokeStyle = '#ffd27d';
    ctx.lineWidth = c * 0.048;
    ctx.lineJoin = 'round';
    ctx.shadowColor = '#ff9f43';
    ctx.shadowBlur = c * 0.12;
    ctx.beginPath();
    ctx.moveTo(-c * 0.125, c * 0.49);
    ctx.lineTo(0, c * 0.63);
    ctx.lineTo(c * 0.125, c * 0.49);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();

  // Center beacon.
  ctx.save();
  ctx.shadowColor = '#ffb648';
  ctx.shadowBlur = c * 0.22;
  circle(ctx, c, c, c * 0.085, radial(ctx, c, c, c * 0.085, [
    [0, '#ffffff'],
    [0.4, '#ffe0a1'],
    [0.8, '#ff9a3c'],
    [1, 'rgba(120, 60, 12, 0)'],
  ]), '#fff2cc', c * 0.012);
  ctx.restore();

  // Corner beacon lugs.
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2 + Math.PI / 4;
    const bx = c + Math.cos(a) * c * 0.42;
    const by = c + Math.sin(a) * c * 0.42;
    circle(ctx, bx, by, c * 0.055, '#13232d', OUT, c * 0.022);
    glowDot(ctx, bx, by, c * 0.045, k % 2 === 0 ? '#7fecff' : '#ffb648', '#ffffff');
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Resource Miner: drill rig built on a resource deposit
// ---------------------------------------------------------------------------

/** Top-down mining rig: bolted deck, ore hopper, conveyor chute, hazard trim and drill housing. */
export function drawMiner(ctx: Ctx, w: number, h: number): void {
  const c = Math.min(w, h) / 2;
  ctx.save();
  groundShadow(ctx, c, c + c * 0.035, c * 0.48, c * 0.46, 0.6);

  // Octagonal heavy deck.
  poly(ctx, regularPoly(c, c, c * 0.47, 8, Math.PI / 8), radial(ctx, c - c * 0.12, c - c * 0.16, c * 0.57, [
    [0, '#7d8f9c'],
    [0.36, '#465966'],
    [0.72, '#22333f'],
    [1, '#0e1a22'],
  ]), OUT, c * 0.052);
  poly(ctx, regularPoly(c, c, c * 0.405, 8, Math.PI / 8), lin(ctx, 0, c * 0.12, 0, c * 0.9, [
    [0, '#2f4350'],
    [0.5, '#1a2b36'],
    [1, '#0d1a22'],
  ]), '#7d95a4', c * 0.026);

  // Deck panel seams.
  ctx.save();
  ctx.strokeStyle = 'rgba(8, 18, 26, 0.55)';
  ctx.lineWidth = c * 0.028;
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2 + Math.PI / 4;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * c * 0.2, c + Math.sin(a) * c * 0.2);
    ctx.lineTo(c + Math.cos(a) * c * 0.4, c + Math.sin(a) * c * 0.4);
    ctx.stroke();
  }
  ctx.restore();

  // Hazard trim along the lower edge and amber corner lamps.
  hazardStrip(ctx, c * 0.56, c * 1.38, c * 0.88, c * 0.105, c * 0.085, '#ffb648', '#131c22', 2);
  for (const [ang, col] of [[Math.PI * 0.75, '#ffb648'], [Math.PI * 0.25, '#7fecff'], [Math.PI * 1.25, '#ffb648'], [Math.PI * 1.75, '#7fecff']] as const) {
    glowDot(ctx, c + Math.cos(ang) * c * 0.43, c + Math.sin(ang) * c * 0.43, c * 0.05, col, '#ffffff');
  }
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * TAU + Math.PI / 8;
    rivet(ctx, c + Math.cos(a) * c * 0.455, c + Math.sin(a) * c * 0.455, c * 0.02);
  }

  // Ore hopper bins on the left and right flanks (crystalline chunks).
  for (const side of [-1, 1]) {
    const hx = c + side * c * 0.335 - c * 0.105;
    const hy = c - c * 0.26;
    fillRR(ctx, hx, hy, c * 0.21, c * 0.46, c * 0.045, lin(ctx, hx, hy, hx, hy + c * 0.46, [
      [0, '#3a4f5d'],
      [1, '#162531'],
    ]), '#8ba2b1', c * 0.024);
    // glowing ore chunks inside
    const oreCols = side < 0 ? ['#7fe8ff', '#b7f6ff', '#4fc9f0'] : ['#ffc45c', '#ffe3a1', '#ff9f43'];
    for (let i = 0; i < 3; i++) {
      const ox = hx + c * (0.055 + i * 0.05);
      const oy = hy + c * (0.13 + (i % 2) * 0.16);
      poly(ctx, [[ox, oy - c * 0.05], [ox + c * 0.045, oy - c * 0.005], [ox + c * 0.02, oy + c * 0.055], [ox - c * 0.04, oy + c * 0.025]], oreCols[i], '#0a151c', c * 0.018);
    }
  }

  // Drill housing turntable ring.
  ctx.save();
  ctx.shadowColor = '#ffb648';
  ctx.shadowBlur = c * 0.14;
  circle(ctx, c, c, c * 0.25, radial(ctx, c - c * 0.04, c - c * 0.06, c * 0.3, [
    [0, '#d7e2ea'],
    [0.35, '#8096a6'],
    [0.72, '#314655'],
    [1, '#101e28'],
  ]), '#08131b', c * 0.04);
  ctx.restore();
  circle(ctx, c, c, c * 0.17, radial(ctx, c, c, c * 0.17, [
    [0, '#ffdf9e'],
    [0.4, '#c47a2c'],
    [0.8, '#3f2a14'],
    [1, '#17110b'],
  ]), '#ffb648', c * 0.028);
  // Gear teeth around the turntable.
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    const tx = c + Math.cos(a) * c * 0.315;
    const ty = c + Math.sin(a) * c * 0.315;
    ctx.save();
    ctx.translate(tx, ty);
    ctx.rotate(a);
    ctx.fillStyle = i % 2 === 0 ? '#9eb3c1' : '#637b8b';
    ctx.strokeStyle = OUT;
    ctx.lineWidth = c * 0.018;
    ctx.beginPath();
    ctx.rect(-c * 0.05, -c * 0.03, c * 0.09, c * 0.06);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Discharge chute / conveyor leading south off the deck.
  const chuteX = c - c * 0.11;
  const chuteY = c + c * 0.34;
  fillRR(ctx, chuteX, chuteY, c * 0.22, c * 0.5, c * 0.04, lin(ctx, chuteX, chuteY, chuteX + c * 0.22, chuteY, [
    [0, '#1a2a35'],
    [0.5, '#3d5362'],
    [1, '#162530'],
  ]), '#8da3b2', c * 0.026);
  // Conveyor rollers.
  for (let i = 0; i < 4; i++) {
    const ry = chuteY + c * (0.075 + i * 0.1);
    fillRR(ctx, chuteX + c * 0.03, ry, c * 0.16, c * 0.045, c * 0.02, i % 2 === 0 ? '#ffb648' : '#243642', '#0a151c', c * 0.016);
  }
  // Loose ore nuggets on the belt.
  for (let i = 0; i < 3; i++) {
    circle(ctx, chuteX + c * (0.08 + (i % 2) * 0.07), chuteY + c * (0.1 + i * 0.115), c * 0.028, i % 2 === 0 ? '#9fe8ff' : '#ffcf7a', '#15242e', c * 0.014);
  }
  ctx.restore();
}

/** Transparent rotating drill / auger overlay for the miner. */
export function drawMinerDrill(ctx: Ctx, w: number, h: number): void {
  const c = Math.min(w, h) / 2;
  ctx.save();
  ctx.translate(c, c);
  ctx.lineCap = 'round';
  // Three hardened auger arms with cutting tips.
  for (let k = 0; k < 3; k++) {
    ctx.save();
    ctx.rotate((k * TAU) / 3);
    ctx.shadowColor = '#ffb648';
    ctx.shadowBlur = c * 0.08;
    ctx.strokeStyle = '#e7eef3';
    ctx.lineWidth = c * 0.075;
    ctx.beginPath();
    ctx.moveTo(c * 0.05, 0);
    ctx.lineTo(c * 0.32, 0);
    ctx.stroke();
    ctx.strokeStyle = '#8ea6b6';
    ctx.lineWidth = c * 0.045;
    ctx.beginPath();
    ctx.moveTo(c * 0.12, 0);
    ctx.lineTo(c * 0.29, c * 0.07);
    ctx.stroke();
    // Cutting tip
    poly(ctx, [[c * 0.3, -c * 0.055], [c * 0.4, 0], [c * 0.3, c * 0.055]], '#ffd166', '#0a151c', c * 0.022);
    ctx.restore();
  }
  // Central hub cap.
  circle(ctx, 0, 0, c * 0.085, radial(ctx, -c * 0.02, -c * 0.02, c * 0.1, [
    [0, '#ffffff'],
    [0.45, '#ffd166'],
    [1, '#8a4a16'],
  ]), '#0a151c', c * 0.024);
  circle(ctx, 0, 0, c * 0.028, '#1a2730', '#c7d6e0', c * 0.016);
  ctx.restore();
}
