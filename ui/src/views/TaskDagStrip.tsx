import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Agent, InspectorTarget, SwarmEvent, Task } from '../lib/types';
import { encodeGif89a, triggerGifDownload, type GifFrame } from '../lib/gif';
import { renderLivingWorkspaceFrame } from './LivingWorkspace';

export interface TaskDagStripProps {
  tasks: Task[];
  agents: Agent[];
  events: SwarmEvent[];
  minSeq: number;
  maxSeq: number;
  replayCursor: number | null;
  scheme: 'light' | 'dark';
  selectedTarget: InspectorTarget | null;
  onSelectTask: (task: Task) => void;
  onJumpToSeq: (seq: number) => void;
  onSetReplayCursor: (seq: number | null) => void;
}

const SEGMENTS = 12;
const SPEEDS = [0.5, 1, 2, 4] as const;

function displayTaskStatus(task: Task): { label: string; cls: string } {
  if (task.status === 'done') return { label: 'Done', cls: 'is-done' };
  if (
    task.status === 'hitl_gate' ||
    (task.status === 'verifying' && task.verification?.last_exit_code === 0)
  ) {
    return { label: 'Ready to Merge', cls: 'is-ready' };
  }
  if (task.status === 'running' || task.status === 'claimed' || task.status === 'repair') {
    return { label: task.status === 'repair' ? 'Repairing' : 'Running', cls: 'is-running' };
  }
  if (task.status === 'verifying') return { label: 'Verifying', cls: 'is-verifying' };
  if (
    task.status === 'failed' ||
    task.status === 'blocked_upstream' ||
    task.status === 'stalled' ||
    task.status === 'orphaned'
  ) {
    return { label: task.status.replace('_', ' '), cls: 'is-danger' };
  }
  return { label: 'Queued', cls: 'is-queued' };
}

function getWorktreeShort(task: Task): string | null {
  if (task.isolation?.worktree_path) {
    const leaf = task.isolation.worktree_path.split('/').filter(Boolean).pop();
    return leaf ? `wt/${leaf}` : null;
  }
  if (task.isolation?.branch) {
    const leaf = task.isolation.branch.split('/').filter(Boolean).pop();
    return leaf ? `wt/${leaf}` : null;
  }
  return null;
}

