import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile as execFileCb } from 'node:child_process';
import { promisify } from 'node:util';
import {
  assertTransition,
  compileTopology,
  computeWaves,
  DagCycleError,
  InvalidDependencyError,
  InvalidTransitionError,
  propagateFaultDomain,
  summarizeDag,
  TOPOLOGIES,
  transitionTask,
  validateDag,
} from '../scripts/lib/dag.mjs';
import {
  auditDiffAgainstLeases,
  buildOverlapMatrix,
  checkTaskLeaseClaim,
  LeasePathError,
  leasesOverlap,
  normalizeLeasePath,
} from '../scripts/lib/leases.mjs';
import {
  createWorktree,
  ensureGitInfoExclude,
  ensureGitRepo,
  getWorktreeDiff,
  getWorktreeStatus,
  removeWorktree,
} from '../scripts/lib/worktree.mjs';

const execFile = promisify(execFileCb);

function makeTempGitRepo(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'swarmz-p1-git-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

async function setupCommittedRepo(t) {
  const dir = makeTempGitRepo(t);
  await execFile('git', ['init', '-b', 'main'], { cwd: dir });
  await execFile('git', ['config', 'user.email', 'test@example.com'], { cwd: dir });
  await execFile('git', ['config', 'user.name', 'Test'], { cwd: dir });
  fs.writeFileSync(path.join(dir, '.gitignore'), 'node_modules/\n');
  fs.writeFileSync(path.join(dir, 'README.md'), '# demo\n');
  await execFile('git', ['add', '.'], { cwd: dir });
  await execFile('git', ['commit', '-m', 'init'], { cwd: dir });
  return dir;
}

test('validateDag rejects self-cycle, 2-node cycle, 3-node cycle, and missing dependency', () => {
  assert.throws(
    () => validateDag([{ id: 'a', depends_on: ['a'] }]),
    (err) => err instanceof DagCycleError && err.cycle.includes('a'),
  );
  assert.throws(
    () =>
      validateDag([
        { id: 'a', depends_on: ['b'] },
        { id: 'b', depends_on: ['a'] },
      ]),
    (err) => err instanceof DagCycleError && err.cycle.length >= 2,
  );
  assert.throws(
    () =>
      validateDag([
        { id: 'a', depends_on: ['c'] },
        { id: 'b', depends_on: ['a'] },
        { id: 'c', depends_on: ['b'] },
      ]),
    (err) => err instanceof DagCycleError && err.cycle.length >= 3,
  );
  assert.throws(
    () => validateDag([{ id: 'a', depends_on: ['ghost'] }]),
    (err) => err instanceof InvalidDependencyError && err.missingDep === 'ghost',
  );
});

test('computeWaves computes exact waves for diamond DAG', () => {
  const { waves, tasks } = computeWaves([
    { id: 'A', depends_on: [] },
    { id: 'B', depends_on: ['A'] },
    { id: 'C', depends_on: ['A'] },
    { id: 'D', depends_on: ['B', 'C'] },
  ]);
  assert.deepEqual(waves, [
    { wave: 1, taskIds: ['A'] },
    { wave: 2, taskIds: ['B', 'C'] },
    { wave: 3, taskIds: ['D'] },
  ]);
  assert.equal(tasks.find((t) => t.id === 'D').wave, 3);
});

test('compileTopology produces valid DAGs for all 5 topologies', () => {
  const specs = {
    'supervisor-fanout': {
      workers: [
        { id: 'w1', title: 'Slice 1', leases: ['src/a.ts'] },
        { id: 'w2', title: 'Slice 2', leases: ['src/b.ts'] },
      ],
      includePlan: true,
      includeVerify: true,
    },
    pipeline: {
      stages: [
        { id: 's1', title: 'Spec' },
        { id: 's2', title: 'Impl' },
        { id: 's3', title: 'Test' },
      ],
    },
    'peer-blackboard': {
      researchers: [
        { id: 'r1', title: 'Survey A' },
        { id: 'r2', title: 'Survey B' },
      ],
    },
    'spec-verifier': {
      impl: { id: 'impl', title: 'Fix bug', leases: ['src/bug.ts'] },
      verifyCommand: 'npm test',
    },
    'claim-pool': {
      items: [
        { id: 't1', title: 'Migrate 1', leases: ['src/1.ts'] },
        { id: 't2', title: 'Migrate 2', leases: ['src/2.ts'] },
      ],
    },
  };

  for (const topology of TOPOLOGIES) {
    const compiled = compileTopology(topology, specs[topology]);
    const validation = validateDag(compiled.tasks);
    assert.equal(validation.valid, true, topology);
    assert.ok(compiled.tasks.length >= 2, topology);
  }
});

test('propagateFaultDomain marks only transitive dependents blocked_upstream while siblings finish done', () => {
  const tasks = [
    { id: 'A', status: 'done', depends_on: [] },
    { id: 'B', status: 'running', depends_on: ['A'] },
    { id: 'C', status: 'running', depends_on: ['A'] },
    { id: 'D', status: 'pending', depends_on: ['B'] },
    { id: 'E', status: 'pending', depends_on: ['C'] },
  ];

  const afterFail = transitionTask(tasks, 'B', 'failed');
  const byId = new Map(afterFail.tasks.map((t) => [t.id, t]));
  assert.equal(byId.get('B').status, 'failed');
  assert.equal(byId.get('D').status, 'blocked_upstream');
  assert.equal(byId.get('C').status, 'running');
  assert.equal(byId.get('E').status, 'pending');

  const direct = propagateFaultDomain(tasks, 'B');
  assert.deepEqual(direct.blockedIds, ['D']);
});

test('assertTransition enforces state machine, dual verification gate, and max_attempts repair cap', () => {
  assert.throws(
    () => assertTransition('pending', 'done', { taskId: 't1' }),
    (err) => err instanceof InvalidTransitionError,
  );
  assert.throws(
    () =>
      assertTransition('verifying', 'done', {
        taskId: 't1',
        verificationCommand: 'npm test',
        lastExitCode: 1,
      }),
    (err) => err instanceof InvalidTransitionError,
  );
  assert.throws(
    () =>
      assertTransition('verifying', 'done', {
        taskId: 't1',
        verificationCommand: 'npm test',
        lastExitCode: 0,
        requireIndependentVerifier: true,
        verifierVerdict: 'pending',
      }),
    (err) => err instanceof InvalidTransitionError,
  );
  assert.throws(
    () =>
      assertTransition('verifying', 'repair', {
        taskId: 't1',
        attempts: 2,
        maxAttempts: 2,
      }),
    (err) => err instanceof InvalidTransitionError,
  );
  // Valid dual gate passes
  assert.doesNotThrow(() =>
    assertTransition('verifying', 'done', {
      taskId: 't1',
      verificationCommand: 'npm test',
      lastExitCode: 0,
      requireIndependentVerifier: true,
      verifierVerdict: 'pass',
    }),
  );
});

test('summarizeDag detects deadlocked pending graph without false positive on hitl_gate', () => {
  const deadlocked = summarizeDag([
    { id: 't1', status: 'failed', depends_on: [] },
    { id: 't2', status: 'pending', depends_on: ['t1'] },
  ]);
  assert.equal(deadlocked.hasDeadlock, true);

  const waitingHitl = summarizeDag([
    { id: 't1', status: 'hitl_gate', depends_on: [] },
    { id: 't2', status: 'pending', depends_on: ['t1'] },
  ]);
  assert.equal(waitingHitl.hasDeadlock, false);
});

test('bundled SKILL examples pass validateDag', () => {
  for (const name of ['supervisor-fanout.json', 'spec-verifier.json']) {
    const raw = JSON.parse(fs.readFileSync(path.resolve('skills/swarmz/examples', name), 'utf8'));
    const compiled = compileTopology(raw.topology, raw);
    const res = validateDag(compiled.tasks);
    assert.equal(res.valid, true, name);
  }
});

test('normalizeLeasePath converts separators and rejects traversal and absolute paths', () => {
  assert.equal(normalizeLeasePath('src\\auth\\jwt.ts'), 'src/auth/jwt.ts');
  assert.equal(normalizeLeasePath('./src//auth/./jwt.ts'), 'src/auth/jwt.ts');
  assert.throws(() => normalizeLeasePath('../secret.env'), LeasePathError);
  assert.throws(() => normalizeLeasePath('/etc/passwd'), LeasePathError);
  assert.throws(() => normalizeLeasePath('C:/Windows/System32'), LeasePathError);
});

test('leasesOverlap matrix covers exact, *, **, ?, and disjoint patterns', () => {
  assert.equal(leasesOverlap('src/auth/jwt.ts', 'src/auth/jwt.ts'), true);
  assert.equal(leasesOverlap('src/auth/**', 'src/auth/jwt.ts'), true);
  assert.equal(leasesOverlap('**/*.json', 'package.json'), true);
  assert.equal(leasesOverlap('src/*/a.ts', 'src/x/*.ts'), true);
  assert.equal(leasesOverlap('src/auth/?.ts', 'src/auth/a.ts'), true);
  assert.equal(leasesOverlap('src/auth/**', 'src/billing/**'), false);
  assert.equal(leasesOverlap('src/a.ts', 'src/b.ts'), false);
});

test('checkTaskLeaseClaim blocks inherit overlap and allows isolated branch/worktree overlap', () => {
  const inheritA = { id: 'a', wave: 1, leases: ['src/auth/**'], isolation: { mode: 'inherit' } };
  const inheritB = { id: 'b', wave: 1, leases: ['src/auth/jwt.ts'], isolation: { mode: 'inherit' } };
  const blocked = checkTaskLeaseClaim(inheritB, [inheritA]);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.conflicts.length, 1);

  const branchA = { id: 'a', wave: 1, leases: ['src/auth/**'], isolation: { mode: 'branch' } };
  const branchB = { id: 'b', wave: 1, leases: ['src/auth/jwt.ts'], isolation: { mode: 'worktree' } };
  const allowed = checkTaskLeaseClaim(branchB, [branchA]);
  assert.equal(allowed.allowed, true);

  const matrix = buildOverlapMatrix([inheritA, inheritB, branchA, branchB]);
  assert.ok(matrix.some((m) => m.resolution === 'serialize_or_isolate'));
  assert.ok(matrix.some((m) => m.resolution === 'ok_isolated'));
});

