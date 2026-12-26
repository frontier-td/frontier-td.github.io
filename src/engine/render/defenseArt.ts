// Redesigned top-down artwork for the static defence towers and saw-blade arms.
// Each defence is a real emplacement (base gantry + superstructure + animated
// overlay where useful) rather than a generic coloured disc.

import type { DefenseType } from '../../sim/arsenal';
import {
  type Ctx,
  TAU,
  circle,
  fillRR,
  gearPts,
  glowDot,
  groundShadow,
  hazardStrip,
  lin,
  poly,
  radial,
  regularPoly,
  ringOfBolts,
  rivet,
  rivets,
  steelBox,
} from './artKit';

const OUT = '#060c0c';

// ---------------------------------------------------------------------------
// Radiation Tower
// ---------------------------------------------------------------------------

function drawRadiationBase(ctx: Ctx, s: number): void {
  const c = s / 2;
  const R = s * 0.46;
  groundShadow(ctx, c, c + s * 0.02, R * 1.03, R, 0.62);
  poly(
    ctx,
    regularPoly(c, c, R, 8, Math.PI / 8),
    lin(ctx, c - R, c - R, c + R, c + R, [
      [0, '#7f9282'],
      [0.35, '#44564b'],
      [0.72, '#263530'],
      [1, '#111a17'],
    ]),
    '#a9b9a5',
    s * 0.026,
  );
  poly(ctx, regularPoly(c, c, R * 0.93, 8, Math.PI / 8), undefined, 'rgba(226,242,216,0.2)', s * 0.012);
  poly(
    ctx,
    regularPoly(c, c, R * 0.82, 8, Math.PI / 8),
    lin(ctx, c - R, c - R, c + R, c + R, [
      [0, '#283a32'],
      [0.6, '#121d19'],
      [1, '#08100d'],
    ]),
    'rgba(4,9,7,0.85)',
    s * 0.028,
  );
  // Warning-green hazard strips on each side.
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate((i * Math.PI) / 2);
    hazardStrip(ctx, s * -0.2, s * -0.432, s * 0.4, s * 0.052, s * 0.045, '#d7e05a', '#141b16', s * 0.014);
    ctx.restore();
  }
  // Cooling fan housings on the diagonals.
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate(Math.PI / 4 + (i * Math.PI) / 2);
    steelBox(
      ctx,
      s * -0.085,
      s * -0.395,
      s * 0.17,
      s * 0.16,
      s * 0.035,
      lin(ctx, 0, s * -0.395, 0, s * -0.235, [
        [0, '#54685c'],
        [0.5, '#2a3a33'],
        [1, '#111a16'],
      ]),
      OUT,
      s * 0.022,
    );
    circle(ctx, 0, s * -0.315, s * 0.058, radial(ctx, 0, s * -0.315, s * 0.058, [
      [0, '#0f1714'],
      [0.7, '#070c0a'],
      [1, '#25332d'],
    ]), '#030605', s * 0.018);
    ctx.strokeStyle = 'rgba(150,175,155,0.38)';
    ctx.lineWidth = s * 0.014;
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * TAU + 0.4;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * s * 0.012, s * -0.315 + Math.sin(a) * s * 0.012);
      ctx.lineTo(Math.cos(a) * s * 0.05, s * -0.315 + Math.sin(a) * s * 0.05);
      ctx.stroke();
    }
    rivets(ctx, [[s * -0.062, s * -0.375], [s * 0.062, s * -0.375], [s * -0.062, s * -0.255], [s * 0.062, s * -0.255]], s * 0.011, '#d2e0d2');
    ctx.restore();
  }
  // Glowing coolant conduits.
  ctx.save();
  ctx.shadowColor = '#b9ff5c';
  ctx.shadowBlur = s * 0.03;
  ctx.strokeStyle = 'rgba(185,255,92,0.6)';
  ctx.lineWidth = s * 0.016;
  ctx.lineCap = 'round';
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * s * 0.3, c + Math.sin(a) * s * 0.3);
    ctx.lineTo(c + Math.cos(a) * s * 0.235, c + Math.sin(a) * s * 0.235);
    ctx.stroke();
  }
  ctx.restore();
  // Central containment well.
  circle(ctx, c, c, s * 0.3, radial(ctx, c, c, s * 0.3, [
    [0, '#1b2a22'],
    [0.65, '#0c1511'],
    [1, '#050a08'],
  ]), '#040807', s * 0.045);
  circle(ctx, c, c, s * 0.275, undefined, '#63796a', s * 0.022);
  ringOfBolts(ctx, c, c, s * 0.288, 12, s * 0.015, 0, '#dbe8d8');
}

