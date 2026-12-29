export const TOPOLOGIES = Object.freeze([
  'supervisor-fanout',
  'pipeline',
  'peer-blackboard',
  'spec-verifier',
  'claim-pool',
]);

export const TASK_STATUSES = Object.freeze([
  'pending',
  'ready',
  'claimed',
  'running',
  'paused',
  'verifying',
  'repair',
  'hitl_gate',
  'blocked_upstream',
  'stalled',
  'orphaned',
  'done',
  'failed',
]);

export const TERMINAL_STATUSES = Object.freeze(['done', 'failed']);

export const ALLOWED_TRANSITIONS = Object.freeze({
  pending: Object.freeze(['ready', 'blocked_upstream']),
  ready: Object.freeze(['claimed', 'blocked_upstream']),
  claimed: Object.freeze(['running', 'stalled']),
  running: Object.freeze(['paused', 'verifying', 'hitl_gate', 'stalled', 'failed']),
  paused: Object.freeze(['running', 'failed']),
  verifying: Object.freeze(['done', 'repair', 'hitl_gate', 'failed']),
  repair: Object.freeze(['running', 'failed']),
  hitl_gate: Object.freeze(['running', 'done', 'failed']),
  blocked_upstream: Object.freeze(['ready', 'failed']),
  stalled: Object.freeze(['running', 'orphaned']),
  orphaned: Object.freeze(['ready', 'failed']),
  done: Object.freeze([]),
  failed: Object.freeze([]),
});

export class DagCycleError extends Error {
  constructor(cycle) {
    super(`DAG contains a cycle: ${cycle.join(' -> ')}`);
    this.name = 'DagCycleError';
    this.code = 'DAG_CYCLE';
    this.cycle = cycle;
  }
}

export class InvalidDependencyError extends Error {
  constructor(taskId, missingDep, message) {
    super(message ?? `Task "${taskId}" depends on unknown task "${missingDep}"`);
    this.name = 'InvalidDependencyError';
    this.code = 'INVALID_DEPENDENCY';
    this.taskId = taskId;
    this.missingDep = missingDep;
  }
}

export class InvalidTransitionError extends Error {
  constructor(taskId, from, to, reason) {
    super(
      reason ?? `Invalid transition for task "${taskId ?? 'unknown'}": ${from} -> ${to}`,
    );
    this.name = 'InvalidTransitionError';
    this.code = 'INVALID_TRANSITION';
    this.taskId = taskId ?? null;
    this.from = from;
    this.to = to;
  }
}

export class InvalidTopologyError extends Error {
  constructor(topology) {
    super(`Invalid topology "${topology}". Expected one of: ${TOPOLOGIES.join(', ')}`);
    this.name = 'InvalidTopologyError';
    this.code = 'INVALID_TOPOLOGY';
    this.topology = topology;
  }
}

function cloneTask(task) {
  return {
    ...task,
    depends_on: Array.isArray(task.depends_on) ? [...task.depends_on] : [],
    leases: Array.isArray(task.leases) ? [...task.leases] : [],
    isolation: task.isolation
      ? { ...task.isolation }
      : { mode: 'branch', branch: null, worktree_path: null },
    verification: task.verification ? { ...task.verification } : null,
    hitl_gate: task.hitl_gate ? { ...task.hitl_gate } : null,
  };
}

function findCyclePath(adj, nodes) {
  const color = new Map(); // 0=unvisited, 1=visiting, 2=visited
  const stack = [];

  function dfs(node) {
    color.set(node, 1);
    stack.push(node);
    const neighbors = adj.get(node) ?? [];
    for (const next of neighbors) {
      const c = color.get(next) ?? 0;
      if (c === 1) {
        const idx = stack.indexOf(next);
        return [...stack.slice(idx), next];
      }
      if (c === 0) {
        const found = dfs(next);
        if (found) return found;
      }
    }
    stack.pop();
    color.set(node, 2);
    return null;
  }

  for (const node of nodes) {
    if ((color.get(node) ?? 0) === 0) {
      const cycle = dfs(node);
      if (cycle) return cycle;
    }
  }
  return [...nodes.slice(0, 2), nodes[0]];
}

