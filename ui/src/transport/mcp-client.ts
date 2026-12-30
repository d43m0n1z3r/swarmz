import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import { z } from 'zod';
import { applyMcpHostTokens } from '../lib/theme';
import type {
  DiffPage,
  EventsResponse,
  FilePage,
  InspectorTarget,
  StudioStoreState,
  SwarmEvent,
  ViewId,
} from '../lib/types';
import type {
  ControlRequest,
  ControlResponse,
  StudioTransport,
  UiState,
} from './sse-client';

export interface McpHostCapabilities {
  canCallServerTool: boolean;
  canSendMessage: boolean;
  canUpdateModelContext: boolean;
  canOpenLinks: boolean;
  canToggleAuxPane: boolean;
}

export interface ContextBlock {
  type: 'text';
  text: string;
  label?: string;
  description?: string;
  groupLabel?: string;
}

declare const __SWARMZ_MCP_MODE__: boolean;

export function isMcpAppEnvironment(): boolean {
  if (typeof __SWARMZ_MCP_MODE__ !== 'undefined' && __SWARMZ_MCP_MODE__) {
    return true;
  }
  if (typeof window === 'undefined') return false;
  return window.parent !== window && window.location.protocol === 'about:';
}

const MAX_IN_FLIGHT = 16;

function mergeEventsBySeq(existing: SwarmEvent[], incoming: SwarmEvent[]): SwarmEvent[] {
  if (incoming.length === 0) return existing;
  const map = new Map<number, SwarmEvent>();
  for (const ev of existing) map.set(ev.seq, ev);
  for (const ev of incoming) map.set(ev.seq, ev);
  return [...map.values()].sort((a, b) => a.seq - b.seq);
}

function toFileUri(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  if (normalized.startsWith('file://')) return normalized;
  if (/^[a-zA-Z]:\//.test(normalized)) {
    return `file:///${encodeURI(normalized)}`;
  }
  return `file://${encodeURI(normalized.startsWith('/') ? normalized : `/${normalized}`)}`;
}

