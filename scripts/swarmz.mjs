#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFile as execFileCb, spawn } from 'node:child_process';
import { parseArgs, promisify } from 'node:util';
import {
  archiveRun,
  appendEvent,
  getSwarmzPaths,
  initRun,
  LockTimeoutError,
  mutateState,
  NotInitializedError,
  readEvents,
  readSnapshot,
  RevisionConflictError,
  SchemaValidationError,
  upsertAgent,
  writeArtifact,
} from './lib/state-store.mjs';
import {
  compileTopology,
  DagCycleError,
  getReadyTasks,
  InvalidDependencyError,
  InvalidTopologyError,
  InvalidTransitionError,
  summarizeDag,
  TOPOLOGIES,
  transitionTask,
  validateDag,
} from './lib/dag.mjs';
import {
  auditDiffAgainstLeases,
  buildOverlapMatrix,
  checkTaskLeaseClaim,
  LeasePathError,
} from './lib/leases.mjs';
import {
  createWorktree,
  ensureGitInfoExclude,
  ensureGitRepo,
  getWorktreeDiff,
  getWorktreeStatus,
} from './lib/worktree.mjs';
import {
  buildWorkerPrompt,
  createCliWorktreeAdapter,
  DRIVER_REGISTRY,
  resolveRoleRoute,
} from './lib/adapters/cli-worktree.mjs';

const execFile = promisify(execFileCb);
const VERSION = '0.3.0';

const EXIT = Object.freeze({
  OK: 0,
  OP_ERROR: 1,
  USAGE_ERROR: 2,
  CONFLICT: 3,
  LOCK_OR_UNINIT: 4,
});

function printHelp() {
  const text = `swarmz v${VERSION} — Cross-harness, CLI-first multi-agent swarm CLI

Usage:
  swarmz [global-options] <command> [options]

Global options:
  --repo <path>      Target repository root (default: cwd)
  --json             Emit structured JSON output
  --version          Print version and exit
  --help             Show help

Commands:
  init       Initialize .swarmz/ and exclude it via .git/info/exclude
  plan       Validate/compile a DAG plan JSON file and write tasks.json
  run        Dispatch ready wave tasks via portable-cli-worktree runner
  claim      Atomically claim a ready task (checks leases under writer.lock)
  emit       Append an event record to .swarmz/events.jsonl
  artifact   Write completion.json and move task to verifying
  verify     Run automated check command + optional independent verifier verdict
  diff       Show paged git diff and out_of_lease warnings for a task
  attach     Print tmux attach command (or PID/log path) for an agent/task
  status     Print run summary, DAG counts, usage totals, and parse warnings
  serve      Start Swarmz Live Studio HTTP/SSE daemon (--remote-readonly, --bind)
  doctor     Validate Node, git worktree, hooks.json protojson, and plugin manifest
  archive    Archive active run metadata under .swarmz/runs/<run-id>/
`;
  process.stdout.write(text);
}

class CliError extends Error {
  constructor(message, code = 'CLI_ERROR', exitCode = EXIT.OP_ERROR, details = null) {
    super(message);
    this.name = 'CliError';
    this.code = code;
    this.exitCode = exitCode;
    this.details = details;
  }
}

function mapError(err) {
  if (err instanceof CliError) return err;
  if (err instanceof RevisionConflictError) {
    return new CliError(err.message, err.code, EXIT.CONFLICT, err.details);
  }
  if (err instanceof LockTimeoutError || err instanceof NotInitializedError) {
    return new CliError(err.message, err.code, EXIT.LOCK_OR_UNINIT, err.details);
  }
  if (
    err instanceof SchemaValidationError ||
    err instanceof DagCycleError ||
    err instanceof InvalidDependencyError ||
    err instanceof InvalidTopologyError ||
    err instanceof LeasePathError
  ) {
    return new CliError(err.message, err.code, EXIT.USAGE_ERROR, {
      cycle: err.cycle,
      taskId: err.taskId,
      missingDep: err.missingDep,
    });
  }
  if (err instanceof InvalidTransitionError) {
    return new CliError(err.message, err.code, EXIT.OP_ERROR, {
      taskId: err.taskId,
      from: err.from,
      to: err.to,
    });
  }
  return new CliError(err?.message ?? String(err), err?.code ?? 'ERROR', EXIT.OP_ERROR);
}

function emitOutput(data, humanText, useJson) {
  if (useJson) {
    process.stdout.write(JSON.stringify({ ok: true, ...data }) + '\n');
  } else if (humanText) {
    process.stdout.write(humanText.endsWith('\n') ? humanText : humanText + '\n');
  }
}

function parseIntFlag(raw, flagName) {
  if (raw === undefined) return undefined;
  const n = Number(raw);
  if (!Number.isInteger(n)) {
    throw new CliError(`Invalid integer for ${flagName}: ${raw}`, 'INVALID_ARG', EXIT.USAGE_ERROR);
  }
  return n;
}

function parseCsvInts(raw) {
  if (!raw) return [];
  return String(raw)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const n = Number(s);
      if (!Number.isInteger(n) || n <= 0) {
        throw new CliError(`Invalid #seq ref: ${s}`, 'INVALID_ARG', EXIT.USAGE_ERROR);
      }
      return n;
    });
}

function parseJsonFlag(raw, flagName) {
  if (raw === undefined) return undefined;
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new CliError(
      `Invalid JSON for ${flagName}: ${err.message}`,
      'INVALID_JSON',
      EXIT.USAGE_ERROR,
    );
  }
}

