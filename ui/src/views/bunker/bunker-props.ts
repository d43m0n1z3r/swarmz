import type { BunkerDrawContext, IsoPoint } from './bunker-iso';

/**
 * Safe positive modulo so animation phases never produce negative values.
 */
function posMod(value: number, modulus: number): number {
  return ((value % modulus) + modulus) % modulus;
}

/**
 * Deterministic hash in [0, 1) for static/twinkle LED pattern variation.
 */
function hash01(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

interface PropsPalette {
  outline: string;
  shadow: string;
  rackTop: string;
  rackTopInset: string;
  rackTopRim: string;
  rackSide: string;
  rackSideAlt: string;
  rackFront: string;
  rackCavity: string;
  rackBayBg: string;
  rackBayBgAlt: string;
  rackDivider: string;
  rackVent: string;
  rackKick: string;
  rackHandle: string;
  ledGreen: string;
  ledCyan: string;
  ledAmber: string;
  ledRed: string;
  ledDim: string;
  cabTrimDark: string;
  cabCavity: string;
  cabDeckDark: string;
  cabCoinBg: string;
  cabCoinSlot: string;
}

const DARK_PROPS: PropsPalette = {
  outline: '#0a0e1a',
  shadow: 'rgba(2, 6, 16, 0.52)',
  rackTop: '#2b364d',
  rackTopInset: '#1e273a',
  rackTopRim: '#4a5c7e',
  rackSide: '#1f293d',
  rackSideAlt: '#172032',
  rackFront: '#131a29',
  rackCavity: '#090d18',
  rackBayBg: '#162033',
  rackBayBgAlt: '#11192a',
  rackDivider: '#2d3a54',
  rackVent: '#0d1322',
  rackKick: '#0f1624',
  rackHandle: '#3d4f70',
  ledGreen: '#39ff88',
  ledCyan: '#00e5ff',
  ledAmber: '#ffd166',
  ledRed: '#ff2a6d',
  ledDim: '#1f2e42',
  cabTrimDark: '#161b2b',
  cabCavity: '#090d18',
  cabDeckDark: '#1b2234',
  cabCoinBg: '#141926',
  cabCoinSlot: '#ff5c4d',
};

const LIGHT_PROPS: PropsPalette = {
  outline: '#1e293b',
  shadow: 'rgba(15, 23, 42, 0.16)',
  rackTop: '#64748b',
  rackTopInset: '#475569',
  rackTopRim: '#cbd5e1',
  rackSide: '#475569',
  rackSideAlt: '#334155',
  rackFront: '#334155',
  rackCavity: '#0f172a',
  rackBayBg: '#1e293b',
  rackBayBgAlt: '#172033',
  rackDivider: '#64748b',
  rackVent: '#0f172a',
  rackKick: '#1e293b',
  rackHandle: '#94a3b8',
  ledGreen: '#10b981',
  ledCyan: '#06b6d4',
  ledAmber: '#f59e0b',
  ledRed: '#ef4444',
  ledDim: '#334155',
  cabTrimDark: '#1e293b',
  cabCavity: '#0f172a',
  cabDeckDark: '#334155',
  cabCoinBg: '#1e293b',
  cabCoinSlot: '#f97316',
};

function getPalette(scheme: 'light' | 'dark'): PropsPalette {
  return scheme === 'dark' ? DARK_PROPS : LIGHT_PROPS;
}

/**
 * Draw an isometric parallelogram on a plane perpendicular to U (left-wall front face, facing +u).
 * Coordinates span v in [v0, v1] and z in [z0, z1] at constant u.
 */
function drawUFaceRect(
  bctx: BunkerDrawContext,
  u: number,
  v0: number,
  v1: number,
  z0: number,
  z1: number,
  fill: string,
  stroke?: string,
  lineWidth = 0.8,
): void {
  const { iso, drawPoly } = bctx;
  drawPoly(
    [iso(u, v0, z0), iso(u, v1, z0), iso(u, v1, z1), iso(u, v0, z1)],
    fill,
    stroke,
    lineWidth,
  );
}

/**
 * Draw an isometric parallelogram on a plane perpendicular to V (right-wall front face, facing +v).
 * Coordinates span u in [u0, u1] and z in [z0, z1] at constant v.
 */
function drawVFaceRect(
  bctx: BunkerDrawContext,
  v: number,
  u0: number,
  u1: number,
  z0: number,
  z1: number,
  fill: string,
  stroke?: string,
  lineWidth = 0.8,
): void {
  const { iso, drawPoly } = bctx;
  drawPoly(
    [iso(u0, v, z0), iso(u1, v, z0), iso(u1, v, z1), iso(u0, v, z1)],
    fill,
    stroke,
    lineWidth,
  );
}

/**
 * Draw a soft grounded contact shadow polygon slightly offset into the room.
 */
function drawContactShadow(
  bctx: BunkerDrawContext,
  u0: number,
  v0: number,
  du: number,
  dv: number,
  padU: number,
  padV: number,
  color: string,
): void {
  const { iso, drawPoly } = bctx;
  drawPoly(
    [
      iso(u0, v0, 0),
      iso(u0 + du + padU, v0, 0),
      iso(u0 + du + padU, v0 + dv + padV, 0),
      iso(u0, v0 + dv + padV, 0),
    ],
    color,
  );
}

interface ArcadeCabinetSpec {
  id: string;
  v: number;
  side: string;
  sideShade: string;
  sideHi: string;
  trim: string;
  topColor: string;
  marqueeTop: string;
  marqueeBot: string;
  marqueeStripe: string;
  screenBg: string;
  screenGlow: string;
  screenFg: string;
  screenAccent: string;
  screenMode: 'invader' | 'bars' | 'shooter';
  decalStyle: 'flame' | 'starburst' | 'planet';
  btnColors: [string, string, string];
  seed: number;
}

const ARCADE_SPECS_DARK: readonly ArcadeCabinetSpec[] = [
  {
    id: 'cab-teal',
    v: 0.12,
    side: '#357a9c',
    sideShade: '#235570',
    sideHi: '#58aad0',
    trim: '#62e6ff',
    topColor: '#29607c',
    marqueeTop: '#ff4fa3',
    marqueeBot: '#38e8ff',
    marqueeStripe: '#fff0f8',
    screenBg: '#0b2233',
    screenGlow: 'rgba(0, 229, 255, 0.24)',
    screenFg: '#7cf7ff',
    screenAccent: '#ff52a8',
    screenMode: 'invader',
    decalStyle: 'flame',
    btnColors: ['#ff3b7f', '#38e8ff', '#ffd166'],
    seed: 11,
  },
  {
    id: 'cab-magenta',
    v: 0.25,
    side: '#b84478',
    sideShade: '#842d56',
    sideHi: '#de699c',
    trim: '#ffda6b',
    topColor: '#8d315c',
    marqueeTop: '#ffe066',
    marqueeBot: '#ff9233',
    marqueeStripe: '#fffbe0',
    screenBg: '#121d38',
    screenGlow: 'rgba(255, 209, 102, 0.22)',
    screenFg: '#64d2ff',
    screenAccent: '#ffd166',
    screenMode: 'bars',
    decalStyle: 'starburst',
    btnColors: ['#ffd166', '#ff4d6d', '#38e8ff'],
    seed: 29,
  },
  {
    id: 'cab-purple',
    v: 0.38,
    side: '#6d44b8',
    sideShade: '#4c2d86',
    sideHi: '#936ce0',
    trim: '#7ef9ff',
    topColor: '#563494',
    marqueeTop: '#00e5ff',
    marqueeBot: '#3d8bff',
    marqueeStripe: '#dffeff',
    screenBg: '#0a222b',
    screenGlow: 'rgba(57, 255, 136, 0.20)',
    screenFg: '#4dffbe',
    screenAccent: '#ffd166',
    screenMode: 'shooter',
    decalStyle: 'planet',
    btnColors: ['#39ff88', '#00e5ff', '#ff5ca8'],
    seed: 47,
  },
];

const ARCADE_SPECS_LIGHT: readonly ArcadeCabinetSpec[] = [
  {
    id: 'cab-teal',
    v: 0.12,
    side: '#2d7a9e',
    sideShade: '#1d5570',
    sideHi: '#60b2d6',
    trim: '#06b6d4',
    topColor: '#256787',
    marqueeTop: '#ec4899',
    marqueeBot: '#06b6d4',
    marqueeStripe: '#ffffff',
    screenBg: '#0f293d',
    screenGlow: 'rgba(6, 182, 212, 0.18)',
    screenFg: '#67e8f9',
    screenAccent: '#f472b6',
    screenMode: 'invader',
    decalStyle: 'flame',
    btnColors: ['#e11d48', '#06b6d4', '#f59e0b'],
    seed: 11,
  },
  {
    id: 'cab-magenta',
    v: 0.25,
    side: '#ad3e71',
    sideShade: '#7d2850',
    sideHi: '#d66899',
    trim: '#f59e0b',
    topColor: '#8d305c',
    marqueeTop: '#facc15',
    marqueeBot: '#f97316',
    marqueeStripe: '#fffbeb',
    screenBg: '#162342',
    screenGlow: 'rgba(245, 158, 11, 0.18)',
    screenFg: '#7dd3fc',
    screenAccent: '#fcd34d',
    screenMode: 'bars',
    decalStyle: 'starburst',
    btnColors: ['#f59e0b', '#e11d48', '#06b6d4'],
    seed: 29,
  },
  {
    id: 'cab-purple',
    v: 0.38,
    side: '#6341ad',
    sideShade: '#452c7d',
    sideHi: '#8a67d6',
    trim: '#22d3ee',
    topColor: '#50348f',
    marqueeTop: '#06b6d4',
    marqueeBot: '#3b82f6',
    marqueeStripe: '#ecfeff',
    screenBg: '#0d2630',
    screenGlow: 'rgba(16, 185, 129, 0.18)',
    screenFg: '#34d399',
    screenAccent: '#fbbf24',
    screenMode: 'shooter',
    decalStyle: 'planet',
    btnColors: ['#10b981', '#06b6d4', '#ec4899'],
    seed: 47,
  },
];

/**
 * Draw pixel-art arcade side decals mapped onto the cabinet's visible down-left side face (v = v1).
 */
function drawCabinetSideDecal(
  bctx: BunkerDrawContext,
  u0: number,
  v1: number,
  spec: ArcadeCabinetSpec,
  phase: number,
): void {
  const px = (du: number, z: number, w: number, h: number, fill: string): void => {
    const { iso, drawPoly } = bctx;
    drawPoly(
      [
        iso(u0 + du, v1, z),
        iso(u0 + du + w, v1, z),
        iso(u0 + du + w, v1, z + h),
        iso(u0 + du, v1, z + h),
      ],
      fill,
    );
  };

  if (spec.decalStyle === 'flame') {
    // Warm coral/orange flame-creature silhouette matching mockup teal cabinet
    px(0.015, 5, 0.044, 6, '#e35d6a');
    px(0.022, 11, 0.032, 6, '#ff8866');
    px(0.032, 17, 0.016, 4, '#ffd166');
    px(0.018, 9, 0.012, 3, '#fff0b3');
    px(0.044, 8, 0.012, 4, '#9be8ff');
    // Tiny upper pixel emblem near screen
    px(0.018, 28, 0.022, 3, '#7ce8ff');
    px(0.024, 31, 0.012, 2, '#ff68a8');
  } else if (spec.decalStyle === 'starburst') {
    // Diagonal retro orange/gold stripe + starbursts matching mockup magenta cabinet
    px(0.012, 6, 0.048, 3, '#ff9c42');
    px(0.018, 9, 0.046, 3, '#ffd166');
    px(0.028, 12, 0.030, 3, '#ff689b');
    px(0.020, 16, 0.020, 3, '#72e6ff');
    // Tiny glowing pixel star
    const twinkle = phase < 0.5 ? '#fff3a1' : '#ffd166';
    px(0.046, 17, 0.010, 2.2, twinkle);
    px(0.018, 28, 0.016, 3, '#ffd166');
    px(0.034, 30, 0.012, 2.4, '#ff8fc0');
  } else {
    // Lavender planet + orbital pixel stars matching mockup purple cabinet
    px(0.018, 6, 0.036, 7, '#a78bfa');
    px(0.024, 13, 0.024, 3, '#c4b5fd');
    px(0.012, 9, 0.048, 1.8, '#67e8f9');
    px(0.044, 16, 0.010, 2.2, '#f9a8d4');
    px(0.016, 17, 0.008, 1.8, '#fef08a');
    px(0.020, 27, 0.018, 3.2, '#7ef9ff');
    px(0.038, 30, 0.010, 2.2, '#f0abfc');
  }
}

/**
 * Draw animated pixel-art mini-game graphics inside an arcade CRT screen plane.
 */
function drawCabinetScreenGame(
  bctx: BunkerDrawContext,
  u: number,
  v0: number,
  v1: number,
  z0: number,
  z1: number,
  spec: ArcadeCabinetSpec,
  phase: number,
): void {
  const { iso, drawPoly } = bctx;
  const pt = (fv: number, fz: number): IsoPoint =>
    iso(u, v0 + (v1 - v0) * fv, z0 + (z1 - z0) * fz);
  const quad = (fv0: number, fz0: number, fv1: number, fz1: number, fill: string): void => {
    drawPoly([pt(fv0, fz0), pt(fv1, fz0), pt(fv1, fz1), pt(fv0, fz1)], fill);
  };

  // Subtle CRT scanline sheen bands
  quad(0.0, 0.72, 1.0, 0.80, 'rgba(255,255,255,0.08)');
  quad(0.0, 0.42, 1.0, 0.48, 'rgba(255,255,255,0.05)');
  // Tiny score bar at top
  quad(0.08, 0.88, 0.34, 0.94, spec.screenAccent);
  quad(0.68, 0.88, 0.92, 0.94, spec.screenFg);

  if (spec.screenMode === 'invader') {
    const shift = Math.sin(phase * Math.PI * 2) * 0.08;
    // Two rows of crisp pixel invaders
    for (let i = 0; i < 3; i += 1) {
      const cv = 0.22 + i * 0.26 + shift;
      quad(cv - 0.07, 0.64, cv + 0.07, 0.75, spec.screenFg);
      quad(cv - 0.05, 0.46, cv + 0.05, 0.56, spec.screenAccent);
    }
    // Player turret + animated shot beam
    const shipV = 0.50 - shift * 0.9;
    quad(shipV - 0.09, 0.10, shipV + 0.09, 0.19, spec.screenFg);
    quad(shipV - 0.03, 0.19, shipV + 0.03, 0.25, '#ffffff');
    const boltZ = 0.25 + posMod(phase * 1.6, 0.52);
    quad(shipV - 0.045, boltZ, shipV + 0.045, boltZ + 0.14, '#ffffff');
  } else if (spec.screenMode === 'bars') {
    // Classic retro arcade energy bars / equalizer / breakout blocks
    const rows = [0.70, 0.54, 0.38];
    const rowColors = [spec.screenAccent, '#ff689b', spec.screenFg];
    for (let r = 0; r < rows.length; r += 1) {
      const rz = rows[r] ?? 0.5;
      const rc = rowColors[r] ?? spec.screenFg;
      for (let c = 0; c < 4; c += 1) {
        const pulse = hash01(spec.seed + r * 7 + c * 3);
        const lit = posMod(phase + pulse, 1) > 0.18;
        if (lit) {
          quad(0.10 + c * 0.21, rz, 0.27 + c * 0.21, rz + 0.10, rc);
        }
      }
    }
    // Moving paddle & glowing ball
    const padV = 0.20 + (0.5 + 0.5 * Math.sin(phase * Math.PI * 2)) * 0.42;
    quad(padV, 0.11, padV + 0.22, 0.17, '#ffffff');
    const ballV = 0.15 + posMod(phase * 1.2, 0.72);
    const ballZ = 0.22 + Math.abs(Math.sin(phase * Math.PI * 2)) * 0.18;
    quad(ballV, ballZ, ballV + 0.07, ballZ + 0.08, spec.screenAccent);
  } else {
    // Classic vertical shooter / cyber runner matrix
    for (let i = 0; i < 4; i += 1) {
      const y = 0.16 + i * 0.16;
      const w = 0.22 + 0.16 * hash01(spec.seed + i * 5);
      quad(0.12, y, 0.12 + w, y + 0.06, i % 2 === 0 ? spec.screenFg : spec.screenAccent);
    }
    const starZ = 0.18 + posMod(phase * 1.8, 0.62);
    quad(0.72, starZ, 0.82, starZ + 0.08, '#ffffff');
    quad(0.56, 0.60, 0.76, 0.70, spec.screenFg);
    quad(0.62, 0.20, 0.78, 0.30, spec.screenAccent);
  }

  // Diagonal CRT glass specular pixel highlight
  quad(0.10, 0.74, 0.24, 0.82, 'rgba(255,255,255,0.28)');
}

/**
 * Draw one sculpted isometric arcade cabinet anchored against the left back wall (u = 0.02).
 */
function drawArcadeCabinet(
  bctx: BunkerDrawContext,
  spec: ArcadeCabinetSpec,
  pal: PropsPalette,
): void {
  const { iso, drawPoly, ctx, pulsePhase } = bctx;
  const u0 = 0.02;
  const v0 = spec.v;
  const dv = 0.104;
  const v1 = v0 + dv;

  const uBaseFront = u0 + 0.074;
  const uDeckNose = u0 + 0.098;
  const uScreenBack = u0 + 0.066;
  const uMarqueeFront = u0 + 0.084;
  const uTopBack = u0;
  const uTopFront = u0 + 0.064;

  const zDeckBot = 18.5;
  const zDeckTop = 22.8;
  const zScreenBot = 23.2;
  const zScreenTop = 35.8;
  const zMarqueeBot = 36.6;
  const zMarqueeTop = 42.6;
  const zBackTop = 44.0;

  const phase = posMod(pulsePhase + spec.seed * 0.07, 1);

  // 1. Contact shadow + subtle screen light bounce on the floor
  drawContactShadow(bctx, u0, v0, 0.095, dv, 0.032, 0.012, pal.shadow);
  drawPoly(
    [
      iso(uBaseFront, v0 - 0.005, 0),
      iso(uBaseFront + 0.075, v0 - 0.005, 0),
      iso(uBaseFront + 0.075, v1 + 0.005, 0),
      iso(uBaseFront, v1 + 0.005, 0),
    ],
    spec.screenGlow,
  );

  // 2. Back-left outer top roof panel (slopes down gently toward marquee brow)
  drawPoly(
    [
      iso(uTopBack, v0, zBackTop),
      iso(uTopFront, v0, zMarqueeTop + 0.6),
      iso(uTopFront, v1, zMarqueeTop + 0.6),
      iso(uTopBack, v1, zBackTop),
    ],
    spec.topColor,
    pal.outline,
    1,
  );
  // Marquee overhang top cap
  drawPoly(
    [
      iso(uTopFront, v0, zMarqueeTop + 0.6),
      iso(uMarqueeFront, v0, zMarqueeTop),
      iso(uMarqueeFront, v1, zMarqueeTop),
      iso(uTopFront, v1, zMarqueeTop + 0.6),
    ],
    spec.sideHi,
    pal.outline,
    1,
  );

  // 3. Recessed upper front body (behind screen)
  drawUFaceRect(bctx, uBaseFront, v0, v1, 0, zDeckBot, pal.cabTrimDark, pal.outline, 1);
  // Slightly recessed lower front face panel
  drawUFaceRect(bctx, uBaseFront, v0 + 0.008, v1 - 0.008, 1.5, zDeckBot - 1.2, pal.cabCoinBg);

  // Front coin door + glowing coin return buttons + speaker vent slits
  drawUFaceRect(bctx, uBaseFront, v0 + 0.022, v1 - 0.022, 4.0, 14.0, '#0d1220', '#2b3650', 0.7);
  drawUFaceRect(bctx, uBaseFront, v0 + 0.032, v0 + 0.044, 9.2, 12.2, pal.cabCoinSlot, pal.outline, 0.5);
  drawUFaceRect(bctx, uBaseFront, v0 + 0.060, v0 + 0.072, 9.2, 12.2, pal.cabCoinSlot, pal.outline, 0.5);
  // Coin door lock keyhole dot
  drawUFaceRect(bctx, uBaseFront, v0 + 0.048, v0 + 0.056, 6.2, 7.6, '#64748b');

  // 4. Lower angled control deck base & slanted top surface
  drawPoly(
    [
      iso(uBaseFront, v0, zDeckBot),
      iso(uDeckNose, v0, zDeckBot + 1.2),
      iso(uDeckNose, v1, zDeckBot + 1.2),
      iso(uBaseFront, v1, zDeckBot),
    ],
    spec.sideShade,
    pal.outline,
    0.9,
  );
  // Deck front lip
  drawPoly(
    [
      iso(uDeckNose, v0, zDeckBot + 1.2),
      iso(uDeckNose, v1, zDeckBot + 1.2),
      iso(uDeckNose, v1, zDeckTop - 1.1),
      iso(uDeckNose, v0, zDeckTop - 1.1),
    ],
    pal.cabTrimDark,
    pal.outline,
    0.9,
  );
  // Control panel top deck (where joystick + colored buttons sit)
  drawPoly(
    [
      iso(uScreenBack, v0 + 0.004, zDeckTop + 1.2),
      iso(uDeckNose, v0 + 0.004, zDeckTop - 1.1),
      iso(uDeckNose, v1 - 0.004, zDeckTop - 1.1),
      iso(uScreenBack, v1 - 0.004, zDeckTop + 1.2),
    ],
    pal.cabDeckDark,
    pal.outline,
    0.9,
  );

  // Subtle colored deck trim bar across the nose
  drawPoly(
    [
      iso(uDeckNose - 0.006, v0 + 0.008, zDeckTop - 0.6),
      iso(uDeckNose, v0 + 0.008, zDeckTop - 1.1),
      iso(uDeckNose, v1 - 0.008, zDeckTop - 1.1),
      iso(uDeckNose - 0.006, v1 - 0.008, zDeckTop - 0.6),
    ],
    spec.trim,
  );

  // Joystick (tiny vertical shaft + glowing colored ball top)
  const joyPos = iso(uScreenBack + 0.017, v0 + dv * 0.30, zDeckTop + 0.1);
  ctx.save();
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(joyPos.x, joyPos.y);
  ctx.lineTo(joyPos.x, joyPos.y - 3.6);
  ctx.stroke();
  ctx.fillStyle = spec.btnColors[0];
  ctx.strokeStyle = pal.outline;
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.arc(joyPos.x, joyPos.y - 4.0, 1.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // 3 colored arcade buttons on the right side of the deck
  for (let b = 0; b < 3; b += 1) {
    const bt = iso(
      uScreenBack + 0.016 + (b === 1 ? 0.006 : 0),
      v0 + dv * (0.56 + b * 0.14),
      zDeckTop + (b === 1 ? -0.1 : 0.2),
    );
    ctx.fillStyle = spec.btnColors[b] ?? '#ffffff';
    ctx.strokeStyle = pal.outline;
    ctx.lineWidth = 0.55;
    ctx.beginPath();
    ctx.arc(bt.x, bt.y, 1.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();

  // 5. Recessed CRT screen bezel + glowing tilted game monitor
  drawPoly(
    [
      iso(uScreenBack, v0, zScreenBot),
      iso(uScreenBack, v1, zScreenBot),
      iso(uScreenBack + 0.008, v1, zScreenTop),
      iso(uScreenBack + 0.008, v0, zScreenTop),
    ],
    pal.cabCavity,
    pal.outline,
    0.9,
  );
  // Inner glowing screen glass
  const sV0 = v0 + 0.012;
  const sV1 = v1 - 0.012;
  const sZ0 = zScreenBot + 1.6;
  const sZ1 = zScreenTop - 1.5;
  drawPoly(
    [
      iso(uScreenBack + 0.002, sV0, sZ0),
      iso(uScreenBack + 0.002, sV1, sZ0),
      iso(uScreenBack + 0.007, sV1, sZ1),
      iso(uScreenBack + 0.007, sV0, sZ1),
    ],
    spec.screenBg,
    spec.trim,
    0.65,
  );
  // Animated pixel game graphics inside the CRT
  drawCabinetScreenGame(bctx, uScreenBack + 0.004, sV0 + 0.004, sV1 - 0.004, sZ0 + 0.7, sZ1 - 0.7, spec, phase);

  // 6. Marquee header overhang box (front glowing header graphic)
  drawPoly(
    [
      iso(uScreenBack + 0.008, v0, zScreenTop),
      iso(uMarqueeFront, v0, zMarqueeBot),
      iso(uMarqueeFront, v1, zMarqueeBot),
      iso(uScreenBack + 0.008, v1, zScreenTop),
    ],
    pal.cabTrimDark,
    pal.outline,
    0.9,
  );
  drawUFaceRect(bctx, uMarqueeFront, v0, v1, zMarqueeBot, zMarqueeTop, spec.marqueeBot, pal.outline, 1);
  // Upper bright gradient band on marquee
  drawUFaceRect(bctx, uMarqueeFront, v0 + 0.005, v1 - 0.005, zMarqueeBot + 2.8, zMarqueeTop - 0.7, spec.marqueeTop);
  // Animated twinkling marquee shine stripe
  const shimmer = 0.010 + posMod(phase * 0.9, 0.055);
  drawUFaceRect(
    bctx,
    uMarqueeFront,
    v0 + shimmer,
    Math.min(v1 - 0.008, v0 + shimmer + 0.024),
    zMarqueeBot + 1.5,
    zMarqueeTop - 1.5,
    spec.marqueeStripe,
  );
  // Small marquee speaker dots at sides
  drawUFaceRect(bctx, uMarqueeFront, v0 + 0.008, v0 + 0.016, zMarqueeBot + 1.0, zMarqueeBot + 2.0, '#0a0e1a');
  drawUFaceRect(bctx, uMarqueeFront, v1 - 0.016, v1 - 0.008, zMarqueeBot + 1.0, zMarqueeBot + 2.0, '#0a0e1a');

  // 7. Signature painted down-left side profile panel (drawn last so silhouette outline overlaps cleanly!)
  const sidePoly: IsoPoint[] = [
    iso(uTopBack, v1, 0),
    iso(uBaseFront, v1, 0),
    iso(uBaseFront, v1, zDeckBot),
    iso(uDeckNose, v1, zDeckBot + 1.2),
    iso(uDeckNose, v1, zDeckTop - 1.1),
    iso(uScreenBack, v1, zDeckTop + 1.2),
    iso(uScreenBack + 0.008, v1, zScreenTop),
    iso(uMarqueeFront, v1, zMarqueeBot),
    iso(uMarqueeFront, v1, zMarqueeTop),
    iso(uTopFront, v1, zMarqueeTop + 0.6),
    iso(uTopBack, v1, zBackTop),
  ];
  drawPoly(sidePoly, spec.side, pal.outline, 1.1);

  // Inner darker shaded rectangle on side body for crisp 3-tone pixel depth
  drawPoly(
    [
      iso(u0 + 0.008, v1, 2.2),
      iso(uBaseFront - 0.010, v1, 2.2),
      iso(uBaseFront - 0.010, v1, zDeckBot + 1.2),
      iso(u0 + 0.008, v1, zDeckBot + 1.2),
    ],
    spec.sideShade,
  );
  // Subtle upper side highlight plate near back
  drawPoly(
    [
      iso(u0 + 0.008, v1, 24.0),
      iso(uScreenBack - 0.012, v1, 24.0),
      iso(uScreenBack - 0.012, v1, 40.5),
      iso(u0 + 0.008, v1, 41.2),
    ],
    spec.sideShade,
  );

  // T-molding glowing edge trim along front arcade silhouette
  ctx.save();
  ctx.strokeStyle = spec.trim;
  ctx.lineWidth = 1.1;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  const trimStart = sidePoly[1];
  if (trimStart) {
    ctx.moveTo(trimStart.x, trimStart.y);
    for (let i = 2; i <= 9; i += 1) {
      const pt = sidePoly[i];
      if (pt) ctx.lineTo(pt.x, pt.y);
    }
  }
  ctx.stroke();
  ctx.restore();

  // Hand-crafted pixel decal art on the painted side panel
  drawCabinetSideDecal(bctx, u0, v1, spec, phase);
}

/**
 * Draw twinkling LED matrices and mini load bars inside one server blade bay.
 */
function drawRackBayLeds(
  bctx: BunkerDrawContext,
  facing: 'u' | 'v',
  faceConst: number,
  a0: number,
  a1: number,
  z0: number,
  z1: number,
  bayIdx: number,
  rackSeed: number,
  pal: PropsPalette,
  pulsePhase: number,
): void {
  const span = a1 - a0;
  const zH = z1 - z0;
  const drawCell = (f0: number, f1: number, fz0: number, fz1: number, fill: string): void => {
    const p0 = a0 + span * f0;
    const p1 = a0 + span * f1;
    const q0 = z0 + zH * fz0;
    const q1 = z0 + zH * fz1;
    if (facing === 'u') {
      drawUFaceRect(bctx, faceConst, p0, p1, q0, q1, fill);
    } else {
      drawVFaceRect(bctx, faceConst, p0, p1, q0, q1, fill);
    }
  };

  // Recessed bay background + subtle alternating depth
  drawCell(0, 1, 0, 1, bayIdx % 2 === 0 ? pal.rackBayBg : pal.rackBayBgAlt);

  // Horizontal vent slat groove inside the right half of each blade
  if (bayIdx % 3 !== 0) {
    drawCell(0.56, 0.93, 0.28, 0.72, pal.rackVent);
  }

  // Animated mini load bar on alternating bays
  if (bayIdx === 1 || bayIdx === 3 || bayIdx === 5 || bayIdx === 6) {
    const barSeed = hash01(rackSeed * 13 + bayIdx * 17);
    const wave = 0.5 + 0.5 * Math.sin(pulsePhase * Math.PI * 2 * (0.9 + barSeed * 0.7) + barSeed * 12);
    const barLen = 0.14 + wave * 0.22;
    const barColor =
      bayIdx === 5 && barSeed > 0.55
        ? pal.ledAmber
        : bayIdx === 3
          ? pal.ledCyan
          : pal.ledGreen;
    drawCell(0.56, 0.56 + barLen, 0.36, 0.64, barColor);
  }

  // Matrix of 4 crisp status LEDs per blade unit
  const ledColors = [pal.ledGreen, pal.ledCyan, pal.ledAmber, pal.ledRed];
  for (let i = 0; i < 4; i += 1) {
    const h = hash01(rackSeed * 31 + bayIdx * 11 + i * 7);
    // Bias heavily toward green & cyan with occasional amber and rare red
    let colorIdx = 0;
    if (h > 0.88) colorIdx = 3;
    else if (h > 0.72) colorIdx = 2;
    else if (h > 0.40) colorIdx = 1;

    const blinkSpeed = 1.0 + h * 1.6;
    const blinkPhase = posMod(pulsePhase * blinkSpeed + h * 5.3, 1);
    const isLit = blinkPhase > 0.18 || (i === 0 && h < 0.75);
    const fill = isLit ? (ledColors[colorIdx] ?? pal.ledGreen) : pal.ledDim;

    const lf0 = 0.07 + i * 0.115;
    drawCell(lf0, lf0 + 0.088, 0.24, 0.76, fill);
  }
}

/**
 * Draw subtle horizontal ventilation grooves on the solid side face of a server rack.
 */
function drawRackSideVents(
  bctx: BunkerDrawContext,
  sideFacing: 'u' | 'v',
  sideConst: number,
  a0: number,
  a1: number,
  h: number,
  pal: PropsPalette,
): void {
  const inset = (a1 - a0) * 0.14;
  const p0 = a0 + inset;
  const p1 = a1 - inset;
  const bands = [7, 15, 23, 33, 41];
  for (const bz of bands) {
    if (bz + 2.4 >= h - 3) continue;
    if (sideFacing === 'u') {
      drawUFaceRect(bctx, sideConst, p0, p1, bz, bz + 1.9, pal.rackSideAlt);
      drawUFaceRect(bctx, sideConst, p0, p1, bz + 1.9, bz + 2.6, pal.rackVent);
    } else {
      drawVFaceRect(bctx, sideConst, p0, p1, bz, bz + 1.9, pal.rackSideAlt);
      drawVFaceRect(bctx, sideConst, p0, p1, bz + 1.9, bz + 2.6, pal.rackVent);
    }
  }
}

/**
 * Draw a tall industrial server rack against either the left back wall (facing +u)
 * or the right back wall (facing +v).
 */
function drawServerRack(
  bctx: BunkerDrawContext,
  opts: {
    u: number;
    v: number;
    du: number;
    dv: number;
    h: number;
    facing: 'u' | 'v';
    seed: number;
  },
  pal: PropsPalette,
): void {
  const { drawIsoBox, iso, drawPoly, pulsePhase } = bctx;
  const { u, v, du, dv, h, facing, seed } = opts;

  // Ground contact shadow projected subtly into the room
  if (facing === 'u') {
    drawContactShadow(bctx, u, v, du, dv, 0.032, 0.014, pal.shadow);
  } else {
    drawContactShadow(bctx, u, v, du, dv, 0.014, 0.032, pal.shadow);
  }

  // Main dark steel chassis
  drawIsoBox(u, v, du, dv, 0, h, {
    top: pal.rackTop,
    left: facing === 'v' ? pal.rackFront : pal.rackSide,
    right: facing === 'u' ? pal.rackFront : pal.rackSide,
    outline: pal.outline,
  });

  // Top ventilation bezel inset + crisp rim highlight
  const padU = du * 0.14;
  const padV = dv * 0.14;
  drawPoly(
    [
      iso(u + padU, v + padV, h),
      iso(u + du - padU, v + padV, h),
      iso(u + du - padU, v + dv - padV, h),
      iso(u + padU, v + dv - padV, h),
    ],
    pal.rackTopInset,
    pal.rackTopRim,
    0.7,
  );
  // Two crisp vent ribs on the top bezel
  for (let r = 0; r < 2; r += 1) {
    const f = 0.34 + r * 0.30;
    if (facing === 'u') {
      drawPoly(
        [
          iso(u + du * f, v + padV * 1.4, h),
          iso(u + du * (f + 0.08), v + padV * 1.4, h),
          iso(u + du * (f + 0.08), v + dv - padV * 1.4, h),
          iso(u + du * f, v + dv - padV * 1.4, h),
        ],
        pal.rackVent,
      );
    } else {
      drawPoly(
        [
          iso(u + padU * 1.4, v + dv * f, h),
          iso(u + du - padU * 1.4, v + dv * f, h),
          iso(u + du - padU * 1.4, v + dv * (f + 0.08), h),
          iso(u + padU * 1.4, v + dv * (f + 0.08), h),
        ],
        pal.rackVent,
      );
    }
  }

  // Front recessed blade bay cavity + solid side vent grooves
  const bayCount = 8;
  const zBot = 4.0;
  const zTop = h - 4.0;
  const step = (zTop - zBot) / bayCount;

  if (facing === 'u') {
    const faceU = u + du;
    const fV0 = v + dv * 0.10;
    const fV1 = v + dv * 0.90;

    // Kickplate at bottom
    drawUFaceRect(bctx, faceU, v + 0.004, v + dv - 0.004, 0.5, zBot - 0.8, pal.rackKick);
    // Outer recessed cavity
    drawUFaceRect(bctx, faceU, fV0, fV1, zBot - 0.6, zTop + 0.8, pal.rackCavity, pal.outline, 0.7);
    // Subtle top edge bezel strip above bay stack
    drawUFaceRect(bctx, faceU, fV0, fV1, zTop + 1.4, h - 1.4, pal.rackHandle);
    // Tiny top status power pip
    drawUFaceRect(bctx, faceU, fV0 + dv * 0.06, fV0 + dv * 0.16, zTop + 1.7, h - 1.7, pal.ledCyan);

    // Horizontal blade bays
    for (let i = 0; i < bayCount; i += 1) {
      const bz0 = zBot + i * step + 0.45;
      const bz1 = zBot + (i + 1) * step - 0.45;
      drawRackBayLeds(bctx, 'u', faceU, fV0 + 0.003, fV1 - 0.003, bz0, bz1, i, seed, pal, pulsePhase);
      // Thin horizontal rack divider rail between blades
      if (i < bayCount - 1) {
        drawUFaceRect(bctx, faceU, fV0, fV1, bz1, bz1 + 0.85, pal.rackDivider);
      }
    }

    // Side panel vents (down-left face at v + dv)
    drawRackSideVents(bctx, 'v', v + dv, u, u + du, h, pal);
  } else {
    const faceV = v + dv;
    const fU0 = u + du * 0.10;
    const fU1 = u + du * 0.90;

    // Kickplate at bottom
    drawVFaceRect(bctx, faceV, u + 0.004, u + du - 0.004, 0.5, zBot - 0.8, pal.rackKick);
    // Outer recessed cavity
    drawVFaceRect(bctx, faceV, fU0, fU1, zBot - 0.6, zTop + 0.8, pal.rackCavity, pal.outline, 0.7);
    // Subtle top edge bezel strip above bay stack
    drawVFaceRect(bctx, faceV, fU0, fU1, zTop + 1.4, h - 1.4, pal.rackHandle);
    // Tiny top status power pip
    drawVFaceRect(bctx, faceV, fU0 + du * 0.06, fU0 + du * 0.16, zTop + 1.7, h - 1.7, pal.ledGreen);

    // Horizontal blade bays
    for (let i = 0; i < bayCount; i += 1) {
      const bz0 = zBot + i * step + 0.45;
      const bz1 = zBot + (i + 1) * step - 0.45;
      drawRackBayLeds(bctx, 'v', faceV, fU0 + 0.003, fU1 - 0.003, bz0, bz1, i, seed, pal, pulsePhase);
      // Thin horizontal rack divider rail between blades
      if (i < bayCount - 1) {
        drawVFaceRect(bctx, faceV, fU0, fU1, bz1, bz1 + 0.85, pal.rackDivider);
      }
    }

    // Side panel vents (down-right face at u + du)
    drawRackSideVents(bctx, 'u', u + du, v, v + dv, h, pal);
  }
}

interface WallPropEntry {
  depth: number;
  draw: () => void;
}

/**
 * Draw all wall-mounted props (3 arcade cabinets + 3 left server racks + 5 right server racks)
 * in strict back-to-front painter's order (closest to corner (0, 0) first).
 */
export function drawBunkerWallProps(bctx: BunkerDrawContext): void {
  const pal = getPalette(bctx.scheme);
  const arcadeSpecs = bctx.scheme === 'dark' ? ARCADE_SPECS_DARK : ARCADE_SPECS_LIGHT;
  const entries: WallPropEntry[] = [];

  // 1. Left Back Wall — 3 Arcade Cabinets (Teal v=0.12, Magenta v=0.25, Purple v=0.38)
  for (const spec of arcadeSpecs) {
    entries.push({
      depth: 0.06 + (spec.v + 0.052),
      draw: () => drawArcadeCabinet(bctx, spec, pal),
    });
  }

  // 2. Left Back Wall — 3 Tall Server Racks (v = 0.54, 0.68, 0.82)
  const leftRackVs = [0.54, 0.68, 0.82];
  for (let i = 0; i < leftRackVs.length; i += 1) {
    const rv = leftRackVs[i];
    if (rv === undefined) continue;
    entries.push({
      depth: 0.02 + 0.0425 + (rv + 0.055),
      draw: () =>
        drawServerRack(
          bctx,
          {
            u: 0.02,
            v: rv,
            du: 0.085,
            dv: 0.11,
            h: 52,
            facing: 'u',
            seed: 101 + i * 19,
          },
          pal,
        ),
    });
  }

  // 3. Right Back Wall — 5 Tall Server Racks (u = 0.14, 0.29, 0.44, 0.59, 0.74)
  const rightRackUs = [0.14, 0.29, 0.44, 0.59, 0.74];
  for (let i = 0; i < rightRackUs.length; i += 1) {
    const ru = rightRackUs[i];
    if (ru === undefined) continue;
    entries.push({
      depth: ru + 0.0575 + (0.02 + 0.0425),
      draw: () =>
        drawServerRack(
          bctx,
          {
            u: ru,
            v: 0.02,
            du: 0.115,
            dv: 0.085,
            h: 54,
            facing: 'v',
            seed: 211 + i * 23,
          },
          pal,
        ),
    });
  }

  // Sort strictly back-to-front by isometric depth (u + v)
  entries.sort((a, b) => a.depth - b.depth);
  for (const entry of entries) {
    entry.draw();
  }
}
