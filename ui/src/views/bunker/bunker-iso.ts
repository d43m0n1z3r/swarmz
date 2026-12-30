export const LOGICAL_W = 440;
export const LOGICAL_H = 256;

export const ROOM_WALL_HEIGHT = 62;
export const ROOM_SLAB_DEPTH = 10;

// Projection anchors calibrated so tall 56px racks near (0, 0), outer wall
// coping rims, and the front floor slab bottom (1, 1, -10) all fit cleanly
// inside 440 x 256 with comfortable padding on every side.
const ISO_CX = 220;
const ISO_ORIGIN_Y = 70;
const ISO_HALF_W = 194;
const ISO_HALF_H = 85;

export interface IsoPoint {
  x: number;
  y: number;
}

export interface IsoBoxColors {
  top: string;
  left: string;
  right: string;
  outline?: string;
}

export interface BunkerTheme {
  bgOuter: string;
  bgInner: string;
  bgRimGlow: string;
  wallLeft: string;
  wallRight: string;
  wallLeftShade: string;
  wallRightShade: string;
  wallSeam: string;
  wallSeamHighlight: string;
  wallCornerSeam: string;
  copingTop: string;
  copingFaceLeft: string;
  copingFaceRight: string;
  baseboardLeft: string;
  baseboardRight: string;
  baseboardLip: string;
  slabLeft: string;
  slabRight: string;
  slabRimLeft: string;
  slabRimRight: string;
  tileA: string;
  tileB: string;
  tileMortar: string;
  tileBevel: string;
  tileCornerSpec: string;
  tileVignette: string;
  outline: string;
  conduitTrench: string;
  cyanGlow: string;
  cyanCore: string;
  cyanPulse: string;
  magentaGlow: string;
  magentaCore: string;
  magentaPulse: string;
  cubeTop: string;
  cubeLeft: string;
  cubeRight: string;
  cubeHalo: string;
  cubeSpec: string;
  cubeBevel: string;
}

export const DARK_THEME: BunkerTheme = {
  bgOuter: '#060912',
  bgInner: '#0e1526',
  bgRimGlow: 'rgba(20, 40, 74, 0.34)',
  wallLeft: '#253044',
  wallRight: '#1c2536',
  wallLeftShade: '#1d2638',
  wallRightShade: '#151c2b',
  wallSeam: '#101624',
  wallSeamHighlight: 'rgba(92, 118, 160, 0.22)',
  wallCornerSeam: '#0a0e1a',
  copingTop: '#33415c',
  copingFaceLeft: '#2a364e',
  copingFaceRight: '#202a3d',
  baseboardLeft: '#182030',
  baseboardRight: '#121926',
  baseboardLip: 'rgba(84, 110, 152, 0.35)',
  slabLeft: '#1c263b',
  slabRight: '#121928',
  slabRimLeft: '#2c3b57',
  slabRimRight: '#1f2b42',
  tileA: '#131b2b',
  tileB: '#182235',
  tileMortar: '#0c1220',
  tileBevel: 'rgba(72, 98, 142, 0.16)',
  tileCornerSpec: 'rgba(138, 180, 232, 0.24)',
  tileVignette: 'rgba(6, 9, 18, 0.28)',
  outline: '#0a0e1a',
  conduitTrench: 'rgba(5, 8, 16, 0.78)',
  cyanGlow: '#00e5ff',
  cyanCore: '#5cf2ff',
  cyanPulse: '#ffffff',
  magentaGlow: '#ff3d7f',
  magentaCore: '#ff6ea2',
  magentaPulse: '#ffe8f2',
  cubeTop: '#b8fcff',
  cubeLeft: '#00e5ff',
  cubeRight: '#008fa8',
  cubeHalo: 'rgba(0, 229, 255, 0.28)',
  cubeSpec: '#ffffff',
  cubeBevel: 'rgba(255, 255, 255, 0.45)',
};

