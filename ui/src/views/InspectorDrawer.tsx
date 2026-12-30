import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Agent, DiffPage, InspectorTarget, SwarmEvent, Task } from '../lib/types';
import type { ControlRequest, ControlResponse, StudioTransport } from '../transport/sse-client';
import type { ContextBlock, McpHostCapabilities } from '../transport/mcp-client';
import { parseUnifiedDiffToSideBySide, SideBySideDiffViewer } from './KanbanDiffView';
import { assertSteeringAllowed, ConfirmActionModal } from './SteeringBar';

export interface InspectorDrawerProps {
  target: InspectorTarget | null;
  tasks: Task[];
  agents: Agent[];
  events: SwarmEvent[];
  minSeq: number;
  hasMoreEvents: boolean;
  isReplayMode: boolean;
  replaySeq?: number | null;
  readOnlyRemote?: boolean;
  revision?: number;
  draftText?: string;
  capabilities?: McpHostCapabilities;
  transport: StudioTransport;
  onDraftChange?: (targetKey: string, text: string) => void;
  onSendControl?: (cmd: ControlRequest) => Promise<ControlResponse>;
  onSendMessage?: (text: string) => Promise<{ ok: boolean; error?: string }>;
  onUpdateModelContext?: (blocks: ContextBlock[]) => Promise<{ ok: boolean; error?: string }>;
  onJumpToLive?: () => void;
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

type ModalKind = 'approve' | 'reject' | 'kill' | 'raise_budget' | 'retry' | null;

export function InspectorDrawer({
  target,
  tasks,
  agents,
  events,
  hasMoreEvents,
  isReplayMode,
  replaySeq = null,
  readOnlyRemote = false,
  revision = 0,
  draftText = '',
  capabilities,
  transport,
  onDraftChange,
  onSendControl,
  onSendMessage,
  onUpdateModelContext,
  onClose,
  onJumpToSeq,
  onEnsureSeqLoaded,
  onOpenInHostPane,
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
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'info' | 'warning' | 'danger'; text: string } | null>(null);
  const [modal, setModal] = useState<ModalKind>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [rejectNote, setRejectNote] = useState('');
  const [budgetTokens, setBudgetTokens] = useState('750000');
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
        : tasks.find((t) => t.owner === target.id) ?? null;
      return { task, agent };
    }
    return { task: null, agent: null };
  }, [target, tasks, agents]);

  const task = resolved.task;
  const agent = resolved.agent;
  const targetKey = task?.id ?? agent?.name ?? 'global';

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

  // Auto-fetch diff & verify.log tail for ANY selected task (including lease mode)
  useEffect(() => {
    if (!task) return;
    if (tab !== 'overview' && tab !== 'diff' && tab !== 'checks') return;
    if (diffPage && diffPage.task_id === task.id) return;
    setDiffLoading(true);
    setDiffError(null);
    transport
      .fetchDiff(task.id, { offset: 0, limit: 131072 })
      .then((page) => setDiffPage(page))
      .catch((err) => setDiffError(err instanceof Error ? err.message : String(err)))
      .finally(() => setDiffLoading(false));
  }, [task?.id, tab, diffPage, transport]);

  useEffect(() => {
    setDiffPage(null);
    setDiffError(null);
    setMoreOpen(false);
  }, [task?.id, agent?.name]);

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

  const parsedPreviewFiles = useMemo(
    () => (diffPage?.diff ? parseUnifiedDiffToSideBySide(diffPage.diff) : []),
    [diffPage?.diff],
  );

  const diffStats = useMemo(() => {
    if (parsedPreviewFiles.length > 0) {
      let added = 0;
      let deleted = 0;
      for (const f of parsedPreviewFiles) {
        added += f.added;
        deleted += f.deleted;
      }
      return { added, modified: parsedPreviewFiles.length, deleted };
    }
    const dirty = agent?.isolation?.dirty_files;
    if (dirty) return dirty;
    return null;
  }, [parsedPreviewFiles, agent?.isolation?.dirty_files]);

  const latestVerifyEvent = useMemo(() => {
    if (!task) return null;
    for (let i = events.length - 1; i >= 0; i--) {
      const ev = events[i]!;
      if (ev.type === 'verification_result' && ev.task_id === task.id) return ev;
    }
    return null;
  }, [events, task]);

  const verifyOutOfLease = useMemo(() => {
    const fromDiff = diffPage?.out_of_lease ?? [];
    if (fromDiff.length > 0) return fromDiff;
    const raw = latestVerifyEvent?.data?.out_of_lease;
    return Array.isArray(raw) ? (raw as string[]) : [];
  }, [diffPage?.out_of_lease, latestVerifyEvent]);

  if (!target) {
    return (
      <aside className="sw-drawer sw-drawer-empty" aria-label="Inspector Drawer">
        <div className="sw-drawer-inner">
          <div className="sw-drawer-header">
            <strong className="sw-drawer-title">INSPECTOR</strong>
          </div>
          <div className="sw-drawer-body" style={{ color: 'var(--sw-muted-fg)', fontSize: 12 }}>
            Select an agent from <strong>FLEET</strong> or a task from <strong>TASK DAG</strong> to inspect provenance, diffs, logs, and steering controls.
          </div>
        </div>
      </aside>
    );
  }

  const outOfLease = diffPage?.out_of_lease ?? [];
  const attachCmd = agent?.handle?.tmux_session
    ? `tmux attach-session -t ${shellQuoteSafe(agent.handle.tmux_session)}`
    : agent
      ? `swarmz attach --agent ${shellQuoteSafe(agent.name)}`
      : null;
  const isOrphaned = agent?.status === 'orphaned' || task?.status === 'orphaned';
  const isPaused = agent?.status === 'paused' || task?.status === 'paused';

  const guard = assertSteeringAllowed(isReplayMode ? 'replay' : 'live', readOnlyRemote);
  const steerDisabled = !guard.allowed || pendingKey !== null || !onSendControl;

  const dispatch = async (cmd: Omit<ControlRequest, 'expected_revision' | 'idempotency_key'>) => {
    if (!onSendControl) return null;
    const check = assertSteeringAllowed(isReplayMode ? 'replay' : 'live', readOnlyRemote);
    if (!check.allowed) {
      setNotice({ tone: 'warning', text: check.message });
      return null;
    }
    const key = pendingKey ?? `ui-${crypto.randomUUID().slice(0, 12)}`;
    setPendingKey(key);
    setNotice(null);
    try {
      const res = await onSendControl({
        ...cmd,
        expected_revision: revision,
        idempotency_key: key,
      });
      if (res.conflict) {
        setNotice({
          tone: 'warning',
          text: `State changed (rev ${revision} -> ${res.current_revision}). Refreshed.`,
        });
      } else if (!res.ok) {
        setNotice({ tone: 'danger', text: res.message ?? 'Control failed' });
      } else {
        setNotice({
          tone: 'info',
          text: res.deduplicated ? `Deduplicated (${cmd.action})` : `Queued ${cmd.action}`,
        });
      }
      return res;
    } finally {
      setPendingKey(null);
    }
  };

  const handleCopyAttach = async () => {
    if (!attachCmd) return;
    try {
      await navigator.clipboard.writeText(attachCmd);
      setCopiedToast(true);
      setNotice({ tone: 'info', text: `Copied: ${attachCmd}` });
      setTimeout(() => setCopiedToast(false), 1800);
    } catch {
      setNotice({ tone: 'info', text: `Run: ${attachCmd}` });
    }
  };

  const handleSteerSubmit = async () => {
    const trimmed = draftText.trim();
    if (!trimmed || steerDisabled) return;
    const res = await dispatch({
      action: 'steer',
      target: { task_id: task?.id, agent: agent?.name },
      payload: { instruction: trimmed, timing: 'next_turn' },
    });
    if (res?.ok && onDraftChange) onDraftChange(targetKey, '');
  };

  const dirtyText = diffStats
    ? `+${diffStats.added} ~${diffStats.modified} -${diffStats.deleted}`
    : 'clean';

  const isoPathLabel =
    task?.isolation?.worktree_path
      ? `${task.isolation.mode ?? 'branch'} · ${task.isolation.worktree_path}`
      : task?.isolation?.branch
        ? `branch · ${task.isolation.branch}`
        : task?.leases?.length
          ? `lease · ${task.leases.join(', ')}`
          : agent?.role === 'verifier'
            ? 'read-only'
            : task?.isolation?.mode ?? agent?.isolation?.mode ?? 'inherit';

  const headerTitle =
    target.kind === 'event'
      ? `Event #${target.highlightSeq ?? target.id.replace(/^seq-/, '')}`
      : task?.id ?? agent?.name ?? target.id;
  const firstFile = parsedPreviewFiles[0] ?? null;

  return (
    <aside className="sw-drawer" aria-label="Inspector Drawer">
      <div className="sw-drawer-inner">
        {/* Header */}
        <div className="sw-drawer-header">
          <div className="sw-drawer-title-row">
            <strong className="sw-drawer-title" title={headerTitle}>
              {headerTitle}
            </strong>
            <button type="button" className="sw-drawer-close" onClick={onClose} aria-label="Close Inspector">
              ×
            </button>
          </div>

          <div className="sw-drawer-meta-row">
            <span className="sw-drawer-iso-path" title={isoPathLabel}>
              {isoPathLabel}
            </span>
            {diffStats && (
              <span className="sw-diff-stats">
                <span className="sw-stat-add">+{diffStats.added}</span>{' '}
                <span className="sw-stat-mod">~{diffStats.modified}</span>{' '}
                <span className="sw-stat-del">-{diffStats.deleted}</span>
              </span>
            )}
          </div>

          {outOfLease.length > 0 && (
            <div className="sw-pill sw-pill-warning" style={{ whiteSpace: 'normal', fontSize: 10 }}>
              out_of_lease: {outOfLease.join(', ')}
            </div>
          )}

          {isOrphaned && (
            <div className="sw-orphan-banner">
              <span>Orphaned ({dirtyText})</span>
              <div style={{ display: 'flex', gap: 4 }}>
                <button
                  type="button"
                  className="sw-btn"
                  disabled={steerDisabled}
                  onClick={() =>
                    dispatch({ action: 'requeue_orphan', target: { task_id: task?.id, agent: agent?.name } })
                  }
                >
                  Requeue
                </button>
                <button
                  type="button"
                  className="sw-btn sw-btn-danger"
                  disabled={steerDisabled}
                  onClick={() => setModal('kill')}
                >
                  Kill
                </button>
              </div>
            </div>
          )}

          <div className="sw-drawer-tabs">
            {(['overview', 'diff', 'checks', 'log'] as const).map((t) => (
              <button
                key={t}
                type="button"
                className={`sw-drawer-tab ${tab === t ? 'is-active' : ''}`}
                onClick={() => setTab(t)}
              >
                {t === 'log' ? 'Log' : t[0]!.toUpperCase() + t.slice(1)}
              </button>
            ))}
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="sw-drawer-body">
          {tab === 'overview' && (
            <div className="sw-drawer-overview">
              {/* Provenance Badges (strictly real verification data) */}
              {task && (
                <div className="sw-prov-section">
                  <span className="sw-prov-label">Provenance:</span>
                  <div className="sw-prov-badges">
                    <span
                      className={`sw-prov-badge ${
                        task.verification?.last_exit_code === 0
                          ? 'is-pass'
                          : task.verification?.last_exit_code !== null && task.verification?.last_exit_code !== undefined
                            ? 'is-fail'
                            : ''
                      }`}
                    >
                      Tests:{' '}
                      {task.verification?.last_exit_code !== null && task.verification?.last_exit_code !== undefined
                        ? `exit ${task.verification.last_exit_code}`
                        : 'pending'}
                    </span>
                    <span
                      className={`sw-prov-badge ${
                        task.verification?.verifier_verdict === 'pass'
                          ? 'is-pass'
                          : task.verification?.verifier_verdict === 'fail'
                            ? 'is-fail'
                            : ''
                      }`}
                    >
                      Verifier:{' '}
                      {task.verification?.verifier_verdict
                        ? task.verification.verifier_verdict.toUpperCase()
                        : task.verification?.require_independent_verifier
                          ? 'PENDING'
                          : 'n/a'}
                    </span>
                  </div>
                </div>
              )}

              {/* Inline Diff Preview Card (real worktree diff when available) */}
              {firstFile ? (
                <div className="sw-inline-diff-card">
                  <div className="sw-inline-diff-head">
                    <span>{firstFile.path}</span>
                    <button type="button" className="sw-link-btn" onClick={() => setTab('diff')}>
                      Full diff →
                    </button>
                  </div>
                  <div className="sw-inline-diff-body">
                    {firstFile.rows
                      .filter((r) => r.type === 'add' || r.type === 'del' || r.type === 'context')
                      .slice(0, 12)
                      .map((r, i) => (
                        <div
                          key={i}
                          className={`sw-inline-diff-line ${
                            r.type === 'add' ? 'is-add' : r.type === 'del' ? 'is-del' : ''
                          }`}
                        >
                          {r.type === 'add' ? `+ ${r.newText}` : r.type === 'del' ? `- ${r.oldText}` : `  ${r.oldText}`}
                        </div>
                      ))}
                  </div>
                </div>
              ) : diffLoading ? (
                <div className="sw-inline-diff-card">
                  <div className="sw-inline-diff-body" style={{ color: 'var(--sw-muted-fg)' }}>
                    Loading diff preview…
                  </div>
                </div>
              ) : null}

              {/* Real Task / Agent Details */}
              <div className="sw-meta-card">
                {task && (
                  <>
                    <div className="sw-meta-kv">
                      <span>Task</span>
                      <strong>{task.title}</strong>
                    </div>
                    <div className="sw-meta-kv">
                      <span>Status</span>
                      <span className="sw-pill">{task.status}</span>
                    </div>
                    <div className="sw-meta-kv">
                      <span>Wave</span>
                      <span>
                        W{task.wave} · Attempts {task.attempts}/{task.max_attempts}
                      </span>
                    </div>
                    {task.leases?.length > 0 && (
                      <div className="sw-meta-kv">
                        <span>Leases</span>
                        <span className="sw-mono">{task.leases.join(', ')}</span>
                      </div>
                    )}
                    {task.artifact_path && (
                      <div className="sw-meta-kv">
                        <span>Artifact</span>
                        <span className="sw-mono">{task.artifact_path}</span>
                      </div>
                    )}
                  </>
                )}
                {agent && (
                  <>
                    <div className="sw-meta-kv">
                      <span>Agent</span>
                      <span>
                        <strong>{agent.name}</strong> ({agent.role})
                      </span>
                    </div>
                    <div className="sw-meta-kv">
                      <span>Driver</span>
                      <span>
                        {agent.handle?.driver ?? agent.handle?.adapter ?? 'cli'} · {agent.model ?? 'default'}
                      </span>
                    </div>
                    <div className="sw-meta-kv">
                      <span>Activity</span>
                      <span>{agent.activity?.label ?? agent.status}</span>
                    </div>
                    {agent.handle?.pid && (
                      <div className="sw-meta-kv">
                        <span>PID</span>
                        <span className="sw-mono">{agent.handle.pid}</span>
                      </div>
                    )}
                  </>
                )}
              </div>

              {onOpenInHostPane && task?.artifact_path && (
                <button
                  type="button"
                  className="sw-btn"
                  onClick={() => onOpenInHostPane(task.artifact_path!)}
                >
                  Open Artifact in Host Pane
                </button>
              )}
            </div>
          )}

          {tab === 'diff' &&
            (task?.isolation?.worktree_path ? (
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
              <div style={{ color: 'var(--sw-muted-fg)', fontSize: 12 }}>
                No isolated worktree assigned for this task yet.
              </div>
            ))}

          {tab === 'checks' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12 }}>
              {task?.verification ? (
                <>
                  <div>
                    <strong>Command:</strong> <code>{task.verification.command ?? 'none'}</code>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    <strong>Exit:</strong>{' '}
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
                    <span className="sw-pill">
                      status: {task.status}
                    </span>
                  </div>
                  <div>
                    <strong>Verifier verdict:</strong> {task.verification.verifier_verdict ?? 'pending'}
                  </div>
                  {verifyOutOfLease.length > 0 && (
                    <div className="sw-pill sw-pill-warning" style={{ whiteSpace: 'normal', alignSelf: 'flex-start' }}>
                      out_of_lease ({verifyOutOfLease.length}): {verifyOutOfLease.join(', ')}
                    </div>
                  )}
                  {typeof latestVerifyEvent?.data?.log_path === 'string' && (
                    <div style={{ fontSize: 11, color: 'var(--sw-muted-fg)' }}>
                      Log: <code>{latestVerifyEvent.data.log_path}</code>
                    </div>
                  )}
                  {diffPage?.verify_log_tail?.tail_content ? (
                    <pre className="sw-code-block">{diffPage.verify_log_tail.tail_content}</pre>
                  ) : diffLoading ? (
                    <div style={{ color: 'var(--sw-muted-fg)' }}>Loading verify.log...</div>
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
                  className={`sw-log-entry ${highlightedSeq === ev.seq ? 'is-highlighted' : ''}`}
                >
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                    <button type="button" className="sw-seq-pill" onClick={() => onJumpToSeq(ev.seq)}>
                      #{ev.seq}
                    </button>
                    <strong>{ev.type}</strong>
                    <span style={{ color: 'var(--sw-muted-fg)' }}>{ev.actor}</span>
                    <span className="sw-pill" style={{ fontSize: 9 }}>
                      {ev.provenance}
                    </span>
                  </div>
                  <pre className="sw-code-block" style={{ marginTop: 4, fontSize: 10 }}>
                    {JSON.stringify(ev.data, null, 2)}
                  </pre>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Docked Steering Footer matching the mockup */}
        <div className="sw-drawer-footer" aria-label="Steering Controls">
          {readOnlyRemote && (
            <div className="sw-pill sw-pill-warning" style={{ fontSize: 10 }}>
              Read-Only Remote (--remote-readonly)
            </div>
          )}

          {!readOnlyRemote && isReplayMode && (
            <div className="sw-pill sw-pill-warning" style={{ fontSize: 10, alignSelf: 'flex-start' }}>
              Steering locked at #{replaySeq}
            </div>
          )}

          {notice && (
            <div
              className={`sw-pill ${
                notice.tone === 'danger'
                  ? 'sw-pill-danger'
                  : notice.tone === 'warning'
                    ? 'sw-pill-warning'
                    : 'sw-pill-primary'
              }`}
              style={{ fontSize: 10, whiteSpace: 'normal' }}
            >
              {notice.text}
            </div>
          )}

          <input
            type="text"
            className="sw-steer-input"
            value={draftText}
            disabled={steerDisabled}
            placeholder="Steer next turn..."
            aria-label="Steer next turn instruction"
            onChange={(e) => onDraftChange?.(targetKey, e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSteerSubmit();
              }
            }}
          />

          <div className="sw-drawer-actions">
            <button
              type="button"
              className="sw-btn"
              disabled={steerDisabled}
              onClick={() =>
                dispatch({
                  action: isPaused ? 'resume' : 'pause',
                  target: { task_id: task?.id, agent: agent?.name },
                })
              }
            >
              {isPaused ? 'Resume' : 'Pause'}
            </button>

            <button
              type="button"
              className="sw-btn"
              disabled={!attachCmd}
              onClick={handleCopyAttach}
              title={attachCmd ?? 'Select an agent'}
            >
              {copiedToast ? 'Copied' : 'Open in tmux'}
            </button>

            <button
              type="button"
              className="sw-btn sw-btn-primary sw-btn-merge"
              disabled={steerDisabled || !task}
              onClick={() => setModal('approve')}
            >
              Approve Merge
            </button>

            <button
              type="button"
              className="sw-btn sw-btn-more"
              aria-expanded={moreOpen}
              aria-label="More steering actions"
              onClick={() => setMoreOpen((v) => !v)}
            >
              ▾
            </button>
          </div>

          {moreOpen && (
            <div className="sw-more-actions">
              <button
                type="button"
                className="sw-btn"
                disabled={steerDisabled || !draftText.trim()}
                onClick={handleSteerSubmit}
              >
                Send Steer
              </button>
              <button
                type="button"
                className="sw-btn"
                disabled={steerDisabled || !task}
                onClick={() => setModal('retry')}
              >
                Retry
              </button>
              <button
                type="button"
                className="sw-btn"
                disabled={steerDisabled || !task}
                onClick={() => setModal('reject')}
              >
                Reject
              </button>
              <button
                type="button"
                className="sw-btn"
                disabled={steerDisabled}
                onClick={() => setModal('raise_budget')}
              >
                Budget
              </button>
              <button
                type="button"
                className="sw-btn sw-btn-danger"
                disabled={steerDisabled || (!agent && !task)}
                onClick={() => setModal('kill')}
              >
                Kill
              </button>
              {capabilities?.canSendMessage && onSendMessage && (
                <button
                  type="button"
                  className="sw-btn"
                  onClick={() =>
                    onSendMessage(
                      `Inspect swarmz ${task ? `task ${task.id} (${task.status})` : `agent ${agent?.name}`}.`,
                    )
                  }
                >
                  Ask Host
                </button>
              )}
              {capabilities?.canUpdateModelContext && onUpdateModelContext && task && (
                <button
                  type="button"
                  className="sw-btn"
                  onClick={() =>
                    onUpdateModelContext([
                      {
                        type: 'text',
                        text: `Task ${task.id}: ${task.title} (status=${task.status})`,
                        label: task.id,
                        description: task.title,
                        groupLabel: 'Swarmz',
                      },
                    ])
                  }
                >
                  Attach
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Real Confirmation Modals */}
      {modal === 'approve' && task && (
        <ConfirmActionModal
          title={`Approve Merge: ${task.id}`}
          description={`Branch: ${task.isolation?.branch ?? 'none'} | exit_code: ${task.verification?.last_exit_code ?? 'pending'} | verifier: ${task.verification?.verifier_verdict ?? 'pending'}`}
          confirmLabel="Approve Merge"
          onCancel={() => setModal(null)}
          onConfirm={async () => {
            setModal(null);
            await dispatch({ action: 'approve', target: { task_id: task.id } });
          }}
        >
          {task.verification?.verifier_verdict !== 'pass' && (
            <div className="sw-pill sw-pill-warning">
              Warning: verifier verdict is not "pass"
            </div>
          )}
        </ConfirmActionModal>
      )}

      {modal === 'reject' && task && (
        <ConfirmActionModal
          title={`Reject Task: ${task.id}`}
          description="Task stays on its isolated branch; worktree will NOT be auto-deleted."
          confirmLabel="Reject"
          danger
          onCancel={() => setModal(null)}
          onConfirm={async () => {
            setModal(null);
            await dispatch({
              action: 'reject',
              target: { task_id: task.id },
              payload: { note: rejectNote },
            });
            setRejectNote('');
          }}
        >
          <input
            type="text"
            value={rejectNote}
            onChange={(e) => setRejectNote(e.target.value)}
            placeholder="Optional rejection rationale"
            className="sw-steer-input"
          />
        </ConfirmActionModal>
      )}

      {modal === 'kill' && (
        <ConfirmActionModal
          title={`Kill Worker: ${agent?.name ?? task?.owner ?? task?.id}`}
          description={`Changes: ${dirtyText}. Worktree is preserved (allow_auto_worktree_cleanup: false).`}
          confirmLabel="Kill Worker"
          danger
          onCancel={() => setModal(null)}
          onConfirm={async () => {
            setModal(null);
            await dispatch({ action: 'kill', target: { task_id: task?.id, agent: agent?.name } });
          }}
        />
      )}

      {modal === 'raise_budget' && (
        <ConfirmActionModal
          title="Raise Token Budget"
          description="Includes input + output + cache_read_tokens."
          confirmLabel="Raise Budget"
          onCancel={() => setModal(null)}
          onConfirm={async () => {
            const val = Number(budgetTokens);
            setModal(null);
            if (Number.isFinite(val) && val > 0) {
              await dispatch({ action: 'raise_budget', payload: { max_total_tokens: val } });
            }
          }}
        >
          <input
            type="number"
            min={1000}
            value={budgetTokens}
            onChange={(e) => setBudgetTokens(e.target.value)}
            className="sw-steer-input"
          />
        </ConfirmActionModal>
      )}

      {modal === 'retry' && task && (
        <ConfirmActionModal
          title={`Retry from Checkpoint: ${task.id}`}
          description={`Attempts: ${task.attempts}/${task.max_attempts}. Branch: ${task.isolation?.branch ?? 'none'}.`}
          confirmLabel="Retry Task"
          onCancel={() => setModal(null)}
          onConfirm={async () => {
            setModal(null);
            await dispatch({ action: 'retry_from_checkpoint', target: { task_id: task.id } });
          }}
        />
      )}
    </aside>
  );
}