export function validateDag(tasks = []) {
  if (!Array.isArray(tasks)) {
    throw new InvalidDependencyError(null, null, 'tasks must be an array');
  }
  if (tasks.length === 0) {
    return { valid: true, topoOrder: [], maxWave: 0, waves: new Map() };
  }

  const byId = new Map();
  for (const task of tasks) {
    if (!task || typeof task.id !== 'string' || task.id.trim().length === 0) {
      throw new InvalidDependencyError(null, null, 'Every task must have a non-empty string id');
    }
    if (byId.has(task.id)) {
      throw new InvalidDependencyError(task.id, task.id, `Duplicate task id: "${task.id}"`);
    }
    byId.set(task.id, task);
  }

  const adj = new Map();
  const indegree = new Map();
  for (const id of byId.keys()) {
    adj.set(id, []);
    indegree.set(id, 0);
  }

  for (const task of tasks) {
    const deps = Array.isArray(task.depends_on) ? task.depends_on : [];
    const seenDeps = new Set();
    for (const dep of deps) {
      if (dep === task.id) {
        throw new DagCycleError([task.id, task.id]);
      }
      if (!byId.has(dep)) {
        throw new InvalidDependencyError(task.id, dep);
      }
      if (seenDeps.has(dep)) continue;
      seenDeps.add(dep);
      adj.get(dep).push(task.id);
      indegree.set(task.id, indegree.get(task.id) + 1);
    }
  }

  for (const list of adj.values()) {
    list.sort();
  }

  const queue = [];
  for (const [id, deg] of indegree.entries()) {
    if (deg === 0) queue.push(id);
  }
  queue.sort();

  const topoOrder = [];
  const waveById = new Map();
  while (queue.length > 0) {
    const id = queue.shift();
    topoOrder.push(id);
    const task = byId.get(id);
    const deps = Array.isArray(task.depends_on) ? task.depends_on : [];
    let maxDepWave = 0;
    for (const dep of deps) {
      const w = waveById.get(dep) ?? 1;
      if (w > maxDepWave) maxDepWave = w;
    }
    waveById.set(id, maxDepWave + 1);

    for (const next of adj.get(id)) {
      const newDeg = indegree.get(next) - 1;
      indegree.set(next, newDeg);
      if (newDeg === 0) {
        queue.push(next);
        queue.sort();
      }
    }
  }

  if (topoOrder.length !== tasks.length) {
    const remaining = [...byId.keys()].filter((id) => !topoOrder.includes(id)).sort();
    const cycle = findCyclePath(adj, remaining);
    throw new DagCycleError(cycle);
  }

  const waves = new Map();
  let maxWave = 0;
  for (const id of topoOrder) {
    const w = waveById.get(id);
    if (w > maxWave) maxWave = w;
    if (!waves.has(w)) waves.set(w, []);
    waves.get(w).push(id);
  }
  for (const list of waves.values()) {
    list.sort();
  }

  return { valid: true, topoOrder, maxWave, waves };
}

export function computeWaves(tasks = []) {
  const { waves: waveMap } = validateDag(tasks);
  const idToWave = new Map();
  const waves = [];

  for (const [wave, taskIds] of [...waveMap.entries()].sort((a, b) => a[0] - b[0])) {
    waves.push({ wave, taskIds: [...taskIds] });
    for (const id of taskIds) {
      idToWave.set(id, wave);
    }
  }

  const normalized = tasks.map((t) => ({
    ...cloneTask(t),
    wave: idToWave.get(t.id) ?? 1,
  }));

  return { tasks: normalized, waves };
}

