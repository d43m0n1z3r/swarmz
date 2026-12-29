import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyOrphanAction,
  classifyIdleAgent,
  computeUsageTotals,
  detectDeadlock,
  detectQuotaError,
  evaluateBudget,
  evaluateRepairDecision,
  evaluateStalls,
  reconcileOrphansOnReconnect,
  resolveRoleRoute,
} from '../scripts/lib/guardrails.mjs';

const BASE_NOW = Date.parse('2026-12-30T02:00:00Z');
const isoAgo = (secs) => new Date(BASE_NOW - secs * 1000).toISOString();

// ---------------------------------------------------------------------------
// P3-F04: Stall, Deadlock & Orphan Recovery Monitor
// ---------------------------------------------------------------------------

test('stall: classifies <120s active, 120-239s slow, 240s single nudge, 480s orphan', () => {
  const task = { id: 't1', status: 'running', hitl_gate: null };
  const mkAgent = (secs) => ({
    name: 'w1',
    role: 'worker',
    status: 'running',
    current_task_id: 't1',
    heartbeat_at: isoAgo(secs),
    handle: { pid: 12345 },
  });

  assert.equal(classifyIdleAgent(mkAgent(60), task, { nowMs: BASE_NOW }).classification, 'active');
  assert.equal(classifyIdleAgent(mkAgent(150), task, { nowMs: BASE_NOW }).classification, 'slow');

  const nudged = classifyIdleAgent(mkAgent(250), task, { nowMs: BASE_NOW, nudgeCount: 0 });
  assert.equal(nudged.classification, 'nudge_due');
  assert.equal(nudged.nudge_count, 1);

  const afterNudge = classifyIdleAgent(mkAgent(300), task, { nowMs: BASE_NOW, nudgeCount: 1 });
  assert.equal(afterNudge.classification, 'slow');

  const orphan = classifyIdleAgent(mkAgent(500), task, {
    nowMs: BASE_NOW,
    nudgeCount: 1,
    liveness: () => ({ checked: true, alive: false, reason: 'PID 12345 not alive' }),
  });
  assert.equal(orphan.classification, 'orphaned');
  assert.ok(orphan.recommended_actions.includes('requeue_orphan'));
});

test('stall: caps nudges at max_nudges_per_episode (2) then escalates to HITL', () => {
  const task = { id: 't1', status: 'running', hitl_gate: null };
  const agent = {
    name: 'w1',
    role: 'worker',
    status: 'running',
    current_task_id: 't1',
    heartbeat_at: isoAgo(500),
    handle: { pid: 999 },
  };
  const alive = () => ({ checked: true, alive: true });

  const nudge2 = classifyIdleAgent(agent, task, { nowMs: BASE_NOW, nudgeCount: 1, liveness: alive });
  assert.equal(nudge2.classification, 'nudge_due');
  assert.equal(nudge2.nudge_count, 2);

  const escalate = classifyIdleAgent(agent, task, { nowMs: BASE_NOW, nudgeCount: 2, liveness: alive });
  assert.equal(escalate.classification, 'escalate_hitl');
});

test('stall: never alerts tasks parked on waiting_on_human / hitl_gate / paused', () => {
  const agent = {
    name: 'w1',
    role: 'worker',
    status: 'running',
    current_task_id: 't1',
    heartbeat_at: isoAgo(9999),
  };
  assert.equal(
    classifyIdleAgent(agent, { id: 't1', status: 'hitl_gate' }, { nowMs: BASE_NOW }).classification,
    'waiting_on_human',
  );
  assert.equal(
    classifyIdleAgent(agent, { id: 't1', status: 'paused' }, { nowMs: BASE_NOW }).classification,
    'waiting_on_human',
  );
});

test('stall: goes dormant when no tasks are claimed or running', () => {
  const res = evaluateStalls(
    {
      manifest: { policy: {} },
      tasks: [{ id: 't1', status: 'done' }],
      agents: [{ name: 'w1', role: 'worker', status: 'done', current_task_id: 't1' }],
    },
    { nowMs: BASE_NOW },
  );
  assert.equal(res.dormant, true);
  assert.equal(res.eventsToEmit.length, 0);
});

