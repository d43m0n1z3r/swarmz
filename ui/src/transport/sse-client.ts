import type {
  Agent,
  ConnectionState,
  DiffPage,
  EventsResponse,
  FilePage,
  InspectorTarget,
  Manifest,
  StudioSnapshot,
  StudioStoreState,
  SwarmEvent,
  Task,
  ViewId,
} from '../lib/types';

export interface StudioTransport {
  start(): void;
  stop(): void;
  fetchOlderEvents(beforeSeq: number, limit?: number): Promise<EventsResponse>;
  fetchDiff(
    taskId: string,
    opts?: { file?: string; offset?: number; limit?: number },
  ): Promise<DiffPage>;
  fetchFile(path: string, opts?: { offset?: number; limit?: number }): Promise<FilePage>;
  subscribe(listener: () => void): () => void;
  getSnapshot(): StudioStoreState;
}

export interface BudgetSummary {
  totalTokens: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  maxTotalTokens: number;
  ratio: number;
  costUsd: number | null;
  telemetryMode: 'tokens_and_cost' | 'tokens_only' | 'steps_only';
  level: 'normal' | 'warning' | 'danger';
  totalSteps: number;
}

function mergeEventsBySeq(existing: SwarmEvent[], incoming: SwarmEvent[]): SwarmEvent[] {
  if (incoming.length === 0) return existing;
  const map = new Map<number, SwarmEvent>();
  for (const ev of existing) map.set(ev.seq, ev);
  for (const ev of incoming) map.set(ev.seq, ev);
  return [...map.values()].sort((a, b) => a.seq - b.seq);
}

