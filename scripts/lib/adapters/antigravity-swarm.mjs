import { detectQuotaError } from '../guardrails.mjs';
import { createNormalizedEvent } from './base.mjs';

export const ADAPTER_ID = 'antigravity-swarm';

const READ_ONLY_ROLES = new Set(['researcher', 'verifier', 'monitor', 'watchdog']);
const RESERVED_NAMES = new Set(['all', 'coordinator']);

export function normalizeMemberName(rawName) {
  if (typeof rawName !== 'string' || rawName.trim().length === 0) {
    throw new Error('Swarm member name must be a non-empty string');
  }
  let name = rawName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^[^a-z0-9]+/, '')
    .replace(/-+$/, '');

  if (name.length === 0) {
    throw new Error(`Cannot normalize swarm member name "${rawName}"`);
  }
  if (RESERVED_NAMES.has(name) || name.startsWith('coordinator-')) {
    name = `w-${name}`;
  }
  if (name.length > 24) {
    name = name.slice(0, 24).replace(/[-_]+$/, '');
  }
  if (!/^[a-z0-9][a-z0-9_-]{0,23}$/.test(name)) {
    throw new Error(`Normalized member name "${name}" violates Antigravity naming rules`);
  }
  return name;
}

export function mapIsolationToWorkspace(isolationMode, role = 'worker') {
  if (READ_ONLY_ROLES.has(String(role).toLowerCase())) {
    return 'inherit';
  }
  const mode = String(isolationMode ?? 'branch').toLowerCase();
  if (mode === 'inherit') return 'inherit';
  if (mode === 'share') return 'share';
  if (mode === 'branch' || mode === 'worktree') return 'branch';
  throw new Error(`Unsupported isolation mode "${isolationMode}" for antigravity-swarm`);
}

export function buildSwarmAddPayload(task, roleBrief = '', opts = {}) {
  const role = opts.role ?? task?.role ?? 'worker';
  const name = normalizeMemberName(opts.name ?? task?.owner ?? task?.id ?? 'worker');
  const workspace = mapIsolationToWorkspace(task?.isolation?.mode ?? opts.isolationMode, role);
  const leases = Array.isArray(task?.leases) ? task.leases : [];
  const nextPeer = opts.reportTo ? `@${normalizeMemberName(opts.reportTo)}` : '@coordinator';

  const lines = [
    `Task ID: ${task?.id ?? 'unknown'}`,
    `Goal: ${task?.title ?? ''}`,
    `Workspace mode: ${workspace}`,
    leases.length > 0 ? `Owned file leases: ${leases.join(', ')}` : 'Owned file leases: NONE (read-only)',
  ];
  if (roleBrief) lines.push(roleBrief.trim());
  if (task?.verification?.command) {
    lines.push(`Verification command: ${task.verification.command}`);
  }
  lines.push(
    `When done, emit completion artifact and post "${nextPeer} [done] <summary>" citing #seq evidence. Never merge without human approval.`,
  );

  const payload = {
    action: 'add',
    name,
    brief: lines.join('\n'),
    workspace,
  };
  if (opts.model) payload.model = opts.model;
  return payload;
}

function parseMentions(text) {
  if (typeof text !== 'string') return [];
  const matches = text.matchAll(/@([a-z0-9][a-z0-9_-]*)/gi);
  return [...new Set([...matches].map((m) => m[1].toLowerCase()))];
}