test('auditDiffAgainstLeases flags out-of-lease and read-only task edits', () => {
  const res = auditDiffAgainstLeases(
    ['src/auth/jwt.ts', 'src/billing/charge.ts'],
    ['src/auth/**'],
  );
  assert.deepEqual(res.inLease, ['src/auth/jwt.ts']);
  assert.deepEqual(res.outOfLease, ['src/billing/charge.ts']);

  const readOnly = auditDiffAgainstLeases(['src/auth/jwt.ts'], []);
  assert.deepEqual(readOnly.inLease, []);
  assert.deepEqual(readOnly.outOfLease, ['src/auth/jwt.ts']);
});

test('ensureGitInfoExclude updates .git/info/exclude idempotently without touching .gitignore', async (t) => {
  const repo = await setupCommittedRepo(t);
  const beforeGitignore = fs.readFileSync(path.join(repo, '.gitignore'), 'utf8');

  const first = await ensureGitInfoExclude(repo, '.swarmz/');
  assert.equal(first.updated, true);
  const second = await ensureGitInfoExclude(repo, '.swarmz/');
  assert.equal(second.updated, false);

  const afterGitignore = fs.readFileSync(path.join(repo, '.gitignore'), 'utf8');
  assert.equal(afterGitignore, beforeGitignore);

  fs.mkdirSync(path.join(repo, '.swarmz'), { recursive: true });
  fs.writeFileSync(path.join(repo, '.swarmz', 'manifest.json'), '{}');
  const { stdout } = await execFile('git', ['status', '--short'], { cwd: repo });
  assert.equal(stdout.trim(), '');
});