function drawRadiationHead(ctx: Ctx, s: number): void {
  const c = s / 2;
  // Main reactor drum.
  circle(ctx, c, c, s * 0.385, radial(ctx, c - s * 0.1, c - s * 0.12, s * 0.5, [
    [0, '#b3c4ae'],
    [0.28, '#6f8574'],
    [0.62, '#3c5145'],
    [1, '#17231d'],
  ]), OUT, s * 0.03);
  circle(ctx, c, c, s * 0.365, undefined, 'rgba(222,240,214,0.25)', s * 0.012);
  // Drum seams and rim bolts.
  ctx.strokeStyle = 'rgba(6,12,9,0.65)';
  ctx.lineWidth = s * 0.014;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU + 0.13;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * s * 0.315, c + Math.sin(a) * s * 0.315);
    ctx.lineTo(c + Math.cos(a) * s * 0.38, c + Math.sin(a) * s * 0.38);
    ctx.stroke();
  }
  ringOfBolts(ctx, c, c, s * 0.34, 12, s * 0.016, 0, '#e2ecdd');
  // Vent ring.
  circle(ctx, c, c, s * 0.31, '#0a1310', '#030706', s * 0.022);
  for (let i = 0; i < 16; i++) {
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate((i / 16) * TAU);
    fillRR(ctx, s * -0.014, s * -0.306, s * 0.028, s * 0.046, s * 0.006, '#243a2e', '#030706', s * 0.01);
    ctx.restore();
  }
  // Inner chamber ring.
  circle(ctx, c, c, s * 0.238, radial(ctx, c, c, s * 0.238, [
    [0, '#3a5342'],
    [0.72, '#18261e'],
    [1, '#0b130f'],
  ]), '#6b836f', s * 0.022);
  // Glowing core chamber.
  ctx.save();
  ctx.shadowColor = '#b9ff5c';
  ctx.shadowBlur = s * 0.07;
  circle(ctx, c, c, s * 0.185, radial(ctx, c, c, s * 0.185, [
    [0, '#fcffe9'],
    [0.22, '#d9ff8a'],
    [0.5, '#b9ff5c'],
    [0.78, '#5fa922'],
    [1, '#234a0e'],
  ]), '#d9ff8a', s * 0.018);
  ctx.restore();
  // Radiation trefoil symbol.
  ctx.save();
  ctx.translate(c, c);
  for (let k = 0; k < 3; k++) {
    ctx.save();
    ctx.rotate((k * TAU) / 3);
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.112, -Math.PI / 2 - 0.58, -Math.PI / 2 + 0.58);
    ctx.arc(0, 0, s * 0.034, -Math.PI / 2 + 0.58, -Math.PI / 2 - 0.58, true);
    ctx.closePath();
    ctx.fillStyle = '#0d1a0f';
    ctx.fill();
    ctx.strokeStyle = 'rgba(236,255,196,0.5)';
    ctx.lineWidth = s * 0.011;
    ctx.stroke();
    ctx.restore();
  }
  circle(ctx, 0, 0, s * 0.03, '#0d1a0f', 'rgba(236,255,196,0.55)', s * 0.011);
  ctx.restore();
  // Heavy clamps at cardinal points.
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate((i * Math.PI) / 2);
    steelBox(
      ctx,
      s * -0.036,
      s * -0.388,
      s * 0.072,
      s * 0.135,
      s * 0.018,
      lin(ctx, 0, s * -0.388, 0, s * -0.253, [
        [0, '#9bb1a0'],
        [0.45, '#4b6254'],
        [1, '#1c2b23'],
      ]),
      OUT,
      s * 0.022,
    );
    rivet(ctx, 0, s * -0.358, s * 0.016, '#e6f0e2');
    glowDot(ctx, 0, s * -0.278, s * 0.022, '#b9ff5c', '#f4ffd9');
    ctx.restore();
  }
}

function drawRadiationOverlay(ctx: Ctx, s: number): void {
  const c = s / 2;
  ctx.save();
  ctx.translate(c, c);
  ctx.lineCap = 'round';
  for (let k = 0; k < 3; k++) {
    const a0 = (k * TAU) / 3 + 0.2;
    ctx.save();
    ctx.shadowColor = '#b9ff5c';
    ctx.shadowBlur = s * 0.045;
    ctx.strokeStyle = 'rgba(185,255,92,0.55)';
    ctx.lineWidth = s * 0.05;
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.35, a0, a0 + 0.64);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(242,255,214,0.92)';
    ctx.lineWidth = s * 0.014;
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.35, a0 + 0.07, a0 + 0.57);
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = 'rgba(185,255,92,0.4)';
    ctx.lineWidth = s * 0.03;
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.26, a0 + Math.PI, a0 + Math.PI + 0.38);
    ctx.stroke();
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Rotating Blade Tower
// ---------------------------------------------------------------------------

function drawBladesBase(ctx: Ctx, s: number): void {
  const c = s / 2;
  const R = s * 0.46;
  groundShadow(ctx, c, c + s * 0.02, R * 1.03, R, 0.65);
  poly(
    ctx,
    regularPoly(c, c, R, 8, Math.PI / 8),
    lin(ctx, c - R, c - R, c + R, c + R, [
      [0, '#76889a'],
      [0.34, '#3f4f5f'],
      [0.72, '#222d3a'],
      [1, '#0e151e'],
    ]),
    '#9db0c2',
    s * 0.026,
  );
  poly(ctx, regularPoly(c, c, R * 0.93, 8, Math.PI / 8), undefined, 'rgba(222,238,252,0.2)', s * 0.012);
  // Hazard chevron rim made of alternating wedge plates.
  for (let i = 0; i < 8; i++) {
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate((i / 8) * TAU + Math.PI / 8);
    poly(
      ctx,
      [
        [s * -0.095, s * -0.45],
        [s * 0.095, s * -0.45],
        [s * 0.08, s * -0.385],
        [s * -0.08, s * -0.385],
      ],
      i % 2 === 0 ? '#f2b84b' : '#18212b',
      '#080e14',
      s * 0.02,
    );
    if (i % 2 === 0) {
      ctx.strokeStyle = 'rgba(255,244,210,0.55)';
      ctx.lineWidth = s * 0.012;
      ctx.beginPath();
      ctx.moveTo(s * -0.07, s * -0.43);
      ctx.lineTo(s * 0.07, s * -0.43);
      ctx.stroke();
    }
    ctx.restore();
  }
  // Raised motor deck.
  circle(ctx, c, c, s * 0.335, radial(ctx, c - s * 0.06, c - s * 0.06, s * 0.42, [
    [0, '#3b4e60'],
    [0.55, '#1d2b38'],
    [1, '#0c141d'],
  ]), '#050a10', s * 0.03);
  circle(ctx, c, c, s * 0.305, undefined, 'rgba(154,180,204,0.32)', s * 0.014);
  // Anchor brackets at cardinal points.
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate((i * Math.PI) / 2);
    steelBox(
      ctx,
      s * -0.095,
      s * -0.375,
      s * 0.19,
      s * 0.125,
      s * 0.03,
      lin(ctx, 0, s * -0.375, 0, s * -0.25, [
        [0, '#8ea2b5'],
        [0.45, '#45586a'],
        [1, '#18242f'],
      ]),
      OUT,
      s * 0.024,
    );
    rivets(ctx, [[s * -0.07, s * -0.31], [s * 0.07, s * -0.31]], s * 0.015, '#e2eef8');
    glowDot(ctx, 0, s * -0.31, s * 0.024, '#ffb648', '#fff2d6');
    ctx.restore();
  }
  // Drive vents.
  for (let i = 0; i < 8; i++) {
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate((i / 8) * TAU + Math.PI / 8);
    fillRR(ctx, s * -0.03, s * -0.29, s * 0.06, s * 0.065, s * 0.015, '#0a1219', '#487086', s * 0.012);
    ctx.restore();
  }
  circle(ctx, c, c, s * 0.225, radial(ctx, c, c, s * 0.225, [
    [0, '#22313f'],
    [0.7, '#111b25'],
    [1, '#070d13'],
  ]), '#04090e', s * 0.04);
  ringOfBolts(ctx, c, c, s * 0.205, 10, s * 0.016, 0, '#d9e7f3');
}