async function cmdInit(repoRoot, args, useJson) {
  const { values } = parseArgs({
    args,
    options: {
      topology: { type: 'string' },
      title: { type: 'string' },
      adapter: { type: 'string' },
      'run-id': { type: 'string' },
      'max-concurrency': { type: 'string' },
      'max-tokens': { type: 'string' },
    },
    strict: true,
  });

  const topology = values.topology ?? 'supervisor-fanout';
  if (!TOPOLOGIES.includes(topology)) {
    throw new InvalidTopologyError(topology);
  }
  const title = values.title;
  if (!title) {
    throw new CliError('init requires --title <str>', 'MISSING_ARG', EXIT.USAGE_ERROR);
  }

  const gitInfo = await ensureGitRepo(repoRoot);
  const excludeInfo = await ensureGitInfoExclude(gitInfo.repoRoot, '.swarmz/');

  const policy = {};
  const maxConc = parseIntFlag(values['max-concurrency'], '--max-concurrency');
  if (maxConc !== undefined) policy.max_concurrency = maxConc;
  const maxTokens = parseIntFlag(values['max-tokens'], '--max-tokens');
  if (maxTokens !== undefined) policy.budget = { max_total_tokens: maxTokens };

  const { manifest, initialEvent } = await initRun(gitInfo.repoRoot, {
    runId: values['run-id'],
    title,
    topology,
    adapter: values.adapter ?? 'portable-cli-worktree',
    baseBranch: gitInfo.baseBranch,
    baseCommit: gitInfo.baseCommit,
    policy,
    tasks: [],
  });

  emitOutput(
    {
      run_id: manifest.run_id,
      revision: manifest.revision,
      topology: manifest.topology,
      repo_root: gitInfo.repoRoot,
      base_branch: gitInfo.baseBranch,
      base_commit: gitInfo.baseCommit,
      exclude_updated: excludeInfo.updated,
      exclude_path: excludeInfo.excludePath,
      seq: initialEvent.seq,
    },
    `Initialized swarmz run ${manifest.run_id} (${manifest.topology}) at ${gitInfo.repoRoot} [base: ${gitInfo.baseBranch}@${gitInfo.baseCommit.slice(0, 7)}]`,
    useJson,
  );
}

