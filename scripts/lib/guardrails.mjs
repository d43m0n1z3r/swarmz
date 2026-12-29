import { execFileSync } from 'node:child_process';

// ---------------------------------------------------------------------------
// P3-F04: Deterministic Stall, Deadlock & Orphan Recovery Monitor
// ---------------------------------------------------------------------------

export const DEFAULT_STALL_POLICY = Object.freeze({
  warn_idle_seconds: 120,
  nudge_idle_seconds: 240,
  orphan_idle_seconds: 480,
  max_nudges_per_episode: 2,
});

export function checkPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    if (err?.code === 'EPERM') return true;
    return false;
  }
}

export function checkTmuxPaneAlive(tmuxPane, execFn = execFileSync) {
  if (!tmuxPane || typeof tmuxPane !== 'string') return false;
  try {
    const out = execFn('tmux', ['list-panes', '-a', '-F', '#{pane_id}'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
    });
    const panes = String(out)
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    return panes.includes(tmuxPane.trim());
  } catch {
    return false;
  }
}

function getLatestActivityMs(agent) {
  const hb = agent?.heartbeat_at ? Date.parse(agent.heartbeat_at) : NaN;
  const started = agent?.activity?.started_at ? Date.parse(agent.activity.started_at) : NaN;
  const vals = [hb, started].filter((n) => Number.isFinite(n));
  if (vals.length === 0) return null;
  return Math.max(...vals);
}

function isAgentWaitingOnHuman(agent, task) {
  if (agent?.status === 'waiting_on_human' || agent?.status === 'paused') return true;
  if (task?.status === 'hitl_gate' || task?.status === 'paused') return true;
  if (task?.hitl_gate?.status === 'pending') return true;
  return false;
}

function defaultLivenessCheck(agent) {
  const handle = agent?.handle;
  if (!handle) return { checked: false, alive: true, reason: 'no_handle' };
  if (typeof handle.tmux_pane === 'string' && handle.tmux_pane.length > 0) {
    const paneAlive = checkTmuxPaneAlive(handle.tmux_pane);
    if (paneAlive) return { checked: true, alive: true, reason: 'tmux_pane_alive' };
    if (Number.isInteger(handle.pid) && handle.pid > 0) {
      const pidAlive = checkPidAlive(handle.pid);
      return {
        checked: true,
        alive: pidAlive,
        reason: pidAlive ? 'pid_alive_pane_gone' : `PID ${handle.pid} and tmux pane ${handle.tmux_pane} not alive`,
      };
    }
    return { checked: true, alive: false, reason: `tmux pane ${handle.tmux_pane} not alive` };
  }
  if (Number.isInteger(handle.pid) && handle.pid > 0) {
    const pidAlive = checkPidAlive(handle.pid);
    return {
      checked: true,
      alive: pidAlive,
      reason: pidAlive ? 'pid_alive' : `PID ${handle.pid} not alive`,
    };
  }
  // Host-managed conversation handle (e.g., Antigravity)
  if (handle.conversation_id) {
    return { checked: false, alive: true, reason: 'conversation_handle_present' };
  }
  return { checked: false, alive: true, reason: 'no_os_handle' };
}

