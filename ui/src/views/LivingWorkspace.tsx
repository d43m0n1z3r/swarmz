import { useEffect, useMemo, useRef, useState } from 'react';
import type { Agent, StudioViewProps, SwarmEvent, Task } from '../lib/types';
import {
  createBunkerContext,
  getBunkerTheme,
  LOGICAL_H,
  LOGICAL_W,
  positiveMod,
  type BunkerDrawContext,
} from './bunker/bunker-iso';
import { drawBunkerFloorAndWalls } from './bunker/bunker-room';
import { drawBunkerWallProps } from './bunker/bunker-props';
import {
  drawStationLabels,
  drawWorkstation,
  STATION_DEFINITIONS,
  type DaemonPose,
  type StationId,
} from './bunker/bunker-furniture';
import {
  drawNameBadge,
  drawSpeechBubble,
  getDaemonPoseSprite,
  pickDaemonPalette,
  SPRITE_H,
  SPRITE_W,
} from './bunker/bunker-sprites';

export type { StationId } from './bunker/bunker-furniture';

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
  u: number;
  v: number;
  z: number;
  vu: number;
  vv: number;
  vz: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

interface AgentMotionState {
  u: number;
  v: number;
  homeU: number;
  homeV: number;
  targetU: number;
  targetV: number;
  station: StationId;
  pose: DaemonPose;
  facing: 1 | -1;
  walkPhase: number;
  patrolTimer: number;
  dwellTimer: number;
  mode: 'seat' | 'patrol';
  particleTimer: number;
  initialized: boolean;
}

interface LogicalHitBox {
  sprite: AgentSpriteState;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface FitTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
}

const ACTIVE_AGENT_STATUSES = new Set(['working', 'running', 'claimed', 'verifying', 'repair']);
const TEST_TOOL_RE = /\b(run_command|test|lint|build|typecheck|verify|pytest|vitest|jest)\b/i;

const STATION_IDS: readonly StationId[] = [
  'coding_desk',
  'test_bench',
  'verifier_table',
  'waiting_lounge',
];

let sharedLogicalCanvas: HTMLCanvasElement | null = null;

function getLogicalCanvas(): HTMLCanvasElement {
  if (!sharedLogicalCanvas) {
    sharedLogicalCanvas = document.createElement('canvas');
  }
  if (sharedLogicalCanvas.width !== LOGICAL_W) sharedLogicalCanvas.width = LOGICAL_W;
  if (sharedLogicalCanvas.height !== LOGICAL_H) sharedLogicalCanvas.height = LOGICAL_H;
  return sharedLogicalCanvas;
}

function getFitTransform(width: number, height: number): FitTransform {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const scale = Math.min(safeW / LOGICAL_W, safeH / LOGICAL_H);
  const drawW = LOGICAL_W * scale;
  const drawH = LOGICAL_H * scale;
  return {
    scale,
    offsetX: Math.round((safeW - drawW) / 2),
    offsetY: Math.round((safeH - drawH) / 2),
  };
}