test('stall: resets episode state cleanly when worker heartbeat resumes', () => {
  const prevState = new Map([['w1', { nudges: 2, escalated: true }]]);
  const res = evaluateStalls(
    {
      manifest: { policy: {} },
      tasks: [{ id: 't1', status: 'running' }],
      agents: [
        { name: 'w1', role: 'worker', status: 'running', current_task_id: 't1', heartbeat_at: isoAgo(5) },
      ],
    },
    { nowMs: BASE_NOW, episodeState: prevState },
  );
  assert.equal(res.nextEpisodeState.has('w1'), false);
});

test('deadlock: flags parked agents with unfinished non-HITL DAG nodes', () => {
  const dead = detectDeadlock(
    [{ id: 't1', status: 'ready' }],
    [{ name: 'w1', role: 'worker', status: 'idle' }],
  );
  assert.equal(dead.deadlocked, true);

  const notDead = detectDeadlock(
    [
      { id: 't1', status: 'hitl_gate' },
      { id: 't2', status: 'pending' },
    ],
    [{ name: 'w1', role: 'worker', status: 'idle' }],
  );
  assert.equal(notDead.deadlocked, false);
});

test('orphan: reconcileOrphansOnReconnect detects dead PID immediately and preserves worktree on requeue', async () => {
  const recon = reconcileOrphansOnReconnect(
    {
      tasks: [{ id: 't1', status: 'running' }],
      agents: [
        {
          name: 'w1',
          role: 'worker',
          status: 'running',
          current_task_id: 't1',
          heartbeat_at: isoAgo(10),
          handle: { pid: 55555 },
        },
      ],
    },
    { nowMs: BASE_NOW, liveness: () => ({ checked: true, alive: false, reason: 'PID 55555 not alive' }) },
  );
  assert.equal(recon.orphans.length, 1);
  assert.equal(recon.eventsToEmit[0].data.state, 'orphaned');

  const applied = await applyOrphanAction({
    action: 'requeue_orphan',
    agent: { name: 'w1' },
    task: { id: 't1', status: 'orphaned', owner: 'w1' },
  });
  assert.equal(applied.taskPatch.status, 'ready');
  assert.equal(applied.taskPatch.owner, null);
  assert.equal(applied.preserveWorktree, true);
});

// ---------------------------------------------------------------------------
// P3-F05: Budget Circuit Breaker, Quota Routing & Bounded Repair Loop
// ---------------------------------------------------------------------------

test('budget: counts cache_read_tokens in total and triggers hard pause at 100%', () => {
  const manifest = {
    created_at: isoAgo(60),
    policy: { budget: { max_total_tokens: 500000, include_cache_read_tokens: true } },
  };
  const agents = [
    { name: 'w1', usage: { input_tokens: 1000, output_tokens: 500, cache_read_tokens: 499000 } },
  ];
  const evalRes = evaluateBudget(manifest, agents, { nowMs: BASE_NOW });
  assert.equal(evalRes.status, 'hard_pause');
  assert.equal(evalRes.totals.total_tokens, 500500);
  assert.equal(evalRes.should_pause_dispatches, true);
  assert.equal(evalRes.preserve_worktrees, true);
  assert.equal(evalRes.eventsToEmit[0].data.gate_type, 'budget_exceeded');
});

test('budget: emits soft warning once at 75% and pauses dispatches while preserving worktrees at 100%', () => {
  const manifest = {
    created_at: isoAgo(60),
    policy: { budget: { max_total_tokens: 1000, soft_warn_ratio: 0.75 } },
  };
  const agents = [{ name: 'w1', usage: { input_tokens: 780, output_tokens: 0, cache_read_tokens: 0 } }];

  const first = evaluateBudget(manifest, agents, { nowMs: BASE_NOW, alreadyWarned: false });
  assert.equal(first.status, 'soft_warn');
  assert.equal(first.eventsToEmit.length, 1);
  assert.equal(first.eventsToEmit[0].type, 'budget_warning');

  const second = evaluateBudget(manifest, agents, { nowMs: BASE_NOW, alreadyWarned: true });
  assert.equal(second.status, 'soft_warn');
  assert.equal(second.eventsToEmit.length, 0);
});