export function classifyIdleAgent(
  agent,
  task,
  { nowMs = Date.now(), policy = {}, liveness = defaultLivenessCheck, nudgeCount = 0 } = {},
) {
  const merged = { ...DEFAULT_STALL_POLICY, ...(policy ?? {}) };

  if (isAgentWaitingOnHuman(agent, task)) {
    return {
      agent: agent.name,
      task_id: task?.id ?? agent.current_task_id ?? null,
      idle_seconds: 0,
      classification: 'waiting_on_human',
      nudge_count: nudgeCount,
      reason: 'Parked on human approval or pause gate',
      recommended_actions: [],
    };
  }

  const activeTask =
    task && ['claimed', 'running', 'stalled', 'verifying', 'repair'].includes(task.status);
  const activeAgent = ['claimed', 'running', 'stalled'].includes(agent?.status);
  if (!activeTask && !activeAgent) {
    return {
      agent: agent.name,
      task_id: task?.id ?? agent.current_task_id ?? null,
      idle_seconds: 0,
      classification: 'dormant',
      nudge_count: 0,
      reason: 'No active task assigned',
      recommended_actions: [],
    };
  }

  const lastMs = getLatestActivityMs(agent);
  const idleSeconds = lastMs === null ? Infinity : Math.max(0, Math.floor((nowMs - lastMs) / 1000));

  if (idleSeconds < merged.warn_idle_seconds) {
    return {
      agent: agent.name,
      task_id: task?.id ?? agent.current_task_id ?? null,
      idle_seconds: idleSeconds,
      classification: 'active',
      nudge_count: 0,
      reason: `Active (${idleSeconds}s idle)`,
      recommended_actions: [],
    };
  }

  if (idleSeconds < merged.nudge_idle_seconds) {
    return {
      agent: agent.name,
      task_id: task?.id ?? agent.current_task_id ?? null,
      idle_seconds: idleSeconds,
      classification: 'slow',
      nudge_count: nudgeCount,
      reason: `No tool step or heartbeat for ${idleSeconds}s`,
      recommended_actions: agent?.handle?.tmux_pane ? ['attach'] : [],
    };
  }

  if (idleSeconds < merged.orphan_idle_seconds) {
    if (nudgeCount < 1) {
      return {
        agent: agent.name,
        task_id: task?.id ?? agent.current_task_id ?? null,
        idle_seconds: idleSeconds,
        classification: 'nudge_due',
        nudge_count: nudgeCount + 1,
        reason: `No tool step or heartbeat for ${idleSeconds}s`,
        recommended_actions: ['nudge', ...(agent?.handle?.tmux_pane ? ['attach'] : [])],
      };
    }
    return {
      agent: agent.name,
      task_id: task?.id ?? agent.current_task_id ?? null,
      idle_seconds: idleSeconds,
      classification: 'slow',
      nudge_count: nudgeCount,
      reason: `Awaiting response after nudge (${idleSeconds}s idle)`,
      recommended_actions: agent?.handle?.tmux_pane ? ['attach'] : [],
    };
  }

  // >= orphan_idle_seconds: check OS / tmux liveness
  const probe = liveness(agent);
  if (probe && probe.alive === false) {
    return {
      agent: agent.name,
      task_id: task?.id ?? agent.current_task_id ?? null,
      idle_seconds: idleSeconds,
      classification: 'orphaned',
      nudge_count: nudgeCount,
      reason: probe.reason || `Handle lost after ${idleSeconds}s idle`,
      recommended_actions: ['requeue_orphan', 'kill'],
    };
  }

  if (nudgeCount < merged.max_nudges_per_episode) {
    return {
      agent: agent.name,
      task_id: task?.id ?? agent.current_task_id ?? null,
      idle_seconds: idleSeconds,
      classification: 'nudge_due',
      nudge_count: nudgeCount + 1,
      reason: `No tool step or heartbeat for ${idleSeconds}s (final nudge)`,
      recommended_actions: ['nudge', ...(agent?.handle?.tmux_pane ? ['attach'] : [])],
    };
  }

  return {
    agent: agent.name,
    task_id: task?.id ?? agent.current_task_id ?? null,
    idle_seconds: idleSeconds,
    classification: 'escalate_hitl',
    nudge_count: nudgeCount,
    reason: `Max nudges (${merged.max_nudges_per_episode}) exhausted after ${idleSeconds}s idle`,
    recommended_actions: ['requeue_orphan', 'kill', ...(agent?.handle?.tmux_pane ? ['attach'] : [])],
  };
}

export function detectDeadlock(tasks = [], agents = []) {
  const unfinished = tasks.filter(
    (t) =>
      !['done', 'failed', 'hitl_gate', 'paused'].includes(t.status) &&
      t.hitl_gate?.status !== 'pending',
  );
  const activelyProgressing = tasks.filter((t) =>
    ['running', 'verifying', 'repair', 'claimed'].includes(t.status),
  );
  const waitingOnHuman = tasks.filter(
    (t) => t.status === 'hitl_gate' || t.status === 'paused' || t.hitl_gate?.status === 'pending',
  );

  const nonMonitorAgents = agents.filter((a) => a.role !== 'watchdog' && a.role !== 'monitor');
  const allAgentsParked =
    nonMonitorAgents.length === 0 ||
    nonMonitorAgents.every((a) =>
      ['waiting', 'stopped', 'idle', 'paused', 'done', 'orphaned'].includes(a.status),
    );

  const deadlocked =
    unfinished.length > 0 &&
    activelyProgressing.length === 0 &&
    waitingOnHuman.length === 0 &&
    allAgentsParked;

  return {
    deadlocked,
    reason: deadlocked
      ? `All agents parked while ${unfinished.length} non-HITL task(s) remain unfinished`
      : null,
    parked_agents: nonMonitorAgents.map((a) => a.name),
    unfinished_task_ids: unfinished.map((t) => t.id),
  };
}