function normalizeTaskRecord(raw, defaults = {}) {
  const now = new Date().toISOString();
  const deps = Array.isArray(raw.depends_on) ? [...new Set(raw.depends_on)] : [];
  const defaultMode = defaults.isolationMode ?? 'branch';
  const isolation = raw.isolation
    ? {
        mode: raw.isolation.mode ?? defaultMode,
        branch: raw.isolation.branch ?? null,
        worktree_path: raw.isolation.worktree_path ?? null,
      }
    : { mode: defaultMode, branch: null, worktree_path: null };

  const verificationInput = raw.verification;
  const verification =
    verificationInput === null
      ? null
      : {
          command:
            verificationInput?.command !== undefined
              ? verificationInput.command
              : (defaults.verificationCommand ?? null),
          require_independent_verifier:
            typeof verificationInput?.require_independent_verifier === 'boolean'
              ? verificationInput.require_independent_verifier
              : Boolean(defaults.requireIndependentVerifier),
          last_exit_code: verificationInput?.last_exit_code ?? null,
          last_checked_at: verificationInput?.last_checked_at ?? null,
          verifier_verdict: verificationInput?.verifier_verdict ?? null,
        };

  return {
    id: raw.id,
    title: raw.title ?? raw.id,
    wave: Number.isInteger(raw.wave) ? raw.wave : 1,
    status: raw.status && TASK_STATUSES.includes(raw.status)
      ? raw.status
      : deps.length === 0
        ? 'ready'
        : 'pending',
    owner: raw.owner ?? null,
    depends_on: deps,
    leases: Array.isArray(raw.leases) ? [...raw.leases] : [],
    isolation,
    attempts: Number.isInteger(raw.attempts) ? raw.attempts : 0,
    max_attempts: Number.isInteger(raw.max_attempts)
      ? raw.max_attempts
      : (defaults.maxAttempts ?? 2),
    verification,
    hitl_gate: raw.hitl_gate ? { ...raw.hitl_gate } : null,
    artifact_path: raw.artifact_path ?? null,
    last_seq: Number.isInteger(raw.last_seq) ? raw.last_seq : null,
    updated_at: raw.updated_at ?? now,
  };
}

