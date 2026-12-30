import type { BunkerDrawContext, IsoPoint } from './bunker-iso';

export type StationId = 'coding_desk' | 'test_bench' | 'verifier_table' | 'waiting_lounge';
export type DaemonPose = 'typing_back' | 'verifying_back' | 'couch_front' | 'walk';

export interface StationSlot {
  u: number;
  v: number;
  pose: DaemonPose;
  facing: 1 | -1;
}

export interface StationDefinition {
  id: StationId;
  label: string;
  accent: string;
  labelAnchor: { u: number; v: number };
  sortDepth: number; // u + v center for painter's depth order
  slots: StationSlot[];
  patrols: Array<{ u: number; v: number }>;
}

export const STATION_DEFINITIONS: Record<StationId, StationDefinition> = {
  coding_desk: {
    id: 'coding_desk',
    label: 'Coding Desk',
    accent: '#8b5cf6',
    labelAnchor: { u: 0.22, v: 0.90 },
    sortDepth: 0.25 + 0.72,
    slots: [
      { u: 0.28, v: 0.77, pose: 'typing_back', facing: 1 },
      { u: 0.34, v: 0.80, pose: 'walk', facing: 1 },
      { u: 0.21, v: 0.83, pose: 'walk', facing: 1 },
      { u: 0.36, v: 0.71, pose: 'walk', facing: -1 },
    ],
    patrols: [
      { u: 0.34, v: 0.81 },
      { u: 0.38, v: 0.67 },
      { u: 0.26, v: 0.84 },
    ],
  },
  test_bench: {
    id: 'test_bench',
    label: 'Test Bench',
    accent: '#00e5ff',
    labelAnchor: { u: 0.40, v: 0.57 },
    sortDepth: 0.415 + 0.395,
    slots: [
      { u: 0.44, v: 0.45, pose: 'typing_back', facing: 1 },
      { u: 0.50, v: 0.47, pose: 'walk', facing: -1 },
      { u: 0.33, v: 0.46, pose: 'walk', facing: 1 },
    ],
    patrols: [
      { u: 0.50, v: 0.48 },
      { u: 0.36, v: 0.50 },
      { u: 0.49, v: 0.36 },
    ],
  },
  verifier_table: {
    id: 'verifier_table',
    label: 'Verifier Table',
    accent: '#ff2e6e',
    labelAnchor: { u: 0.64, v: 0.49 },
    sortDepth: 0.64 + 0.305,
    slots: [
      { u: 0.60, v: 0.37, pose: 'verifying_back', facing: -1 },
      { u: 0.67, v: 0.41, pose: 'verifying_back', facing: -1 },
      { u: 0.54, v: 0.38, pose: 'walk', facing: 1 },
    ],
    patrols: [
      { u: 0.55, v: 0.40 },
      { u: 0.69, v: 0.43 },
      { u: 0.75, v: 0.34 },
    ],
  },
  waiting_lounge: {
    id: 'waiting_lounge',
    label: 'Waiting Lounge',
    accent: '#ffb830',
    labelAnchor: { u: 0.74, v: 0.93 },
    sortDepth: 0.765 + 0.655,
    slots: [
      { u: 0.76, v: 0.66, pose: 'couch_front', facing: 1 },
      { u: 0.80, v: 0.66, pose: 'couch_front', facing: 1 },
      { u: 0.72, v: 0.66, pose: 'couch_front', facing: 1 },
      { u: 0.86, v: 0.72, pose: 'walk', facing: -1 },
    ],
    patrols: [
      { u: 0.76, v: 0.66 },
      { u: 0.86, v: 0.71 },
      { u: 0.64, v: 0.72 },
    ],
  },
};

const STATION_ORDER: readonly StationId[] = [
  'verifier_table',
  'test_bench',
  'coding_desk',
  'waiting_lounge',
];

function safeMod(value: number, modulus = 1): number {
  return ((value % modulus) + modulus) % modulus;
}

function snap(value: number): number {
  return Math.round(value);
}

interface FurniturePalette {
  outline: string;
  shadow: string;
  shadowSoft: string;
  deskTop: string;
  deskTopHighlight: string;
  deskLeft: string;
  deskRight: string;
  legTop: string;
  legLeft: string;
  legRight: string;
  metalCrossbar: string;
  bezelTop: string;
  bezelLeft: string;
  bezelRight: string;
  crtTop: string;
  crtLeft: string;
  crtRight: string;
  crtVent: string;
  screenBg: string;
  crtScreenBg: string;
  keyBaseTop: string;
  keyBaseLeft: string;
  keyBaseRight: string;
  keyLight: string;
  keyDim: string;
  mousePad: string;
  mouseBody: string;
  chairTop: string;
  chairMid: string;
  chairDark: string;
  chairBase: string;
  sofaTop: string;
  sofaBack: string;
  sofaLeft: string;
  sofaRight: string;
  sofaBase: string;
  sofaTuft: string;
  sofaCrease: string;
  sofaHighlight: string;
  paperFill: string;
  paperShade: string;
  paperText: string;
  checkGreen: string;
  tabletTop: string;
  tabletSide: string;
  labelBg: string;
  labelBorder: string;
  labelText: string;
}

