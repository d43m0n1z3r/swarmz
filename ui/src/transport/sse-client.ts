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

export interface ControlRequest {
  action:
    | 'pause'
    | 'resume'
    | 'steer'
    | 'approve'
    | 'reject'
    | 'redirect'
    | 'raise_budget'
    | 'kill'
    | 'retry_from_checkpoint'
    | 'requeue_orphan';
  target?: { task_id?: string; agent?: string; gate_id?: string };
  payload?: Record<string, unknown>;
  expected_revision: number;
  idempotency_key?: string;
}

export interface ControlResponse {
  ok: boolean;
  status: number;
  cmd_id?: string | null;
  deduplicated?: boolean;
  revision?: number;
  current_revision?: number;
  conflict?: boolean;
  code?: string;
  message?: string;
}

export interface UiState {
  schema_version?: string;
  revision?: number;
  active_view?: ViewId;
  filters?: Record<string, unknown>;
  inspector?: Record<string, unknown>;
  drafts?: { steer_text_by_target?: Record<string, string> };
  replay_prefs?: { speed?: number; pacing?: string };
}

export interface StudioTransport {
  start(): void;
  stop(): void;
  fetchOlderEvents(beforeSeq: number, limit?: number): Promise<EventsResponse>;
  fetchDiff(
    taskId: string,
    opts?: { file?: string; offset?: number; limit?: number },
  ): Promise<DiffPage>;
  fetchFile(path: string, opts?: { offset?: number; limit?: number }): Promise<FilePage>;
  sendControl(req: ControlRequest): Promise<ControlResponse>;
  loadUiState(): Promise<UiState>;
  saveUiState(patch: Partial<UiState>): Promise<void>;
  refreshSnapshot(): Promise<void>;
  setAuthToken(token: string): void;
  hasAuthToken(): boolean;
  subscribe(listener: () => void): () => void;
  getSnapshot(): StudioStoreState & { needsAuth?: boolean };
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

function captureTokenFromHash(): string | null {
  if (typeof window === 'undefined') return null;
  const hash = window.location.hash || '';
  const match = hash.match(/(?:^#|&)token=([0-9a-fA-F]{16,128})(?:&|$)/);
  if (!match || !match[1]) return null;
  const tok = match[1];
  try {
    const cleanUrl = window.location.pathname + window.location.search;
    window.history.replaceState(null, '', cleanUrl);
  } catch {
    // Ignore history restrictions
  }
  return tok;
}

function mergeEventsBySeq(existing: SwarmEvent[], incoming: SwarmEvent[]): SwarmEvent[] {
  if (incoming.length === 0) return existing;
  const map = new Map<number, SwarmEvent>();
  for (const ev of existing) map.set(ev.seq, ev);
  for (const ev of incoming) map.set(ev.seq, ev);
  return [...map.values()].sort((a, b) => a.seq - b.seq);
}

function mergeTaskOwnerAgents(tasks: Task[], agents: Agent[]): Agent[] {
  const map = new Map<string, Agent>();
  for (const a of agents) map.set(a.name, a);
  for (const task of tasks) {
    if (!task.owner || task.owner === 'system' || task.owner === 'human') continue;
    if (map.has(task.owner)) continue;
    const isActiveStep = ['claimed', 'running', 'repair'].includes(task.status);
    let status: Agent['status'] = 'idle';
    if (isActiveStep) status = 'working';
    else if (task.status === 'verifying') status = 'verifying';
    else if (task.status === 'hitl_gate' || task.status === 'paused') status = 'waiting_on_human';
    else if (task.status === 'stalled') status = 'stalled';
    else if (task.status === 'orphaned') status = 'orphaned';
    map.set(task.owner, {
      name: task.owner,
      role: 'worker',
      status,
      current_task_id: task.status === 'done' ? null : task.id,
      last_seq: task.last_seq ?? null,
      heartbeat_at: task.updated_at,
      activity: {
        label: task.title || task.id,
        started_at: task.updated_at,
        is_active_step: isActiveStep,
      },
    });
  }
  return [...map.values()];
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
      activeAgents: mergeTaskOwnerAgents(baseSnapshot.baseTasks, baseSnapshot.baseAgents),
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
        if (task && ['claimed', 'pending', 'ready'].includes(task.status)) {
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
        if (ev.data?.kind === 'artifact_handoff' && task) task.status = 'verifying';
        if (agent) {
          const text = typeof ev.data?.text === 'string' ? ev.data.text : 'Posted update';
          agent.activity = { label: text.slice(0, 80), started_at: ev.ts, is_active_step: false };
        }
        break;
      case 'verification_result': {
        const nextStatus = typeof ev.data?.next_status === 'string' ? ev.data.next_status : null;
        if (task && nextStatus) task.status = nextStatus as Task['status'];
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
        if (task) task.status = ev.data?.state === 'orphaned' ? 'orphaned' : 'stalled';
        if (agent) {
          agent.status = ev.data?.state === 'orphaned' ? 'orphaned' : 'stalled';
          agent.activity = {
            label: ev.data?.state === 'orphaned' ? 'Orphaned' : 'Stall alert',
            started_at: ev.ts,
            is_active_step: false,
          };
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

export function computeBudgetSummary(
  manifest: Manifest | null,
  agents: Agent[],
  events?: SwarmEvent[],
): BudgetSummary {
  const totals = manifest?.usage_totals;
  const maxTotalTokens = manifest?.policy?.budget?.max_total_tokens ?? 500000;
  const softWarn = manifest?.policy?.budget?.soft_warn_ratio ?? 0.75;
  const inputTokens = totals?.input_tokens ?? 0;
  const outputTokens = totals?.output_tokens ?? 0;
  const cacheReadTokens = totals?.cache_read_tokens ?? 0;
  const totalTokens = totals?.total_tokens ?? inputTokens + outputTokens + cacheReadTokens;
  const telemetryMode = totals?.telemetry_mode ?? 'steps_only';
  const agentSteps = agents.reduce((acc, a) => acc + (a.usage?.steps ?? 0), 0);
  const totalSteps =
    agentSteps > 0 ? agentSteps : telemetryMode === 'steps_only' && events ? events.length : 0;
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
  let authToken: string | null = captureTokenFromHash();
  let eventSource: EventSource | null = null;
  let streamAbort: AbortController | null = null;
  let reconnectTimer: number | null = null;
  let uiSaveTimer: number | null = null;
  let pendingUiPatch: Partial<UiState> = {};
  let retryAttempt = 0;
  let stopped = true;

  let state: StudioStoreState & { needsAuth?: boolean } = {
    connection: 'connecting',
    errorMessage: null,
    needsAuth: false,
    capabilities: {
      steering_enabled: false,
      read_only_remote: false,
      ui_state_writable: false,
      ws_logs_enabled: false,
    },
    mode: 'local',
    manifest: null,
    baseTasks: [],
    baseAgents: [],
    events: [],
    seqWindow: { min_seq: 0, max_seq: 0, has_more: false },
    parseWarnings: [],
    narrator: null,
    activeView: 'workspace',
    inspectorTarget: null,
    replayCursor: null,
    loadingOlder: false,
  };

  function emit() {
    for (const listener of listeners) listener();
  }

  function update(patch: Partial<StudioStoreState & { needsAuth?: boolean }>) {
    state = { ...state, ...patch };
    emit();
  }

  function authHeaders(extra: Record<string, string> = {}): Record<string, string> {
    if (authToken) return { ...extra, Authorization: `Bearer ${authToken}` };
    return { ...extra };
  }

  async function loadSnapshot(): Promise<void> {
    try {
      const res = await fetch(`${baseUrl}/api/v1/snapshot`, {
        cache: 'no-store',
        headers: authHeaders(),
      });
      if (res.status === 401) {
        update({ connection: 'error', needsAuth: true, errorMessage: 'Authentication required' });
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const snap: StudioSnapshot = await res.json();
      const connection: ConnectionState = snap.parse_warnings.length > 0 ? 'degraded' : 'live';
      update({
        connection,
        needsAuth: false,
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

  function handleSseEvent(eventName: string, rawData: string) {
    try {
      const payload = JSON.parse(rawData);
      if (eventName === 'delta') {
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
          seqWindow: { min_seq: minSeq, max_seq: maxSeq, has_more: state.seqWindow.has_more },
          connection: state.parseWarnings.length > 0 ? 'degraded' : 'live',
        });
      } else if (eventName === 'state') {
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
      } else if (eventName === 'warning') {
        update({ parseWarnings: [...state.parseWarnings.slice(-49), payload], connection: 'degraded' });
      } else if (eventName === 'reset') {
        update({ events: [], seqWindow: { min_seq: 0, max_seq: 0, has_more: false }, replayCursor: null });
        loadSnapshot();
      } else if (eventName === 'hello' && payload.capabilities) {
        update({ capabilities: payload.capabilities });
      }
    } catch {
      // Ignore malformed SSE frame
    }
  }

  function scheduleReconnect() {
    if (stopped || reconnectTimer !== null || state.needsAuth) return;
    const base = Math.min(15000, 500 * Math.pow(2, retryAttempt));
    const jitter = base * (0.8 + Math.random() * 0.4);
    retryAttempt = Math.min(retryAttempt + 1, 6);
    reconnectTimer = window.setTimeout(() => {
      reconnectTimer = null;
      connectStream();
    }, jitter);
  }

  async function connectFetchStream(lastSeq: number) {
    streamAbort?.abort();
    const ac = new AbortController();
    streamAbort = ac;

    try {
      const res = await fetch(`${baseUrl}/api/v1/stream?lastEventId=${lastSeq}`, {
        headers: authHeaders({ Accept: 'text/event-stream', 'Last-Event-ID': String(lastSeq) }),
        signal: ac.signal,
        cache: 'no-store',
      });
      if (res.status === 401) {
        update({ connection: 'error', needsAuth: true });
        return;
      }
      if (!res.ok || !res.body) throw new Error(`SSE HTTP ${res.status}`);
      retryAttempt = 0;
      update({ connection: state.parseWarnings.length > 0 ? 'degraded' : 'live', needsAuth: false });

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';

      while (!stopped && !ac.signal.aborted) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let sep = buf.indexOf('\n\n');
        while (sep !== -1) {
          const block = buf.slice(0, sep);
          buf = buf.slice(sep + 2);
          let evName = 'message';
          const dataLines: string[] = [];
          for (const line of block.split('\n')) {
            if (line.startsWith('event:')) evName = line.slice(6).trim();
            else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
          }
          if (dataLines.length > 0) handleSseEvent(evName, dataLines.join('\n'));
          sep = buf.indexOf('\n\n');
        }
      }
      if (!stopped && !ac.signal.aborted) {
        update({ connection: 'reconnecting' });
        scheduleReconnect();
      }
    } catch {
      if (!stopped && !ac.signal.aborted) {
        update({ connection: 'reconnecting' });
        scheduleReconnect();
      }
    }
  }

  function connectStream() {
    if (stopped || state.needsAuth) return;
    const lastSeq = state.seqWindow.max_seq || 0;

    if (authToken) {
      eventSource?.close();
      eventSource = null;
      connectFetchStream(lastSeq);
      return;
    }

    eventSource?.close();
    const es = new EventSource(`${baseUrl}/api/v1/stream?lastEventId=${lastSeq}`);
    eventSource = es;

    es.onopen = () => {
      retryAttempt = 0;
      update({ connection: state.parseWarnings.length > 0 ? 'degraded' : 'live' });
    };
    for (const evName of ['delta', 'state', 'warning', 'reset', 'hello']) {
      es.addEventListener(evName, (ev) => handleSseEvent(evName, (ev as MessageEvent).data));
    }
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
        { cache: 'no-store', headers: authHeaders() },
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
        if (!stopped && !state.needsAuth) connectStream();
      });
    },
    stop() {
      stopped = true;
      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (uiSaveTimer !== null) {
        clearTimeout(uiSaveTimer);
        uiSaveTimer = null;
      }
      eventSource?.close();
      eventSource = null;
      streamAbort?.abort();
      streamAbort = null;
    },
    fetchOlderEvents,
    async fetchDiff(taskId, opts = {}) {
      const qs = new URLSearchParams({ task_id: taskId });
      if (opts.file) qs.set('file', opts.file);
      if (opts.offset !== undefined) qs.set('offset', String(opts.offset));
      if (opts.limit !== undefined) qs.set('limit', String(opts.limit));
      const res = await fetch(`${baseUrl}/api/v1/diff?${qs.toString()}`, {
        cache: 'no-store',
        headers: authHeaders(),
      });
      if (!res.ok) throw new Error(`Diff HTTP ${res.status}`);
      return res.json();
    },
    async fetchFile(filePath, opts = {}) {
      const qs = new URLSearchParams({ path: filePath });
      if (opts.offset !== undefined) qs.set('offset', String(opts.offset));
      if (opts.limit !== undefined) qs.set('limit', String(opts.limit));
      const res = await fetch(`${baseUrl}/api/v1/file?${qs.toString()}`, {
        cache: 'no-store',
        headers: authHeaders(),
      });
      if (!res.ok) throw new Error(`File HTTP ${res.status}`);
      return res.json();
    },
    async sendControl(req) {
      const idemKey =
        req.idempotency_key ??
        `ui-${typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID().slice(0, 12) : Date.now()}`;
      const res = await fetch(`${baseUrl}/api/v1/control`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ ...req, idempotency_key: idemKey }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 409) {
        await loadSnapshot();
        return {
          ok: false,
          status: 409,
          conflict: true,
          current_revision: json.current_revision,
          code: json.code,
          message: json.message ?? 'Revision conflict',
        };
      }
      if (!res.ok) {
        return {
          ok: false,
          status: res.status,
          code: json.code,
          message: json.message ?? `HTTP ${res.status}`,
        };
      }
      return {
        ok: true,
        status: res.status,
        cmd_id: json.cmd_id,
        deduplicated: Boolean(json.deduplicated),
        revision: json.revision,
      };
    },
    async loadUiState() {
      const res = await fetch(`${baseUrl}/api/v1/ui-state`, {
        cache: 'no-store',
        headers: authHeaders(),
      });
      if (!res.ok) return {};
      return res.json();
    },
    async saveUiState(patch) {
      if (!state.capabilities.ui_state_writable || state.capabilities.read_only_remote) return;
      pendingUiPatch = { ...pendingUiPatch, ...patch };
      if (uiSaveTimer !== null) clearTimeout(uiSaveTimer);
      uiSaveTimer = window.setTimeout(async () => {
        uiSaveTimer = null;
        const body = pendingUiPatch;
        pendingUiPatch = {};
        try {
          await fetch(`${baseUrl}/api/v1/ui-state`, {
            method: 'PUT',
            headers: authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify(body),
          });
        } catch {
          // Best effort
        }
      }, 250);
    },
    refreshSnapshot: loadSnapshot,
    setAuthToken(token) {
      authToken = token.trim() || null;
      update({ needsAuth: false });
      loadSnapshot().then(() => {
        if (!stopped && !state.needsAuth) connectStream();
      });
    },
    hasAuthToken() {
      return Boolean(authToken);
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
