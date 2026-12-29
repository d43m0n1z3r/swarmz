import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile as execFileCb, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import {
  appendControl,
  appendEvent,
  archiveRun,
  atomicWriteJson,
  getSwarmzPaths,
  initRun,
  LockTimeoutError,
  mutateState,
  readEvents,
  readSnapshot,
  recomputeUsageTotals,
  RevisionConflictError,
  upsertAgent,
  withWriterLock,
} from '../scripts/lib/state-store.mjs';

const execFile = promisify(execFileCb);
const CLI_PATH = path.resolve('scripts/swarmz.mjs');

function makeTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'swarmz-p1-store-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

async function initTempGitRepo(t) {
  const dir = makeTempDir(t);
  await execFile('git', ['init', '-b', 'main'], { cwd: dir });
  await execFile('git', ['config', 'user.email', 'test@example.com'], { cwd: dir });
  await execFile('git', ['config', 'user.name', 'Test'], { cwd: dir });
  await execFile('git', ['commit', '--allow-empty', '-m', 'init'], { cwd: dir });
  return dir;
}

function runCli(args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI_PATH, ...args], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d.toString()));
    child.stderr.on('data', (d) => (stderr += d.toString()));
    child.once('close', (code) => resolve({ code, stdout, stderr }));
  });
}

test('initRun creates canonical .swarmz layout and matching revision', async (t) => {
  const dir = makeTempDir(t);
  const { manifest, tasks, initialEvent } = await initRun(dir, {
    title: 'Auth refactor',
    topology: 'supervisor-fanout',
  });

  const paths = getSwarmzPaths(dir);
  assert.ok(fs.existsSync(paths.manifest));
  assert.ok(fs.existsSync(paths.tasks));
  assert.ok(fs.existsSync(paths.events));
  assert.ok(fs.existsSync(paths.control));
  assert.ok(fs.existsSync(paths.agentsDir));
  assert.ok(fs.existsSync(paths.artifactsDir));
  assert.ok(fs.existsSync(paths.worktreesDir));
  assert.equal(manifest.revision, 1);
  assert.equal(tasks.revision, 1);
  assert.equal(initialEvent.seq, 1);
  assert.equal(initialEvent.type, 'run_started');
});

test('atomicWriteJson writes valid JSON and leaves no tmp files', async (t) => {
  const dir = makeTempDir(t);
  const file = path.join(dir, 'sample.json');
  await atomicWriteJson(file, { hello: 'world', count: 42 });

  const content = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(content, { hello: 'world', count: 42 });
  const entries = fs.readdirSync(dir);
  assert.deepEqual(entries, ['sample.json']);
});

test('withWriterLock recovers stale lock after 5s threshold', async (t) => {
  const dir = makeTempDir(t);
  const paths = getSwarmzPaths(dir);
  fs.mkdirSync(paths.root, { recursive: true });
  fs.writeFileSync(
    paths.lock,
    JSON.stringify({ pid: 999999, token: 'stale-token', acquired_at: Date.now() - 6000 }),
  );

  const result = await withWriterLock(dir, async () => 'acquired', { staleMs: 5000, timeoutMs: 1000 });
  assert.equal(result, 'acquired');
  assert.equal(fs.existsSync(paths.lock), false);
});

test('withWriterLock never steals active fresh lock and times out cleanly', async (t) => {
  const dir = makeTempDir(t);
  const paths = getSwarmzPaths(dir);
  fs.mkdirSync(paths.root, { recursive: true });
  fs.writeFileSync(
    paths.lock,
    JSON.stringify({ pid: process.pid, token: 'live-token', acquired_at: Date.now() }),
  );

  await assert.rejects(
    withWriterLock(dir, async () => 'nope', { staleMs: 5000, timeoutMs: 120 }),
    (err) => err instanceof LockTimeoutError && err.code === 'LOCK_TIMEOUT',
  );
  // Lock must still belong to live holder
  const lockData = JSON.parse(fs.readFileSync(paths.lock, 'utf8'));
  assert.equal(lockData.token, 'live-token');
});

