/**
 * Hand-crafted 24×26 pixel-art daemon sprites, speech bubbles, and name badges
 * for the Linux Ops Arcade Bunker canvas view.
 *
 * Self-contained: zero external URLs, zero localStorage.
 */

export type DaemonPalette = 'purple' | 'cyan' | 'magenta' | 'amber';
export type SpritePose = 'typing_back' | 'verifying_back' | 'couch_front' | 'walk';

export interface DaemonPaletteColors {
  body: string;
  highlight: string;
  shade: string;
  horn: string;
  hornTip: string;
  accent: string;
}

export const SPRITE_W = 24;
export const SPRITE_H = 26;

const OUTLINE_COLOR = '#0a0e1a';
const EYE_COLOR = '#121622';
const MOUTH_COLOR = '#241b16';
const WHITE_COLOR = '#f4fbff';
const STYLUS_CYAN = '#5ceeff';

export const DAEMON_PALETTES: Record<DaemonPalette, DaemonPaletteColors> = {
  purple: {
    body: '#9055ea',
    highlight: '#bf94ff',
    shade: '#5f2eb0',
    horn: '#df6858',
    hornTip: '#ffd480',
    accent: '#a970ff',
  },
  cyan: {
    body: '#29c4e6',
    highlight: '#82f0ff',
    shade: '#0f81a3',
    horn: '#e39a34',
    hornTip: '#ffeb82',
    accent: '#00e5ff',
  },
  magenta: {
    body: '#e63e78',
    highlight: '#ff87b4',
    shade: '#a31c50',
    horn: '#e38832',
    hornTip: '#ffe27a',
    accent: '#ff3d7f',
  },
  amber: {
    body: '#f5b83b',
    highlight: '#ffe285',
    shade: '#c77f18',
    horn: '#d6a947',
    hornTip: '#fff5b8',
    accent: '#ffd166',
  },
};

const PALETTE_LIST: readonly DaemonPalette[] = ['purple', 'cyan', 'magenta', 'amber'];

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Deterministically assigns a mockup-faithful daemon palette so heterogeneous
 * CLI swarms and specialist roles get balanced visual contrast.
 */
export function pickDaemonPalette(
  role: string,
  driver: string | undefined,
  name: string,
): DaemonPalette {
  const r = role.trim().toLowerCase();
  const d = (driver ?? '').trim().toLowerCase();
  const n = name.trim().toLowerCase();

  // Primary role / identity mapping matching the mockup stations
  if (r.includes('verif') || r.includes('review') || r.includes('audit') || n.includes('verif')) {
    return 'magenta';
  }
  if (r.includes('coord') || r.includes('lead') || r.includes('orch') || n === 'coordinator') {
    return 'purple';
  }
  if (
    r.includes('idle') ||
    r.includes('wait') ||
    r.includes('lounge') ||
    r.includes('standby')
  ) {
    return 'amber';
  }

  // CLI driver mapping for heterogeneous swarms
  if (d.includes('opencode')) return 'amber';
  if (d.includes('claude')) return 'purple';
  if (d.includes('codex') || d.includes('openai')) return 'cyan';
  if (d.includes('gemini') || d.includes('google')) return 'magenta';

  // Secondary role hints
  if (r.includes('test') || r.includes('bench') || r.includes('qa')) return 'cyan';
  if (r.includes('artist') || r.includes('sprite') || r.includes('design')) return 'magenta';

  // Deterministic fallback hash across all 4 palettes
  const idx = hashString(`${n}|${r}|${d}`) % PALETTE_LIST.length;
  return PALETTE_LIST[idx] ?? 'purple';
}

/* -------------------------------------------------------------------------- */
/* Hand-crafted 24×26 pixel-art matrices                                      */
/*                                                                            */
/* Legend:                                                                    */
/*   . = transparent (exterior 4-neighbors automatically receive 1px O)       */
/*   O = explicit dark outline #0a0e1a (internal creases / folds)             */
/*   H = highlight (top-left light)                                           */
/*   B = main saturated body                                                  */
/*   S = shade (bottom-right shadow)                                          */
/*   R = horn base                                                            */
/*   T = horn sunlit tip                                                      */
/*   E = dark eye pixel                                                       */
/*   W = white highlight / stylus body                                        */
/*   C = cyan stylus tip                                                      */
/*   M = tiny mouth                                                           */
/* -------------------------------------------------------------------------- */

