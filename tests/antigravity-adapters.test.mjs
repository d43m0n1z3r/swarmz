import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile as execFileCb } from 'node:child_process';
import { promisify } from 'node:util';
import {
  buildSwarmAddPayload,
  detectQuotaAndPlanModelSwitch,
  ingestBoardPost,
  mapIsolationToWorkspace,
  normalizeMemberName,
  syncRosterStatus,
  translateControlToSwarmAction,
} from '../scripts/lib/adapters/antigravity-swarm.mjs';
import {
  buildSubagentDispatch,
  computeExternalBudgetEnvelope,
  generateSafeWorkflowScript,
  ingestWorkflowResults,
  LeaseOverlapError,
  verifyPreservedPatchArtifacts,
} from '../scripts/lib/adapters/antigravity-workflow.mjs';

const execFile = promisify(execFileCb);

function makeTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'swarmz-p4-adapters-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// --- P4-F04: Native Swarm Adapter ---

test('antigravity-swarm: normalizeMemberName enforces rules and reserved names', () => {
  assert.equal(normalizeMemberName('Worker JWT!'), 'worker-jwt');
  assert.equal(normalizeMemberName('all'), 'w-all');
  assert.equal(normalizeMemberName('coordinator'), 'w-coordinator');
  assert.equal(normalizeMemberName('coordinator-1'), 'w-coordinator-1');
  assert.ok(normalizeMemberName('a'.repeat(40)).length <= 24);
  assert.throws(() => normalizeMemberName('!!!'));
});

test('antigravity-swarm: mapIsolationToWorkspace routes readers vs writers', () => {
  assert.equal(mapIsolationToWorkspace('branch', 'verifier'), 'inherit');
  assert.equal(mapIsolationToWorkspace('worktree', 'researcher'), 'inherit');
  assert.equal(mapIsolationToWorkspace('branch', 'worker'), 'branch');
  assert.equal(mapIsolationToWorkspace('share', 'worker'), 'share');
});

test('antigravity-swarm: ingestBoardPost deduplicates native_seq and keeps agent provenance', async () => {
  const recorded = [];
  const store = { appendEvent: async (ev) => recorded.push(ev) };

  const first = await ingestBoardPost(
    store,
    { seq: 5, agent: 'worker-1', text: '[done] Fixed #2 @verifier' },
    { taskId: 't1', existingEvents: [] },
  );
  assert.equal(first.deduplicated, false);
  assert.equal(first.claimsDone, true);
  assert.equal(recorded[0].provenance, 'agent');
  assert.equal(recorded[0].type, 'board_post');

  const dup = await ingestBoardPost(
    store,
    { seq: 5, agent: 'worker-1', text: '[done] Fixed #2 @verifier' },
    { taskId: 't1', existingEvents: recorded },
  );
  assert.equal(dup.deduplicated, true);
  assert.equal(recorded.length, 1);
});

test('antigravity-swarm: translateControlToSwarmAction covers all 10 actions and flags kill land-check', () => {
  const agentRec = {
    name: 'worker-1',
    current_task_id: 't1',
    isolation: { mode: 'branch', dirty_files: { added: 1, modified: 0, deleted: 0 } },
  };
  for (const action of [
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
  ]) {
    const res = translateControlToSwarmAction(
      { action, target: { agent: 'worker-1', task_id: 't1' }, payload: { instruction: 'do x' } },
      agentRec,
    );
    assert.ok(res.action, action);
    if (action === 'kill') {
      assert.equal(res.requireLandCheck, true);
      assert.equal(res.warnDirtyWorktree, true);
    }
  }
});

test('antigravity-swarm: detectQuotaAndPlanModelSwitch returns model switch action not kill', () => {
  const res = detectQuotaAndPlanModelSwitch(
    'HTTP 429 quota exceeded',
    { name: 'worker-1', model: 'flash' },
    ['flash', 'pro'],
  );
  assert.equal(res.matched, true);
  assert.equal(res.action.action, 'model');
  assert.equal(res.action.model, 'pro');
});

test('antigravity-swarm: syncRosterStatus maps waiting member with open hitl_gate to waiting_on_human', async () => {
  const saved = [];
  const store = { upsertAgent: async (r) => saved.push(r) };
  await syncRosterStatus(
    store,
    [{ name: 'w1', state: 'waiting', task_id: 't1' }],
    { tasks: [{ id: 't1', status: 'hitl_gate' }] },
  );
  assert.equal(saved[0].status, 'waiting_on_human');
  const addPayload = buildSwarmAddPayload({ id: 't1', title: 'Test', leases: ['src/a.ts'] }, '');
  assert.equal(addPayload.action, 'add');
});

// --- P4-F05: Safe run_workflow & Subagent Adapters ---