function getPalette(scheme: 'light' | 'dark'): FurniturePalette {
  if (scheme === 'light') {
    return {
      outline: '#1e293b',
      shadow: 'rgba(15, 23, 42, 0.22)',
      shadowSoft: 'rgba(15, 23, 42, 0.12)',
      deskTop: '#cbd5e1',
      deskTopHighlight: 'rgba(255, 255, 255, 0.6)',
      deskLeft: '#94a3b8',
      deskRight: '#7888a0',
      legTop: '#64748b',
      legLeft: '#475569',
      legRight: '#334155',
      metalCrossbar: '#475569',
      bezelTop: '#94a3b8',
      bezelLeft: '#64748b',
      bezelRight: '#475569',
      crtTop: '#cbd5e1',
      crtLeft: '#94a3b8',
      crtRight: '#64748b',
      crtVent: '#475569',
      screenBg: '#0f172a',
      crtScreenBg: '#062618',
      keyBaseTop: '#f1f5f9',
      keyBaseLeft: '#cbd5e1',
      keyBaseRight: '#94a3b8',
      keyLight: '#475569',
      keyDim: '#64748b',
      mousePad: '#475569',
      mouseBody: '#1e293b',
      chairTop: '#475569',
      chairMid: '#334155',
      chairDark: '#1e293b',
      chairBase: '#334155',
      sofaTop: '#8b7cb8',
      sofaBack: '#6d5d9a',
      sofaLeft: '#5c4d87',
      sofaRight: '#463a6b',
      sofaBase: '#3c315c',
      sofaTuft: '#31264d',
      sofaCrease: '#3b305b',
      sofaHighlight: 'rgba(255, 255, 255, 0.34)',
      paperFill: '#ffffff',
      paperShade: '#e2e8f0',
      paperText: '#334155',
      checkGreen: '#059669',
      tabletTop: '#f8fafc',
      tabletSide: '#94a3b8',
      labelBg: 'rgba(248, 250, 252, 0.88)',
      labelBorder: 'rgba(15, 23, 42, 0.18)',
      labelText: '#0f172a',
    };
  }

  return {
    outline: '#0a0e1a',
    shadow: 'rgba(3, 6, 14, 0.62)',
    shadowSoft: 'rgba(3, 6, 14, 0.36)',
    deskTop: '#7b8aa1',
    deskTopHighlight: 'rgba(218, 230, 248, 0.34)',
    deskLeft: '#526078',
    deskRight: '#384459',
    legTop: '#4a576f',
    legLeft: '#354055',
    legRight: '#232c3d',
    metalCrossbar: '#2b3548',
    bezelTop: '#96a5bc',
    bezelLeft: '#64738b',
    bezelRight: '#445168',
    crtTop: '#9aa8be',
    crtLeft: '#6a7991',
    crtRight: '#48566d',
    crtVent: '#263042',
    screenBg: '#0b1220',
    crtScreenBg: '#041d12',
    keyBaseTop: '#b7c3d4',
    keyBaseLeft: '#7a889e',
    keyBaseRight: '#505e75',
    keyLight: '#283347',
    keyDim: '#1c2434',
    mousePad: '#2d374c',
    mouseBody: '#6d5da8',
    chairTop: '#4c5a74',
    chairMid: '#2f3a4f',
    chairDark: '#1b2333',
    chairBase: '#222b3d',
    sofaTop: '#72659c',
    sofaBack: '#55497a',
    sofaLeft: '#463b67',
    sofaRight: '#31294b',
    sofaBase: '#28213e',
    sofaTuft: '#1f1932',
    sofaCrease: '#2a2240',
    sofaHighlight: 'rgba(210, 198, 245, 0.28)',
    paperFill: '#eef2f7',
    paperShade: '#cbd5e1',
    paperText: '#334155',
    checkGreen: '#10b981',
    tabletTop: '#e2e8f0',
    tabletSide: '#64748b',
    labelBg: 'rgba(11, 17, 29, 0.80)',
    labelBorder: 'rgba(148, 163, 184, 0.24)',
    labelText: '#e2e8f0',
  };
}

function drawFloorShadow(
  bctx: BunkerDrawContext,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  color: string,
): void {
  const padU = 0.01;
  const padV = 0.01;
  const pts: IsoPoint[] = [
    bctx.iso(u0 - padU * 0.4, v0 - padV * 0.3, 0),
    bctx.iso(u1 + padU, v0 - padV * 0.2, 0),
    bctx.iso(u1 + padU, v1 + padV, 0),
    bctx.iso(u0 - padU * 0.2, v1 + padV, 0),
  ];
  bctx.drawPoly(pts, color);
}

function drawFourLeggedDesk(
  bctx: BunkerDrawContext,
  p: FurniturePalette,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  h: number,
): void {
  const legW = 0.012;
  const legD = 0.012;
  const inset = 0.008;
  const topThickness = 2.3;
  const legH = h - topThickness;

  // Floor contact shadow beneath desk
  drawFloorShadow(bctx, u0, v0, u1, v1, p.shadow);

  // Subtle floor AO under legs
  const legCoords: Array<[number, number]> = [
    [u0 + inset, v0 + inset],
    [u1 - inset - legW, v0 + inset],
    [u0 + inset, v1 - inset - legD],
    [u1 - inset - legW, v1 - inset - legD],
  ];

  // Back leg first
  const [bU, bV] = legCoords[0]!;
  bctx.drawIsoBox(bU, bV, legW, legD, 0, legH, {
    top: p.legTop,
    left: p.legLeft,
    right: p.legRight,
    outline: p.outline,
  });

  // Back crossbar along v = v0 + inset (connecting back-left to back-right legs)
  bctx.drawIsoBox(
    u0 + inset + legW,
    v0 + inset + 0.002,
    u1 - u0 - inset * 2 - legW * 2,
    0.007,
    3.6,
    1.1,
    {
      top: p.legTop,
      left: p.metalCrossbar,
      right: p.legRight,
      outline: p.outline,
    },
  );

  // Right-back leg
  const [rU, rV] = legCoords[1]!;
  bctx.drawIsoBox(rU, rV, legW, legD, 0, legH, {
    top: p.legTop,
    left: p.legLeft,
    right: p.legRight,
    outline: p.outline,
  });

  // Left-front leg
  const [lU, lV] = legCoords[2]!;
  bctx.drawIsoBox(lU, lV, legW, legD, 0, legH, {
    top: p.legTop,
    left: p.legLeft,
    right: p.legRight,
    outline: p.outline,
  });

  // Side crossbar on front-left connecting left leg to front leg
  bctx.drawIsoBox(
    u0 + inset + legW,
    v1 - inset - legD + 0.002,
    u1 - u0 - inset * 2 - legW * 2,
    0.007,
    3.2,
    1.0,
    {
      top: p.legTop,
      left: p.legLeft,
      right: p.legRight,
      outline: p.outline,
    },
  );

  // Front-bottom leg
  const [fU, fV] = legCoords[3]!;
  bctx.drawIsoBox(fU, fV, legW, legD, 0, legH, {
    top: p.legTop,
    left: p.legLeft,
    right: p.legRight,
    outline: p.outline,
  });

  // Desktop slab
  bctx.drawIsoBox(u0, v0, u1 - u0, v1 - v0, legH, topThickness, {
    top: p.deskTop,
    left: p.deskLeft,
    right: p.deskRight,
    outline: p.outline,
  });

  // Crisp top-edge bevel highlight along back-left and back-right rims
  const ctx = bctx.ctx;
  const h0 = bctx.iso(u0 + 0.003, v1 - 0.004, h);
  const h1 = bctx.iso(u0 + 0.003, v0 + 0.003, h);
  const h2 = bctx.iso(u1 - 0.004, v0 + 0.003, h);
  ctx.save();
  ctx.strokeStyle = p.deskTopHighlight;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(snap(h0.x), snap(h0.y));
  ctx.lineTo(snap(h1.x), snap(h1.y));
  ctx.lineTo(snap(h2.x), snap(h2.y));
  ctx.stroke();
  ctx.restore();
}

