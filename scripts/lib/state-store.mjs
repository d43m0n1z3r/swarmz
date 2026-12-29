import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const SCHEMA_VERSION = '1.0';
export const SWARMZ_DIR = '.swarmz';
export const LOCK_STALE_MS = 5000;
export const DEFAULT_LOCK_TIMEOUT_MS = 10000;
export const DEFAULT_LOCK_RETRY_MS = 15;
export const MAX_SEEN_IDEMPOTENCY_KEYS = 1000;

export const CONTROL_ACTIONS = Object.freeze([
  'pause',
  'resume',
  'steer',
  'approve',
  'reject',
  'redirect',
  'raise_budget',
  'kill',
  'retry_from_checkpoint',
  'requeue_orphan',
]);

export const PROVENANCE_TYPES = Object.freeze(['system', 'agent']);

export const TELEMETRY_MODES = Object.freeze([
  'tokens_and_cost',
  'tokens_only',
  'steps_only',
]);

const SAFE_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;

export class StateStoreError extends Error {
  constructor(message, code = 'STATE_STORE_ERROR', details = null) {
    super(message);
    this.name = 'StateStoreError';
    this.code = code;
    if (details !== null) this.details = details;
  }
}

export class LockTimeoutError extends StateStoreError {
  constructor(lockPath, timeoutMs) {
    super(`Timed out acquiring writer lock at ${lockPath} after ${timeoutMs}ms`, 'LOCK_TIMEOUT', {
      lockPath,
      timeoutMs,
    });
    this.name = 'LockTimeoutError';
  }
}

export class RevisionConflictError extends StateStoreError {
  constructor(expectedRevision, currentRevision) {
    super(
      `Revision conflict: expected ${expectedRevision}, current is ${currentRevision}`,
      'REVISION_CONFLICT',
      { expectedRevision, currentRevision },
    );
    this.name = 'RevisionConflictError';
    this.expectedRevision = expectedRevision;
    this.currentRevision = currentRevision;
  }
}

export class SchemaValidationError extends StateStoreError {
  constructor(message, details = null) {
    super(message, 'SCHEMA_VALIDATION', details);
    this.name = 'SchemaValidationError';
  }
}

export class NotInitializedError extends StateStoreError {
  constructor(repoRoot) {
    super(`swarmz is not initialized at ${repoRoot} (missing .swarmz/manifest.json)`, 'NOT_INITIALIZED', {
      repoRoot,
    });
    this.name = 'NotInitializedError';
  }
}

export function isSafeId(name) {
  if (typeof name !== 'string' || name.length === 0) return false;
  if (name.includes('..') || name.includes('/') || name.includes('\\') || name.includes('\0')) {
    return false;
  }
  return SAFE_ID_RE.test(name);
}

function assertSafeId(name, label = 'id') {
  if (!isSafeId(name)) {
    throw new SchemaValidationError(`Invalid ${label}: ${JSON.stringify(name)}`);
  }
  return name;
}

export function getSwarmzPaths(repoRoot) {
  const root = path.resolve(repoRoot, SWARMZ_DIR);
  return {
    root,
    lock: path.join(root, 'writer.lock'),
    manifest: path.join(root, 'manifest.json'),
    tasks: path.join(root, 'tasks.json'),
    events: path.join(root, 'events.jsonl'),
    control: path.join(root, 'control.jsonl'),
    agentsDir: path.join(root, 'agents'),
    artifactsDir: path.join(root, 'artifacts'),
    worktreesDir: path.join(root, 'worktrees'),
    uiState: path.join(root, 'ui-state.json'),
    runsDir: path.join(root, 'runs'),
    daemonToken: path.join(root, 'daemon.token'),
  };
}

export function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomHex(bytes = 6) {
  return crypto.randomBytes(bytes).toString('hex');
}