function drawBladesHead(ctx: Ctx, s: number): void {
  const c = s / 2;
  // Toothed drive gear.
  poly(
    ctx,
    gearPts(c, c, s * 0.235, s * 0.195, 14),
    lin(ctx, c - s * 0.22, c - s * 0.22, c + s * 0.22, c + s * 0.22, [
      [0, '#c2d3e0'],
      [0.4, '#6e8597'],
      [0.8, '#33475a'],
      [1, '#182530'],
    ]),
    OUT,
    s * 0.028,
  );
  circle(ctx, c, c, s * 0.178, radial(ctx, c - s * 0.06, c - s * 0.06, s * 0.24, [
    [0, '#a9bdcc'],
    [0.45, '#5e768a'],
    [1, '#233745'],
  ]), OUT, s * 0.024);
  // Hazard band.
  ctx.save();
  ctx.setLineDash([s * 0.055, s * 0.04]);
  ctx.strokeStyle = '#f2b84b';
  ctx.lineWidth = s * 0.034;
  ctx.beginPath();
  ctx.arc(c, c, s * 0.145, 0, TAU);
  ctx.stroke();
  ctx.restore();
  // Armoured cap.
  circle(ctx, c, c, s * 0.115, radial(ctx, c - s * 0.03, c - s * 0.03, s * 0.14, [
    [0, '#667d90'],
    [0.5, '#33495b'],
    [1, '#15232e'],
  ]), OUT, s * 0.024);
  poly(ctx, regularPoly(c, c, s * 0.055, 6, Math.PI / 6), lin(ctx, c - s * 0.05, c - s * 0.05, c + s * 0.05, c + s * 0.05, [
    [0, '#eef5fa'],
    [0.5, '#8ca2b3'],
    [1, '#3d5263'],
  ]), OUT, s * 0.02);
  circle(ctx, c, c, s * 0.018, '#0a141c', '#f2b84b', s * 0.008);
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    glowDot(ctx, c + Math.cos(a) * s * 0.095, c + Math.sin(a) * s * 0.095, s * 0.022, '#ffb648', '#fff2d6');
  }
}