function drawDeskKeyboard(
  bctx: BunkerDrawContext,
  p: FurniturePalette,
  u0: number,
  v0: number,
  du: number,
  dv: number,
  z: number,
): void {
  bctx.drawIsoBox(u0, v0, du, dv, z, 1.3, {
    top: p.keyBaseTop,
    left: p.keyBaseLeft,
    right: p.keyBaseRight,
    outline: p.outline,
  });

  // Tiny isometric keycap rows on top face
  const ctx = bctx.ctx;
  ctx.save();
  ctx.lineWidth = 0.7;
  const rows = 3;
  const cols = 6;
  for (let r = 0; r < rows; r += 1) {
    const ru = u0 + ((r + 0.5) / rows) * du * 0.84 + du * 0.08;
    for (let c = 0; c < cols; c += 1) {
      const cv = v0 + ((c + 0.5) / cols) * dv * 0.84 + dv * 0.08;
      const pt = bctx.iso(ru, cv, z + 1.35);
      ctx.fillStyle = (r === 2 && c === 2) || (r === 0 && c === 5) ? p.keyDim : p.keyLight;
      ctx.fillRect(snap(pt.x), snap(pt.y), 1, 1);
    }
  }
  ctx.restore();
}

function drawSwivelChair(
  bctx: BunkerDrawContext,
  p: FurniturePalette,
  u: number,
  v: number,
): void {
  const ctx = bctx.ctx;

  // Soft caster contact shadow
  const shadowPts: IsoPoint[] = [
    bctx.iso(u - 0.025, v - 0.02, 0),
    bctx.iso(u + 0.032, v - 0.02, 0),
    bctx.iso(u + 0.032, v + 0.026, 0),
    bctx.iso(u - 0.025, v + 0.026, 0),
  ];
  bctx.drawPoly(shadowPts, p.shadowSoft);

  // 5-spoke rolling caster base on the floor
  const hubFloor = bctx.iso(u + 0.004, v + 0.002, 1.3);
  const spokeOffsets: Array<[number, number]> = [
    [-0.022, -0.012],
    [0.022, -0.014],
    [0.028, 0.006],
    [0.006, 0.022],
    [-0.020, 0.014],
  ];

  ctx.save();
  for (const [du, dv] of spokeOffsets) {
    const tip = bctx.iso(u + 0.004 + du, v + 0.002 + dv, 0.5);
    // Dark outline under spoke
    ctx.strokeStyle = p.outline;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(snap(hubFloor.x), snap(hubFloor.y));
    ctx.lineTo(snap(tip.x), snap(tip.y));
    ctx.stroke();

    // Inner slate spoke
    ctx.strokeStyle = p.chairMid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(snap(hubFloor.x), snap(hubFloor.y));
    ctx.lineTo(snap(tip.x), snap(tip.y));
    ctx.stroke();

    // Tiny caster wheel dot
    ctx.fillStyle = p.outline;
    ctx.fillRect(snap(tip.x) - 1, snap(tip.y), 2, 2);
  }

  // Hydraulic central cylinder stem
  const stemTop = bctx.iso(u + 0.004, v + 0.002, 6.0);
  ctx.strokeStyle = p.outline;
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(snap(hubFloor.x), snap(hubFloor.y));
  ctx.lineTo(snap(stemTop.x), snap(stemTop.y));
  ctx.stroke();
  ctx.strokeStyle = p.chairTop;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(snap(hubFloor.x), snap(hubFloor.y));
  ctx.lineTo(snap(stemTop.x), snap(stemTop.y));
  ctx.stroke();
  ctx.restore();

  // Thin seat cushion lip peeking right beneath the daemon's lower waist
  bctx.drawIsoBox(u - 0.012, v - 0.014, 0.032, 0.030, 5.2, 1.8, {
    top: p.chairMid,
    left: p.chairDark,
    right: p.chairBase,
    outline: p.outline,
  });

  // Ergonomic curved backrest positioned behind the seated daemon (+u side)
  // Covers lower back/waist so upper torso, typing arms, head & horns stay crisp
  const backU = u + 0.008;
  bctx.drawIsoBox(backU, v - 0.021, 0.009, 0.042, 6.8, 8.6, {
    top: p.chairTop,
    left: p.chairDark,
    right: p.chairMid,
    outline: p.outline,
  });

  // Subtle curved top highlight + lumbar seam on the backrest (+u face)
  const bTopL = bctx.iso(backU + 0.009, v + 0.019, 15.0);
  const bTopR = bctx.iso(backU + 0.009, v - 0.019, 15.0);
  const seamT = bctx.iso(backU + 0.009, v, 14.2);
  const seamB = bctx.iso(backU + 0.009, v, 7.6);
  ctx.save();
  ctx.strokeStyle = p.chairTop;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(snap(bTopL.x), snap(bTopL.y));
  ctx.lineTo(snap(bTopR.x), snap(bTopR.y));
  ctx.stroke();

  ctx.strokeStyle = p.chairDark;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(snap(seamT.x), snap(seamT.y));
  ctx.lineTo(snap(seamB.x), snap(seamB.y));
  ctx.stroke();

  // Small side armrest stubs framing the chair
  const armL0 = bctx.iso(backU, v + 0.020, 10.6);
  const armL1 = bctx.iso(u - 0.005, v + 0.020, 10.6);
  ctx.strokeStyle = p.outline;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(snap(armL0.x), snap(armL0.y));
  ctx.lineTo(snap(armL1.x), snap(armL1.y));
  ctx.stroke();
  ctx.strokeStyle = p.chairTop;
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(snap(armL0.x), snap(armL0.y) - 0.4);
  ctx.lineTo(snap(armL1.x), snap(armL1.y) - 0.4);
  ctx.stroke();
  ctx.restore();
}