export function createDefaultPolicy(overrides = {}) {
  const budgetOverrides = overrides.budget ?? {};
  const stallOverrides = overrides.stall ?? {};
  return {
    max_concurrency: Number.isInteger(overrides.max_concurrency) ? overrides.max_concurrency : 4,
    default_max_attempts: Number.isInteger(overrides.default_max_attempts)
      ? overrides.default_max_attempts
      : 2,
    require_hitl_for_merge:
      typeof overrides.require_hitl_for_merge === 'boolean'
        ? overrides.require_hitl_for_merge
        : true,
    allow_auto_worktree_cleanup:
      typeof overrides.allow_auto_worktree_cleanup === 'boolean'
        ? overrides.allow_auto_worktree_cleanup
        : false,
    budget: {
      max_total_tokens:
        typeof budgetOverrides.max_total_tokens === 'number'
          ? budgetOverrides.max_total_tokens
          : 500000,
      include_cache_read_tokens:
        typeof budgetOverrides.include_cache_read_tokens === 'boolean'
          ? budgetOverrides.include_cache_read_tokens
          : true,
      soft_warn_ratio:
        typeof budgetOverrides.soft_warn_ratio === 'number'
          ? budgetOverrides.soft_warn_ratio
          : 0.75,
      max_cost_usd:
        typeof budgetOverrides.max_cost_usd === 'number' ? budgetOverrides.max_cost_usd : 4.0,
      max_wall_seconds:
        typeof budgetOverrides.max_wall_seconds === 'number'
          ? budgetOverrides.max_wall_seconds
          : 1800,
    },
    stall: {
      warn_idle_seconds:
        typeof stallOverrides.warn_idle_seconds === 'number'
          ? stallOverrides.warn_idle_seconds
          : 120,
      nudge_idle_seconds:
        typeof stallOverrides.nudge_idle_seconds === 'number'
          ? stallOverrides.nudge_idle_seconds
          : 240,
      orphan_idle_seconds:
        typeof stallOverrides.orphan_idle_seconds === 'number'
          ? stallOverrides.orphan_idle_seconds
          : 480,
    },
  };
}

export async function atomicWriteJson(filePath, data) {
  const dir = path.dirname(filePath);
  const base = path.basename(filePath);
  await fs.promises.mkdir(dir, { recursive: true });
  const tmpPath = path.join(dir, `.${base}.tmp.${process.pid}.${randomHex(6)}`);
  const buf = Buffer.from(JSON.stringify(data, null, 2) + '\n', 'utf8');

  let handle;
  try {
    handle = await fs.promises.open(tmpPath, 'w', 0o600);
    await handle.writeFile(buf);
    await handle.sync();
    await handle.close();
    handle = null;

    let lastErr;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await fs.promises.rename(tmpPath, filePath);
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
        if (err?.code === 'EPERM' || err?.code === 'EBUSY') {
          await sleep(10 * (attempt + 1));
          continue;
        }
        throw err;
      }
    }
    if (lastErr) throw lastErr;

    // Best-effort directory fsync on POSIX
    try {
      const dirHandle = await fs.promises.open(dir, 'r');
      await dirHandle.sync();
      await dirHandle.close();
    } catch {
      // Directory fsync may fail on non-POSIX filesystems
    }
  } catch (err) {
    if (handle) {
      await handle.close().catch(() => {});
    }
    await fs.promises.unlink(tmpPath).catch(() => {});
    throw err;
  }
}

async function readJsonFileIfExists(filePath) {
  try {
    const raw = await fs.promises.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    if (err?.code === 'ENOENT') return null;
    throw err;
  }
}

async function tryReclaimStaleLock(lockPath, staleMs) {
  let stat;
  try {
    stat = await fs.promises.stat(lockPath);
  } catch {
    return false;
  }

  let parsed = null;
  let raw = '';
  try {
    raw = await fs.promises.readFile(lockPath, 'utf8');
    parsed = JSON.parse(raw);
  } catch {
    parsed = null;
  }

  const now = Date.now();
  let isStale = false;
  let expectedToken = null;

  if (!parsed || typeof parsed !== 'object' || typeof parsed.acquired_at !== 'number') {
    if (now - stat.mtimeMs >= staleMs) {
      isStale = true;
    }
  } else {
    expectedToken = parsed.token ?? null;
    const ageMs = now - parsed.acquired_at;
    const alive = isProcessAlive(parsed.pid);
    if (ageMs >= staleMs && (!alive || ageMs >= staleMs)) {
      isStale = true;
    }
  }

  if (!isStale) return false;

  // Re-verify token/contents before unlinking to avoid racing another recoverer
  try {
    const confirmRaw = await fs.promises.readFile(lockPath, 'utf8');
    if (expectedToken !== null) {
      const confirmParsed = JSON.parse(confirmRaw);
      if (confirmParsed?.token !== expectedToken) return false;
    } else if (confirmRaw !== raw) {
      return false;
    }
    await fs.promises.unlink(lockPath);
    return true;
  } catch {
    return false;
  }
}