test('worktree lifecycle creates isolated branch, diffs changes, pages output, and protects dirty worktree', async (t) => {
  const repo = await setupCommittedRepo(t);
  const gitInfo = await ensureGitRepo(repo);

  const wt = await createWorktree(repo, {
    runId: 'run_001',
    taskId: 't1-jwt',
    baseCommit: gitInfo.baseCommit,
  });
  assert.equal(wt.created, true);
  assert.ok(fs.existsSync(wt.worktreePath));

  // Idempotent second call
  const wtAgain = await createWorktree(repo, {
    runId: 'run_001',
    taskId: 't1-jwt',
    baseCommit: gitInfo.baseCommit,
  });
  assert.equal(wtAgain.created, false);

  fs.writeFileSync(path.join(wt.worktreePath, 'README.md'), '# demo updated\n' + 'line\n'.repeat(30));
  fs.writeFileSync(path.join(wt.worktreePath, 'new-file.txt'), 'hello\n');

  const status = await getWorktreeStatus(wt.worktreePath, gitInfo.baseCommit);
  assert.deepEqual(status.modified, ['README.md']);
  assert.deepEqual(status.added, ['new-file.txt']);

  const page1 = await getWorktreeDiff(wt.worktreePath, gitInfo.baseCommit, {
    offset: 0,
    maxBytes: 60,
  });
  assert.equal(page1.truncated, true);
  assert.equal(page1.nextOffset, 60);

  const page2 = await getWorktreeDiff(wt.worktreePath, gitInfo.baseCommit, {
    offset: page1.nextOffset,
    maxBytes: 2048,
  });
  assert.equal(page2.truncated, false);
  assert.ok((page1.diff + page2.diff).includes('# demo updated'));

  // Traversal check
  await assert.rejects(() =>
    getWorktreeDiff(wt.worktreePath, gitInfo.baseCommit, { file: '../../etc/passwd' }),
  );

  // Dirty protection
  const refused = await removeWorktree(repo, 't1-jwt', { force: false });
  assert.equal(refused.removed, false);
  assert.equal(refused.reason, 'DIRTY_WORKTREE');

  const forced = await removeWorktree(repo, 't1-jwt', { force: true });
  assert.equal(forced.removed, true);
});