function drawCodingDeskBack(bctx: BunkerDrawContext, p: FurniturePalette): void {
  const u0 = 0.17;
  const u1 = 0.33;
  const v0 = 0.66;
  const v1 = 0.78;
  const h = 14;

  drawFourLeggedDesk(bctx, p, u0, v0, u1, v1, h);

  // Monitor stand base & vertical neck (back-left side of desk facing +u toward daemon)
  bctx.drawIsoBox(0.184, 0.688, 0.036, 0.038, h, 1.3, {
    top: p.bezelTop,
    left: p.bezelLeft,
    right: p.bezelRight,
    outline: p.outline,
  });
  bctx.drawIsoBox(0.192, 0.701, 0.013, 0.013, h + 1.3, 3.6, {
    top: p.bezelLeft,
    left: p.bezelRight,
    right: p.legRight,
    outline: p.outline,
  });

  // Wide-bezel widescreen monitor on stand (screen on +u face looking down-right toward daemon)
  const monU = 0.190;
  const monDU = 0.015;
  const monV0 = 0.666;
  const monDV = 0.088;
  const monZ = h + 4.4;
  const monH = 15.8;

  bctx.drawIsoBox(monU, monV0, monDU, monDV, monZ, monH, {
    top: p.bezelTop,
    left: p.bezelLeft,
    right: p.bezelRight,
    outline: p.outline,
  });

  // Recessed dark screen quad on the +u face (facing daemon at u=0.28, v=0.77)
  const ctx = bctx.ctx;
  const scrU = monU + monDU + 0.0005;
  const sV0 = monV0 + 0.006;
  const sV1 = monV0 + monDV - 0.006;
  const sZ0 = monZ + 1.8;
  const sZ1 = monZ + monH - 1.7;

  const scrPts: IsoPoint[] = [
    bctx.iso(scrU, sV1, sZ1),
    bctx.iso(scrU, sV0, sZ1),
    bctx.iso(scrU, sV0, sZ0),
    bctx.iso(scrU, sV1, sZ0),
  ];

  // Subtle ambient screen glow in dark mode
  if (bctx.scheme === 'dark') {
    ctx.save();
    ctx.shadowColor = 'rgba(0, 229, 255, 0.45)';
    ctx.shadowBlur = 4;
    bctx.drawPoly(scrPts, p.screenBg, p.outline, 0.7);
    ctx.restore();
  } else {
    bctx.drawPoly(scrPts, p.screenBg, p.outline, 0.7);
  }

  // Animated syntax-colored code lines inside the widescreen monitor
  const phase = safeMod(bctx.pulsePhase, 1);
  const codeRows: Array<{ zFrac: number; start: number; len: number; color: string }> = [
    { zFrac: 0.80, start: 0.08, len: 0.62, color: '#00e5ff' },
    { zFrac: 0.62, start: 0.16, len: 0.48, color: '#4ade80' },
    { zFrac: 0.44, start: 0.16, len: 0.70, color: '#f472b6' },
    { zFrac: 0.26, start: 0.10, len: 0.36, color: '#fbbf24' },
  ];
  const scrollShift = Math.floor(phase * 4);

  ctx.save();
  ctx.lineWidth = 1.25;
  ctx.lineCap = 'square';
  for (let i = 0; i < codeRows.length; i += 1) {
    const row = codeRows[(i + scrollShift) % codeRows.length]!;
    const zLine = sZ0 + (sZ1 - sZ0) * (1 - i * 0.21 - 0.16);
    const vStart = sV1 - (sV1 - sV0) * row.start;
    const vEnd = sV1 - (sV1 - sV0) * Math.min(0.92, row.start + row.len);
    const a = bctx.iso(scrU, vStart, zLine);
    const b = bctx.iso(scrU, vEnd, zLine);
    ctx.strokeStyle = row.color;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();

    // Blinking cursor at the end of the bottom active line
    if (i === codeRows.length - 1 && safeMod(phase * 2, 1) < 0.55) {
      ctx.fillStyle = '#e0f2fe';
      ctx.fillRect(snap(b.x) + 1, snap(b.y) - 1, 1.5, 2.2);
    }
  }
  ctx.restore();

  // Pink/purple spiral notebook with bright pages on the left edge of the desk
  bctx.drawIsoBox(0.184, 0.742, 0.048, 0.032, h, 1.2, {
    top: '#c026d3',
    left: '#f8fafc',
    right: '#7e22ce',
    outline: p.outline,
  });
  // Top bright inner page half + purple spine edge
  const pagePts: IsoPoint[] = [
    bctx.iso(0.188, 0.746, h + 1.25),
    bctx.iso(0.228, 0.746, h + 1.25),
    bctx.iso(0.228, 0.764, h + 1.25),
    bctx.iso(0.188, 0.764, h + 1.25),
  ];
  bctx.drawPoly(pagePts, '#f472b6');
  const noteSpinePts: IsoPoint[] = [
    bctx.iso(0.184, 0.766, h + 1.25),
    bctx.iso(0.232, 0.766, h + 1.25),
    bctx.iso(0.232, 0.774, h + 1.25),
    bctx.iso(0.184, 0.774, h + 1.25),
  ];
  bctx.drawPoly(noteSpinePts, '#6d28d9');
  // Tiny notebook binding rings
  ctx.save();
  ctx.fillStyle = p.outline;
  for (let i = 0; i < 4; i += 1) {
    const pt = bctx.iso(0.191 + i * 0.011, 0.745, h + 1.3);
    ctx.fillRect(snap(pt.x), snap(pt.y), 1, 1);
  }
  ctx.restore();

  // Isometric keyboard + mouse pad + mouse in front of monitor
  drawDeskKeyboard(bctx, p, 0.238, 0.694, 0.030, 0.056, h);

  // Mouse pad
  const padPts: IsoPoint[] = [
    bctx.iso(0.244, 0.666, h + 0.15),
    bctx.iso(0.280, 0.666, h + 0.15),
    bctx.iso(0.280, 0.688, h + 0.15),
    bctx.iso(0.244, 0.688, h + 0.15),
  ];
  bctx.drawPoly(padPts, p.mousePad, p.outline, 0.75);

  // Mouse pebble on pad
  bctx.drawIsoBox(0.256, 0.672, 0.014, 0.010, h + 0.2, 1.0, {
    top: '#8b5cf6',
    left: p.mouseBody,
    right: p.chairDark,
    outline: p.outline,
  });
}