export function evaluateStalls(
  snapshot,
  { nowMs = Date.now(), episodeState = new Map(), liveness = defaultLivenessCheck } = {},
) {
  const tasks = Array.isArray(snapshot?.tasks)
    ? snapshot.tasks
    : Array.isArray(snapshot?.tasks?.tasks)
      ? snapshot.tasks.tasks
      : [];
  const agents = Array.isArray(snapshot?.agents) ? snapshot.agents : [];
  const policy = { ...DEFAULT_STALL_POLICY, ...(snapshot?.manifest?.policy?.stall ?? {}) };

  const activeTasks = tasks.filter((t) =>
    ['claimed', 'running', 'verifying', 'repair', 'stalled'].includes(t.status),
  );
  const deadlock = detectDeadlock(tasks, agents);

  if (activeTasks.length === 0 && !deadlock.deadlocked) {
    return {
      dormant: true,
      assessments: [],
      deadlock,
      eventsToEmit: [],
      actions: [],
      nextEpisodeState: new Map(),
    };
  }

  const taskById = new Map(tasks.map((t) => [t.id, t]));
  const nextEpisodeState = new Map(episodeState);
  const assessments = [];
  const eventsToEmit = [];
  const actions = [];

  for (const agent of agents) {
    const task = agent.current_task_id ? taskById.get(agent.current_task_id) ?? null : null;
    const prevEpisode = episodeState.get(agent.name) ?? { nudges: 0, escalated: false };
    const assessment = classifyIdleAgent(agent, task, {
      nowMs,
      policy,
      liveness,
      nudgeCount: prevEpisode.nudges,
    });
    assessments.push(assessment);

    if (assessment.classification === 'active') {
      nextEpisodeState.delete(agent.name);
      continue;
    }

    if (assessment.classification === 'nudge_due') {
      nextEpisodeState.set(agent.name, { nudges: assessment.nudge_count, escalated: false });
      eventsToEmit.push({
        type: 'stall_alert',
        actor: 'watchdog',
        task_id: assessment.task_id,
        refs: [],
        provenance: 'system',
        data: {
          state: 'stalled',
          idle_seconds: Number.isFinite(assessment.idle_seconds) ? assessment.idle_seconds : -1,
          nudge_attempt: assessment.nudge_count,
          reason: assessment.reason,
        },
      });
      actions.push({ type: 'nudge', agent: agent.name, task_id: assessment.task_id });
    } else if (assessment.classification === 'orphaned' && !prevEpisode.escalated) {
      nextEpisodeState.set(agent.name, { nudges: assessment.nudge_count, escalated: true });
      eventsToEmit.push({
        type: 'stall_alert',
        actor: 'watchdog',
        task_id: assessment.task_id,
        refs: [],
        provenance: 'system',
        data: {
          state: 'orphaned',
          idle_seconds: Number.isFinite(assessment.idle_seconds) ? assessment.idle_seconds : -1,
          nudge_attempt: assessment.nudge_count,
          reason: assessment.reason,
        },
      });
      actions.push({ type: 'mark_orphaned', agent: agent.name, task_id: assessment.task_id });
    } else if (assessment.classification === 'escalate_hitl' && !prevEpisode.escalated) {
      nextEpisodeState.set(agent.name, { nudges: assessment.nudge_count, escalated: true });
      eventsToEmit.push({
        type: 'hitl_requested',
        actor: 'watchdog',
        task_id: assessment.task_id,
        refs: [],
        provenance: 'system',
        data: {
          gate_type: 'stall_escalated',
          severity: 'high',
          summary: assessment.reason,
          allowed_actions: ['requeue_orphan', 'kill', 'redirect'],
        },
      });
      actions.push({ type: 'escalate_hitl', agent: agent.name, task_id: assessment.task_id });
    }
  }

  return {
    dormant: false,
    assessments,
    deadlock,
    eventsToEmit,
    actions,
    nextEpisodeState,
  };
}

