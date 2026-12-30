import { useMemo, useState } from 'react';
import type { Agent, Manifest, StudioViewProps, SwarmEvent, Task } from '../lib/types';
import { getShimmerDelayStyle } from '../lib/theme';
import { NarratorFrameHost } from '../lib/narrator-host';

export interface AttentionItem {
  tier: number;
  label: string;
  targetKind: 'task' | 'agent' | 'event' | 'gate';
  targetId: string;
  detail: string;
  seq: number | null;
  severity: 'danger' | 'warning' | 'primary' | 'success' | 'muted';
}

export function computeAttentionQueue(
  tasks: Task[],
  agents: Agent[],
  events: SwarmEvent[],
  manifest: Manifest | null,
): AttentionItem[] {
  const items: AttentionItem[] = [];
  const budgetMax = manifest?.policy?.budget?.max_total_tokens ?? 500000;
  const softWarn = manifest?.policy?.budget?.soft_warn_ratio ?? 0.75;
  const telemetryMode = manifest?.usage_totals?.telemetry_mode ?? 'steps_only';
  const totalTokens = manifest?.usage_totals?.total_tokens ?? 0;

  if (telemetryMode !== 'steps_only' && budgetMax > 0) {
    const ratio = totalTokens / budgetMax;
    if (ratio >= 1) {
      items.push({
        tier: 1,
        label: 'Budget Cap (100%)',
        targetKind: 'event',
        targetId: String(events[events.length - 1]?.seq ?? 1),
        detail: `${totalTokens.toLocaleString()} / ${budgetMax.toLocaleString()} tokens`,
        seq: events[events.length - 1]?.seq ?? null,
        severity: 'danger',
      });
    } else if (ratio >= softWarn) {
      items.push({
        tier: 1,
        label: `Budget Warning (${Math.round(ratio * 100)}%)`,
        targetKind: 'event',
        targetId: String(events[events.length - 1]?.seq ?? 1),
        detail: `${totalTokens.toLocaleString()} / ${budgetMax.toLocaleString()} tokens`,
        seq: events[events.length - 1]?.seq ?? null,
        severity: 'warning',
      });
    }
  }

  for (const t of tasks) {
    if (t.status === 'hitl_gate') {
      items.push({
        tier: 0,
        label: 'Needs Approval',
        targetKind: 'gate',
        targetId: t.id,
        detail: `${t.id}: ${t.title}`,
        seq: t.last_seq,
        severity: 'warning',
      });
    } else if (t.status === 'failed') {
      items.push({
        tier: 1,
        label: 'Failed',
        targetKind: 'task',
        targetId: t.id,
        detail: `${t.id}: ${t.title}`,
        seq: t.last_seq,
        severity: 'danger',
      });
    } else if (t.status === 'blocked_upstream' || t.status === 'stalled' || t.status === 'orphaned') {
      items.push({
        tier: 2,
        label: t.status,
        targetKind: 'task',
        targetId: t.id,
        detail: `${t.id}: ${t.title}`,
        seq: t.last_seq,
        severity: 'warning',
      });
    } else if (t.status === 'verifying') {
      items.push({
        tier: 3,
        label: t.verification?.last_exit_code === 0 ? 'Diff Ready' : 'Verifying',
        targetKind: 'task',
        targetId: t.id,
        detail: `${t.id}: ${t.title}`,
        seq: t.last_seq,
        severity: 'primary',
      });
    } else if (t.status === 'repair') {
      items.push({
        tier: 2,
        label: 'Repair',
        targetKind: 'task',
        targetId: t.id,
        detail: `${t.id}: ${t.title}`,
        seq: t.last_seq,
        severity: 'warning',
      });
    } else if (t.status === 'running' || t.status === 'claimed') {
      items.push({
        tier: 4,
        label: 'Active',
        targetKind: 'task',
        targetId: t.id,
        detail: `${t.id}: ${t.title}`,
        seq: t.last_seq,
        severity: 'primary',
      });
    } else if (t.status === 'pending' || t.status === 'ready') {
      items.push({
        tier: 5,
        label: 'Queued',
        targetKind: 'task',
        targetId: t.id,
        detail: `${t.id}: ${t.title}`,
        seq: t.last_seq,
        severity: 'muted',
      });
    } else if (t.status === 'done') {
      items.push({
        tier: 6,
        label: 'Done',
        targetKind: 'task',
        targetId: t.id,
        detail: `${t.id}: ${t.title}`,
        seq: t.last_seq,
        severity: 'success',
      });
    }
  }

  for (const a of agents) {
    if (a.error?.quota_error) {
      items.push({
        tier: 1,
        label: 'Quota 429',
        targetKind: 'agent',
        targetId: a.name,
        detail: `${a.name} hit rate/quota limit`,
        seq: a.last_seq ?? null,
        severity: 'danger',
      });
    }
  }

  return items.sort((a, b) => a.tier - b.tier || (b.seq ?? 0) - (a.seq ?? 0));
}