export async function withWriterLock(repoRoot, fn, opts = {}) {
  const paths = getSwarmzPaths(repoRoot);
  const staleMs = typeof opts.staleMs === 'number' ? opts.staleMs : LOCK_STALE_MS;
  const timeoutMs = typeof opts.timeoutMs === 'number' ? opts.timeoutMs : DEFAULT_LOCK_TIMEOUT_MS;
  const retryBaseMs = typeof opts.retryMs === 'number' ? opts.retryMs : DEFAULT_LOCK_RETRY_MS;

  await fs.promises.mkdir(paths.root, { recursive: true });

  const token = crypto.randomUUID();
  const deadline = Date.now() + timeoutMs;
  let acquired = false;

  while (!acquired) {
    let handle;
    try {
      handle = await fs.promises.open(paths.lock, 'wx', 0o600);
      const payload = JSON.stringify({
        pid: process.pid,
        token,
        acquired_at: Date.now(),
      });
      await handle.writeFile(payload, 'utf8');
      await handle.sync();
      await handle.close();
      handle = null;
      acquired = true;
    } catch (err) {
      if (handle) {
        await handle.close().catch(() => {});
      }
      if (err?.code === 'EEXIST') {
        const reclaimed = await tryReclaimStaleLock(paths.lock, staleMs);
        if (reclaimed) continue;
        if (Date.now() >= deadline) {
          throw new LockTimeoutError(paths.lock, timeoutMs);
        }
        const jitter = Math.floor(Math.random() * 25);
        await sleep(Math.max(10, retryBaseMs + jitter));
        continue;
      }
      throw err;
    }
  }

  try {
    return await fn(paths);
  } finally {
    try {
      const currentRaw = await fs.promises.readFile(paths.lock, 'utf8');
      const current = JSON.parse(currentRaw);
      if (current?.token === token) {
        await fs.promises.unlink(paths.lock);
      }
    } catch {
      // Lock already removed or replaced
    }
  }
}

function validateEventInput(input) {
  if (!input || typeof input !== 'object') {
    throw new SchemaValidationError('Event input must be an object');
  }
  if (typeof input.type !== 'string' || input.type.trim().length === 0) {
    throw new SchemaValidationError('Event type must be a non-empty string');
  }
  if (typeof input.actor !== 'string' || input.actor.trim().length === 0) {
    throw new SchemaValidationError('Event actor must be a non-empty string');
  }
  const provenance = input.provenance ?? 'system';
  if (!PROVENANCE_TYPES.includes(provenance)) {
    throw new SchemaValidationError(`Invalid provenance: ${provenance}`);
  }
  const data = input.data ?? {};
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new SchemaValidationError('Event data must be a plain object');
  }
  const refs = input.refs ?? [];
  if (!Array.isArray(refs) || refs.some((r) => !Number.isInteger(r) || r <= 0)) {
    throw new SchemaValidationError('Event refs must be an array of positive integers');
  }
  const taskId = input.task_id ?? input.taskId ?? null;
  if (taskId !== null && typeof taskId !== 'string') {
    throw new SchemaValidationError('Event task_id must be a string or null');
  }
  return {
    type: input.type.trim(),
    actor: input.actor.trim(),
    task_id: taskId,
    refs: [...refs],
    provenance,
    data,
    ts: typeof input.ts === 'string' ? input.ts : new Date().toISOString(),
  };
}

function parseEventsBuffer(buffer, startByteOffset = 0) {
  const events = [];
  const parseWarnings = [];
  let lastSeq = 0;

  if (buffer.length === 0) {
    return { events, lastSeq, nextByteOffset: startByteOffset, parseWarnings };
  }

  let usableLength = buffer.length;
  if (buffer[buffer.length - 1] !== 0x0a) {
    const lastNewlineIdx = buffer.lastIndexOf(0x0a);
    const droppedBytes = lastNewlineIdx === -1 ? buffer.length : buffer.length - (lastNewlineIdx + 1);
    parseWarnings.push({
      code: 'TRUNCATED_TRAILING_LINE',
      byteOffset: startByteOffset + (lastNewlineIdx === -1 ? 0 : lastNewlineIdx + 1),
      droppedBytes,
    });
    usableLength = lastNewlineIdx === -1 ? 0 : lastNewlineIdx + 1;
  }

  const nextByteOffset = startByteOffset + usableLength;
  if (usableLength === 0) {
    return { events, lastSeq, nextByteOffset, parseWarnings };
  }

  const text = buffer.subarray(0, usableLength).toString('utf8');
  const lines = text.split('\n');
  // Last element after trailing \n is always empty
  if (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim().length === 0) continue;
    try {
      const parsed = JSON.parse(line);
      if (!parsed || typeof parsed !== 'object') {
        throw new Error('Line did not parse to an object');
      }
      if (Number.isInteger(parsed.seq) && parsed.seq > lastSeq) {
        lastSeq = parsed.seq;
      }
      events.push(parsed);
    } catch (err) {
      parseWarnings.push({
        code: 'MALFORMED_JSON_LINE',
        lineNumber: i + 1,
        message: err?.message ?? String(err),
      });
    }
  }

  return { events, lastSeq, nextByteOffset, parseWarnings };
}