export function reconcileOrphansOnReconnect(
  snapshot,
  { nowMs = Date.now(), liveness = defaultLivenessCheck } = {},
) {
  const tasks = Array.isArray(snapshot?.tasks)
    ? snapshot.tasks
    : Array.isArray(snapshot?.tasks?.tasks)
      ? snapshot.tasks.tasks
      : [];
  const agents = Array.isArray(snapshot?.agents) ? snapshot.agents : [];
  const taskById = new Map(tasks.map((t) => [t.id, t]));

  const orphans = [];
  const eventsToEmit = [];

  for (const agent of agents) {
    if (!['claimed', 'running', 'stalled'].includes(agent.status)) continue;
    const task = agent.current_task_id ? taskById.get(agent.current_task_id) ?? null : null;
    if (isAgentWaitingOnHuman(agent, task)) continue;

    const probe = liveness(agent);
    if (probe && probe.checked && probe.alive === false) {
      const lastMs = getLatestActivityMs(agent);
      const idleSeconds = lastMs === null ? 0 : Math.max(0, Math.floor((nowMs - lastMs) / 1000));
      const reason = probe.reason || `PID ${agent.handle?.pid ?? 'unknown'} not alive on daemon reconnect`;
      const assessment = {
        agent: agent.name,
        task_id: task?.id ?? agent.current_task_id ?? null,
        idle_seconds: idleSeconds,
        classification: 'orphaned',
        nudge_count: 0,
        reason,
        recommended_actions: ['requeue_orphan', 'kill'],
      };
      orphans.push(assessment);
      eventsToEmit.push({
        type: 'stall_alert',
        actor: 'watchdog',
        task_id: assessment.task_id,
        refs: [],
        provenance: 'system',
        data: {
          state: 'orphaned',
          idle_seconds: idleSeconds,
          nudge_attempt: 0,
          reason,
        },
      });
    }
  }

  return { orphans, eventsToEmit };
}

export async function applyOrphanAction({ action, agent, task, killPidFn = null }) {
  if (action === 'requeue_orphan') {
    return {
      action: 'requeue_orphan',
      taskPatch: task ? { status: 'ready', owner: null } : null,
      agentPatch: agent ? { status: 'idle', current_task_id: null } : null,
      preserveWorktree: true,
    };
  }
  if (action === 'kill') {
    const pid = agent?.handle?.pid;
    if (pid && killPidFn) {
      await killPidFn(pid);
    } else if (pid && checkPidAlive(pid)) {
      try {
        process.kill(pid, 'SIGTERM');
      } catch {
        // Already exited
      }
    }
    return {
      action: 'kill',
      taskPatch: task ? { status: 'failed' } : null,
      agentPatch: agent ? { status: 'failed' } : null,
      dirtyFiles: agent?.isolation?.dirty_files ?? null,
      preserveWorktree: true,
    };
  }
  throw new Error(`Unsupported orphan action: ${action}`);
}

export function createStallMonitor({
  readSnapshot,
  emitEvent,
  sendNudge,
  updateAgentStatus,
  intervalMs = 30000,
  liveness = defaultLivenessCheck,
} = {}) {
  let timer = null;
  let episodeState = new Map();
  let lastResult = null;

  async function tick(nowMs = Date.now()) {
    const snap = await readSnapshot();
    const res = evaluateStalls(snap, { nowMs, episodeState, liveness });
    episodeState = res.nextEpisodeState;
    lastResult = res;

    if (res.dormant) return res;

    for (const ev of res.eventsToEmit) {
      await emitEvent?.(ev);
    }
    for (const action of res.actions) {
      if (action.type === 'nudge') {
        await sendNudge?.(action);
      } else if (action.type === 'mark_orphaned') {
        await updateAgentStatus?.(action.agent, 'orphaned');
      }
    }
    return res;
  }

  return {
    start() {
      if (timer) return;
      timer = setInterval(() => {
        tick().catch(() => {});
      }, intervalMs);
      timer.unref?.();
    },
    stop() {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    },
    tick,
    getStatus() {
      return {
        running: timer !== null,
        dormant: lastResult?.dormant ?? true,
        trackedEpisodes: episodeState.size,
      };
    },
  };
}