export function computeProvenanceBadges(
  event: SwarmEvent,
  eventsBySeq: Map<number, SwarmEvent>,
  tasksById: Map<string, Task>,
): { isSystem: boolean; unverified: boolean; uncited: boolean } {
  const isSystem = event.provenance === 'system';
  if (isSystem) {
    return { isSystem: true, unverified: false, uncited: false };
  }

  const refs = Array.isArray(event.refs) ? event.refs : [];
  const uncited = refs.length === 0 || refs.some((r) => !eventsBySeq.has(r));

  const text = typeof event.data?.text === 'string' ? event.data.text : '';
  const claimsDone = /\[done\]/i.test(text);
  let unverified = false;
  if (claimsDone) {
    const task = event.task_id ? tasksById.get(event.task_id) : undefined;
    const hasPassingExit = task?.verification?.last_exit_code === 0;
    const verifierFailed = task?.verification?.verifier_verdict === 'fail';
    unverified = !hasPassingExit || verifierFailed;
  }

  return { isSystem: false, unverified, uncited };
}

function statusDotClass(status: string): string {
  if (status === 'done') return 'sw-dot sw-dot-success';
  if (status === 'failed' || status === 'orphaned') return 'sw-dot sw-dot-danger';
  if (status === 'paused' || status === 'hitl_gate' || status === 'stalled' || status === 'blocked_upstream') {
    return 'sw-dot sw-dot-warning';
  }
  if (status === 'working' || status === 'running' || status === 'verifying' || status === 'claimed' || status === 'repair') {
    return 'sw-dot sw-dot-primary sw-dot-pulse';
  }
  return 'sw-dot';
}

