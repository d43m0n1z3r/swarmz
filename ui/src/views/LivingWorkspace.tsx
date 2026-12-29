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

const STATION_LABELS: Record<StationId, string> = {
  coding_desk: 'Coding Desk',
  test_bench: 'Test Bench',
  verifier_table: 'Verifier Table',
  waiting_lounge: 'Waiting Lounge',
};

const TEST_TOOL_RE = /\b(run_command|test|lint|build|typecheck|verify|pytest|vitest|jest)\b/i;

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
  if (agent.status === 'running') {
    return 'coding_desk';
  }
  return 'waiting_lounge';
}

const spriteCache = new Map<string, HTMLCanvasElement>();

function getDaemonSprite(role: string, driver: string | undefined, frame: number, scheme: 'light' | 'dark'): HTMLCanvasElement {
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
            ? '#8b5cf6'
            : driver === 'opencode'
              ? '#ffd166'
              : '#00e5ff';
  const hornColor = '#ff2a6d';
  const eyeColor = scheme === 'dark' ? '#060912' : '#ffffff';
  const bob = frame === 1 ? 1 : 0;

  // Horns
  ctx.fillStyle = hornColor;
  ctx.fillRect(6, 2 + bob, 3, 4);
  ctx.fillRect(15, 2 + bob, 3, 4);
  // Head/Body (chunky pixel daemon)
  ctx.fillStyle = bodyColor;
  ctx.fillRect(5, 6 + bob, 14, 11);
  ctx.fillRect(7, 17 + bob, 3, 3);
  ctx.fillRect(14, 17 + bob, 3, 3);
  // Eyes
  ctx.fillStyle = eyeColor;
  ctx.fillRect(8, 10 + bob, 3, 3);
  ctx.fillRect(13, 10 + bob, 3, 3);
  // Glowing visor pixels
  ctx.fillStyle = '#00e5ff';
  ctx.fillRect(9, 11 + bob, 1, 1);
  ctx.fillRect(14, 11 + bob, 1, 1);

  if (role === 'verifier') {
    ctx.fillStyle = '#ffd166';
    ctx.fillRect(17, 11 + bob, 4, 4);
  } else if (role === 'coordinator') {
    ctx.fillStyle = '#ffd166';
    ctx.fillRect(10, 3 + bob, 4, 2);
  }

  spriteCache.set(key, off);
  return off;
}

function getStationZones(width: number, height: number): Record<StationId, { x: number; y: number; w: number; h: number }> {
  const pad = 16;
  const gap = 14;
  const stacked = width < 520;
  if (stacked) {
    const zw = width - pad * 2;
    const zh = Math.floor((height - pad * 2 - gap * 3) / 4);
    return {
      coding_desk: { x: pad, y: pad, w: zw, h: zh },
      test_bench: { x: pad, y: pad + zh + gap, w: zw, h: zh },
      verifier_table: { x: pad, y: pad + (zh + gap) * 2, w: zw, h: zh },
      waiting_lounge: { x: pad, y: pad + (zh + gap) * 3, w: zw, h: zh },
    };
  }
  const zw = Math.floor((width - pad * 2 - gap) / 2);
  const zh = Math.floor((height - pad * 2 - gap) / 2);
  return {
    coding_desk: { x: pad, y: pad, w: zw, h: zh },
    test_bench: { x: pad + zw + gap, y: pad, w: zw, h: zh },
    verifier_table: { x: pad, y: pad + zh + gap, w: zw, h: zh },
    waiting_lounge: { x: pad + zw + gap, y: pad + zh + gap, w: zw, h: zh },
  };
}

