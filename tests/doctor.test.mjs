import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { runDoctor } from '../scripts/doctor.mjs';
import { initRun, readEvents } from '../scripts/lib/state-store.mjs';

const REPO_ROOT = path.resolve('.');

function makeTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'swarmz-p3-doctor-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function runHook(scriptRel, payload, env = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.resolve(scriptRel)], {
      env: { ...process.env, ...env },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d.toString()));
    child.stderr.on('data', (d) => (stderr += d.toString()));
    child.once('close', (code) => resolve({ code, stdout, stderr }));
    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
  });
}

test('doctor: passes with exit 0 on valid repo layout and root hooks.json', async () => {
  const res = await runDoctor({ rootDir: REPO_ROOT, repoDir: REPO_ROOT });
  assert.equal(res.ok, true, JSON.stringify(res.checks, null, 2));
  assert.equal(res.summary.fail, 0);
});

test('doctor: fails when hooks.json is misplaced at hooks/hooks.json instead of root', async (t) => {
  const dir = makeTempDir(t);
  fs.mkdirSync(path.join(dir, 'hooks'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'hooks', 'hooks.json'), '{}');

  const res = await runDoctor({ rootDir: dir, repoDir: REPO_ROOT, checkHookFixtures: false });
  const loc = res.checks.find((c) => c.name === 'hooks-location');
  assert.equal(loc.status, 'fail');
  assert.match(loc.detail, /misplaced at hooks\/hooks\.json/i);
});

test('doctor: fails with actionable message when a hook emits snake_case JSON keys', async (t) => {
  const dir = makeTempDir(t);
  const badHook = path.join(dir, 'bad-hook.mjs');
  fs.writeFileSync(badHook, `process.stdout.write(JSON.stringify({ allow_tool: true }) + '\\n');\n`);
  fs.writeFileSync(
    path.join(dir, 'hooks.json'),
    JSON.stringify({
      hooks: {
        PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: `node ${badHook}`, timeout: 5 }] }],
        PostToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: `node ${badHook}`, timeout: 5 }] }],
        Stop: [{ type: 'command', command: `node ${badHook}`, timeout: 5 }],
      },
    }),
  );

  const res = await runDoctor({ rootDir: dir, repoDir: REPO_ROOT });
  const schema = res.checks.find((c) => c.name === 'hooks-schema');
  assert.equal(schema.status, 'fail');
  assert.match(schema.detail, /snake_case/i);
});

test('doctor: rejects unknown top-level keys in plugin.json under --check-plugin', async (t) => {
  const dir = makeTempDir(t);
  fs.writeFileSync(
    path.join(dir, 'plugin.json'),
    JSON.stringify({ name: 'swarmz', unknownSecretKey: true }),
  );
  const res = await runDoctor({ rootDir: dir, repoDir: REPO_ROOT, checkPlugin: true, checkHookFixtures: false });
  const manifest = res.checks.find((c) => c.name === 'plugin-manifest');
  assert.equal(manifest.status, 'fail');
  assert.match(manifest.detail, /unknownSecretKey/);
});

test('hooks/pre-tool-lease-guard: allows in-lease path and denies out-of-lease and raw .swarmz/ writes (exit 0)', async (t) => {
  const repo = makeTempDir(t);
  await initRun(repo, {
    title: 'Lease hook test',
    tasks: [
      {
        id: 't1',
        title: 'Task 1',
        wave: 1,
        status: 'running',
        owner: 'w1',
        depends_on: [],
        leases: ['src/auth/**'],
        isolation: { mode: 'branch' },
        attempts: 1,
        max_attempts: 2,
        verification: null,
        hitl_gate: null,
        artifact_path: null,
        last_seq: null,
        updated_at: new Date().toISOString(),
      },
    ],
  });

  const allowRes = await runHook(
    'scripts/hooks/pre-tool-lease-guard.mjs',
    { toolCall: { name: 'edit_file', args: { Path: 'src/auth/jwt.ts' } }, cwd: repo },
    { SWARMZ_AGENT: 'w1' },
  );
  assert.equal(allowRes.code, 0);
  assert.equal(JSON.parse(allowRes.stdout).decision, 'allow');

  const denyLease = await runHook(
    'scripts/hooks/pre-tool-lease-guard.mjs',
    { toolCall: { name: 'edit_file', args: { Path: 'src/billing/charge.ts' } }, cwd: repo },
    { SWARMZ_AGENT: 'w1' },
  );
  assert.equal(denyLease.code, 0);
  assert.equal(JSON.parse(denyLease.stdout).decision, 'deny');

  const denyState = await runHook(
    'scripts/hooks/pre-tool-lease-guard.mjs',
    { toolCall: { name: 'write_file', args: { Path: '.swarmz/events.jsonl' } }, cwd: repo },
    { SWARMZ_AGENT: 'w1' },
  );
  assert.equal(denyState.code, 0);
  assert.equal(JSON.parse(denyState.stdout).decision, 'deny');
});