/** Long serrated saw blade sprite used for the rotating blade arms (horizontal, root at left). */
export function drawBladeArm(ctx: Ctx, w: number, h: number): void {
  const H = h;
  const x0 = w * 0.1;
  const x1 = w * 0.985;
  ctx.save();
  // Main blade body.
  const body: number[][] = [
    [x0, H * 0.34],
    [x0 + w * 0.05, H * 0.2],
    [w * 0.42, H * 0.08],
    [w * 0.78, H * 0.13],
    [x1, H * 0.5],
    [w * 0.78, H * 0.87],
    [w * 0.42, H * 0.92],
    [x0 + w * 0.05, H * 0.8],
    [x0, H * 0.66],
  ];
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 3;
  poly(
    ctx,
    body,
    lin(ctx, 0, 0, 0, H, [
      [0, '#f2f9fd'],
      [0.28, '#b1c6d6'],
      [0.62, '#728b9d'],
      [1, '#314757'],
    ]),
    OUT,
    3,
  );
  ctx.restore();
  // Serrated cutting teeth along the trailing edge.
  for (let i = 0; i < 11; i++) {
    const t = i / 10;
    const tx = w * (0.2 + t * 0.62);
    const baseY = H * (0.88 - t * 0.14);
    const tipY = Math.min(H * 0.995, baseY + H * 0.2);
    poly(
      ctx,
      [
        [tx - w * 0.018, baseY - 2],
        [tx + w * 0.022, baseY - 1],
        [tx + w * 0.004, tipY],
      ],
      lin(ctx, 0, baseY, 0, tipY, [
        [0, '#e9f4fa'],
        [1, '#7b95a8'],
      ]),
      OUT,
      2,
    );
  }
  // Dark reinforced spine.
  poly(
    ctx,
    [
      [x0 + w * 0.02, H * 0.36],
      [w * 0.32, H * 0.2],
      [w * 0.72, H * 0.22],
      [w * 0.82, H * 0.4],
      [w * 0.42, H * 0.5],
      [x0 + w * 0.02, H * 0.58],
    ],
    'rgba(14,26,36,0.82)',
    'rgba(190,216,234,0.35)',
    1.5,
  );
  // Bright sharpened cutting edge.
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(w * 0.24, H * 0.8);
  ctx.lineTo(w * 0.46, H * 0.84);
  ctx.lineTo(w * 0.76, H * 0.8);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(10,22,32,0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(w * 0.5, H * 0.34);
  ctx.lineTo(w * 0.86, H * 0.38);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(w * 0.56, H * 0.6);
  ctx.lineTo(w * 0.8, H * 0.62);
  ctx.stroke();
  // Root cradle + hazard band.
  steelBox(
    ctx,
    x0 - 6,
    H * 0.15,
    w * 0.085,
    H * 0.7,
    6,
    lin(ctx, 0, H * 0.15, 0, H * 0.85, [
      [0, '#93a9ba'],
      [0.45, '#455b6c'],
      [1, '#172530'],
    ]),
    OUT,
    3,
  );
  hazardStrip(ctx, x0 - 2, H * 0.24, w * 0.03, H * 0.52, 6, '#f2b84b', '#141c24', 3);
  rivets(ctx, [[x0 + w * 0.055, H * 0.26], [x0 + w * 0.055, H * 0.74]], 4, '#e9f3fa');
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Push Tower
// ---------------------------------------------------------------------------

function drawPushBase(ctx: Ctx, s: number): void {
  const c = s / 2;
  groundShadow(ctx, c, c + s * 0.02, s * 0.48, s * 0.47, 0.62);
  // Four splayed hydraulic anchor legs.
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate(Math.PI / 4 + (i * Math.PI) / 2);
    // Foot pad.
    steelBox(
      ctx,
      s * -0.105,
      s * -0.468,
      s * 0.21,
      s * 0.095,
      s * 0.03,
      lin(ctx, 0, s * -0.468, 0, s * -0.373, [
        [0, '#9ab5c9'],
        [0.45, '#486477'],
        [1, '#1b2c3a'],
      ]),
      OUT,
      s * 0.024,
    );
    hazardStrip(ctx, s * -0.08, s * -0.452, s * 0.16, s * 0.026, s * 0.024, '#f2b84b', '#131c24', s * 0.008);
    rivets(ctx, [[s * -0.078, s * -0.392], [s * 0.078, s * -0.392]], s * 0.014, '#e2f0fa');
    // Leg arm.
    steelBox(
      ctx,
      s * -0.06,
      s * -0.4,
      s * 0.12,
      s * 0.24,
      s * 0.03,
      lin(ctx, 0, s * -0.4, 0, s * -0.16, [
        [0, '#8aa7bb'],
        [0.45, '#3e596c'],
        [1, '#162531'],
      ]),
      OUT,
      s * 0.024,
    );
    // Chrome piston rod.
    fillRR(ctx, s * -0.024, s * -0.405, s * 0.048, s * 0.16, s * 0.018, lin(ctx, 0, s * -0.405, 0, s * -0.245, [
      [0, '#f2fbff'],
      [0.5, '#93b2c8'],
      [1, '#3a566b'],
    ]), OUT, s * 0.014);
    // Pressure strip.
    ctx.save();
    ctx.shadowColor = '#6fe7ff';
    ctx.shadowBlur = s * 0.03;
    fillRR(ctx, s * -0.012, s * -0.235, s * 0.024, s * 0.06, s * 0.01, '#6fe7ff');
    ctx.restore();
    rivets(ctx, [[s * -0.04, s * -0.18], [s * 0.04, s * -0.18]], s * 0.012, '#deedf8');
    ctx.restore();
  }
  // Central base platform.
  poly(
    ctx,
    regularPoly(c, c, s * 0.34, 8, Math.PI / 8),
    lin(ctx, c - s * 0.34, c - s * 0.34, c + s * 0.34, c + s * 0.34, [
      [0, '#5f7d93'],
      [0.36, '#2d4659'],
      [0.72, '#162633'],
      [1, '#0a141d'],
    ]),
    '#9db9cd',
    s * 0.026,
  );
  poly(ctx, regularPoly(c, c, s * 0.285, 8, Math.PI / 8), lin(ctx, c - s * 0.28, c - s * 0.28, c + s * 0.28, c + s * 0.28, [
    [0, '#223a4b'],
    [0.6, '#101f2b'],
    [1, '#081119'],
  ]), '#040b11', s * 0.028);
  // Energy conduits to the legs.
  ctx.save();
  ctx.shadowColor = '#6fe7ff';
  ctx.shadowBlur = s * 0.035;
  ctx.strokeStyle = 'rgba(111,231,255,0.8)';
  ctx.lineWidth = s * 0.018;
  ctx.lineCap = 'round';
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * s * 0.14, c + Math.sin(a) * s * 0.14);
    ctx.lineTo(c + Math.cos(a) * s * 0.255, c + Math.sin(a) * s * 0.255);
    ctx.lineTo(c + Math.cos(a) * s * 0.31, c + Math.sin(a) * s * 0.31);
    ctx.stroke();
  }
  ctx.restore();
  ringOfBolts(ctx, c, c, s * 0.262, 8, s * 0.016, Math.PI / 8, '#e0effa');
  circle(ctx, c, c, s * 0.2, radial(ctx, c, c, s * 0.2, [
    [0, '#1c3142'],
    [0.65, '#0d1a25'],
    [1, '#060d14'],
  ]), '#040b10', s * 0.036);
}

