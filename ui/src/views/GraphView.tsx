import { useEffect, useMemo, useRef, useState } from 'react';
import type { Agent, FrameCaptureHandle, StudioViewProps, SwarmEvent, Task } from '../lib/types';
import { encodeGif89a, triggerGifDownload, type GifFrame } from '../lib/gif';
import { renderLivingWorkspaceFrame } from './LivingWorkspace';
import { ReplayControls, type ReplayPacing, type ReplaySpeed } from './ReplayControls';

export type GraphMode = 'dag' | 'hive' | 'mentions';

export interface MentionNode {
  id: string;
  x: number;
  y: number;
  count: number;
}

export interface MentionEdge {
  from: string;
  to: string;
  count: number;
  isBroadcast: boolean;
}

const AXIAL_DIRS: Array<[number, number]> = [
  [1, 0],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [0, -1],
  [1, -1],
];

export function computeAxialSpiralCoords(count: number): Array<{ q: number; r: number }> {
  const coords: Array<{ q: number; r: number }> = [];
  if (count <= 0) return coords;
  coords.push({ q: 0, r: 0 });
  let ring = 1;
  while (coords.length < count) {
    let q = AXIAL_DIRS[4]![0] * ring;
    let r = AXIAL_DIRS[4]![1] * ring;
    for (let side = 0; side < 6 && coords.length < count; side++) {
      for (let step = 0; step < ring && coords.length < count; step++) {
        coords.push({ q, r });
        q += AXIAL_DIRS[side]![0];
        r += AXIAL_DIRS[side]![1];
      }
    }
    ring += 1;
  }
  return coords;
}

export function computeMentionEdges(
  events: SwarmEvent[],
  opts: { hideInactive: boolean; expandAll: boolean; knownAgents: string[] },
): { nodes: MentionNode[]; edges: MentionEdge[] } {
  const pairCounts = new Map<string, { from: string; to: string; count: number; isBroadcast: boolean }>();
  const participation = new Map<string, number>();

  for (const agent of opts.knownAgents) {
    participation.set(agent, 0);
  }

  for (const ev of events) {
    if (ev.type !== 'board_post') continue;
    const mentions = Array.isArray(ev.data?.mentions) ? (ev.data.mentions as string[]) : [];
    for (const target of mentions) {
      if (target === 'all') {
        if (opts.expandAll) {
          for (const a of opts.knownAgents) {
            if (a === ev.actor) continue;
            const key = `${ev.actor}->${a}:all`;
            const prev = pairCounts.get(key) ?? { from: ev.actor, to: a, count: 0, isBroadcast: true };
            prev.count += 1;
            pairCounts.set(key, prev);
            participation.set(ev.actor, (participation.get(ev.actor) ?? 0) + 1);
            participation.set(a, (participation.get(a) ?? 0) + 1);
          }
        }
        continue;
      }
      const key = `${ev.actor}->${target}`;
      const prev = pairCounts.get(key) ?? { from: ev.actor, to: target, count: 0, isBroadcast: false };
      prev.count += 1;
      pairCounts.set(key, prev);
      participation.set(ev.actor, (participation.get(ev.actor) ?? 0) + 1);
      participation.set(target, (participation.get(target) ?? 0) + 1);
    }
  }

  const nodeIds = [...participation.keys()].filter(
    (id) => !opts.hideInactive || (participation.get(id) ?? 0) > 0,
  );
  const cx = 320;
  const cy = 170;
  const rad = 115;
  const nodes: MentionNode[] = nodeIds.map((id, i) => {
    const angle = (i / Math.max(1, nodeIds.length)) * Math.PI * 2 - Math.PI / 2;
    return {
      id,
      x: cx + Math.cos(angle) * rad,
      y: cy + Math.sin(angle) * rad,
      count: participation.get(id) ?? 0,
    };
  });

  const nodeSet = new Set(nodeIds);
  const edges = [...pairCounts.values()].filter((e) => nodeSet.has(e.from) && nodeSet.has(e.to));
  return { nodes, edges };
}

function drawHiveFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  agents: Agent[],
  tasks: Task[],
  events: SwarmEvent[],
  seq: number | null,
  scheme: 'light' | 'dark',
) {
  const isDark = scheme === 'dark';
  const grad = ctx.createRadialGradient(width / 2, height / 2, 20, width / 2, height / 2, Math.max(width, height) * 0.65);
  if (isDark) {
    grad.addColorStop(0, '#0f172a');
    grad.addColorStop(1, '#060912');
  } else {
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(1, '#f0f4f8');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  const ordered = [
    ...agents.filter((a) => a.role === 'coordinator'),
    ...agents.filter((a) => a.role !== 'coordinator'),
  ];
  const coords = computeAxialSpiralCoords(ordered.length);
  const hexR = Math.max(24, Math.min(44, Math.floor(Math.min(width, height) / (ordered.length > 6 ? 7 : 5))));
  const cx0 = width / 2;
  const cy0 = height / 2;

  const posByAgent = new Map<string, { x: number; y: number }>();
  ordered.forEach((agent, i) => {
    const { q, r } = coords[i]!;
    const x = cx0 + hexR * Math.sqrt(3) * (q + r / 2);
    const y = cy0 + hexR * 1.5 * r;
    posByAgent.set(agent.name, { x, y });
  });

  // Draw active mention beam for the latest board_post at seq
  const latestPost = [...events]
    .reverse()
    .find((e) => (seq === null || e.seq <= seq) && e.type === 'board_post');
  if (latestPost && Array.isArray(latestPost.data?.mentions)) {
    const fromPos = posByAgent.get(latestPost.actor);
    if (fromPos) {
      for (const m of latestPost.data.mentions as string[]) {
        const toPos = posByAgent.get(m);
        if (!toPos) continue;
        ctx.strokeStyle = '#00e5ff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(fromPos.x, fromPos.y);
        ctx.lineTo(toPos.x, toPos.y);
        ctx.stroke();
        // Beam midpoint dot
        ctx.fillStyle = '#ff2a6d';
        ctx.beginPath();
        ctx.arc((fromPos.x + toPos.x) / 2, (fromPos.y + toPos.y) / 2, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  const taskById = new Map(tasks.map((t) => [t.id, t]));
  ordered.forEach((agent) => {
    const pos = posByAgent.get(agent.name)!;
    const task = agent.current_task_id ? taskById.get(agent.current_task_id) : undefined;
    const color =
      agent.status === 'done'
        ? '#39ff88'
        : agent.status === 'failed' || agent.status === 'orphaned'
          ? '#ff2a6d'
          : agent.status === 'paused' || agent.status === 'stalled'
            ? '#ffd166'
            : agent.role === 'coordinator'
              ? '#8b5cf6'
              : '#00e5ff';

    ctx.beginPath();
    for (let s = 0; s < 6; s++) {
      const a = (Math.PI / 3) * s - Math.PI / 6;
      const hx = pos.x + hexR * 0.9 * Math.cos(a);
      const hy = pos.y + hexR * 0.9 * Math.sin(a);
      if (s === 0) ctx.moveTo(hx, hy);
      else ctx.lineTo(hx, hy);
    }
    ctx.closePath();
    if (isDark) {
      ctx.strokeStyle = `${color}44`;
      ctx.lineWidth = 6;
      ctx.stroke();
    }
    ctx.fillStyle = isDark ? '#0b1020' : '#ffffff';
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Progress arc for running/done tasks
    const progress =
      task?.status === 'done'
        ? 1
        : task?.status === 'verifying'
          ? 0.8
          : task?.status === 'running' || task?.status === 'repair'
            ? 0.55
            : 0.15;
    ctx.strokeStyle = task?.status === 'repair' ? '#ffd166' : '#39ff88';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, hexR * 0.68, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
    ctx.stroke();

    ctx.fillStyle = isDark ? '#e6edf3' : '#1f2328';
    const fontSize = agent.name.length > 11 ? 8 : agent.name.length > 9 ? 9 : 10;
    ctx.font = `bold ${fontSize}px Cascadia Mono, Menlo, monospace`;
    ctx.textAlign = 'center';
    const maxW = hexR * 1.62;
    ctx.fillText(agent.name, pos.x, pos.y + 3, maxW);
  });
  ctx.textAlign = 'left';
}

export function GraphView({
  snapshot,
  activeTasks,
  activeAgents,
  activeEvents,
  scheme,
  onSelectInspector,
  onJumpToSeq,
  onSetReplayCursor,
}: StudioViewProps & { onSetReplayCursor: (seq: number | null) => void }) {
  const [mode, setMode] = useState<GraphMode>('dag');
  const [hideInactive, setHideInactive] = useState(false);
  const [expandAll, setExpandAll] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<ReplaySpeed>(1);
  const [pacing, setPacing] = useState<ReplayPacing>('even');
  const [exportSource, setExportSource] = useState<'graph' | 'workspace'>('graph');
  const [exportProgress, setExportProgress] = useState<{ active: boolean; current: number; total: number } | null>(null);
  const [gifFallbackUrl, setGifFallbackUrl] = useState<string | null>(null);

  const hiveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const onSetReplayCursorRef = useRef(onSetReplayCursor);
  onSetReplayCursorRef.current = onSetReplayCursor;
  const allEvents = snapshot.events;
  const minSeq = snapshot.seqWindow.min_seq || allEvents[0]?.seq || 0;
  const maxSeq = snapshot.seqWindow.max_seq || allEvents[allEvents.length - 1]?.seq || 0;

  // Automatically stop playback if user returns to Live externally (e.g. ReplayBanner)
  useEffect(() => {
    if (snapshot.replayCursor === null && isPlaying) {
      setIsPlaying(false);
    }
  }, [snapshot.replayCursor, isPlaying]);

  // Replay playback timer (stable ref avoids resetting timer on parent re-renders)
  useEffect(() => {
    if (!isPlaying || snapshot.replayCursor === null || allEvents.length < 2) return;
    const currentSeq = snapshot.replayCursor;
    const idx = allEvents.findIndex((e) => e.seq >= currentSeq);
    if (idx === -1 || idx >= allEvents.length - 1) {
      setIsPlaying(false);
      return;
    }

    const currEv = allEvents[idx]!;
    const nextEv = allEvents[idx + 1]!;
    let delayMs = Math.max(180, 600 / speed);
    if (pacing === 'realtime') {
      const rawDiff = Date.parse(nextEv.ts) - Date.parse(currEv.ts);
      delayMs = Math.min(1200, Math.max(180, (Number.isFinite(rawDiff) ? rawDiff : 400) / speed));
    }

    const timer = window.setTimeout(() => {
      onSetReplayCursorRef.current(nextEv.seq);
    }, delayMs);
    return () => clearTimeout(timer);
  }, [isPlaying, snapshot.replayCursor, allEvents.length, speed, pacing]);

  // Render Hive Canvas
  useEffect(() => {
    if (mode !== 'hive') return;
    const canvas = hiveCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    drawHiveFrame(ctx, canvas.width, canvas.height, activeAgents, activeTasks, activeEvents, snapshot.replayCursor, scheme);
  }, [mode, activeAgents, activeTasks, activeEvents, snapshot.replayCursor, scheme]);

  // Waves grouping for DAG mode
  const waves = useMemo(() => {
    const map = new Map<number, Task[]>();
    for (const t of activeTasks) {
      const w = t.wave ?? 1;
      const list = map.get(w) ?? [];
      list.push(t);
      map.set(w, list);
    }
    return [...map.entries()].sort((a, b) => a[0] - b[0]);
  }, [activeTasks]);

  const mentionGraph = useMemo(
    () =>
      computeMentionEdges(activeEvents, {
        hideInactive,
        expandAll,
        knownAgents: activeAgents.map((a) => a.name),
      }),
    [activeEvents, hideInactive, expandAll, activeAgents],
  );

  const handleExportGif = async () => {
    if (allEvents.length < 2) return;
    const w = 480;
    const h = 270;
    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    const ctx = off.getContext('2d');
    if (!ctx) return;

    const maxFrames = Math.min(60, allEvents.length);
    const step = Math.max(1, (allEvents.length - 1) / Math.max(1, maxFrames - 1));
    const frames: GifFrame[] = [];
    setExportProgress({ active: true, current: 0, total: maxFrames });

    for (let i = 0; i < maxFrames; i++) {
      const evIdx = Math.min(allEvents.length - 1, Math.round(i * step));
      const seq = allEvents[evIdx]!.seq;
      const slice = allEvents.filter((e) => e.seq <= seq);

      if (exportSource === 'workspace') {
        renderLivingWorkspaceFrame(ctx, w, h, { agents: snapshot.baseAgents, tasks: snapshot.baseTasks, events: slice, seq }, scheme, 0);
      } else {
        drawHiveFrame(ctx, w, h, snapshot.baseAgents, snapshot.baseTasks, slice, seq, scheme);
      }
      const img = ctx.getImageData(0, 0, w, h);
      frames.push({ width: w, height: h, rgba: img.data, delayCs: 12 });
      setExportProgress({ active: true, current: i + 1, total: maxFrames });
      await new Promise((r) => setTimeout(r, 0));
    }

    const bytes = encodeGif89a(frames, { width: w, height: h, loop: 0, maxColors: 128 });
    setExportProgress(null);
    triggerGifDownload(bytes, `swarmz-${exportSource}.gif`, (url) => setGifFallbackUrl(url));
  };

  // Helper unused ref silenced safely
  const _unusedCaptureCheck: FrameCaptureHandle | null = null;
  void _unusedCaptureCheck;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="sw-header-row">
        <div style={{ display: 'flex', gap: 4 }}>
          {(['dag', 'hive', 'mentions'] as GraphMode[]).map((m) => (
            <button
              key={m}
              className={`sw-btn ${mode === m ? 'sw-btn-active' : ''}`}
              onClick={() => setMode(m)}
            >
              {m === 'dag' ? 'DAG Waves' : m === 'hive' ? 'Hive Honeycomb' : 'Mentions SVG'}
            </button>
          ))}
        </div>

        {mode === 'mentions' && (
          <div style={{ display: 'flex', gap: 10, fontSize: 11 }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <input
                type="checkbox"
                checked={hideInactive}
                onChange={(e) => setHideInactive(e.target.checked)}
              />
              Hide inactive
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <input
                type="checkbox"
                checked={expandAll}
                onChange={(e) => setExpandAll(e.target.checked)}
              />
              Expand @all
            </label>
          </div>
        )}
      </div>

      <div className="sw-card" style={{ overflowX: 'auto' }}>
        {mode === 'dag' && (
          <div style={{ display: 'flex', gap: 24, alignItems: 'flex-start', minHeight: 220 }}>
            {waves.length === 0 ? (
              <div style={{ color: 'var(--sw-muted-fg)' }}>No DAG tasks planned yet.</div>
            ) : (
              waves.map(([waveNum, waveTasks]) => (
                <div key={waveNum} style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 200 }}>
                  <span className="sw-pill sw-pill-primary">WAVE {waveNum}</span>
                  {waveTasks.map((t) => (
                    <button
                      key={t.id}
                      className="sw-card"
                      style={{
                        textAlign: 'left',
                        cursor: 'pointer',
                        padding: 8,
                        color: 'var(--sw-fg)',
                        font: 'inherit',
                        borderStyle: t.status === 'blocked_upstream' ? 'dashed' : 'solid',
                        borderColor:
                          t.status === 'done'
                            ? 'var(--sw-success)'
                            : t.status === 'failed' || t.status === 'blocked_upstream'
                              ? 'var(--sw-danger)'
                              : t.status === 'hitl_gate' || t.status === 'repair'
                                ? 'var(--sw-warning)'
                                : 'var(--sw-border)',
                      }}
                      onClick={() => onSelectInspector({ kind: 'task', id: t.id, highlightSeq: t.last_seq ?? undefined })}
                    >
                      <div style={{ fontWeight: 700, fontSize: 12, color: 'var(--sw-fg)' }}>{t.id}</div>
                      <div style={{ fontSize: 11, color: 'var(--sw-muted-fg)' }}>{t.title}</div>
                      <div style={{ display: 'flex', gap: 4, marginTop: 4, flexWrap: 'wrap' }}>
                        <span className="sw-pill">{t.status}</span>
                        {t.depends_on.length > 0 && (
                          <span className="sw-pill">deps: {t.depends_on.length}</span>
                        )}
                        {t.last_seq && (
                          <span
                            className="sw-seq-pill"
                            onClick={(e) => {
                              e.stopPropagation();
                              onJumpToSeq(t.last_seq!);
                            }}
                          >
                            #{t.last_seq}
                          </span>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              ))
            )}
          </div>
        )}

        {mode === 'hive' && (
          <canvas
            ref={hiveCanvasRef}
            width={640}
            height={340}
            style={{ width: '100%', maxWidth: 640, height: 'auto', display: 'block', margin: '0 auto' }}
          />
        )}

        {mode === 'mentions' && (
          <svg viewBox="0 0 640 340" style={{ width: '100%', maxWidth: 640, display: 'block', margin: '0 auto' }}>
            <defs>
              <marker id="sw-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" fill="#00e5ff" />
              </marker>
              <filter id="sw-glow" x="-40%" y="-40%" width="180%" height="180%">
                <feGaussianBlur stdDeviation="3.5" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>
            {mentionGraph.edges.map((edge, idx) => {
              const from = mentionGraph.nodes.find((n) => n.id === edge.from);
              const to = mentionGraph.nodes.find((n) => n.id === edge.to);
              if (!from || !to) return null;
              return (
                <g key={idx}>
                  <line
                    x1={from.x}
                    y1={from.y}
                    x2={to.x}
                    y2={to.y}
                    stroke={edge.isBroadcast ? '#8b5cf6' : '#00e5ff'}
                    strokeWidth={Math.min(4, 1.2 + edge.count * 0.6)}
                    strokeDasharray={edge.isBroadcast ? '4 4' : undefined}
                    markerEnd="url(#sw-arrow)"
                  />
                </g>
              );
            })}
            {mentionGraph.nodes.map((node) => {
              const radius = Math.max(26, Math.min(44, node.id.length * 3.8 + 8));
              return (
                <g
                  key={node.id}
                  style={{ cursor: 'pointer' }}
                  onClick={() => onSelectInspector({ kind: 'agent', id: node.id })}
                >
                  <circle cx={node.x} cy={node.y} r={radius + 6} fill="rgba(0, 229, 255, 0.08)" />
                  <circle cx={node.x} cy={node.y} r={radius} fill="var(--sw-panel-2, #101829)" stroke="#00e5ff" strokeWidth={2} />
                  <text x={node.x} y={node.y + 4} textAnchor="middle" fill="var(--sw-fg)" fontSize={node.id.length > 10 ? 9 : 10} fontWeight="bold">
                    {node.id}
                  </text>
                </g>
              );
            })}
          </svg>
        )}
      </div>

      <ReplayControls
        minSeq={minSeq}
        maxSeq={maxSeq}
        events={allEvents}
        cursorSeq={snapshot.replayCursor}
        isPlaying={isPlaying}
        speed={speed}
        pacing={pacing}
        onScrub={(seq) => {
          setIsPlaying(false);
          onSetReplayCursor(seq);
        }}
        onTogglePlay={() => {
          if (!isPlaying && snapshot.replayCursor === null && allEvents.length >= 2) {
            onSetReplayCursor(minSeq);
          }
          setIsPlaying((p) => !p);
        }}
        onSetSpeed={setSpeed}
        onSetPacing={setPacing}
        exportSource={exportSource}
        onExportSourceChange={setExportSource}
        onExportGif={handleExportGif}
        exportingProgress={exportProgress}
      />

      {gifFallbackUrl && (
        <div className="sw-card">
          <div className="sw-header-row" style={{ marginBottom: 6 }}>
            <strong>GIF Export Preview</strong>
            <button className="sw-btn" onClick={() => setGifFallbackUrl(null)}>Close</button>
          </div>
          <img src={gifFallbackUrl} alt="Exported GIF" style={{ maxWidth: '100%' }} />
        </div>
      )}
    </div>
  );
}