type SpriteGrid = readonly string[];

// Back-3/4 typing pose facing up-left toward the monitor (Purple & Cyan daemons)
const TYPING_BACK_0: SpriteGrid = [
  '........................', // 00
  '........................', // 01
  '.....T...........T......', // 02
  '....TT...........TT.....', // 03
  '....RR..HHHHHHH..RR.....', // 04
  '.....RRHHHHHHHHHHRR.....', // 05
  '......HHHHHHHHHBBBS.....', // 06
  '.....HHHHHHHHBBBBBS.....', // 07
  '.....HHHHHHBBBBBBSS.....', // 08
  '.....HHHHBBBBBBBBSS.....', // 09
  '.....HHHBBBBBBBBSSS.....', // 10
  '.....HHHBBBBBBBBSSS.....', // 11
  '......HHBBBBBBBSSS......', // 12
  '....HHBBBBBBBBBBSSS.....', // 13
  '...HHBBBBBBBBBBBSSS.....', // 14
  '...BBBOBBBBBBBBBSSS.....', // 15
  '...OO..BBBBBBBBSSSS.....', // 16
  '..HHHBBOBBBBBBBSSSS.....', // 17
  '..HHBBBBOBBBBBBBSSS.....', // 18
  '...BBBB.OBBBBBBSSSS.....', // 19
  '........BBBBBBSSSS......', // 20
  '........BBBB..SSSS......', // 21
  '........BBB...SSS.......', // 22
  '........BBB...SSS.......', // 23
  '........................', // 24
  '........................', // 25
];

// Frame 1: subtle 1px head bob down + alternating typing arms
const TYPING_BACK_1: SpriteGrid = [
  '........................', // 00
  '........................', // 01
  '........................', // 02
  '.....T...........T......', // 03
  '....TT...........TT.....', // 04
  '....RR..HHHHHHH..RR.....', // 05
  '.....RRHHHHHHHHHHRR.....', // 06
  '......HHHHHHHHHBBBS.....', // 07
  '.....HHHHHHHHBBBBBS.....', // 08
  '.....HHHHHHBBBBBBSS.....', // 09
  '.....HHHHBBBBBBBBSS.....', // 10
  '.....HHHBBBBBBBBSSS.....', // 11
  '.....HHHBBBBBBBBSSS.....', // 12
  '......HHBBBBBBBSSS......', // 13
  '...HHBBBBBBBBBBBSSS.....', // 14
  '..HHHBBBBBBBBBBBSSS.....', // 15
  '..BBBBOBBBBBBBBBSSS.....', // 16
  '...OO..BBBBBBBBSSSS.....', // 17
  '...HHBBOBBBBBBBSSSS.....', // 18
  '...BBBBOBBBBBBBBSSS.....', // 19
  '........BBBBBBSSSS......', // 20
  '........BBBB..SSSS......', // 21
  '........BBB...SSS.......', // 22
  '........BBB...SSS.......', // 23
  '........................', // 24
  '........................', // 25
];

// Standing back-3/4 verifier pose facing up-right with white/cyan stylus
const VERIFYING_BACK_0: SpriteGrid = [
  '........................', // 00
  '........................', // 01
  '.....T...........T......', // 02
  '....TT...........TT.....', // 03
  '....RR..HHHHHHH..RR.....', // 04
  '.....RRHHHHHHHHHHRR.....', // 05
  '......HHHHHHHHHBBBS.....', // 06
  '.....HHHHHHHHBBBBBS.....', // 07
  '.....HHHHHHBBBBBBSS.....', // 08
  '.....HHHHBBBBBBBBSS..C..', // 09
  '.....HHHBBBBBBBBSSS.WC..', // 10
  '.....HHHBBBBBBBBSSSWW...', // 11
  '......HHBBBBBBBSSSWW....', // 12
  '.....HHBBBBBBBBBSBWW....', // 13
  '....HHBBBBBBBBBBBBBS....', // 14
  '....HHOBBBBBBBBBBBSS....', // 15
  '....BBOBBBBBBBBBBBSS....', // 16
  '....BB.BBBBBBBBBBSSS....', // 17
  '.......BBBBBBBBBSSSS....', // 18
  '.......BBBBBBBBSSSS.....', // 19
  '........BBB.BBBSSSS.....', // 20
  '........BBB..BBSSS......', // 21
  '........BBB..BBSSS......', // 22
  '........SSS..SSSSS......', // 23
  '........................', // 24
  '........................', // 25
];

