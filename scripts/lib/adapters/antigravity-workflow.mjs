import fs from 'node:fs';
import path from 'node:path';
import { checkTaskLeaseClaim } from '../leases.mjs';
import { propagateFaultDomain } from '../dag.mjs';
import { createNormalizedEvent } from './base.mjs';

export const WORKFLOW_ADAPTER_ID = 'antigravity-workflow';
export const SUBAGENT_ADAPTER_ID = 'antigravity-subagent';
export const ALLOWED_WORKFLOW_MODELS = Object.freeze(['inherit', 'flash_lite', 'flash', 'pro']);

export class LeaseOverlapError extends Error {
  constructor(taskId, conflicts) {
    super(`Lease overlap blocks concurrent inherit-mode subagent "${taskId}": ${JSON.stringify(conflicts)}`);
    this.name = 'LeaseOverlapError';
    this.code = 'LEASE_OVERLAP';
    this.taskId = taskId;
    this.conflicts = conflicts;
  }
}

export function computeExternalBudgetEnvelope(policy = {}, attemptState = {}) {
  const budget = policy?.budget ?? policy ?? {};
  const maxTotalTokens = budget.max_total_tokens ?? 500000;
  const maxWallSeconds = budget.max_wall_seconds ?? 1800;
  const maxConcurrency = policy?.max_concurrency ?? 4;
  const spentTokens =
    (attemptState.spent_input_tokens ?? 0) +
    (attemptState.spent_output_tokens ?? 0) +
    (attemptState.spent_cache_read_tokens ?? 0);
  const elapsedSeconds = attemptState.elapsed_seconds ?? 0;
  const minRetryMarginSeconds = attemptState.min_retry_margin_seconds ?? 30;
  const maxAttempts = attemptState.max_attempts ?? policy?.default_max_attempts ?? 2;
  const attempts = attemptState.attempts ?? 0;

  const remainingTokens = Math.max(0, maxTotalTokens - spentTokens);
  const remainingWallSeconds = Math.max(0, maxWallSeconds - elapsedSeconds);
  const allowRetry =
    attempts < maxAttempts && remainingTokens > 0 && remainingWallSeconds > minRetryMarginSeconds;

  return {
    maxTokens: remainingTokens,
    maxAgents: Math.max(1, maxConcurrency),
    maxSeconds: Math.max(1, remainingWallSeconds),
    remainingTokens,
    remainingWallSeconds,
    allowRetry,
  };
}

function pyStr(val) {
  return JSON.stringify(String(val ?? ''));
}