export const LIGHT_THEME: BunkerTheme = {
  bgOuter: '#d8e1ee',
  bgInner: '#f1f5fa',
  bgRimGlow: 'rgba(148, 176, 214, 0.26)',
  wallLeft: '#d5dfed',
  wallRight: '#c3d0e3',
  wallLeftShade: '#cad6e6',
  wallRightShade: '#b8c6db',
  wallSeam: '#95a6bf',
  wallSeamHighlight: 'rgba(255, 255, 255, 0.55)',
  wallCornerSeam: '#6b7d99',
  copingTop: '#eef3fa',
  copingFaceLeft: '#cad6e8',
  copingFaceRight: '#b0bfd4',
  baseboardLeft: '#aebfd6',
  baseboardRight: '#96a9c4',
  baseboardLip: 'rgba(255, 255, 255, 0.65)',
  slabLeft: '#94a6c0',
  slabRight: '#7b8fa9',
  slabRimLeft: '#c2cfe0',
  slabRimRight: '#a5b6cd',
  tileA: '#e5ecf6',
  tileB: '#dbe4f1',
  tileMortar: '#b7c5d8',
  tileBevel: 'rgba(255, 255, 255, 0.55)',
  tileCornerSpec: 'rgba(255, 255, 255, 0.85)',
  tileVignette: 'rgba(100, 120, 150, 0.08)',
  outline: '#1e293b',
  conduitTrench: 'rgba(71, 85, 105, 0.22)',
  cyanGlow: '#06b6d4',
  cyanCore: '#0891b2',
  cyanPulse: '#ffffff',
  magentaGlow: '#ec4899',
  magentaCore: '#db2777',
  magentaPulse: '#fff1f7',
  cubeTop: '#cffafe',
  cubeLeft: '#06b6d4',
  cubeRight: '#0e7490',
  cubeHalo: 'rgba(6, 182, 212, 0.24)',
  cubeSpec: '#ffffff',
  cubeBevel: 'rgba(255, 255, 255, 0.6)',
};

export function getBunkerTheme(scheme: 'light' | 'dark'): BunkerTheme {
  return scheme === 'light' ? LIGHT_THEME : DARK_THEME;
}

export function positiveMod(value: number, modulus = 1): number {
  return ((value % modulus) + modulus) % modulus;
}

export interface BunkerDrawContext {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  scheme: 'light' | 'dark';
  pulsePhase: number;
  iso: (u: number, v: number, z?: number) => IsoPoint;
  drawIsoBox: (
    u: number,
    v: number,
    du: number,
    dv: number,
    z: number,
    h: number,
    colors: IsoBoxColors,
  ) => void;
  drawPoly: (pts: IsoPoint[], fill: string, stroke?: string, lineWidth?: number) => void;
}

function snapCoord(value: number): number {
  return Math.round(value);
}

export function createBunkerContext(
  ctx: CanvasRenderingContext2D,
  scheme: 'light' | 'dark',
  pulsePhase: number,
): BunkerDrawContext {
  const iso = (u: number, v: number, z = 0): IsoPoint => ({
    x: ISO_CX + (u - v) * ISO_HALF_W,
    y: ISO_ORIGIN_Y + (u + v) * ISO_HALF_H - z,
  });

  const drawPoly = (
    pts: IsoPoint[],
    fill: string,
    stroke?: string,
    lineWidth = 1,
  ): void => {
    const first = pts[0];
    if (!first || pts.length < 2) return;

    ctx.beginPath();
    ctx.moveTo(snapCoord(first.x), snapCoord(first.y));
    for (let i = 1; i < pts.length; i += 1) {
      const pt = pts[i];
      if (!pt) continue;
      ctx.lineTo(snapCoord(pt.x), snapCoord(pt.y));
    }
    ctx.closePath();

    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
  };

  const drawIsoBox = (
    u: number,
    v: number,
    du: number,
    dv: number,
    z: number,
    h: number,
    colors: IsoBoxColors,
  ): void => {
    const outline = colors.outline === undefined ? '#0a0e1a' : colors.outline;
    const stroke = outline.length > 0 ? outline : undefined;

    const p00t = iso(u, v, z + h);
    const p10t = iso(u + du, v, z + h);
    const p11t = iso(u + du, v + dv, z + h);
    const p01t = iso(u, v + dv, z + h);

    const p01b = iso(u, v + dv, z);
    const p11b = iso(u + du, v + dv, z);
    const p10b = iso(u + du, v, z);

    // Left visible face (front-left, facing +v)
    drawPoly([p01t, p11t, p11b, p01b], colors.left, stroke, 1);
    // Right visible face (front-right, facing +u)
    drawPoly([p11t, p10t, p10b, p11b], colors.right, stroke, 1);
    // Top visible face
    drawPoly([p00t, p10t, p11t, p01t], colors.top, stroke, 1);
  };

  return {
    ctx,
    width: LOGICAL_W,
    height: LOGICAL_H,
    scheme,
    pulsePhase: positiveMod(pulsePhase, 1),
    iso,
    drawIsoBox,
    drawPoly,
  };
}