// Frame 1: gentle sway & stylus tap toward checklist sheet
const VERIFYING_BACK_1: SpriteGrid = [
  '........................', // 00
  '........................', // 01
  '........................', // 02
  '.....T...........T......', // 03
  '....TT...........TT.....', // 04
  '....RR..HHHHHHH..RR.....', // 05
  '.....RRHHHHHHHHHHRR.....', // 06
  '......HHHHHHHHHBBBS.....', // 07
  '.....HHHHHHHHBBBBBS.....', // 08
  '.....HHHHHHBBBBBBSS.....', // 09
  '.....HHHHBBBBBBBBSS..CC.', // 10
  '.....HHHBBBBBBBBSSSWWC..', // 11
  '.....HHHBBBBBBBBSSWW....', // 12
  '......HHBBBBBBBSSWBB....', // 13
  '.....HHBBBBBBBBBBBBS....', // 14
  '....HHBBBBBBBBBBBBSS....', // 15
  '....HHOBBBBBBBBBBBSS....', // 16
  '....BB.BBBBBBBBBBSSS....', // 17
  '.......BBBBBBBBBSSSS....', // 18
  '.......BBBBBBBBSSSS.....', // 19
  '........BBB.BBBSSSS.....', // 20
  '........BBB..BBSSS......', // 21
  '........BBB..BBSSS......', // 22
  '........SSS..SSSSS......', // 23
  '........................', // 24
  '........................', // 25
];

// Front-facing seated lounge daemon (cute dangling stubby legs, 2×2 eyes + glint, tiny smile)
const COUCH_FRONT_0: SpriteGrid = [
  '........................', // 00
  '........................', // 01
  '.....T............T.....', // 02
  '....TT............TT....', // 03
  '....RR..HHHHHHHH..RR....', // 04
  '.....RRHHHHHHHHHHRR.....', // 05
  '......HHHHHHHHHBBBS.....', // 06
  '.....HHHHHHHBBBBBBSS....', // 07
  '.....HHHHHBBBBBBBBSS....', // 08
  '.....HHHWEBBBBWEBBSS....', // 09
  '.....HHHEEBBBBEEBBSS....', // 10
  '.....HHHBBBBBBBBBBSS....', // 11
  '.....HHBBBBBMMBBBBSS....', // 12
  '......HBBBBBBBBBBSS.....', // 13
  '....HHBBBBBBBBBBBBSS....', // 14
  '...HHHOBBBBBBBBBBOSSS...', // 15
  '...BBBOBBBBBBBBBBOSSS...', // 16
  '...BBBOBBBBBBBBBBOSSS...', // 17
  '.......HBBBBBBBBSS......', // 18
  '.......HBBBBBBBBSS......', // 19
  '.......HBBB..BBBSS......', // 20
  '.......BBBB..BBSSS......', // 21
  '.......BBBB..BBSSS......', // 22
  '.......SSSS..SSSSS......', // 23
  '........................', // 24
  '........................', // 25
];

// Frame 1: relaxed gentle 1px breath settle
const COUCH_FRONT_1: SpriteGrid = [
  '........................', // 00
  '........................', // 01
  '........................', // 02
  '.....T............T.....', // 03
  '....TT............TT....', // 04
  '....RR..HHHHHHHH..RR....', // 05
  '.....RRHHHHHHHHHHRR.....', // 06
  '......HHHHHHHHHBBBS.....', // 07
  '.....HHHHHHHBBBBBBSS....', // 08
  '.....HHHHHBBBBBBBBSS....', // 09
  '.....HHHWEBBBBWEBBSS....', // 10
  '.....HHHEEBBBBEEBBSS....', // 11
  '.....HHHBBBBBBBBBBSS....', // 12
  '.....HHBBBBBMMBBBBSS....', // 13
  '......HBBBBBBBBBBSS.....', // 14
  '....HHBBBBBBBBBBBBSS....', // 15
  '...HHHOBBBBBBBBBBOSSS...', // 16
  '...BBBOBBBBBBBBBBOSSS...', // 17
  '...BBB.HBBBBBBBBSS.SS...', // 18
  '.......HBBBBBBBBSS......', // 19
  '.......HBBB..BBBSS......', // 20
  '.......BBBB..BBSSS......', // 21
  '.......BBBB..BBSSS......', // 22
  '.......SSSS..SSSSS......', // 23
  '........................', // 24
  '........................', // 25
];