test('readEvents recovers from torn trailing line and next appendEvent isolates new line', async (t) => {
  const dir = makeTempDir(t);
  await initRun(dir, { title: 'Recovery test' });
  await appendEvent(dir, { type: 'tool_step', actor: 'w1', data: { ok: true } });

  const paths = getSwarmzPaths(dir);
  fs.appendFileSync(paths.events, '{"seq":3,"ts":"2026-12-30T00:00:00Z","type":"half_writ');

  const res = await readEvents(dir);
  assert.equal(res.events.length, 2);
  assert.equal(res.lastSeq, 2);
  assert.equal(res.parseWarnings.length, 1);
  assert.equal(res.parseWarnings[0].code, 'TRUNCATED_TRAILING_LINE');

  const appended = await appendEvent(dir, { type: 'tool_step', actor: 'w2', data: { recovered: true } });
  assert.equal(appended.seq, 3);

  const after = await readEvents(dir);
  assert.ok(after.events.some((e) => e.seq === 3 && e.actor === 'w2' && e.data.recovered === true));
});

test('mutateState enforces expected_revision CAS with RevisionConflictError', async (t) => {
  const dir = makeTempDir(t);
  await initRun(dir, { title: 'CAS test' });

  await assert.rejects(
    mutateState(dir, () => ({ events: [] }), { expectedRevision: 99 }),
    (err) =>
      err instanceof RevisionConflictError &&
      err.expectedRevision === 99 &&
      err.currentRevision === 1,
  );

  const snap = await readSnapshot(dir);
  assert.equal(snap.manifest.revision, 1);
});

test('appendControl deduplicates idempotency_key and records control_applied event', async (t) => {
  const dir = makeTempDir(t);
  await initRun(dir, { title: 'Control dedup test' });

  const first = await appendControl(dir, {
    action: 'pause',
    target: { task_id: 't1' },
    expected_revision: 1,
    idempotency_key: 'idem-001',
  });
  assert.equal(first.deduplicated, false);
  assert.equal(first.event.type, 'control_applied');

  const second = await appendControl(dir, {
    action: 'pause',
    target: { task_id: 't1' },
    expected_revision: 1,
    idempotency_key: 'idem-001',
  });
  assert.equal(second.deduplicated, true);

  const { events } = await readEvents(dir);
  assert.equal(events.filter((e) => e.type === 'control_applied').length, 1);
});

test('recomputeUsageTotals includes cache_read_tokens and falls back to steps_only', () => {
  const manifestSteps = { policy: { budget: { include_cache_read_tokens: true } } };
  const stepsTotals = recomputeUsageTotals(manifestSteps, [{ name: 'a', usage: { steps: 5 } }]);
  assert.equal(stepsTotals.telemetry_mode, 'steps_only');
  assert.equal(stepsTotals.total_tokens, 0);

  const manifestTokens = { policy: { budget: { include_cache_read_tokens: true } } };
  const totals = recomputeUsageTotals(manifestTokens, [
    {
      name: 'w1',
      usage: { input_tokens: 100, output_tokens: 50, cache_read_tokens: 200, cost_usd: 0.12 },
    },
    {
      name: 'w2',
      usage: { input_tokens: 40, output_tokens: 10, cache_read_tokens: 100, cost_usd: null },
    },
  ]);
  assert.equal(totals.telemetry_mode, 'tokens_and_cost');
  assert.equal(totals.input_tokens, 140);
  assert.equal(totals.output_tokens, 60);
  assert.equal(totals.cache_read_tokens, 300);
  assert.equal(totals.total_tokens, 500);
  assert.equal(totals.cost_usd, 0.12);
});

