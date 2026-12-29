#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile as execFileCb } from 'node:child_process';
import { parseArgs, promisify } from 'node:util';
import { initRun } from './lib/state-store.mjs';

const execFile = promisify(execFileCb);

const ALLOWED_PLUGIN_KEYS = new Set([
  'name',
  'displayName',
  'version',
  'description',
  'logo',
  'suggestedPrompts',
  'author',
  'homepage',
  'repository',
  'disabled',
]);

function hasSnakeCaseKey(obj) {
  if (!obj || typeof obj !== 'object') return null;
  for (const [k, v] of Object.entries(obj)) {
    if (/_[a-z]/.test(k)) return k;
    if (v && typeof v === 'object') {
      const nested = hasSnakeCaseKey(v);
      if (nested) return nested;
    }
  }
  return null;
}

async function runHookFixture(rootDir, command, inputPayload, env = {}) {
  const parts = command.split(/\s+/).filter(Boolean);
  const bin = parts[0] === 'node' ? process.execPath : parts[0];
  const args = parts.slice(1);
  return new Promise((resolve) => {
    import('node:child_process').then(({ spawn }) => {
      const child = spawn(bin, args, {
        cwd: rootDir,
        env: { ...process.env, ...env },
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (d) => (stdout += d.toString()));
      child.stderr.on('data', (d) => (stderr += d.toString()));
      child.once('error', (err) => resolve({ code: 1, stdout, stderr: err.message }));
      child.once('close', (code) => resolve({ code, stdout, stderr }));
      child.stdin.write(JSON.stringify(inputPayload));
      child.stdin.end();
    });
  });
}

async function whichExists(bin) {
  const cmd = process.platform === 'win32' ? 'where' : 'which';
  try {
    await execFile(cmd, [bin], { windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

export async function runDoctor({
  rootDir = process.cwd(),
  repoDir = rootDir,
  checkPlugin = false,
  checkHookFixtures = true,
} = {}) {
  const checks = [];
  const push = (name, status, detail) => checks.push({ name, status, detail });

  // 1. node-version
  const major = Number(process.versions.node.split('.')[0]);
  push(
    'node-version',
    major >= 20 ? 'pass' : 'fail',
    `Node.js v${process.versions.node} (requires >=20.0.0)`,
  );

  // 2. git-worktree
  try {
    const { stdout: gitVer } = await execFile('git', ['--version'], { windowsHide: true });
    await execFile('git', ['worktree', 'list'], { cwd: repoDir, windowsHide: true });
    push('git-worktree', 'pass', `${gitVer.trim()} (worktree list OK)`);
  } catch (err) {
    push('git-worktree', 'fail', `git worktree check failed: ${err?.message ?? String(err)}`);
  }

  // 3. swarmz-state-dir
  try {
    const swarmzDir = path.join(repoDir, '.swarmz');
    const existed = fs.existsSync(swarmzDir);
    if (existed) {
      const probe = path.join(swarmzDir, `.doctor.probe.${process.pid}`);
      await fs.promises.writeFile(probe, 'ok', 'utf8');
      await fs.promises.unlink(probe);
    }
    let excluded = false;
    try {
      const { stdout } = await execFile('git', ['rev-parse', '--git-common-dir'], {
        cwd: repoDir,
        windowsHide: true,
      });
      const excludePath = path.join(path.resolve(repoDir, stdout.trim()), 'info', 'exclude');
      if (fs.existsSync(excludePath)) {
        const content = await fs.promises.readFile(excludePath, 'utf8');
        excluded = content.split(/\r?\n/).includes('.swarmz/');
      }
    } catch {
      excluded = false;
    }
    push(
      'swarmz-state-dir',
      excluded ? 'pass' : 'warn',
      excluded
        ? '.swarmz/ writable and excluded in .git/info/exclude'
        : '.swarmz/ not yet listed in .git/info/exclude (run swarmz init)',
    );
  } catch (err) {
    push('swarmz-state-dir', 'fail', `State dir check failed: ${err?.message ?? String(err)}`);
  }

  // 4. hooks-location
  const rootHooksPath = path.join(rootDir, 'hooks.json');
  const nestedHooksPath = path.join(rootDir, 'hooks', 'hooks.json');
  let hooksJson = null;
  if (fs.existsSync(rootHooksPath)) {
    try {
      hooksJson = JSON.parse(await fs.promises.readFile(rootHooksPath, 'utf8'));
      push('hooks-location', 'pass', 'hooks.json present at repo/plugin root');
    } catch (err) {
      push('hooks-location', 'fail', `Invalid JSON in hooks.json: ${err?.message ?? String(err)}`);
    }
  } else if (fs.existsSync(nestedHooksPath)) {
    push(
      'hooks-location',
      'fail',
      'hooks.json is misplaced at hooks/hooks.json; move it directly to the repo/plugin root',
    );
  } else {
    push('hooks-location', 'fail', 'Missing hooks.json at repo/plugin root');
  }

  // 5. hooks-schema (execute hooks with synthetic camelCase protojson fixtures)
  if (hooksJson && checkHookFixtures) {
    const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'swarmz-doctor-'));
    try {
      await initRun(tmpRepo, {
        title: 'Doctor fixture',
        tasks: [
          {
            id: 't1',
            title: 'Fixture task',
            wave: 1,
            status: 'running',
            owner: 'worker-doc',
            depends_on: [],
            leases: ['src/allowed.ts'],
            isolation: { mode: 'branch' },
            attempts: 1,
            max_attempts: 2,
            verification: {
              command: 'echo ok',
              require_independent_verifier: false,
              last_exit_code: null,
              last_checked_at: null,
              verifier_verdict: null,
            },
            hitl_gate: null,
            artifact_path: null,
            last_seq: null,
            updated_at: new Date().toISOString(),
          },
        ],
      });

      const preCmd = hooksJson?.hooks?.PreToolUse?.[0]?.hooks?.[0]?.command;
      const postCmd = hooksJson?.hooks?.PostToolUse?.[0]?.hooks?.[0]?.command;
      const stopCmd = hooksJson?.hooks?.Stop?.[0]?.command;
      const failures = [];

      const checkOutput = (label, res, validateFn) => {
        if (res.code !== 0) {
          failures.push(`${label}: exited ${res.code}`);
          return;
        }
        let parsed;
        try {
          parsed = JSON.parse(res.stdout);
        } catch {
          failures.push(`${label}: invalid JSON stdout (${res.stdout.trim()})`);
          return;
        }
        const snakeKey = hasSnakeCaseKey(parsed);
        if (snakeKey) {
          failures.push(`${label}: forbidden snake_case key "${snakeKey}" in stdout`);
          return;
        }
        const err = validateFn(parsed);
        if (err) failures.push(`${label}: ${err}`);
      };

      if (preCmd) {
        const allowRes = await runHookFixture(
          rootDir,
          preCmd,
          { toolCall: { name: 'edit_file', args: { Path: 'src/allowed.ts' } }, cwd: tmpRepo },
          { SWARMZ_AGENT: 'worker-doc' },
        );
        checkOutput('PreToolUse(allow)', allowRes, (o) =>
          o.decision === 'allow' ? null : `expected allow, got ${JSON.stringify(o)}`,
        );

        const denyRes = await runHookFixture(
          rootDir,
          preCmd,
          { toolCall: { name: 'edit_file', args: { Path: 'src/forbidden.ts' } }, cwd: tmpRepo },
          { SWARMZ_AGENT: 'worker-doc' },
        );
        checkOutput('PreToolUse(deny-lease)', denyRes, (o) =>
          o.decision === 'deny' ? null : `expected deny, got ${JSON.stringify(o)}`,
        );

        const stateRes = await runHookFixture(
          rootDir,
          preCmd,
          { toolCall: { name: 'write_file', args: { Path: '.swarmz/manifest.json' } }, cwd: tmpRepo },
          { SWARMZ_AGENT: 'worker-doc' },
        );
        checkOutput('PreToolUse(deny-state)', stateRes, (o) =>
          o.decision === 'deny' ? null : `expected deny on .swarmz/manifest.json, got ${JSON.stringify(o)}`,
        );
      } else {
        failures.push('PreToolUse command missing from hooks.json');
      }

      if (postCmd) {
        const postRes = await runHookFixture(
          rootDir,
          postCmd,
          { toolCall: { name: 'edit_file', args: { Path: 'src/allowed.ts' } }, cwd: tmpRepo },
          { SWARMZ_AGENT: 'worker-doc' },
        );
        checkOutput('PostToolUse', postRes, (o) =>
          Object.keys(o).length === 0 ? null : `expected {}, got ${JSON.stringify(o)}`,
        );
      } else {
        failures.push('PostToolUse command missing from hooks.json');
      }

      if (stopCmd) {
        const stopGuardRes = await runHookFixture(
          rootDir,
          stopCmd,
          { continuationActive: true, terminationReason: 'NO_TOOL_CALL', cwd: tmpRepo },
          { SWARMZ_AGENT: 'worker-doc' },
        );
        checkOutput('Stop(continuationActive)', stopGuardRes, (o) =>
          o.decision === 'allow' ? null : `expected allow when continuationActive=true, got ${JSON.stringify(o)}`,
        );

        const stopContRes = await runHookFixture(
          rootDir,
          stopCmd,
          { continuationActive: false, terminationReason: 'NO_TOOL_CALL', cwd: tmpRepo },
          { SWARMZ_AGENT: 'worker-doc' },
        );
        checkOutput('Stop(unverified)', stopContRes, (o) =>
          o.decision === 'continue' ? null : `expected continue for unverified task, got ${JSON.stringify(o)}`,
        );
      } else {
        failures.push('Stop command missing from hooks.json');
      }

      if (failures.length > 0) {
        push('hooks-schema', 'fail', failures.join('; '));
      } else {
        push('hooks-schema', 'pass', 'All 6 synthetic hook fixture checks passed (strict camelCase)');
      }
    } finally {
      fs.rmSync(tmpRepo, { recursive: true, force: true });
    }
  } else {
    push('hooks-schema', 'warn', 'Skipped hook fixture execution');
  }

  // 6. plugin-manifest
  const pluginPath = path.join(rootDir, 'plugin.json');
  if (fs.existsSync(pluginPath) || checkPlugin) {
    if (!fs.existsSync(pluginPath)) {
      push('plugin-manifest', 'fail', 'Missing plugin.json (--check-plugin specified)');
    } else {
      try {
        const manifest = JSON.parse(await fs.promises.readFile(pluginPath, 'utf8'));
        const unknown = Object.keys(manifest).filter((k) => !ALLOWED_PLUGIN_KEYS.has(k));
        if (unknown.length > 0) {
          push(
            'plugin-manifest',
            'fail',
            `Unknown top-level key(s) in plugin.json: ${unknown.join(', ')}`,
          );
        } else if (
          manifest.suggestedPrompts &&
          (!Array.isArray(manifest.suggestedPrompts) || manifest.suggestedPrompts.length !== 3)
        ) {
          push('plugin-manifest', 'fail', 'plugin.json suggestedPrompts must contain exactly 3 items');
        } else if (manifest.logo && !fs.existsSync(path.join(rootDir, manifest.logo))) {
          push('plugin-manifest', 'fail', `plugin.json logo missing at ${manifest.logo}`);
        } else {
          push('plugin-manifest', 'pass', 'plugin.json valid');
        }
      } catch (err) {
        push('plugin-manifest', 'fail', `Invalid plugin.json: ${err?.message ?? String(err)}`);
      }
    }
  } else {
    push('plugin-manifest', 'pass', 'No plugin.json present (Phase 4 optional)');
  }

  // 7. duplicate-names
  const scanRoots = [
    path.join(os.homedir(), '.gemini', 'config', 'plugins'),
    path.join(repoDir, '.agents', 'plugins'),
  ];
  const foundSwarmz = [];
  for (const dir of scanRoots) {
    try {
      for (const entry of await fs.promises.readdir(dir)) {
        const mp = path.join(dir, entry, 'plugin.json');
        if (fs.existsSync(mp)) {
          const data = JSON.parse(await fs.promises.readFile(mp, 'utf8'));
          if (data?.name === 'swarmz') foundSwarmz.push(mp);
        }
      }
    } catch {
      // Root not present or unreadable
    }
  }
  if (foundSwarmz.length > 1) {
    push('duplicate-names', 'warn', `Duplicate swarmz plugins found: ${foundSwarmz.join(', ')}`);
  } else {
    push('duplicate-names', 'pass', 'No duplicate swarmz plugin names detected');
  }

  // 8. cli-drivers (informational)
  const bins = ['claude', 'codex', 'gemini', 'opencode', 'tmux'];
  const foundBins = [];
  for (const b of bins) {
    if (await whichExists(b)) foundBins.push(b);
  }
  push(
    'cli-drivers',
    foundBins.length > 0 ? 'pass' : 'warn',
    foundBins.length > 0
      ? `Detected on PATH: ${foundBins.join(', ')}`
      : 'None of claude/codex/gemini/opencode/tmux detected on PATH (optional)',
  );

  const summary = {
    pass: checks.filter((c) => c.status === 'pass').length,
    warn: checks.filter((c) => c.status === 'warn').length,
    fail: checks.filter((c) => c.status === 'fail').length,
  };
  return { ok: summary.fail === 0, checks, summary };
}

async function cliMain() {
  const { values } = parseArgs({
    options: {
      repo: { type: 'string' },
      'root-dir': { type: 'string' },
      'check-plugin': { type: 'boolean', default: false },
      json: { type: 'boolean', default: false },
      strict: { type: 'boolean', default: false },
    },
    strict: false,
  });

  const repoDir = values.repo ? path.resolve(values.repo) : process.cwd();
  const rootDir = values['root-dir'] ? path.resolve(values['root-dir']) : repoDir;
  const result = await runDoctor({
    rootDir,
    repoDir,
    checkPlugin: Boolean(values['check-plugin']),
  });

  if (values.json) {
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  } else {
    for (const c of result.checks) {
      const icon = c.status === 'pass' ? 'PASS' : c.status === 'warn' ? 'WARN' : 'FAIL';
      process.stdout.write(`[${icon}] ${c.name}: ${c.detail}\n`);
    }
    process.stdout.write(
      `\nSummary: ${result.summary.pass} pass, ${result.summary.warn} warn, ${result.summary.fail} fail\n`,
    );
  }

  if (!result.ok || (values.strict && result.summary.warn > 0)) {
    process.exitCode = 1;
  }
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  cliMain().catch((err) => {
    process.stderr.write(`doctor error: ${err?.message ?? String(err)}\n`);
    process.exitCode = 1;
  });
}