// Frame 2: adorable blink!
const COUCH_FRONT_2: SpriteGrid = [
  '........................', // 00
  '........................', // 01
  '.....T............T.....', // 02
  '....TT............TT....', // 03
  '....RR..HHHHHHHH..RR....', // 04
  '.....RRHHHHHHHHHHRR.....', // 05
  '......HHHHHHHHHBBBS.....', // 06
  '.....HHHHHHHBBBBBBSS....', // 07
  '.....HHHHHBBBBBBBBSS....', // 08
  '.....HHHBBBBBBBBBBSS....', // 09
  '.....HHHEEBBBBEEBBSS....', // 10
  '.....HHHBBBBBBBBBBSS....', // 11
  '.....HHBBBBBMMBBBBSS....', // 12
  '......HBBBBBBBBBBSS.....', // 13
  '....HHBBBBBBBBBBBBSS....', // 14
  '...HHHOBBBBBBBBBBOSSS...', // 15
  '...BBBOBBBBBBBBBBOSSS...', // 16
  '...BBBOBBBBBBBBBBOSSS...', // 17
  '.......HBBBBBBBBSS......', // 18
  '.......HBBBBBBBBSS......', // 19
  '.......HBBB..BBBSS......', // 20
  '.......BBBB..BBSSS......', // 21
  '.......BBBB..BBSSS......', // 22
  '.......SSSS..SSSSS......', // 23
  '........................', // 24
  '........................', // 25
];

// Bouncy 4-frame walk cycle (front-facing chunky daemon with alternating stride & arm swing)
const WALK_0: SpriteGrid = [
  '........................', // 00
  '........................', // 01
  '.....T............T.....', // 02
  '....TT............TT....', // 03
  '....RR..HHHHHHHH..RR....', // 04
  '.....RRHHHHHHHHHHRR.....', // 05
  '......HHHHHHHHHBBBS.....', // 06
  '.....HHHHHHHBBBBBBSS....', // 07
  '.....HHHHHBBBBBBBBSS....', // 08
  '.....HHHWEBBBBWEBBSS....', // 09
  '.....HHHEEBBBBEEBBSS....', // 10
  '.....HHHBBBBBBBBBBSS....', // 11
  '.....HHBBBBBMMBBBBSS....', // 12
  '......HBBBBBBBBBBSS.....', // 13
  '....HHBBBBBBBBBBBBSS....', // 14
  '...HHHOBBBBBBBBBBOSSS...', // 15
  '...BB.OBBBBBBBBBBOSSS...', // 16
  '......OBBBBBBBBBSS......', // 17
  '......HBBBBBBBBSSS......', // 18
  '......HBBBBBBSSSS.......', // 19
  '......HBBB...BBSS.......', // 20
  '.....BBBB....BBSS.......', // 21
  '.....SSSS.....SSS.......', // 22
  '.....SSSS...............', // 23
  '........................', // 24
  '........................', // 25
];

const WALK_1: SpriteGrid = [
  '........................', // 00
  '.....T............T.....', // 01
  '....TT............TT....', // 02
  '....RR..HHHHHHHH..RR....', // 03
  '.....RRHHHHHHHHHHRR.....', // 04
  '......HHHHHHHHHBBBS.....', // 05
  '.....HHHHHHHBBBBBBSS....', // 06
  '.....HHHHHBBBBBBBBSS....', // 07
  '.....HHHWEBBBBWEBBSS....', // 08
  '.....HHHEEBBBBEEBBSS....', // 09
  '.....HHHBBBBBBBBBBSS....', // 10
  '.....HHBBBBBMMBBBBSS....', // 11
  '......HBBBBBBBBBBSS.....', // 12
  '....HHBBBBBBBBBBBBSS....', // 13
  '....HHOBBBBBBBBBBOSSS...', // 14
  '....BBOBBBBBBBBBBOSSS...', // 15
  '......OBBBBBBBBBSS......', // 16
  '......HBBBBBBBBSSS......', // 17
  '......HHBBBBBBBSSS......', // 18
  '.......BBB.BBBSSS.......', // 19
  '.......BBB.BBBSSS.......', // 20
  '.......SSS.SSSSS........', // 21
  '........................', // 22
  '........................', // 23
  '........................', // 24
  '........................', // 25
];

