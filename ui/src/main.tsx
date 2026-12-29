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
import type { FrameCaptureHandle, ThemeMode, ViewId } from './lib/types';
import { OverviewStage } from './views/OverviewStage';
import { LivingWorkspace } from './views/LivingWorkspace';
import { KanbanDiffView } from './views/KanbanDiffView';
import { InspectorDrawer } from './views/InspectorDrawer';
import { GraphView } from './views/GraphView';
import { ReplayBanner } from './views/ReplayControls';
import { SteeringBar } from './views/SteeringBar';

const VIEW_TABS: Array<{ id: ViewId; key: string; label: string }> = [
  { id: 'stage', key: '1', label: '1 Stage' },
  { id: 'workspace', key: '2', label: '2 Ops Bunker' },
  { id: 'kanban', key: '3', label: '3 Kanban & Diffs' },
  { id: 'graph', key: '4', label: '4 Graph' },
];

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
    <svg width="20" height="20" viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true">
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

const mcpMode = isMcpAppEnvironment();
const mcpTransport = mcpMode ? createMcpClient() : null;
const transport = mcpTransport ?? createSseTransport('');

function StudioApp() {
  const [store, setStore] = useState(() => transport.getSnapshot());
  const [scheme, setScheme] = useState<'light' | 'dark'>(() => syncScheme());
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => getThemeMode());
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [tokenInput, setTokenInput] = useState('');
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

  // Load persisted steering drafts once connected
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

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (e.key === 'Escape' && store.inspectorTarget) {
        transport.selectInspector(null);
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
  }, [store.inspectorTarget]);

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

  const selectedTarget = store.inspectorTarget;
  const selectedTask = useMemo(() => {
    if (!selectedTarget) return null;
    if (selectedTarget.kind === 'task' || selectedTarget.kind === 'gate') {
      return derived.activeTasks.find((t) => t.id === selectedTarget.id) ?? null;
    }
    if (selectedTarget.kind === 'agent') {
      const ag = derived.activeAgents.find((a) => a.name === selectedTarget.id);
      return ag?.current_task_id
        ? derived.activeTasks.find((t) => t.id === ag.current_task_id) ?? null
        : null;
    }
    return null;
  }, [selectedTarget, derived.activeTasks, derived.activeAgents]);

  const selectedAgent = useMemo(() => {
    if (!selectedTarget) return null;
    if (selectedTarget.kind === 'agent') {
      return derived.activeAgents.find((a) => a.name === selectedTarget.id) ?? null;
    }
    if (selectedTask?.owner) {
      return derived.activeAgents.find((a) => a.name === selectedTask.owner) ?? null;
    }
    return null;
  }, [selectedTarget, selectedTask, derived.activeAgents]);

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
    () => computeBudgetSummary(store.manifest, derived.activeAgents),
    [store.manifest, derived.activeAgents],
  );

  const isReplayMode = store.replayCursor !== null;
  const readOnlyRemote = Boolean(store.capabilities.read_only_remote);
  const targetKey = selectedTask?.id ?? selectedAgent?.name ?? 'global';

  const handleDraftChange = (key: string, text: string) => {
    const next = { ...drafts, [key]: text };
    setDrafts(next);
    transport.saveUiState({ drafts: { steer_text_by_target: next } });
  };

  const handleJumpToSeq = (seq: number) => {
    transport.selectInspector({
      kind: 'event',
      id: `seq-${seq}`,
      highlightSeq: seq,
    });
  };

  const handleThemeChange = (next: ThemeMode) => {
    setThemeMode(next);
    setScheme(toggleThemeOverride(next));
  };

  const sharedProps = {
    snapshot: store,
    activeTasks: derived.activeTasks,
    activeAgents: derived.activeAgents,
    activeEvents: derived.activeEvents,
    isReplayMode,
    scheme,
    onSelectInspector: (target: Parameters<typeof transport.selectInspector>[0]) =>
      transport.selectInspector(target),
    onJumpToSeq: handleJumpToSeq,
    onRegisterCaptureHandle: (h: FrameCaptureHandle | null) => {
      captureHandleRef.current = h;
    },
  };

  const connClass =
    store.connection === 'live'
      ? 'sw-pill sw-pill-success'
      : store.connection === 'reconnecting' || store.connection === 'degraded'
        ? 'sw-pill sw-pill-warning'
        : 'sw-pill sw-pill-danger';

  return (
    <div className="sw-shell sw-scanlines">
      <header className="sw-header">
        <div className="sw-header-row">
          <div className="sw-brand">
            <PixelDaemonBadge />
            <span className="sw-brand-title">SWARMZ</span>
            <span className="sw-run-title">
              {store.manifest ? store.manifest.title : 'Waiting for swarmz init...'}
            </span>
          </div>

          <div className="sw-metrics-row">
            {readOnlyRemote && (
              <span className="sw-pill sw-pill-warning">Read-Only Remote View</span>
            )}
            <span className="sw-pill">Active {counts.active}</span>
            <span className="sw-pill">Waiting {counts.waiting}</span>
            <span className="sw-pill">Blocked {counts.blocked}</span>
            <span className="sw-pill">Done {counts.done}</span>
            {counts.needsYou > 0 && (
              <span className="sw-pill sw-pill-warning">Needs You: {counts.needsYou}</span>
            )}
            <span
              className={`sw-pill ${
                budget.level === 'danger'
                  ? 'sw-pill-danger'
                  : budget.level === 'warning'
                    ? 'sw-pill-warning'
                    : ''
              }`}
              style={{ gap: 6 }}
            >
              {budget.telemetryMode === 'steps_only' ? (
                `${budget.totalSteps} steps`
              ) : (
                <>
                  <span className="sw-budget-bar" style={{ width: 52 }}>
                    <span
                      className="sw-budget-fill"
                      style={{
                        width: `${Math.min(100, Math.round(budget.ratio * 100))}%`,
                        background:
                          budget.level === 'danger'
                            ? 'var(--sw-danger)'
                            : budget.level === 'warning'
                              ? 'var(--sw-warning)'
                              : undefined,
                      }}
                    />
                  </span>
                  {Math.round(budget.ratio * 100)}%
                </>
              )}
            </span>
            <span className={connClass}>
              <span
                className={`sw-dot ${
                  store.connection === 'live' && !isReplayMode
                    ? 'sw-dot-success sw-dot-pulse'
                    : store.connection === 'reconnecting' || store.connection === 'degraded'
                      ? 'sw-dot-warning'
                      : 'sw-dot-danger'
                }`}
              />
              {isReplayMode ? 'Replay' : store.connection}
            </span>
          </div>
        </div>

        <div className="sw-header-row">
          <nav className="sw-tabs" role="tablist" aria-label="Workspace views">
            {VIEW_TABS.map((t, idx) => (
              <button
                key={t.id}
                role="tab"
                aria-selected={store.activeView === t.id}
                className="sw-tab"
                onClick={() => transport.setView(t.id)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowRight') transport.setView(VIEW_TABS[(idx + 1) % VIEW_TABS.length]!.id);
                  else if (e.key === 'ArrowLeft')
                    transport.setView(VIEW_TABS[(idx - 1 + VIEW_TABS.length) % VIEW_TABS.length]!.id);
                  else if (e.key === 'Home') transport.setView(VIEW_TABS[0]!.id);
                  else if (e.key === 'End') transport.setView(VIEW_TABS[VIEW_TABS.length - 1]!.id);
                }}
              >
                {t.label}
              </button>
            ))}
          </nav>

          <select
            className="sw-btn"
            aria-label="Theme mode"
            value={themeMode}
            onChange={(e) => handleThemeChange(e.target.value as ThemeMode)}
          >
            <option value="daemon-arcade">Daemon Arcade</option>
            <option value="host-adaptive">Host Adaptive</option>
            <option value="minimal-stealth">Minimal Stealth</option>
          </select>
        </div>
      </header>

      {store.needsAuth && (
        <div className="sw-card" style={{ margin: 12, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <strong>Session token required</strong>
          <input
            type="password"
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            placeholder="Paste 64-hex daemon token"
            style={{
              flex: '1 1 260px',
              background: 'var(--sw-bg)',
              color: 'var(--sw-fg)',
              border: '1px solid var(--sw-border)',
              padding: '4px 8px',
              font: 'inherit',
            }}
          />
          <button className="sw-btn sw-btn-active" onClick={() => transport.setAuthToken(tokenInput)}>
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

      <div className={`sw-main-grid ${store.inspectorTarget ? 'sw-has-drawer' : ''}`}>
        <main className="sw-workspace" role="tabpanel">
          {!store.manifest && store.capabilities.waiting_for_init && (
            <div className="sw-card" style={{ marginBottom: 12 }}>
              <strong>No active swarm run found</strong>
              <p style={{ margin: '6px 0 0', color: 'var(--sw-muted-fg)' }}>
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
              <LivingWorkspace {...sharedProps} />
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
          target={store.inspectorTarget}
          tasks={derived.activeTasks}
          agents={derived.activeAgents}
          events={store.events}
          minSeq={store.seqWindow.min_seq}
          hasMoreEvents={store.seqWindow.has_more}
          isReplayMode={isReplayMode}
          readOnlyRemote={readOnlyRemote}
          revision={store.manifest?.revision ?? 0}
          transport={transport}
          onClose={() => transport.selectInspector(null)}
          onJumpToSeq={handleJumpToSeq}
          onEnsureSeqLoaded={(seq) => transport.ensureSeqLoaded(seq)}
          onOpenInHostPane={
            mcpTransport ? (p) => mcpTransport.openFileInAuxPane(p) : undefined
          }
        />
      </div>

      {/* Trusted Steering Bar mounted strictly in top-level chrome (never inside Narrator iframe) */}
      <SteeringBar
        mode={isReplayMode ? 'replay' : 'live'}
        replaySeq={store.replayCursor}
        latestSeq={store.seqWindow.max_seq}
        readOnlyRemote={readOnlyRemote}
        revision={store.manifest?.revision ?? 0}
        selectedTask={selectedTask}
        selectedAgent={selectedAgent}
        draftText={drafts[targetKey] ?? ''}
        capabilities={mcpTransport ? mcpTransport.getHostCapabilities() : undefined}
        onDraftChange={handleDraftChange}
        onSendControl={(cmd) => transport.sendControl(cmd)}
        onSendMessage={mcpTransport ? (t) => mcpTransport.sendMessage(t) : undefined}
        onUpdateModelContext={
          mcpTransport ? (b) => mcpTransport.updateModelContext(b) : undefined
        }
        onJumpToLive={() => transport.setReplayCursor(null)}
      />
    </div>
  );
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(<StudioApp />);
}