export function TaskDagStrip({
  tasks,
  agents,
  events,
  minSeq,
  maxSeq,
  replayCursor,
  scheme,
  selectedTarget,
  onSelectTask,
  onJumpToSeq,
  onSetReplayCursor,
}: TaskDagStripProps) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [speedIdx, setSpeedIdx] = useState(1); // default 1x
  const [exportState, setExportState] = useState<{ current: number; total: number } | null>(null);
  const [edges, setEdges] = useState<Array<{ x1: number; y1: number; x2: number; y2: number; active: boolean }>>([]);
  const [svgSize, setSvgSize] = useState({ w: 0, h: 0 });

  const canvasRef = useRef<HTMLDivElement | null>(null);
  const nodeRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const speed = SPEEDS[speedIdx] ?? 1;
  const isLive = replayCursor === null;
  const canReplay = events.length >= 2 && maxSeq > minSeq;
  const effectiveSeq = replayCursor ?? maxSeq;

  const waves = useMemo(() => {
    const map = new Map<number, Task[]>();
    for (const t of tasks) {
      const w = t.wave ?? 1;
      const arr = map.get(w) ?? [];
      arr.push(t);
      map.set(w, arr);
    }
    return [...map.entries()].sort((a, b) => a[0] - b[0]);
  }, [tasks]);

  // Real playback across event ledger
  useEffect(() => {
    if (!isPlaying || !canReplay) return;
    const curr = replayCursor ?? minSeq;
    const idx = events.findIndex((e) => e.seq >= curr);
    if (idx === -1 || idx >= events.length - 1) {
      setIsPlaying(false);
      return;
    }
    const nextEv = events[idx + 1]!;
    const timer = window.setTimeout(() => onSetReplayCursor(nextEv.seq), 550 / speed);
    return () => clearTimeout(timer);
  }, [isPlaying, canReplay, replayCursor, events, minSeq, speed, onSetReplayCursor]);

  // Measure real DOM node coordinates for Bezier DAG connectors
  const recomputeEdges = () => {
    const root = canvasRef.current;
    if (!root) return;
    const rootRect = root.getBoundingClientRect();
    const nextEdges: Array<{ x1: number; y1: number; x2: number; y2: number; active: boolean }> = [];
    for (const task of tasks) {
      const toEl = nodeRefs.current.get(task.id);
      if (!toEl) continue;
      const toRect = toEl.getBoundingClientRect();
      for (const depId of task.depends_on ?? []) {
        const fromEl = nodeRefs.current.get(depId);
        if (!fromEl) continue;
        const fromRect = fromEl.getBoundingClientRect();
        const depTask = tasks.find((t) => t.id === depId);
        const active =
          depTask?.status === 'done' ||
          depTask?.status === 'verifying' ||
          depTask?.status === 'running' ||
          task.status === 'running';
        nextEdges.push({
          x1: fromRect.right - rootRect.left,
          y1: fromRect.top + fromRect.height / 2 - rootRect.top,
          x2: toRect.left - rootRect.left,
          y2: toRect.top + toRect.height / 2 - rootRect.top,
          active,
        });
      }
    }
    setSvgSize({ w: Math.max(1, rootRect.width), h: Math.max(1, rootRect.height) });
    setEdges(nextEdges);
  };

  useLayoutEffect(() => {
    recomputeEdges();
    const root = canvasRef.current;
    if (!root || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => recomputeEdges());
    ro.observe(root);
    return () => ro.disconnect();
  }, [tasks, waves.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const filledSegments = useMemo(() => {
    if (!canReplay || isLive) return SEGMENTS;
    const ratio = (effectiveSeq - minSeq) / Math.max(1, maxSeq - minSeq);
    return Math.max(1, Math.min(SEGMENTS, Math.round(ratio * SEGMENTS)));
  }, [canReplay, isLive, effectiveSeq, minSeq, maxSeq]);

  const handleSegmentClick = (idx: number) => {
    if (!canReplay) return;
    setIsPlaying(false);
    if (idx >= SEGMENTS - 1) {
      onSetReplayCursor(null);
      return;
    }
    const frac = idx / Math.max(1, SEGMENTS - 1);
    const evIdx = Math.min(events.length - 1, Math.max(0, Math.round(frac * (events.length - 1))));
    onSetReplayCursor(events[evIdx]!.seq);
  };

  const handleExportGif = async () => {
    if (events.length < 2 || exportState) return;
    const w = 480;
    const h = 270;
    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    const ctx = off.getContext('2d');
    if (!ctx) return;

    const maxFrames = Math.min(48, events.length);
    const step = Math.max(1, (events.length - 1) / Math.max(1, maxFrames - 1));
    const frames: GifFrame[] = [];
    setExportState({ current: 0, total: maxFrames });

    for (let i = 0; i < maxFrames; i++) {
      const evIdx = Math.min(events.length - 1, Math.round(i * step));
      const seq = events[evIdx]!.seq;
      const slice = events.filter((e) => e.seq <= seq);
      renderLivingWorkspaceFrame(ctx, w, h, { agents, tasks, events: slice, seq }, scheme, i * 0.25);
      const img = ctx.getImageData(0, 0, w, h);
      frames.push({ width: w, height: h, rgba: img.data, delayCs: 12 });
      setExportState({ current: i + 1, total: maxFrames });
      await new Promise((r) => setTimeout(r, 0));
    }

    const bytes = encodeGif89a(frames, { width: w, height: h, loop: 0, maxColors: 128 });
    setExportState(null);
    triggerGifDownload(bytes, 'swarmz-ops-bunker.gif');
  };

  return (
    <section className="sw-panel sw-dag-panel" aria-label="Task DAG and Replay">
      <div className="sw-panel-header">
        <span>TASK DAG &amp; REPLAY</span>
        {tasks.length > 0 && (
          <span className="sw-panel-meta">
            {tasks.length} tasks · {waves.length} wave{waves.length === 1 ? '' : 's'}
          </span>
        )}
      </div>

      <div ref={canvasRef} className="sw-dag-canvas">
        {edges.length > 0 && svgSize.w > 0 && (
          <svg
            className="sw-dag-svg"
            width={svgSize.w}
            height={svgSize.h}
            viewBox={`0 0 ${svgSize.w} ${svgSize.h}`}
            aria-hidden="true"
          >
            {edges.map((e, i) => {
              const mx = (e.x1 + e.x2) / 2;
              const d = `M ${e.x1} ${e.y1} C ${mx} ${e.y1}, ${mx} ${e.y2}, ${e.x2} ${e.y2}`;
              return (
                <g key={i}>
                  <path
                    d={d}
                    fill="none"
                    stroke={e.active ? 'rgba(0, 229, 255, 0.35)' : 'rgba(139, 148, 158, 0.2)'}
                    strokeWidth={e.active ? 4 : 1.5}
                  />
                  <path
                    d={d}
                    fill="none"
                    stroke={e.active ? '#00e5ff' : '#334155'}
                    strokeWidth={1.6}
                  />
                  <circle cx={e.x2} cy={e.y2} r={2.5} fill={e.active ? '#00e5ff' : '#475569'} />
                </g>
              );
            })}
          </svg>
        )}

        {waves.length === 0 ? (
          <div className="sw-dag-empty">
            No DAG tasks planned yet. Run <code>swarmz plan --file &lt;plan.json&gt;</code>.
          </div>
        ) : (
          <div className="sw-dag-waves">
            {waves.map(([waveNum, waveTasks]) => (
              <div key={waveNum} className="sw-dag-wave-col">
                {waveTasks.map((task) => {
                  const st = displayTaskStatus(task);
                  const isSelected =
                    (selectedTarget?.kind === 'task' || selectedTarget?.kind === 'gate') &&
                    selectedTarget.id === task.id;
                  const wtTag = getWorktreeShort(task);
                  const taskEvents = events.filter((e) => e.task_id === task.id).slice(-2);

                  return (
                    <button
                      key={task.id}
                      ref={(el) => {
                        if (el) nodeRefs.current.set(task.id, el);
                        else nodeRefs.current.delete(task.id);
                      }}
                      type="button"
                      className={`sw-dag-node ${st.cls} ${isSelected ? 'is-selected' : ''}`}
                      onClick={() => onSelectTask(task)}
                    >
                      <div className="sw-dag-node-title">{task.id}</div>
                      <div className="sw-dag-node-bottom">
                        <span className={`sw-dag-node-status ${st.cls}`}>{st.label}</span>
                        <span className="sw-dag-node-chips">
                          {taskEvents.map((ev) => (
                            <span
                              key={ev.seq}
                              className="sw-dag-seq"
                              onClick={(e) => {
                                e.stopPropagation();
                                onJumpToSeq(ev.seq);
                              }}
                            >
                              #{ev.seq}
                            </span>
                          ))}
                          {wtTag && taskEvents.length === 0 && (
                            <span className="sw-iso-tag">{wtTag}</span>
                          )}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Segmented Green Replay Bar */}
      <div className="sw-replay-bar">
        <button
          type="button"
          className="sw-replay-btn"
          disabled={!canReplay}
          aria-label={isPlaying ? 'Pause replay' : 'Play replay'}
          onClick={() => {
            if (!isPlaying && isLive && canReplay) {
              onSetReplayCursor(minSeq);
            }
            setIsPlaying((p) => !p);
          }}
        >
          {isPlaying ? '❚❚' : '▶'}
        </button>

        <div className="sw-segment-track" role="slider" aria-label="Replay progress" aria-valuemin={minSeq} aria-valuemax={maxSeq} aria-valuenow={effectiveSeq}>
          {Array.from({ length: SEGMENTS }).map((_, i) => (
            <button
              key={i}
              type="button"
              disabled={!canReplay}
              className={`sw-segment ${i < filledSegments ? (isLive ? 'is-filled' : 'is-replay') : ''}`}
              onClick={() => handleSegmentClick(i)}
              title={canReplay ? `Scrub to segment ${i + 1}/${SEGMENTS}` : 'Need >= 2 events to replay'}
            />
          ))}
        </div>

        <button
          type="button"
          className={`sw-replay-live ${isLive ? 'is-live' : 'is-replay'}`}
          title={isLive ? 'Following live events' : 'Return to Live'}
          onClick={() => {
            setIsPlaying(false);
            onSetReplayCursor(null);
          }}
        >
          {isLive ? 'LIVE' : `LIVE (#${effectiveSeq})`}
        </button>

        <span className="sw-replay-sep" />

        <button
          type="button"
          className="sw-replay-btn"
          onClick={() => setSpeedIdx((i) => (i + 1) % SPEEDS.length)}
          title="Cycle replay speed"
        >
          {speed}×
        </button>

        <button
          type="button"
          className="sw-replay-export"
          disabled={events.length < 2 || Boolean(exportState)}
          onClick={handleExportGif}
        >
          {exportState ? `GIF ${exportState.current}/${exportState.total}` : 'EXPORT GIF'}
        </button>
      </div>
    </section>
  );
}