// ---------------------------------------------------------------------------
// P3-F05: Continuous Budget Circuit Breaker, Role Routing & Bounded Repair
// ---------------------------------------------------------------------------

export const DEFAULT_BUDGET_POLICY = Object.freeze({
  max_total_tokens: 500000,
  include_cache_read_tokens: true,
  soft_warn_ratio: 0.75,
  max_cost_usd: 4.0,
  max_wall_seconds: 1800,
  max_steps: 200,
});

export const DEFAULT_ROLE_ROUTING = Object.freeze({
  coordinator: { tier: 'strong', recommended: ['claude', 'codex'] },
  verifier: { tier: 'strong', recommended: ['claude', 'codex'] },
  worker: { tier: 'fast', recommended: ['gemini', 'opencode', 'claude-haiku'] },
  watchdog: { tier: 'none', recommended: [] },
});

export const QUOTA_ERROR_RE =
  /\b429\b|rate[ _-]?limit|quota exceeded|insufficient_quota|overloaded_error|credit balance is too low|RESOURCE_EXHAUSTED/i;

export function computeUsageTotals(agents = [], policy = {}, runStartIso = null, nowMs = Date.now()) {
  const merged = { ...DEFAULT_BUDGET_POLICY, ...(policy ?? {}) };
  let inputTokens = 0;
  let outputTokens = 0;
  let cacheReadTokens = 0;
  let costSum = 0;
  let totalSteps = 0;
  let agentsWithTokens = 0;
  let agentsWithCost = 0;
  let agentsMissingTokens = 0;

  for (const agent of agents) {
    const usage = agent?.usage;
    if (!usage || typeof usage !== 'object') {
      agentsMissingTokens += 1;
      continue;
    }
    const inp = Number.isFinite(usage.input_tokens) ? usage.input_tokens : 0;
    const out = Number.isFinite(usage.output_tokens) ? usage.output_tokens : 0;
    const cache = Number.isFinite(usage.cache_read_tokens) ? usage.cache_read_tokens : 0;
    const steps = Number.isFinite(usage.steps) ? usage.steps : 0;
    totalSteps += steps;

    const reportedTokens =
      (usage.telemetry_mode && usage.telemetry_mode !== 'steps_only') ||
      inp > 0 ||
      out > 0 ||
      cache > 0;
    if (reportedTokens) {
      agentsWithTokens += 1;
      inputTokens += inp;
      outputTokens += out;
      cacheReadTokens += cache;
    } else {
      agentsMissingTokens += 1;
    }

    if (typeof usage.cost_usd === 'number' && Number.isFinite(usage.cost_usd)) {
      agentsWithCost += 1;
      costSum += usage.cost_usd;
    }
  }

  let telemetryMode = 'steps_only';
  if (agentsWithTokens > 0 && agentsWithCost > 0 && agentsMissingTokens === 0) {
    telemetryMode = 'tokens_and_cost';
  } else if (agentsWithTokens > 0 && agentsMissingTokens === 0) {
    telemetryMode = 'tokens_only';
  } else if (agentsWithTokens > 0) {
    telemetryMode = 'tokens_only';
  }

  const effectiveTokens =
    inputTokens + outputTokens + (merged.include_cache_read_tokens !== false ? cacheReadTokens : 0);

  const startMs = runStartIso ? Date.parse(runStartIso) : NaN;
  const elapsedSeconds = Number.isFinite(startMs) ? Math.max(0, Math.floor((nowMs - startMs) / 1000)) : 0;

  const tokenRatio =
    telemetryMode !== 'steps_only' &&
    typeof merged.max_total_tokens === 'number' &&
    merged.max_total_tokens > 0
      ? effectiveTokens / merged.max_total_tokens
      : null;

  const costRatio =
    agentsWithCost > 0 && typeof merged.max_cost_usd === 'number' && merged.max_cost_usd > 0
      ? costSum / merged.max_cost_usd
      : null;

  const wallRatio =
    typeof merged.max_wall_seconds === 'number' && merged.max_wall_seconds > 0
      ? elapsedSeconds / merged.max_wall_seconds
      : null;

  const stepsRatio =
    typeof merged.max_steps === 'number' && merged.max_steps > 0
      ? totalSteps / merged.max_steps
      : null;

  const finiteRatios = [tokenRatio, costRatio, wallRatio, stepsRatio].filter(
    (r) => typeof r === 'number' && Number.isFinite(r),
  );
  const maxRatio = finiteRatios.length > 0 ? Math.max(...finiteRatios) : 0;

  return {
    input_tokens: inputTokens,
    output_tokens: outputTokens,
    cache_read_tokens: cacheReadTokens,
    total_tokens: effectiveTokens,
    cost_usd: agentsWithCost > 0 ? Number(costSum.toFixed(6)) : null,
    total_steps: totalSteps,
    elapsed_seconds: elapsedSeconds,
    telemetry_mode: telemetryMode,
    ratios: {
      tokens: tokenRatio,
      cost: costRatio,
      wall: wallRatio,
      steps: stepsRatio,
      max: maxRatio,
    },
  };
}

