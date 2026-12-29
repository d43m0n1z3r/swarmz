import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile as execFileCb, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { detectQuotaError } from '../scripts/lib/adapters/base.mjs';
import { claudeDriver } from '../scripts/lib/adapters/drivers/claude.mjs';
import { codexDriver } from '../scripts/lib/adapters/drivers/codex.mjs';
import { geminiDriver } from '../scripts/lib/adapters/drivers/gemini.mjs';
import { opencodeDriver } from '../scripts/lib/adapters/drivers/opencode.mjs';
import {
  createCliWorktreeAdapter,
  resolveRoleRoute,
} from '../scripts/lib/adapters/cli-worktree.mjs';
import { initRun, readEvents, readSnapshot } from '../scripts/lib/state-store.mjs';
import { createWorktree, ensureGitRepo } from '../scripts/lib/worktree.mjs';

const execFile = promisify(execFileCb);
const CLI_PATH = path.resolve('scripts/swarmz.mjs');

function makeTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'swarmz-p1-cli-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

async function setupCommittedRepo(t) {
  const dir = makeTempDir(t);
  await execFile('git', ['init', '-b', 'main'], { cwd: dir });
  await execFile('git', ['config', 'user.email', 'test@example.com'], { cwd: dir });
  await execFile('git', ['config', 'user.name', 'Test'], { cwd: dir });
  fs.writeFileSync(path.join(dir, 'index.js'), 'export const x = 1;\n');
  await execFile('git', ['add', '.'], { cwd: dir });
  await execFile('git', ['commit', '-m', 'init'], { cwd: dir });
  return dir;
}

