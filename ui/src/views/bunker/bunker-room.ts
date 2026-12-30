import {
  getBunkerTheme,
  positiveMod,
  ROOM_SLAB_DEPTH,
  ROOM_WALL_HEIGHT,
  type BunkerDrawContext,
  type BunkerTheme,
  type IsoPoint,
} from './bunker-iso';

const TILE_GRID = 12;
const COPING_DEPTH = 0.022;
const COPING_HEIGHT = 2.5;
const BASEBOARD_HEIGHT = 4.5;

interface ConduitPath {
  color: 'cyan' | 'magenta';
  points: ReadonlyArray<readonly [number, number]>;
  pulseCount: number;
  pulseSpeed: number;
  pulseOffset: number;
}

// All 6 sculpted glowing 3D cyan floor junction cubes positioned in open floor lanes
// matching the mockup layout.
const JUNCTION_CUBES: ReadonlyArray<readonly [number, number]> = [
  [0.44, 0.74],
  [0.49, 0.61],
  [0.58, 0.69],
  [0.76, 0.44],
  [0.84, 0.55],
  [0.26, 0.52],
];

// Axis-aligned isometric fiber conduit network linking:
//   left racks -> Coding Desk (0.24, 0.72) -> Test Bench (0.40, 0.40)
//   -> Verifier Table (0.64, 0.30) -> Waiting Lounge (0.76, 0.66) -> right racks
const CONDUIT_PATHS: ReadonlyArray<ConduitPath> = [
  // Primary cyan bus: Left racks -> Coding Desk -> Cube 1 -> Cube 2 -> Test Bench
  {
    color: 'cyan',
    points: [
      [0.10, 0.82],
      [0.10, 0.74],
      [0.24, 0.74],
      [0.44, 0.74],
      [0.49, 0.74],
      [0.49, 0.61],
      [0.49, 0.40],
      [0.40, 0.40],
    ],
    pulseCount: 2,
    pulseSpeed: 1,
    pulseOffset: 0.05,
  },
  // Cyan branch: Left rack 1 -> Cube 6 -> Coding Desk
  {
    color: 'cyan',
    points: [
      [0.10, 0.52],
      [0.26, 0.52],
      [0.26, 0.72],
      [0.24, 0.72],
    ],
    pulseCount: 1,
    pulseSpeed: 1,
    pulseOffset: 0.42,
  },
  // Cyan branch: Cube 6 -> Test Bench
  {
    color: 'cyan',
    points: [
      [0.26, 0.52],
      [0.40, 0.52],
      [0.40, 0.40],
    ],
    pulseCount: 1,
    pulseSpeed: 1,
    pulseOffset: 0.18,
  },
  // Cyan branch: Left rack 2 -> Coding Desk
  {
    color: 'cyan',
    points: [
      [0.10, 0.68],
      [0.19, 0.68],
      [0.19, 0.72],
      [0.24, 0.72],
    ],
    pulseCount: 1,
    pulseSpeed: 1,
    pulseOffset: 0.71,
  },
  // Cyan backbone: Right rack 1 -> Test Bench -> Verifier Table
  {
    color: 'cyan',
    points: [
      [0.18, 0.10],
      [0.18, 0.22],
      [0.40, 0.22],
      [0.40, 0.40],
    ],
    pulseCount: 1,
    pulseSpeed: 1,
    pulseOffset: 0.31,
  },
  // Cyan backbone: Test Bench lane -> Verifier Table -> right rack 3
  {
    color: 'cyan',
    points: [
      [0.40, 0.22],
      [0.64, 0.22],
      [0.64, 0.30],
    ],
    pulseCount: 1,
    pulseSpeed: 1,
    pulseOffset: 0.62,
  },
  {
    color: 'cyan',
    points: [
      [0.48, 0.10],
      [0.48, 0.18],
      [0.64, 0.18],
      [0.64, 0.22],
    ],
    pulseCount: 1,
    pulseSpeed: 1,
    pulseOffset: 0.85,
  },
  // Cyan lane: Verifier Table -> Cube 4 -> Waiting Lounge
  {
    color: 'cyan',
    points: [
      [0.64, 0.30],
      [0.64, 0.44],
      [0.76, 0.44],
      [0.76, 0.66],
    ],
    pulseCount: 2,
    pulseSpeed: 1,
    pulseOffset: 0.22,
  },
  // Cyan lane: Cube 2 -> Cube 3 -> Waiting Lounge
  {
    color: 'cyan',
    points: [
      [0.49, 0.61],
      [0.58, 0.61],
      [0.58, 0.69],
      [0.76, 0.69],
      [0.76, 0.66],
    ],
    pulseCount: 1,
    pulseSpeed: 1,
    pulseOffset: 0.54,
  },
  // Cyan bridge: Cube 3 -> Cube 4
  {
    color: 'cyan',
    points: [
      [0.58, 0.69],
      [0.58, 0.44],
      [0.76, 0.44],
    ],
    pulseCount: 1,
    pulseSpeed: 1,
    pulseOffset: 0.11,
  },
  // Cyan lane: Cube 4 -> Cube 5 -> Waiting Lounge & right rack 5
  {
    color: 'cyan',
    points: [
      [0.76, 0.44],
      [0.84, 0.44],
      [0.84, 0.55],
      [0.84, 0.66],
      [0.76, 0.66],
    ],
    pulseCount: 1,
    pulseSpeed: 1,
    pulseOffset: 0.77,
  },
  {
    color: 'cyan',
    points: [
      [0.84, 0.55],
      [0.90, 0.55],
      [0.90, 0.14],
      [0.79, 0.14],
      [0.79, 0.10],
    ],
    pulseCount: 1,
    pulseSpeed: 1,
    pulseOffset: 0.44,
  },
  // Right rack 4 drop into Verifier Table
  {
    color: 'cyan',
    points: [
      [0.64, 0.10],
      [0.64, 0.22],
    ],
    pulseCount: 1,
    pulseSpeed: 1,
    pulseOffset: 0.91,
  },

  // Magenta twin bus: Left rack 3 -> Coding Desk -> lower spine -> Waiting Lounge
  {
    color: 'magenta',
    points: [
      [0.10, 0.85],
      [0.10, 0.77],
      [0.24, 0.77],
      [0.44, 0.77],
      [0.55, 0.77],
      [0.55, 0.72],
      [0.76, 0.72],
      [0.76, 0.66],
    ],
    pulseCount: 2,
    pulseSpeed: 1,
    pulseOffset: 0.28,
  },
  // Magenta highway: Coding Desk -> past Test Bench -> Verifier Table
  {
    color: 'magenta',
    points: [
      [0.31, 0.77],
      [0.31, 0.64],
      [0.46, 0.64],
      [0.46, 0.48],
      [0.61, 0.48],
      [0.61, 0.30],
    ],
    pulseCount: 2,
    pulseSpeed: 1,
    pulseOffset: 0.64,
  },
  // Magenta branch: Left rack 1 -> Test Bench
  {
    color: 'magenta',
    points: [
      [0.10, 0.56],
      [0.29, 0.56],
      [0.29, 0.40],
      [0.40, 0.40],
    ],
    pulseCount: 1,
    pulseSpeed: 1,
    pulseOffset: 0.08,
  },
  // Magenta branch: Left rack 2 -> Coding Desk side feed
  {
    color: 'magenta',
    points: [
      [0.10, 0.71],
      [0.21, 0.71],
      [0.21, 0.77],
    ],
    pulseCount: 1,
    pulseSpeed: 1,
    pulseOffset: 0.51,
  },
  // Magenta return: Verifier Table -> right racks & Waiting Lounge
  {
    color: 'magenta',
    points: [
      [0.67, 0.30],
      [0.67, 0.47],
      [0.79, 0.47],
      [0.79, 0.58],
      [0.87, 0.58],
      [0.87, 0.69],
      [0.76, 0.69],
    ],
    pulseCount: 1,
    pulseSpeed: 1,
    pulseOffset: 0.37,
  },
  {
    color: 'magenta',
    points: [
      [0.87, 0.58],
      [0.87, 0.14],
      [0.81, 0.14],
      [0.81, 0.10],
    ],
    pulseCount: 1,
    pulseSpeed: 1,
    pulseOffset: 0.82,
  },
  {
    color: 'magenta',
    points: [
      [0.67, 0.30],
      [0.67, 0.14],
      [0.62, 0.14],
      [0.62, 0.10],
    ],
    pulseCount: 1,
    pulseSpeed: 1,
    pulseOffset: 0.15,
  },
];