const WALK_2: SpriteGrid = [
  '........................', // 00
  '........................', // 01
  '.....T............T.....', // 02
  '....TT............TT....', // 03
  '....RR..HHHHHHHH..RR....', // 04
  '.....RRHHHHHHHHHHRR.....', // 05
  '......HHHHHHHHHBBBS.....', // 06
  '.....HHHHHHHBBBBBBSS....', // 07
  '.....HHHHHBBBBBBBBSS....', // 08
  '.....HHHWEBBBBWEBBSS....', // 09
  '.....HHHEEBBBBEEBBSS....', // 10
  '.....HHHBBBBBBBBBBSS....', // 11
  '.....HHBBBBBMMBBBBSS....', // 12
  '......HBBBBBBBBBBSS.....', // 13
  '....HHBBBBBBBBBBBBSS....', // 14
  '...HHHOBBBBBBBBBBOSSS...', // 15
  '...BBBOBBBBBBBBBB.SSS...', // 16
  '.......BBBBBBBBSS..SS...', // 17
  '.......BBBBBBBBSSS......', // 18
  '.......BBBBBBBSSSS......', // 19
  '.......BBB...BBBSS......', // 20
  '.......BBB....BBSSS.....', // 21
  '.......SSS....SSSSS.....', // 22
  '..............SSSS......', // 23
  '........................', // 24
  '........................', // 25
];

const WALK_3: SpriteGrid = [
  '........................', // 00
  '.....T............T.....', // 01
  '....TT............TT....', // 02
  '....RR..HHHHHHHH..RR....', // 03
  '.....RRHHHHHHHHHHRR.....', // 04
  '......HHHHHHHHHBBBS.....', // 05
  '.....HHHHHHHBBBBBBSS....', // 06
  '.....HHHHHBBBBBBBBSS....', // 07
  '.....HHHWEBBBBWEBBSS....', // 08
  '.....HHHEEBBBBEEBBSS....', // 09
  '.....HHHBBBBBBBBBBSS....', // 10
  '.....HHBBBBBMMBBBBSS....', // 11
  '......HBBBBBBBBBBSS.....', // 12
  '....HHBBBBBBBBBBBBSS....', // 13
  '....HHOBBBBBBBBBBOSSS...', // 14
  '....BBOBBBBBBBBBBOSSS...', // 15
  '......OBBBBBBBBBSS......', // 16
  '......HBBBBBBBBSSS......', // 17
  '......HHBBBBBBBSSS......', // 18
  '.......BBB.BBBSSS.......', // 19
  '.......BBB.BBBSSS.......', // 20
  '.......SSS.SSSSS........', // 21
  '........................', // 22
  '........................', // 23
  '........................', // 24
  '........................', // 25
];

const POSE_FRAMES: Record<SpritePose, readonly SpriteGrid[]> = {
  typing_back: [TYPING_BACK_0, TYPING_BACK_1],
  verifying_back: [VERIFYING_BACK_0, VERIFYING_BACK_1],
  couch_front: [COUCH_FRONT_0, COUCH_FRONT_1, COUCH_FRONT_2],
  walk: [WALK_0, WALK_1, WALK_2, WALK_3],
};

function isOpaqueCell(grid: SpriteGrid, x: number, y: number): boolean {
  if (x < 0 || x >= SPRITE_W || y < 0 || y >= SPRITE_H) return false;
  const row = grid[y];
  if (!row) return false;
  const ch = row[x];
  return ch !== undefined && ch !== '.' && ch !== 'O';
}

function resolvePixelColor(ch: string, pal: DaemonPaletteColors): string | null {
  switch (ch) {
    case 'O':
      return OUTLINE_COLOR;
    case 'H':
      return pal.highlight;
    case 'B':
      return pal.body;
    case 'S':
      return pal.shade;
    case 'R':
      return pal.horn;
    case 'T':
      return pal.hornTip;
    case 'E':
      return EYE_COLOR;
    case 'W':
      return WHITE_COLOR;
    case 'C':
      return STYLUS_CYAN;
    case 'M':
      return MOUTH_COLOR;
    default:
      return null;
  }
}

