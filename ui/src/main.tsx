import React, { Component, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import { getThemeMode, observeHostTokens, syncScheme, toggleThemeOverride } from './lib/theme';
import {
  computeBudgetSummary,
  createSseTransport,
  deriveStateAtSeq,
} from './transport/sse-client';
import { createMcpClient, isMcpAppEnvironment } from './transport/mcp-client';
import type { Agent, FrameCaptureHandle, InspectorTarget, Task, ThemeMode, ViewId } from './lib/types';
import { OverviewStage } from './views/OverviewStage';
import { LivingWorkspace } from './views/LivingWorkspace';
import { KanbanDiffView } from './views/KanbanDiffView';
import { InspectorDrawer } from './views/InspectorDrawer';
import { GraphView } from './views/GraphView';
import { FleetRail } from './views/FleetRail';
import { TaskDagStrip } from './views/TaskDagStrip';
import { ReplayBanner } from './views/ReplayControls';

const VIEW_TABS: Array<{ id: ViewId; key: string; label: string }> = [
  { id: 'stage', key: '1', label: 'STAGE' },
  { id: 'workspace', key: '2', label: 'OPS BUNKER' },
  { id: 'kanban', key: '3', label: 'KANBAN & DIFFS' },
  { id: 'graph', key: '4', label: 'GRAPH' },
];

const THEME_ORDER: ThemeMode[] = ['daemon-arcade', 'host-adaptive', 'minimal-stealth'];
const THEME_BADGE: Record<ThemeMode, string> = {
  'daemon-arcade': '[CRT]',
  'host-adaptive': '[HOST]',
  'minimal-stealth': '[STL]',
};

class ViewErrorBoundary extends Component<
  { name: string; children: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: { name: string; children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <div className="sw-card">
          <strong>View error ({this.props.name})</strong>
          <pre className="sw-code-block" style={{ marginTop: 8 }}>
            {this.state.error.message}
          </pre>
        </div>
      );
    }
    return this.props.children;
  }
}

function PixelDaemonBadge() {
  return (
    <svg width="24" height="24" viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true">
      <rect x="3" y="1" width="2" height="3" fill="#ff2a6d" />
      <rect x="11" y="1" width="2" height="3" fill="#ff2a6d" />
      <rect x="2" y="4" width="12" height="9" fill="#8b5cf6" />
      <rect x="4" y="13" width="2" height="2" fill="#8b5cf6" />
      <rect x="10" y="13" width="2" height="2" fill="#8b5cf6" />
      <rect x="4" y="7" width="3" height="3" fill="#060912" />
      <rect x="9" y="7" width="3" height="3" fill="#060912" />
      <rect x="5" y="8" width="1" height="1" fill="#00e5ff" />
      <rect x="10" y="8" width="1" height="1" fill="#00e5ff" />
    </svg>
  );
}

function fmtTokens(n: number): string {
  if (n >= 1000) return `${Math.round(n / 1000)}k`;
  return String(n);
}

const mcpMode = isMcpAppEnvironment();
const mcpTransport = mcpMode ? createMcpClient() : null;
const transport = mcpTransport ?? createSseTransport('');