function drawPushHead(ctx: Ctx, s: number): void {
  const c = s / 2;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = s * 0.05;
  ctx.shadowOffsetY = s * 0.012;
  circle(ctx, c, c, s * 0.31, radial(ctx, c - s * 0.09, c - s * 0.1, s * 0.42, [
    [0, '#b9d3e5'],
    [0.3, '#66879e'],
    [0.62, '#314e63'],
    [1, '#122230'],
  ]), OUT, s * 0.03);
  ctx.restore();
  circle(ctx, c, c, s * 0.293, undefined, 'rgba(222,242,255,0.26)', s * 0.012);
  ringOfBolts(ctx, c, c, s * 0.288, 12, s * 0.015, 0, '#e3f2fc');
  // Armoured stator segments.
  for (let i = 0; i < 6; i++) {
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate((i / 6) * TAU);
    steelBox(
      ctx,
      s * -0.042,
      s * -0.325,
      s * 0.084,
      s * 0.09,
      s * 0.02,
      lin(ctx, 0, s * -0.325, 0, s * -0.235, [
        [0, '#9cb9ce'],
        [0.45, '#44647b'],
        [1, '#172b3a'],
      ]),
      OUT,
      s * 0.022,
    );
    ctx.save();
    ctx.shadowColor = '#6fe7ff';
    ctx.shadowBlur = s * 0.035;
    fillRR(ctx, s * -0.016, s * -0.299, s * 0.032, s * 0.036, s * 0.012, '#7fecff');
    ctx.restore();
    ctx.restore();
  }
  // Inner ring.
  circle(ctx, c, c, s * 0.238, radial(ctx, c, c, s * 0.238, [
    [0, '#324f64'],
    [0.68, '#15293a'],
    [1, '#0a1620'],
  ]), '#061018', s * 0.026);
  // Repulsor cone.
  ctx.save();
  ctx.shadowColor = '#6fe7ff';
  ctx.shadowBlur = s * 0.08;
  circle(ctx, c, c, s * 0.192, radial(ctx, c, c, s * 0.192, [
    [0, '#f6ffff'],
    [0.22, '#c2f6ff'],
    [0.5, '#63d8f5'],
    [0.76, '#2478a8'],
    [1, '#0c2c45'],
  ]), '#dffbff', s * 0.02);
  ctx.restore();
  // Emitter rings.
  for (const [r, a] of [[0.155, 0.72], [0.112, 0.62], [0.07, 0.55]] as const) {
    circle(ctx, c, c, s * r, undefined, `rgba(236,253,255,${a})`, s * 0.016);
  }
  glowDot(ctx, c, c, s * 0.07, '#6fe7ff', '#ffffff');
  // Clamp fins.
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate((i * Math.PI) / 2 + Math.PI / 4);
    poly(
      ctx,
      [
        [s * -0.036, s * -0.345],
        [s * 0.036, s * -0.345],
        [s * 0.026, s * -0.245],
        [s * -0.026, s * -0.245],
      ],
      lin(ctx, 0, s * -0.345, 0, s * -0.245, [
        [0, '#a9c5d9'],
        [0.5, '#4a6a82'],
        [1, '#1a2e3d'],
      ]),
      OUT,
      s * 0.022,
    );
    glowDot(ctx, 0, s * -0.295, s * 0.02, '#6fe7ff', '#f2feff');
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------
// Electrical Gate
// ---------------------------------------------------------------------------

function drawGateBase(ctx: Ctx, s: number): void {
  const c = s / 2;
  groundShadow(ctx, c, c + s * 0.02, s * 0.48, s * 0.46, 0.62);
  // Steel deck with chamfered corners.
  const deck = [
    [-0.34, -0.465],
    [0.34, -0.465],
    [0.465, -0.34],
    [0.465, 0.34],
    [0.34, 0.465],
    [-0.34, 0.465],
    [-0.465, 0.34],
    [-0.465, -0.34],
  ].map(([x, y]) => [c + x * s, c + y * s]);
  poly(
    ctx,
    deck,
    lin(ctx, c - s * 0.45, c - s * 0.45, c + s * 0.45, c + s * 0.45, [
      [0, '#71879a'],
      [0.34, '#3b4e60'],
      [0.72, '#1d2b39'],
      [1, '#0c141d'],
    ]),
    '#a3b6c7',
    s * 0.024,
  );
  const inner = [
    [-0.3, -0.375],
    [0.3, -0.375],
    [0.375, -0.3],
    [0.375, 0.3],
    [0.3, 0.375],
    [-0.3, 0.375],
    [-0.375, 0.3],
    [-0.375, -0.3],
  ].map(([x, y]) => [c + x * s, c + y * s]);
  poly(
    ctx,
    inner,
    lin(ctx, c - s * 0.36, c - s * 0.36, c + s * 0.36, c + s * 0.36, [
      [0, '#223546'],
      [0.6, '#101d29'],
      [1, '#08111a'],
    ]),
    'rgba(3,8,13,0.85)',
    s * 0.028,
  );
  // Hazard strips along top and bottom edges.
  hazardStrip(ctx, c - s * 0.22, c - s * 0.455, s * 0.44, s * 0.052, s * 0.045, '#f2b84b', '#121a22', s * 0.016);
  hazardStrip(ctx, c - s * 0.22, c + s * 0.403, s * 0.44, s * 0.052, s * 0.045, '#f2b84b', '#121a22', s * 0.016);
  // Corner floor grates.
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    ctx.save();
    ctx.translate(c + sx * s * 0.27, c + sy * s * 0.27);
    fillRR(ctx, -s * 0.075, -s * 0.075, s * 0.15, s * 0.15, s * 0.03, '#0a1219', '#435b6f', s * 0.018);
    ctx.strokeStyle = 'rgba(120,150,174,0.4)';
    ctx.lineWidth = s * 0.012;
    for (let k = -1; k <= 1; k++) {
      ctx.beginPath();
      ctx.moveTo(-s * 0.05, k * s * 0.034);
      ctx.lineTo(s * 0.05, k * s * 0.034);
      ctx.stroke();
    }
    ctx.restore();
  }
  // Pylon footprints left and right.
  for (const side of [-1, 1]) {
    const px = c + side * s * 0.3;
    steelBox(ctx, px - s * 0.082, c - s * 0.265, s * 0.164, s * 0.53, s * 0.045, lin(ctx, px - s * 0.08, 0, px + s * 0.08, 0, [
      [0, '#91aabd'],
      [0.45, '#3f586c'],
      [1, '#152432'],
    ]), OUT, s * 0.026);
    fillRR(ctx, px - s * 0.058, c - s * 0.235, s * 0.116, s * 0.47, s * 0.03, lin(ctx, 0, c - s * 0.235, 0, c + s * 0.235, [
      [0, '#2c4457'],
      [0.55, '#162633'],
      [1, '#0a141d'],
    ]), '#040a10', s * 0.022);
    rivets(ctx, [[px, c - s * 0.21], [px, c + s * 0.21]], s * 0.014, '#e1eef8');
    hazardStrip(ctx, px + side * s * 0.054, c - s * 0.17, s * 0.02, s * 0.34, s * 0.03, '#f2b84b', '#131c25', s * 0.006);
  }
  // Central transformer platform.
  steelBox(ctx, c - s * 0.185, c - s * 0.2, s * 0.37, s * 0.4, s * 0.05, lin(ctx, c - s * 0.18, c - s * 0.2, c + s * 0.18, c + s * 0.2, [
    [0, '#56728a'],
    [0.42, '#2a4357'],
    [1, '#0e1c28'],
  ]), OUT, s * 0.026);
  // Ribbed transformer coils.
  for (let i = 0; i < 5; i++) {
    const x = c + s * (-0.13 + i * 0.052);
    fillRR(ctx, x, c - s * 0.15, s * 0.03, s * 0.3, s * 0.012, lin(ctx, 0, c - s * 0.15, 0, c + s * 0.15, [
      [0, '#f0cf95'],
      [0.4, '#b57c3f'],
      [1, '#4f2e13'],
    ]), OUT, s * 0.014);
  }
  // Feeder conduits to the pylons.
  ctx.save();
  ctx.shadowColor = '#8fdcff';
  ctx.shadowBlur = s * 0.035;
  ctx.strokeStyle = 'rgba(143,220,255,0.85)';
  ctx.lineWidth = s * 0.018;
  ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(c + side * s * 0.17, c - s * 0.075);
    ctx.lineTo(c + side * s * 0.225, c - s * 0.075);
    ctx.lineTo(c + side * s * 0.225, c - s * 0.16);
    ctx.lineTo(c + side * s * 0.28, c - s * 0.16);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(c + side * s * 0.17, c + s * 0.075);
    ctx.lineTo(c + side * s * 0.225, c + s * 0.075);
    ctx.lineTo(c + side * s * 0.225, c + s * 0.16);
    ctx.lineTo(c + side * s * 0.28, c + s * 0.16);
    ctx.stroke();
  }
  ctx.restore();
  circle(ctx, c, c, s * 0.135, radial(ctx, c, c, s * 0.135, [
    [0, '#1d3345'],
    [0.7, '#0d1a25'],
    [1, '#060d14'],
  ]), '#040a10', s * 0.028);
}