export function generateSafeWorkflowScript(tasks = [], manifestPolicy = {}, opts = {}) {
  const modelTier = opts.model ?? 'inherit';
  if (!ALLOWED_WORKFLOW_MODELS.includes(modelTier)) {
    throw new Error(
      `Invalid run_workflow model tier "${modelTier}". Expected one of: ${ALLOWED_WORKFLOW_MODELS.join(', ')}`,
    );
  }

  const envelope = computeExternalBudgetEnvelope(manifestPolicy, opts.attemptState ?? {});
  const perAttemptSeconds = opts.perAttemptSeconds ?? Math.min(300, envelope.maxSeconds);
  const baseCommit = opts.baseCommit ?? 'HEAD';
  const runId = opts.runId ?? 'run';

  const waves = new Map();
  for (const t of tasks) {
    const w = t.wave ?? 1;
    if (!waves.has(w)) waves.set(w, []);
    waves.get(w).push(t);
  }
  const orderedWaves = [...waves.entries()].sort((a, b) => a[0] - b[0]);

  const tasksJson = JSON.stringify(
    orderedWaves.map(([wave, list]) => ({
      wave,
      tasks: list.map((t) => ({
        id: t.id,
        title: t.title ?? t.id,
        leases: Array.isArray(t.leases) ? t.leases : [],
        isolation: t.isolation?.mode ?? 'branch',
        verify_command: t.verification?.command ?? null,
        model: ALLOWED_WORKFLOW_MODELS.includes(t.model) ? t.model : modelTier,
        branch_ref: `swarmz/${runId}/${t.id}`,
      })),
    })),
    null,
    2,
  );

  return `"""Generated safe fault-isolated swarmz run_workflow script (Python 3.8+)."""
import json

WAVES = json.loads(r'''${tasksJson}''')
BASE_COMMIT = ${pyStr(baseCommit)}
PER_ATTEMPT_SECONDS = ${Math.max(1, Math.floor(perAttemptSeconds))}
MAX_TOKENS = ${Math.floor(envelope.maxTokens)}
MAX_AGENTS = ${Math.floor(envelope.maxAgents)}
MAX_SECONDS = ${Math.floor(envelope.maxSeconds)}

RESULT_SCHEMA = {
    "type": "object",
    "required": [
        "task_id",
        "status",
        "summary",
        "patch_text",
        "patch_path",
        "branch_ref",
        "changed_files",
        "verify_exit_code",
    ],
    "properties": {
        "task_id": {"type": "string"},
        "status": {"type": "string", "enum": ["ok", "error", "budget_exceeded"]},
        "summary": {"type": "string"},
        "patch_text": {"type": "string"},
        "patch_path": {"type": ["string", "null"]},
        "branch_ref": {"type": ["string", "null"]},
        "changed_files": {"type": "array", "items": {"type": "string"}},
        "verify_exit_code": {"type": ["integer", "null"]},
    },
}


def run_task_branch(task_spec):
    task_id = task_spec["id"]
    branch_ref = task_spec["branch_ref"]
    workspace = "inherit" if task_spec["isolation"] == "inherit" else "branch"
    prompt = (
        f"Task ID: {task_id}\\n"
        f"Goal: {task_spec['title']}\\n"
        f"Allowed leases: {', '.join(task_spec['leases']) or 'NONE (read-only)'}\\n"
        f"Before calling finish, export git diff {BASE_COMMIT} into patch_text and record "
        f"branch_ref={branch_ref} so zero edits are lost when the ephemeral workspace exits."
    )
    try:
        res = agent(
            prompt,
            model=task_spec["model"],
            workspace=workspace,
            schema=RESULT_SCHEMA,
            timeout=PER_ATTEMPT_SECONDS,
        )
        tok = tokens_used(res) if "tokens_used" in globals() else {}
        return {
            **res,
            "task_id": task_id,
            "tokens": {
                "input_tokens": int(tok.get("input_tokens", 0)),
                "output_tokens": int(tok.get("output_tokens", 0)),
                "cache_read_tokens": int(tok.get("cache_read_tokens", 0)),
                "total_tokens": int(tok.get("total_tokens", 0)),
            },
            "failed_with_zero_reported_tokens": False,
            "error": None,
        }
    except BudgetExceeded:
        raise
    except Exception as exc:
        return {
            "task_id": task_id,
            "status": "error",
            "summary": "",
            "patch_text": "",
            "patch_path": None,
            "branch_ref": branch_ref,
            "changed_files": [],
            "verify_exit_code": None,
            "tokens": {
                "input_tokens": 0,
                "output_tokens": 0,
                "cache_read_tokens": 0,
                "total_tokens": 0,
            },
            "failed_with_zero_reported_tokens": True,
            "error": str(exc),
        }


def run_all():
    all_results = []
    for wave_group in WAVES:
        wave_num = wave_group["wave"]
        wave_tasks = wave_group["tasks"]

        def run_wave(scope):
            return parallel([lambda t=t: run_task_branch(t) for t in wave_tasks])

        phase(f"Wave {wave_num}")
        wave_results = with_budget(
            run_wave,
            max_tokens=MAX_TOKENS,
            max_agents=MAX_AGENTS,
            max_seconds=MAX_SECONDS,
        )
        all_results.extend(wave_results)
    return all_results
`;
}