function drawBackground(bctx: BunkerDrawContext, theme: BunkerTheme): void {
  const { ctx, width, height, scheme } = bctx;

  ctx.fillStyle = theme.bgOuter;
  ctx.fillRect(0, 0, width, height);

  // Subtle elliptical atmospheric glow centered at (220, 134) that fades cleanly
  // to pure theme.bgOuter before reaching any canvas edge (rx=208 < 220,
  // ry=118 < 122), eliminating visible letterbox seams in both dark and light modes.
  const cx = 220;
  const cy = 134;
  const rx = 208;
  const ry = 118;
  const outerTransparent =
    scheme === 'light' ? 'rgba(216, 225, 238, 0)' : 'rgba(6, 9, 18, 0)';

  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1, ry / rx);
  const grad = ctx.createRadialGradient(0, 0, 18, 0, 0, rx);
  grad.addColorStop(0, theme.bgInner);
  grad.addColorStop(0.55, theme.bgRimGlow);
  grad.addColorStop(1, outerTransparent);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawBackWalls(bctx: BunkerDrawContext, theme: BunkerTheme): void {
  const { ctx, iso, drawPoly } = bctx;
  const h = ROOM_WALL_HEIGHT;
  const c = COPING_DEPTH;

  // --- Left back wall (u = 0, v: 0 -> 1) ---
  drawPoly(
    [iso(0, 0, h), iso(0, 1, h), iso(0, 1, 0), iso(0, 0, 0)],
    theme.wallLeft,
    theme.outline,
    1,
  );

  // Recessed architectural panel bands on left wall
  const leftPanels = [0.06, 0.24, 0.42, 0.60, 0.78];
  for (let i = 0; i < leftPanels.length; i += 1) {
    const vStart = leftPanels[i];
    if (vStart === undefined) continue;
    const vEnd = Math.min(0.95, vStart + 0.15);
    drawPoly(
      [iso(0, vStart, h - 7), iso(0, vEnd, h - 7), iso(0, vEnd, BASEBOARD_HEIGHT + 4), iso(0, vStart, BASEBOARD_HEIGHT + 4)],
      theme.wallLeftShade,
    );
    // Crisp seam highlight along top-left edge of panel
    const pTopA = iso(0, vStart, h - 7);
    const pTopB = iso(0, vEnd, h - 7);
    const pBotA = iso(0, vStart, BASEBOARD_HEIGHT + 4);
    ctx.beginPath();
    ctx.moveTo(Math.round(pTopA.x), Math.round(pTopA.y));
    ctx.lineTo(Math.round(pTopB.x), Math.round(pTopB.y));
    ctx.strokeStyle = theme.wallSeam;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(Math.round(pTopA.x) + 1, Math.round(pTopA.y) + 1);
    ctx.lineTo(Math.round(pBotA.x) + 1, Math.round(pBotA.y));
    ctx.strokeStyle = theme.wallSeamHighlight;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Left wall horizontal dado line
  const lDado0 = iso(0, 0, 26);
  const lDado1 = iso(0, 1, 26);
  ctx.beginPath();
  ctx.moveTo(Math.round(lDado0.x), Math.round(lDado0.y));
  ctx.lineTo(Math.round(lDado1.x), Math.round(lDado1.y));
  ctx.strokeStyle = theme.wallSeam;
  ctx.lineWidth = 1;
  ctx.stroke();

  // --- Right back wall (v = 0, u: 0 -> 1) ---
  drawPoly(
    [iso(0, 0, h), iso(1, 0, h), iso(1, 0, 0), iso(0, 0, 0)],
    theme.wallRight,
    theme.outline,
    1,
  );

  // Recessed architectural panel bands on right wall
  const rightPanels = [0.06, 0.24, 0.42, 0.60, 0.78];
  for (let i = 0; i < rightPanels.length; i += 1) {
    const uStart = rightPanels[i];
    if (uStart === undefined) continue;
    const uEnd = Math.min(0.95, uStart + 0.15);
    drawPoly(
      [iso(uStart, 0, h - 7), iso(uEnd, 0, h - 7), iso(uEnd, 0, BASEBOARD_HEIGHT + 4), iso(uStart, 0, BASEBOARD_HEIGHT + 4)],
      theme.wallRightShade,
    );
    const pTopA = iso(uStart, 0, h - 7);
    const pTopB = iso(uEnd, 0, h - 7);
    ctx.beginPath();
    ctx.moveTo(Math.round(pTopA.x), Math.round(pTopA.y));
    ctx.lineTo(Math.round(pTopB.x), Math.round(pTopB.y));
    ctx.strokeStyle = theme.wallSeam;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Right wall horizontal dado line
  const rDado0 = iso(0, 0, 26);
  const rDado1 = iso(1, 0, 26);
  ctx.beginPath();
  ctx.moveTo(Math.round(rDado0.x), Math.round(rDado0.y));
  ctx.lineTo(Math.round(rDado1.x), Math.round(rDado1.y));
  ctx.strokeStyle = theme.wallSeam;
  ctx.lineWidth = 1;
  ctx.stroke();

  // --- Baseboard trims ---
  drawPoly(
    [iso(0, 0, BASEBOARD_HEIGHT), iso(0, 1, BASEBOARD_HEIGHT), iso(0, 1, 0), iso(0, 0, 0)],
    theme.baseboardLeft,
    theme.outline,
    1,
  );
  drawPoly(
    [iso(0, 0, BASEBOARD_HEIGHT), iso(1, 0, BASEBOARD_HEIGHT), iso(1, 0, 0), iso(0, 0, 0)],
    theme.baseboardRight,
    theme.outline,
    1,
  );
  // Subtle baseboard top lip highlight
  ctx.beginPath();
  ctx.moveTo(Math.round(iso(0, 1, BASEBOARD_HEIGHT).x), Math.round(iso(0, 1, BASEBOARD_HEIGHT).y));
  ctx.lineTo(Math.round(iso(0, 0, BASEBOARD_HEIGHT).x), Math.round(iso(0, 0, BASEBOARD_HEIGHT).y));
  ctx.lineTo(Math.round(iso(1, 0, BASEBOARD_HEIGHT).x), Math.round(iso(1, 0, BASEBOARD_HEIGHT).y));
  ctx.strokeStyle = theme.baseboardLip;
  ctx.lineWidth = 1;
  ctx.stroke();

  // --- Crisp vertical corner seam ---
  const cTop = iso(0, 0, h);
  const cBot = iso(0, 0, 0);
  ctx.beginPath();
  ctx.moveTo(Math.round(cTop.x), Math.round(cTop.y));
  ctx.lineTo(Math.round(cBot.x), Math.round(cBot.y));
  ctx.strokeStyle = theme.wallCornerSeam;
  ctx.lineWidth = 1;
  ctx.stroke();

  // --- Top coping rim bevel (left + right outer walls flush with floor slab corners) ---
  // Left wall outer end-cap at v = 1 (flush with floor corner (0, 1))
  drawPoly(
    [iso(-c, 1, h), iso(0, 1, h), iso(0, 1, -ROOM_SLAB_DEPTH), iso(-c, 1, -ROOM_SLAB_DEPTH)],
    theme.copingFaceLeft,
    theme.outline,
    1,
  );
  // Right wall outer end-cap at u = 1 (flush with floor corner (1, 0))
  drawPoly(
    [iso(1, -c, h), iso(1, 0, h), iso(1, 0, -ROOM_SLAB_DEPTH), iso(1, -c, -ROOM_SLAB_DEPTH)],
    theme.copingFaceRight,
    theme.outline,
    1,
  );

  // Left wall coping top bevel
  drawPoly(
    [iso(-c, -c, h), iso(-c, 1, h), iso(0, 1, h), iso(0, 0, h)],
    theme.copingTop,
    theme.outline,
    1,
  );
  // Right wall coping top bevel
  drawPoly(
    [iso(-c, -c, h), iso(1, -c, h), iso(1, 0, h), iso(0, 0, h)],
    theme.copingTop,
    theme.outline,
    1,
  );

  // Subtle coping top rim catch-light strip along inner lip
  const rimL0 = iso(0, 1, h - COPING_HEIGHT);
  const rimL1 = iso(0, 0, h - COPING_HEIGHT);
  const rimR1 = iso(1, 0, h - COPING_HEIGHT);
  ctx.beginPath();
  ctx.moveTo(Math.round(rimL0.x), Math.round(rimL0.y));
  ctx.lineTo(Math.round(rimL1.x), Math.round(rimL1.y));
  ctx.lineTo(Math.round(rimR1.x), Math.round(rimR1.y));
  ctx.strokeStyle = theme.wallSeam;
  ctx.lineWidth = 1;
  ctx.stroke();

  // Crisp bright highlight on outer coping crest
  ctx.beginPath();
  ctx.moveTo(Math.round(iso(-c, 1, h).x), Math.round(iso(-c, 1, h).y));
  ctx.lineTo(Math.round(iso(-c, -c, h).x), Math.round(iso(-c, -c, h).y));
  ctx.lineTo(Math.round(iso(1, -c, h).x), Math.round(iso(1, -c, h).y));
  ctx.strokeStyle = bctx.scheme === 'dark' ? '#495c7f' : '#ffffff';
  ctx.lineWidth = 1;
  ctx.stroke();
}

function drawFloorSlabAndTiles(bctx: BunkerDrawContext, theme: BunkerTheme): void {
  const { ctx, iso, drawPoly } = bctx;
  const slabZ = -ROOM_SLAB_DEPTH;

  // Outer floor slab thickness (z: -10..0)
  // Front-left edge (v = 1, u: 0 -> 1)
  drawPoly(
    [iso(0, 1, 0), iso(1, 1, 0), iso(1, 1, slabZ), iso(0, 1, slabZ)],
    theme.slabLeft,
    theme.outline,
    1,
  );
  // Front-right edge (u = 1, v: 0 -> 1)
  drawPoly(
    [iso(1, 1, 0), iso(1, 0, 0), iso(1, 0, slabZ), iso(1, 1, slabZ)],
    theme.slabRight,
    theme.outline,
    1,
  );
  // Top lip bevel bands along the slab edge (2px crisp highlight strip)
  drawPoly(
    [iso(0, 1, 0), iso(1, 1, 0), iso(1, 1, -2.5), iso(0, 1, -2.5)],
    theme.slabRimLeft,
  );
  drawPoly(
    [iso(1, 1, 0), iso(1, 0, 0), iso(1, 0, -2.5), iso(1, 1, -2.5)],
    theme.slabRimRight,
  );
  // Re-stroke slab outer perimeter cleanly
  ctx.beginPath();
  ctx.moveTo(Math.round(iso(0, 1, 0).x), Math.round(iso(0, 1, 0).y));
  ctx.lineTo(Math.round(iso(1, 1, 0).x), Math.round(iso(1, 1, 0).y));
  ctx.lineTo(Math.round(iso(1, 0, 0).x), Math.round(iso(1, 0, 0).y));
  ctx.strokeStyle = theme.outline;
  ctx.lineWidth = 1;
  ctx.stroke();

  // Checkered/beveled 12 x 12 isometric floor tiles
  const step = 1 / TILE_GRID;
  for (let iu = 0; iu < TILE_GRID; iu += 1) {
    for (let iv = 0; iv < TILE_GRID; iv += 1) {
      const u0 = iu * step;
      const v0 = iv * step;
      const u1 = u0 + step;
      const v1 = v0 + step;
      const p00 = iso(u0, v0, 0);
      const p10 = iso(u1, v0, 0);
      const p11 = iso(u1, v1, 0);
      const p01 = iso(u0, v1, 0);

      const isAlt = (iu + iv) % 2 === 1;
      drawPoly([p00, p10, p11, p01], isAlt ? theme.tileB : theme.tileA, theme.tileMortar, 1);

      // Subtle inner top-edge tile bevel for sculpted pixel-tile feel
      const inset = step * 0.14;
      const bi0 = iso(u0 + inset, v1 - inset, 0);
      const bi1 = iso(u0 + inset, v0 + inset, 0);
      const bi2 = iso(u1 - inset, v0 + inset, 0);
      ctx.beginPath();
      ctx.moveTo(bi0.x, bi0.y);
      ctx.lineTo(bi1.x, bi1.y);
      ctx.lineTo(bi2.x, bi2.y);
      ctx.strokeStyle = theme.tileBevel;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  // Tiny corner specular pixels at mortar intersections
  ctx.fillStyle = theme.tileCornerSpec;
  for (let iu = 1; iu < TILE_GRID; iu += 1) {
    for (let iv = 1; iv < TILE_GRID; iv += 1) {
      const pt = iso(iu * step, iv * step, 0);
      ctx.fillRect(Math.round(pt.x), Math.round(pt.y), 1, 1);
    }
  }

  // Soft ambient occlusion vignette along back walls
  const aoLeft = [iso(0, 0, 0), iso(0.08, 0, 0), iso(0.08, 1, 0), iso(0, 1, 0)];
  drawPoly(aoLeft, theme.tileVignette);
  const aoRight = [iso(0, 0, 0), iso(1, 0, 0), iso(1, 0.08, 0), iso(0, 0.08, 0)];
  drawPoly(aoRight, theme.tileVignette);
}

function traceScreenPath(ctx: CanvasRenderingContext2D, pts: IsoPoint[]): void {
  const first = pts[0];
  if (!first || pts.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(first.x, first.y);
  for (let i = 1; i < pts.length; i += 1) {
    const pt = pts[i];
    if (!pt) continue;
    ctx.lineTo(pt.x, pt.y);
  }
}

function samplePathAt(pts: IsoPoint[], cumLen: number[], totalLen: number, t: number): IsoPoint | null {
  if (pts.length < 2 || totalLen <= 0) return null;
  const dist = positiveMod(t, 1) * totalLen;
  for (let i = 1; i < cumLen.length; i += 1) {
    const prevD = cumLen[i - 1];
    const currD = cumLen[i];
    const pA = pts[i - 1];
    const pB = pts[i];
    if (prevD === undefined || currD === undefined || !pA || !pB) continue;
    if (dist <= currD) {
      const seg = currD - prevD;
      const alpha = seg > 0 ? (dist - prevD) / seg : 0;
      return {
        x: pA.x + (pB.x - pA.x) * alpha,
        y: pA.y + (pB.y - pA.y) * alpha,
      };
    }
  }
  return pts[pts.length - 1] ?? null;
}

function drawFiberConduits(bctx: BunkerDrawContext, theme: BunkerTheme): void {
  const { ctx, iso, pulsePhase } = bctx;
  const phase = positiveMod(pulsePhase, 1);
  const breath = 0.85 + 0.15 * Math.sin(phase * Math.PI * 2);
  const isDark = bctx.scheme === 'dark';

  const projected = CONDUIT_PATHS.map((path) => {
    const screenPts = path.points.map(([u, v]) => iso(u, v, 0.2));
    const cumLen: number[] = [0];
    let totalLen = 0;
    for (let i = 1; i < screenPts.length; i += 1) {
      const prev = screenPts[i - 1];
      const curr = screenPts[i];
      if (!prev || !curr) continue;
      totalLen += Math.hypot(curr.x - prev.x, curr.y - prev.y);
      cumLen.push(totalLen);
    }
    return { path, screenPts, cumLen, totalLen };
  });

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Pass 1: Recessed floor channel shadows
  ctx.strokeStyle = theme.conduitTrench;
  ctx.lineWidth = 3.6;
  for (let i = 0; i < projected.length; i += 1) {
    const item = projected[i];
    if (!item) continue;
    traceScreenPath(ctx, item.screenPts);
    ctx.stroke();
  }

  // Pass 2: Wide soft neon outer glow
  ctx.globalAlpha = (isDark ? 0.17 : 0.13) * breath;
  ctx.lineWidth = 5.4;
  for (let i = 0; i < projected.length; i += 1) {
    const item = projected[i];
    if (!item) continue;
    ctx.strokeStyle = item.path.color === 'cyan' ? theme.cyanGlow : theme.magentaGlow;
    traceScreenPath(ctx, item.screenPts);
    ctx.stroke();
  }

  // Pass 3: Mid halo glow
  ctx.globalAlpha = (isDark ? 0.42 : 0.28) * breath;
  ctx.lineWidth = 2.6;
  for (let i = 0; i < projected.length; i += 1) {
    const item = projected[i];
    if (!item) continue;
    ctx.strokeStyle = item.path.color === 'cyan' ? theme.cyanGlow : theme.magentaGlow;
    traceScreenPath(ctx, item.screenPts);
    ctx.stroke();
  }

  // Pass 4: Crisp 1px bright core
  ctx.globalAlpha = isDark ? 0.96 : 0.9;
  ctx.lineWidth = 1.1;
  for (let i = 0; i < projected.length; i += 1) {
    const item = projected[i];
    if (!item) continue;
    ctx.strokeStyle = item.path.color === 'cyan' ? theme.cyanCore : theme.magentaCore;
    traceScreenPath(ctx, item.screenPts);
    ctx.stroke();
  }

  // Pass 5: Animated white-core traveling data pulses (positive modulo only)
  for (let i = 0; i < projected.length; i += 1) {
    const item = projected[i];
    if (!item) continue;
    const { path, screenPts, cumLen, totalLen } = item;
    const glowColor = path.color === 'cyan' ? theme.cyanGlow : theme.magentaGlow;
    const coreColor = path.color === 'cyan' ? theme.cyanPulse : theme.magentaPulse;

    for (let k = 0; k < path.pulseCount; k += 1) {
      const t = positiveMod(phase * path.pulseSpeed + path.pulseOffset + k / path.pulseCount, 1);
      const pt = samplePathAt(screenPts, cumLen, totalLen, t);
      if (!pt) continue;

      // Soft outer pulse bloom
      ctx.globalAlpha = isDark ? 0.52 : 0.36;
      ctx.fillStyle = glowColor;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 2.7, 0, Math.PI * 2);
      ctx.fill();

      // Bright crisp pixel core
      ctx.globalAlpha = 1;
      ctx.fillStyle = coreColor;
      ctx.fillRect(Math.round(pt.x) - 1, Math.round(pt.y) - 1, 2, 2);
    }
  }

  ctx.restore();
}

function drawJunctionCubes(bctx: BunkerDrawContext, theme: BunkerTheme): void {
  const { ctx, iso, drawIsoBox, pulsePhase } = bctx;
  const phase = positiveMod(pulsePhase, 1);

  // Depth sort back-to-front by u + v so nearer cubes always overlap cleanly
  const sorted = [...JUNCTION_CUBES].sort((a, b) => a[0] + a[1] - (b[0] + b[1]));

  const du = 0.044;
  const dv = 0.044;
  const height = 4.6;

  for (let i = 0; i < sorted.length; i += 1) {
    const entry = sorted[i];
    if (!entry) continue;
    const [cu, cv] = entry;
    const u0 = cu - du * 0.5;
    const v0 = cv - dv * 0.5;
    const center = iso(cu, cv, 0);
    const localGlow = 0.78 + 0.22 * Math.sin((phase + i * 0.17) * Math.PI * 2);

    // Subtle cyan floor halo ellipse under each cube
    ctx.save();
    ctx.globalAlpha = localGlow;
    const grad = ctx.createRadialGradient(center.x, center.y + 0.5, 1, center.x, center.y + 0.5, 13);
    grad.addColorStop(0, theme.cubeHalo);
    grad.addColorStop(1, 'rgba(0, 229, 255, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(center.x, center.y + 0.5, 13, 6.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Sculpted 3D glowing cyan junction cube
    drawIsoBox(u0, v0, du, dv, 0, height, {
      top: theme.cubeTop,
      left: theme.cubeLeft,
      right: theme.cubeRight,
      outline: '#0a0e1a',
    });

    // Inner bright specular pixel cap + tiny glowing ridge matching the mockup
    const topCenter = iso(cu, cv, height);
    ctx.fillStyle = theme.cubeSpec;
    ctx.fillRect(Math.round(topCenter.x) - 1, Math.round(topCenter.y) - 1, 2, 1);

    const ridgeA = iso(u0 + 0.008, v0 + dv * 0.5, height);
    const ridgeB = iso(u0 + du - 0.008, v0 + dv * 0.5, height);
    ctx.beginPath();
    ctx.moveTo(Math.round(ridgeA.x), Math.round(ridgeA.y));
    ctx.lineTo(Math.round(ridgeB.x), Math.round(ridgeB.y));
    ctx.strokeStyle = theme.cubeBevel;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

export function drawBunkerFloorAndWalls(bctx: BunkerDrawContext): void {
  const theme = getBunkerTheme(bctx.scheme);
  drawBackground(bctx, theme);
  drawBackWalls(bctx, theme);
  drawFloorSlabAndTiles(bctx, theme);
  drawFiberConduits(bctx, theme);
  drawJunctionCubes(bctx, theme);
}
