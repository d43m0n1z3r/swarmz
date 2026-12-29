import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Agent, DiffPage, InspectorTarget, SwarmEvent, Task } from '../lib/types';
import type { StudioTransport } from '../transport/sse-client';
import { SideBySideDiffViewer } from './KanbanDiffView';

export interface InspectorDrawerProps {
  target: InspectorTarget | null;
  tasks: Task[];
  agents: Agent[];
  events: SwarmEvent[];
  minSeq: number;
  hasMoreEvents: boolean;
  isReplayMode: boolean;
  readOnlyRemote?: boolean;
  revision?: number;
  transport: StudioTransport;
  onClose: () => void;
  onJumpToSeq: (seq: number) => void;
  onEnsureSeqLoaded: (seq: number) => Promise<boolean>;
  onOpenInHostPane?: (absPath: string) => Promise<{ ok: boolean; unsupported?: boolean; error?: string }>;
  actionBarSlot?: React.ReactNode;
}

function shellQuoteSafe(raw: string): string {
  if (/^[A-Za-z0-9._:-]+$/.test(raw)) return raw;
  return `'${raw.replace(/'/g, `'\\''`)}'`;
}

export function InspectorDrawer({
  target,
  tasks,
  agents,
  events,
  hasMoreEvents,
  isReplayMode,
  readOnlyRemote = false,
  revision = 0,
  transport,
  onClose,
  onJumpToSeq,
  onEnsureSeqLoaded,
  onOpenInHostPane,
  actionBarSlot,
}: InspectorDrawerProps) {
  const [tab, setTab] = useState<'overview' | 'diff' | 'checks' | 'log'>('overview');
  const [diffPage, setDiffPage] = useState<DiffPage | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);
  const [diffError, setDiffError] = useState<string | null>(null);
  const [diffMode, setDiffMode] = useState<'side-by-side' | 'unified'>(
    typeof window !== 'undefined' && window.innerWidth < 520 ? 'unified' : 'side-by-side',
  );
  const [seqNotice, setSeqNotice] = useState<string | null>(null);
  const [highlightedSeq, setHighlightedSeq] = useState<number | null>(null);
  const [copiedToast, setCopiedToast] = useState(false);
  const rowRefs = useRef<Map<number, HTMLDivElement>>(new Map());

  const resolved = useMemo(() => {
    if (!target) return { task: null, agent: null };
    if (target.kind === 'task' || target.kind === 'gate') {
      const task = tasks.find((t) => t.id === target.id) ?? null;
      const agent = task?.owner ? agents.find((a) => a.name === task.owner) ?? null : null;
      return { task, agent };
    }
    if (target.kind === 'agent') {
      const agent = agents.find((a) => a.name === target.id) ?? null;
      const task = agent?.current_task_id
        ? tasks.find((t) => t.id === agent.current_task_id) ?? null
        : null;
      return { task, agent };
    }
    return { task: null, agent: null };
  }, [target, tasks, agents]);

  const filteredEvents = useMemo(() => {
    if (!target) return [];
    if (target.kind === 'event') return events;
    if (target.kind === 'task' || target.kind === 'gate') {
      return events.filter((e) => e.task_id === target.id || e.seq === target.highlightSeq);
    }
    if (target.kind === 'agent') {
      return events.filter((e) => e.actor === target.id || e.seq === target.highlightSeq);
    }
    return events;
  }, [target, events]);

  useEffect(() => {
    if (!resolved.task || (tab !== 'diff' && tab !== 'checks')) return;
    if (diffPage && diffPage.task_id === resolved.task.id) return;
    setDiffLoading(true);
    setDiffError(null);
    transport
      .fetchDiff(resolved.task.id, { offset: 0, limit: 131072 })
      .then((page) => setDiffPage(page))
      .catch((err) => setDiffError(err instanceof Error ? err.message : String(err)))
      .finally(() => setDiffLoading(false));
  }, [resolved.task, tab, diffPage, transport]);

  useEffect(() => {
    setDiffPage(null);
    setDiffError(null);
  }, [resolved.task?.id]);

  useEffect(() => {
    const seq = target?.highlightSeq;
    if (!seq) return;
    setTab('log');
    setHighlightedSeq(seq);
    setSeqNotice(null);

    const run = async () => {
      const exists = events.some((e) => e.seq === seq);
      if (!exists && hasMoreEvents) {
        setSeqNotice(`Fetching earlier events to reach #${seq}...`);
        const found = await onEnsureSeqLoaded(seq);
        setSeqNotice(found ? null : `Event #${seq} not found in run log`);
      } else if (!exists) {
        setSeqNotice(`Event #${seq} not found in run log`);
      }
      setTimeout(() => {
        const el = rowRefs.current.get(seq);
        if (el) {
          const reduced =
            typeof window !== 'undefined' &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          el.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
        }
      }, 60);
    };
    run();
  }, [target?.highlightSeq]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!target) return null;

  const task = resolved.task;
  const agent = resolved.agent;
  const outOfLease = diffPage?.out_of_lease ?? [];

  const attachCmd = agent?.handle?.tmux_session
    ? `tmux attach-session -t ${shellQuoteSafe(agent.handle.tmux_session)}`
    : agent
      ? `node scripts/swarmz.mjs attach --agent ${shellQuoteSafe(agent.name)}`
      : null;

  const isOrphaned = agent?.status === 'orphaned' || task?.status === 'orphaned';
  const dirty = agent?.isolation?.dirty_files;

  const handleCopyAttach = async () => {
    if (!attachCmd) return;
    try {
      await navigator.clipboard.writeText(attachCmd);
      setCopiedToast(true);
      setTimeout(() => setCopiedToast(false), 1800);
    } catch {
      // Fallback selectable <input> already visible
    }
  };

  return (
    <aside className="sw-drawer" aria-label="Inspector Drawer">
      <div
        style={{
          padding: '8px 12px',
          borderBottom: '1px solid var(--sw-border)',
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
        }}
      >
        <div className="sw-header-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
            <span className="sw-pill sw-pill-primary">{target.kind}</span>
            <strong style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {target.id}
            </strong>
          </div>
          <button className="sw-btn" onClick={onClose} aria-label="Close Inspector">
            ×
          </button>
        </div>

        {outOfLease.length > 0 && (
          <div className="sw-pill sw-pill-warning" style={{ whiteSpace: 'normal' }}>
            out_of_lease: {outOfLease.join(', ')}
          </div>
        )}

        {isOrphaned && (
          <div
            style={{
              padding: 6,
              border: '1px solid var(--sw-danger)',
              background: 'rgba(255, 42, 109, 0.1)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 6,
              fontSize: 11,
            }}
          >
            <span>
              Orphaned{dirty ? ` (+${dirty.added} ~${dirty.modified} -${dirty.deleted})` : ''}
            </span>
            <div style={{ display: 'flex', gap: 4 }}>
              <button
                className="sw-btn"
                disabled={isReplayMode || readOnlyRemote}
                onClick={() =>
                  transport.sendControl({
                    action: 'requeue_orphan',
                    target: { task_id: task?.id, agent: agent?.name },
                    expected_revision: revision,
                  })
                }
              >
                Requeue
              </button>
              <button
                className="sw-btn sw-pill-danger"
                disabled={isReplayMode || readOnlyRemote}
                onClick={() =>
                  transport.sendControl({
                    action: 'kill',
                    target: { task_id: task?.id, agent: agent?.name },
                    expected_revision: revision,
                  })
                }
              >
                Kill
              </button>
            </div>
          </div>
        )}

        <div style={{ display: 'flex', gap: 4 }}>
          {(['overview', 'diff', 'checks', 'log'] as const).map((t) => (
            <button
              key={t}
              className={`sw-btn ${tab === t ? 'sw-btn-active' : ''}`}
              onClick={() => setTab(t)}
            >
              {t === 'log' ? 'Log (#seq)' : t[0]!.toUpperCase() + t.slice(1)}
            </button>
          ))}
        </div>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
        {tab === 'overview' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12 }}>
            {task && (
              <>
                <div><strong>Title:</strong> {task.title}</div>
                <div><strong>Status:</strong> <span className="sw-pill">{task.status}</span></div>
                <div><strong>Wave:</strong> W{task.wave} · <strong>Attempts:</strong> {task.attempts}/{task.max_attempts}</div>
                <div><strong>Isolation:</strong> {task.isolation?.mode ?? 'inherit'}{task.isolation?.branch ? ` (${task.isolation.branch})` : ''}</div>
                <div><strong>Leases:</strong> {task.leases?.length ? task.leases.join(', ') : 'none (read-only)'}</div>
                {task.artifact_path && <div><strong>Artifact:</strong> <code>{task.artifact_path}</code></div>}
              </>
            )}
            {agent && (
              <>
                <div><strong>Agent:</strong> {agent.name} ({agent.role})</div>
                <div><strong>Driver:</strong> {agent.handle?.driver ?? agent.handle?.adapter ?? 'cli'} · <strong>Model:</strong> {agent.model ?? 'n/a'}</div>
                <div><strong>Activity:</strong> {agent.activity?.label ?? agent.status}</div>
                {agent.handle?.pid && <div><strong>PID:</strong> {agent.handle.pid}</div>}
              </>
            )}
            {!task && !agent && (
              <div style={{ color: 'var(--sw-muted-fg)' }}>Inspecting {target.kind}: {target.id}</div>
            )}
          </div>
        )}

        {tab === 'diff' && (
          task?.isolation?.worktree_path ? (
            <SideBySideDiffViewer
              diffPage={diffPage}
              loading={diffLoading}
              error={diffError}
              mode={diffMode}
              onLoadMore={() => {
                if (diffPage?.next_offset !== null && diffPage?.next_offset !== undefined) {
                  setDiffLoading(true);
                  transport
                    .fetchDiff(task.id, { offset: diffPage.next_offset, limit: 131072 })
                    .then((next) =>
                      setDiffPage((prev) => (prev ? { ...next, diff: prev.diff + next.diff } : next)),
                    )
                    .finally(() => setDiffLoading(false));
                }
              }}
              onToggleMode={() => setDiffMode((m) => (m === 'side-by-side' ? 'unified' : 'side-by-side'))}
            />
          ) : (
            <div style={{ color: 'var(--sw-muted-fg)', fontSize: 12 }}>No worktree assigned yet.</div>
          )
        )}

        {tab === 'checks' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12 }}>
            {task?.verification ? (
              <>
                <div><strong>Command:</strong> <code>{task.verification.command ?? 'none'}</code></div>
                <div>
                  <strong>Exit code:</strong>{' '}
                  <span
                    className={`sw-pill ${
                      task.verification.last_exit_code === 0
                        ? 'sw-pill-success'
                        : task.verification.last_exit_code !== null
                          ? 'sw-pill-danger'
                          : ''
                    }`}
                  >
                    {task.verification.last_exit_code ?? 'pending'}
                  </span>
                </div>
                <div><strong>Verifier verdict:</strong> {task.verification.verifier_verdict ?? 'pending'}</div>
                {diffPage?.verify_log_tail?.tail_content ? (
                  <pre className="sw-code-block">{diffPage.verify_log_tail.tail_content}</pre>
                ) : (
                  <div style={{ color: 'var(--sw-muted-fg)' }}>No verify.log recorded yet.</div>
                )}
              </>
            ) : (
              <div style={{ color: 'var(--sw-muted-fg)' }}>No verification command configured.</div>
            )}
          </div>
        )}

        {tab === 'log' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {seqNotice && <div className="sw-pill sw-pill-warning">{seqNotice}</div>}
            {filteredEvents.map((ev) => (
              <div
                key={ev.seq}
                ref={(el) => {
                  if (el) rowRefs.current.set(ev.seq, el);
                  else rowRefs.current.delete(ev.seq);
                }}
                style={{
                  padding: '6px 8px',
                  fontSize: 11,
                  background: 'var(--sw-bg)',
                  border:
                    highlightedSeq === ev.seq
                      ? '2px solid var(--sw-primary)'
                      : '1px solid var(--sw-border)',
                }}
              >
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  <button className="sw-seq-pill" onClick={() => onJumpToSeq(ev.seq)}>
                    #{ev.seq}
                  </button>
                  <strong>{ev.type}</strong>
                  <span style={{ color: 'var(--sw-muted-fg)' }}>{ev.actor}</span>
                  <span className="sw-pill">{ev.provenance}</span>
                </div>
                <pre className="sw-code-block" style={{ marginTop: 4, fontSize: 10 }}>
                  {JSON.stringify(ev.data)}
                </pre>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Footer: Open in tmux / attach escape hatch (no embedded PTY input, ADR-004) */}
      <div
        style={{
          padding: '8px 12px',
          borderTop: '1px solid var(--sw-border)',
          fontSize: 11,
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
        }}
      >
        {onOpenInHostPane && task?.artifact_path && (
          <button
            className="sw-btn"
            onClick={() => onOpenInHostPane(task.artifact_path!)}
          >
            Open Artifact in Host Pane
          </button>
        )}
        {attachCmd ? (
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <input
              type="text"
              readOnly
              value={attachCmd}
              aria-label="Open in tmux attach command"
              onFocus={(e) => e.currentTarget.select()}
              style={{
                flex: 1,
                minWidth: 0,
                background: 'var(--sw-bg)',
                color: 'var(--sw-code-fg)',
                border: '1px solid var(--sw-border)',
                padding: '3px 6px',
                fontFamily: 'var(--sw-font-mono)',
                fontSize: 11,
              }}
            />
            <button className="sw-btn" onClick={handleCopyAttach}>
              {copiedToast ? 'Copied' : agent?.handle?.tmux_session ? 'Open in tmux' : 'Copy attach'}
            </button>
          </div>
        ) : (
          <span style={{ color: 'var(--sw-muted-fg)' }}>
            {actionBarSlot ?? 'Select an agent to copy its attach command.'}
          </span>
        )}
      </div>
    </aside>
  );
}