async function inspectEventsFileForAppend(eventsPath) {
  let stat;
  try {
    stat = await fs.promises.stat(eventsPath);
  } catch (err) {
    if (err?.code === 'ENOENT') {
      return { lastSeq: 0, needsLeadingNewline: false };
    }
    throw err;
  }

  if (stat.size === 0) {
    return { lastSeq: 0, needsLeadingNewline: false };
  }

  const buf = await fs.promises.readFile(eventsPath);
  const needsLeadingNewline = buf[buf.length - 1] !== 0x0a;

  // Fast tail scan for last valid seq
  let lastSeq = 0;
  const end = needsLeadingNewline ? buf.lastIndexOf(0x0a) : buf.length - 1;
  if (end >= 0) {
    let cursor = end;
    while (cursor >= 0 && lastSeq === 0) {
      const lineStart = buf.lastIndexOf(0x0a, cursor - 1) + 1;
      const slice = buf.subarray(lineStart, cursor + 1).toString('utf8').trim();
      if (slice.length > 0) {
        try {
          const parsed = JSON.parse(slice);
          if (Number.isInteger(parsed?.seq) && parsed.seq > 0) {
            lastSeq = parsed.seq;
            break;
          }
        } catch {
          // Fall back to full scan below if tail is malformed
        }
      }
      cursor = lineStart - 2;
    }
  }

  if (lastSeq === 0) {
    const parsed = parseEventsBuffer(buf, 0);
    lastSeq = parsed.lastSeq;
  }

  return { lastSeq, needsLeadingNewline };
}

async function appendEventUnlocked(paths, eventInput) {
  const validated = validateEventInput(eventInput);
  await fs.promises.mkdir(paths.root, { recursive: true });
  const { lastSeq, needsLeadingNewline } = await inspectEventsFileForAppend(paths.events);
  const record = {
    seq: lastSeq + 1,
    ts: validated.ts,
    type: validated.type,
    actor: validated.actor,
    task_id: validated.task_id,
    refs: validated.refs,
    provenance: validated.provenance,
    data: validated.data,
  };
  const prefix = needsLeadingNewline ? '\n' : '';
  const line = `${prefix}${JSON.stringify(record)}\n`;

  let handle;
  try {
    handle = await fs.promises.open(paths.events, 'a', 0o600);
    await handle.writeFile(line, 'utf8');
    await handle.sync();
  } finally {
    if (handle) await handle.close();
  }
  return record;
}

export async function appendEvent(repoRoot, eventInput, opts = {}) {
  return withWriterLock(repoRoot, (paths) => appendEventUnlocked(paths, eventInput), opts);
}

function recordIdempotencyKey(manifest, key) {
  if (!key) return;
  const existing = Array.isArray(manifest.seen_idempotency_keys)
    ? manifest.seen_idempotency_keys
    : [];
  existing.push(key);
  if (existing.length > MAX_SEEN_IDEMPOTENCY_KEYS) {
    manifest.seen_idempotency_keys = existing.slice(existing.length - MAX_SEEN_IDEMPOTENCY_KEYS);
  } else {
    manifest.seen_idempotency_keys = existing;
  }
}