test('archiveRun preserves dirty worktrees when allow_auto_worktree_cleanup is false', async (t) => {
  const dir = makeTempDir(t);
  await initRun(dir, { title: 'Archive test' });
  const paths = getSwarmzPaths(dir);
  const wtDir = path.join(paths.worktreesDir, 't1');
  fs.mkdirSync(wtDir, { recursive: true });
  fs.writeFileSync(path.join(wtDir, 'dirty.txt'), 'keep me');

  const res = await archiveRun(dir, { label: 'done' });
  assert.equal(res.worktreesPreserved, true);
  assert.ok(fs.existsSync(path.join(res.archivedPath, 'manifest.json')));
  assert.ok(fs.existsSync(path.join(wtDir, 'dirty.txt')));
});

test('upsertAgent updates manifest.usage_totals atomically', async (t) => {
  const dir = makeTempDir(t);
  await initRun(dir, { title: 'Agent usage test' });
  await upsertAgent(dir, {
    name: 'worker-1',
    role: 'worker',
    status: 'running',
    usage: { input_tokens: 1000, output_tokens: 200, cache_read_tokens: 500, cost_usd: null },
  });
  const snap = await readSnapshot(dir);
  assert.equal(snap.manifest.usage_totals.total_tokens, 1700);
  assert.equal(snap.manifest.usage_totals.telemetry_mode, 'tokens_only');
});

test('20-process concurrent claim and emit stress test produces monotonic seq and zero corruption', async (t) => {
  const dir = await initTempGitRepo(t);
  await initRun(dir, {
    title: 'Stress test',
    topology: 'claim-pool',
    baseBranch: 'main',
    baseCommit: 'HEAD',
    tasks: [
      {
        id: 'contested-task',
        title: 'Only one worker may claim me',
        wave: 1,
        status: 'ready',
        owner: null,
        depends_on: [],
        leases: ['src/shared.ts'],
        isolation: { mode: 'inherit', branch: null, worktree_path: null },
        attempts: 0,
        max_attempts: 2,
        verification: null,
        hitl_gate: null,
        artifact_path: null,
        last_seq: null,
        updated_at: new Date().toISOString(),
      },
    ],
  });

  // 20 concurrent claim processes racing for 1 task
  const claimPromises = Array.from({ length: 20 }, (_, i) =>
    runCli(['--repo', dir, '--json', 'claim', '--task', 'contested-task', '--agent', `racer-${i}`]),
  );
  // 20 concurrent emit processes writing distinct markers
  const emitPromises = Array.from({ length: 20 }, (_, i) =>
    runCli([
      '--repo',
      dir,
      '--json',
      'emit',
      '--type',
      'tool_step',
      '--actor',
      `emitter-${i}`,
      '--data',
      JSON.stringify({ marker: `m-${i}` }),
    ]),
  );

  const [claimResults, emitResults] = await Promise.all([
    Promise.all(claimPromises),
    Promise.all(emitPromises),
  ]);

  const claimWinners = claimResults.filter((r) => r.code === 0);
  const claimConflicts = claimResults.filter((r) => r.code === 3);
  assert.equal(claimWinners.length, 1, `expected exactly 1 claim winner, got ${claimWinners.length}`);
  assert.equal(claimConflicts.length, 19, `expected 19 conflicts (exit 3), got ${claimConflicts.length}`);

  const emitFailures = emitResults.filter((r) => r.code !== 0);
  assert.equal(emitFailures.length, 0, `expected 0 emit failures, got ${emitFailures.length}: ${JSON.stringify(emitFailures)}`);

  // Verify JSON integrity and contiguous monotonic seq (1..N)
  const snap = await readSnapshot(dir);
  assert.equal(snap.manifest.revision, snap.tasks.revision);
  assert.equal(snap.parseWarnings.length, 0);

  const { events, parseWarnings } = await readEvents(dir);
  assert.equal(parseWarnings.length, 0);
  // 1 run_started + 1 task_claimed + 20 tool_step emits = 22 events
  assert.equal(events.length, 22);
  for (let i = 0; i < events.length; i++) {
    assert.equal(events[i].seq, i + 1, `expected contiguous seq ${i + 1}, got ${events[i].seq}`);
  }
  const markers = new Set(
    events.filter((e) => e.type === 'tool_step').map((e) => e.data?.marker),
  );
  assert.equal(markers.size, 20);
});