export function deriveStateAtSeq(
  baseSnapshot: {
    manifest: Manifest | null;
    baseTasks: Task[];
    baseAgents: Agent[];
    events: SwarmEvent[];
  },
  targetSeq: number | null,
): { activeTasks: Task[]; activeAgents: Agent[]; activeEvents: SwarmEvent[] } {
  if (targetSeq === null) {
    return {
      activeTasks: baseSnapshot.baseTasks,
      activeAgents: baseSnapshot.baseAgents,
      activeEvents: baseSnapshot.events,
    };
  }

  const activeEvents = baseSnapshot.events.filter((e) => e.seq <= targetSeq);
  const taskMap = new Map<string, Task>();
  for (const t of baseSnapshot.baseTasks) {
    taskMap.set(t.id, {
      ...t,
      status: t.depends_on.length === 0 ? 'ready' : 'pending',
      owner: null,
      last_seq: null,
    });
  }

  const agentMap = new Map<string, Agent>();
  for (const a of baseSnapshot.baseAgents) {
    agentMap.set(a.name, {
      ...a,
      status: 'idle',
      current_task_id: null,
      last_seq: null,
      activity: { label: 'Waiting', started_at: a.heartbeat_at ?? '', is_active_step: false },
    });
  }

  for (const ev of activeEvents) {
    const task = ev.task_id ? taskMap.get(ev.task_id) : undefined;
    if (ev.actor && !agentMap.has(ev.actor) && ev.actor !== 'system' && ev.actor !== 'human') {
      agentMap.set(ev.actor, {
        name: ev.actor,
        role: 'worker',
        status: 'idle',
        current_task_id: ev.task_id,
        last_seq: ev.seq,
        activity: { label: 'Active', started_at: ev.ts, is_active_step: false },
      });
    }
    const agent = agentMap.get(ev.actor);

    if (agent) {
      agent.last_seq = ev.seq;
      agent.heartbeat_at = ev.ts;
    }
    if (task) {
      task.last_seq = ev.seq;
      task.updated_at = ev.ts;
    }

    switch (ev.type) {
      case 'task_claimed':
        if (task) {
          task.status = 'claimed';
          task.owner = ev.actor;
        }
        if (agent) {
          agent.status = 'running';
          agent.current_task_id = ev.task_id;
          agent.activity = { label: `Claimed ${ev.task_id ?? ''}`, started_at: ev.ts, is_active_step: true };
        }
        break;
      case 'tool_step':
        if (task && (task.status === 'claimed' || task.status === 'pending' || task.status === 'ready')) {
          task.status = 'running';
        }
        if (agent) {
          agent.status = 'running';
          agent.current_task_id = ev.task_id ?? agent.current_task_id;
          const summary = typeof ev.data?.summary === 'string' ? ev.data.summary : String(ev.data?.tool ?? 'Working');
          agent.activity = { label: summary, started_at: ev.ts, is_active_step: true };
        }
        break;
      case 'board_post':
        if (ev.data?.kind === 'artifact_handoff' && task) {
          task.status = 'verifying';
        }
        if (agent) {
          const text = typeof ev.data?.text === 'string' ? ev.data.text : 'Posted update';
          agent.activity = { label: text.slice(0, 80), started_at: ev.ts, is_active_step: false };
        }
        break;
      case 'verification_result': {
        const nextStatus = typeof ev.data?.next_status === 'string' ? ev.data.next_status : null;
        if (task && nextStatus) {
          task.status = nextStatus as Task['status'];
        }
        if (task && task.verification) {
          if (typeof ev.data?.exit_code === 'number') {
            task.verification = { ...task.verification, last_exit_code: ev.data.exit_code };
          }
          if (ev.data?.verdict === 'pass' || ev.data?.verdict === 'fail') {
            task.verification = { ...task.verification, verifier_verdict: ev.data.verdict };
          }
        }
        if (agent) {
          agent.activity = { label: `Verification: ${ev.data?.exit_code ?? 'n/a'}`, started_at: ev.ts, is_active_step: false };
        }
        break;
      }
      case 'hitl_requested':
        if (task) task.status = 'hitl_gate';
        if (agent) {
          agent.status = 'paused';
          agent.activity = { label: 'Waiting for approval', started_at: ev.ts, is_active_step: false };
        }
        break;
      case 'stall_alert':
        if (task) task.status = 'stalled';
        if (agent) {
          agent.status = 'stalled';
          agent.activity = { label: 'Stall alert', started_at: ev.ts, is_active_step: false };
        }
        break;
      case 'task_done':
        if (task) task.status = 'done';
        if (agent) {
          agent.status = 'done';
          agent.activity = { label: 'Completed', started_at: ev.ts, is_active_step: false };
        }
        break;
      default:
        break;
    }
  }

  return {
    activeTasks: [...taskMap.values()],
    activeAgents: [...agentMap.values()],
    activeEvents,
  };
}

export function computeBudgetSummary(manifest: Manifest | null, agents: Agent[]): BudgetSummary {
  const totals = manifest?.usage_totals;
  const maxTotalTokens = manifest?.policy?.budget?.max_total_tokens ?? 500000;
  const softWarn = manifest?.policy?.budget?.soft_warn_ratio ?? 0.75;
  const inputTokens = totals?.input_tokens ?? 0;
  const outputTokens = totals?.output_tokens ?? 0;
  const cacheReadTokens = totals?.cache_read_tokens ?? 0;
  const totalTokens = totals?.total_tokens ?? inputTokens + outputTokens + cacheReadTokens;
  const telemetryMode = totals?.telemetry_mode ?? 'steps_only';
  const totalSteps = agents.reduce((acc, a) => acc + (a.usage?.steps ?? 0), 0);
  const ratio = maxTotalTokens > 0 ? totalTokens / maxTotalTokens : 0;

  let level: 'normal' | 'warning' | 'danger' = 'normal';
  if (telemetryMode !== 'steps_only') {
    if (ratio >= 1) level = 'danger';
    else if (ratio >= softWarn) level = 'warning';
  }

  return {
    totalTokens,
    inputTokens,
    outputTokens,
    cacheReadTokens,
    maxTotalTokens,
    ratio,
    costUsd: totals?.cost_usd ?? null,
    telemetryMode,
    level,
    totalSteps,
  };
}