test('antigravity-workflow: generateSafeWorkflowScript emits valid Python with BudgetExceeded re-raise', async (t) => {
  const py = generateSafeWorkflowScript(
    [
      { id: 't1', title: 'Slice 1', wave: 1, leases: ['src/a.ts'], isolation: { mode: 'branch' } },
      { id: 't2', title: 'Slice 2', wave: 1, leases: ['src/b.ts'], isolation: { mode: 'branch' } },
    ],
    { max_concurrency: 2, budget: { max_total_tokens: 100000, max_wall_seconds: 600 } },
    { runId: 'r1', baseCommit: 'abc123', model: 'flash' },
  );

  assert.ok(py.includes('with_budget('));
  assert.ok(py.includes('max_tokens='));
  assert.ok(py.includes('max_agents='));
  assert.ok(py.includes('max_seconds='));
  const budgetExIdx = py.indexOf('except BudgetExceeded:');
  const genericExIdx = py.indexOf('except Exception as exc:');
  assert.ok(budgetExIdx > 0 && budgetExIdx < genericExIdx, 'BudgetExceeded must precede except Exception');
  assert.equal(/except\s+BaseException|except\s+asyncio\.CancelledError/.test(py), false);

  const dir = makeTempDir(t);
  const pyFile = path.join(dir, 'workflow.py');
  fs.writeFileSync(pyFile, py);
  try {
    await execFile('python3', ['-m', 'py_compile', pyFile]);
  } catch (err) {
    if (err?.code === 'ENOENT') {
      t.skip('python3 not installed');
      return;
    }
    throw err;
  }
});

test('antigravity-workflow: ingestWorkflowResults preserves healthy sibling patch and isolates blocked_upstream', async (t) => {
  const artifactsDir = makeTempDir(t);
  const events = [];
  const store = { appendEvent: async (ev) => events.push(ev) };

  const res = await ingestWorkflowResults(
    store,
    [
      {
        task_id: 't1',
        status: 'ok',
        patch_text: 'diff --git a/a.ts b/a.ts\n+ok\n',
        branch_ref: 'swarmz/r1/t1',
        changed_files: ['a.ts'],
        tokens: { input_tokens: 100, output_tokens: 50, cache_read_tokens: 200, total_tokens: 350 },
      },
      {
        task_id: 't2',
        status: 'error',
        error: 'timed out',
        tokens: { input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, total_tokens: 0 },
      },
    ],
    {
      artifactsDir,
      tasks: [
        { id: 't1', status: 'running', depends_on: [], attempts: 0, max_attempts: 2 },
        { id: 't2', status: 'running', depends_on: [], attempts: 1, max_attempts: 2 },
        { id: 't3', status: 'pending', depends_on: ['t2'], attempts: 0, max_attempts: 2 },
      ],
    },
  );

  assert.equal(res.preservedPatches.length, 1);
  assert.ok(fs.existsSync(res.preservedPatches[0].patch_path));
  assert.deepEqual(res.blockedIds, ['t3']);
  assert.equal(res.tasks.find((x) => x.id === 't2').attempts, 2);
  assert.equal(res.tasks.find((x) => x.id === 't2').status, 'hitl_gate');
  assert.ok(events.some((e) => e.type === 'usage_snapshot' && e.data.cache_read_tokens === 200));

  const env = computeExternalBudgetEnvelope(
    { budget: { max_total_tokens: 1000, max_wall_seconds: 600 } },
    { spent_input_tokens: 100, spent_output_tokens: 50, spent_cache_read_tokens: 200, attempts: 1, max_attempts: 2 },
  );
  assert.equal(env.remainingTokens, 650);
  assert.equal(env.allowRetry, true);

  const missingPatchWarnings = await verifyPreservedPatchArtifacts(artifactsDir, [
    { task_id: 't9', status: 'ok', changed_files: ['lost.ts'], branch_ref: null, patch_path: null },
  ]);
  assert.equal(missingPatchWarnings.length, 1);
  assert.equal(missingPatchWarnings[0].code, 'patch_lost_warning');
});

test('antigravity-subagent: buildSubagentDispatch rejects overlapping inherit leases', () => {
  assert.throws(
    () =>
      buildSubagentDispatch(
        { id: 't2', title: 'Write jwt', leases: ['src/auth/jwt.ts'], isolation: { mode: 'inherit' } },
        [{ id: 't1', leases: ['src/auth/**'], isolation: { mode: 'inherit' } }],
      ),
    LeaseOverlapError,
  );

  const ok = buildSubagentDispatch(
    { id: 't2', title: 'Write billing', leases: ['src/billing/x.ts'], isolation: { mode: 'inherit' } },
    [{ id: 't1', leases: ['src/auth/**'], isolation: { mode: 'inherit' } }],
  );
  assert.equal(ok.task_id, 't2');
});