export function createMcpClient(opts: {
  onHostThemeChange?: (scheme: 'light' | 'dark') => void;
} = {}): StudioTransport & {
  setView(view: ViewId): void;
  selectInspector(target: InspectorTarget | null): void;
  setReplayCursor(seq: number | null): void;
  ensureSeqLoaded(seq: number): Promise<boolean>;
  getHostCapabilities(): McpHostCapabilities;
  sendMessage(text: string, target?: 'current' | 'new'): Promise<{ ok: boolean; error?: string }>;
  updateModelContext(blocks: ContextBlock[]): Promise<{ ok: boolean; error?: string }>;
  openFileInAuxPane(filePath: string): Promise<{ ok: boolean; unsupported?: boolean; error?: string }>;
  openExternalLink(url: string): Promise<void>;
} {
  const listeners = new Set<() => void>();
  let app: App | null = null;
  let pollTimer: number | null = null;
  let uiSaveTimer: number | null = null;
  let pendingUiPatch: Partial<UiState> = {};
  let stopped = true;
  let inFlight = 0;
  const waiters: Array<() => void> = [];

  let hostCaps: McpHostCapabilities = {
    canCallServerTool: false,
    canSendMessage: false,
    canUpdateModelContext: false,
    canOpenLinks: false,
    canToggleAuxPane: true,
  };

  let state: StudioStoreState & { needsAuth?: boolean } = {
    connection: 'connecting',
    errorMessage: null,
    needsAuth: false,
    capabilities: {
      steering_enabled: false,
      read_only_remote: false,
      ui_state_writable: true,
      ws_logs_enabled: false,
    },
    mode: 'mcp_app',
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

  async function withConcurrencyLimit<T>(fn: () => Promise<T>): Promise<T> {
    if (inFlight >= MAX_IN_FLIGHT) {
      await new Promise<void>((resolve) => waiters.push(resolve));
    }
    inFlight += 1;
    try {
      return await fn();
    } finally {
      inFlight -= 1;
      const next = waiters.shift();
      if (next) next();
    }
  }

  async function callTool<T = Record<string, unknown>>(
    name: string,
    args: Record<string, unknown>,
  ): Promise<T> {
    if (!app) throw new Error('MCP client not connected');
    return withConcurrencyLimit(async () => {
      const res = await app!.callServerTool({ name, arguments: args });
      if (res.isError) {
        const msg =
          Array.isArray(res.content) && res.content[0] && 'text' in res.content[0]
            ? String((res.content[0] as { text?: string }).text)
            : `Tool ${name} failed`;
        throw new Error(msg);
      }
      return (res.structuredContent ?? {}) as T;
    });
  }

  function applySnapshot(sc: Record<string, unknown>) {
    const caps = (sc.capabilities ?? state.capabilities) as StudioStoreState['capabilities'];
    const uiState = (sc.ui_state ?? null) as UiState | null;
    update({
      connection: 'live',
      errorMessage: null,
      manifest: (sc.manifest ?? null) as StudioStoreState['manifest'],
      baseTasks: (Array.isArray(sc.tasks) ? sc.tasks : []) as StudioStoreState['baseTasks'],
      baseAgents: (Array.isArray(sc.agents) ? sc.agents : []) as StudioStoreState['baseAgents'],
      capabilities: caps,
      seqWindow: {
        min_seq: state.seqWindow.min_seq,
        max_seq: Number(sc.latest_seq ?? state.seqWindow.max_seq ?? 0),
        has_more: state.seqWindow.has_more,
      },
      activeView: (sc.initial_view ?? uiState?.active_view ?? state.activeView) as ViewId,
    });
  }

  function schedulePoll() {
    if (stopped) return;
    if (pollTimer !== null) clearTimeout(pollTimer);
    const hasActive = state.baseTasks.some((t) =>
      ['claimed', 'running', 'verifying', 'repair'].includes(t.status),
    );
    const delay =
      typeof document !== 'undefined' && document.hidden
        ? 60_000
        : hasActive
          ? 1_000
          : 15_000;

    pollTimer = window.setTimeout(async () => {
      if (stopped) return;
      try {
        const evRes = await callTool<{
          events?: SwarmEvent[];
          latest_seq?: number;
          has_more?: boolean;
        }>('swarmz_get_events', {
          since: state.seqWindow.max_seq || 0,
          limit: 200,
        });
        const incoming = Array.isArray(evRes.events) ? evRes.events : [];
        if (incoming.length > 0) {
          const merged = mergeEventsBySeq(state.events, incoming);
          update({
            events: merged,
            seqWindow: {
              min_seq: merged[0]?.seq ?? 0,
              max_seq: Math.max(state.seqWindow.max_seq, Number(evRes.latest_seq ?? 0)),
              has_more: Boolean(evRes.has_more),
            },
          });
          // Refresh snapshot when events arrive
          const snap = await callTool<Record<string, unknown>>('swarmz_get_snapshot', {});
          applySnapshot(snap);
        }
      } catch {
        // Ignore transient poll errors on abort/reload
      }
      schedulePoll();
    }, delay);
  }

  function applyHostContext(ctx: Record<string, unknown> | undefined) {
    if (!ctx) return;
    const theme = ctx.theme === 'light' || ctx.theme === 'dark' ? ctx.theme : undefined;
    if (theme) applyDocumentTheme(theme);
    const styles = ctx.styles as { variables?: Record<string, string | undefined> } | undefined;
    if (styles?.variables) {
      applyHostStyleVariables(styles.variables as Parameters<typeof applyHostStyleVariables>[0]);
      const scheme = applyMcpHostTokens(styles.variables, theme);
      opts.onHostThemeChange?.(scheme);
    }
  }

  const client = {
    start() {
      if (!stopped) return;
      stopped = false;

      const instance = new App({ name: 'Swarmz Live Studio', version: '0.2.0' }, {});
      app = instance;

      // Register ALL handlers synchronously BEFORE calling app.connect()
      instance.ontoolinput = () => {
        // Input args handled cleanly on tool result
      };
      instance.ontoolresult = (result) => {
        const sc = result?.structuredContent as Record<string, unknown> | undefined;
        if (sc) applySnapshot(sc);
      };
      instance.ontoolcancelled = () => {
        // Keep last valid state
      };
      instance.onhostcontextchanged = (ctx) => {
        applyHostContext(ctx as unknown as Record<string, unknown>);
      };

      instance
        .connect()
        .then(async () => {
          const ctx = instance.getHostContext();
          applyHostContext(ctx as unknown as Record<string, unknown>);
          const rawCaps = (instance.getHostCapabilities() ?? {}) as Record<string, unknown>;
          hostCaps = {
            canCallServerTool: true,
            canSendMessage: Boolean(rawCaps.message),
            canUpdateModelContext: Boolean(rawCaps.updateModelContext),
            canOpenLinks: Boolean(rawCaps.openLinks),
            canToggleAuxPane: true,
          };
          const snap = await callTool<Record<string, unknown>>('swarmz_get_snapshot', {});
          applySnapshot(snap);
          const evRes = await callTool<{
            events?: SwarmEvent[];
            latest_seq?: number;
            has_more?: boolean;
          }>('swarmz_get_events', { limit: 200 });
          const evs = Array.isArray(evRes.events) ? evRes.events : [];
          update({
            events: evs,
            seqWindow: {
              min_seq: evs[0]?.seq ?? 0,
              max_seq: Number(evRes.latest_seq ?? 0),
              has_more: Boolean(evRes.has_more),
            },
          });
          schedulePoll();
        })
        .catch((err) => {
          update({
            connection: 'error',
            errorMessage: err instanceof Error ? err.message : String(err),
          });
        });
    },
    stop() {
      stopped = true;
      if (pollTimer !== null) {
        clearTimeout(pollTimer);
        pollTimer = null;
      }
      if (uiSaveTimer !== null) {
        clearTimeout(uiSaveTimer);
        uiSaveTimer = null;
      }
      app?.close?.().catch(() => {});
      app = null;
    },
    async fetchOlderEvents(beforeSeq: number, limit = 200): Promise<EventsResponse> {
      update({ loadingOlder: true });
      try {
        const res = await callTool<{
          events?: SwarmEvent[];
          latest_seq?: number;
          has_more?: boolean;
        }>('swarmz_get_events', { beforeSeq, limit });
        const merged = mergeEventsBySeq(state.events, res.events ?? []);
        update({
          events: merged,
          seqWindow: {
            min_seq: merged[0]?.seq ?? 0,
            max_seq: Math.max(state.seqWindow.max_seq, Number(res.latest_seq ?? 0)),
            has_more: Boolean(res.has_more),
          },
          loadingOlder: false,
        });
        return {
          events: res.events ?? [],
          min_seq: merged[0]?.seq ?? 0,
          max_seq: Number(res.latest_seq ?? 0),
          has_more: Boolean(res.has_more),
          parse_warnings: [],
        };
      } catch (err) {
        update({ loadingOlder: false });
        throw err;
      }
    },
    async fetchDiff(
      taskId: string,
      optsArg: { file?: string; offset?: number; limit?: number } = {},
    ): Promise<DiffPage> {
      const res = await callTool<Record<string, unknown>>('swarmz_get_diff', {
        task_id: taskId,
        file: optsArg.file,
        offset: optsArg.offset ?? 0,
        max_bytes: optsArg.limit ?? 262_144,
        include_verify_log: true,
      });
      const files = Array.isArray(res.files) ? (res.files as string[]) : [];
      return {
        task_id: String(res.task_id ?? taskId),
        diff_base: (res.branch as string | null) ?? null,
        files,
        counts: { added: 0, modified: files.length, deleted: 0 },
        out_of_lease: Array.isArray(res.out_of_lease) ? (res.out_of_lease as string[]) : [],
        total_bytes: Number(res.total_bytes ?? 0),
        offset: Number(res.offset ?? 0),
        next_offset: (res.next_offset as number | null) ?? null,
        has_more: Boolean(res.has_more),
        diff: String(res.chunk ?? ''),
        verify_log_tail:
          typeof res.verify_log_tail === 'string'
            ? {
                path: `.swarmz/artifacts/${taskId}/verify.log`,
                total_bytes: res.verify_log_tail.length,
                tail_content: res.verify_log_tail,
                exit_code: null,
                last_checked_at: null,
              }
            : null,
      };
    },
    async fetchFile(filePath: string): Promise<FilePage> {
      return {
        path: filePath,
        total_bytes: 0,
        offset: 0,
        next_offset: null,
        has_more: false,
        truncated_binary: false,
        content: '',
      };
    },
    async sendControl(req: ControlRequest): Promise<ControlResponse> {
      const idemKey =
        req.idempotency_key ??
        `mcp-${typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID().slice(0, 12) : Date.now()}`;
      try {
        const res = await callTool<Record<string, unknown>>('swarmz_control', {
          action: req.action,
          target: req.target ?? {},
          payload: req.payload ?? {},
          expected_revision: req.expected_revision,
          idempotency_key: idemKey,
        });
        return {
          ok: Boolean(res.ok),
          status: res.conflict ? 409 : res.ok ? 202 : 400,
          cmd_id: (res.cmd_id as string | null) ?? null,
          deduplicated: Boolean(res.deduplicated),
          conflict: Boolean(res.conflict),
          current_revision: res.current_revision as number | undefined,
          revision: res.revision as number | undefined,
          code: res.error as string | undefined,
          message: res.error as string | undefined,
        };
      } catch (err) {
        return {
          ok: false,
          status: 500,
          message: err instanceof Error ? err.message : String(err),
        };
      }
    },
    async loadUiState(): Promise<UiState> {
      const snap = await callTool<Record<string, unknown>>('swarmz_get_snapshot', {});
      return (snap.ui_state ?? {}) as UiState;
    },
    async saveUiState(patch: Partial<UiState>): Promise<void> {
      pendingUiPatch = { ...pendingUiPatch, ...patch };
      if (uiSaveTimer !== null) clearTimeout(uiSaveTimer);
      uiSaveTimer = window.setTimeout(async () => {
        uiSaveTimer = null;
        const payload = pendingUiPatch;
        pendingUiPatch = {};
        try {
          await callTool('swarmz_save_ui_state', { state: payload });
        } catch {
          // Best effort
        }
      }, 250);
    },
    async refreshSnapshot() {
      const snap = await callTool<Record<string, unknown>>('swarmz_get_snapshot', {});
      applySnapshot(snap);
    },
    setAuthToken() {
      // MCP uses stdio host channel; no browser token required
    },
    hasAuthToken() {
      return true;
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot() {
      return state;
    },
    setView(view: ViewId) {
      if (state.activeView !== view) {
        update({ activeView: view });
        client.saveUiState({ active_view: view });
      }
    },
    selectInspector(target: InspectorTarget | null) {
      update({ inspectorTarget: target });
    },
    setReplayCursor(seq: number | null) {
      update({ replayCursor: seq });
    },
    async ensureSeqLoaded(targetSeq: number): Promise<boolean> {
      if (state.events.some((e) => e.seq === targetSeq)) return true;
      let iterations = 0;
      while (iterations < 20 && state.seqWindow.has_more && targetSeq < state.seqWindow.min_seq) {
        iterations += 1;
        await client.fetchOlderEvents(state.seqWindow.min_seq, 200);
        if (state.events.some((e) => e.seq === targetSeq)) return true;
      }
      return state.events.some((e) => e.seq === targetSeq);
    },
    getHostCapabilities(): McpHostCapabilities {
      return { ...hostCaps };
    },
    async sendMessage(text: string) {
      if (!app || !hostCaps.canSendMessage) return { ok: false, error: 'unsupported' };
      try {
        await app.sendMessage({ role: 'user', content: [{ type: 'text', text }] });
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },
    async updateModelContext(blocks: ContextBlock[]) {
      if (!app || !hostCaps.canUpdateModelContext) return { ok: false, error: 'unsupported' };
      try {
        await app.updateModelContext({
          content: blocks.map((b) => ({
            type: 'text' as const,
            text: b.text,
            ...(b.label
              ? {
                  _meta: {
                    'com.google.antigravity/ui': {
                      label: b.label,
                      description: b.description ?? '',
                      group: { label: b.groupLabel ?? 'Swarmz' },
                    },
                  },
                }
              : {}),
          })),
        });
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },
    async openFileInAuxPane(filePath: string) {
      if (!app || !hostCaps.canToggleAuxPane) {
        return { ok: false, unsupported: true };
      }
      try {
        const res = await app.request(
          {
            method: 'com.google.antigravity/toggle-aux-pane',
            params: { tabType: 'fileView', uri: toFileUri(filePath) },
          },
          z.object({ isError: z.boolean().optional() }).passthrough(),
        );
        if (res.isError) return { ok: false, error: 'Side pane unavailable' };
        return { ok: true };
      } catch (err) {
        const code = (err as { code?: number })?.code;
        if (code === -32601) {
          hostCaps.canToggleAuxPane = false;
          return { ok: false, unsupported: true };
        }
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    },
    async openExternalLink(url: string) {
      if (!app || !hostCaps.canOpenLinks) return;
      if (!/^https?:\/\//i.test(url)) return;
      await app.openLink({ url }).catch(() => {});
    },
  };

  return client;
}