export async function initRun(
  repoRoot,
  {
    runId,
    title,
    topology = 'supervisor-fanout',
    adapter = 'portable-cli-worktree',
    baseBranch = 'main',
    baseCommit = 'HEAD',
    policy = {},
    tasks = [],
  } = {},
) {
  const safeRunId = runId
    ? assertSafeId(runId, 'runId')
    : `run_${new Date().toISOString().replace(/[-:T.]/g, '').slice(0, 14)}_${randomHex(3)}`;

  if (typeof title !== 'string' || title.trim().length === 0) {
    throw new SchemaValidationError('initRun requires a non-empty title');
  }

  return withWriterLock(repoRoot, async (paths) => {
    await fs.promises.mkdir(paths.agentsDir, { recursive: true });
    await fs.promises.mkdir(paths.artifactsDir, { recursive: true });
    await fs.promises.mkdir(paths.worktreesDir, { recursive: true });
    await fs.promises.mkdir(paths.runsDir, { recursive: true });

    const now = new Date().toISOString();
    const manifest = {
      schema_version: SCHEMA_VERSION,
      run_id: safeRunId,
      revision: 1,
      title: title.trim(),
      status: 'running',
      topology,
      adapter,
      repo_root: path.resolve(repoRoot),
      base_branch: baseBranch,
      base_commit: baseCommit,
      created_at: now,
      updated_at: now,
      policy: createDefaultPolicy(policy),
      usage_totals: {
        input_tokens: 0,
        output_tokens: 0,
        cache_read_tokens: 0,
        total_tokens: 0,
        cost_usd: null,
        telemetry_mode: 'steps_only',
      },
      seen_idempotency_keys: [],
    };

    const tasksDoc = {
      schema_version: SCHEMA_VERSION,
      run_id: safeRunId,
      revision: 1,
      updated_at: now,
      tasks: Array.isArray(tasks) ? tasks : [],
    };

    // Reset active log files for the new run
    await fs.promises.writeFile(paths.events, '', { encoding: 'utf8', mode: 0o600 });
    await fs.promises.writeFile(paths.control, '', { encoding: 'utf8', mode: 0o600 });

    const initialEvent = await appendEventUnlocked(paths, {
      type: 'run_started',
      actor: 'coordinator',
      task_id: null,
      refs: [],
      provenance: 'system',
      data: {
        run_id: safeRunId,
        topology,
        adapter,
        task_count: tasksDoc.tasks.length,
      },
    });

    // Always write tasks.json before manifest.json
    await atomicWriteJson(paths.tasks, tasksDoc);
    await atomicWriteJson(paths.manifest, manifest);

    return { manifest, tasks: tasksDoc, initialEvent };
  });
}

export async function mutateState(repoRoot, mutatorFn, opts = {}) {
  const { expectedRevision, idempotencyKey } = opts;
  return withWriterLock(
    repoRoot,
    async (paths) => {
      const manifest = await readJsonFileIfExists(paths.manifest);
      const tasks = await readJsonFileIfExists(paths.tasks);
      if (!manifest || !tasks) {
        throw new NotInitializedError(repoRoot);
      }

      if (idempotencyKey) {
        const seen = Array.isArray(manifest.seen_idempotency_keys)
          ? manifest.seen_idempotency_keys
          : [];
        if (seen.includes(idempotencyKey)) {
          return { manifest, tasks, events: [], result: null, deduplicated: true };
        }
      }

      const currentRev = manifest.revision ?? 0;
      if (expectedRevision !== undefined && expectedRevision !== null && currentRev !== expectedRevision) {
        throw new RevisionConflictError(expectedRevision, currentRev);
      }

      const outcome = await mutatorFn({ manifest, tasks, paths });
      const returnedEvents = Array.isArray(outcome?.events) ? outcome.events : [];
      const result = outcome && 'result' in outcome ? outcome.result : outcome;

      const nextRev = currentRev + 1;
      const now = new Date().toISOString();
      manifest.revision = nextRev;
      manifest.updated_at = now;
      tasks.revision = nextRev;
      tasks.updated_at = now;
      recordIdempotencyKey(manifest, idempotencyKey);

      const appendedEvents = [];
      for (const ev of returnedEvents) {
        const rec = await appendEventUnlocked(paths, ev);
        appendedEvents.push(rec);
      }

      // Write tasks.json before manifest.json so polling readers stay consistent
      await atomicWriteJson(paths.tasks, tasks);
      await atomicWriteJson(paths.manifest, manifest);

      return { manifest, tasks, events: appendedEvents, result, deduplicated: false };
    },
    opts,
  );
}