export function compileTopology(topology, spec = {}) {
  if (!TOPOLOGIES.includes(topology)) {
    throw new InvalidTopologyError(topology);
  }

  let policyOverrides = {};
  let rawTasks = [];

  if (Array.isArray(spec.tasks) && spec.tasks.length > 0) {
    if (topology === 'supervisor-fanout') {
      policyOverrides = { max_concurrency: spec.max_concurrency ?? 4 };
    } else if (topology === 'pipeline') {
      policyOverrides = { max_concurrency: spec.max_concurrency ?? 1 };
    } else if (topology === 'peer-blackboard') {
      policyOverrides = {
        max_concurrency: spec.max_concurrency ?? 4,
        max_rounds: spec.max_rounds ?? 3,
      };
    } else if (topology === 'spec-verifier') {
      policyOverrides = {
        max_concurrency: spec.max_concurrency ?? 1,
        default_max_attempts: spec.max_attempts ?? 2,
      };
    } else if (topology === 'claim-pool') {
      policyOverrides = { max_concurrency: spec.max_concurrency ?? 4 };
    }
    rawTasks = spec.tasks.map((t) =>
      normalizeTaskRecord(t, {
        isolationMode: topology === 'peer-blackboard' ? 'inherit' : 'branch',
        maxAttempts: spec.max_attempts ?? 2,
        requireIndependentVerifier: topology === 'spec-verifier',
      }),
    );
  } else if (topology === 'supervisor-fanout') {
    policyOverrides = { max_concurrency: spec.max_concurrency ?? 4 };
    const workers = Array.isArray(spec.workers) ? spec.workers : [];
    const workerIds = [];
    if (spec.includePlan) {
      rawTasks.push(
        normalizeTaskRecord(
          { id: 'plan', title: spec.planTitle ?? 'Plan task breakdown', depends_on: [], leases: [] },
          { isolationMode: 'inherit' },
        ),
      );
    }
    for (let i = 0; i < workers.length; i++) {
      const w = workers[i];
      const id = w.id ?? `w${i + 1}`;
      workerIds.push(id);
      rawTasks.push(
        normalizeTaskRecord({
          ...w,
          id,
          depends_on: spec.includePlan ? ['plan'] : (w.depends_on ?? []),
        }),
      );
    }
    if (spec.includeVerify && workerIds.length > 0) {
      rawTasks.push(
        normalizeTaskRecord(
          {
            id: 'verify',
            title: 'Verify worker outputs',
            depends_on: workerIds,
            leases: [],
            verification: {
              command: spec.verifyCommand ?? null,
              require_independent_verifier: true,
            },
          },
          { isolationMode: 'inherit' },
        ),
      );
    }
    if (workerIds.length > 0) {
      rawTasks.push(
        normalizeTaskRecord(
          {
            id: 'integrate',
            title: spec.integrateTitle ?? 'Integrate verified branches',
            depends_on: spec.includeVerify ? ['verify'] : workerIds,
            leases: spec.integrateLeases ?? [],
            hitl_gate: { required_on: 'pre_merge', status: 'none', reason: null },
          },
          { isolationMode: 'branch' },
        ),
      );
    }
  } else if (topology === 'pipeline') {
    policyOverrides = { max_concurrency: spec.max_concurrency ?? 1 };
    const stages = Array.isArray(spec.stages) ? spec.stages : [];
    let prevId = null;
    for (let i = 0; i < stages.length; i++) {
      const s = stages[i];
      const id = s.id ?? `s${i + 1}`;
      rawTasks.push(
        normalizeTaskRecord({
          ...s,
          id,
          depends_on: prevId ? [prevId] : [],
        }),
      );
      prevId = id;
    }
  } else if (topology === 'peer-blackboard') {
    policyOverrides = {
      max_concurrency: spec.max_concurrency ?? 4,
      max_rounds: spec.max_rounds ?? 3,
    };
    const researchers = Array.isArray(spec.researchers) ? spec.researchers : [];
    const researcherIds = [];
    for (let i = 0; i < researchers.length; i++) {
      const r = researchers[i];
      const id = r.id ?? `r${i + 1}`;
      researcherIds.push(id);
      rawTasks.push(
        normalizeTaskRecord(
          { ...r, id, depends_on: [], leases: [] },
          { isolationMode: 'inherit' },
        ),
      );
    }
    rawTasks.push(
      normalizeTaskRecord(
        {
          id: 'synthesize',
          title: spec.synthesizeTitle ?? 'Synthesize blackboard findings',
          depends_on: researcherIds,
          leases: [],
        },
        { isolationMode: 'inherit' },
      ),
    );
  } else if (topology === 'spec-verifier') {
    const maxAttempts = spec.max_attempts ?? 2;
    policyOverrides = {
      max_concurrency: spec.max_concurrency ?? 1,
      default_max_attempts: maxAttempts,
    };
    const implId = spec.impl?.id ?? 'impl';
    const verifyId = spec.verify?.id ?? 'verify';
    rawTasks.push(
      normalizeTaskRecord(
        {
          id: implId,
          title: spec.impl?.title ?? 'Implement specification',
          depends_on: [],
          leases: spec.impl?.leases ?? [],
          max_attempts: maxAttempts,
          verification: {
            command: spec.impl?.verification?.command ?? spec.verifyCommand ?? null,
            require_independent_verifier: true,
          },
        },
        { isolationMode: 'branch', maxAttempts, requireIndependentVerifier: true },
      ),
    );
    rawTasks.push(
      normalizeTaskRecord(
        {
          id: verifyId,
          title: spec.verify?.title ?? 'Independent verification and merge gate',
          depends_on: [implId],
          leases: [],
          max_attempts: maxAttempts,
          verification: {
            command: spec.verify?.verification?.command ?? spec.verifyCommand ?? null,
            require_independent_verifier: true,
          },
          hitl_gate: { required_on: 'pre_merge', status: 'none', reason: null },
        },
        { isolationMode: 'inherit', maxAttempts, requireIndependentVerifier: true },
      ),
    );
  } else if (topology === 'claim-pool') {
    policyOverrides = { max_concurrency: spec.max_concurrency ?? 4 };
    const items = Array.isArray(spec.items) ? spec.items : [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const id = item.id ?? `t${i + 1}`;
      rawTasks.push(
        normalizeTaskRecord(
          { ...item, id, depends_on: [], status: 'ready' },
          { isolationMode: 'branch' },
        ),
      );
    }
  }

  const { tasks } = computeWaves(rawTasks);
  return { topology, tasks, policyOverrides };
}