function drawTestBenchBack(bctx: BunkerDrawContext, p: FurniturePalette): void {
  const u0 = 0.34;
  const u1 = 0.49;
  const v0 = 0.34;
  const v1 = 0.45;
  const h = 14;

  drawFourLeggedDesk(bctx, p, u0, v0, u1, v1, h);

  const phase = safeMod(bctx.pulsePhase, 1);

  // Retro CRT rear cathode bulge box
  bctx.drawIsoBox(0.351, 0.356, 0.016, 0.042, h + 1.8, 10.6, {
    top: p.crtLeft,
    left: p.crtRight,
    right: p.crtVent,
    outline: p.outline,
  });

  // Chunky retro CRT front casing
  const crtU = 0.365;
  const crtDU = 0.036;
  const crtV0 = 0.346;
  const crtDV = 0.062;
  const crtZ = h + 0.6;
  const crtH = 14.6;

  bctx.drawIsoBox(crtU, crtV0, crtDU, crtDV, crtZ, crtH, {
    top: p.crtTop,
    left: p.crtLeft,
    right: p.crtRight,
    outline: p.outline,
  });

  // Side cooling vent slits on the CRT left (+v) face
  const ctx = bctx.ctx;
  ctx.save();
  ctx.strokeStyle = p.crtVent;
  ctx.lineWidth = 0.9;
  for (let i = 0; i < 3; i += 1) {
    const vz = crtZ + 4 + i * 3;
    const va = bctx.iso(crtU + 0.008, crtV0 + crtDV, vz);
    const vb = bctx.iso(crtU + 0.028, crtV0 + crtDV, vz);
    ctx.beginPath();
    ctx.moveTo(snap(va.x), snap(va.y));
    ctx.lineTo(snap(vb.x), snap(vb.y));
    ctx.stroke();
  }
  ctx.restore();

  // Recessed glowing green CRT test-runner screen on +u face
  const scrU = crtU + crtDU + 0.0005;
  const sV0 = crtV0 + 0.007;
  const sV1 = crtV0 + crtDV - 0.007;
  const sZ0 = crtZ + 2.4;
  const sZ1 = crtZ + crtH - 2.0;
  const scrPts: IsoPoint[] = [
    bctx.iso(scrU, sV1, sZ1),
    bctx.iso(scrU, sV0, sZ1),
    bctx.iso(scrU, sV0, sZ0),
    bctx.iso(scrU, sV1, sZ0),
  ];

  if (bctx.scheme === 'dark') {
    ctx.save();
    ctx.shadowColor = 'rgba(57, 255, 136, 0.52)';
    ctx.shadowBlur = 4;
    bctx.drawPoly(scrPts, p.crtScreenBg, p.outline, 0.7);
    ctx.restore();
  } else {
    bctx.drawPoly(scrPts, p.crtScreenBg, p.outline, 0.7);
  }

  // Animated green test-runner terminal lines
  const lines = [0.76, 0.54, 0.82, 0.38];
  const tick = Math.floor(phase * 4);
  ctx.save();
  ctx.lineWidth = 1.15;
  for (let i = 0; i < lines.length; i += 1) {
    const len = lines[(i + tick) % lines.length]!;
    const zl = sZ0 + (sZ1 - sZ0) * (1 - i * 0.22 - 0.16);
    const a = bctx.iso(scrU, sV1 - (sV1 - sV0) * 0.10, zl);
    const b = bctx.iso(scrU, sV1 - (sV1 - sV0) * Math.min(0.90, 0.10 + len * 0.78), zl);
    ctx.strokeStyle = i === 0 ? '#a7f3d0' : '#39ff88';
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  // Tiny green power LED on lower bezel corner
  const led = bctx.iso(scrU, sV0 + 0.002, crtZ + 1.1);
  ctx.fillStyle = safeMod(phase * 3, 1) < 0.85 ? '#39ff88' : '#14532d';
  ctx.fillRect(snap(led.x), snap(led.y), 1.5, 1.5);
  ctx.restore();

  // Keyboard right in front of the CRT
  drawDeskKeyboard(bctx, p, 0.409, 0.354, 0.028, 0.052, h);

  // Green PCB breadboard on the front-left of the workbench
  bctx.drawIsoBox(0.352, 0.412, 0.044, 0.030, h, 1.1, {
    top: '#22c55e',
    left: '#16a34a',
    right: '#14532d',
    outline: p.outline,
  });
  // Tiny black IC chip + gold solder dots on the PCB
  bctx.drawIsoBox(0.366, 0.421, 0.016, 0.012, h + 1.1, 0.9, {
    top: '#1e293b',
    left: '#0f172a',
    right: '#020617',
    outline: p.outline,
  });
  ctx.save();
  ctx.fillStyle = '#fde047';
  const pin1 = bctx.iso(0.358, 0.420, h + 1.15);
  const pin2 = bctx.iso(0.358, 0.432, h + 1.15);
  const pin3 = bctx.iso(0.388, 0.420, h + 1.15);
  ctx.fillRect(snap(pin1.x), snap(pin1.y), 1, 1);
  ctx.fillRect(snap(pin2.x), snap(pin2.y), 1, 1);
  ctx.fillRect(snap(pin3.x), snap(pin3.y), 1, 1);
  ctx.restore();

  // Amber logic test module
  bctx.drawIsoBox(0.402, 0.416, 0.019, 0.020, h, 2.5, {
    top: '#fbbf24',
    left: '#d97706',
    right: '#92400e',
    outline: p.outline,
  });
  // Red logic test module
  bctx.drawIsoBox(0.425, 0.420, 0.018, 0.019, h, 2.1, {
    top: '#f87171',
    left: '#dc2626',
    right: '#991b1b',
    outline: p.outline,
  });

  // Blinking indicator pixels on modules
  ctx.save();
  const amberLed = bctx.iso(0.411, 0.426, h + 2.55);
  ctx.fillStyle = safeMod(phase * 2, 1) < 0.5 ? '#fef08a' : '#78350f';
  ctx.fillRect(snap(amberLed.x), snap(amberLed.y), 1.5, 1.5);
  const redLed = bctx.iso(0.434, 0.429, h + 2.15);
  ctx.fillStyle = safeMod(phase * 2 + 0.5, 1) < 0.5 ? '#fecaca' : '#7f1d1d';
  ctx.fillRect(snap(redLed.x), snap(redLed.y), 1.5, 1.5);
  ctx.restore();
}

function drawVerifierTableBack(bctx: BunkerDrawContext, p: FurniturePalette): void {
  const u0 = 0.56;
  const u1 = 0.72;
  const v0 = 0.24;
  const v1 = 0.37;
  const h = 14;

  drawFourLeggedDesk(bctx, p, u0, v0, u1, v1, h);

  // Subtle tilted white checklist sheet on the desk right in front of the verifier daemon
  const sheetPts: IsoPoint[] = [
    bctx.iso(0.606, 0.284, h + 0.15),
    bctx.iso(0.654, 0.292, h + 0.15),
    bctx.iso(0.646, 0.348, h + 0.15),
    bctx.iso(0.598, 0.340, h + 0.15),
  ];
  bctx.drawPoly(sheetPts, p.paperFill, p.outline, 0.8);

  // Faint sheet shadow strip
  const sheetEdgePts: IsoPoint[] = [
    bctx.iso(0.600, 0.340, h + 0.12),
    bctx.iso(0.648, 0.348, h + 0.12),
    bctx.iso(0.646, 0.352, h + 0.10),
    bctx.iso(0.598, 0.344, h + 0.10),
  ];
  bctx.drawPoly(sheetEdgePts, p.paperShade);

  // Checklist text lines & bright green checkmarks
  const ctx = bctx.ctx;
  const phase = safeMod(bctx.pulsePhase, 1);
  ctx.save();
  for (let i = 0; i < 4; i += 1) {
    const t = 0.20 + i * 0.20;
    const rowU = 0.606 - i * 0.0015;
    const rowV = 0.284 + t * 0.056;
    const checkPt = bctx.iso(rowU + 0.008, rowV + 0.003, h + 0.2);
    const lineA = bctx.iso(rowU + 0.017, rowV + 0.004, h + 0.2);
    const lineB = bctx.iso(rowU + 0.041, rowV + 0.008, h + 0.2);

    ctx.strokeStyle = p.paperText;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(lineA.x, lineA.y);
    ctx.lineTo(lineB.x, lineB.y);
    ctx.stroke();

    // Bright green pixel checkmark (4th subtly pulses)
    const active = i < 3 || safeMod(phase * 2, 1) < 0.7;
    if (active) {
      ctx.strokeStyle = p.checkGreen;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(checkPt.x - 1.2, checkPt.y);
      ctx.lineTo(checkPt.x - 0.2, checkPt.y + 1.0);
      ctx.lineTo(checkPt.x + 1.4, checkPt.y - 1.1);
      ctx.stroke();
    }
  }
  ctx.restore();

  // Small white verification pad/device near the front corner
  bctx.drawIsoBox(0.652, 0.336, 0.025, 0.022, h, 1.4, {
    top: p.tabletTop,
    left: p.tabletSide,
    right: p.legRight,
    outline: p.outline,
  });
  // Tiny green/cyan verification strip on tablet face
  const padScr: IsoPoint[] = [
    bctx.iso(0.656, 0.340, h + 1.45),
    bctx.iso(0.673, 0.340, h + 1.45),
    bctx.iso(0.673, 0.351, h + 1.45),
    bctx.iso(0.656, 0.351, h + 1.45),
  ];
  bctx.drawPoly(padScr, '#0f766e');

  // 3 upright colored binders stacked neatly on the right side (back-to-front: purple -> cyan -> red)
  const binders: Array<{ u: number; v: number; top: string; left: string; right: string }> = [
    { u: 0.664, v: 0.258, top: '#a78bfa', left: '#8b5cf6', right: '#5b21b6' },
    { u: 0.678, v: 0.258, top: '#67e8f9', left: '#06b6d4', right: '#0e7490' },
    { u: 0.692, v: 0.258, top: '#fb7185', left: '#e11d48', right: '#881337' },
  ];
  for (const binder of binders) {
    bctx.drawIsoBox(binder.u, binder.v, 0.012, 0.050, h, 12.6, {
      top: binder.top,
      left: binder.left,
      right: binder.right,
      outline: p.outline,
    });
    // White spine label stripe on the visible front-left (+v) spine face
    const labelPts: IsoPoint[] = [
      bctx.iso(binder.u + 0.002, binder.v + 0.050, h + 9.2),
      bctx.iso(binder.u + 0.010, binder.v + 0.050, h + 9.2),
      bctx.iso(binder.u + 0.010, binder.v + 0.050, h + 5.8),
      bctx.iso(binder.u + 0.002, binder.v + 0.050, h + 5.8),
    ];
    bctx.drawPoly(labelPts, p.paperFill);

    // Subtle white page stack peeking on top edge
    const pagesTop: IsoPoint[] = [
      bctx.iso(binder.u + 0.002, binder.v + 0.005, h + 12.65),
      bctx.iso(binder.u + 0.010, binder.v + 0.005, h + 12.65),
      bctx.iso(binder.u + 0.010, binder.v + 0.046, h + 12.65),
      bctx.iso(binder.u + 0.002, binder.v + 0.046, h + 12.65),
    ];
    bctx.drawPoly(pagesTop, p.paperShade);
  }
}

function drawVerifierTableFront(bctx: BunkerDrawContext, p: FurniturePalette): void {
  // Subtle crisp foreground edge rim only (keeps standing verifier daemon fully clear)
  const ctx = bctx.ctx;
  const a = bctx.iso(0.64, 0.37, 13.6);
  const b = bctx.iso(0.72, 0.37, 13.6);
  ctx.save();
  ctx.strokeStyle = p.deskTopHighlight;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(snap(a.x), snap(a.y));
  ctx.lineTo(snap(b.x), snap(b.y));
  ctx.stroke();
  ctx.restore();
}

function drawSofaBack(bctx: BunkerDrawContext, p: FurniturePalette): void {
  const u0 = 0.68;
  const u1 = 0.85;
  const v0 = 0.60;
  const v1 = 0.71;

  // Floor contact shadow
  drawFloorShadow(bctx, u0, v0, u1, v1, p.shadow);

  // 4 short stubby legs
  const legW = 0.013;
  const legD = 0.013;
  const legCoords: Array<[number, number]> = [
    [u0 + 0.006, v0 + 0.006],
    [u1 - 0.019, v0 + 0.006],
    [u0 + 0.006, v1 - 0.019],
    [u1 - 0.019, v1 - 0.019],
  ];
  for (const [lu, lv] of legCoords) {
    bctx.drawIsoBox(lu, lv, legW, legD, 0, 2.2, {
      top: p.legTop,
      left: p.sofaTuft,
      right: p.outline,
      outline: p.outline,
    });
  }

  // Base apron frame
  bctx.drawIsoBox(u0, v0, u1 - u0, v1 - v0, 2.2, 3.2, {
    top: p.sofaLeft,
    left: p.sofaBase,
    right: p.sofaRight,
    outline: p.outline,
  });

  // Thick tufted backrest facing front-left (+v)
  bctx.drawIsoBox(u0, v0, u1 - u0, 0.036, 5.0, 11.4, {
    top: p.sofaTop,
    left: p.sofaBack,
    right: p.sofaRight,
    outline: p.outline,
  });

  // Tufted button indentations + vertical cushion seam on front backrest face (+v at v0 + 0.036)
  const ctx = bctx.ctx;
  ctx.save();
  const midU = (u0 + u1) * 0.5;
  const seamTop = bctx.iso(midU, v0 + 0.036, 15.8);
  const seamBot = bctx.iso(midU, v0 + 0.036, 6.2);
  ctx.strokeStyle = p.sofaCrease;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(snap(seamTop.x), snap(seamTop.y));
  ctx.lineTo(snap(seamBot.x), snap(seamBot.y));
  ctx.stroke();

  // Button tufts on left and right backrest panels
  const tuftUs = [u0 + 0.045, u0 + 0.125];
  const tuftZs = [12.8, 9.6];
  for (const tu of tuftUs) {
    for (const tz of tuftZs) {
      const pt = bctx.iso(tu, v0 + 0.036, tz);
      ctx.fillStyle = p.sofaTuft;
      ctx.fillRect(snap(pt.x), snap(pt.y), 2, 2);
      ctx.fillStyle = p.sofaHighlight;
      ctx.fillRect(snap(pt.x), snap(pt.y) - 1, 1, 1);
    }
  }
  ctx.restore();

  // 2 plush seat cushions with lavender top highlights
  bctx.drawIsoBox(u0 + 0.023, v0 + 0.036, 0.062, 0.072, 5.2, 3.3, {
    top: p.sofaTop,
    left: p.sofaLeft,
    right: p.sofaRight,
    outline: p.outline,
  });
  bctx.drawIsoBox(u0 + 0.086, v0 + 0.036, 0.062, 0.072, 5.2, 3.3, {
    top: p.sofaTop,
    left: p.sofaLeft,
    right: p.sofaRight,
    outline: p.outline,
  });

  // Left rounded armrest
  bctx.drawIsoBox(u0, v0 + 0.008, 0.024, 0.104, 3.8, 7.6, {
    top: p.sofaTop,
    left: p.sofaBack,
    right: p.sofaRight,
    outline: p.outline,
  });

  // Right rounded armrest
  bctx.drawIsoBox(u1 - 0.024, v0 + 0.008, 0.024, 0.104, 3.8, 7.6, {
    top: p.sofaTop,
    left: p.sofaLeft,
    right: p.sofaRight,
    outline: p.outline,
  });

  // Top backrest specular highlight bevel
  const hA = bctx.iso(u0 + 0.008, v0 + 0.006, 16.4);
  const hB = bctx.iso(u1 - 0.008, v0 + 0.006, 16.4);
  ctx.save();
  ctx.strokeStyle = p.sofaHighlight;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(snap(hA.x), snap(hA.y));
  ctx.lineTo(snap(hB.x), snap(hB.y));
  ctx.stroke();
  ctx.restore();
}

function drawLoungeFront(bctx: BunkerDrawContext, p: FurniturePalette): void {
  // 1. Low 4-legged slate coffee table (u: 0.68..0.76, v: 0.73..0.81, h: 8)
  const tu0 = 0.68;
  const tu1 = 0.76;
  const tv0 = 0.73;
  const tv1 = 0.81;
  const th = 8;

  drawFloorShadow(bctx, tu0, tv0, tu1, tv1, p.shadow);

  const legCoords: Array<[number, number]> = [
    [tu0 + 0.006, tv0 + 0.006],
    [tu1 - 0.017, tv0 + 0.006],
    [tu0 + 0.006, tv1 - 0.017],
    [tu1 - 0.017, tv1 - 0.017],
  ];
  for (const [lu, lv] of legCoords) {
    bctx.drawIsoBox(lu, lv, 0.011, 0.011, 0, th - 1.8, {
      top: p.legTop,
      left: p.legLeft,
      right: p.legRight,
      outline: p.outline,
    });
  }

  bctx.drawIsoBox(tu0, tv0, tu1 - tu0, tv1 - tv0, th - 1.8, 1.8, {
    top: p.deskTop,
    left: p.deskLeft,
    right: p.deskRight,
    outline: p.outline,
  });

  // Glowing cyan sticky note / tablet resting on the coffee table
  const ctx = bctx.ctx;
  const pulse = 0.75 + 0.25 * Math.sin(safeMod(bctx.pulsePhase, 1) * Math.PI * 2);
  const notePts: IsoPoint[] = [
    bctx.iso(0.706, 0.752, th + 0.2),
    bctx.iso(0.738, 0.756, th + 0.2),
    bctx.iso(0.734, 0.786, th + 0.2),
    bctx.iso(0.702, 0.782, th + 0.2),
  ];

  if (bctx.scheme === 'dark') {
    ctx.save();
    ctx.shadowColor = `rgba(0, 229, 255, ${(0.55 * pulse).toFixed(2)})`;
    ctx.shadowBlur = 5;
    bctx.drawPoly(notePts, '#67e8f9', p.outline, 0.75);
    ctx.restore();
  } else {
    bctx.drawPoly(notePts, '#22d3ee', p.outline, 0.75);
  }

  // Tiny note line mark
  const nA = bctx.iso(0.710, 0.766, th + 0.25);
  const nB = bctx.iso(0.728, 0.769, th + 0.25);
  ctx.save();
  ctx.strokeStyle = '#0e7490';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(nA.x, nA.y);
  ctx.lineTo(nB.x, nB.y);
  ctx.stroke();
  ctx.restore();

  // 2. Tufted purple 1-seater armchair (u: 0.60..0.69, v: 0.79..0.89) facing back-right (-v)
  const au0 = 0.60;
  const au1 = 0.69;
  const av0 = 0.79;
  const av1 = 0.89;

  drawFloorShadow(bctx, au0, av0, au1, av1, p.shadow);

  // Short stubby legs
  const armLegs: Array<[number, number]> = [
    [au0 + 0.006, av0 + 0.006],
    [au1 - 0.019, av0 + 0.006],
    [au0 + 0.006, av1 - 0.019],
    [au1 - 0.019, av1 - 0.019],
  ];
  for (const [lu, lv] of armLegs) {
    bctx.drawIsoBox(lu, lv, 0.013, 0.013, 0, 2.2, {
      top: p.legTop,
      left: p.sofaTuft,
      right: p.outline,
      outline: p.outline,
    });
  }

  // Base apron
  bctx.drawIsoBox(au0, av0, au1 - au0, av1 - av0, 2.2, 3.0, {
    top: p.sofaLeft,
    left: p.sofaBase,
    right: p.sofaRight,
    outline: p.outline,
  });

  // Inner plush seat cushion facing back-right (-v)
  bctx.drawIsoBox(au0 + 0.020, av0 + 0.004, au1 - au0 - 0.040, 0.062, 5.2, 3.2, {
    top: p.sofaTop,
    left: p.sofaLeft,
    right: p.sofaRight,
    outline: p.outline,
  });

  // Side armrests
  bctx.drawIsoBox(au0, av0 + 0.004, 0.021, 0.092, 3.8, 7.6, {
    top: p.sofaTop,
    left: p.sofaBack,
    right: p.sofaRight,
    outline: p.outline,
  });
  bctx.drawIsoBox(au1 - 0.021, av0 + 0.004, 0.021, 0.092, 3.8, 7.6, {
    top: p.sofaTop,
    left: p.sofaLeft,
    right: p.sofaRight,
    outline: p.outline,
  });

  // Thick backrest on the foreground (+v) edge facing viewer
  bctx.drawIsoBox(au0, av1 - 0.032, au1 - au0, 0.032, 4.0, 12.2, {
    top: p.sofaTop,
    left: p.sofaBack,
    right: p.sofaRight,
    outline: p.outline,
  });

  // Subtle tuft dots on the outer backrest
  ctx.save();
  for (const offset of [0.028, 0.062]) {
    const pt = bctx.iso(au0 + offset, av1, 11.4);
    ctx.fillStyle = p.sofaTuft;
    ctx.fillRect(snap(pt.x), snap(pt.y), 1.5, 1.5);
  }
  const cTopA = bctx.iso(au0 + 0.006, av1 - 0.026, 16.2);
  const cTopB = bctx.iso(au1 - 0.006, av1 - 0.026, 16.2);
  ctx.strokeStyle = p.sofaHighlight;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(snap(cTopA.x), snap(cTopA.y));
  ctx.lineTo(snap(cTopB.x), snap(cTopB.y));
  ctx.stroke();
  ctx.restore();
}

export function getStationSlots(
  bctx: BunkerDrawContext,
): Record<
  StationId,
  {
    slots: Array<{ x: number; y: number; u: number; v: number; pose: DaemonPose; facing: 1 | -1 }>;
    patrols: IsoPoint[];
    label: IsoPoint;
  }
> {
  const mapEntry = (def: StationDefinition) => ({
    slots: def.slots.map((slot) => {
      const pt = bctx.iso(slot.u, slot.v, 0);
      return {
        x: pt.x,
        y: pt.y,
        u: slot.u,
        v: slot.v,
        pose: slot.pose,
        facing: slot.facing,
      };
    }),
    patrols: def.patrols.map((pt) => bctx.iso(pt.u, pt.v, 0)),
    label: bctx.iso(def.labelAnchor.u, def.labelAnchor.v, 0),
  });

  return {
    coding_desk: mapEntry(STATION_DEFINITIONS.coding_desk),
    test_bench: mapEntry(STATION_DEFINITIONS.test_bench),
    verifier_table: mapEntry(STATION_DEFINITIONS.verifier_table),
    waiting_lounge: mapEntry(STATION_DEFINITIONS.waiting_lounge),
  };
}

export function drawWorkstation(
  bctx: BunkerDrawContext,
  stationId: StationId,
  layer: 'back' | 'front',
): void {
  const p = getPalette(bctx.scheme);

  if (layer === 'back') {
    switch (stationId) {
      case 'coding_desk':
        drawCodingDeskBack(bctx, p);
        break;
      case 'test_bench':
        drawTestBenchBack(bctx, p);
        break;
      case 'verifier_table':
        drawVerifierTableBack(bctx, p);
        break;
      case 'waiting_lounge':
        drawSofaBack(bctx, p);
        break;
    }
    return;
  }

  switch (stationId) {
    case 'coding_desk':
      drawSwivelChair(bctx, p, 0.28, 0.77);
      break;
    case 'test_bench':
      drawSwivelChair(bctx, p, 0.44, 0.45);
      break;
    case 'verifier_table':
      drawVerifierTableFront(bctx, p);
      break;
    case 'waiting_lounge':
      drawLoungeFront(bctx, p);
      break;
  }
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export function drawStationLabels(bctx: BunkerDrawContext): void {
  const ctx = bctx.ctx;
  const p = getPalette(bctx.scheme);

  ctx.save();
  ctx.font = 'bold 7px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (const id of STATION_ORDER) {
    const def = STATION_DEFINITIONS[id];
    const anchor = bctx.iso(def.labelAnchor.u, def.labelAnchor.v, 0);
    const textW = Math.ceil(ctx.measureText(def.label).width);
    const pillW = textW + 8;
    const pillH = 11;
    const halfW = pillW * 0.5;
    const cx = Math.max(halfW + 4, Math.min(bctx.width - halfW - 4, snap(anchor.x)));
    const cy = Math.max(pillH * 0.5 + 2, Math.min(bctx.height - pillH * 0.5 - 2, snap(anchor.y)));
    const x = cx - halfW;
    const y = cy - pillH * 0.5;

    drawRoundedRectPath(ctx, x, y, pillW, pillH, 3);
    ctx.fillStyle = p.labelBg;
    ctx.fill();
    ctx.strokeStyle = p.labelBorder;
    ctx.lineWidth = 0.75;
    ctx.stroke();

    ctx.fillStyle = p.labelText;
    ctx.fillText(def.label, cx, cy + 0.4);
  }

  ctx.restore();
}