test('budget: enforces max_cost_usd and max_wall_seconds independently', () => {
  const costRes = evaluateBudget(
    { created_at: isoAgo(10), policy: { budget: { max_cost_usd: 1.0, max_total_tokens: 9999999 } } },
    [{ name: 'w1', usage: { input_tokens: 10, output_tokens: 10, cost_usd: 1.25 } }],
    { nowMs: BASE_NOW },
  );
  assert.equal(costRes.status, 'hard_pause');
  assert.ok(costRes.breached.includes('cost'));

  const wallRes = evaluateBudget(
    { created_at: isoAgo(2000), policy: { budget: { max_wall_seconds: 1800 } } },
    [],
    { nowMs: BASE_NOW },
  );
  assert.equal(wallRes.status, 'hard_pause');
  assert.ok(wallRes.breached.includes('wall'));
});

test('budget: degrades cleanly to steps_only mode and enforces max_steps without NaN', () => {
  const totals = computeUsageTotals([{ name: 'w1', usage: { steps: 12 } }], {}, isoAgo(10), BASE_NOW);
  assert.equal(totals.telemetry_mode, 'steps_only');
  assert.equal(totals.ratios.tokens, null);
  assert.ok(Number.isFinite(totals.ratios.max));

  const res = evaluateBudget(
    { created_at: isoAgo(10), policy: { budget: { max_steps: 10 } } },
    [{ name: 'w1', usage: { steps: 12 } }],
    { nowMs: BASE_NOW },
  );
  assert.equal(res.status, 'hard_pause');
  assert.ok(res.breached.includes('steps'));
});

test('quota: matches HTTP 429, rate_limit, RESOURCE_EXHAUSTED and suggests fallback role route', () => {
  for (const msg of ['HTTP 429', 'rate_limit reached', 'RESOURCE_EXHAUSTED', 'insufficient_quota']) {
    const q = detectQuotaError(msg);
    assert.equal(q.matched, true, msg);
    assert.ok(q.recommendation);
  }
  assert.equal(detectQuotaError('TypeError: undefined is not a function').matched, false);
});

test('routing: assigns strong tier to coordinator/verifier and fast tier to worker', () => {
  assert.equal(resolveRoleRoute('coordinator').tier, 'strong');
  assert.equal(resolveRoleRoute('verifier').tier, 'strong');
  assert.equal(resolveRoleRoute('worker').tier, 'fast');
  assert.equal(resolveRoleRoute('watchdog').tier, 'none');
});

test('repair: transitions verifying->repair on attempt 1 fail and escalates to hitl_gate at max_attempts=2', () => {
  const attempt1 = evaluateRepairDecision(
    { id: 't1', attempts: 1, max_attempts: 2, verification: { require_independent_verifier: false } },
    { exit_code: 1, error_digest: 'x'.repeat(3000) },
  );
  assert.equal(attempt1.next_status, 'repair');
  assert.equal(attempt1.attempts, 2);
  assert.ok(attempt1.compact_digest.length <= 2048);

  const attempt2 = evaluateRepairDecision(
    { id: 't1', attempts: 2, max_attempts: 2, verification: { require_independent_verifier: false } },
    { exit_code: 1, error_digest: 'still failing' },
  );
  assert.equal(attempt2.next_status, 'hitl_gate');
  assert.equal(attempt2.gate_type, 'verification_exhausted');
});

test('repair: escalates early on repeated identical error signature and requires verifier pass before done', () => {
  const waitingVerifier = evaluateRepairDecision(
    { id: 't1', attempts: 1, max_attempts: 2, verification: { require_independent_verifier: true } },
    { exit_code: 0, verifier_verdict: 'pending' },
  );
  assert.equal(waitingVerifier.next_status, 'verifying');

  const repeated = evaluateRepairDecision(
    { id: 't1', attempts: 1, max_attempts: 3 },
    { exit_code: 1, error_digest: 'AssertionError: expected 1 to equal 2' },
    { previousErrorSignatures: ['assertionerror: expected 1 to equal 2'], stopOnIdenticalError: true },
  );
  assert.equal(repeated.next_status, 'hitl_gate');
  assert.equal(repeated.gate_type, 'repeated_error');
});
