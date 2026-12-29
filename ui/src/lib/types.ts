export type TaskStatus =
  | 'pending'
  | 'ready'
  | 'claimed'
  | 'running'
  | 'paused'
  | 'verifying'
  | 'repair'
  | 'hitl_gate'
  | 'blocked_upstream'
  | 'stalled'
  | 'orphaned'
  | 'done'
  | 'failed';

export type EventProvenance = 'system' | 'agent';

export type TelemetryMode = 'tokens_and_cost' | 'tokens_only' | 'steps_only';

export type ThemeMode = 'daemon-arcade' | 'host-adaptive' | 'minimal-stealth';

export type ViewId = 'stage' | 'workspace' | 'kanban' | 'graph';

export type ConnectionState = 'connecting' | 'live' | 'reconnecting' | 'degraded' | 'error';

export interface UsageTotals {
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  total_tokens: number;
  cost_usd: number | null;
  telemetry_mode: TelemetryMode;
  partial_telemetry?: boolean;
}

export interface BudgetPolicy {
  max_total_tokens: number;
  include_cache_read_tokens: boolean;
  soft_warn_ratio: number;
  max_cost_usd: number;
  max_wall_seconds: number;
}

export interface StallPolicy {
  warn_idle_seconds: number;
  nudge_idle_seconds: number;
  orphan_idle_seconds: number;
}

export interface RunPolicy {
  max_concurrency: number;
  default_max_attempts: number;
  require_hitl_for_merge: boolean;
  allow_auto_worktree_cleanup: boolean;
  budget: BudgetPolicy;
  stall: StallPolicy;
}

export interface Manifest {
  schema_version: string;
  run_id: string;
  revision: number;
  title: string;
  status: string;
  topology: string;
  adapter: string;
  repo_root: string;
  base_branch: string;
  base_commit: string;
  created_at: string;
  updated_at: string;
  policy: RunPolicy;
  usage_totals: UsageTotals;
}

export interface TaskIsolation {
  mode: 'branch' | 'worktree' | 'inherit' | string;
  branch?: string | null;
  worktree_path?: string | null;
}

export interface TaskVerification {
  command: string | null;
  require_independent_verifier: boolean;
  last_exit_code: number | null;
  last_checked_at: string | null;
  verifier_verdict: 'pass' | 'fail' | 'pending' | null;
}

export interface HitlGate {
  required_on: string;
  gate_type?: string;
  status: string;
  reason: string | null;
}

export interface Task {
  id: string;
  title: string;
  wave: number;
  status: TaskStatus;
  owner: string | null;
  depends_on: string[];
  leases: string[];
  isolation: TaskIsolation;
  attempts: number;
  max_attempts: number;
  verification: TaskVerification | null;
  hitl_gate: HitlGate | null;
  artifact_path: string | null;
  last_seq: number | null;
  updated_at: string;
}

export interface DirtyCounts {
  added: number;
  modified: number;
  deleted: number;
}

export interface AgentActivity {
  label: string;
  started_at: string;
  is_active_step: boolean;
}

export interface AgentHandle {
  adapter: string;
  driver?: string | null;
  conversation_id?: string | null;
  pid?: number | null;
  tmux_pane?: string | null;
  tmux_session?: string | null;
  stdout_log_path?: string | null;
}

export interface AgentUsage {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_tokens?: number;
  cost_usd?: number | null;
  steps?: number;
  telemetry_mode?: TelemetryMode;
}

export interface Agent {
  schema_version?: string;
  name: string;
  role: string;
  model?: string | null;
  status: string;
  current_task_id?: string | null;
  activity?: AgentActivity;
  isolation?: TaskIsolation & { dirty_files?: DirtyCounts };
  handle?: AgentHandle;
  heartbeat_at?: string;
  last_seq?: number | null;
  usage?: AgentUsage;
  error?: { exit_code?: number | null; stderr_tail?: string; quota_error?: boolean } | null;
}

export interface SwarmEvent {
  seq: number;
  ts: string;
  type: string;
  actor: string;
  task_id: string | null;
  refs: number[];
  provenance: EventProvenance;
  data: Record<string, unknown>;
}

export interface SeqWindow {
  min_seq: number;
  max_seq: number;
  has_more: boolean;
}

export interface ParseWarning {
  code: string;
  file?: string;
  offset?: number;
  bytes?: number;
  message?: string;
}

export interface NarratorPayload {
  source: string | null;
  view_json_raw: string | null;
  view_html_raw: string | null;
  parse_error: string | null;
  updated_at: string | null;
}

export interface StudioCapabilities {
  steering_enabled: boolean;
  read_only_remote: boolean;
  ui_state_writable: boolean;
  ws_logs_enabled: boolean;
  waiting_for_init?: boolean;
}

export interface StudioSnapshot {
  schema_version: string;
  mode: string;
  server_time: string;
  capabilities: StudioCapabilities;
  manifest: Manifest | null;
  tasks: { revision: number; tasks: Task[] };
  agents: Agent[];
  events: SwarmEvent[];
  seq_window: SeqWindow;
  parse_warnings: ParseWarning[];
  narrator: NarratorPayload | null;
}

export interface EventsResponse {
  events: SwarmEvent[];
  min_seq: number;
  max_seq: number;
  has_more: boolean;
  parse_warnings: ParseWarning[];
}

export interface VerifyLogTail {
  path: string;
  total_bytes: number;
  tail_content: string;
  exit_code: number | null;
  last_checked_at: string | null;
}

export interface DiffPage {
  task_id: string;
  diff_base: string | null;
  files: string[];
  counts: DirtyCounts;
  out_of_lease: string[];
  total_bytes: number;
  offset: number;
  next_offset: number | null;
  has_more: boolean;
  diff: string;
  verify_log_tail: VerifyLogTail | null;
}

export interface FilePage {
  path: string;
  total_bytes: number;
  offset: number;
  next_offset: number | null;
  has_more: boolean;
  truncated_binary: boolean;
  content: string;
}

export interface InspectorTarget {
  kind: 'agent' | 'task' | 'event' | 'gate';
  id: string;
  highlightSeq?: number;
}

export interface FrameCaptureHandle {
  renderAtSeq: (
    seq: number | null,
    targetCanvas?: HTMLCanvasElement,
    width?: number,
    height?: number,
  ) => void;
}

export interface StudioStoreState {
  connection: ConnectionState;
  errorMessage: string | null;
  capabilities: StudioCapabilities;
  mode: string;
  manifest: Manifest | null;
  baseTasks: Task[];
  baseAgents: Agent[];
  events: SwarmEvent[];
  seqWindow: SeqWindow;
  parseWarnings: ParseWarning[];
  narrator: NarratorPayload | null;
  activeView: ViewId;
  inspectorTarget: InspectorTarget | null;
  replayCursor: number | null;
  loadingOlder: boolean;
}

export interface StudioViewProps {
  snapshot: StudioStoreState;
  activeTasks: Task[];
  activeAgents: Agent[];
  activeEvents: SwarmEvent[];
  isReplayMode: boolean;
  scheme: 'light' | 'dark';
  onSelectInspector: (target: InspectorTarget) => void;
  onJumpToSeq: (seq: number) => void;
  onRegisterCaptureHandle?: (handle: FrameCaptureHandle | null) => void;
}