function drawBunkerRoom(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  scheme: 'light' | 'dark',
  pulsePhase: number,
) {
  const isDark = scheme === 'dark';
  ctx.fillStyle = isDark ? '#060912' : '#f0f4f8';
  ctx.fillRect(0, 0, width, height);

  // Blueprint isometric floor grid
  ctx.strokeStyle = isDark ? 'rgba(0, 229, 255, 0.08)' : 'rgba(9, 105, 218, 0.1)';
  ctx.lineWidth = 1;
  for (let x = 0; x < width; x += 24) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = 0; y < height; y += 24) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  // Pulsing cyan & magenta fiber cables connecting the 4 bunker zones
  const zones = getStationZones(width, height);
  const center = (z: { x: number; y: number; w: number; h: number }) => ({
    cx: Math.round(z.x + z.w / 2),
    cy: Math.round(z.y + z.h / 2),
  });
  const c1 = center(zones.coding_desk);
  const c2 = center(zones.test_bench);
  const c3 = center(zones.verifier_table);
  const c4 = center(zones.waiting_lounge);

  ctx.lineWidth = 2;
  ctx.strokeStyle = isDark ? '#00e5ff' : '#0969da';
  ctx.beginPath();
  ctx.moveTo(c1.cx, c1.cy);
  ctx.lineTo(c2.cx, c2.cy);
  ctx.lineTo(c3.cx, c3.cy);
  ctx.stroke();

  ctx.strokeStyle = isDark ? '#ff2a6d' : '#cf222e';
  ctx.beginPath();
  ctx.moveTo(c1.cx, c1.cy);
  ctx.lineTo(c3.cx, c3.cy);
  ctx.lineTo(c4.cx, c4.cy);
  ctx.stroke();

  // Animated commit packet dots on fiber cables
  if (pulsePhase > 0) {
    const t = pulsePhase % 1;
    ctx.fillStyle = '#00e5ff';
    ctx.fillRect(Math.round(c1.cx + (c2.cx - c1.cx) * t) - 2, Math.round(c1.cy + (c2.cy - c1.cy) * t) - 2, 5, 5);
    ctx.fillStyle = '#ff2a6d';
    ctx.fillRect(Math.round(c3.cx + (c4.cx - c3.cx) * t) - 2, Math.round(c3.cy + (c4.cy - c3.cy) * t) - 2, 5, 5);
  }

  // Station Zone Frames + Server Rack / Arcade Cabinet Details
  (Object.keys(zones) as StationId[]).forEach((stationId) => {
    const z = zones[stationId];
    ctx.fillStyle = isDark ? '#0b0e18' : '#ffffff';
    ctx.fillRect(z.x, z.y, z.w, z.h);
    ctx.strokeStyle = isDark ? '#24324f' : '#d0d7de';
    ctx.lineWidth = 2;
    ctx.strokeRect(z.x, z.y, z.w, z.h);

    // Top accent bar
    ctx.fillStyle =
      stationId === 'coding_desk'
        ? '#00e5ff'
        : stationId === 'test_bench'
          ? '#39ff88'
          : stationId === 'verifier_table'
            ? '#ffd166'
            : '#8b5cf6';
    ctx.fillRect(z.x, z.y, z.w, 3);

    // Blinking mini server rack LEDs in corner
    const blink = Math.floor(pulsePhase * 4) % 2 === 0;
    ctx.fillStyle = blink ? '#39ff88' : '#24324f';
    ctx.fillRect(z.x + z.w - 22, z.y + 8, 4, 4);
    ctx.fillStyle = blink ? '#ff2a6d' : '#00e5ff';
    ctx.fillRect(z.x + z.w - 14, z.y + 8, 4, 4);

    // Station label
    ctx.fillStyle = isDark ? '#e6edf3' : '#1f2328';
    ctx.font = 'bold 11px Cascadia Mono, Menlo, Consolas, monospace';
    ctx.fillText(STATION_LABELS[stationId].toUpperCase(), z.x + 8, z.y + 18);
  });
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
  drawBunkerRoom(ctx, width, height, scheme, pulsePhase);

  const zones = getStationZones(width, height);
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

  const sprites: AgentSpriteState[] = [];
  for (const agent of state.agents) {
    const task = agent.current_task_id ? taskMap.get(agent.current_task_id) ?? null : null;
    const lastEv = lastEventByActor.get(agent.name) ?? null;
    const station = resolveStationForAgent(agent, task, lastEv);
    const slot = perStationCount[station];
    perStationCount[station] += 1;

    const z = zones[station];
    const cols = Math.max(1, Math.floor((z.w - 24) / 64));
    const col = slot % cols;
    const row = Math.floor(slot / cols);
    const tx = Math.round(z.x + 24 + col * 64);
    const ty = Math.round(z.y + 34 + row * 48);

    const frame = pulsePhase > 0 && station !== 'waiting_lounge' ? Math.floor(pulsePhase * 4) % 2 : 0;
    const spriteCanvas = getDaemonSprite(agent.role, agent.handle?.driver ?? undefined, frame, scheme);
    ctx.drawImage(spriteCanvas, tx, ty, 32, 32);

    // Name tag
    ctx.fillStyle = scheme === 'dark' ? '#e6edf3' : '#1f2328';
    ctx.font = '10px Cascadia Mono, Menlo, Consolas, monospace';
    ctx.fillText(agent.name.slice(0, 10), tx - 2, ty + 42);

    // Status icon for paused/stalled/orphaned
    const isAsleep = ['paused', 'done'].includes(agent.status);
    if (isAsleep) {
      ctx.fillStyle = '#8b949e';
      ctx.font = 'bold 9px monospace';
      ctx.fillText('zZ', tx + 24, ty + 6);
    } else if (agent.status === 'stalled' || agent.status === 'orphaned') {
      ctx.fillStyle = '#ffd166';
      ctx.font = 'bold 12px monospace';
      ctx.fillText('!', tx + 26, ty + 8);
    }

    // Speech bubble on recent board_post / stall_alert
    let speechText: string | null = null;
    let speechSeq: number | null = null;
    if (lastEv && (lastEv.type === 'board_post' || lastEv.type === 'stall_alert')) {
      const raw =
        typeof lastEv.data?.text === 'string'
          ? lastEv.data.text
          : typeof lastEv.data?.reason === 'string'
            ? lastEv.data.reason
            : lastEv.type;
      speechText = raw.slice(0, 32);
      speechSeq = lastEv.seq;
      const bubbleW = Math.min(180, Math.max(70, speechText.length * 6 + 34));
      const bx = Math.max(4, Math.min(width - bubbleW - 4, tx - 8));
      const by = Math.max(4, ty - 22);
      ctx.fillStyle = scheme === 'dark' ? '#101829' : '#ffffff';
      ctx.fillRect(bx, by, bubbleW, 18);
      ctx.strokeStyle = '#00e5ff';
      ctx.lineWidth = 1;
      ctx.strokeRect(bx, by, bubbleW, 18);
      ctx.fillStyle = scheme === 'dark' ? '#00e5ff' : '#0969da';
      ctx.font = '10px monospace';
      ctx.fillText(`#${speechSeq} ${speechText}`, bx + 4, by + 12);
    }

    sprites.push({
      name: agent.name,
      role: agent.role,
      station,
      status: agent.status,
      targetX: tx,
      targetY: ty,
      x: tx,
      y: ty,
      activeStep: agent.activity?.label ?? agent.status,
      lastSeq: agent.last_seq ?? lastEv?.seq ?? null,
      speechText,
      speechSeq,
      isMoving: false,
      isAsleep,
    });
  }

  return sprites;
}