function parseSeqRefs(text, refMap = null) {
  if (typeof text !== 'string') return [];
  const refs = [];
  for (const m of text.matchAll(/#(\d+)\b/g)) {
    const rawNum = Number(m[1]);
    if (!Number.isInteger(rawNum) || rawNum <= 0) continue;
    const mapped = refMap && typeof refMap.get === 'function' ? refMap.get(rawNum) ?? rawNum : rawNum;
    if (Number.isInteger(mapped) && mapped > 0) refs.push(mapped);
  }
  return [...new Set(refs)];
}

export function detectQuotaAndPlanModelSwitch(text, agentRec, fallbackModels = []) {
  const quota = detectQuotaError(text);
  if (!quota.matched) return { matched: false, action: null, signature: null };

  const currentModel = agentRec?.model ?? null;
  const nextModel = fallbackModels.find((m) => m && m !== currentModel) ?? null;
  if (!nextModel) {
    return { matched: true, signature: quota.signature, action: null };
  }

  return {
    matched: true,
    signature: quota.signature,
    action: {
      action: 'model',
      name: normalizeMemberName(agentRec?.name ?? 'worker'),
      model: nextModel,
      reason: `Quota limit detected (${quota.signature}); switching model while preserving conversation`,
    },
  };
}

export async function ingestBoardPost(store, post, opts = {}) {
  if (!post || typeof post !== 'object') {
    throw new Error('ingestBoardPost requires a post object');
  }
  const nativeSeq = post.seq;
  const existingEvents = Array.isArray(opts.existingEvents) ? opts.existingEvents : [];
  if (
    nativeSeq !== undefined &&
    existingEvents.some((e) => e?.data?.native_seq === nativeSeq)
  ) {
    return { deduplicated: true, events: [], modelSwitch: null };
  }

  const actor = String(post.agent ?? post.actor ?? 'worker');
  const text = String(post.text ?? '');
  const mentions = parseMentions(text);
  const refs = parseSeqRefs(text, opts.refMap);
  const claimsDone = /\[done\]/i.test(text);

  // [done] prose is strictly provenance: 'agent' and NEVER marks a task done directly
  const boardEvent = createNormalizedEvent({
    type: 'board_post',
    actor,
    taskId: opts.taskId ?? post.task_id ?? null,
    refs,
    provenance: 'agent',
    data: {
      native_seq: nativeSeq ?? null,
      kind: claimsDone ? 'artifact_handoff' : post.kind ?? 'message',
      mentions,
      text: text.slice(0, 4000),
      ...(post.artifact_path ? { artifact_path: post.artifact_path } : {}),
    },
  });

  const events = [boardEvent];
  const quotaPlan = detectQuotaAndPlanModelSwitch(
    text,
    opts.agentRec ?? { name: actor, model: opts.currentModel ?? null },
    opts.fallbackModels ?? [],
  );
  if (quotaPlan.matched) {
    events.push(
      createNormalizedEvent({
        type: 'hitl_requested',
        actor: 'system',
        taskId: opts.taskId ?? post.task_id ?? null,
        refs,
        provenance: 'system',
        data: {
          gate_type: 'quota_exceeded',
          severity: 'high',
          summary: `Quota error (${quotaPlan.signature}) detected for ${actor}`,
          allowed_actions: ['redirect', 'kill'],
          recommended_model_switch: quotaPlan.action,
        },
      }),
    );
  }

  if (store?.appendEvent) {
    for (const ev of events) {
      await store.appendEvent(ev);
    }
  }

  return {
    deduplicated: false,
    events,
    claimsDone,
    modelSwitch: quotaPlan.action,
  };
}

export async function syncRosterStatus(store, statusList = [], opts = {}) {
  const openGateTasks = new Set(
    (opts.tasks ?? [])
      .filter((t) => t.status === 'hitl_gate' || t.hitl_gate?.status === 'pending')
      .map((t) => t.id),
  );
  const now = opts.nowIso ?? new Date().toISOString();
  const updated = [];

  for (const member of statusList) {
    const nativeState = String(member.state ?? member.status ?? 'waiting').toLowerCase();
    const taskId = member.task_id ?? member.current_task_id ?? null;
    let status = 'idle';
    if (nativeState === 'working') status = 'running';
    else if (nativeState === 'stopped') status = 'paused';
    else if (nativeState === 'killed') status = 'killed';
    else if (nativeState === 'waiting') {
      status = taskId && openGateTasks.has(taskId) ? 'waiting_on_human' : 'idle';
    }

    const record = {
      name: member.name,
      role: member.role ?? 'worker',
      model: member.model ?? null,
      status,
      current_task_id: taskId,
      heartbeat_at: now,
      handle: {
        adapter: ADAPTER_ID,
        conversation_id: member.conversation_id ?? null,
        pid: null,
        tmux_pane: null,
      },
      usage: {
        steps: member.steps ?? 0,
        telemetry_mode: member.telemetry_mode ?? 'steps_only',
      },
    };
    updated.push(record);
    if (store?.upsertAgent) {
      await store.upsertAgent(record);
    }
  }

  return updated;
}

export function translateControlToSwarmAction(cmd, agentRec = null) {
  const action = cmd?.action;
  const rawName = cmd?.target?.agent ?? agentRec?.name ?? null;
  const targetMention = rawName ? `@${normalizeMemberName(rawName)}` : '@coordinator';
  const taskId = cmd?.target?.task_id ?? agentRec?.current_task_id ?? 'unknown';

  if (cmd?.payload?.switch_model && rawName) {
    return {
      action: 'model',
      name: normalizeMemberName(rawName),
      model: String(cmd.payload.switch_model),
      reason: String(cmd.payload.reason ?? 'Operator requested model switch'),
    };
  }

  switch (action) {
    case 'pause':
      return {
        action: 'post_message',
        text: `${targetMention} [control:pause] Pause after current step and park on swarm_wait.`,
      };
    case 'resume':
      return {
        action: 'post_message',
        text: `${targetMention} [control:resume] Resume task ${taskId}.`,
      };
    case 'steer':
      return {
        action: 'post_message',
        text: `${targetMention} [control:steer] (timing: ${cmd.payload?.timing ?? 'next_turn'}) ${cmd.payload?.instruction ?? ''}`,
      };
    case 'redirect':
      return {
        action: 'post_message',
        text: `${targetMention} [control:redirect] ${cmd.payload?.instruction ?? ''} (supersedes prior brief).`,
      };
    case 'approve':
      return {
        action: 'post_message',
        text: `${targetMention} [control:approve] Gate ${cmd?.target?.gate_id ?? 'gate'} approved for ${taskId}.`,
      };
    case 'reject':
      return {
        action: 'post_message',
        text: `${targetMention} [control:reject] Gate ${cmd?.target?.gate_id ?? 'gate'} rejected: ${cmd.payload?.note ?? 'see review'}.`,
      };
    case 'raise_budget':
      return {
        action: 'post_message',
        text: `@coordinator [control:raise_budget] Budget cap raised (${JSON.stringify(cmd.payload ?? {})}).`,
      };
    case 'kill': {
      const isolationMode = agentRec?.isolation?.mode ?? 'inherit';
      const nonInherit = isolationMode !== 'inherit';
      return {
        action: 'kill',
        name: rawName ? normalizeMemberName(rawName) : null,
        warnDirtyWorktree: nonInherit,
        requireLandCheck: nonInherit,
        dirtyFiles: agentRec?.isolation?.dirty_files ?? null,
      };
    }
    case 'retry_from_checkpoint':
    case 'requeue_orphan':
      if (agentRec?.status === 'killed') {
        return buildSwarmAddPayload(
          { id: taskId, title: cmd.payload?.title ?? `Retry ${taskId}`, isolation: agentRec?.isolation },
          cmd.payload?.instruction ?? '',
          { name: `${rawName ?? taskId}-r2` },
        );
      }
      return {
        action: 'post_message',
        text: `${targetMention} [control:${action}] Retry task ${taskId}${cmd.payload?.instruction ? `: ${cmd.payload.instruction}` : ''}.`,
      };
    default:
      throw new Error(`Unsupported control action "${action}" for antigravity-swarm`);
  }
}

export function createAntigravitySwarmAdapter(deps = {}) {
  return {
    id: ADAPTER_ID,
    priority: 'secondary',
    capabilities: {
      isolation: ['inherit', 'share', 'branch'],
      steering: ['next_turn', 'immediate_mention'],
      telemetry: 'steps_only',
      supportsModelSwitch: true,
      supportsWorktreeAttach: false,
    },
    async spawnWorker(params) {
      const payload = buildSwarmAddPayload(params.task, params.brief ?? '', {
        name: params.agentName,
        role: params.role,
        model: params.model,
      });
      if (deps.callSwarm) await deps.callSwarm(payload);
      return { handle: { adapter: ADAPTER_ID, member_name: payload.name, pid: null, tmux_pane: null }, payload };
    },
    async pollWorker(handle) {
      return { alive: true, exitCode: null, tmuxPane: null, member: handle?.member_name ?? null };
    },
    async stopWorker(handle, opts = {}) {
      const action = translateControlToSwarmAction(
        { action: 'kill', target: { agent: handle?.member_name } },
        opts.agentRec ?? null,
      );
      if (deps.callSwarm && !action.requireLandCheck) await deps.callSwarm(action);
      return { stopped: !action.requireLandCheck, action };
    },
    getAttachCommand() {
      return null;
    },
  };
}