test('hooks/post-tool-audit: appends tool_step event and outputs {}', async (t) => {
  const repo = makeTempDir(t);
  await initRun(repo, { title: 'Audit hook test' });

  const res = await runHook(
    'scripts/hooks/post-tool-audit.mjs',
    { toolCall: { name: 'edit_file', args: { Path: 'src/a.ts' } }, cwd: repo },
    { SWARMZ_AGENT: 'w1', SWARMZ_TASK: 't1' },
  );
  assert.equal(res.code, 0);
  assert.deepEqual(JSON.parse(res.stdout), {});

  const { events } = await readEvents(repo);
  assert.ok(events.some((e) => e.type === 'tool_step' && e.actor === 'w1'));
});

test('hooks/stop-verify-gate: returns allow unconditionally when continuationActive is true', async (t) => {
  const repo = makeTempDir(t);
  await initRun(repo, {
    title: 'Stop guard test',
    tasks: [
      {
        id: 't1',
        status: 'running',
        owner: 'w1',
        attempts: 1,
        max_attempts: 2,
        verification: { command: 'npm test', last_exit_code: 1 },
      },
    ],
  });

  const res = await runHook(
    'scripts/hooks/stop-verify-gate.mjs',
    { continuationActive: true, terminationReason: 'NO_TOOL_CALL', cwd: repo },
    { SWARMZ_AGENT: 'w1' },
  );
  assert.equal(res.code, 0);
  assert.equal(JSON.parse(res.stdout).decision, 'allow');
});

test('hooks/stop-verify-gate: returns continue for unverified NO_TOOL_CALL stop', async (t) => {
  const repo = makeTempDir(t);
  await initRun(repo, {
    title: 'Stop continue test',
    tasks: [
      {
        id: 't1',
        status: 'running',
        owner: 'w1',
        attempts: 1,
        max_attempts: 2,
        verification: { command: 'npm test', last_exit_code: null },
      },
    ],
  });

  const res = await runHook(
    'scripts/hooks/stop-verify-gate.mjs',
    { continuationActive: false, terminationReason: 'NO_TOOL_CALL', cwd: repo },
    { SWARMZ_AGENT: 'w1' },
  );
  assert.equal(res.code, 0);
  const parsed = JSON.parse(res.stdout);
  assert.equal(parsed.decision, 'continue');
  assert.match(parsed.reason, /t1/);
});

test('doctor --check-plugin: passes on repository root plugin bundle', async () => {
  const res = await runDoctor({ rootDir: REPO_ROOT, repoDir: REPO_ROOT, checkPlugin: true });
  assert.equal(res.ok, true, JSON.stringify(res.checks, null, 2));
  assert.equal(res.checks.find((c) => c.name === 'plugin-manifest').status, 'pass');
  assert.equal(res.checks.find((c) => c.name === 'mcp-config').status, 'pass');
  assert.equal(res.checks.find((c) => c.name === 'plugin-rules').status, 'pass');
  assert.equal(res.checks.find((c) => c.name === 'plugin-logo').status, 'pass');
});

test('doctor --check-plugin: fails on bad logo URL, small SVG, and YAML frontmatter in rules/AGENTS.md', async (t) => {
  const dir = makeTempDir(t);
  fs.mkdirSync(path.join(dir, 'rules'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'plugin.json'),
    JSON.stringify({
      name: 'swarmz',
      logo: 'https://evil.example/logo.svg',
      suggestedPrompts: ['1', '2', '3'],
    }),
  );
  fs.writeFileSync(path.join(dir, 'rules', 'AGENTS.md'), '---\ntitle: bad\n---\nrule\n');
  fs.writeFileSync(path.join(dir, 'assets', 'logo.svg'), '<svg width="64" height="64"></svg>');

  const res = await runDoctor({ rootDir: dir, repoDir: REPO_ROOT, checkPlugin: true, checkHookFixtures: false });
  assert.equal(res.checks.find((c) => c.name === 'plugin-manifest').status, 'fail');
  assert.equal(res.checks.find((c) => c.name === 'plugin-rules').status, 'fail');
  assert.equal(res.checks.find((c) => c.name === 'plugin-logo').status, 'fail');
});