export function recomputeUsageTotals(manifest, agents = []) {
  let inputTokens = 0;
  let outputTokens = 0;
  let cacheReadTokens = 0;
  let costSum = 0;
  let hasTokens = false;
  let hasCost = false;
  let missingTelemetryCount = 0;

  for (const agent of agents) {
    const usage = agent?.usage;
    if (!usage || typeof usage !== 'object') {
      missingTelemetryCount += 1;
      continue;
    }
    const inp = Number.isFinite(usage.input_tokens) ? usage.input_tokens : 0;
    const out = Number.isFinite(usage.output_tokens) ? usage.output_tokens : 0;
    const cache = Number.isFinite(usage.cache_read_tokens) ? usage.cache_read_tokens : 0;
    const agentHasTokens =
      (usage.telemetry_mode && usage.telemetry_mode !== 'steps_only') ||
      inp > 0 ||
      out > 0 ||
      cache > 0;
    if (agentHasTokens) {
      hasTokens = true;
      inputTokens += inp;
      outputTokens += out;
      cacheReadTokens += cache;
    } else {
      missingTelemetryCount += 1;
    }
    if (typeof usage.cost_usd === 'number' && Number.isFinite(usage.cost_usd)) {
      hasCost = true;
      costSum += usage.cost_usd;
    }
  }

  let telemetryMode = 'steps_only';
  if (hasTokens && hasCost) {
    telemetryMode = 'tokens_and_cost';
  } else if (hasTokens) {
    telemetryMode = 'tokens_only';
  }

  const includeCache = manifest?.policy?.budget?.include_cache_read_tokens !== false;
  const totalTokens = inputTokens + outputTokens + (includeCache ? cacheReadTokens : 0);

  const totals = {
    input_tokens: inputTokens,
    output_tokens: outputTokens,
    cache_read_tokens: cacheReadTokens,
    total_tokens: totalTokens,
    cost_usd: hasCost ? Number(costSum.toFixed(6)) : null,
    telemetry_mode: telemetryMode,
  };
  if (hasTokens && missingTelemetryCount > 0) {
    totals.partial_telemetry = true;
  }

  if (manifest && typeof manifest === 'object') {
    manifest.usage_totals = totals;
  }
  return totals;
}

async function readAllAgents(agentsDir) {
  let entries;
  try {
    entries = await fs.promises.readdir(agentsDir);
  } catch (err) {
    if (err?.code === 'ENOENT') return [];
    throw err;
  }
  const agents = [];
  for (const entry of entries.sort()) {
    if (!entry.endsWith('.json') || entry.startsWith('.')) continue;
    try {
      const data = await readJsonFileIfExists(path.join(agentsDir, entry));
      if (data) agents.push(data);
    } catch {
      // Skip malformed agent snapshot
    }
  }
  return agents;
}

export async function upsertAgent(repoRoot, agentRecord, opts = {}) {
  if (!agentRecord || typeof agentRecord !== 'object') {
    throw new SchemaValidationError('Agent record must be an object');
  }
  const safeName = assertSafeId(agentRecord.name, 'agent name');

  return withWriterLock(
    repoRoot,
    async (paths) => {
      const manifest = await readJsonFileIfExists(paths.manifest);
      if (!manifest) {
        throw new NotInitializedError(repoRoot);
      }

      const agentPath = path.join(paths.agentsDir, `${safeName}.json`);
      const existing = (await readJsonFileIfExists(agentPath)) ?? {};
      const now = new Date().toISOString();
      const merged = {
        ...existing,
        ...agentRecord,
        schema_version: SCHEMA_VERSION,
        name: safeName,
        heartbeat_at: agentRecord.heartbeat_at ?? now,
      };
      if (agentRecord.usage && typeof agentRecord.usage === 'object') {
        merged.usage = { ...(existing.usage ?? {}), ...agentRecord.usage };
      }
      if (agentRecord.isolation && typeof agentRecord.isolation === 'object') {
        merged.isolation = { ...(existing.isolation ?? {}), ...agentRecord.isolation };
      }
      if (agentRecord.handle && typeof agentRecord.handle === 'object') {
        merged.handle = { ...(existing.handle ?? {}), ...agentRecord.handle };
      }

      await atomicWriteJson(agentPath, merged);

      if (agentRecord.usage) {
        const agents = await readAllAgents(paths.agentsDir);
        recomputeUsageTotals(manifest, agents);
        manifest.updated_at = now;
        await atomicWriteJson(paths.manifest, manifest);
      }

      return merged;
    },
    opts,
  );
}

export async function readControlLog(repoRoot) {
  const paths = getSwarmzPaths(repoRoot);
  const commands = [];
  const parseWarnings = [];

  let buf;
  try {
    buf = await fs.promises.readFile(paths.control);
  } catch (err) {
    if (err?.code === 'ENOENT') return { commands, parseWarnings };
    throw err;
  }

  const parsed = parseEventsBuffer(buf, 0);
  return { commands: parsed.events, parseWarnings: parsed.parseWarnings };
}