export function assertTransition(fromStatus, toStatus, context = {}) {
  const taskId = context.taskId ?? null;
  if (!TASK_STATUSES.includes(fromStatus)) {
    throw new InvalidTransitionError(taskId, fromStatus, toStatus, `Unknown source status: ${fromStatus}`);
  }
  if (!TASK_STATUSES.includes(toStatus)) {
    throw new InvalidTransitionError(taskId, fromStatus, toStatus, `Unknown target status: ${toStatus}`);
  }
  const allowed = ALLOWED_TRANSITIONS[fromStatus] ?? [];
  if (!allowed.includes(toStatus)) {
    throw new InvalidTransitionError(taskId, fromStatus, toStatus);
  }

  if (fromStatus === 'pending' && toStatus === 'ready') {
    if (Array.isArray(context.unsatisfiedDeps) && context.unsatisfiedDeps.length > 0) {
      throw new InvalidTransitionError(
        taskId,
        fromStatus,
        toStatus,
        `Cannot move "${taskId}" to ready; incomplete dependencies: ${context.unsatisfiedDeps.join(', ')}`,
      );
    }
  }

  if (fromStatus === 'ready' && toStatus === 'claimed') {
    if (context.leaseConflict === true) {
      throw new InvalidTransitionError(
        taskId,
        fromStatus,
        toStatus,
        `Cannot claim "${taskId}" due to file lease conflict`,
      );
    }
  }

  if (fromStatus === 'verifying' && toStatus === 'done') {
    const commandRequired = context.verificationCommand !== null && context.verificationCommand !== undefined;
    if (commandRequired && context.lastExitCode !== 0) {
      throw new InvalidTransitionError(
        taskId,
        fromStatus,
        toStatus,
        `Cannot mark "${taskId}" done without exit_code === 0 (got ${context.lastExitCode})`,
      );
    }
    if (context.requireIndependentVerifier === true && context.verifierVerdict !== 'pass') {
      throw new InvalidTransitionError(
        taskId,
        fromStatus,
        toStatus,
        `Cannot mark "${taskId}" done without independent verifier verdict "pass" (got ${context.verifierVerdict})`,
      );
    }
  }

  if (fromStatus === 'verifying' && toStatus === 'repair') {
    const attempts = context.attempts ?? 0;
    const maxAttempts = context.maxAttempts ?? 2;
    if (attempts >= maxAttempts) {
      throw new InvalidTransitionError(
        taskId,
        fromStatus,
        toStatus,
        `Cannot enter repair for "${taskId}": attempts (${attempts}) >= max_attempts (${maxAttempts}); escalate to hitl_gate`,
      );
    }
  }
}

export function propagateFaultDomain(tasks, failedTaskId) {
  const cloned = tasks.map(cloneTask);
  const reverseAdj = new Map();
  const byId = new Map();

  for (const t of cloned) {
    byId.set(t.id, t);
    reverseAdj.set(t.id, []);
  }
  for (const t of cloned) {
    for (const dep of t.depends_on) {
      if (reverseAdj.has(dep)) reverseAdj.get(dep).push(t.id);
    }
  }

  const visited = new Set([failedTaskId]);
  const queue = [...(reverseAdj.get(failedTaskId) ?? [])];
  const blockedIds = [];
  const now = new Date().toISOString();

  while (queue.length > 0) {
    const currentId = queue.shift();
    if (visited.has(currentId)) continue;
    visited.add(currentId);

    const task = byId.get(currentId);
    if (task && (task.status === 'pending' || task.status === 'ready')) {
      task.status = 'blocked_upstream';
      task.updated_at = now;
      blockedIds.push(currentId);
    }
    for (const nextId of reverseAdj.get(currentId) ?? []) {
      if (!visited.has(nextId)) queue.push(nextId);
    }
  }

  return { tasks: cloned, blockedIds: blockedIds.sort() };
}