export function createSseTransport(baseUrl = ''): StudioTransport & {
  setView(view: ViewId): void;
  selectInspector(target: InspectorTarget | null): void;
  setReplayCursor(seq: number | null): void;
  ensureSeqLoaded(seq: number): Promise<boolean>;
} {
  const listeners = new Set<() => void>();
  let eventSource: EventSource | null = null;
  let reconnectTimer: number | null = null;
  let retryAttempt = 0;
  let stopped = true;

  let state: StudioStoreState = {
    connection: 'connecting',
    errorMessage: null,
    capabilities: {
      steering_enabled: false,
      read_only_remote: false,
      ui_state_writable: false,
      ws_logs_enabled: false,
    },
    mode: 'readonly_local',
    manifest: null,
    baseTasks: [],
    baseAgents: [],
    events: [],
    seqWindow: { min_seq: 0, max_seq: 0, has_more: false },
    parseWarnings: [],
    narrator: null,
    activeView: 'stage',
    inspectorTarget: null,
    replayCursor: null,
    loadingOlder: false,
  };

  function emit() {
    for (const listener of listeners) {
      listener();
    }
  }

  function update(patch: Partial<StudioStoreState>) {
    state = { ...state, ...patch };
    emit();
  }

  async function loadSnapshot(): Promise<void> {
    try {
      const res = await fetch(`${baseUrl}/api/v1/snapshot`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const snap: StudioSnapshot = await res.json();
      const connection: ConnectionState =
        snap.parse_warnings.length > 0 ? 'degraded' : 'live';
      update({
        connection,
        errorMessage: null,
        capabilities: snap.capabilities,
        mode: snap.mode,
        manifest: snap.manifest,
        baseTasks: snap.tasks?.tasks ?? [],
        baseAgents: snap.agents ?? [],
        events: snap.events ?? [],
        seqWindow: snap.seq_window ?? { min_seq: 0, max_seq: 0, has_more: false },
        parseWarnings: snap.parse_warnings ?? [],
        narrator: snap.narrator ?? null,
      });
    } catch (err) {
      update({
        connection: 'error',
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    }
  }

  function scheduleReconnect() {
    if (stopped || reconnectTimer !== null) return;
    const base = Math.min(15000, 500 * Math.pow(2, retryAttempt));
    const jitter = base * (0.8 + Math.random() * 0.4);
    retryAttempt = Math.min(retryAttempt + 1, 6);
    reconnectTimer = window.setTimeout(() => {
      reconnectTimer = null;
      connectStream();
    }, jitter);
  }

  function connectStream() {
    if (stopped) return;
    eventSource?.close();
    const lastSeq = state.seqWindow.max_seq || 0;
    const es = new EventSource(`${baseUrl}/api/v1/stream?lastEventId=${lastSeq}`);
    eventSource = es;

    es.onopen = () => {
      retryAttempt = 0;
      const connection: ConnectionState =
        state.parseWarnings.length > 0 ? 'degraded' : 'live';
      update({ connection, errorMessage: null });
    };

    es.addEventListener('delta', (ev) => {
      try {
        const payload = JSON.parse((ev as MessageEvent).data);
        const incoming: SwarmEvent[] = Array.isArray(payload.events) ? payload.events : [];
        const merged = mergeEventsBySeq(state.events, incoming);
        const minSeq = merged[0]?.seq ?? 0;
        const maxSeq = Math.max(
          state.seqWindow.max_seq,
          merged[merged.length - 1]?.seq ?? 0,
          payload.seq_window?.max_seq ?? 0,
        );
        update({
          events: merged,
          seqWindow: {
            min_seq: minSeq,
            max_seq: maxSeq,
            has_more: state.seqWindow.has_more,
          },
          connection: state.parseWarnings.length > 0 ? 'degraded' : 'live',
        });
      } catch {
        // Ignore malformed frame
      }
    });

    es.addEventListener('state', (ev) => {
      try {
        const payload = JSON.parse((ev as MessageEvent).data);
        const warnings = Array.isArray(payload.parse_warnings)
          ? payload.parse_warnings
          : state.parseWarnings;
        update({
          manifest: payload.manifest ?? state.manifest,
          baseTasks: payload.tasks?.tasks ?? state.baseTasks,
          baseAgents: payload.agents ?? state.baseAgents,
          parseWarnings: warnings,
          narrator: payload.narrator !== undefined ? payload.narrator : state.narrator,
          connection: warnings.length > 0 ? 'degraded' : 'live',
        });
      } catch {
        // Ignore
      }
    });

    es.addEventListener('warning', (ev) => {
      try {
        const w = JSON.parse((ev as MessageEvent).data);
        update({
          parseWarnings: [...state.parseWarnings.slice(-49), w],
          connection: 'degraded',
        });
      } catch {
        // Ignore
      }
    });

    es.addEventListener('reset', async () => {
      update({ events: [], seqWindow: { min_seq: 0, max_seq: 0, has_more: false }, replayCursor: null });
      await loadSnapshot();
    });

    es.onerror = () => {
      es.close();
      eventSource = null;
      if (!stopped) {
        update({ connection: 'reconnecting' });
        scheduleReconnect();
      }
    };
  }

  async function fetchOlderEvents(beforeSeq: number, limit = 200): Promise<EventsResponse> {
    update({ loadingOlder: true });
    try {
      const res = await fetch(
        `${baseUrl}/api/v1/events?beforeSeq=${encodeURIComponent(beforeSeq)}&limit=${encodeURIComponent(limit)}`,
        { cache: 'no-store' },
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data: EventsResponse = await res.json();
      const merged = mergeEventsBySeq(state.events, data.events ?? []);
      update({
        events: merged,
        seqWindow: {
          min_seq: merged[0]?.seq ?? 0,
          max_seq: Math.max(state.seqWindow.max_seq, data.max_seq ?? 0),
          has_more: Boolean(data.has_more),
        },
        parseWarnings: data.parse_warnings ?? state.parseWarnings,
        loadingOlder: false,
      });
      return data;
    } catch (err) {
      update({ loadingOlder: false });
      throw err;
    }
  }

  async function ensureSeqLoaded(targetSeq: number): Promise<boolean> {
    if (state.events.some((e) => e.seq === targetSeq)) return true;
    let iterations = 0;
    while (iterations < 20 && state.seqWindow.has_more && targetSeq < state.seqWindow.min_seq) {
      iterations += 1;
      await fetchOlderEvents(state.seqWindow.min_seq, 200);
      if (state.events.some((e) => e.seq === targetSeq)) return true;
    }
    return state.events.some((e) => e.seq === targetSeq);
  }

  return {
    start() {
      if (!stopped) return;
      stopped = false;
      loadSnapshot().then(() => {
        if (!stopped) connectStream();
      });
    },
    stop() {
      stopped = true;
      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      eventSource?.close();
      eventSource = null;
    },
    fetchOlderEvents,
    async fetchDiff(taskId, opts = {}) {
      const qs = new URLSearchParams({ task_id: taskId });
      if (opts.file) qs.set('file', opts.file);
      if (opts.offset !== undefined) qs.set('offset', String(opts.offset));
      if (opts.limit !== undefined) qs.set('limit', String(opts.limit));
      const res = await fetch(`${baseUrl}/api/v1/diff?${qs.toString()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`Diff HTTP ${res.status}`);
      return res.json();
    },
    async fetchFile(filePath, opts = {}) {
      const qs = new URLSearchParams({ path: filePath });
      if (opts.offset !== undefined) qs.set('offset', String(opts.offset));
      if (opts.limit !== undefined) qs.set('limit', String(opts.limit));
      const res = await fetch(`${baseUrl}/api/v1/file?${qs.toString()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`File HTTP ${res.status}`);
      return res.json();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot() {
      return state;
    },
    setView(view) {
      if (state.activeView !== view) update({ activeView: view });
    },
    selectInspector(target) {
      update({ inspectorTarget: target });
    },
    setReplayCursor(seq) {
      update({ replayCursor: seq });
    },
    ensureSeqLoaded,
  };
}