export async function appendControl(repoRoot, cmdInput, opts = {}) {
  if (!cmdInput || typeof cmdInput !== 'object') {
    throw new SchemaValidationError('Control command must be an object');
  }
  if (!CONTROL_ACTIONS.includes(cmdInput.action)) {
    throw new SchemaValidationError(`Invalid control action: ${JSON.stringify(cmdInput.action)}`);
  }
  const expectedRevision = cmdInput.expected_revision ?? opts.expectedRevision;
  const idempotencyKey = cmdInput.idempotency_key ?? opts.idempotencyKey;

  return withWriterLock(
    repoRoot,
    async (paths) => {
      const manifest = await readJsonFileIfExists(paths.manifest);
      if (!manifest) {
        throw new NotInitializedError(repoRoot);
      }

      // Check idempotency across control.jsonl and manifest rolling window
      if (idempotencyKey) {
        const seen = Array.isArray(manifest.seen_idempotency_keys)
          ? manifest.seen_idempotency_keys
          : [];
        if (seen.includes(idempotencyKey)) {
          return { cmd: null, event: null, deduplicated: true };
        }
        try {
          const rawControl = await fs.promises.readFile(paths.control);
          const { events: existingCmds } = parseEventsBuffer(rawControl, 0);
          const dup = existingCmds.find((c) => c.idempotency_key === idempotencyKey);
          if (dup) {
            return { cmd: dup, event: null, deduplicated: true };
          }
        } catch (err) {
          if (err?.code !== 'ENOENT') throw err;
        }
      }

      const currentRev = manifest.revision ?? 0;
      if (expectedRevision !== undefined && expectedRevision !== null && currentRev !== expectedRevision) {
        throw new RevisionConflictError(expectedRevision, currentRev);
      }

      const now = new Date().toISOString();
      const cmd = {
        cmd_id: cmdInput.cmd_id ?? `cmd_${randomHex(4)}`,
        ts: now,
        source: cmdInput.source ?? 'cli',
        actor: cmdInput.actor ?? 'human',
        action: cmdInput.action,
        target: cmdInput.target ?? {},
        payload: cmdInput.payload ?? {},
        expected_revision: expectedRevision ?? currentRev,
        idempotency_key: idempotencyKey ?? `key_${randomHex(6)}`,
      };

      const { needsLeadingNewline } = await (async () => {
        try {
          const buf = await fs.promises.readFile(paths.control);
          return { needsLeadingNewline: buf.length > 0 && buf[buf.length - 1] !== 0x0a };
        } catch (err) {
          if (err?.code === 'ENOENT') return { needsLeadingNewline: false };
          throw err;
        }
      })();

      await fs.promises.mkdir(paths.root, { recursive: true });
      let handle;
      try {
        handle = await fs.promises.open(paths.control, 'a', 0o600);
        await handle.writeFile(`${needsLeadingNewline ? '\n' : ''}${JSON.stringify(cmd)}\n`, 'utf8');
        await handle.sync();
      } finally {
        if (handle) await handle.close();
      }

      const event = await appendEventUnlocked(paths, {
        type: 'control_applied',
        actor: cmd.actor,
        task_id: cmd.target?.task_id ?? null,
        refs: [],
        provenance: 'system',
        data: {
          cmd_id: cmd.cmd_id,
          action: cmd.action,
          idempotency_key: cmd.idempotency_key,
          expected_revision: cmd.expected_revision,
          result: 'accepted',
        },
      });

      recordIdempotencyKey(manifest, idempotencyKey ?? cmd.idempotency_key);
      manifest.updated_at = now;
      await atomicWriteJson(paths.manifest, manifest);

      return { cmd, event, deduplicated: false };
    },
    opts,
  );
}