function StudioApp() {
  const [store, setStore] = useState(() => transport.getSnapshot());
  const [scheme, setScheme] = useState<'light' | 'dark'>(() => syncScheme());
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => getThemeMode());
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [tokenInput, setTokenInput] = useState('');
  const [inspectorDismissed, setInspectorDismissed] = useState(false);
  const captureHandleRef = useRef<FrameCaptureHandle | null>(null);

  useEffect(() => {
    const unsub = transport.subscribe(() => setStore(transport.getSnapshot()));
    transport.start();
    const stopTheme = observeHostTokens((s) => setScheme(s));
    return () => {
      unsub();
      transport.stop();
      stopTheme();
    };
  }, []);

  useEffect(() => {
    if (store.connection !== 'live' || store.needsAuth) return;
    transport
      .loadUiState()
      .then((ui) => {
        if (ui?.drafts?.steer_text_by_target) {
          setDrafts(ui.drafts.steer_text_by_target);
        }
      })
      .catch(() => {});
  }, [store.connection, store.needsAuth]);

  const derived = useMemo(
    () =>
      deriveStateAtSeq(
        {
          manifest: store.manifest,
          baseTasks: store.baseTasks,
          baseAgents: store.baseAgents,
          events: store.events,
        },
        store.replayCursor,
      ),
    [store.manifest, store.baseTasks, store.baseAgents, store.events, store.replayCursor],
  );

  // Auto-select the most relevant real task/agent on desktop when nothing explicitly selected
  const effectiveTarget: InspectorTarget | null = useMemo(() => {
    if (store.inspectorTarget) return store.inspectorTarget;
    if (inspectorDismissed) return null;
    const priorityTask =
      derived.activeTasks.find((t) => t.status === 'hitl_gate') ??
      derived.activeTasks.find((t) => t.status === 'verifying') ??
      derived.activeTasks.find((t) => t.status === 'running' || t.status === 'claimed' || t.status === 'repair') ??
      derived.activeTasks[0] ??
      null;
    if (priorityTask) return { kind: 'task', id: priorityTask.id };
    const firstAgent = derived.activeAgents[0] ?? null;
    if (firstAgent) return { kind: 'agent', id: firstAgent.name };
    return null;
  }, [store.inspectorTarget, inspectorDismissed, derived.activeTasks, derived.activeAgents]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (e.key === 'Escape' && effectiveTarget) {
        transport.selectInspector(null);
        setInspectorDismissed(true);
        return;
      }
      if (isEditable || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '1') transport.setView('stage');
      else if (e.key === '2') transport.setView('workspace');
      else if (e.key === '3') transport.setView('kanban');
      else if (e.key === '4') transport.setView('graph');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [effectiveTarget]);

  const selectTarget = (t: InspectorTarget | null) => {
    if (t === null) {
      setInspectorDismissed(true);
    } else {
      setInspectorDismissed(false);
    }
    transport.selectInspector(t);
  };

  const targetKey = effectiveTarget?.id ?? 'global';

  const counts = useMemo(() => {
    const tasks = derived.activeTasks;
    return {
      active: tasks.filter((t) => ['claimed', 'running', 'verifying', 'repair'].includes(t.status)).length,
      waiting: tasks.filter((t) => t.status === 'hitl_gate' || t.status === 'paused').length,
      blocked: tasks.filter((t) => ['blocked_upstream', 'stalled', 'orphaned', 'failed'].includes(t.status)).length,
      done: tasks.filter((t) => t.status === 'done').length,
      needsYou: tasks.filter((t) => t.status === 'hitl_gate').length,
    };
  }, [derived.activeTasks]);

  const budget = useMemo(
    () => computeBudgetSummary(store.manifest, derived.activeAgents, store.events),
    [store.manifest, derived.activeAgents, store.events],
  );

  const isReplayMode = store.replayCursor !== null;
  const readOnlyRemote = Boolean(store.capabilities.read_only_remote);

  const handleDraftChange = (key: string, text: string) => {
    const next = { ...drafts, [key]: text };
    setDrafts(next);
    transport.saveUiState({ drafts: { steer_text_by_target: next } });
  };

  const handleJumpToSeq = (seq: number) => {
    selectTarget({
      kind: 'event',
      id: `seq-${seq}`,
      highlightSeq: seq,
    });
  };

  const handleCycleTheme = () => {
    const next = THEME_ORDER[(THEME_ORDER.indexOf(themeMode) + 1) % THEME_ORDER.length]!;
    setThemeMode(next);
    setScheme(toggleThemeOverride(next));
  };

  const handleSelectAgent = (agent: Agent) => {
    selectTarget({
      kind: 'agent',
      id: agent.name,
      highlightSeq: agent.last_seq ?? undefined,
    });
  };

  const handleSelectTask = (task: Task) => {
    selectTarget({
      kind: 'task',
      id: task.id,
      highlightSeq: task.last_seq ?? undefined,
    });
  };

  const sharedProps = {
    snapshot: store,
    activeTasks: derived.activeTasks,
    activeAgents: derived.activeAgents,
    activeEvents: derived.activeEvents,
    isReplayMode,
    scheme,
    onSelectInspector: selectTarget,
    onJumpToSeq: handleJumpToSeq,
    onRegisterCaptureHandle: (h: FrameCaptureHandle | null) => {
      captureHandleRef.current = h;
    },
  };

  const statusPillText = isReplayMode ? 'REPLAY' : store.connection.toUpperCase();
  const statusPillCls =
    store.connection === 'live' && !isReplayMode
      ? 'sw-live-badge is-live'
      : isReplayMode || store.connection === 'reconnecting' || store.connection === 'degraded'
        ? 'sw-live-badge is-warn'
        : 'sw-live-badge is-err';

  const summaryText =
    counts.needsYou > 0
      ? `${counts.active} Active · ${counts.needsYou} Needs You`
      : counts.blocked > 0
        ? `${counts.active} Active · ${counts.blocked} Blocked`
        : `${counts.active} Active · ${counts.done} Done`;

  const budgetPct = Math.min(100, Math.round(budget.ratio * 100));
  const budgetMeta =
    budget.telemetryMode === 'steps_only'
      ? `${budget.totalSteps} steps`
      : `${budgetPct}% · ${fmtTokens(budget.totalTokens)}/${fmtTokens(budget.maxTotalTokens)}${
          budget.costUsd !== null ? ` · $${budget.costUsd.toFixed(2)}` : ''
        }`;

  return (
    <div className="sw-shell sw-scanlines">
      {/* Single-Row Cabinet Header matching the mockup */}
      <header className="sw-cabinet-header">
        <div className="sw-header-left">
          <div className="sw-brand">
            <PixelDaemonBadge />
            <span className="sw-brand-title">SWARMZ</span>
          </div>
          <span className="sw-header-divider" />
          <span className="sw-run-title" title={store.manifest?.title ?? ''}>
            {store.manifest ? store.manifest.title : 'Waiting for swarmz init...'}
          </span>
          <span className={statusPillCls}>
            <span className="sw-dot sw-dot-pulse" />
            {statusPillText}
          </span>
        </div>

        <nav className="sw-nav-tabs" role="tablist" aria-label="Workspace views">
          {VIEW_TABS.map((t, idx) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={store.activeView === t.id}
              className={`sw-nav-tab ${store.activeView === t.id ? 'is-active' : ''}`}
              onClick={() => transport.setView(t.id)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowRight') transport.setView(VIEW_TABS[(idx + 1) % VIEW_TABS.length]!.id);
                else if (e.key === 'ArrowLeft')
                  transport.setView(VIEW_TABS[(idx - 1 + VIEW_TABS.length) % VIEW_TABS.length]!.id);
                else if (e.key === 'Home') transport.setView(VIEW_TABS[0]!.id);
                else if (e.key === 'End') transport.setView(VIEW_TABS[VIEW_TABS.length - 1]!.id);
              }}
            >
              <span className="sw-keycap">{t.key}</span>
              <span>{t.label}</span>
            </button>
          ))}
        </nav>

        <div className="sw-header-right">
          {readOnlyRemote && (
            <span className="sw-pill sw-pill-warning">RO LAN</span>
          )}
          <span className={`sw-summary-pill ${counts.needsYou > 0 || counts.blocked > 0 ? 'is-warn' : ''}`}>
            {summaryText}
          </span>

          <div className="sw-header-budget" title="Token budget (input + output + cache_read_tokens)">
            <div className="sw-header-budget-track">
              <div
                className={`sw-header-budget-fill ${
                  budget.level === 'danger' ? 'is-danger' : budget.level === 'warning' ? 'is-warn' : ''
                }`}
                style={{ width: `${budget.telemetryMode === 'steps_only' ? Math.min(100, budget.totalSteps * 5) : budgetPct}%` }}
              />
            </div>
            <span className="sw-header-budget-label">{budgetMeta}</span>
          </div>

          <button
            type="button"
            className="sw-theme-btn"
            onClick={handleCycleTheme}
            title={`Theme: ${themeMode} (click to cycle)`}
            aria-label={`Cycle theme mode (current: ${themeMode})`}
          >
            {THEME_BADGE[themeMode]}
          </button>
        </div>
      </header>

      {store.needsAuth && (
        <div className="sw-card" style={{ margin: 12, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <strong>Session token required</strong>
          <input
            type="password"
            className="sw-steer-input"
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            placeholder="Paste 64-hex daemon token"
            style={{ flex: '1 1 260px' }}
          />
          <button className="sw-btn sw-btn-primary" onClick={() => transport.setAuthToken(tokenInput)}>
            Connect
          </button>
        </div>
      )}

      {isReplayMode && store.replayCursor !== null && (
        <ReplayBanner
          cursorSeq={store.replayCursor}
          onReturnToLive={() => transport.setReplayCursor(null)}
        />
      )}

      {store.parseWarnings.length > 0 && (
        <div
          style={{
            background: 'rgba(255, 209, 102, 0.08)',
            borderBottom: '1px solid var(--sw-warning)',
            padding: '4px 12px',
            fontSize: 11,
            color: 'var(--sw-warning)',
          }}
        >
          Degraded stream: {store.parseWarnings.map((w) => w.code).join(', ')}
        </div>
      )}

      {/* 3-Column Cabinet Cockpit: FleetRail | Center Workspace | Neon Inspector + Steering */}
      <div className={`sw-cockpit-grid ${effectiveTarget ? '' : 'sw-no-inspector'}`}>
        <FleetRail
          agents={derived.activeAgents}
          tasks={derived.activeTasks}
          selectedTarget={effectiveTarget}
          onSelectAgent={handleSelectAgent}
        />

        <main className="sw-center-col" role="tabpanel">
          {!store.manifest && store.capabilities.waiting_for_init && (
            <div className="sw-panel" style={{ padding: 14 }}>
              <strong>No active swarm run found</strong>
              <p style={{ margin: '6px 0 0', color: 'var(--sw-muted-fg)', fontSize: 12 }}>
                Initialize a run with:{' '}
                <code>swarmz init --topology supervisor-fanout --title "My run"</code>
              </p>
            </div>
          )}

          {store.activeView === 'stage' && (
            <ViewErrorBoundary name="Stage">
              <OverviewStage {...sharedProps} />
            </ViewErrorBoundary>
          )}

          {store.activeView === 'workspace' && (
            <ViewErrorBoundary name="Ops Bunker">
              <div className="sw-bunker-stack">
                <LivingWorkspace {...sharedProps} />
                <TaskDagStrip
                  tasks={derived.activeTasks}
                  agents={derived.activeAgents}
                  events={store.events}
                  minSeq={store.seqWindow.min_seq || store.events[0]?.seq || 0}
                  maxSeq={store.seqWindow.max_seq || store.events[store.events.length - 1]?.seq || 0}
                  replayCursor={store.replayCursor}
                  scheme={scheme}
                  selectedTarget={effectiveTarget}
                  onSelectTask={handleSelectTask}
                  onJumpToSeq={handleJumpToSeq}
                  onSetReplayCursor={(seq) => transport.setReplayCursor(seq)}
                />
              </div>
            </ViewErrorBoundary>
          )}

          {store.activeView === 'kanban' && (
            <ViewErrorBoundary name="Kanban & Diffs">
              <KanbanDiffView {...sharedProps} transport={transport} />
            </ViewErrorBoundary>
          )}

          {store.activeView === 'graph' && (
            <ViewErrorBoundary name="Graph & Replay">
              <GraphView
                {...sharedProps}
                onSetReplayCursor={(seq) => transport.setReplayCursor(seq)}
              />
            </ViewErrorBoundary>
          )}
        </main>

        <InspectorDrawer
          target={effectiveTarget}
          tasks={derived.activeTasks}
          agents={derived.activeAgents}
          events={store.events}
          minSeq={store.seqWindow.min_seq}
          hasMoreEvents={store.seqWindow.has_more}
          isReplayMode={isReplayMode}
          replaySeq={store.replayCursor}
          readOnlyRemote={readOnlyRemote}
          revision={store.manifest?.revision ?? 0}
          draftText={drafts[targetKey] ?? ''}
          capabilities={mcpTransport ? mcpTransport.getHostCapabilities() : undefined}
          transport={transport}
          onDraftChange={handleDraftChange}
          onSendControl={(cmd) => transport.sendControl(cmd)}
          onSendMessage={mcpTransport ? (t) => mcpTransport.sendMessage(t) : undefined}
          onUpdateModelContext={
            mcpTransport ? (b) => mcpTransport.updateModelContext(b) : undefined
          }
          onJumpToLive={() => transport.setReplayCursor(null)}
          onClose={() => selectTarget(null)}
          onJumpToSeq={handleJumpToSeq}
          onEnsureSeqLoaded={(seq) => transport.ensureSeqLoaded(seq)}
          onOpenInHostPane={
            mcpTransport ? (p) => mcpTransport.openFileInAuxPane(p) : undefined
          }
        />
      </div>
    </div>
  );
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(<StudioApp />);
}