export async function verifyPreservedPatchArtifacts(artifactsDir, results = []) {
  const warnings = [];
  for (const res of results) {
    const changed = Array.isArray(res?.changed_files) ? res.changed_files : [];
    if (res?.status !== 'ok' || changed.length === 0) continue;

    const hasBranchRef = typeof res.branch_ref === 'string' && res.branch_ref.trim().length > 0;
    let hasPatchFile = false;
    if (res.patch_path && fs.existsSync(res.patch_path)) {
      const stat = fs.statSync(res.patch_path);
      hasPatchFile = stat.size > 0;
    } else if (artifactsDir && res.task_id) {
      const candidate = path.join(artifactsDir, res.task_id, 'branch.patch');
      if (fs.existsSync(candidate) && fs.statSync(candidate).size > 0) {
        hasPatchFile = true;
      }
    }

    if (!hasPatchFile && !hasBranchRef) {
      warnings.push({
        code: 'patch_lost_warning',
        task_id: res.task_id,
        message: `Task ${res.task_id} reported ${changed.length} changed file(s) without a preserved patch or branch_ref`,
      });
    }
  }
  return warnings;
}

export async function ingestWorkflowResults(store, workflowOutput = [], opts = {}) {
  const artifactsDir = opts.artifactsDir ?? null;
  const tasks = Array.isArray(opts.tasks) ? opts.tasks.map((t) => ({ ...t })) : [];
  const events = [];
  const preservedPatches = [];
  const blockedIds = new Set();

  for (const res of workflowOutput) {
    const taskId = res?.task_id;
    const rawTok = res?.tokens ?? {};
    const inp = Number.isFinite(rawTok.input_tokens) ? rawTok.input_tokens : 0;
    const out = Number.isFinite(rawTok.output_tokens) ? rawTok.output_tokens : 0;
    const cache = Number.isFinite(rawTok.cache_read_tokens) ? rawTok.cache_read_tokens : 0;
    const totalTokens = Math.max(rawTok.total_tokens ?? 0, inp + out + cache);

    const task = tasks.find((t) => t.id === taskId);
    if (res?.status === 'ok') {
      let savedPatchPath = null;
      if (artifactsDir && typeof res.patch_text === 'string' && res.patch_text.trim().length > 0) {
        const dir = path.join(artifactsDir, taskId);
        await fs.promises.mkdir(dir, { recursive: true });
        savedPatchPath = path.join(dir, 'branch.patch');
        await fs.promises.writeFile(savedPatchPath, res.patch_text, 'utf8');
        preservedPatches.push({ task_id: taskId, patch_path: savedPatchPath });
      }
      if (task) {
        task.status = 'verifying';
        task.attempts = (task.attempts ?? 0) + 1;
      }
      events.push(
        createNormalizedEvent({
          type: 'usage_snapshot',
          actor: taskId,
          taskId,
          provenance: 'system',
          data: {
            input_tokens: inp,
            output_tokens: out,
            cache_read_tokens: cache,
            total_tokens: totalTokens,
          },
        }),
      );
      events.push(
        createNormalizedEvent({
          type: 'diff_updated',
          actor: taskId,
          taskId,
          provenance: 'system',
          data: {
            files: Array.isArray(res.changed_files) ? res.changed_files : [],
            patch_path: savedPatchPath,
            branch_ref: res.branch_ref ?? null,
          },
        }),
      );
    } else {
      // Failed / budget_exceeded: deduct attempt unconditionally even when tokens === 0
      const zeroTokFail = totalTokens === 0;
      if (task) {
        task.attempts = (task.attempts ?? 0) + 1;
        const maxAttempts = task.max_attempts ?? 2;
        task.status = task.attempts >= maxAttempts ? 'hitl_gate' : 'failed';
      }
      if (tasks.length > 0 && taskId) {
        const prop = propagateFaultDomain(tasks, taskId);
        for (const id of prop.blockedIds) blockedIds.add(id);
      }
      events.push(
        createNormalizedEvent({
          type: 'warning',
          actor: 'system',
          taskId,
          provenance: 'system',
          data: {
            code: res?.status === 'budget_exceeded' ? 'budget_exceeded' : 'workflow_branch_error',
            tokens_unreported_on_failure: zeroTokFail,
            error: res?.error ?? 'branch failed',
          },
        }),
      );
    }
  }

  if (store?.appendEvent) {
    for (const ev of events) await store.appendEvent(ev);
  }

  const patchWarnings = await verifyPreservedPatchArtifacts(artifactsDir, workflowOutput);
  return {
    events,
    preservedPatches,
    blockedIds: [...blockedIds],
    tasks,
    patchWarnings,
  };
}