async function cmdPlan(repoRoot, args, useJson) {
  const { values } = parseArgs({
    args,
    options: {
      file: { type: 'string' },
      topology: { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
    },
    strict: true,
  });

  if (!values.file) {
    throw new CliError('plan requires --file <path>', 'MISSING_ARG', EXIT.USAGE_ERROR);
  }

  const rawText = await fs.promises.readFile(path.resolve(values.file), 'utf8');
  let spec;
  try {
    spec = JSON.parse(rawText);
  } catch (err) {
    throw new CliError(`Invalid plan JSON: ${err.message}`, 'INVALID_JSON', EXIT.USAGE_ERROR);
  }

  const topology = values.topology ?? spec.topology ?? 'supervisor-fanout';
  const compiled = compileTopology(topology, spec);
  const validation = validateDag(compiled.tasks);
  const overlapMatrix = buildOverlapMatrix(compiled.tasks);

  const blockingOverlaps = overlapMatrix.filter(
    (entry) => entry.sameWave && entry.resolution === 'serialize_or_isolate',
  );

  if (values['dry-run']) {
    emitOutput(
      {
        dry_run: true,
        topology: compiled.topology,
        task_count: compiled.tasks.length,
        max_wave: validation.maxWave,
        tasks: compiled.tasks,
        overlap_matrix: overlapMatrix,
        blocking_overlaps: blockingOverlaps,
      },
      `Plan valid (dry-run): ${compiled.topology}, ${compiled.tasks.length} tasks across ${validation.maxWave} wave(s)${blockingOverlaps.length > 0 ? ` [${blockingOverlaps.length} blocking lease overlap(s)]` : ''}`,
      useJson,
    );
    return;
  }

  const { manifest, events } = await mutateState(repoRoot, ({ manifest: m, tasks: t }) => {
    m.topology = compiled.topology;
    if (spec.title) m.title = spec.title;
    if (spec.policy && typeof spec.policy === 'object') {
      m.policy = {
        ...m.policy,
        ...spec.policy,
        budget: { ...m.policy.budget, ...(spec.policy.budget ?? {}) },
        stall: { ...m.policy.stall, ...(spec.policy.stall ?? {}) },
      };
    }
    if (compiled.policyOverrides?.max_concurrency && !spec.policy?.max_concurrency) {
      m.policy.max_concurrency = compiled.policyOverrides.max_concurrency;
    }
    t.tasks = compiled.tasks;
    return {
      events: [
        {
          type: 'plan_compiled',
          actor: 'coordinator',
          task_id: null,
          refs: [],
          provenance: 'system',
          data: {
            topology: compiled.topology,
            task_count: compiled.tasks.length,
            max_wave: validation.maxWave,
            blocking_overlaps: blockingOverlaps.length,
          },
        },
      ],
    };
  });

  emitOutput(
    {
      run_id: manifest.run_id,
      revision: manifest.revision,
      topology: manifest.topology,
      task_count: compiled.tasks.length,
      max_wave: validation.maxWave,
      overlap_matrix: overlapMatrix,
      blocking_overlaps: blockingOverlaps,
      seq: events[0]?.seq ?? null,
    },
    `Planned ${compiled.tasks.length} task(s) across ${validation.maxWave} wave(s) (rev ${manifest.revision})${blockingOverlaps.length > 0 ? ` [warning: ${blockingOverlaps.length} blocking overlap(s)]` : ''}`,
    useJson,
  );
}

async function cmdClaim(repoRoot, args, useJson) {
  const { values } = parseArgs({
    args,
    options: {
      task: { type: 'string' },
      agent: { type: 'string' },
      mode: { type: 'string' },
      'expected-revision': { type: 'string' },
      'idempotency-key': { type: 'string' },
    },
    strict: true,
  });

  if (!values.task || !values.agent) {
    throw new CliError('claim requires --task <id> and --agent <name>', 'MISSING_ARG', EXIT.USAGE_ERROR);
  }
  const expectedRevision = parseIntFlag(values['expected-revision'], '--expected-revision');

  let worktreeToProvision = null;
  let claimedRunId = null;
  let baseCommit = 'HEAD';

  const { manifest, events, result, deduplicated } = await mutateState(
    repoRoot,
    ({ manifest: m, tasks: t }) => {
      const task = t.tasks.find((item) => item.id === values.task);
      if (!task) {
        throw new CliError(`Task "${values.task}" not found`, 'TASK_NOT_FOUND', EXIT.USAGE_ERROR);
      }
      if (task.status !== 'ready') {
        throw new CliError(
          `Task "${values.task}" is not claimable (current status: ${task.status}, owner: ${task.owner ?? 'none'})`,
          'CLAIM_CONFLICT',
          EXIT.CONFLICT,
          { status: task.status, owner: task.owner },
        );
      }

      const mode = values.mode ?? task.isolation?.mode ?? 'branch';
      const candidate = { ...task, isolation: { ...(task.isolation ?? {}), mode } };
      const activeTasks = t.tasks.filter(
        (item) =>
          item.id !== task.id &&
          ['claimed', 'running', 'verifying', 'repair'].includes(item.status),
      );
      const leaseCheck = checkTaskLeaseClaim(candidate, activeTasks);
      if (!leaseCheck.allowed) {
        throw new CliError(
          `Lease conflict claiming "${task.id}": ${JSON.stringify(leaseCheck.conflicts)}`,
          'LEASE_CONFLICT',
          EXIT.CONFLICT,
          { conflicts: leaseCheck.conflicts },
        );
      }

      const updated = transitionTask(t.tasks, task.id, 'claimed', {
        owner: values.agent,
        leaseConflict: false,
        reason: 'claimed',
      });
      t.tasks = updated.tasks;
      const targetTask = t.tasks.find((item) => item.id === task.id);
      targetTask.isolation = { ...(targetTask.isolation ?? {}), mode };
      targetTask.attempts = (targetTask.attempts ?? 0) + 1;

      if (mode === 'branch' || mode === 'worktree') {
        worktreeToProvision = targetTask.id;
        claimedRunId = m.run_id;
        baseCommit = m.base_commit ?? 'HEAD';
      }

      return {
        result: targetTask,
        events: [
          {
            type: 'task_claimed',
            actor: values.agent,
            task_id: task.id,
            refs: [],
            provenance: 'system',
            data: {
              leases: targetTask.leases,
              mode,
              attempt: targetTask.attempts,
            },
          },
        ],
      };
    },
    { expectedRevision, idempotencyKey: values['idempotency-key'] },
  );

  let worktreeInfo = null;
  if (!deduplicated && worktreeToProvision) {
    worktreeInfo = await createWorktree(repoRoot, {
      runId: claimedRunId,
      taskId: worktreeToProvision,
      baseCommit,
    });
    await mutateState(repoRoot, ({ tasks: t }) => {
      const targetTask = t.tasks.find((item) => item.id === worktreeToProvision);
      if (targetTask) {
        targetTask.isolation = {
          ...(targetTask.isolation ?? {}),
          branch: worktreeInfo.branch,
          worktree_path: path.relative(repoRoot, worktreeInfo.worktreePath).replace(/\\/g, '/'),
        };
      }
      return { events: [] };
    });
  }

  if (!deduplicated) {
    const now = new Date().toISOString();
    await upsertAgent(repoRoot, {
      name: values.agent,
      role: 'worker',
      status: 'working',
      current_task_id: values.task,
      heartbeat_at: now,
      last_seq: events[0]?.seq ?? null,
      activity: {
        label: `Working on ${values.task}`,
        started_at: now,
        is_active_step: true,
      },
    });
  }

  emitOutput(
    {
      task_id: values.task,
      agent: values.agent,
      revision: manifest.revision,
      deduplicated,
      worktree: worktreeInfo,
      seq: events[0]?.seq ?? null,
    },
    deduplicated
      ? `Claim deduplicated for ${values.task}`
      : `Claimed ${values.task} for ${values.agent} (rev ${manifest.revision})${worktreeInfo ? ` [worktree: ${worktreeInfo.branch}]` : ''}`,
    useJson,
  );
}

async function cmdEmit(repoRoot, args, useJson) {
  const { values } = parseArgs({
    args,
    options: {
      type: { type: 'string' },
      actor: { type: 'string' },
      task: { type: 'string' },
      provenance: { type: 'string' },
      refs: { type: 'string' },
      data: { type: 'string' },
      'expected-revision': { type: 'string' },
    },
    strict: true,
  });

  if (!values.type || !values.actor) {
    throw new CliError('emit requires --type and --actor', 'MISSING_ARG', EXIT.USAGE_ERROR);
  }
  const refs = parseCsvInts(values.refs);
  const data = parseJsonFlag(values.data, '--data') ?? {};
  const expectedRevision = parseIntFlag(values['expected-revision'], '--expected-revision');

  if (expectedRevision !== undefined) {
    const snap = await readSnapshot(repoRoot);
    if (snap.manifest.revision !== expectedRevision) {
      throw new RevisionConflictError(expectedRevision, snap.manifest.revision);
    }
  }

  const event = await appendEvent(repoRoot, {
    type: values.type,
    actor: values.actor,
    task_id: values.task ?? null,
    provenance: values.provenance ?? 'system',
    refs,
    data,
  });

  emitOutput(
    { event },
    `Emitted #${event.seq} ${event.type} (actor: ${event.actor}${event.task_id ? `, task: ${event.task_id}` : ''})`,
    useJson,
  );
}

async function cmdArtifact(repoRoot, args, useJson) {
  const { values } = parseArgs({
    args,
    options: {
      task: { type: 'string' },
      agent: { type: 'string' },
      summary: { type: 'string' },
      file: { type: 'string' },
      gotchas: { type: 'string' },
      refs: { type: 'string' },
    },
    strict: true,
  });

  if (!values.task || !values.agent || (!values.summary && !values.file)) {
    throw new CliError(
      'artifact requires --task <id>, --agent <name>, and --summary <str> or --file <json>',
      'MISSING_ARG',
      EXIT.USAGE_ERROR,
    );
  }

  let completion;
  if (values.file) {
    const raw = await fs.promises.readFile(path.resolve(values.file), 'utf8');
    try {
      completion = JSON.parse(raw);
    } catch (err) {
      throw new CliError(`Invalid artifact JSON: ${err.message}`, 'INVALID_JSON', EXIT.USAGE_ERROR);
    }
  } else {
    completion = {
      task_id: values.task,
      agent: values.agent,
      summary: values.summary,
      gotchas: values.gotchas ?? null,
      refs: parseCsvInts(values.refs),
      created_at: new Date().toISOString(),
    };
  }

  const { completionPath } = await writeArtifact(repoRoot, values.task, { completion });
  const relArtifactPath = path.relative(repoRoot, completionPath).replace(/\\/g, '/');

  const { manifest, events } = await mutateState(repoRoot, ({ tasks: t }) => {
    const task = t.tasks.find((item) => item.id === values.task);
    if (!task) {
      throw new CliError(`Task "${values.task}" not found`, 'TASK_NOT_FOUND', EXIT.USAGE_ERROR);
    }
    task.artifact_path = relArtifactPath;
    if (task.status === 'running') {
      t.tasks = transitionTask(t.tasks, task.id, 'verifying', { reason: 'artifact_submitted' }).tasks;
    } else if (task.status === 'claimed') {
      const running = transitionTask(t.tasks, task.id, 'running', { reason: 'artifact_fast_path' }).tasks;
      t.tasks = transitionTask(running, task.id, 'verifying', { reason: 'artifact_submitted' }).tasks;
    }
    return {
      events: [
        {
          type: 'board_post',
          actor: values.agent,
          task_id: task.id,
          refs: parseCsvInts(values.refs),
          provenance: 'agent',
          data: {
            kind: 'artifact_handoff',
            text: completion.summary ?? values.summary ?? '',
            gotchas: completion.gotchas ?? values.gotchas ?? null,
            artifact_path: relArtifactPath,
          },
        },
      ],
    };
  });

  const now = new Date().toISOString();
  await upsertAgent(repoRoot, {
    name: values.agent,
    role: 'worker',
    status: 'verifying',
    current_task_id: values.task,
    heartbeat_at: now,
    last_seq: events[0]?.seq ?? null,
    activity: {
      label: `Verifying ${values.task}`,
      started_at: now,
      is_active_step: false,
    },
  });

  emitOutput(
    {
      task_id: values.task,
      artifact_path: relArtifactPath,
      revision: manifest.revision,
      seq: events[0]?.seq ?? null,
    },
    `Recorded artifact for ${values.task} at ${relArtifactPath} (rev ${manifest.revision})`,
    useJson,
  );
}

async function cmdVerify(repoRoot, args, useJson) {
  const { values } = parseArgs({
    args,
    options: {
      task: { type: 'string' },
      command: { type: 'string' },
      verdict: { type: 'string' },
      verifier: { type: 'string' },
      timeout: { type: 'string' },
    },
    strict: true,
  });

  if (!values.task) {
    throw new CliError('verify requires --task <id>', 'MISSING_ARG', EXIT.USAGE_ERROR);
  }
  if (values.verdict && !['pass', 'fail'].includes(values.verdict)) {
    throw new CliError('--verdict must be "pass" or "fail"', 'INVALID_ARG', EXIT.USAGE_ERROR);
  }

  const snap = await readSnapshot(repoRoot);
  const task = snap.tasks.tasks.find((item) => item.id === values.task);
  if (!task) {
    throw new CliError(`Task "${values.task}" not found`, 'TASK_NOT_FOUND', EXIT.USAGE_ERROR);
  }

  const cwd = task.isolation?.worktree_path
    ? path.resolve(repoRoot, task.isolation.worktree_path)
    : path.resolve(repoRoot);
  const command = values.command ?? task.verification?.command ?? null;
  const timeoutMs = parseIntFlag(values.timeout, '--timeout') ?? 120000;

  let exitCode = task.verification?.last_exit_code ?? 0;
  let logOutput = '';
  let durationMs = 0;

  if (command) {
    const start = Date.now();
    try {
      const { stdout, stderr } = await execFile(
        process.platform === 'win32' ? 'cmd.exe' : 'sh',
        process.platform === 'win32' ? ['/d', '/s', '/c', command] : ['-c', command],
        {
          cwd,
          timeout: timeoutMs,
          maxBuffer: 10 * 1024 * 1024,
          windowsHide: true,
        },
      );
      exitCode = 0;
      logOutput = `${stdout ?? ''}${stderr ?? ''}`;
    } catch (err) {
      exitCode = typeof err?.code === 'number' ? err.code : 1;
      logOutput = `${err?.stdout ?? ''}${err?.stderr ?? ''}\n${err?.message ?? ''}`.trim();
    }
    durationMs = Date.now() - start;
  }

  const { verifyLogPath } = await writeArtifact(repoRoot, task.id, { verifyLog: logOutput });
  const relLogPath = path.relative(repoRoot, verifyLogPath).replace(/\\/g, '/');

  let outOfLease = [];
  if (fs.existsSync(path.join(cwd, '.git'))) {
    try {
      const status = await getWorktreeStatus(cwd, snap.manifest.base_commit ?? 'HEAD');
      outOfLease = auditDiffAgainstLeases(status.allChanged, task.leases ?? []).outOfLease;
    } catch {
      outOfLease = [];
    }
  }

  const now = new Date().toISOString();
  const { manifest, result } = await mutateState(repoRoot, ({ tasks: t }) => {
    const target = t.tasks.find((item) => item.id === task.id);
    if (!target.verification) {
      target.verification = {
        command,
        require_independent_verifier: false,
        last_exit_code: null,
        last_checked_at: null,
        verifier_verdict: null,
      };
    }
    target.verification.last_exit_code = command ? exitCode : target.verification.last_exit_code;
    target.verification.last_checked_at = now;
    if (values.verdict) {
      target.verification.verifier_verdict = values.verdict;
    }

    // Ensure task is in verifying before final transition when coming from running/claimed
    if (target.status === 'claimed') {
      t.tasks = transitionTask(t.tasks, target.id, 'running', { reason: 'verify_prep' }).tasks;
    }
    let current = t.tasks.find((item) => item.id === target.id);
    if (current.status === 'running') {
      t.tasks = transitionTask(t.tasks, current.id, 'verifying', { reason: 'verify_started' }).tasks;
      current = t.tasks.find((item) => item.id === target.id);
    }

    const requiresVerifier = Boolean(current.verification?.require_independent_verifier);
    const effectiveVerdict = current.verification?.verifier_verdict ?? null;
    const cmdOk = command ? exitCode === 0 : true;
    const leaseOk = outOfLease.length === 0;
    const verifierOk = !requiresVerifier || effectiveVerdict === 'pass';
    const verifierFailed = effectiveVerdict === 'fail';

    let nextStatus = current.status;
    if (current.status === 'verifying') {
      if (cmdOk && leaseOk && verifierOk) {
        nextStatus = 'done';
      } else if (!cmdOk || verifierFailed || !leaseOk) {
        const attempts = current.attempts ?? 0;
        const maxAttempts = current.max_attempts ?? 2;
        nextStatus = attempts < maxAttempts ? 'repair' : 'hitl_gate';
      } else {
        // Waiting for independent verifier verdict
        nextStatus = 'verifying';
      }

      if (nextStatus !== current.status) {
        t.tasks = transitionTask(t.tasks, current.id, nextStatus, {
          lastExitCode: command ? exitCode : current.verification?.last_exit_code,
          verificationCommand: command,
          requireIndependentVerifier: requiresVerifier,
          verifierVerdict: effectiveVerdict,
          attempts: current.attempts ?? 0,
          maxAttempts: current.max_attempts ?? 2,
          reason: nextStatus === 'done' ? 'dual_gate_passed' : 'verification_failed_or_escalated',
        }).tasks;
      }
    }

    const events = [
      {
        type: 'verification_result',
        actor: values.verifier ?? 'system',
        task_id: task.id,
        refs: [],
        provenance: 'system',
        data: {
          kind: values.verdict ? 'verifier' : 'command',
          command,
          exit_code: command ? exitCode : null,
          verdict: values.verdict ?? effectiveVerdict,
          out_of_lease: outOfLease,
          duration_ms: durationMs,
          log_path: relLogPath,
          next_status: nextStatus,
        },
      },
    ];
    if (nextStatus === 'done') {
      events.push({
        type: 'task_done',
        actor: 'system',
        task_id: task.id,
        refs: [],
        provenance: 'system',
        data: { verified_by: requiresVerifier ? ['command', 'verifier'] : ['command'] },
      });
    }

    return {
      result: { nextStatus, exitCode: command ? exitCode : null, verifierVerdict: effectiveVerdict, outOfLease },
      events,
    };
  });

  if (task.owner) {
    const agentStatusMap = {
      done: 'idle',
      verifying: 'verifying',
      repair: 'working',
      hitl_gate: 'waiting_on_human',
      paused: 'waiting_on_human',
      stalled: 'stalled',
      orphaned: 'orphaned',
    };
    const agentStatus = agentStatusMap[result.nextStatus] ?? 'idle';
    await upsertAgent(repoRoot, {
      name: task.owner,
      status: agentStatus,
      current_task_id: result.nextStatus === 'done' ? null : task.id,
      heartbeat_at: now,
      activity: {
        label: result.nextStatus === 'done' ? 'Idle' : `${result.nextStatus}: ${task.id}`,
        started_at: now,
        is_active_step: result.nextStatus === 'repair',
      },
    });
  }

  emitOutput(
    {
      task_id: task.id,
      status: result.nextStatus,
      exit_code: result.exitCode,
      verifier_verdict: result.verifierVerdict,
      out_of_lease: result.outOfLease,
      log_path: relLogPath,
      revision: manifest.revision,
    },
    `Verify ${task.id}: status=${result.nextStatus}, exit_code=${result.exitCode ?? 'n/a'}, verdict=${result.verifierVerdict ?? 'pending'}${result.outOfLease.length > 0 ? `, out_of_lease=${result.outOfLease.join(',')}` : ''}`,
    useJson,
  );

  if (result.exitCode !== null && result.exitCode !== 0) {
    process.exitCode = EXIT.OP_ERROR;
  }
}

async function cmdDiff(repoRoot, args, useJson) {
  const { values } = parseArgs({
    args,
    options: {
      task: { type: 'string' },
      file: { type: 'string' },
      offset: { type: 'string' },
      'max-bytes': { type: 'string' },
    },
    strict: true,
  });

  if (!values.task) {
    throw new CliError('diff requires --task <id>', 'MISSING_ARG', EXIT.USAGE_ERROR);
  }

  const snap = await readSnapshot(repoRoot);
  const task = snap.tasks.tasks.find((item) => item.id === values.task);
  if (!task) {
    throw new CliError(`Task "${values.task}" not found`, 'TASK_NOT_FOUND', EXIT.USAGE_ERROR);
  }

  const worktreePath = task.isolation?.worktree_path
    ? path.resolve(repoRoot, task.isolation.worktree_path)
    : path.resolve(repoRoot);
  const baseCommit = snap.manifest.base_commit ?? 'HEAD';
  const offset = parseIntFlag(values.offset, '--offset') ?? 0;
  const maxBytes = parseIntFlag(values['max-bytes'], '--max-bytes') ?? 524288;

  const status = await getWorktreeStatus(worktreePath, baseCommit);
  const diffRes = await getWorktreeDiff(worktreePath, baseCommit, {
    file: values.file,
    offset,
    maxBytes,
  });
  const audit = auditDiffAgainstLeases(status.allChanged, task.leases ?? []);

  emitOutput(
    {
      task_id: task.id,
      counts: status.counts,
      files: status.allChanged,
      in_lease: audit.inLease,
      out_of_lease: audit.outOfLease,
      total_bytes: diffRes.totalBytes,
      next_offset: diffRes.nextOffset,
      truncated: diffRes.truncated,
      diff: diffRes.diff,
    },
    `Diff ${task.id}: +${status.counts.added} ~${status.counts.modified} -${status.counts.deleted}${audit.outOfLease.length > 0 ? ` [OUT_OF_LEASE: ${audit.outOfLease.join(', ')}]` : ''}\n${diffRes.diff}`,
    useJson,
  );
}

async function cmdAttach(repoRoot, args, useJson) {
  const { values } = parseArgs({
    args,
    options: {
      task: { type: 'string' },
      agent: { type: 'string' },
      exec: { type: 'boolean', default: false },
    },
    strict: true,
  });

  if (!values.task && !values.agent) {
    throw new CliError('attach requires --agent <name> or --task <id>', 'MISSING_ARG', EXIT.USAGE_ERROR);
  }

  const snap = await readSnapshot(repoRoot);
  let agent = null;
  if (values.agent) {
    agent = snap.agents.find((a) => a.name === values.agent);
  } else if (values.task) {
    const task = snap.tasks.tasks.find((t) => t.id === values.task);
    if (task?.owner) {
      agent = snap.agents.find((a) => a.name === task.owner);
    }
    if (!agent) {
      agent = snap.agents.find((a) => a.current_task_id === values.task);
    }
  }

  if (!agent) {
    throw new CliError(
      `No matching agent found for ${values.agent ? `agent "${values.agent}"` : `task "${values.task}"`}`,
      'AGENT_NOT_FOUND',
      EXIT.USAGE_ERROR,
    );
  }

  const adapter = createCliWorktreeAdapter({ repoRoot });
  const attachCommand = adapter.getAttachCommand(agent.handle);

  if (values.exec && attachCommand && agent.handle?.tmux_session && process.stdin.isTTY) {
    await new Promise((resolve, reject) => {
      const child = spawn('tmux', ['attach-session', '-t', agent.handle.tmux_session], {
        stdio: 'inherit',
      });
      child.once('error', reject);
      child.once('close', resolve);
    });
    return;
  }

  emitOutput(
    {
      agent: agent.name,
      task_id: agent.current_task_id ?? null,
      attach_command: attachCommand,
      pid: agent.handle?.pid ?? null,
      tmux_session: agent.handle?.tmux_session ?? null,
      tmux_pane: agent.handle?.tmux_pane ?? null,
      stdout_log_path: agent.handle?.stdout_log_path ?? null,
    },
    attachCommand
      ? attachCommand
      : `Headless worker ${agent.name} (pid: ${agent.handle?.pid ?? 'none'}, log: ${agent.handle?.stdout_log_path ?? 'none'})`,
    useJson,
  );
}

async function cmdRun(repoRoot, args, useJson) {
  const { values } = parseArgs({
    args,
    options: {
      wave: { type: 'string' },
      task: { type: 'string' },
      driver: { type: 'string' },
      route: { type: 'string' },
      tmux: { type: 'boolean', default: false },
      'dry-run': { type: 'boolean', default: false },
    },
    strict: true,
  });

  const snap = await readSnapshot(repoRoot);
  const waveFilter = parseIntFlag(values.wave, '--wave');
  const routeMap = parseJsonFlag(values.route, '--route') ?? {};
  const defaultDriver = values.driver ?? 'claude';
  if (!DRIVER_REGISTRY[defaultDriver]) {
    throw new CliError(
      `Unknown driver "${defaultDriver}". Available: ${Object.keys(DRIVER_REGISTRY).join(', ')}`,
      'INVALID_DRIVER',
      EXIT.USAGE_ERROR,
    );
  }

  let candidates = getReadyTasks(snap.tasks.tasks, {
    maxConcurrency: snap.manifest.policy?.max_concurrency ?? 4,
  });
  if (waveFilter !== undefined) {
    candidates = candidates.filter((t) => (t.wave ?? 1) === waveFilter);
  }
  if (values.task) {
    candidates = snap.tasks.tasks.filter((t) => t.id === values.task && t.status === 'ready');
  }

  if (values['dry-run']) {
    const plan = candidates.map((task) => {
      const route = resolveRoleRoute('worker', routeMap, defaultDriver);
      return { task_id: task.id, wave: task.wave ?? 1, driver: route.driverId, model: route.model };
    });
    emitOutput(
      { dry_run: true, dispatch: plan },
      `Dry-run dispatch: ${plan.length} task(s): ${plan.map((p) => `${p.task_id}(${p.driver})`).join(', ')}`,
      useJson,
    );
    return;
  }

  const adapter = createCliWorktreeAdapter({ repoRoot });
  const paths = getSwarmzPaths(repoRoot);

  const outcomes = await Promise.allSettled(
    candidates.map(async (task) => {
      const agentName = `worker-${task.id}`.slice(0, 64);
      const route = resolveRoleRoute(task.role ?? 'worker', routeMap, defaultDriver);

      let worktreePath = repoRoot;
      const mode = task.isolation?.mode ?? 'branch';
      if (mode === 'branch' || mode === 'worktree') {
        const wt = await createWorktree(repoRoot, {
          runId: snap.manifest.run_id,
          taskId: task.id,
          baseCommit: snap.manifest.base_commit ?? 'HEAD',
        });
        worktreePath = wt.worktreePath;
        await mutateState(repoRoot, ({ tasks: t }) => {
          t.tasks = transitionTask(t.tasks, task.id, 'claimed', { owner: agentName }).tasks;
          t.tasks = transitionTask(t.tasks, task.id, 'running', { owner: agentName }).tasks;
          const target = t.tasks.find((item) => item.id === task.id);
          target.attempts = (target.attempts ?? 0) + 1;
          target.isolation = {
            ...(target.isolation ?? {}),
            branch: wt.branch,
            worktree_path: path.relative(repoRoot, wt.worktreePath).replace(/\\/g, '/'),
          };
          return {
            events: [
              {
                type: 'task_claimed',
                actor: agentName,
                task_id: task.id,
                refs: [],
                provenance: 'system',
                data: { branch: wt.branch, driver: route.driverId, attempt: target.attempts },
              },
            ],
          };
        });
      } else {
        await mutateState(repoRoot, ({ tasks: t }) => {
          t.tasks = transitionTask(t.tasks, task.id, 'claimed', { owner: agentName }).tasks;
          t.tasks = transitionTask(t.tasks, task.id, 'running', { owner: agentName }).tasks;
          const target = t.tasks.find((item) => item.id === task.id);
          target.attempts = (target.attempts ?? 0) + 1;
          return { events: [] };
        });
      }

      const upstreamArtifacts = (task.depends_on ?? []).map((depId) =>
        path.join(paths.artifactsDir, depId, 'completion.json'),
      );
      const brief = buildWorkerPrompt({
        task,
        role: 'worker',
        artifactPaths: {
          completion: path.join(paths.artifactsDir, task.id, 'completion.json'),
        },
        upstreamArtifacts,
      });

      const res = await adapter.runTask({
        runId: snap.manifest.run_id,
        task,
        agentName,
        role: 'worker',
        route,
        worktreePath,
        brief,
        baseCommit: snap.manifest.base_commit ?? 'HEAD',
        useTmux: values.tmux,
      });

      await mutateState(repoRoot, ({ tasks: t }) => {
        if (res.quotaError) {
          t.tasks = transitionTask(t.tasks, task.id, 'hitl_gate', { reason: 'quota_exceeded' }).tasks;
          const target = t.tasks.find((item) => item.id === task.id);
          target.hitl_gate = { required_on: 'quota_exceeded', status: 'pending', reason: 'quota_exceeded' };
        } else if (res.exitCode === 0) {
          t.tasks = transitionTask(t.tasks, task.id, 'verifying', { reason: 'worker_exited_0' }).tasks;
        } else if (res.exitCode !== null) {
          t.tasks = transitionTask(t.tasks, task.id, 'failed', { reason: `exit_${res.exitCode}` }).tasks;
        }
        return { events: [] };
      });

      return { task_id: task.id, agent: agentName, ...res };
    }),
  );

  const summary = outcomes.map((o, idx) =>
    o.status === 'fulfilled'
      ? { ok: true, ...o.value }
      : { ok: false, task_id: candidates[idx]?.id, error: o.reason?.message ?? String(o.reason) },
  );

  emitOutput(
    { dispatched: summary.length, results: summary },
    `Dispatched ${summary.length} task(s): ${summary.filter((r) => r.ok && (r.exitCode === 0 || r.exitCode === null)).length} ok, ${summary.filter((r) => !r.ok || (r.exitCode !== 0 && r.exitCode !== null)).length} failed`,
    useJson,
  );
}

async function cmdStatus(repoRoot, args, useJson) {
  const { values } = parseArgs({
    args,
    options: {
      since: { type: 'string' },
      events: { type: 'string' },
    },
    strict: true,
  });

  const since = parseIntFlag(values.since, '--since');
  const limit = parseIntFlag(values.events, '--events') ?? 20;

  const snap = await readSnapshot(repoRoot);
  const evRes = await readEvents(repoRoot, { since, limit });
  const summary = summarizeDag(snap.tasks.tasks);
  const parseWarnings = [...snap.parseWarnings];

  const payload = {
    run_id: snap.manifest.run_id,
    title: snap.manifest.title,
    topology: snap.manifest.topology,
    adapter: snap.manifest.adapter,
    revision: snap.manifest.revision,
    status: snap.manifest.status,
    last_seq: snap.lastSeq,
    dag: summary,
    agents: snap.agents.map((a) => ({
      name: a.name,
      role: a.role,
      status: a.status,
      driver: a.handle?.driver ?? null,
      model: a.model ?? null,
      current_task_id: a.current_task_id ?? null,
    })),
    usage_totals: snap.manifest.usage_totals,
    parse_warnings: parseWarnings,
    events: evRes.events,
  };

  const lines = [
    `Run: ${payload.run_id} — ${payload.title}`,
    `Topology: ${payload.topology} | Adapter: ${payload.adapter} | Revision: ${payload.revision} | Last #seq: ${payload.last_seq}`,
    `Tasks: total=${snap.tasks.tasks.length} ready=${summary.readyCount} active=${summary.activeCount} done=${summary.doneCount} failed=${summary.failedCount} blocked=${summary.blockedCount}${summary.hasDeadlock ? ' [DEADLOCK]' : ''}`,
    `Usage: total_tokens=${payload.usage_totals?.total_tokens ?? 0} (cache_read=${payload.usage_totals?.cache_read_tokens ?? 0}) mode=${payload.usage_totals?.telemetry_mode ?? 'steps_only'}`,
  ];
  if (parseWarnings.length > 0) {
    lines.push(
      `Warnings: ${parseWarnings.map((w) => `${w.code}${w.droppedBytes ? `(${w.droppedBytes}B)` : ''}`).join(', ')}`,
    );
  }

  emitOutput(payload, lines.join('\n'), useJson);
}

async function cmdArchive(repoRoot, args, useJson) {
  const { values } = parseArgs({
    args,
    options: {
      label: { type: 'string' },
    },
    strict: true,
  });

  const res = await archiveRun(repoRoot, { label: values.label });
  emitOutput(
    res,
    `Archived run ${res.runId} to ${res.archivedPath}${res.worktreesPreserved ? ' (worktrees preserved)' : ''}`,
    useJson,
  );
}

function openBrowserUrl(url) {
  try {
    if (process.platform === 'darwin') {
      spawn('open', [url], { stdio: 'ignore', detached: true }).unref();
    } else if (process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '', url], { stdio: 'ignore', detached: true }).unref();
    } else {
      spawn('xdg-open', [url], { stdio: 'ignore', detached: true }).unref();
    }
  } catch {
    // Non-fatal
  }
}

