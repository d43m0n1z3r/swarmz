import type { SwarmEvent } from '../lib/types';

export type ReplayPacing = 'even' | 'realtime';
export type ReplaySpeed = 0.5 | 1 | 2 | 4 | 8;

export interface ReplayControlsProps {
  minSeq: number;
  maxSeq: number;
  events: SwarmEvent[];
  cursorSeq: number | null;
  isPlaying: boolean;
  speed: ReplaySpeed;
  pacing: ReplayPacing;
  onScrub: (seq: number | null) => void;
  onTogglePlay: () => void;
  onSetSpeed: (speed: ReplaySpeed) => void;
  onSetPacing: (pacing: ReplayPacing) => void;
  exportSource: 'graph' | 'workspace';
  onExportSourceChange: (src: 'graph' | 'workspace') => void;
  onExportGif: () => Promise<void>;
  exportingProgress: { active: boolean; current: number; total: number } | null;
}

export function ReplayBanner({
  cursorSeq,
  onReturnToLive,
}: {
  cursorSeq: number;
  onReturnToLive: () => void;
}) {
  return (
    <div className="sw-replay-banner" role="status" aria-live="polite">
      <span>
        Viewing <strong>#{cursorSeq}</strong> (paused) — replay history active
      </span>
      <button className="sw-btn sw-btn-active" onClick={onReturnToLive}>
        Return to Live
      </button>
    </div>
  );
}

const SPEEDS: ReplaySpeed[] = [0.5, 1, 2, 4, 8];

export function ReplayControls({
  minSeq,
  maxSeq,
  events,
  cursorSeq,
  isPlaying,
  speed,
  pacing,
  onScrub,
  onTogglePlay,
  onSetSpeed,
  onSetPacing,
  exportSource,
  onExportSourceChange,
  onExportGif,
  exportingProgress,
}: ReplayControlsProps) {
  const canReplay = events.length >= 2 && maxSeq > minSeq;
  const effectiveSeq = cursorSeq ?? maxSeq;

  const stepSeq = (dir: -1 | 1) => {
    if (events.length === 0) return;
    const idx = events.findIndex((e) => e.seq >= effectiveSeq);
    const currentIdx = idx === -1 ? events.length - 1 : idx;
    const nextIdx = Math.max(0, Math.min(events.length - 1, currentIdx + dir));
    onScrub(events[nextIdx]!.seq);
  };

  return (
    <div
      className="sw-card"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        flexWrap: 'wrap',
        padding: '8px 10px',
      }}
      aria-label="Session Replay Controls"
    >
      <div style={{ display: 'flex', gap: 4 }}>
        <button className="sw-btn" disabled={!canReplay} onClick={() => onScrub(minSeq)} title="Start">
          |&lt;
        </button>
        <button className="sw-btn" disabled={!canReplay} onClick={() => stepSeq(-1)} title="Step back">
          &lt;
        </button>
        <button className="sw-btn sw-btn-active" disabled={!canReplay} onClick={onTogglePlay}>
          {isPlaying ? 'Pause' : 'Play'}
        </button>
        <button className="sw-btn" disabled={!canReplay} onClick={() => stepSeq(1)} title="Step forward">
          &gt;
        </button>
      </div>

      <input
        type="range"
        min={Math.max(0, minSeq)}
        max={Math.max(minSeq + 1, maxSeq)}
        value={effectiveSeq}
        disabled={!canReplay}
        aria-label="Replay sequence scrubber"
        style={{ flex: '1 1 140px', accentColor: 'var(--sw-primary)' }}
        onChange={(e) => onScrub(Number(e.target.value))}
      />

      <span className="sw-pill">#{effectiveSeq} / #{maxSeq}</span>

      <button
        className={`sw-btn ${cursorSeq === null ? 'sw-pill-success' : ''}`}
        onClick={() => onScrub(null)}
      >
        <span className={`sw-dot ${cursorSeq === null ? 'sw-dot-success' : 'sw-dot-warning'}`} />{' '}
        {cursorSeq === null ? 'Live' : 'Return to Live'}
      </button>

      <select
        className="sw-btn"
        aria-label="Replay pacing"
        value={pacing}
        onChange={(e) => onSetPacing(e.target.value as ReplayPacing)}
      >
        <option value="even">Even</option>
        <option value="realtime">Real-time</option>
      </select>

      <select
        className="sw-btn"
        aria-label="Replay speed"
        value={speed}
        onChange={(e) => onSetSpeed(Number(e.target.value) as ReplaySpeed)}
      >
        {SPEEDS.map((s) => (
          <option key={s} value={s}>
            {s}×
          </option>
        ))}
      </select>

      <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
        <select
          className="sw-btn"
          aria-label="GIF export source"
          value={exportSource}
          onChange={(e) => onExportSourceChange(e.target.value as 'graph' | 'workspace')}
        >
          <option value="graph">Graph (Hive)</option>
          <option value="workspace">Ops Bunker</option>
        </select>
        <button
          className="sw-btn"
          disabled={!canReplay || Boolean(exportingProgress?.active)}
          title={!canReplay ? 'Need >= 2 events to export GIF' : 'Export animated GIF89a'}
          onClick={onExportGif}
        >
          {exportingProgress?.active
            ? `Exporting ${exportingProgress.current}/${exportingProgress.total}…`
            : 'Export GIF'}
        </button>
      </div>
    </div>
  );
}