export function buildSubagentDispatch(task, activeTasks = [], opts = {}) {
  const mode = task?.isolation?.mode ?? 'inherit';
  if (mode === 'inherit') {
    const check = checkTaskLeaseClaim(task, activeTasks);
    if (!check.allowed) {
      throw new LeaseOverlapError(task.id, check.conflicts);
    }
  }
  return {
    task_id: task.id,
    role: opts.role ?? task.role ?? 'worker',
    model: opts.model ?? 'inherit',
    leases: Array.isArray(task.leases) ? [...task.leases] : [],
    prompt: [
      `Task ID: ${task.id}`,
      `Goal: ${task.title ?? ''}`,
      `Allowed leases: ${(task.leases ?? []).join(', ') || 'NONE (read-only)'}`,
      task?.verification?.command ? `Verification command: ${task.verification.command}` : '',
      'Emit structured summary, changed_files, and gotchas.',
    ]
      .filter(Boolean)
      .join('\n'),
  };
}

export async function ingestSubagentResult(store, taskId, rawResult = {}, opts = {}) {
  const hasTokens =
    rawResult?.usage &&
    ((rawResult.usage.input_tokens ?? 0) > 0 || (rawResult.usage.output_tokens ?? 0) > 0);
  const event = createNormalizedEvent({
    type: 'board_post',
    actor: opts.actor ?? `subagent-${taskId}`,
    taskId,
    provenance: 'agent',
    data: {
      kind: 'artifact_handoff',
      text: String(rawResult.summary ?? '').slice(0, 2000),
      changed_files: Array.isArray(rawResult.changed_files) ? rawResult.changed_files : [],
      telemetry_mode: hasTokens ? 'tokens_only' : 'steps_only',
    },
  });
  if (store?.appendEvent) await store.appendEvent(event);
  return {
    task_id: taskId,
    next_status: rawResult.ok === false ? 'failed' : 'verifying',
    event,
  };
}

export function createAntigravityWorkflowAdapter(deps = {}) {
  return {
    id: WORKFLOW_ADAPTER_ID,
    priority: 'secondary',
    generateScript: generateSafeWorkflowScript,
    ingestResults: (results, opts) => ingestWorkflowResults(deps.store, results, opts),
    async spawnWorker(params) {
      return { handle: { adapter: WORKFLOW_ADAPTER_ID, task_id: params.task?.id, pid: null, tmux_pane: null } };
    },
    async pollWorker() {
      return { alive: false, exitCode: 0, tmuxPane: null };
    },
    async stopWorker() {
      return { stopped: true };
    },
    getAttachCommand() {
      return null;
    },
  };
}

export function createAntigravitySubagentAdapter(deps = {}) {
  return {
    id: SUBAGENT_ADAPTER_ID,
    priority: 'secondary',
    buildDispatch: buildSubagentDispatch,
    ingestResult: (taskId, raw, opts) => ingestSubagentResult(deps.store, taskId, raw, opts),
    async spawnWorker(params) {
      const dispatch = buildSubagentDispatch(params.task, params.activeTasks ?? [], params);
      return { handle: { adapter: SUBAGENT_ADAPTER_ID, task_id: params.task?.id, pid: null, tmux_pane: null }, dispatch };
    },
    async pollWorker() {
      return { alive: false, exitCode: 0, tmuxPane: null };
    },
    async stopWorker() {
      return { stopped: true };
    },
    getAttachCommand() {
      return null;
    },
  };
}