async function cmdServe(repoRoot, args, useJson) {
  const { values } = parseArgs({
    args,
    options: {
      port: { type: 'string', default: '0' },
      bind: { type: 'string' },
      'remote-readonly': { type: 'boolean', default: false },
      'rotate-token': { type: 'boolean', default: false },
      open: { type: 'boolean', default: false },
      'swarmz-dir': { type: 'string' },
      'ui-dist': { type: 'string' },
    },
    strict: true,
  });

  const port = parseIntFlag(values.port, '--port');
  if (port === undefined || port < 0 || port > 65535) {
    throw new CliError(`Invalid --port: ${values.port}. Must be 0..65535.`, 'INVALID_ARG', EXIT.USAGE_ERROR);
  }
  const remoteReadonly = Boolean(values['remote-readonly']);
  const bind = values.bind ?? (remoteReadonly ? '0.0.0.0' : '127.0.0.1');
  const normBind = bind.replace(/^\[|\]$/g, '').toLowerCase();
  const isLoopback = normBind === '127.0.0.1' || normBind === '::1' || normBind === 'localhost';
  if (!isLoopback && !remoteReadonly) {
    throw new CliError(
      `Refusing non-loopback --bind "${bind}" without --remote-readonly (ADR-010).`,
      'UNSAFE_BIND',
      EXIT.USAGE_ERROR,
    );
  }

  const { startCliServer } = await import('../daemon/server.mjs');
  const instance = await startCliServer({
    repoRoot,
    port,
    bind,
    remoteReadonly,
    rotateToken: Boolean(values['rotate-token']),
    swarmzDir: values['swarmz-dir'],
    uiDistDir: values['ui-dist'],
  });

  const banner = remoteReadonly
    ? `Swarmz Live Studio (READ-ONLY REMOTE, HTTP/no-TLS — mutating routes return 403)\nLaunch URL: ${instance.launchUrl}`
    : `Swarmz Live Studio listening at ${instance.launchUrl}`;

  emitOutput(
    {
      url: instance.url,
      launch_url: instance.launchUrl,
      port: instance.port,
      host: instance.host,
      mode: remoteReadonly ? 'remote_readonly' : 'local',
      remote_readonly: remoteReadonly,
    },
    banner,
    useJson,
  );

  if (values.open && isLoopback) openBrowserUrl(instance.launchUrl);

  await new Promise((resolve) => {
    const shutdown = async () => {
      process.removeListener('SIGINT', shutdown);
      process.removeListener('SIGTERM', shutdown);
      await instance.close();
      resolve();
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  });
}

async function cmdDoctor(repoRoot, args, useJson) {
  const { runDoctor } = await import('./doctor.mjs');
  const checkPlugin = args.includes('--check-plugin');
  const strict = args.includes('--strict');
  const result = await runDoctor({ rootDir: repoRoot, repoDir: repoRoot, checkPlugin });

  emitOutput(
    result,
    [
      ...result.checks.map(
        (c) => `[${c.status === 'pass' ? 'PASS' : c.status === 'warn' ? 'WARN' : 'FAIL'}] ${c.name}: ${c.detail}`,
      ),
      `Summary: ${result.summary.pass} pass, ${result.summary.warn} warn, ${result.summary.fail} fail`,
    ].join('\n'),
    useJson,
  );

  if (!result.ok || (strict && result.summary.warn > 0)) {
    process.exitCode = EXIT.OP_ERROR;
  }
}

// Command registry
const COMMANDS = {
  init: cmdInit,
  plan: cmdPlan,
  run: cmdRun,
  claim: cmdClaim,
  emit: cmdEmit,
  artifact: cmdArtifact,
  verify: cmdVerify,
  diff: cmdDiff,
  attach: cmdAttach,
  status: cmdStatus,
  serve: cmdServe,
  doctor: cmdDoctor,
  archive: cmdArchive,
};

async function main() {
  const rawArgv = process.argv.slice(2);
  let repoRoot = process.cwd();
  let useJson = false;
  let showHelp = false;
  let showVersion = false;
  const rest = [];

  for (let i = 0; i < rawArgv.length; i++) {
    const token = rawArgv[i];
    if (token === '--json') {
      useJson = true;
    } else if (token === '--repo') {
      repoRoot = path.resolve(rawArgv[++i] ?? '');
    } else if (token.startsWith('--repo=')) {
      repoRoot = path.resolve(token.slice('--repo='.length));
    } else if (token === '--help' || token === '-h') {
      showHelp = true;
    } else if (token === '--version' || token === '-v') {
      showVersion = true;
    } else {
      rest.push(token);
    }
  }

  if (showVersion) {
    process.stdout.write(`${VERSION}\n`);
    return;
  }
  if (showHelp || rest.length === 0) {
    printHelp();
    process.exitCode = showHelp ? EXIT.OK : EXIT.USAGE_ERROR;
    return;
  }

  const command = rest[0];
  const handler = COMMANDS[command];
  if (!handler) {
    const err = new CliError(
      `Unknown command "${command}". Run "swarmz --help" for available commands.`,
      'UNKNOWN_COMMAND',
      EXIT.USAGE_ERROR,
    );
    if (useJson) {
      process.stderr.write(JSON.stringify({ ok: false, code: err.code, message: err.message }) + '\n');
    } else {
      process.stderr.write(`Error: ${err.message}\n`);
    }
    process.exitCode = err.exitCode;
    return;
  }

  try {
    await handler(repoRoot, rest.slice(1), useJson);
  } catch (err) {
    const mapped = mapError(err);
    if (useJson) {
      process.stderr.write(
        JSON.stringify({
          ok: false,
          code: mapped.code,
          message: mapped.message,
          ...(mapped.details ? { details: mapped.details } : {}),
        }) + '\n',
      );
    } else {
      process.stderr.write(`Error [${mapped.code}]: ${mapped.message}\n`);
    }
    process.exitCode = mapped.exitCode;
  }
}

main();