export function transitionTask(tasks, taskId, toStatus, meta = {}) {
  let cloned = tasks.map(cloneTask);
  const byId = new Map(cloned.map((t) => [t.id, t]));
  const task = byId.get(taskId);
  if (!task) {
    throw new InvalidDependencyError(taskId, taskId, `Task "${taskId}" not found`);
  }

  const unsatisfiedDeps = task.depends_on.filter((depId) => byId.get(depId)?.status !== 'done');
  const guardContext = {
    taskId,
    unsatisfiedDeps,
    leaseConflict: meta.leaseConflict === true,
    verificationCommand:
      meta.verificationCommand !== undefined
        ? meta.verificationCommand
        : task.verification?.command ?? null,
    lastExitCode:
      meta.lastExitCode !== undefined
        ? meta.lastExitCode
        : task.verification?.last_exit_code ?? null,
    requireIndependentVerifier:
      meta.requireIndependentVerifier !== undefined
        ? meta.requireIndependentVerifier
        : Boolean(task.verification?.require_independent_verifier),
    verifierVerdict:
      meta.verifierVerdict !== undefined
        ? meta.verifierVerdict
        : task.verification?.verifier_verdict ?? null,
    attempts: meta.attempts !== undefined ? meta.attempts : task.attempts ?? 0,
    maxAttempts: meta.maxAttempts !== undefined ? meta.maxAttempts : task.max_attempts ?? 2,
  };

  assertTransition(task.status, toStatus, guardContext);

  const now = new Date().toISOString();
  const changed = [{ id: task.id, from: task.status, to: toStatus, reason: meta.reason ?? 'transition' }];
  task.status = toStatus;
  task.updated_at = now;

  if (toStatus === 'ready' && task.owner !== null && meta.resetOwner !== false) {
    task.owner = null;
  }
  if (typeof meta.owner === 'string' || meta.owner === null) {
    task.owner = meta.owner;
  }
  if (Number.isInteger(meta.lastSeq)) {
    task.last_seq = meta.lastSeq;
  }

  // Promote newly satisfied pending dependents when a task finishes
  if (toStatus === 'done') {
    for (const candidate of cloned) {
      if (candidate.status === 'pending') {
        const allDone = candidate.depends_on.every((depId) => byId.get(depId)?.status === 'done');
        if (allDone) {
          const prev = candidate.status;
          candidate.status = 'ready';
          candidate.updated_at = now;
          changed.push({ id: candidate.id, from: prev, to: 'ready', reason: 'dependencies_done' });
        }
      }
    }
  }

  // Isolate failures strictly to transitive dependents
  if (toStatus === 'failed') {
    const beforeStatuses = new Map(cloned.map((t) => [t.id, t.status]));
    const propagated = propagateFaultDomain(cloned, taskId);
    cloned = propagated.tasks;
    for (const blockedId of propagated.blockedIds) {
      changed.push({
        id: blockedId,
        from: beforeStatuses.get(blockedId),
        to: 'blocked_upstream',
        reason: `upstream_failed:${taskId}`,
      });
    }
  }

  return { tasks: cloned, changed };
}

export function getReadyTasks(tasks = [], { maxConcurrency } = {}) {
  const activeStatuses = new Set(['claimed', 'running', 'verifying', 'repair']);
  const ready = tasks
    .filter((t) => t.status === 'ready')
    .sort((a, b) => (a.wave ?? 1) - (b.wave ?? 1) || a.id.localeCompare(b.id));

  if (typeof maxConcurrency === 'number' && Number.isInteger(maxConcurrency)) {
    const activeCount = tasks.filter((t) => activeStatuses.has(t.status)).length;
    const slots = Math.max(0, maxConcurrency - activeCount);
    return ready.slice(0, slots);
  }
  return ready;
}

export function summarizeDag(tasks = []) {
  const countsByStatus = {};
  for (const status of TASK_STATUSES) {
    countsByStatus[status] = 0;
  }
  for (const task of tasks) {
    if (task?.status && countsByStatus[task.status] !== undefined) {
      countsByStatus[task.status] += 1;
    }
  }

  const readyCount = countsByStatus.ready;
  const activeCount =
    countsByStatus.claimed +
    countsByStatus.running +
    countsByStatus.verifying +
    countsByStatus.repair;
  const doneCount = countsByStatus.done;
  const failedCount = countsByStatus.failed;
  const blockedCount = countsByStatus.blocked_upstream;
  const pendingCount = countsByStatus.pending;
  const waitingCount = countsByStatus.hitl_gate + countsByStatus.paused;
  const isComplete = tasks.length > 0 && doneCount + failedCount === tasks.length;
  const hasDeadlock = activeCount === 0 && readyCount === 0 && waitingCount === 0 && pendingCount > 0;

  return {
    countsByStatus,
    readyCount,
    activeCount,
    doneCount,
    failedCount,
    blockedCount,
    isComplete,
    hasDeadlock,
  };
}