export function LivingWorkspace({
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
  const [size, setSize] = useState({ width: 800, height: 420 });
  const [hovered, setHovered] = useState<AgentSpriteState | null>(null);

  const hasActiveAgents = useMemo(
    () => activeAgents.some((a) => ['running', 'claimed', 'verifying', 'repair'].includes(a.status)),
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
        const h = w < 520 ? 520 : 420;
        setSize({ width: w, height: h });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.floor(size.width * dpr);
    canvas.height = Math.floor(size.height * dpr);
    canvas.style.width = `${size.width}px`;
    canvas.style.height = `${size.height}px`;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const draw = (phase: number) => {
      spritesRef.current = renderLivingWorkspaceFrame(
        ctx,
        size.width,
        size.height,
        { agents: activeAgents, tasks: activeTasks, events: activeEvents, seq: null },
        scheme,
        phase,
      );
    };

    draw(0);

    // Zero CPU drift when idle, paused, replaying, hidden, or reduced-motion
    if (reducedMotion || !hasActiveAgents || isReplayMode || document.hidden) {
      return;
    }

    let rafId = 0;
    const start = performance.now();
    const tick = (now: number) => {
      if (document.hidden) return;
      draw(((now - start) / 2400) % 100);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [activeAgents, activeTasks, activeEvents, size, scheme, hasActiveAgents, isReplayMode]);

  const hitTest = (clientX: number, clientY: number): AgentSpriteState | null => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    return (
      spritesRef.current.find((s) => x >= s.x - 4 && x <= s.x + 36 && y >= s.y - 4 && y <= s.y + 44) ??
      null
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="sw-header-row">
        <strong>Linux Ops Arcade Bunker ({activeAgents.length} agents)</strong>
        <span className="sw-pill">
          {hasActiveAgents ? 'Active telemetry' : 'Idle — zero drift'}
        </span>
      </div>

      <div ref={containerRef} style={{ position: 'relative', width: '100%' }}>
        <canvas
          ref={canvasRef}
          style={{
            display: 'block',
            border: '2px solid var(--sw-border)',
            borderRadius: 2,
            cursor: hovered ? 'pointer' : 'default',
          }}
          onPointerMove={(e) => setHovered(hitTest(e.clientX, e.clientY))}
          onPointerLeave={() => setHovered(null)}
          onClick={(e) => {
            const hit = hitTest(e.clientX, e.clientY);
            if (hit) {
              onSelectInspector({ kind: 'agent', id: hit.name, highlightSeq: hit.lastSeq ?? undefined });
            }
          }}
        />
        {hovered && (
          <div
            className="sw-card"
            style={{
              position: 'absolute',
              left: Math.min(hovered.x + 38, Math.max(8, size.width - 210)),
              top: Math.max(8, hovered.y - 8),
              padding: '6px 8px',
              pointerEvents: 'none',
              fontSize: 11,
              zIndex: 10,
            }}
          >
            <div>
              <strong>{hovered.name}</strong> ({hovered.role})
            </div>
            <div style={{ color: 'var(--sw-muted-fg)' }}>{STATION_LABELS[hovered.station]}</div>
            <div>{hovered.activeStep}</div>
            {hovered.speechSeq && (
              <div style={{ color: 'var(--sw-primary)' }}>#{hovered.speechSeq}</div>
            )}
          </div>
        )}
      </div>

      {/* Accessible keyboard list of station sprites */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }} aria-label="Agent station shortcuts">
        {activeAgents.map((agent) => (
          <button
            key={agent.name}
            className="sw-btn"
            aria-label={`Inspect ${agent.name} (${agent.status})`}
            onClick={() => onSelectInspector({ kind: 'agent', id: agent.name })}
          >
            {agent.name}: {agent.status}
            {agent.last_seq ? ` (#${agent.last_seq})` : ''}
          </button>
        ))}
        {hovered?.speechSeq && (
          <button className="sw-seq-pill" onClick={() => onJumpToSeq(hovered.speechSeq!)}>
            Jump #{hovered.speechSeq}
          </button>
        )}
      </div>
    </div>
  );
}