export function OverviewStage({
  snapshot,
  activeTasks,
  activeAgents,
  activeEvents,
  scheme,
  onSelectInspector,
  onJumpToSeq,
}: StudioViewProps) {
  const [showRetired, setShowRetired] = useState(false);

  const eventsBySeq = useMemo(() => {
    const map = new Map<number, SwarmEvent>();
    for (const ev of activeEvents) map.set(ev.seq, ev);
    return map;
  }, [activeEvents]);

  const tasksById = useMemo(() => {
    const map = new Map<string, Task>();
    for (const t of activeTasks) map.set(t.id, t);
    return map;
  }, [activeTasks]);

  const validSeqs = useMemo(() => new Set(eventsBySeq.keys()), [eventsBySeq]);
  const verifiedTaskIds = useMemo(() => {
    const set = new Set<string>();
    for (const t of activeTasks) {
      if (t.verification?.last_exit_code === 0 && t.verification?.verifier_verdict !== 'fail') {
        set.add(t.id);
      }
    }
    return set;
  }, [activeTasks]);

  const queue = useMemo(
    () => computeAttentionQueue(activeTasks, activeAgents, activeEvents, snapshot.manifest),
    [activeTasks, activeAgents, activeEvents, snapshot.manifest],
  );

  const sortedAgents = useMemo(() => {
    const coord = activeAgents.filter((a) => a.role === 'coordinator');
    const active = activeAgents.filter(
      (a) => a.role !== 'coordinator' && !['done', 'failed'].includes(a.status),
    );
    const retired = activeAgents.filter(
      (a) => a.role !== 'coordinator' && ['done', 'failed'].includes(a.status),
    );
    return { coord, active, retired };
  }, [activeAgents]);

  const recentFeed = useMemo(() => activeEvents.slice(-10).reverse(), [activeEvents]);

  const maxTokens = snapshot.manifest?.policy?.budget?.max_total_tokens ?? 500000;
  const softWarn = snapshot.manifest?.policy?.budget?.soft_warn_ratio ?? 0.75;

  const renderAgentCard = (agent: Agent) => {
    const isActiveStep = Boolean(agent.activity?.is_active_step);
    const usage = agent.usage;
    const inp = usage?.input_tokens ?? 0;
    const out = usage?.output_tokens ?? 0;
    const cache = usage?.cache_read_tokens ?? 0;
    const counted = inp + out + cache;
    const hasTokens = counted > 0 || (usage?.telemetry_mode && usage.telemetry_mode !== 'steps_only');
    const ratio = maxTokens > 0 ? Math.min(1, counted / maxTokens) : 0;
    const barColor =
      ratio >= 1 ? 'var(--sw-danger)' : ratio >= softWarn ? 'var(--sw-warning)' : 'var(--sw-success)';
    const dirty = agent.isolation?.dirty_files;
    const driverLabel = agent.handle?.driver ?? agent.handle?.adapter ?? 'cli';

    const borderAccent =
      agent.status === 'done'
        ? 'var(--sw-success)'
        : agent.status === 'failed' || agent.status === 'orphaned'
          ? 'var(--sw-danger)'
          : agent.status === 'paused' || agent.status === 'hitl_gate' || agent.status === 'stalled'
            ? 'var(--sw-warning)'
            : agent.role === 'coordinator'
              ? '#8b5cf6'
              : 'var(--sw-primary)';

    return (
      <article
        key={agent.name}
        className="sw-card"
        style={{
          cursor: 'pointer',
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
          borderLeft: `3px solid ${borderAccent}`,
        }}
        onClick={() => onSelectInspector({ kind: 'agent', id: agent.name })}
      >
        <div className="sw-header-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span className={statusDotClass(agent.status)} />
            <strong>{agent.name}</strong>
            <span className="sw-pill">{agent.role}</span>
          </div>
          <span className="sw-pill sw-pill-primary">{driverLabel}</span>
        </div>

        <div style={{ fontSize: 12, minHeight: 18 }}>
          {isActiveStep ? (
            <span className="animate-shimmer-text" style={getShimmerDelayStyle()}>
              {agent.activity?.label || 'Working...'}
            </span>
          ) : (
            <span style={{ color: 'var(--sw-muted-fg)' }}>
              {agent.activity?.label || agent.status}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', fontSize: 11 }}>
          {agent.model && <span className="sw-pill">{agent.model}</span>}
          <span className="sw-pill">
            {agent.isolation?.mode ?? 'inherit'}
            {agent.isolation?.branch ? ` · ${agent.isolation.branch.split('/').pop()}` : ''}
          </span>
          {dirty && (
            <span className="sw-pill">
              +{dirty.added} ~{dirty.modified} -{dirty.deleted}
            </span>
          )}
          {agent.last_seq && (
            <button
              className="sw-seq-pill"
              onClick={(e) => {
                e.stopPropagation();
                onJumpToSeq(agent.last_seq!);
              }}
            >
              #{agent.last_seq}
            </button>
          )}
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: 11,
            color: 'var(--sw-muted-fg)',
            marginTop: 2,
          }}
        >
          {hasTokens ? (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span className="sw-budget-bar">
                <span
                  className="sw-budget-fill"
                  style={{ width: `${Math.round(ratio * 100)}%`, background: barColor }}
                />
              </span>
              {counted.toLocaleString()} tok
            </span>
          ) : (
            <span>{usage?.steps ?? 0} steps</span>
          )}
          <span>{agent.status}</span>
        </div>
      </article>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Attention Queue */}
      <section className="sw-card" aria-label="Attention Queue">
        <div className="sw-header-row" style={{ marginBottom: 6 }}>
          <strong>Attention Queue ({queue.filter((i) => i.tier <= 3).length} urgent)</strong>
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
            {activeAgents.map((a) => (
              <span key={a.name} title={`${a.name}: ${a.status}`} className={statusDotClass(a.status)} />
            ))}
          </div>
        </div>
        {queue.length === 0 ? (
          <div style={{ color: 'var(--sw-muted-fg)', fontSize: 12 }}>
            No tasks queued yet. Initialize a run with <code>swarmz init</code>.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {queue.slice(0, 8).map((item, idx) => (
              <button
                key={`${item.targetKind}-${item.targetId}-${idx}`}
                className="sw-btn"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  textAlign: 'left',
                  padding: '5px 8px',
                }}
                onClick={() =>
                  onSelectInspector({
                    kind: item.targetKind,
                    id: item.targetId,
                    highlightSeq: item.seq ?? undefined,
                  })
                }
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <span
                    className={`sw-pill ${
                      item.severity === 'danger'
                        ? 'sw-pill-danger'
                        : item.severity === 'warning'
                          ? 'sw-pill-warning'
                          : item.severity === 'primary'
                            ? 'sw-pill-primary'
                            : item.severity === 'success'
                              ? 'sw-pill-success'
                              : ''
                    }`}
                  >
                    {item.label}
                  </span>
                  <span>{item.detail}</span>
                </span>
                {item.seq && <span className="sw-seq-pill">#{item.seq}</span>}
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Fleet Cards (hidden on desktop where persistent left FleetRail is visible) */}
      <section className="sw-stage-fleet-mobile" aria-label="Fleet">
        <div className="sw-header-row" style={{ marginBottom: 8 }}>
          <strong>Fleet ({activeAgents.length})</strong>
          {sortedAgents.retired.length > 0 && (
            <button className="sw-btn" onClick={() => setShowRetired((v) => !v)}>
              {showRetired ? 'Hide' : 'Show'} completed ({sortedAgents.retired.length})
            </button>
          )}
        </div>
        {activeAgents.length === 0 ? (
          <div className="sw-card" style={{ color: 'var(--sw-muted-fg)' }}>
            No agents registered yet.
          </div>
        ) : (
          <div className="sw-agent-grid">
            {sortedAgents.coord.map(renderAgentCard)}
            {sortedAgents.active.map(renderAgentCard)}
            {showRetired && sortedAgents.retired.map(renderAgentCard)}
          </div>
        )}
      </section>

      {/* Recent Provenance-Separated Feed */}
      <section className="sw-card" aria-label="Recent Activity">
        <strong style={{ display: 'block', marginBottom: 8 }}>Recent Events & Provenance</strong>
        {recentFeed.length === 0 ? (
          <div style={{ color: 'var(--sw-muted-fg)' }}>No events recorded.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {recentFeed.map((ev) => {
              const badges = computeProvenanceBadges(ev, eventsBySeq, tasksById);
              const summary =
                typeof ev.data?.text === 'string'
                  ? ev.data.text
                  : typeof ev.data?.summary === 'string'
                    ? ev.data.summary
                    : ev.type;
              return (
                <div
                  key={ev.seq}
                  style={{
                    padding: '6px 8px',
                    background: badges.isSystem ? 'var(--sw-bg)' : 'var(--sw-secondary)',
                    border: '1px solid var(--sw-border)',
                    borderLeft: badges.isSystem
                      ? '3px solid var(--sw-primary)'
                      : '3px solid var(--sw-warning)',
                    display: 'flex',
                    alignItems: 'flex-start',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                      <button className="sw-seq-pill" onClick={() => onJumpToSeq(ev.seq)}>
                        #{ev.seq}
                      </button>
                      <strong style={{ fontSize: 11 }}>{ev.actor}</strong>
                      <span className="sw-pill">{badges.isSystem ? 'system' : 'AI-generated'}</span>
                      {badges.unverified && <span className="sw-pill sw-pill-warning">unverified</span>}
                      {badges.uncited && <span className="sw-pill sw-pill-warning">uncited</span>}
                    </div>
                    <div style={{ marginTop: 3, fontSize: 12, wordBreak: 'break-word' }}>
                      {summary}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                    {ev.refs?.map((r) => (
                      <button key={r} className="sw-seq-pill" onClick={() => onJumpToSeq(r)}>
                        #{r}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Optional Sandboxed Narrator Host */}
      <NarratorFrameHost
        narrator={snapshot.narrator}
        scheme={scheme}
        validSeqs={validSeqs}
        verifiedTaskIds={verifiedTaskIds}
        onNavigateSeq={onJumpToSeq}
        onOpenFile={(filePath) => onSelectInspector({ kind: 'task', id: filePath })}
      />
    </div>
  );
}