export function evaluateBudget(
  manifest,
  agents = [],
  { nowMs = Date.now(), alreadyWarned = false } = {},
) {
  const policy = { ...DEFAULT_BUDGET_POLICY, ...(manifest?.policy?.budget ?? {}) };
  const totals = computeUsageTotals(agents, policy, manifest?.created_at ?? null, nowMs);
  const softWarn = typeof policy.soft_warn_ratio === 'number' ? policy.soft_warn_ratio : 0.75;

  const breached = [];
  if (totals.ratios.tokens !== null && totals.ratios.tokens >= 1) breached.push('tokens');
  if (totals.ratios.cost !== null && totals.ratios.cost >= 1) breached.push('cost');
  if (totals.ratios.wall !== null && totals.ratios.wall >= 1) breached.push('wall');
  if (totals.ratios.steps !== null && totals.ratios.steps >= 1) breached.push('steps');

  const eventsToEmit = [];
  if (breached.length > 0) {
    eventsToEmit.push({
      type: 'hitl_requested',
      actor: 'system',
      task_id: null,
      refs: [],
      provenance: 'system',
      data: {
        gate_type: 'budget_exceeded',
        severity: 'high',
        summary: `Budget reached ${Math.round(totals.ratios.max * 100)}% (${breached.join(', ')}). New dispatches paused; all worktrees preserved.`,
        allowed_actions: ['raise_budget', 'redirect', 'kill'],
        breached,
        preserve_worktrees: true,
        total_tokens: totals.total_tokens,
        cache_read_tokens: totals.cache_read_tokens,
      },
    });
    return {
      status: 'hard_pause',
      ratio: totals.ratios.max,
      breached,
      totals,
      should_pause_dispatches: true,
      preserve_worktrees: true,
      eventsToEmit,
    };
  }

  if (totals.ratios.max >= softWarn) {
    if (!alreadyWarned) {
      eventsToEmit.push({
        type: 'budget_warning',
        actor: 'system',
        task_id: null,
        refs: [],
        provenance: 'system',
        data: {
          ratio: Number(totals.ratios.max.toFixed(4)),
          total_tokens: totals.total_tokens,
          cache_read_tokens: totals.cache_read_tokens,
          max_total_tokens: policy.max_total_tokens,
          telemetry_mode: totals.telemetry_mode,
        },
      });
    }
    return {
      status: 'soft_warn',
      ratio: totals.ratios.max,
      breached: [],
      totals,
      should_pause_dispatches: false,
      preserve_worktrees: true,
      eventsToEmit,
    };
  }

  return {
    status: 'ok',
    ratio: totals.ratios.max,
    breached: [],
    totals,
    should_pause_dispatches: false,
    preserve_worktrees: true,
    eventsToEmit: [],
  };
}

export function resolveRoleRoute(role, overrides = {}, currentModel = null) {
  const base = DEFAULT_ROLE_ROUTING[role] ?? DEFAULT_ROLE_ROUTING.worker;
  const override = overrides && typeof overrides === 'object' ? overrides[role] : null;
  const recommended = Array.isArray(base.recommended) ? [...base.recommended] : [];
  const cli =
    typeof override === 'string'
      ? override
      : override?.cli ?? override?.driver ?? recommended[0] ?? null;
  const model = (typeof override === 'object' && override?.model) || cli || null;
  const fallbacks = recommended.filter((m) => m !== currentModel && m !== cli && m !== model);

  return {
    role,
    tier: base.tier,
    cli,
    model,
    fallback_models: fallbacks,
  };
}