function drawGateHead(ctx: Ctx, s: number): void {
  const c = s / 2;
  // Twin armoured pylon columns.
  for (const side of [-1, 1]) {
    const px = c + side * s * 0.3;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = s * 0.04;
    ctx.shadowOffsetX = -side * s * 0.012;
    steelBox(ctx, px - s * 0.062, c - s * 0.315, s * 0.124, s * 0.63, s * 0.045, lin(ctx, px - s * 0.06, 0, px + s * 0.06, 0, [
      [0, '#b8d0e2'],
      [0.3, '#64829a'],
      [0.68, '#2d475c'],
      [1, '#112130'],
    ]), OUT, s * 0.026);
    ctx.restore();
    // Ribbed ceramic insulator stack down the column.
    for (let i = 0; i < 7; i++) {
      const y = c + s * (-0.24 + i * 0.08);
      fillRR(ctx, px - s * 0.044, y - s * 0.018, s * 0.088, s * 0.036, s * 0.014, i % 2 === 0 ? '#d9e6ef' : '#738ba0', OUT, s * 0.014);
      if (i % 2 === 0) fillRR(ctx, px - s * 0.03, y - s * 0.01, s * 0.06, s * 0.012, s * 0.005, 'rgba(255,255,255,0.5)');
    }
    // Top and bottom caps.
    for (const cy of [c - s * 0.288, c + s * 0.288]) {
      steelBox(ctx, px - s * 0.05, cy - s * 0.03, s * 0.1, s * 0.06, s * 0.018, lin(ctx, 0, cy - s * 0.03, 0, cy + s * 0.03, [
        [0, '#a9c3d7'],
        [0.5, '#486579'],
        [1, '#1a2c3a'],
      ]), OUT, s * 0.018);
      glowDot(ctx, px, cy, s * 0.024, '#8fdcff', '#f2fcff');
    }
    // Glowing inner emitter strip facing the gate gap.
    const innerX = px - side * s * 0.058;
    ctx.save();
    ctx.shadowColor = '#8fdcff';
    ctx.shadowBlur = s * 0.045;
    fillRR(ctx, innerX - s * 0.01, c - s * 0.2, s * 0.02, s * 0.4, s * 0.01, '#9fe2ff');
    ctx.restore();
    // Emitter nodes.
    for (const ny of [-0.18, 0, 0.18]) {
      glowDot(ctx, innerX - side * s * 0.012, c + s * ny, s * 0.03, '#8fdcff', '#ffffff');
    }
    rivets(ctx, [[px - side * s * 0.03, c - s * 0.29], [px - side * s * 0.03, c + s * 0.29]], s * 0.011, '#e4f1fb');
  }
  // Central arc junction / coil.
  steelBox(ctx, c - s * 0.09, c - s * 0.11, s * 0.18, s * 0.22, s * 0.05, lin(ctx, c - s * 0.09, c - s * 0.11, c + s * 0.09, c + s * 0.11, [
    [0, '#a9c3d7'],
    [0.4, '#4c6c83'],
    [1, '#152938'],
  ]), OUT, s * 0.024);
  ctx.save();
  ctx.shadowColor = '#8fdcff';
  ctx.shadowBlur = s * 0.07;
  circle(ctx, c, c, s * 0.068, radial(ctx, c, c, s * 0.068, [
    [0, '#ffffff'],
    [0.3, '#d6f4ff'],
    [0.66, '#6fcdf5'],
    [1, '#1b5a85'],
  ]), '#eafaff', s * 0.016);
  ctx.restore();
  for (const side of [-1, 1]) {
    ctx.strokeStyle = 'rgba(180,225,250,0.65)';
    ctx.lineWidth = s * 0.018;
    for (const tieY of [-0.16, 0.16]) {
      ctx.beginPath();
      ctx.moveTo(c + side * s * 0.075, c + s * tieY);
      ctx.lineTo(c + side * s * 0.24, c + s * tieY * 1.2);
      ctx.stroke();
    }
  }
}