const spriteCache = new Map<string, HTMLCanvasElement>();

function renderSpriteCanvas(palette: DaemonPalette, grid: SpriteGrid): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = SPRITE_W;
  canvas.height = SPRITE_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.imageSmoothingEnabled = false;
  const pal = DAEMON_PALETTES[palette];

  // Pass 1: crisp 1px outer pixel outline on every transparent 4-neighbor
  ctx.fillStyle = OUTLINE_COLOR;
  for (let y = 0; y < SPRITE_H; y += 1) {
    const row = grid[y];
    if (!row) continue;
    for (let x = 0; x < SPRITE_W; x += 1) {
      const ch = row[x];
      if (ch !== '.') continue;
      if (
        isOpaqueCell(grid, x - 1, y) ||
        isOpaqueCell(grid, x + 1, y) ||
        isOpaqueCell(grid, x, y - 1) ||
        isOpaqueCell(grid, x, y + 1)
      ) {
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  // Pass 2: explicit pixel colors & internal creases
  for (let y = 0; y < SPRITE_H; y += 1) {
    const row = grid[y];
    if (!row) continue;
    for (let x = 0; x < SPRITE_W; x += 1) {
      const ch = row[x];
      if (!ch || ch === '.') continue;
      const color = resolvePixelColor(ch, pal);
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(x, y, 1, 1);
    }
  }

  return canvas;
}

/**
 * Returns a cached 24×26 offscreen canvas for the given daemon palette, pose,
 * and animation frame.
 */
export function getDaemonPoseSprite(
  palette: DaemonPalette,
  pose: SpritePose,
  frame: number,
): HTMLCanvasElement {
  const frames = POSE_FRAMES[pose];
  const count = frames.length;
  const safeFrame = count > 0 ? ((Math.floor(frame) % count) + count) % count : 0;
  const key = `${palette}:${pose}:${safeFrame}`;
  const cached = spriteCache.get(key);
  if (cached) return cached;

  const grid = frames[safeFrame] ?? TYPING_BACK_0;
  const canvas = renderSpriteCanvas(palette, grid);
  spriteCache.set(key, canvas);
  return canvas;
}

/* -------------------------------------------------------------------------- */
/* Speech bubbles & name badges                                               */
/* -------------------------------------------------------------------------- */

function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function clampBubbleText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxTextW: number,
): string {
  const cleaned = text.trim();
  if (!cleaned) return '';
  if (ctx.measureText(cleaned).width <= maxTextW) return cleaned;
  let end = cleaned.length;
  while (end > 3 && ctx.measureText(`${cleaned.slice(0, end)}…`).width > maxTextW) {
    end -= 1;
  }
  return `${cleaned.slice(0, Math.max(1, end))}…`;
}

/**
 * Draws a mockup-style rounded pill speech bubble with a crisp bottom triangle
 * pointer pointing to `(anchorX, anchorY)`, clamped inside `[4, maxCanvasW - 4]`.
 */
export function drawSpeechBubble(
  ctx: CanvasRenderingContext2D,
  anchorX: number,
  anchorY: number,
  text: string,
  accent: string,
  maxCanvasW: number,
  scheme: 'light' | 'dark',
): void {
  const trimmed = text.trim();
  if (!trimmed) return;

  ctx.save();
  ctx.font = '600 8px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  const padX = 5;
  const boxH = 13;
  const pointerH = 3.5;
  const pointerHalfW = 3;
  const maxBoxW = Math.max(40, Math.min(maxCanvasW - 8, 172));
  const label = clampBubbleText(ctx, trimmed, maxBoxW - padX * 2);
  const textW = ctx.measureText(label).width;
  const boxW = Math.min(maxBoxW, Math.ceil(textW + padX * 2));

  const minX = 4;
  const maxX = Math.max(minX, maxCanvasW - 4 - boxW);
  const boxX = Math.round(Math.max(minX, Math.min(maxX, anchorX - boxW / 2)));
  const boxY = Math.round(Math.max(3, anchorY - pointerH - boxH));
  const ptrX = Math.round(Math.max(boxX + 6, Math.min(boxX + boxW - 6, anchorX)));

  const fill = scheme === 'dark' ? '#161e2e' : '#f8fafc';
  const stroke = scheme === 'dark' ? (accent || '#475569') : (accent || '#64748b');
  const textFill = scheme === 'dark' ? '#f8fafc' : '#0f172a';

  // Soft drop shadow
  ctx.fillStyle = scheme === 'dark' ? 'rgba(0, 0, 0, 0.42)' : 'rgba(15, 23, 42, 0.16)';
  traceRoundedRect(ctx, boxX, boxY + 1.5, boxW, boxH, 3);
  ctx.fill();

  // Bubble body + bottom pointer drawn as one seamless shape
  const r = 3;
  ctx.beginPath();
  ctx.moveTo(boxX + r, boxY);
  ctx.lineTo(boxX + boxW - r, boxY);
  ctx.quadraticCurveTo(boxX + boxW, boxY, boxX + boxW, boxY + r);
  ctx.lineTo(boxX + boxW, boxY + boxH - r);
  ctx.quadraticCurveTo(boxX + boxW, boxY + boxH, boxX + boxW - r, boxY + boxH);
  ctx.lineTo(ptrX + pointerHalfW, boxY + boxH);
  ctx.lineTo(ptrX, boxY + boxH + pointerH);
  ctx.lineTo(ptrX - pointerHalfW, boxY + boxH);
  ctx.lineTo(boxX + r, boxY + boxH);
  ctx.quadraticCurveTo(boxX, boxY + boxH, boxX, boxY + boxH - r);
  ctx.lineTo(boxX, boxY + r);
  ctx.quadraticCurveTo(boxX, boxY, boxX + r, boxY);
  ctx.closePath();

  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = scheme === 'dark' ? '#475569' : '#94a3b8';
  ctx.stroke();

  // Subtle top highlight accent line for crispness
  if (accent) {
    ctx.strokeStyle = stroke;
    ctx.globalAlpha = scheme === 'dark' ? 0.55 : 0.7;
    ctx.beginPath();
    ctx.moveTo(boxX + 3, boxY + 0.5);
    ctx.lineTo(boxX + boxW - 3, boxY + 0.5);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  ctx.fillStyle = textFill;
  ctx.fillText(label, boxX + padX, boxY + boxH / 2 + 0.4);
  ctx.restore();
}

/**
 * Draws a compact dark pill badge with colored status dot and full agent name.
 */
export function drawNameBadge(
  ctx: CanvasRenderingContext2D,
  cx: number,
  topY: number,
  name: string,
  dotColor: string,
  accent: string,
  isSelected: boolean,
  scheme: 'light' | 'dark',
): void {
  const label = name.trim();
  if (!label) return;

  ctx.save();
  ctx.font = '600 7.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  const dotR = 2;
  const padLeft = 4.5;
  const dotGap = 3.5;
  const padRight = 5;
  const badgeH = 11;
  const textW = ctx.measureText(label).width;
  const badgeW = Math.ceil(padLeft + dotR * 2 + dotGap + textW + padRight);

  const bx = Math.round(cx - badgeW / 2);
  const by = Math.round(topY);

  // Selected subtle outer glow
  if (isSelected) {
    ctx.fillStyle = accent;
    ctx.globalAlpha = scheme === 'dark' ? 0.24 : 0.18;
    traceRoundedRect(ctx, bx - 1.5, by - 1.5, badgeW + 3, badgeH + 3, 4);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // Pill background
  ctx.fillStyle =
    scheme === 'dark' ? 'rgba(13, 19, 32, 0.90)' : 'rgba(248, 250, 252, 0.94)';
  traceRoundedRect(ctx, bx, by, badgeW, badgeH, 3);
  ctx.fill();

  // Crisp 1px border (accent when selected)
  ctx.lineWidth = 1;
  ctx.strokeStyle = isSelected
    ? accent
    : scheme === 'dark'
      ? '#334155'
      : '#94a3b8';
  ctx.stroke();

  // Status dot
  ctx.beginPath();
  ctx.arc(bx + padLeft + dotR, by + badgeH / 2, dotR, 0, Math.PI * 2);
  ctx.fillStyle = dotColor;
  ctx.fill();

  // Full agent name (no truncation)
  ctx.fillStyle = scheme === 'dark' ? '#e8eefc' : '#0f172a';
  ctx.fillText(label, bx + padLeft + dotR * 2 + dotGap, by + badgeH / 2 + 0.35);
  ctx.restore();
}
