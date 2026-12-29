import { useEffect, useMemo, useRef, useState } from 'react';
import type { Agent, StudioViewProps, SwarmEvent, Task } from '../lib/types';

export type StationId = 'coding_desk' | 'test_bench' | 'verifier_table' | 'waiting_lounge';

export interface AgentSpriteState {
  name: string;
  role: string;
  station: StationId;
  status: string;
  targetX: number;
  targetY: number;
  x: number;
  y: number;
  activeStep: string;
  lastSeq: number | null;
  speechText: string | null;
  speechSeq: number | null;
  isMoving: boolean;
  isAsleep: boolean;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
  text?: string;
}

interface AgentMotionState {
  x: number;
  y: number;
  homeX: number;
  homeY: number;
  targetX: number;
  targetY: number;
  station: StationId;
  facing: 1 | -1;
  walkPhase: number;
  patrolTimer: number;
  dwellTimer: number;
  mode: 'seat' | 'patrol';
  particleTimer: number;
  initialized: boolean;
}

const ACTIVE_AGENT_STATUSES = new Set(['working', 'running', 'claimed', 'verifying', 'repair']);

const STATION_LABELS: Record<StationId, string> = {
  coding_desk: 'CODING DESK',
  test_bench: 'TEST BENCH',
  verifier_table: 'VERIFIER TABLE',
  waiting_lounge: 'WAITING LOUNGE',
};

const STATION_ACCENTS: Record<StationId, string> = {
  coding_desk: '#00e5ff',
  test_bench: '#39ff88',
  verifier_table: '#ffd166',
  waiting_lounge: '#8b5cf6',
};

const TEST_TOOL_RE = /\b(run_command|test|lint|build|typecheck|verify|pytest|vitest|jest)\b/i;