function drawGateOverlay(ctx: Ctx, s: number): void {
  const c = s / 2;
  const rnd = (seed: number, i: number): number => {
    const v = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453;
    return v - Math.floor(v);
  };
  const bolt = (x0: number, y0: number, x1: number, y1: number, jag: number, seed: number, width: number, alpha: number): void => {
    const steps = 8;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const x = x0 + (x1 - x0) * t + (rnd(seed, i) - 0.5) * jag * 0.4;
      const y = y0 + (y1 - y0) * t + (rnd(seed + 7, i) - 0.5) * jag;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(x1, y1);
    ctx.save();
    ctx.shadowColor = '#8fdcff';
    ctx.shadowBlur = s * 0.065;
    ctx.strokeStyle = `rgba(95,178,255,${0.5 * alpha})`;
    ctx.lineWidth = width * 2.9;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.strokeStyle = `rgba(236,251,255,${1 * alpha})`;
    ctx.lineWidth = width;
    ctx.stroke();
    ctx.restore();
  };
  ctx.save();
  const leftX = c - s * 0.225;
  const rightX = c + s * 0.225;
  // Main cross-gate arcs.
  bolt(leftX, c - s * 0.06, rightX, c + s * 0.03, s * 0.2, 1, s * 0.023, 1);
  bolt(rightX, c - s * 0.08, leftX, c + s * 0.07, s * 0.16, 2, s * 0.018, 0.95);
  bolt(leftX, c + s * 0.08, c + s * 0.04, c - s * 0.02, s * 0.12, 3, s * 0.014, 0.85);
  bolt(rightX, c + s * 0.07, c - s * 0.03, c - s * 0.04, s * 0.13, 4, s * 0.014, 0.9);
  // Secondary wild branches.
  bolt(leftX + 4, c - s * 0.12, rightX - 8, c + s * 0.12, s * 0.22, 5, s * 0.012, 0.78);
  bolt(rightX - 6, c - s * 0.13, c + s * 0.02, c + s * 0.09, s * 0.1, 6, s * 0.012, 0.78);
  // Crackling micro-arcs orbiting the central coil.
  ctx.save();
  ctx.shadowColor = '#8fdcff';
  ctx.shadowBlur = s * 0.06;
  ctx.strokeStyle = 'rgba(206,242,255,0.72)';
  ctx.lineWidth = s * 0.012;
  ctx.lineCap = 'round';
  for (let k = 0; k < 4; k++) {
    const a = rnd(21, k) * TAU;
    const r = s * (0.06 + 0.035 * rnd(22, k));
    const cx = c + s * 0.03 * Math.cos(a);
    const cy = c + s * 0.03 * Math.sin(a);
    ctx.beginPath();
    ctx.arc(cx, cy, r, a, a + 1.2 + rnd(23, k));
    ctx.stroke();
  }
  ctx.restore();
  // Stray sparks.
  for (let i = 0; i < 14; i++) {
    const a = rnd(11, i) * TAU;
    const r = s * (0.07 + rnd(12, i) * 0.19);
    glowDot(ctx, c + Math.cos(a) * r, c + Math.sin(a) * r * 1.15, s * (0.014 + rnd(13, i) * 0.014), '#9fe2ff', '#ffffff');
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Black Hole Tower
// ---------------------------------------------------------------------------

function drawBlackHoleBase(ctx: Ctx, s: number): void {
  const c = s / 2;
  groundShadow(ctx, c, c + s * 0.02, s * 0.49, s * 0.48, 0.68);
  // Backing ring.
  circle(ctx, c, c, s * 0.4, radial(ctx, c, c, s * 0.4, [
    [0, '#1d1736'],
    [0.7, '#0c091c'],
    [1, '#05040c'],
  ]), '#04030a', s * 0.035);
  // Segmented containment gantry plates.
  for (let i = 0; i < 8; i++) {
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate((i / 8) * TAU + Math.PI / 8);
    steelBox(
      ctx,
      s * -0.152,
      s * -0.475,
      s * 0.304,
      s * 0.12,
      s * 0.03,
      lin(ctx, 0, s * -0.475, 0, s * -0.355, [
        [0, '#938cc4'],
        [0.4, '#4c477f'],
        [1, '#1b1838'],
      ]),
      OUT,
      s * 0.026,
    );
    fillRR(ctx, s * -0.125, s * -0.455, s * 0.25, s * 0.022, s * 0.01, 'rgba(215,205,255,0.28)');
    rivets(ctx, [[s * -0.11, s * -0.395], [s * 0.11, s * -0.395]], s * 0.016, '#e6e0ff');
    ctx.save();
    ctx.shadowColor = '#a06bff';
    ctx.shadowBlur = s * 0.045;
    fillRR(ctx, s * -0.06, s * -0.388, s * 0.12, s * 0.024, s * 0.012, '#a06bff');
    ctx.restore();
    ctx.restore();
  }
  // Inner energy rails.
  ctx.save();
  ctx.shadowColor = '#a06bff';
  ctx.shadowBlur = s * 0.04;
  circle(ctx, c, c, s * 0.315, undefined, 'rgba(160,107,255,0.75)', s * 0.018);
  ctx.restore();
  // Containment clamp struts.
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate(Math.PI / 4 + (i * Math.PI) / 2);
    steelBox(
      ctx,
      s * -0.048,
      s * -0.365,
      s * 0.096,
      s * 0.165,
      s * 0.024,
      lin(ctx, 0, s * -0.365, 0, s * -0.2, [
        [0, '#a39bd6'],
        [0.42, '#514b8c'],
        [1, '#1e1a40'],
      ]),
      OUT,
      s * 0.024,
    );
    fillRR(ctx, s * -0.012, s * -0.33, s * 0.024, s * 0.1, s * 0.01, '#0d0a20', '#7d6ec9', s * 0.012);
    rivet(ctx, 0, s * -0.225, s * 0.017, '#ebe6ff');
    glowDot(ctx, 0, s * -0.345, s * 0.024, '#a06bff', '#f4eeff');
    ctx.restore();
  }
  // Inner containment well.
  circle(ctx, c, c, s * 0.3, radial(ctx, c, c, s * 0.3, [
    [0, '#1d1738'],
    [0.6, '#0c0a1e'],
    [1, '#050410'],
  ]), '#05040d', s * 0.04);
  circle(ctx, c, c, s * 0.278, undefined, '#5d55a0', s * 0.02);
  ringOfBolts(ctx, c, c, s * 0.29, 12, s * 0.015, 0, '#e2dcff');
  // Radial warning chevrons pointing inwards.
  for (let i = 0; i < 8; i++) {
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate((i / 8) * TAU);
    poly(ctx, [
      [s * -0.03, s * -0.262],
      [0, s * -0.288],
      [s * 0.03, s * -0.262],
      [0, s * -0.275],
    ], 'rgba(190,160,255,0.7)');
    ctx.restore();
  }
}

function drawBlackHoleHead(ctx: Ctx, s: number): void {
  const c = s / 2;
  // Gravitational lensing halo.
  ctx.save();
  ctx.shadowColor = '#a06bff';
  ctx.shadowBlur = s * 0.06;
  circle(ctx, c, c, s * 0.238, undefined, 'rgba(154,112,255,0.42)', s * 0.026);
  circle(ctx, c, c, s * 0.216, undefined, 'rgba(220,198,255,0.6)', s * 0.011);
  ctx.restore();
  // Event horizon sphere.
  circle(ctx, c, c, s * 0.19, radial(ctx, c, c, s * 0.19, [
    [0, '#1b1236'],
    [0.48, '#080513'],
    [0.78, '#020106'],
    [1, '#000000'],
  ], 0, c - s * 0.035, c - s * 0.035), '#030208', s * 0.024);
  // Photon ring rim light.
  ctx.save();
  ctx.shadowColor = '#c9a8ff';
  ctx.shadowBlur = s * 0.04;
  ctx.strokeStyle = 'rgba(225,206,255,0.9)';
  ctx.lineWidth = s * 0.014;
  ctx.beginPath();
  ctx.arc(c, c, s * 0.186, Math.PI * 0.86, Math.PI * 1.42);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(154,96,255,0.75)';
  ctx.lineWidth = s * 0.01;
  ctx.beginPath();
  ctx.arc(c, c, s * 0.186, Math.PI * 1.78, Math.PI * 2.3);
  ctx.stroke();
  ctx.restore();
  // Subtle inner glow crescent.
  ctx.save();
  ctx.strokeStyle = 'rgba(120,72,220,0.35)';
  ctx.lineWidth = s * 0.02;
  ctx.beginPath();
  ctx.arc(c, c, s * 0.165, Math.PI * 0.1, Math.PI * 0.62);
  ctx.stroke();
  ctx.restore();
}

function drawBlackHoleOverlay(ctx: Ctx, s: number): void {
  const c = s / 2;
  ctx.save();
  ctx.translate(c, c);
  ctx.lineCap = 'round';
  // Spiral accretion arms.
  const arms = 4;
  for (let arm = 0; arm < arms; arm++) {
    const base = (arm / arms) * TAU + 0.35;
    const pts: number[][] = [];
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      const r = s * (0.185 + t * 0.15);
      const a = base + t * 2.25;
      pts.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
    ctx.save();
    ctx.shadowColor = '#a06bff';
    ctx.shadowBlur = s * 0.035;
    ctx.strokeStyle = arm % 2 === 0 ? 'rgba(160,107,255,0.62)' : 'rgba(206,154,255,0.58)';
    ctx.lineWidth = s * 0.038;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.stroke();
    ctx.strokeStyle = 'rgba(244,232,255,0.82)';
    ctx.lineWidth = s * 0.012;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.stroke();
    ctx.restore();
    // Bright knots along the arm.
    for (let k = 2; k <= 14; k += 4) {
      const [x, y] = pts[k];
      glowDot(ctx, x, y, s * 0.022, arm % 2 === 0 ? '#c59bff' : '#ffb3f0', '#ffffff');
    }
  }
  // Outer dust ring.
  ctx.strokeStyle = 'rgba(170,120,255,0.35)';
  ctx.lineWidth = s * 0.012;
  ctx.setLineDash([s * 0.05, s * 0.035]);
  ctx.beginPath();
  ctx.arc(0, 0, s * 0.255, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Public dispatchers
// ---------------------------------------------------------------------------

export function drawDefenseBase(type: DefenseType, ctx: Ctx, s: number): void {
  switch (type) {
    case 'radiation':
      drawRadiationBase(ctx, s);
      break;
    case 'blades':
      drawBladesBase(ctx, s);
      break;
    case 'push':
      drawPushBase(ctx, s);
      break;
    case 'gate':
      drawGateBase(ctx, s);
      break;
    case 'blackhole':
      drawBlackHoleBase(ctx, s);
      break;
    default:
      drawRadiationBase(ctx, s);
  }
}

export function drawDefenseHead(type: DefenseType, ctx: Ctx, s: number): void {
  switch (type) {
    case 'radiation':
      drawRadiationHead(ctx, s);
      break;
    case 'blades':
      drawBladesHead(ctx, s);
      break;
    case 'push':
      drawPushHead(ctx, s);
      break;
    case 'gate':
      drawGateHead(ctx, s);
      break;
    case 'blackhole':
      drawBlackHoleHead(ctx, s);
      break;
    default:
      drawRadiationHead(ctx, s);
  }
}

export function drawDefenseOverlay(type: DefenseType, ctx: Ctx, s: number): void {
  if (type === 'radiation') drawRadiationOverlay(ctx, s);
  else if (type === 'gate') drawGateOverlay(ctx, s);
  else if (type === 'blackhole') drawBlackHoleOverlay(ctx, s);
}