export function detectQuotaError(textOrError) {
  const text =
    typeof textOrError === 'string'
      ? textOrError
      : textOrError instanceof Error
        ? textOrError.message
        : '';
  if (!text) return { matched: false, signature: null, recommendation: null };

  const match = text.match(QUOTA_ERROR_RE);
  if (!match) return { matched: false, signature: null, recommendation: null };

  const route = resolveRoleRoute('worker');
  return {
    matched: true,
    signature: match[0],
    recommendation: `Auto-park behind hitl_gate (quota_exceeded) and switch worker to fallback: ${route.fallback_models.join(', ') || 'alternate provider'}.`,
  };
}

function normalizeErrorSignature(digest) {
  if (!digest || typeof digest !== 'string') return '';
  return digest
    .replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/g, '')
    .replace(/:\d+:\d+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .slice(0, 240);
}

export function evaluateRepairDecision(
  task,
  verification = {},
  { previousErrorSignatures = [], budgetStatus = 'ok', stopOnIdenticalError = false } = {},
) {
  const maxAttempts = Number.isInteger(task?.max_attempts) ? task.max_attempts : 2;
  const currentAttempts = Number.isInteger(task?.attempts) ? task.attempts : 0;
  const exitCode = verification?.exit_code ?? null;
  const verdict = verification?.verifier_verdict ?? null;
  const requiresVerifier = Boolean(task?.verification?.require_independent_verifier);
  const requiresMergeGate =
    task?.hitl_gate?.required_on === 'pre_merge' || task?.require_hitl_for_merge === true;

  if (exitCode === 0) {
    if (requiresVerifier && verdict !== 'pass' && verdict !== 'fail') {
      return {
        next_status: 'verifying',
        attempts: currentAttempts,
        max_attempts: maxAttempts,
        escalate_reason: null,
        compact_digest: null,
        gate_type: null,
      };
    }
    if (!requiresVerifier || verdict === 'pass') {
      if (requiresMergeGate) {
        return {
          next_status: 'hitl_gate',
          attempts: currentAttempts,
          max_attempts: maxAttempts,
          escalate_reason: 'Ready for human merge approval',
          compact_digest: null,
          gate_type: 'pre_merge',
        };
      }
      return {
        next_status: 'done',
        attempts: currentAttempts,
        max_attempts: maxAttempts,
        escalate_reason: null,
        compact_digest: null,
        gate_type: null,
      };
    }
  }

  // Failure path
  if (budgetStatus === 'hard_pause') {
    return {
      next_status: 'hitl_gate',
      attempts: currentAttempts,
      max_attempts: maxAttempts,
      escalate_reason: 'Budget hard limit reached; repair paused',
      compact_digest: null,
      gate_type: 'budget_exceeded',
    };
  }

  const rawDigest = String(verification?.error_digest ?? `Verification failed (exit_code=${exitCode}, verdict=${verdict})`);
  const compactDigest = rawDigest.length > 2048 ? rawDigest.slice(rawDigest.length - 2048) : rawDigest;
  const sig = normalizeErrorSignature(compactDigest);
  const isRepeated = Boolean(sig && previousErrorSignatures.includes(sig));

  if (isRepeated && (currentAttempts >= maxAttempts || stopOnIdenticalError)) {
    return {
      next_status: 'hitl_gate',
      attempts: currentAttempts,
      max_attempts: maxAttempts,
      escalate_reason: 'Repeated identical verification error',
      compact_digest: compactDigest,
      gate_type: 'repeated_error',
    };
  }

  if (currentAttempts < maxAttempts) {
    return {
      next_status: 'repair',
      attempts: currentAttempts + 1,
      max_attempts: maxAttempts,
      escalate_reason: null,
      compact_digest: compactDigest,
      gate_type: null,
    };
  }

  return {
    next_status: 'hitl_gate',
    attempts: currentAttempts,
    max_attempts: maxAttempts,
    escalate_reason: `Verification failed after ${currentAttempts}/${maxAttempts} attempts`,
    compact_digest: compactDigest,
    gate_type: 'verification_exhausted',
  };
}