function makeFakeSpawn(chunks, stderrChunks = [], exitCode = 0) {
  return () => {
    const child = new EventEmitter();
    child.pid = 424242;
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    setImmediate(() => {
      for (const c of chunks) child.stdout.emit('data', Buffer.from(c, 'utf8'));
      for (const s of stderrChunks) child.stderr.emit('data', Buffer.from(s, 'utf8'));
      child.emit('close', exitCode);
    });
    return child;
  };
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

test('claude driver parses stream-json, extracts cache_read_tokens and cost_usd, avoids double-count', () => {
  const step = claudeDriver.parseLine(
    JSON.stringify({
      type: 'assistant',
      session_id: 'sess-c1',
      message: {
        content: [{ type: 'tool_use', name: 'edit_file', input: { path: 'src/auth/jwt.ts' } }],
        usage: { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 50 },
      },
    }),
  );
  assert.equal(step.kind, 'tool_step');
  assert.equal(step.tool, 'edit_file');
  assert.equal(step.path, 'src/auth/jwt.ts');
  assert.equal(step.usage.cache_read_tokens, 50);
  assert.equal(step.usageScope, 'delta');

  const result = claudeDriver.parseLine(
    JSON.stringify({
      type: 'result',
      session_id: 'sess-c1',
      result: 'Done editing jwt.ts',
      is_error: false,
      num_turns: 3,
      total_cost_usd: 0.25,
      usage: { input_tokens: 1000, output_tokens: 250, cache_read_input_tokens: 400 },
    }),
  );
  assert.equal(result.kind, 'result');
  assert.equal(result.usageScope, 'cumulative');
  assert.equal(result.usage.input_tokens, 1000);
  assert.equal(result.usage.cache_read_tokens, 400);
  assert.equal(result.usage.cost_usd, 0.25);
  assert.equal(result.usage.telemetry_mode, 'tokens_and_cost');
});

test('codex driver parses JSON events and cached_input_tokens', () => {
  const step = codexDriver.parseLine(
    JSON.stringify({
      type: 'item.completed',
      thread_id: 'thr-1',
      item: { type: 'command_execution', command: 'npm test', exit_code: 0 },
    }),
  );
  assert.equal(step.kind, 'tool_step');
  assert.equal(step.ok, true);

  const turn = codexDriver.parseLine(
    JSON.stringify({
      type: 'turn.completed',
      thread_id: 'thr-1',
      usage: { input_tokens: 500, output_tokens: 120, cached_input_tokens: 300 },
    }),
  );
  assert.equal(turn.kind, 'result');
  assert.equal(turn.usage.cache_read_tokens, 300);
  assert.equal(turn.usage.telemetry_mode, 'tokens_only');
});

test('gemini driver parses stream-json and stats tokens', () => {
  const step = geminiDriver.parseLine(
    JSON.stringify({
      type: 'tool_use',
      session_id: 'gem-1',
      tool_name: 'write_file',
      parameters: { path: 'src/session.ts' },
    }),
  );
  assert.equal(step.kind, 'tool_step');
  assert.equal(step.path, 'src/session.ts');

  const res = geminiDriver.parseLine(
    JSON.stringify({
      type: 'result',
      session_id: 'gem-1',
      status: 'success',
      response: 'Completed',
      stats: { input_tokens: 800, output_tokens: 150, cached: 600, tool_calls: 4 },
    }),
  );
  assert.equal(res.kind, 'result');
  assert.equal(res.usage.input_tokens, 800);
  assert.equal(res.usage.output_tokens, 150);
  assert.equal(res.usage.cache_read_tokens, 600);
  assert.equal(res.usageScope, 'cumulative');
});

test('opencode driver parses json stream, nested cache.read tokens, and cost', () => {
  const step = opencodeDriver.parseLine(
    JSON.stringify({
      type: 'tool_use',
      sessionID: 'oc-1',
      part: {
        tool: 'edit',
        state: { title: 'Edit middleware', status: 'completed', input: { path: 'src/mw.ts' } },
      },
    }),
  );
  assert.equal(step.kind, 'tool_step');
  assert.equal(step.path, 'src/mw.ts');

  const fin = opencodeDriver.parseLine(
    JSON.stringify({
      type: 'step_finish',
      sessionID: 'oc-1',
      part: {
        reason: 'stop',
        cost: 0.09,
        tokens: { input: 300, output: 80, cache: { read: 150 } },
      },
    }),
  );
  assert.equal(fin.kind, 'result');
  assert.equal(fin.usage.cache_read_tokens, 150);
  assert.equal(fin.usage.cost_usd, 0.09);
  assert.equal(fin.usage.telemetry_mode, 'tokens_and_cost');
});

test('all 4 drivers tolerate non-JSON preamble lines and degrade to steps_only when usage omitted', () => {
  for (const driver of [claudeDriver, codexDriver, geminiDriver, opencodeDriver]) {
    const raw = driver.parseLine('WARN: experimental flag enabled');
    assert.equal(raw.kind, 'raw_text', driver.id);
    assert.equal(driver.extractUsage({ type: 'tool_use' }), null, driver.id);
  }
});

test('resolveRoleRoute supports heterogeneous 4-CLI mix in one swarm', () => {
  const routing = {
    coordinator: { driver: 'claude', model: 'opus' },
    verifier: { driver: 'codex', model: 'o3' },
    worker: { driver: 'gemini', model: 'flash' },
    reviewer: 'opencode',
  };
  assert.deepEqual(resolveRoleRoute('coordinator', routing), {
    driverId: 'claude',
    model: 'opus',
    fallbackToTmux: false,
  });
  assert.equal(resolveRoleRoute('verifier', routing).driverId, 'codex');
  assert.equal(resolveRoleRoute('worker', routing).driverId, 'gemini');
  assert.equal(resolveRoleRoute('reviewer', routing).driverId, 'opencode');
});

test('cli-worktree runner streams mocked subprocess into .swarmz/events.jsonl and audits out-of-lease diff', async (t) => {
  const repo = await setupCommittedRepo(t);
  const gitInfo = await ensureGitRepo(repo);
  await initRun(repo, {
    title: 'Runner test',
    baseBranch: gitInfo.baseBranch,
    baseCommit: gitInfo.baseCommit,
  });
  const wt = await createWorktree(repo, {
    runId: 'run_runner',
    taskId: 't1-edit',
    baseCommit: gitInfo.baseCommit,
  });
  // Modify an out-of-lease file inside the worktree
  fs.writeFileSync(path.join(wt.worktreePath, 'unauthorized.js'), 'export const bad = true;\n');

  // Split JSON line across chunk boundary intentionally
  const line1 = JSON.stringify({
    type: 'assistant',
    session_id: 'sess-99',
    message: {
      content: [{ type: 'tool_use', name: 'write_file', input: { path: 'src/allowed.js' } }],
      usage: { input_tokens: 100, output_tokens: 30, cache_read_input_tokens: 40 },
    },
  });
  const line2 = JSON.stringify({
    type: 'result',
    session_id: 'sess-99',
    result: 'All done',
    is_error: false,
    num_turns: 2,
    total_cost_usd: 0.05,
    usage: { input_tokens: 200, output_tokens: 60, cache_read_input_tokens: 80 },
  });
  const splitPoint = Math.floor(line1.length / 2);

  const adapter = createCliWorktreeAdapter({
    repoRoot: repo,
    spawnFn: makeFakeSpawn([
      'banner preamble\n',
      line1.slice(0, splitPoint),
      line1.slice(splitPoint) + '\n',
      line2 + '\n',
    ]),
  });

  const res = await adapter.runTask({
    runId: 'run_runner',
    task: {
      id: 't1-edit',
      title: 'Edit allowed file',
      leases: ['src/allowed.js'],
      isolation: { mode: 'branch', branch: wt.branch, worktree_path: wt.worktreePath },
    },
    agentName: 'worker-t1',
    route: { driverId: 'claude', model: 'sonnet' },
    worktreePath: wt.worktreePath,
    brief: 'do work',
    baseCommit: gitInfo.baseCommit,
  });

  assert.equal(res.exitCode, 0);
  // Cumulative result avoided double-counting the intermediate delta
  assert.equal(res.usage.input_tokens, 200);
  assert.equal(res.usage.output_tokens, 60);
  assert.equal(res.usage.cache_read_tokens, 80);
  assert.deepEqual(res.outOfLease, ['unauthorized.js']);

  const { events } = await readEvents(repo);
  assert.ok(events.some((e) => e.type === 'tool_step' && e.actor === 'worker-t1'));
  assert.ok(
    events.some(
      (e) => e.type === 'diff_updated' && e.data.out_of_lease.includes('unauthorized.js'),
    ),
  );
});

test('cli-worktree runner generates tmux attach metadata and falls back gracefully when tmux absent', async (t) => {
  const repo = await setupCommittedRepo(t);
  await initRun(repo, { title: 'tmux test' });

  const withTmux = createCliWorktreeAdapter({
    repoRoot: repo,
    tmuxFn: async ({ action }) => {
      if (action === 'check') return { available: true };
      if (action === 'new-session') return { paneId: '%7' };
      return { alive: true };
    },
  });
  const spawned = await withTmux.spawnWorker({
    runId: 'r1',
    task: { id: 't1', title: 'tmux task' },
    agentName: 'w1',
    driverId: 'claude',
    worktreePath: repo,
    brief: 'hi',
    useTmux: true,
  });
  assert.equal(spawned.handle.tmux_pane, '%7');
  assert.match(withTmux.getAttachCommand(spawned.handle), /^tmux attach-session -t swarmz-r1-w1$/);

  const withoutTmux = createCliWorktreeAdapter({
    repoRoot: repo,
    tmuxFn: async () => ({ available: false }),
    spawnFn: makeFakeSpawn([]),
  });
  const fallback = await withoutTmux.spawnWorker({
    runId: 'r1',
    task: { id: 't2', title: 'fallback task' },
    agentName: 'w2',
    driverId: 'claude',
    worktreePath: repo,
    brief: 'hi',
    useTmux: true,
  });
  assert.ok(fallback.tmuxWarning && fallback.tmuxWarning.includes('not available'));
  assert.equal(fallback.handle.tmux_session, null);
});

test('detectQuotaError flags HTTP 429 and rate-limit responses', () => {
  assert.equal(detectQuotaError('HTTP 429 Too Many Requests'), true);
  assert.equal(detectQuotaError('Error: rate limit exceeded'), true);
  assert.equal(detectQuotaError('insufficient_quota for model'), true);
  assert.equal(detectQuotaError('RESOURCE_EXHAUSTED'), true);
  assert.equal(detectQuotaError('SyntaxError: unexpected token'), false);
});

test('swarmz CLI end-to-end smoke flow (init -> plan -> claim -> artifact -> verify -> diff -> status -> archive)', async (t) => {
  const repo = await setupCommittedRepo(t);
  const planPath = path.join(repo, 'plan.json');
  fs.writeFileSync(
    planPath,
    JSON.stringify({
      schema_version: '1.0',
      topology: 'supervisor-fanout',
      title: 'CLI smoke',
      tasks: [
        {
          id: 't1',
          title: 'Create hello.txt',
          depends_on: [],
          leases: ['hello.txt'],
          isolation: { mode: 'branch' },
          max_attempts: 2,
          verification: {
            command: 'node -e "const fs=require(\'fs\'); if(!fs.existsSync(\'hello.txt\')) process.exit(1)"',
            require_independent_verifier: false,
          },
        },
      ],
    }),
  );

  let r = await runCli(['--repo', repo, '--json', 'init', '--topology', 'supervisor-fanout', '--title', 'CLI smoke']);
  assert.equal(r.code, 0, r.stderr);

  r = await runCli(['--repo', repo, '--json', 'plan', '--file', planPath]);
  assert.equal(r.code, 0, r.stderr);

  r = await runCli(['--repo', repo, '--json', 'claim', '--task', 't1', '--agent', 'worker-1']);
  assert.equal(r.code, 0, r.stderr);
  const claimOut = JSON.parse(r.stdout);
  assert.ok(claimOut.worktree?.worktreePath);

  // Create leased file inside worktree
  fs.writeFileSync(path.join(claimOut.worktree.worktreePath, 'hello.txt'), 'world\n');

  r = await runCli(['--repo', repo, '--json', 'artifact', '--task', 't1', '--agent', 'worker-1', '--summary', 'Created hello.txt']);
  assert.equal(r.code, 0, r.stderr);

  r = await runCli(['--repo', repo, '--json', 'verify', '--task', 't1']);
  assert.equal(r.code, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).status, 'done');

  r = await runCli(['--repo', repo, '--json', 'diff', '--task', 't1']);
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).out_of_lease, []);

  r = await runCli(['--repo', repo, '--json', 'status']);
  assert.equal(r.code, 0, r.stderr);
  const statusOut = JSON.parse(r.stdout);
  assert.equal(statusOut.dag.doneCount, 1);

  r = await runCli(['--repo', repo, '--json', 'archive']);
  assert.equal(r.code, 0, r.stderr);
  assert.ok(fs.existsSync(JSON.parse(r.stdout).archivedPath));

  // Sanity check that manifest was archived cleanly
  await assert.rejects(() => readSnapshot(repo));
});