export async function writeArtifact(repoRoot, taskId, { completion, verifyLog } = {}) {
  const safeTaskId = assertSafeId(taskId, 'taskId');
  const paths = getSwarmzPaths(repoRoot);
  const taskDir = path.join(paths.artifactsDir, safeTaskId);
  await fs.promises.mkdir(taskDir, { recursive: true });

  const result = {};
  if (completion !== undefined) {
    const completionPath = path.join(taskDir, 'completion.json');
    await atomicWriteJson(completionPath, completion);
    result.completionPath = completionPath;
  }
  if (verifyLog !== undefined) {
    const verifyLogPath = path.join(taskDir, 'verify.log');
    const tmpPath = path.join(taskDir, `.verify.log.tmp.${process.pid}.${randomHex(6)}`);
    const handle = await fs.promises.open(tmpPath, 'w', 0o600);
    try {
      await handle.writeFile(typeof verifyLog === 'string' ? verifyLog : String(verifyLog), 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    await fs.promises.rename(tmpPath, verifyLogPath);
    result.verifyLogPath = verifyLogPath;
  }
  return result;
}

export async function writeUiState(repoRoot, uiState, opts = {}) {
  return withWriterLock(
    repoRoot,
    async (paths) => {
      const payload = {
        ...uiState,
        updated_at: new Date().toISOString(),
      };
      await atomicWriteJson(paths.uiState, payload);
      return payload;
    },
    opts,
  );
}

export async function readUiState(repoRoot) {
  const paths = getSwarmzPaths(repoRoot);
  try {
    return await readJsonFileIfExists(paths.uiState);
  } catch {
    return null;
  }
}

export async function readEvents(repoRoot, { since, beforeSeq, limit, byteOffset = 0 } = {}) {
  const paths = getSwarmzPaths(repoRoot);
  let stat;
  try {
    stat = await fs.promises.stat(paths.events);
  } catch (err) {
    if (err?.code === 'ENOENT') {
      return { events: [], lastSeq: 0, nextByteOffset: 0, parseWarnings: [] };
    }
    throw err;
  }

  const startOffset = byteOffset > stat.size ? 0 : Math.max(0, byteOffset);
  const readLength = stat.size - startOffset;
  let buffer = Buffer.alloc(0);

  if (readLength > 0) {
    const handle = await fs.promises.open(paths.events, 'r');
    try {
      buffer = Buffer.alloc(readLength);
      await handle.read(buffer, 0, readLength, startOffset);
    } finally {
      await handle.close();
    }
  }

  const { events: rawEvents, lastSeq, nextByteOffset, parseWarnings } = parseEventsBuffer(
    buffer,
    startOffset,
  );

  let filtered = rawEvents;
  if (typeof since === 'number' && Number.isFinite(since)) {
    filtered = filtered.filter((ev) => Number.isInteger(ev.seq) && ev.seq > since);
  }
  if (typeof beforeSeq === 'number' && Number.isFinite(beforeSeq)) {
    filtered = filtered.filter((ev) => Number.isInteger(ev.seq) && ev.seq < beforeSeq);
  }
  if (typeof limit === 'number' && Number.isInteger(limit) && limit >= 0) {
    filtered = filtered.slice(0, limit);
  }

  return { events: filtered, lastSeq, nextByteOffset, parseWarnings };
}

export async function readSnapshot(repoRoot) {
  const paths = getSwarmzPaths(repoRoot);
  const manifest = await readJsonFileIfExists(paths.manifest);
  const tasks = await readJsonFileIfExists(paths.tasks);
  if (!manifest || !tasks) {
    throw new NotInitializedError(repoRoot);
  }
  const agents = await readAllAgents(paths.agentsDir);
  const { lastSeq, parseWarnings } = await readEvents(repoRoot);
  const uiState = await readUiState(repoRoot);

  return { manifest, tasks, agents, lastSeq, parseWarnings, uiState };
}

async function moveIfExists(src, dest) {
  try {
    await fs.promises.access(src);
  } catch {
    return false;
  }
  await fs.promises.rename(src, dest);
  return true;
}

export async function archiveRun(repoRoot, { label } = {}) {
  return withWriterLock(repoRoot, async (paths) => {
    const manifest = await readJsonFileIfExists(paths.manifest);
    if (!manifest) {
      throw new NotInitializedError(repoRoot);
    }

    const runId = manifest.run_id;
    const suffix = label ? `_${String(label).replace(/[^a-zA-Z0-9._-]/g, '-')}` : '';
    const archiveName = `${runId}${suffix}`;
    const archivedPath = path.join(paths.runsDir, archiveName);
    await fs.promises.mkdir(archivedPath, { recursive: true });

    await moveIfExists(paths.manifest, path.join(archivedPath, 'manifest.json'));
    await moveIfExists(paths.tasks, path.join(archivedPath, 'tasks.json'));
    await moveIfExists(paths.events, path.join(archivedPath, 'events.jsonl'));
    await moveIfExists(paths.control, path.join(archivedPath, 'control.jsonl'));
    await moveIfExists(paths.uiState, path.join(archivedPath, 'ui-state.json'));
    await moveIfExists(paths.agentsDir, path.join(archivedPath, 'agents'));
    await moveIfExists(paths.artifactsDir, path.join(archivedPath, 'artifacts'));

    // Recreate empty dirs; intentionally preserve worktrees/ when allow_auto_worktree_cleanup is false
    await fs.promises.mkdir(paths.agentsDir, { recursive: true });
    await fs.promises.mkdir(paths.artifactsDir, { recursive: true });

    return {
      archivedPath,
      runId,
      worktreesPreserved: manifest?.policy?.allow_auto_worktree_cleanup !== true,
    };
  });
}