function hashAgent(name: string): number {
  let h = 2166136261;
  for (let i = 0; i < name.length; i += 1) {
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

function resolveSlotForStation(
  station: StationId,
  slotIndex: number,
): { u: number; v: number; pose: DaemonPose; facing: 1 | -1 } {
  const def = STATION_DEFINITIONS[station];
  const base = def.slots[slotIndex % def.slots.length]!;
  const overflowRow = Math.floor(slotIndex / def.slots.length);
  if (overflowRow === 0) return base;
  return {
    u: Math.max(0.14, Math.min(0.88, base.u + (overflowRow % 2 === 1 ? 0.055 : -0.04))),
    v: Math.max(0.18, Math.min(0.90, base.v + overflowRow * 0.055)),
    pose: 'walk',
    facing: base.facing,
  };
}

function extractSpeech(
  agent: Agent,
  task: Task | null,
  lastEv: SwarmEvent | null,
  isActive: boolean,
): { speechText: string | null; speechSeq: number | null } {
  if (lastEv && (lastEv.type === 'board_post' || lastEv.type === 'stall_alert')) {
    const raw =
      typeof lastEv.data?.text === 'string'
        ? lastEv.data.text
        : typeof lastEv.data?.reason === 'string'
          ? lastEv.data.reason
          : lastEv.type;
    return { speechText: raw.slice(0, 28), speechSeq: lastEv.seq };
  }
  if (isActive && (agent.activity?.label || task?.title)) {
    return {
      speechText: (agent.activity?.label || task?.title || '').slice(0, 26),
      speechSeq: agent.last_seq ?? lastEv?.seq ?? null,
    };
  }
  return { speechText: null, speechSeq: null };
}

interface ResolvedDaemon {
  agent: Agent;
  task: Task | null;
  lastEv: SwarmEvent | null;
  station: StationId;
  u: number;
  v: number;
  targetU: number;
  targetV: number;
  pose: DaemonPose;
  facing: 1 | -1;
  isMoving: boolean;
  isActive: boolean;
  isAsleep: boolean;
  isSelected: boolean;
  seatedAtStation: boolean;
  walkPhase: number;
  logicalX: number;
  logicalY: number;
  drawX: number;
  drawY: number;
  speechText: string | null;
  speechSeq: number | null;
}

function composeBunkerFrame(
  displayCtx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: { agents: Agent[]; tasks: Task[]; events: SwarmEvent[]; seq: number | null },
  scheme: 'light' | 'dark',
  pulsePhase: number,
  motionMap?: Map<string, AgentMotionState>,
  selectedAgentName?: string | null,
  particles?: Particle[],
  hoveredAgentName?: string | null,
): { sprites: AgentSpriteState[]; hits: LogicalHitBox[]; transform: FitTransform } {
  const safePhase = Math.max(0, pulsePhase);
  const theme = getBunkerTheme(scheme);
  const transform = getFitTransform(width, height);
  const { scale, offsetX, offsetY } = transform;

  // Render pixel-art bunker into offscreen 440×256 logical buffer
  const offCanvas = getLogicalCanvas();
  const offCtx = offCanvas.getContext('2d');
  if (!offCtx) {
    return { sprites: [], hits: [], transform };
  }
  offCtx.setTransform(1, 0, 0, 1, 0, 0);
  offCtx.clearRect(0, 0, LOGICAL_W, LOGICAL_H);
  offCtx.imageSmoothingEnabled = false;

  const bctx: BunkerDrawContext = createBunkerContext(offCtx, scheme, safePhase);

  // Layer 1: Architectural room shell, beveled floor tiles, fiber conduits & junction cubes
  drawBunkerFloorAndWalls(bctx);

  // Layer 2: Arcade cabinets & server racks along both back walls
  drawBunkerWallProps(bctx);

  // Resolve agents to stations, slots, and current logical coordinates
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

  const resolved: ResolvedDaemon[] = state.agents.map((agent) => {
    const task = agent.current_task_id ? taskMap.get(agent.current_task_id) ?? null : null;
    const lastEv = lastEventByActor.get(agent.name) ?? null;
    const station = resolveStationForAgent(agent, task, lastEv);
    const slotIdx = perStationCount[station];
    perStationCount[station] += 1;
    const slot = resolveSlotForStation(station, slotIdx);

    const motion = motionMap?.get(agent.name);
    const u = motion?.initialized ? motion.u : slot.u;
    const v = motion?.initialized ? motion.v : slot.v;
    const targetU = motion?.initialized ? motion.targetU : slot.u;
    const targetV = motion?.initialized ? motion.targetV : slot.v;
    const pose = motion?.initialized ? motion.pose : slot.pose;
    const facing = motion?.initialized ? motion.facing : slot.facing;

    const pt = bctx.iso(u, v, 0);
    const tgtPt = bctx.iso(targetU, targetV, 0);
    const isMoving = Math.hypot(tgtPt.x - pt.x, tgtPt.y - pt.y) > 1.5;
    const isActive = ACTIVE_AGENT_STATUSES.has(agent.status);
    const isAsleep = ['paused', 'done'].includes(agent.status);
    const isSelected = selectedAgentName === agent.name;
    const distFromHome = Math.hypot(u - slot.u, v - slot.v);
    const seatedAtStation =
      pose !== 'walk' && !isMoving && distFromHome < 0.03 && (motion?.mode ?? 'seat') === 'seat';

    // Couch daemon sits right ON the tufted sofa cushion (shifted slightly up so stubby legs dangle)
    const seatLift = pose === 'couch_front' && seatedAtStation ? 3 : 0;
    const logicalX = Math.round(pt.x);
    const logicalY = Math.round(pt.y - seatLift);
    const drawX = Math.round(logicalX - SPRITE_W / 2);
    const drawY = Math.round(logicalY - (SPRITE_H - 2));

    const { speechText, speechSeq } = extractSpeech(agent, task, lastEv, isActive);

    return {
      agent,
      task,
      lastEv,
      station,
      u,
      v,
      targetU,
      targetV,
      pose,
      facing,
      isMoving,
      isActive,
      isAsleep,
      isSelected,
      seatedAtStation,
      walkPhase: motion?.walkPhase ?? 0,
      logicalX,
      logicalY,
      drawX,
      drawY,
      speechText,
      speechSeq,
    };
  });

  const drawDaemon = (d: ResolvedDaemon) => {
    const h = hashAgent(d.agent.name);
    const activePose: DaemonPose = d.isMoving ? 'walk' : d.pose;
    const driver =
      d.agent.handle?.driver ??
      (d.agent as { driver?: string }).driver ??
      undefined;
    const palette = pickDaemonPalette(d.agent.role, driver, d.agent.name);

    let frame = 0;
    if (d.isMoving) {
      frame = Math.floor(d.walkPhase) % 4;
    } else if (activePose === 'couch_front') {
      const blinkCycle = positiveMod(safePhase * 0.55 + (h % 17) * 0.19, 1);
      if (blinkCycle > 0.94) {
        frame = 2;
      } else {
        frame = Math.floor(safePhase * 1.6 + (h % 5)) % 2;
      }
    } else if (activePose === 'typing_back') {
      frame = d.isActive ? Math.floor(safePhase * 6 + h) % 2 : 0;
    } else if (activePose === 'verifying_back') {
      frame = d.isActive ? Math.floor(safePhase * 4.2 + h) % 2 : 0;
    } else {
      frame = Math.floor(safePhase * 2 + h) % 2;
    }

    const spriteCanvas = getDaemonPoseSprite(palette, activePose, frame);
    const accent = STATION_DEFINITIONS[d.station].accent;

    // Soft dark oval ground shadow (slightly smaller/higher for couch cushion contact)
    const isDark = scheme === 'dark';
    if (d.isSelected) {
      offCtx.save();
      offCtx.strokeStyle = accent;
      offCtx.lineWidth = 1;
      offCtx.beginPath();
      offCtx.ellipse(d.logicalX, d.logicalY + (activePose === 'couch_front' && d.seatedAtStation ? 2 : 0), 10, 4, 0, 0, Math.PI * 2);
      offCtx.stroke();
      offCtx.restore();
    }

    offCtx.fillStyle = isDark ? 'rgba(5, 8, 16, 0.58)' : 'rgba(15, 23, 42, 0.22)';
    offCtx.beginPath();
    if (activePose === 'couch_front' && d.seatedAtStation) {
      offCtx.ellipse(d.logicalX, d.logicalY + 1, 7.5, 2.5, 0, 0, Math.PI * 2);
    } else {
      offCtx.ellipse(d.logicalX, d.logicalY + 0.5, 8, 3.2, 0, 0, Math.PI * 2);
    }
    offCtx.fill();

    // Only flip horizontally when walking left/right so native seated poses keep facing their monitor/checklist
    const shouldFlip = d.isMoving && d.facing === -1;
    offCtx.save();
    offCtx.imageSmoothingEnabled = false;
    if (shouldFlip) {
      offCtx.translate(d.logicalX, 0);
      offCtx.scale(-1, 1);
      offCtx.drawImage(spriteCanvas, -SPRITE_W / 2, d.drawY, SPRITE_W, SPRITE_H);
    } else {
      offCtx.drawImage(spriteCanvas, d.drawX, d.drawY, SPRITE_W, SPRITE_H);
    }
    offCtx.restore();
  };

  // Layer 3: Strict depth-sorted interleaving of workstations & daemons
  const seatedByStation: Record<StationId, ResolvedDaemon[]> = {
    coding_desk: [],
    test_bench: [],
    verifier_table: [],
    waiting_lounge: [],
  };
  const roaming: ResolvedDaemon[] = [];

  for (const d of resolved) {
    if (d.seatedAtStation) {
      seatedByStation[d.station].push(d);
    } else {
      roaming.push(d);
    }
  }

  for (const sid of STATION_IDS) {
    seatedByStation[sid].sort((a, b) => a.u + a.v - (b.u + b.v));
  }

  interface DepthDrawable {
    depth: number;
    draw: () => void;
  }

  const drawList: DepthDrawable[] = [];
  for (const sid of STATION_IDS) {
    drawList.push({
      depth: STATION_DEFINITIONS[sid].sortDepth,
      draw: () => {
        drawWorkstation(bctx, sid, 'back');
        for (const d of seatedByStation[sid]) {
          drawDaemon(d);
        }
        drawWorkstation(bctx, sid, 'front');
      },
    });
  }

  for (const d of roaming) {
    drawList.push({
      depth: d.u + d.v,
      draw: () => drawDaemon(d),
    });
  }

  drawList.sort((a, b) => a.depth - b.depth);
  for (const entry of drawList) {
    entry.draw();
  }

  // Subtle crisp pixel particles (rising code/test/verify sparks & tiny footstep puffs)
  if (particles && particles.length > 0) {
    for (const p of particles) {
      const alpha = Math.max(0, Math.min(1, p.life / p.maxLife));
      const pt = bctx.iso(p.u, p.v, p.z);
      offCtx.globalAlpha = alpha;
      offCtx.fillStyle = p.color;
      offCtx.fillRect(Math.round(pt.x), Math.round(pt.y), p.size, p.size);
    }
    offCtx.globalAlpha = 1;
  }

  // Outer letterbox backdrop + crisp nearest-neighbor blit onto display canvas
  displayCtx.fillStyle = theme.bgOuter;
  displayCtx.fillRect(0, 0, width, height);
  displayCtx.imageSmoothingEnabled = false;
  displayCtx.drawImage(
    offCanvas,
    0,
    0,
    LOGICAL_W,
    LOGICAL_H,
    offsetX,
    offsetY,
    Math.round(LOGICAL_W * scale),
    Math.round(LOGICAL_H * scale),
  );

  // Layer 4: Crisp vector overlays rendered at native display DPI after blitting pixel art
  displayCtx.save();
  displayCtx.translate(offsetX, offsetY);
  displayCtx.scale(scale, scale);

  const labelBctx: BunkerDrawContext = {
    ...bctx,
    ctx: displayCtx,
  };
  drawStationLabels(labelBctx);

  // Precompute approximate station label pill bounds in logical 440×256 space
  // so the active name badge never obscures Coding Desk / Test Bench / Verifier Table / Waiting Lounge.
  const stationLabelRects = STATION_IDS.map((sid) => {
    const def = STATION_DEFINITIONS[sid];
    const anchor = bctx.iso(def.labelAnchor.u, def.labelAnchor.v, 0);
    const halfW = Math.ceil(def.label.length * 2.2) + 6;
    const cx = Math.max(halfW + 4, Math.min(LOGICAL_W - halfW - 4, Math.round(anchor.x)));
    const cy = Math.max(7.5, Math.min(LOGICAL_H - 7.5, Math.round(anchor.y)));
    return { x0: cx - halfW, y0: cy - 6, x1: cx + halfW, y1: cy + 6 };
  });

  const hitsAnyStationLabel = (x0: number, y0: number, x1: number, y1: number): boolean =>
    stationLabelRects.some((r) => x0 < r.x1 + 2 && x1 > r.x0 - 2 && y0 < r.y1 + 2 && y1 > r.y0 - 2);

  // Status glyphs (compact non-overlapping indicators)
  for (const d of resolved) {
    if (d.isAsleep) {
      const zOff = Math.sin(safePhase * 3 + hashAgent(d.agent.name)) * 1.6;
      displayCtx.save();
      displayCtx.fillStyle = scheme === 'dark' ? '#c4b5fd' : '#6d28d9';
      displayCtx.font = 'bold 7px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      displayCtx.fillText('zZ', d.logicalX + 9, d.drawY + 4 + zOff);
      displayCtx.restore();
    } else if (d.agent.status === 'stalled' || d.agent.status === 'orphaned') {
      displayCtx.save();
      displayCtx.fillStyle = '#ff2a6d';
      displayCtx.font = 'bold 9px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      displayCtx.fillText('!', d.logicalX + 10, d.drawY + 5);
      displayCtx.restore();
    }
  }

  // Mockup-faithful clean bunker: render name badge + speech bubble ONLY for the selected or hovered daemon
  for (const d of resolved) {
    const isHovered = hoveredAgentName === d.agent.name;
    if (!d.isSelected && !isHovered) continue;

    const accent = STATION_DEFINITIONS[d.station].accent;
    const dotColor = d.isActive
      ? '#39ff88'
      : d.isAsleep
        ? '#94a3b8'
        : d.agent.status === 'stalled' || d.agent.status === 'orphaned' || d.agent.status === 'failed'
          ? '#ff2a6d'
          : accent;

    const estBadgeW = Math.ceil(d.agent.name.length * 4.7) + 18;
    const belowY = d.logicalY + 2;
    const badgeCollidesBelow =
      belowY + 11 > LOGICAL_H - 3 ||
      hitsAnyStationLabel(
        d.logicalX - estBadgeW / 2,
        belowY,
        d.logicalX + estBadgeW / 2,
        belowY + 11,
      );
    const badgeTopY = badgeCollidesBelow ? Math.max(4, d.drawY - 12) : belowY;

    drawNameBadge(
      displayCtx,
      d.logicalX,
      badgeTopY,
      d.agent.name,
      dotColor,
      accent,
      d.isSelected || isHovered,
      scheme,
    );

    if (d.speechText) {
      const trimmedSpeech = d.speechText.trim();
      const bubbleText =
        !d.speechSeq || trimmedSpeech.startsWith('#')
          ? trimmedSpeech
          : `#${d.speechSeq} ${trimmedSpeech}`;
      const bubbleAnchorY = badgeCollidesBelow ? Math.max(18, badgeTopY - 1) : d.drawY + 2;
      drawSpeechBubble(
        displayCtx,
        d.logicalX,
        bubbleAnchorY,
        bubbleText,
        accent,
        LOGICAL_W,
        scheme,
      );
    }
  }

  displayCtx.restore();

  // Build public display-space AgentSpriteState[] & logical hit boxes
  const sprites: AgentSpriteState[] = [];
  const hits: LogicalHitBox[] = [];
  for (const d of resolved) {
    const tgtPt = bctx.iso(d.targetU, d.targetV, 0);
    const sprite: AgentSpriteState = {
      name: d.agent.name,
      role: d.agent.role,
      station: d.station,
      status: d.agent.status,
      targetX: Math.round(offsetX + tgtPt.x * scale),
      targetY: Math.round(offsetY + tgtPt.y * scale),
      x: Math.round(offsetX + d.drawX * scale),
      y: Math.round(offsetY + d.drawY * scale),
      activeStep: d.agent.activity?.label ?? d.agent.status,
      lastSeq: d.agent.last_seq ?? d.lastEv?.seq ?? null,
      speechText: d.speechText,
      speechSeq: d.speechSeq,
      isMoving: d.isMoving,
      isAsleep: d.isAsleep,
    };
    sprites.push(sprite);
    hits.push({
      sprite,
      x0: d.drawX - 4,
      y0: d.drawY - 4,
      x1: d.drawX + SPRITE_W + 4,
      y1: d.logicalY + 13,
    });
  }

  return { sprites, hits, transform };
}

export function renderLivingWorkspaceFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: { agents: Agent[]; tasks: Task[]; events: SwarmEvent[]; seq: number | null },
  scheme: 'light' | 'dark',
  pulsePhase = 0,
): AgentSpriteState[] {
  return composeBunkerFrame(ctx, width, height, state, scheme, pulsePhase).sprites;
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
  const logicalHitsRef = useRef<LogicalHitBox[]>([]);
  const transformRef = useRef<FitTransform>({ scale: 1, offsetX: 0, offsetY: 0 });
  const motionRef = useRef<Map<string, AgentMotionState>>(new Map());
  const particlesRef = useRef<Particle[]>([]);
  const phaseStartRef = useRef<number>(performance.now());
  const redrawRef = useRef<(() => void) | null>(null);
  const [size, setSize] = useState({ width: 640, height: 340 });
  const [hovered, setHovered] = useState<AgentSpriteState | null>(null);

  const selectedAgentName =
    snapshot.inspectorTarget?.kind === 'agent' ? snapshot.inspectorTarget.id : null;
  const hoveredAgentName = hovered?.name ?? null;

  const stateRef = useRef({
    activeAgents,
    activeTasks,
    activeEvents,
    scheme,
    selectedAgentName,
    hoveredAgentName,
  });
  stateRef.current = {
    activeAgents,
    activeTasks,
    activeEvents,
    scheme,
    selectedAgentName,
    hoveredAgentName,
  };

  useEffect(() => {
    redrawRef.current?.();
  }, [hoveredAgentName, selectedAgentName]);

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
        const h =
          w < 480
            ? 280
            : Math.min(350, Math.max(280, Math.round((w * LOGICAL_H) / LOGICAL_W)));
        setSize((prev) =>
          Math.abs(prev.width - w) < 2 && prev.height === h ? prev : { width: w, height: h },
        );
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

    const clampUV = (u: number, v: number) => ({
      u: Math.max(0.12, Math.min(0.90, u)),
      v: Math.max(0.14, Math.min(0.90, v)),
    });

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
        const slotIdx = perStation[station];
        perStation[station] += 1;
        const slot = resolveSlotForStation(station, slotIdx);
        const home = clampUV(slot.u, slot.v);

        let m = motionRef.current.get(agent.name);
        if (!m) {
          const h = hashAgent(agent.name);
          m = {
            u: home.u,
            v: home.v,
            homeU: home.u,
            homeV: home.v,
            targetU: home.u,
            targetV: home.v,
            station,
            pose: slot.pose,
            facing: slot.facing,
            walkPhase: 0,
            patrolTimer:
              slot.pose === 'couch_front' ? 9 + (h % 5) * 1.5 : 4.5 + (h % 5) * 1.1,
            dwellTimer: 0,
            mode: 'seat',
            particleTimer: 0.4 + (h % 4) * 0.2,
            initialized: true,
          };
          motionRef.current.set(agent.name, m);
        } else {
          const stationChanged = m.station !== station;
          m.station = station;
          m.homeU = home.u;
          m.homeV = home.v;
          m.pose = slot.pose;
          if (stationChanged || m.mode === 'seat') {
            m.targetU = home.u;
            m.targetV = home.v;
            m.facing = slot.facing;
            m.mode = 'seat';
          }
        }
      }

      for (const name of motionRef.current.keys()) {
        if (!seen.has(name)) motionRef.current.delete(name);
      }
    };

    const drawFrame = (phase: number) => {
      const s = stateRef.current;
      const result = composeBunkerFrame(
        ctx,
        size.width,
        size.height,
        { agents: s.activeAgents, tasks: s.activeTasks, events: s.activeEvents, seq: null },
        s.scheme,
        phase,
        motionRef.current,
        s.selectedAgentName,
        particlesRef.current,
        s.hoveredAgentName,
      );
      logicalHitsRef.current = result.hits;
      transformRef.current = result.transform;
    };

    redrawRef.current = () => {
      drawFrame(Math.max(0, performance.now() - phaseStartRef.current) / 2200);
    };

    syncMotion();
    drawFrame(Math.max(0, performance.now() - phaseStartRef.current) / 2200);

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

      for (const agent of agents) {
        const m = motionRef.current.get(agent.name);
        if (!m) continue;
        const isActive = ACTIVE_AGENT_STATUSES.has(agent.status);
        const speed = isActive ? 0.16 : 0.11;
        const du = m.targetU - m.u;
        const dv = m.targetV - m.v;
        const dist = Math.hypot(du, dv);

        if (dist > 0.004) {
          const step = Math.min(dist, speed * dt);
          const next = clampUV(m.u + (du / dist) * step, m.v + (dv / dist) * step);
          m.u = next.u;
          m.v = next.v;
          // Screen-space horizontal direction is proportional to (du - dv)
          const screenDx = du - dv;
          if (Math.abs(screenDx) > 0.002) {
            m.facing = screenDx >= 0 ? 1 : -1;
          }
          m.walkPhase += dt * (isActive ? 9 : 6);

          // Tiny footstep puff
          m.particleTimer -= dt;
          if (m.particleTimer <= 0) {
            m.particleTimer = 0.24;
            particlesRef.current.push({
              u: m.u + (Math.random() - 0.5) * 0.015,
              v: m.v + (Math.random() - 0.5) * 0.015,
              z: 1,
              vu: (Math.random() - 0.5) * 0.02,
              vv: (Math.random() - 0.5) * 0.02,
              vz: 6 + Math.random() * 5,
              life: 0.42,
              maxLife: 0.42,
              color: STATION_DEFINITIONS[m.station].accent,
              size: 1,
            });
          }
        } else {
          m.u = m.targetU;
          m.v = m.targetV;

          // Rising code/test/verify sparks above active seated daemons
          if (isActive && m.mode === 'seat') {
            m.particleTimer -= dt;
            if (m.particleTimer <= 0) {
              m.particleTimer = 0.42 + Math.random() * 0.45;
              particlesRef.current.push({
                u: m.u + (Math.random() - 0.5) * 0.035,
                v: m.v + (Math.random() - 0.5) * 0.035,
                z: 22,
                vu: (Math.random() - 0.5) * 0.015,
                vv: (Math.random() - 0.5) * 0.015,
                vz: 14 + Math.random() * 10,
                life: 0.78,
                maxLife: 0.78,
                color: STATION_DEFINITIONS[m.station].accent,
                size: 2,
              });
            }
          }

          // Micro-patrol state machine so agents periodically walk the bunker floor
          if (m.mode === 'seat') {
            m.patrolTimer -= dt;
            if (m.patrolTimer <= 0) {
              const pts = STATION_DEFINITIONS[m.station].patrols;
              const pick = pts[Math.floor(Math.random() * pts.length)]!;
              const clamped = clampUV(pick.u, pick.v);
              m.targetU = clamped.u;
              m.targetV = clamped.v;
              m.mode = 'patrol';
              m.dwellTimer = isActive ? 1.4 + Math.random() * 1.1 : 2.6 + Math.random() * 2.0;
            }
          } else {
            m.dwellTimer -= dt;
            if (m.dwellTimer <= 0) {
              m.targetU = m.homeU;
              m.targetV = m.homeV;
              m.mode = 'seat';
              m.patrolTimer =
                m.pose === 'couch_front'
                  ? 9.5 + Math.random() * 4.5
                  : isActive
                    ? 5.0 + Math.random() * 3.5
                    : 7.5 + Math.random() * 4.0;
            }
          }
        }
      }

      // Advance particles
      const nextParticles: Particle[] = [];
      for (const p of particlesRef.current) {
        p.life -= dt;
        if (p.life > 0) {
          p.u += p.vu * dt;
          p.v += p.vv * dt;
          p.z += p.vz * dt;
          nextParticles.push(p);
        }
      }
      particlesRef.current = nextParticles.slice(-50);

      drawFrame(Math.max(0, now - phaseStartRef.current) / 2200);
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
      redrawRef.current = null;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (rafId !== 0) cancelAnimationFrame(rafId);
    };
  }, [size.width, size.height, isReplayMode]);

  const hitTest = (clientX: number, clientY: number): AgentSpriteState | null => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const { scale, offsetX, offsetY } = transformRef.current;
    if (scale <= 0) return null;
    const lx = (clientX - rect.left - offsetX) / scale;
    const ly = (clientY - rect.top - offsetY) / scale;
    // Search top-most (last drawn) first so foreground daemons win overlaps
    const hits = logicalHitsRef.current;
    for (let i = hits.length - 1; i >= 0; i -= 1) {
      const box = hits[i]!;
      if (lx >= box.x0 && lx <= box.x1 && ly >= box.y0 && ly <= box.y1) {
        return box.sprite;
      }
    }
    return null;
  };

  return (
    <section className="sw-panel sw-bunker-panel" aria-label="Linux Ops Arcade Bunker">
      <div className="sw-panel-header">
        <span>LINUX OPS ARCADE BUNKER</span>
        <span className={`sw-bunker-status ${hasActiveAgents ? 'is-active' : ''}`}>
          <span
            className={`sw-dot ${hasActiveAgents ? 'sw-dot-success sw-dot-pulse' : ''}`}
          />
          {hasActiveAgents ? `${activeAgents.length} live` : `${activeAgents.length} standby`}
        </span>
      </div>

      {/* Isometric Pixel-Art Canvas Stage */}
      <div ref={containerRef} className="sw-bunker-canvas-wrap">
        <canvas
          ref={canvasRef}
          style={{
            display: 'block',
            width: size.width,
            height: size.height,
            imageRendering: 'pixelated',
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
              borderColor: STATION_DEFINITIONS[hovered.station].accent,
              boxShadow: '0 8px 24px rgba(0,0,0,0.55)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <strong>{hovered.name}</strong>
              <span className="sw-pill" style={{ fontSize: 9 }}>
                {hovered.role}
              </span>
            </div>
            <div style={{ color: STATION_DEFINITIONS[hovered.station].accent, fontSize: 10 }}>
              {STATION_DEFINITIONS[hovered.station].label.toUpperCase()}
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
    </section>
  );
}