function hashAgent(name: string): number {
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) {
    h ^= name.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function resolveStationForAgent(
  agent: Agent,
  task: Task | null,
  lastEvent: SwarmEvent | null,
): StationId {
  if (agent.role === 'verifier' && !['done', 'failed', 'paused', 'idle'].includes(agent.status)) {
    return 'verifier_table';
  }
  if (task?.status === 'verifying' || task?.status === 'hitl_gate') {
    return 'verifier_table';
  }
  if (
    ['idle', 'waiting', 'paused', 'queued', 'done', 'stalled', 'orphaned', 'failed'].includes(
      agent.status,
    )
  ) {
    return 'waiting_lounge';
  }
  const toolText = `${agent.activity?.label ?? ''} ${String(lastEvent?.data?.tool ?? '')} ${String(lastEvent?.data?.summary ?? '')}`;
  if (
    lastEvent?.type === 'verification_result' ||
    (task?.status === 'running' && TEST_TOOL_RE.test(toolText))
  ) {
    return 'test_bench';
  }
  if (task && ['running', 'repair', 'claimed'].includes(task.status)) {
    return 'coding_desk';
  }
  if (agent.status === 'working' || agent.status === 'running') {
    return 'coding_desk';
  }
  return 'waiting_lounge';
}

// Isometric room coordinate helper: normalized (u, v) in [0..1] -> screen (x, y)
function createIsoProjector(width: number, height: number) {
  const cx = width * 0.5;
  const topY = Math.max(54, height * 0.19);
  const floorH = Math.min(height - topY - 46, width * 0.43);
  const halfW = Math.min(width * 0.45, floorH * 1.18);
  const halfH = halfW * 0.48;
  const originY = topY + halfH * 0.18;

  const iso = (u: number, v: number, z = 0) => ({
    x: cx + (u - v) * halfW,
    y: originY + (u + v) * halfH - z,
  });

  return { iso, cx, topY, originY, halfW, halfH };
}

type IsoFn = (u: number, v: number, z?: number) => { x: number; y: number };

function drawIsoBox(
  ctx: CanvasRenderingContext2D,
  iso: IsoFn,
  u: number,
  v: number,
  du: number,
  dv: number,
  z: number,
  h: number,
  topColor: string,
  leftColor: string,
  rightColor: string,
  strokeColor?: string,
) {
  const t0 = iso(u, v, z + h);
  const t1 = iso(u + du, v, z + h);
  const t2 = iso(u + du, v + dv, z + h);
  const t3 = iso(u, v + dv, z + h);

  const b1 = iso(u + du, v, z);
  const b2 = iso(u + du, v + dv, z);
  const b3 = iso(u, v + dv, z);

  // Left-front face (v + dv)
  ctx.beginPath();
  ctx.moveTo(t3.x, t3.y);
  ctx.lineTo(t2.x, t2.y);
  ctx.lineTo(b2.x, b2.y);
  ctx.lineTo(b3.x, b3.y);
  ctx.closePath();
  ctx.fillStyle = leftColor;
  ctx.fill();
  if (strokeColor) {
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }

  // Right-front face (u + du)
  ctx.beginPath();
  ctx.moveTo(t1.x, t1.y);
  ctx.lineTo(t2.x, t2.y);
  ctx.lineTo(b2.x, b2.y);
  ctx.lineTo(b1.x, b1.y);
  ctx.closePath();
  ctx.fillStyle = rightColor;
  ctx.fill();
  if (strokeColor) {
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }

  // Top face
  ctx.beginPath();
  ctx.moveTo(t0.x, t0.y);
  ctx.lineTo(t1.x, t1.y);
  ctx.lineTo(t2.x, t2.y);
  ctx.lineTo(t3.x, t3.y);
  ctx.closePath();
  ctx.fillStyle = topColor;
  ctx.fill();
  if (strokeColor) {
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }
}

const spriteCache = new Map<string, HTMLCanvasElement>();

function getDaemonSprite(
  role: string,
  driver: string | undefined,
  frame: number,
  scheme: 'light' | 'dark',
): HTMLCanvasElement {
  const key = `${role}:${driver ?? 'default'}:${frame}:${scheme}`;
  const cached = spriteCache.get(key);
  if (cached) return cached;

  const size = 24;
  const off = document.createElement('canvas');
  off.width = size;
  off.height = size;
  const ctx = off.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;

  const bodyColor =
    role === 'coordinator'
      ? '#8b5cf6'
      : driver === 'claude'
        ? '#00e5ff'
        : driver === 'codex'
          ? '#39ff88'
          : driver === 'gemini'
            ? '#a78bfa'
            : driver === 'opencode'
              ? '#ffd166'
              : '#00e5ff';
  const shadeColor =
    role === 'coordinator'
      ? '#6d28d9'
      : driver === 'claude'
        ? '#009eb3'
        : driver === 'codex'
          ? '#1fa858'
          : driver === 'gemini'
            ? '#7c3aed'
            : driver === 'opencode'
              ? '#d4a017'
              : '#009eb3';
  const hornColor = '#ff2a6d';
  const eyeBg = scheme === 'dark' ? '#060912' : '#111827';

  // frame 0..1: idle/typing bob, frame 2..3: walking stride
  const isWalk = frame >= 2;
  const bob = frame % 2 === 1 ? 1 : 0;
  const leftLegY = isWalk ? (frame === 2 ? 16 : 18) : 17 + bob;
  const rightLegY = isWalk ? (frame === 2 ? 18 : 16) : 17 + bob;

  // Outline silhouette (dark rim)
  ctx.fillStyle = '#060912';
  ctx.fillRect(4, 5 + bob, 16, 13);

  // Horns
  ctx.fillStyle = hornColor;
  ctx.fillRect(6, 1 + bob, 3, 5);
  ctx.fillRect(15, 1 + bob, 3, 5);
  ctx.fillStyle = '#ff7aa2';
  ctx.fillRect(6, 1 + bob, 1, 3);
  ctx.fillRect(15, 1 + bob, 1, 3);

  // Head/Body
  ctx.fillStyle = bodyColor;
  ctx.fillRect(5, 6 + bob, 14, 11);
  // Subtle bottom bevel shading
  ctx.fillStyle = shadeColor;
  ctx.fillRect(5, 14 + bob, 14, 3);
  // Highlight edge
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.fillRect(5, 6 + bob, 14, 2);

  // Side ears/arms bobbing
  const armY = frame === 1 ? 10 : 12;
  ctx.fillStyle = shadeColor;
  ctx.fillRect(3, armY, 2, 4);
  ctx.fillRect(19, isWalk ? (frame === 2 ? 11 : 13) : armY, 2, 4);

  // Legs with stride
  ctx.fillStyle = shadeColor;
  ctx.fillRect(7, leftLegY, 3, 4);
  ctx.fillRect(14, rightLegY, 3, 4);

  // Eyes / Visor
  ctx.fillStyle = eyeBg;
  ctx.fillRect(7, 9 + bob, 4, 4);
  ctx.fillRect(13, 9 + bob, 4, 4);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(8, 10 + bob, 1, 1);
  ctx.fillRect(14, 10 + bob, 1, 1);
  ctx.fillStyle = role === 'verifier' ? '#ffd166' : '#00e5ff';
  ctx.fillRect(9, 11 + bob, 2, 1);
  ctx.fillRect(15, 11 + bob, 2, 1);

  if (role === 'verifier') {
    ctx.fillStyle = '#ffd166';
    ctx.fillRect(18, 9 + bob, 4, 4);
    ctx.fillStyle = '#060912';
    ctx.fillRect(19, 10 + bob, 2, 2);
  } else if (role === 'coordinator') {
    ctx.fillStyle = '#ffd166';
    ctx.fillRect(9, 3 + bob, 6, 2);
    ctx.fillRect(11, 2 + bob, 2, 1);
  }

  spriteCache.set(key, off);
  return off;
}

function getStationAnchors(iso: IsoFn): Record<
  StationId,
  {
    center: { x: number; y: number };
    label: { x: number; y: number };
    slots: Array<{ x: number; y: number }>;
    patrols: Array<{ x: number; y: number }>;
  }
> {
  return {
    coding_desk: {
      center: iso(0.27, 0.72),
      label: iso(0.24, 0.91),
      slots: [iso(0.20, 0.68), iso(0.30, 0.76), iso(0.18, 0.80), iso(0.34, 0.64), iso(0.26, 0.84)],
      patrols: [iso(0.10, 0.42), iso(0.16, 0.28), iso(0.45, 0.56), iso(0.38, 0.46)],
    },
    test_bench: {
      center: iso(0.34, 0.26),
      label: iso(0.33, 0.44),
      slots: [iso(0.28, 0.29), iso(0.40, 0.23), iso(0.34, 0.35), iso(0.24, 0.22)],
      patrols: [iso(0.18, 0.14), iso(0.48, 0.24), iso(0.49, 0.48)],
    },
    verifier_table: {
      center: iso(0.73, 0.34),
      label: iso(0.75, 0.51),
      slots: [iso(0.68, 0.36), iso(0.78, 0.29), iso(0.64, 0.26), iso(0.82, 0.38)],
      patrols: [iso(0.62, 0.15), iso(0.55, 0.46), iso(0.86, 0.25)],
    },
    waiting_lounge: {
      center: iso(0.74, 0.76),
      label: iso(0.74, 0.95),
      slots: [iso(0.68, 0.74), iso(0.78, 0.79), iso(0.64, 0.83), iso(0.84, 0.71)],
      patrols: [iso(0.54, 0.62), iso(0.88, 0.56), iso(0.70, 0.60)],
    },
  };
}

function drawRoundedPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: string,
  stroke?: string,
) {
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
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

function drawIsometricBunker(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  scheme: 'light' | 'dark',
  pulsePhase: number,
) {
  const isDark = scheme === 'dark';
  const { iso } = createIsoProjector(width, height);

  // Atmospheric deep space background
  const bgGrad = ctx.createRadialGradient(
    width * 0.5,
    height * 0.45,
    30,
    width * 0.5,
    height * 0.5,
    Math.max(width, height) * 0.72,
  );
  if (isDark) {
    bgGrad.addColorStop(0, '#0f172a');
    bgGrad.addColorStop(0.55, '#070b15');
    bgGrad.addColorStop(1, '#04060d');
  } else {
    bgGrad.addColorStop(0, '#f8fafc');
    bgGrad.addColorStop(1, '#e2e8f0');
  }
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Isometric room corners
  const wallH = Math.max(66, height * 0.19);
  const cTop = iso(0, 0);
  const cRight = iso(1, 0);
  const cBot = iso(1, 1);
  const cLeft = iso(0, 1);

  const cTopUp = iso(0, 0, wallH);
  const cRightUp = iso(1, 0, wallH);
  const cLeftUp = iso(0, 1, wallH);

  // Left back wall (u = 0)
  ctx.beginPath();
  ctx.moveTo(cTop.x, cTop.y);
  ctx.lineTo(cLeft.x, cLeft.y);
  ctx.lineTo(cLeftUp.x, cLeftUp.y);
  ctx.lineTo(cTopUp.x, cTopUp.y);
  ctx.closePath();
  ctx.fillStyle = isDark ? '#0a1020' : '#dce4ef';
  ctx.fill();
  ctx.strokeStyle = isDark ? '#1e2c4a' : '#cbd5e1';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Right back wall (v = 0)
  ctx.beginPath();
  ctx.moveTo(cTop.x, cTop.y);
  ctx.lineTo(cRight.x, cRight.y);
  ctx.lineTo(cRightUp.x, cRightUp.y);
  ctx.lineTo(cTopUp.x, cTopUp.y);
  ctx.closePath();
  ctx.fillStyle = isDark ? '#080d1a' : '#cfd9e8';
  ctx.fill();
  ctx.strokeStyle = isDark ? '#1e2c4a' : '#cbd5e1';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Floor base slab
  drawIsoBox(
    ctx,
    iso,
    0,
    0,
    1,
    1,
    -14,
    14,
    isDark ? '#0b1222' : '#eef2f6',
    isDark ? '#070d1a' : '#cbd5e1',
    isDark ? '#050914' : '#b8c4d4',
    isDark ? '#1b2b4a' : '#94a3b8',
  );

  // Isometric tiled floor grid (10x10)
  const tiles = 10;
  for (let i = 0; i <= tiles; i++) {
    const f = i / tiles;
    const p1 = iso(f, 0);
    const p2 = iso(f, 1);
    const q1 = iso(0, f);
    const q2 = iso(1, f);
    ctx.strokeStyle = isDark
      ? i % 5 === 0
        ? 'rgba(0, 229, 255, 0.22)'
        : 'rgba(0, 229, 255, 0.08)'
      : 'rgba(9, 105, 218, 0.14)';
    ctx.lineWidth = i % 5 === 0 ? 1.2 : 0.8;
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(q1.x, q1.y);
    ctx.lineTo(q2.x, q2.y);
    ctx.stroke();
  }

  // Subtle ambient neon floor glow under edges
  if (isDark) {
    ctx.save();
    ctx.strokeStyle = 'rgba(0, 229, 255, 0.45)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cLeft.x, cLeft.y);
    ctx.lineTo(cBot.x, cBot.y);
    ctx.lineTo(cRight.x, cRight.y);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(139, 92, 246, 0.45)';
    ctx.beginPath();
    ctx.moveTo(cLeftUp.x, cLeftUp.y);
    ctx.lineTo(cTopUp.x, cTopUp.y);
    ctx.lineTo(cRightUp.x, cRightUp.y);
    ctx.stroke();
    ctx.restore();
  }

  // Subtle zone floor pads
  const drawPad = (u: number, v: number, du: number, dv: number, color: string) => {
    const p0 = iso(u, v);
    const p1 = iso(u + du, v);
    const p2 = iso(u + du, v + dv);
    const p3 = iso(u, v + dv);
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.lineTo(p3.x, p3.y);
    ctx.closePath();
    ctx.fillStyle = `${color}${isDark ? '12' : '1a'}`;
    ctx.fill();
    ctx.strokeStyle = `${color}${isDark ? '55' : '66'}`;
    ctx.lineWidth = 1.2;
    ctx.stroke();
  };

  drawPad(0.08, 0.56, 0.36, 0.36, '#00e5ff'); // Coding Desk
  drawPad(0.18, 0.14, 0.32, 0.30, '#39ff88'); // Test Bench
  drawPad(0.56, 0.16, 0.34, 0.32, '#ffd166'); // Verifier Table
  drawPad(0.56, 0.58, 0.36, 0.34, '#8b5cf6'); // Waiting Lounge

  // Glowing floor fiber conduits connecting all 4 stations through central hub
  const hub = iso(0.5, 0.5);
  const paths: Array<{ pts: Array<{ x: number; y: number }>; color: string; offset: number }> = [
    { pts: [iso(0.28, 0.72), iso(0.38, 0.62), hub, iso(0.34, 0.28)], color: '#00e5ff', offset: 0.0 },
    { pts: [hub, iso(0.72, 0.32)], color: '#ffd166', offset: 0.33 },
    { pts: [iso(0.28, 0.72), iso(0.5, 0.72), iso(0.72, 0.72)], color: '#ff2a6d', offset: 0.55 },
    { pts: [iso(0.72, 0.32), iso(0.72, 0.54), iso(0.72, 0.72)], color: '#8b5cf6', offset: 0.78 },
  ];

  paths.forEach(({ pts, color, offset }) => {
    ctx.save();
    ctx.strokeStyle = `${color}40`;
    ctx.lineWidth = 5;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.stroke();

    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.stroke();

    // Animated packet dot traveling along polyline
    const segs = pts.length - 1;
    if (segs > 0) {
      const prog = ((pulsePhase * 0.75 + offset) % 1) * segs;
      const si = Math.min(segs - 1, Math.floor(prog));
      const frac = prog - si;
      const a = pts[si]!;
      const b = pts[si + 1]!;
      const px = a.x + (b.x - a.x) * frac;
      const py = a.y + (b.y - a.y) * frac;
      ctx.fillStyle = `${color}55`;
      ctx.beginPath();
      ctx.arc(px, py, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(px, py, 2.3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  });

  // Central glowing hub junction diamond
  ctx.fillStyle = isDark ? '#0f172a' : '#ffffff';
  ctx.strokeStyle = '#00e5ff';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(hub.x, hub.y - 7);
  ctx.lineTo(hub.x + 12, hub.y);
  ctx.lineTo(hub.x, hub.y + 7);
  ctx.lineTo(hub.x - 12, hub.y);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Isometric server racks along left back wall (u = 0.02)
  const blinkTick = Math.floor(pulsePhase * 5);
  const ledColors = ['#39ff88', '#00e5ff', '#ff2a6d', '#ffd166'];
  for (let i = 0; i < 3; i++) {
    const v = 0.14 + i * 0.14;
    drawIsoBox(
      ctx,
      iso,
      0.015,
      v,
      0.06,
      0.10,
      0,
      46,
      isDark ? '#1a253d' : '#94a3b8',
      isDark ? '#111a2e' : '#64748b',
      isDark ? '#0c1324' : '#475569',
      isDark ? '#28395e' : '#334155',
    );
    // Blinking LED rows on right-facing front face
    for (let row = 0; row < 4; row++) {
      const lp = iso(0.077, v + 0.025 + (row % 2) * 0.04, 10 + row * 9);
      const col = ledColors[(i + row + blinkTick) % ledColors.length]!;
      ctx.fillStyle = (blinkTick + i + row) % 3 === 0 ? '#1b273d' : col;
      ctx.fillRect(Math.round(lp.x - 2), Math.round(lp.y - 2), 4, 3);
    }
  }

  // Retro arcade cabinets along right back wall (v = 0.015)
  const cabAccents = ['#ff2a6d', '#00e5ff', '#8b5cf6'];
  for (let i = 0; i < 3; i++) {
    const u = 0.56 + i * 0.12;
    const accent = cabAccents[i]!;
    drawIsoBox(
      ctx,
      iso,
      u,
      0.015,
      0.09,
      0.065,
      0,
      42,
      isDark ? '#1f1d38' : '#cbd5e1',
      isDark ? '#15152b' : '#94a3b8',
      isDark ? '#0f1022' : '#64748b',
      isDark ? '#2e2b54' : '#475569',
    );
    // Marquee glow bar
    const mq = iso(u + 0.045, 0.082, 34);
    ctx.fillStyle = accent;
    ctx.fillRect(Math.round(mq.x - 8), Math.round(mq.y - 3), 16, 4);
    // Animated CRT screen face
    const sc = iso(u + 0.045, 0.082, 22);
    ctx.fillStyle = isDark ? '#06111c' : '#1e293b';
    ctx.fillRect(Math.round(sc.x - 7), Math.round(sc.y - 5), 14, 10);
    const barW = 4 + ((blinkTick * 3 + i * 5) % 9);
    ctx.fillStyle = accent;
    ctx.fillRect(Math.round(sc.x - 5), Math.round(sc.y - 2), barW, 2);
    ctx.fillStyle = '#39ff88';
    ctx.fillRect(Math.round(sc.x - 5), Math.round(sc.y + 1), Math.max(3, 10 - barW), 2);
  }

  // Right-wall server rack accent
  drawIsoBox(
    ctx,
    iso,
    0.16,
    0.015,
    0.08,
    0.055,
    0,
    40,
    isDark ? '#18243c' : '#94a3b8',
    isDark ? '#0f182c' : '#64748b',
    isDark ? '#0a1120' : '#475569',
    isDark ? '#273a60' : '#334155',
  );
  const topLed = iso(0.20, 0.072, 26);
  ctx.fillStyle = blinkTick % 2 === 0 ? '#39ff88' : '#00e5ff';
  ctx.fillRect(Math.round(topLed.x - 4), Math.round(topLed.y - 2), 8, 3);

  // ── 4 Sculpted Isometric Workstations ──
  // 1) CODING DESK (left)
  drawIsoBox(ctx, iso, 0.14, 0.62, 0.18, 0.09, 0, 14, '#1b2b48', '#101a2e', '#0c1324', '#00e5ff88');
  drawIsoBox(ctx, iso, 0.17, 0.635, 0.055, 0.02, 14, 15, '#1e293b', '#062030', '#041622', '#00e5ff');
  drawIsoBox(ctx, iso, 0.24, 0.635, 0.055, 0.02, 14, 15, '#1e293b', '#062030', '#041622', '#39ff88');
  // Animated code lines on Coding Desk monitors
  const m1 = iso(0.195, 0.658, 22);
  ctx.fillStyle = '#00e5ff';
  ctx.fillRect(Math.round(m1.x - 6), Math.round(m1.y - 2), 4 + (blinkTick % 7), 1.6);
  ctx.fillStyle = '#39ff88';
  ctx.fillRect(Math.round(m1.x - 6), Math.round(m1.y + 1), 3 + ((blinkTick + 3) % 8), 1.6);

  // 2) TEST BENCH (top-center)
  drawIsoBox(ctx, iso, 0.24, 0.20, 0.18, 0.09, 0, 14, '#173028', '#0d1f1a', '#091612', '#39ff8888');
  drawIsoBox(ctx, iso, 0.28, 0.215, 0.09, 0.025, 14, 16, '#134e3a', '#06281e', '#041c15', '#39ff88');
  const tb = iso(0.325, 0.243, 23);
  ctx.fillStyle = '#39ff88';
  ctx.fillRect(Math.round(tb.x - 8), Math.round(tb.y - 1), 16, 1.8);
  ctx.fillStyle = '#00e5ff';
  ctx.fillRect(Math.round(tb.x - 8 + (blinkTick % 10)), Math.round(tb.y - 3), 4, 2);

  // 3) VERIFIER TABLE (right-center)
  drawIsoBox(ctx, iso, 0.62, 0.22, 0.19, 0.09, 0, 14, '#332813', '#221a0b', '#171106', '#ffd16688');
  drawIsoBox(ctx, iso, 0.65, 0.235, 0.06, 0.02, 14, 15, '#29200e', '#1c1509', '#120d05', '#ffd166');
  drawIsoBox(ctx, iso, 0.725, 0.235, 0.06, 0.02, 14, 15, '#29200e', '#1c1509', '#120d05', '#ff2a6d');
  const vt = iso(0.68, 0.258, 22);
  ctx.fillStyle = '#ffd166';
  ctx.fillRect(Math.round(vt.x - 5), Math.round(vt.y - 2), 10, 2);

  // 4) WAITING LOUNGE (bottom-right) — sofa + coffee table + glowing mug
  drawIsoBox(ctx, iso, 0.64, 0.66, 0.18, 0.075, 0, 9, '#4c2d8a', '#351f63', '#261547', '#8b5cf6aa');
  drawIsoBox(ctx, iso, 0.64, 0.64, 0.18, 0.025, 0, 18, '#5b38a3', '#3b246d', '#2b1852', '#a78bfa88');
  drawIsoBox(ctx, iso, 0.68, 0.79, 0.10, 0.06, 0, 7, '#1d273e', '#111827', '#0b101d', '#8b5cf677');
  const mug = iso(0.73, 0.82, 8);
  ctx.fillStyle = '#ffd166';
  ctx.fillRect(Math.round(mug.x - 2), Math.round(mug.y - 3), 4, 4);

  // Crisp pill labels for all 4 stations
  const anchors = getStationAnchors(iso);
  ctx.font = 'bold 10px Cascadia Mono, Menlo, Consolas, monospace';
  (Object.keys(anchors) as StationId[]).forEach((sid) => {
    const label = STATION_LABELS[sid];
    const accent = STATION_ACCENTS[sid];
    const lp = anchors[sid].label;
    const tw = ctx.measureText(label).width;
    const pw = tw + 14;
    const ph = 16;
    drawRoundedPill(
      ctx,
      Math.round(lp.x - pw / 2),
      Math.round(lp.y - ph / 2),
      pw,
      ph,
      4,
      isDark ? 'rgba(6, 9, 18, 0.88)' : 'rgba(255, 255, 255, 0.92)',
      `${accent}99`,
    );
    ctx.fillStyle = accent;
    ctx.textAlign = 'center';
    ctx.fillText(label, lp.x, lp.y + 3.5);
  });
  ctx.textAlign = 'left';
}

function drawAgentEntities(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: { agents: Agent[]; tasks: Task[]; events: SwarmEvent[]; seq: number | null },
  scheme: 'light' | 'dark',
  pulsePhase: number,
  motionMap?: Map<string, AgentMotionState>,
  selectedAgentName?: string | null,
  particles?: Particle[],
): AgentSpriteState[] {
  const isDark = scheme === 'dark';
  const { iso } = createIsoProjector(width, height);
  const anchors = getStationAnchors(iso);
  const taskMap = new Map(state.tasks.map((t) => [t.id, t]));
  const lastEventByActor = new Map<string, SwarmEvent>();
  for (const ev of state.events) {
    if (state.seq !== null && ev.seq > state.seq) break;
    lastEventByActor.set(ev.actor, ev);
  }

  const perStationCount: Record<StationId, number> = {
    coding_desk: 0,
    test_bench: 0,
    verifier_table: 0,
    waiting_lounge: 0,
  };

  // Compute target seat per agent
  const resolved = state.agents.map((agent) => {
    const task = agent.current_task_id ? taskMap.get(agent.current_task_id) ?? null : null;
    const lastEv = lastEventByActor.get(agent.name) ?? null;
    const station = resolveStationForAgent(agent, task, lastEv);
    const slot = perStationCount[station];
    perStationCount[station] += 1;
    const anchor = anchors[station];
    const baseSlot = anchor.slots[slot % anchor.slots.length]!;
    const overflowRow = Math.floor(slot / anchor.slots.length);
    const homeX = Math.round(baseSlot.x + (overflowRow % 2 === 1 ? 18 : 0));
    const homeY = Math.round(baseSlot.y + overflowRow * 24);
    return { agent, task, lastEv, station, homeX, homeY };
  });

  // Sort by Y for correct isometric painter's depth order
  const ordered = resolved
    .map((item) => {
      const m = motionMap?.get(item.agent.name);
      const drawY = m?.initialized ? m.y : item.homeY;
      return { ...item, drawY };
    })
    .sort((a, b) => a.drawY - b.drawY);

  const sprites: AgentSpriteState[] = [];

  for (const { agent, task, lastEv, station, homeX, homeY } of ordered) {
    const motion = motionMap?.get(agent.name);
    const x = Math.round(motion?.initialized ? motion.x : homeX);
    const y = Math.round(motion?.initialized ? motion.y : homeY);
    const targetX = Math.round(motion?.initialized ? motion.targetX : homeX);
    const targetY = Math.round(motion?.initialized ? motion.targetY : homeY);
    const dx = targetX - x;
    const dy = targetY - y;
    const isMoving = Math.hypot(dx, dy) > 2;
    const isActive = ACTIVE_AGENT_STATUSES.has(agent.status);
    const isAsleep = ['paused', 'done'].includes(agent.status);
    const isSelected = selectedAgentName === agent.name;
    const accent = STATION_ACCENTS[station];

    // Ground contact shadow + selection ring
    if (isSelected) {
      ctx.save();
      ctx.strokeStyle = '#00e5ff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(x, y + 3, 21, 9, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = isDark ? 'rgba(0, 0, 0, 0.55)' : 'rgba(15, 23, 42, 0.22)';
    ctx.beginPath();
    ctx.ellipse(x, y + 2, 13, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Pick sprite frame: walk stride when moving, typing bob when working
    let frame = 0;
    if (isMoving && motion) {
      frame = Math.floor(motion.walkPhase) % 2 === 0 ? 2 : 3;
    } else if (isActive && pulsePhase > 0) {
      const h = hashAgent(agent.name) % 4;
      frame = Math.floor(pulsePhase * 4.5 + h) % 2;
    }

    const spriteCanvas = getDaemonSprite(agent.role, agent.handle?.driver ?? undefined, frame, scheme);
    const drawW = 36;
    const drawH = 36;
    const drawX = x - drawW / 2;
    const drawY = y - drawH + 6;

    ctx.save();
    if (motion && motion.facing === -1) {
      ctx.translate(x, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(spriteCanvas, -drawW / 2, drawY, drawW, drawH);
    } else {
      ctx.drawImage(spriteCanvas, drawX, drawY, drawW, drawH);
    }
    ctx.restore();

    // Status symbol above head
    if (isAsleep) {
      const zOff = Math.sin(pulsePhase * 3 + hashAgent(agent.name)) * 2;
      ctx.fillStyle = '#a78bfa';
      ctx.font = 'bold 10px Cascadia Mono, monospace';
      ctx.fillText('zZ', x + 12, drawY + 5 + zOff);
    } else if (agent.status === 'stalled' || agent.status === 'orphaned') {
      ctx.fillStyle = '#ff2a6d';
      ctx.font = 'bold 13px Cascadia Mono, monospace';
      ctx.fillText('!', x + 14, drawY + 6);
    }

    // Crisp untruncated pill label beneath sprite
    ctx.font = 'bold 10px Cascadia Mono, Menlo, Consolas, monospace';
    const labelText = agent.name;
    const lw = ctx.measureText(labelText).width;
    const pw = lw + 18;
    const ph = 15;
    const px = Math.round(x - pw / 2);
    const py = Math.round(y + 7);
    drawRoundedPill(
      ctx,
      px,
      py,
      pw,
      ph,
      4,
      isDark ? 'rgba(6, 9, 18, 0.92)' : 'rgba(255, 255, 255, 0.94)',
      isSelected ? '#00e5ff' : `${accent}88`,
    );
    ctx.fillStyle = isActive ? '#39ff88' : isAsleep ? '#8b949e' : accent;
    ctx.beginPath();
    ctx.arc(px + 7, py + ph / 2, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = isDark ? '#e6edf3' : '#0f172a';
    ctx.fillText(labelText, px + 13, py + 11);

    // Speech / Activity bubble
    let speechText: string | null = null;
    let speechSeq: number | null = null;
    if (lastEv && (lastEv.type === 'board_post' || lastEv.type === 'stall_alert')) {
      const raw =
        typeof lastEv.data?.text === 'string'
          ? lastEv.data.text
          : typeof lastEv.data?.reason === 'string'
            ? lastEv.data.reason
            : lastEv.type;
      speechText = raw.slice(0, 26);
      speechSeq = lastEv.seq;
    } else if (isActive && (agent.activity?.label || task?.title)) {
      speechText = (agent.activity?.label || task?.title || '').slice(0, 24);
      speechSeq = agent.last_seq ?? lastEv?.seq ?? null;
    }

    if (speechText) {
      ctx.font = '10px Cascadia Mono, Menlo, Consolas, monospace';
      const display = speechSeq && lastEv?.type === 'board_post' ? `#${speechSeq} ${speechText}` : speechText;
      const bw = Math.min(184, Math.max(60, ctx.measureText(display).width + 14));
      const bx = Math.round(Math.max(6, Math.min(width - bw - 6, x - bw / 2)));
      const by = Math.round(Math.max(6, drawY - 19));
      drawRoundedPill(
        ctx,
        bx,
        by,
        bw,
        17,
        4,
        isDark ? 'rgba(11, 16, 30, 0.92)' : 'rgba(255, 255, 255, 0.96)',
        `${accent}cc`,
      );
      ctx.fillStyle = isDark ? '#e6edf3' : '#0f172a';
      ctx.textAlign = 'center';
      ctx.fillText(display.slice(0, 28), bx + bw / 2, by + 11.5);
      ctx.textAlign = 'left';
    }

    sprites.push({
      name: agent.name,
      role: agent.role,
      station,
      status: agent.status,
      targetX,
      targetY,
      x: drawX,
      y: drawY,
      activeStep: agent.activity?.label ?? agent.status,
      lastSeq: agent.last_seq ?? lastEv?.seq ?? null,
      speechText,
      speechSeq,
      isMoving,
      isAsleep,
    });
  }

  // Rising code sparks, footstep puffs, & ambient particles
  if (particles && particles.length > 0) {
    for (const p of particles) {
      const alpha = Math.max(0, Math.min(1, p.life / p.maxLife));
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
    }
    ctx.globalAlpha = 1;
  }

  return sprites;
}

export function renderLivingWorkspaceFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: { agents: Agent[]; tasks: Task[]; events: SwarmEvent[]; seq: number | null },
  scheme: 'light' | 'dark',
  pulsePhase = 0,
): AgentSpriteState[] {
  ctx.imageSmoothingEnabled = false;
  drawIsometricBunker(ctx, width, height, scheme, pulsePhase);
  return drawAgentEntities(ctx, width, height, state, scheme, pulsePhase);
}

export function LivingWorkspace({
  snapshot,
  activeAgents,
  activeTasks,
  activeEvents,
  isReplayMode,
  scheme,
  onSelectInspector,
  onJumpToSeq,
  onRegisterCaptureHandle,
}: StudioViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const spritesRef = useRef<AgentSpriteState[]>([]);
  const motionRef = useRef<Map<string, AgentMotionState>>(new Map());
  const particlesRef = useRef<Particle[]>([]);
  const phaseStartRef = useRef<number>(performance.now());
  const [size, setSize] = useState({ width: 760, height: 460 });
  const [hovered, setHovered] = useState<AgentSpriteState | null>(null);

  const selectedAgentName =
    snapshot.inspectorTarget?.kind === 'agent' ? snapshot.inspectorTarget.id : null;

  const stateRef = useRef({
    activeAgents,
    activeTasks,
    activeEvents,
    scheme,
    selectedAgentName,
  });
  stateRef.current = {
    activeAgents,
    activeTasks,
    activeEvents,
    scheme,
    selectedAgentName,
  };

  const hasActiveAgents = useMemo(
    () => activeAgents.some((a) => ACTIVE_AGENT_STATUSES.has(a.status)),
    [activeAgents],
  );

  // Register deterministic offscreen frame capture handle for GIF89a export
  useEffect(() => {
    if (!onRegisterCaptureHandle) return;
    onRegisterCaptureHandle({
      renderAtSeq(seq, targetCanvas, w = 640, h = 360) {
        const c = targetCanvas ?? canvasRef.current;
        if (!c) return;
        const ctx = c.getContext('2d');
        if (!ctx) return;
        renderLivingWorkspaceFrame(
          ctx,
          w,
          h,
          { agents: activeAgents, tasks: activeTasks, events: activeEvents, seq },
          scheme,
          0,
        );
      },
    });
    return () => onRegisterCaptureHandle(null);
  }, [onRegisterCaptureHandle, activeAgents, activeTasks, activeEvents, scheme]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 0) {
        const w = Math.floor(rect.width);
        const h = w < 480 ? 380 : 460;
        setSize((prev) => (Math.abs(prev.width - w) < 2 && prev.height === h ? prev : { width: w, height: h }));
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const targetW = Math.floor(size.width * dpr);
    const targetH = Math.floor(size.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const { iso } = createIsoProjector(size.width, size.height);
    const anchors = getStationAnchors(iso);
    const clampX = (val: number) => Math.max(24, Math.min(size.width - 24, val));
    const clampY = (val: number) => Math.max(32, Math.min(size.height - 24, val));

    const syncMotion = () => {
      const { activeAgents: agents, activeTasks: tasks, activeEvents: events } = stateRef.current;
      const taskMap = new Map(tasks.map((t) => [t.id, t]));
      const lastEvMap = new Map<string, SwarmEvent>();
      for (const ev of events) lastEvMap.set(ev.actor, ev);

      const perStation: Record<StationId, number> = {
        coding_desk: 0,
        test_bench: 0,
        verifier_table: 0,
        waiting_lounge: 0,
      };
      const seen = new Set<string>();
      for (const agent of agents) {
        seen.add(agent.name);
        const task = agent.current_task_id ? taskMap.get(agent.current_task_id) ?? null : null;
        const lastEv = lastEvMap.get(agent.name) ?? null;
        const station = resolveStationForAgent(agent, task, lastEv);
        const slot = perStation[station];
        perStation[station] += 1;
        const base = anchors[station].slots[slot % anchors[station].slots.length]!;
        const row = Math.floor(slot / anchors[station].slots.length);
        const hx = clampX(base.x + (row % 2 === 1 ? 18 : 0));
        const hy = clampY(base.y + row * 24);

        let m = motionRef.current.get(agent.name);
        if (!m) {
          const h = hashAgent(agent.name);
          m = {
            x: hx,
            y: hy,
            homeX: hx,
            homeY: hy,
            targetX: hx,
            targetY: hy,
            station,
            facing: 1,
            walkPhase: 0,
            patrolTimer: 2.2 + (h % 5) * 0.9,
            dwellTimer: 0,
            mode: 'seat',
            particleTimer: 0.3 + (h % 4) * 0.15,
            initialized: true,
          };
          motionRef.current.set(agent.name, m);
        } else {
          const stationChanged = m.station !== station;
          m.station = station;
          m.homeX = hx;
          m.homeY = hy;
          m.x = clampX(m.x);
          m.y = clampY(m.y);
          if (stationChanged || m.mode === 'seat') {
            m.targetX = hx;
            m.targetY = hy;
            m.mode = 'seat';
          } else {
            m.targetX = clampX(m.targetX);
            m.targetY = clampY(m.targetY);
          }
        }
      }
      for (const name of motionRef.current.keys()) {
        if (!seen.has(name)) motionRef.current.delete(name);
      }
    };

    const drawFrame = (phase: number) => {
      const s = stateRef.current;
      ctx.imageSmoothingEnabled = false;
      drawIsometricBunker(ctx, size.width, size.height, s.scheme, phase);
      spritesRef.current = drawAgentEntities(
        ctx,
        size.width,
        size.height,
        { agents: s.activeAgents, tasks: s.activeTasks, events: s.activeEvents, seq: null },
        s.scheme,
        phase,
        motionRef.current,
        s.selectedAgentName,
        particlesRef.current,
      );
    };

    syncMotion();
    drawFrame((performance.now() - phaseStartRef.current) / 2200);

    // Pause animation only on reduced-motion or replay mode
    if (reducedMotion || isReplayMode) {
      return;
    }

    let rafId = 0;
    let prevTime = performance.now();

    const tick = (now: number) => {
      if (document.hidden) {
        rafId = 0;
        return;
      }
      const dt = Math.min(0.05, Math.max(0.001, (now - prevTime) / 1000));
      prevTime = now;

      syncMotion();
      const { activeAgents: agents } = stateRef.current;

      // Update agent movement, patrols, and particles
      for (const agent of agents) {
        const m = motionRef.current.get(agent.name);
        if (!m) continue;
        const isActive = ACTIVE_AGENT_STATUSES.has(agent.status);
        const speed = isActive ? 78 : 48;
        const dx = m.targetX - m.x;
        const dy = m.targetY - m.y;
        const dist = Math.hypot(dx, dy);

        if (dist > 2) {
          const step = Math.min(dist, speed * dt);
          m.x = clampX(m.x + (dx / dist) * step);
          m.y = clampY(m.y + (dy / dist) * step);
          if (Math.abs(dx) > 1.5) m.facing = dx >= 0 ? 1 : -1;
          m.walkPhase += dt * (isActive ? 9 : 6);

          // Tiny footstep puff
          m.particleTimer -= dt;
          if (m.particleTimer <= 0) {
            m.particleTimer = 0.22;
            particlesRef.current.push({
              x: m.x + (Math.random() - 0.5) * 6,
              y: m.y + 1,
              vx: (Math.random() - 0.5) * 8,
              vy: -6 - Math.random() * 6,
              life: 0.45,
              maxLife: 0.45,
              color: STATION_ACCENTS[m.station],
              size: 2,
            });
          }
        } else {
          m.x = m.targetX;
          m.y = m.targetY;

          // Emit rising code sparks when actively working at desk
          if (isActive && m.mode === 'seat') {
            m.particleTimer -= dt;
            if (m.particleTimer <= 0) {
              m.particleTimer = 0.35 + Math.random() * 0.45;
              particlesRef.current.push({
                x: m.x + (Math.random() - 0.5) * 16,
                y: m.y - 24,
                vx: (Math.random() - 0.5) * 10,
                vy: -16 - Math.random() * 14,
                life: 0.85,
                maxLife: 0.85,
                color: STATION_ACCENTS[m.station],
                size: 3,
              });
            }
          }

          // Micro-patrol state machine so agents visibly walk the bunker!
          if (m.mode === 'seat') {
            m.patrolTimer -= dt;
            if (m.patrolTimer <= 0) {
              const pts = anchors[m.station].patrols;
              const pick = pts[Math.floor(Math.random() * pts.length)]!;
              m.targetX = clampX(pick.x);
              m.targetY = clampY(pick.y);
              m.mode = 'patrol';
              m.dwellTimer = isActive ? 1.3 + Math.random() * 1.1 : 2.5 + Math.random() * 1.8;
            }
          } else {
            m.dwellTimer -= dt;
            if (m.dwellTimer <= 0) {
              m.targetX = m.homeX;
              m.targetY = m.homeY;
              m.mode = 'seat';
              m.patrolTimer = isActive ? 4.2 + Math.random() * 3.0 : 6.5 + Math.random() * 4.0;
            }
          }
        }
      }

      // Advance particles
      const nextParticles: Particle[] = [];
      for (const p of particlesRef.current) {
        p.life -= dt;
        if (p.life > 0) {
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          nextParticles.push(p);
        }
      }
      particlesRef.current = nextParticles.slice(-60);

      drawFrame((now - phaseStartRef.current) / 2200);
      rafId = requestAnimationFrame(tick);
    };

    const onVisibilityChange = () => {
      if (!document.hidden && rafId === 0) {
        prevTime = performance.now();
        rafId = requestAnimationFrame(tick);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    if (!document.hidden) {
      rafId = requestAnimationFrame(tick);
    }

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (rafId !== 0) cancelAnimationFrame(rafId);
    };
  }, [size.width, size.height, isReplayMode]);

  const hitTest = (clientX: number, clientY: number): AgentSpriteState | null => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    return (
      spritesRef.current.find(
        (s) => x >= s.x - 10 && x <= s.x + 46 && y >= s.y - 10 && y <= s.y + 52,
      ) ?? null
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="sw-header-row">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <strong style={{ letterSpacing: '0.04em' }}>LINUX OPS ARCADE BUNKER</strong>
          <span className="sw-pill">{activeAgents.length} agents</span>
        </div>
        <span className={`sw-pill ${hasActiveAgents ? 'sw-pill-success' : ''}`}>
          <span
            className={`sw-dot ${hasActiveAgents ? 'sw-dot-success sw-dot-pulse' : ''}`}
          />
          {hasActiveAgents ? 'Active Telemetry' : 'Standby'}
        </span>
      </div>

      <div className="sw-bunker-layout">
        {/* Sleek Left Fleet Roster Rail */}
        <aside className="sw-fleet-rail" aria-label="Fleet Roster">
          <div className="sw-fleet-rail-title">FLEET ({activeAgents.length})</div>
          {activeAgents.length === 0 ? (
            <div style={{ color: 'var(--sw-muted-fg)', fontSize: 11, padding: 8 }}>
              No active daemons yet.
            </div>
          ) : (
            activeAgents.map((agent) => {
              const task = agent.current_task_id
                ? activeTasks.find((t) => t.id === agent.current_task_id) ?? null
                : null;
              const station = resolveStationForAgent(agent, task, null);
              const isActive = ACTIVE_AGENT_STATUSES.has(agent.status);
              const isSel = selectedAgentName === agent.name;
              const accent = STATION_ACCENTS[station];
              const driver = agent.handle?.driver ?? agent.handle?.adapter ?? 'cli';
              return (
                <button
                  key={agent.name}
                  className={`sw-fleet-item ${isSel ? 'is-selected' : ''}`}
                  style={{ borderLeftColor: accent }}
                  aria-label={`Inspect ${agent.name} (${agent.status})`}
                  onClick={() =>
                    onSelectInspector({
                      kind: 'agent',
                      id: agent.name,
                      highlightSeq: agent.last_seq ?? undefined,
                    })
                  }
                >
                  <div className="sw-header-row" style={{ width: '100%' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <span
                        className={`sw-dot ${isActive ? 'sw-dot-success sw-dot-pulse' : ''}`}
                        style={!isActive ? { background: accent } : undefined}
                      />
                      <strong style={{ fontSize: 12 }}>{agent.name}</strong>
                    </span>
                    <span className="sw-pill" style={{ fontSize: 9, padding: '1px 5px' }}>
                      {driver}
                    </span>
                  </div>
                  <div
                    style={{
                      fontSize: 11,
                      color: 'var(--sw-muted-fg)',
                      textAlign: 'left',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      width: '100%',
                    }}
                  >
                    {agent.activity?.label ?? agent.status}
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      width: '100%',
                      fontSize: 10,
                      color: accent,
                    }}
                  >
                    <span>{STATION_LABELS[station]}</span>
                    {agent.last_seq ? <span>#{agent.last_seq}</span> : null}
                  </div>
                </button>
              );
            })
          )}
        </aside>

        {/* Isometric Canvas Stage */}
        <div ref={containerRef} className="sw-bunker-canvas-wrap">
          <canvas
            ref={canvasRef}
            style={{
              display: 'block',
              width: size.width,
              height: size.height,
              borderRadius: 4,
              cursor: hovered ? 'pointer' : 'default',
            }}
            onPointerMove={(e) => {
              const hit = hitTest(e.clientX, e.clientY);
              setHovered((prev) => (prev?.name === hit?.name ? prev : hit));
            }}
            onPointerLeave={() => setHovered(null)}
            onClick={(e) => {
              const hit = hitTest(e.clientX, e.clientY);
              if (hit) {
                onSelectInspector({
                  kind: 'agent',
                  id: hit.name,
                  highlightSeq: hit.lastSeq ?? undefined,
                });
              }
            }}
          />
          {hovered && (
            <div
              className="sw-card"
              style={{
                position: 'absolute',
                left: Math.min(hovered.x + 42, Math.max(8, size.width - 220)),
                top: Math.max(8, hovered.y - 10),
                padding: '7px 10px',
                pointerEvents: 'none',
                fontSize: 11,
                zIndex: 10,
                borderColor: STATION_ACCENTS[hovered.station],
                boxShadow: '0 8px 24px rgba(0,0,0,0.55)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <strong>{hovered.name}</strong>
                <span className="sw-pill" style={{ fontSize: 9 }}>
                  {hovered.role}
                </span>
              </div>
              <div style={{ color: STATION_ACCENTS[hovered.station], fontSize: 10 }}>
                {STATION_LABELS[hovered.station]}
              </div>
              <div style={{ marginTop: 2 }}>{hovered.activeStep}</div>
              {hovered.speechSeq && (
                <button
                  className="sw-seq-pill"
                  style={{ marginTop: 4 }}
                  onClick={() => onJumpToSeq(hovered.speechSeq!)}
                >
                  #{hovered.speechSeq}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
