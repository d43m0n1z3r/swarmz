import fs from 'node:fs';
import path from 'node:path';
import { execFile as execFileCb, spawn as nodeSpawn } from 'node:child_process';
import { promisify } from 'node:util';
import {
  createNormalizedEvent,
  detectQuotaError,
  normalizeUsage,
  validateDriver,
} from './base.mjs';
import { claudeDriver } from './drivers/claude.mjs';
import { codexDriver } from './drivers/codex.mjs';
import { geminiDriver } from './drivers/gemini.mjs';
import { opencodeDriver } from './drivers/opencode.mjs';
import { appendEvent, getSwarmzPaths, isProcessAlive, upsertAgent } from '../state-store.mjs';
import { auditDiffAgainstLeases } from '../leases.mjs';
import { getWorktreeStatus } from '../worktree.mjs';

const execFile = promisify(execFileCb);

export const DRIVER_REGISTRY = Object.freeze({
  claude: validateDriver(claudeDriver),
  codex: validateDriver(codexDriver),
  gemini: validateDriver(geminiDriver),
  opencode: validateDriver(opencodeDriver),
});

export function getDriver(driverId, registry = DRIVER_REGISTRY) {
  const driver = registry?.[driverId];
  if (!driver) {
    throw new Error(
      `Unknown CLI driver "${driverId}". Available drivers: ${Object.keys(registry ?? {}).join(', ')}`,
    );
  }
  return validateDriver(driver);
}

export function resolveRoleRoute(role, roleRouting = {}, defaultDriver = 'claude') {
  const entry = roleRouting && typeof roleRouting === 'object' ? roleRouting[role] : null;
  if (typeof entry === 'string') {
    return {
      driverId: entry,
      model: null,
      fallbackToTmux: false,
    };
  }
  if (entry && typeof entry === 'object') {
    return {
      driverId: entry.driver ?? entry.driverId ?? defaultDriver,
      model: entry.model ?? null,
      fallbackToTmux: Boolean(entry.fallbackToTmux ?? entry.useTmux),
    };
  }
  return {
    driverId: defaultDriver,
    model: null,
    fallbackToTmux: false,
  };
}

export function buildWorkerPrompt({
  task,
  role = 'worker',
  artifactPaths = {},
  upstreamArtifacts = [],
} = {}) {
  const lines = [
    `Role: ${role}`,
    `Task ID: ${task?.id ?? 'unknown'}`,
    `Goal: ${task?.title ?? ''}`,
  ];
  const leases = Array.isArray(task?.leases) ? task.leases : [];
  if (leases.length > 0) {
    lines.push(`Allowed file leases: ${leases.join(', ')}`);
  } else {
    lines.push('Allowed file leases: NONE (read-only task)');
  }
  if (Array.isArray(upstreamArtifacts) && upstreamArtifacts.length > 0) {
    lines.push(`Upstream artifacts: ${upstreamArtifacts.join(', ')}`);
  }
  if (task?.verification?.command) {
    lines.push(`Verification command: ${task.verification.command}`);
  }
  if (artifactPaths?.completion) {
    lines.push(`Emit completion artifact to: ${artifactPaths.completion}`);
  }
  lines.push('Report concise summary, changed files, verification status, and gotchas.');
  return lines.join('\n');
}

export async function isTmuxAvailable() {
  try {
    await execFile('tmux', ['-V'], { windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

async function binaryExists(binary) {
  const cmd = process.platform === 'win32' ? 'where' : 'which';
  try {
    await execFile(cmd, [binary], { windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

function sanitizeSessionSegment(value) {
  return String(value ?? 'x').replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 24);
}

function mergeUsage({ prior, incoming, scope, driverUsageMode }) {
  const useCumulative = scope === 'cumulative' || (scope === undefined && driverUsageMode === 'cumulative');
  if (useCumulative) {
    return normalizeUsage({
      input_tokens: incoming.input_tokens || prior.input_tokens,
      output_tokens: incoming.output_tokens || prior.output_tokens,
      cache_read_tokens: incoming.cache_read_tokens || prior.cache_read_tokens,
      cost_usd: incoming.cost_usd !== null ? incoming.cost_usd : prior.cost_usd,
      steps: Math.max(prior.steps, incoming.steps),
    });
  }
  const hasCost = prior.cost_usd !== null || incoming.cost_usd !== null;
  return normalizeUsage({
    input_tokens: prior.input_tokens + incoming.input_tokens,
    output_tokens: prior.output_tokens + incoming.output_tokens,
    cache_read_tokens: prior.cache_read_tokens + incoming.cache_read_tokens,
    cost_usd: hasCost ? (prior.cost_usd ?? 0) + (incoming.cost_usd ?? 0) : null,
    steps: prior.steps + (incoming.steps || 1),
  });
}

function shellEscape(arg) {
  return `'${String(arg).replace(/'/g, `'\\''`)}'`;
}

export function createCliWorktreeAdapter({
  repoRoot,
  spawnFn = nodeSpawn,
  tmuxFn = null,
  drivers = DRIVER_REGISTRY,
} = {}) {
  const processes = new Map();

  const adapter = {
    id: 'portable-cli-worktree',

    async detectInstalledDrivers() {
      const results = [];
      for (const [id, driver] of Object.entries(drivers)) {
        const available = await binaryExists(driver.binary);
        results.push({ id, binary: driver.binary, available });
      }
      return results;
    },

    getAttachCommand(handle) {
      if (!handle) return null;
      if (handle.tmux_session) {
        return `tmux attach-session -t ${handle.tmux_session}`;
      }
      if (handle.tmux_pane) {
        return `tmux select-pane -t ${handle.tmux_pane}`;
      }
      return null;
    },

    async spawnWorker({
      runId = 'run',
      task,
      agentName,
      role = 'worker',
      driverId = 'claude',
      model = null,
      worktreePath,
      brief,
      useTmux = false,
      extraArgs = [],
      env = process.env,
    }) {
      const driver = getDriver(driverId, drivers);
      const args = driver.buildArgs({ prompt: brief, model, cwd: worktreePath, extraArgs });
      const paths = getSwarmzPaths(repoRoot);
      const taskId = task?.id ?? 'task';
      const artifactDir = path.join(paths.artifactsDir, taskId);
      await fs.promises.mkdir(artifactDir, { recursive: true });
      const stdoutLogPath = path.join(artifactDir, 'stdout.log');

      const wantsTmux = Boolean(useTmux || !driver.supportsStreamJson);
      let tmuxAvailable = false;
      if (wantsTmux) {
        if (tmuxFn) {
          tmuxAvailable = await tmuxFn({ action: 'check' }).then((r) => Boolean(r?.available ?? r)).catch(() => false);
        } else {
          tmuxAvailable = await isTmuxAvailable();
        }
      }

      if (wantsTmux && tmuxAvailable) {
        const sessionName = `swarmz-${sanitizeSessionSegment(runId)}-${sanitizeSessionSegment(agentName)}`;
        const fullCmd = `${shellEscape(driver.binary)} ${args.map(shellEscape).join(' ')} | tee ${shellEscape(stdoutLogPath)}`;
        let paneId = null;

        if (tmuxFn) {
          const res = await tmuxFn({
            action: 'new-session',
            sessionName,
            cwd: worktreePath,
            command: fullCmd,
            stdoutLogPath,
          });
          paneId = res?.paneId ?? null;
        } else {
          await execFile(
            'tmux',
            ['new-session', '-d', '-s', sessionName, '-c', worktreePath, 'sh', '-c', fullCmd],
            { windowsHide: true },
          );
          const { stdout } = await execFile(
            'tmux',
            ['display-message', '-t', sessionName, '-p', '#{pane_id}'],
            { windowsHide: true },
          );
          paneId = stdout.trim() || null;
        }

        const handle = {
          adapter: adapter.id,
          driver: driver.id,
          conversation_id: null,
          pid: null,
          tmux_pane: paneId,
          tmux_session: sessionName,
          stdout_log_path: stdoutLogPath,
        };
        return { handle, child: null, driver, tmuxWarning: null };
      }

      let tmuxWarning = null;
      if (wantsTmux && !tmuxAvailable) {
        tmuxWarning = `tmux was requested for driver "${driver.id}" but tmux is not available; falling back to headless subprocess.`;
      }

      const child = spawnFn(driver.binary, args, {
        cwd: worktreePath,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      const handle = {
        adapter: adapter.id,
        driver: driver.id,
        conversation_id: null,
        pid: child?.pid ?? null,
        tmux_pane: null,
        tmux_session: null,
        stdout_log_path: stdoutLogPath,
      };
      if (child?.pid) {
        processes.set(child.pid, { child, exitCode: null, exited: false });
        child.once('close', (code) => {
          const entry = processes.get(child.pid);
          if (entry) {
            entry.exitCode = code;
            entry.exited = true;
          }
        });
      }
      return { handle, child, driver, tmuxWarning };
    },

    async pollWorker(handle) {
      if (!handle) return { alive: false, exitCode: null, tmuxPane: null };
      if (handle.tmux_session) {
        if (tmuxFn) {
          const res = await tmuxFn({ action: 'poll', sessionName: handle.tmux_session });
          return {
            alive: Boolean(res?.alive),
            exitCode: res?.exitCode ?? null,
            tmuxPane: handle.tmux_pane ?? null,
          };
        }
        try {
          await execFile('tmux', ['has-session', '-t', handle.tmux_session], { windowsHide: true });
          return { alive: true, exitCode: null, tmuxPane: handle.tmux_pane ?? null };
        } catch {
          return { alive: false, exitCode: 0, tmuxPane: handle.tmux_pane ?? null };
        }
      }

      const entry = handle.pid ? processes.get(handle.pid) : null;
      if (entry) {
        return {
          alive: !entry.exited,
          exitCode: entry.exitCode,
          tmuxPane: null,
        };
      }
      return {
        alive: handle.pid ? isProcessAlive(handle.pid) : false,
        exitCode: null,
        tmuxPane: null,
      };
    },

    async stopWorker(handle, { signal = 'SIGTERM', graceMs = 3000 } = {}) {
      if (!handle) return { stopped: true };
      if (handle.tmux_session) {
        if (tmuxFn) {
          await tmuxFn({ action: 'kill-session', sessionName: handle.tmux_session });
          return { stopped: true };
        }
        try {
          await execFile('tmux', ['kill-session', '-t', handle.tmux_session], { windowsHide: true });
        } catch {
          // Session may already have ended
        }
        return { stopped: true };
      }

      if (!handle.pid) return { stopped: true };
      const entry = processes.get(handle.pid);
      if (entry?.exited) return { stopped: true };

      try {
        process.kill(handle.pid, signal);
      } catch {
        return { stopped: true };
      }

      const deadline = Date.now() + graceMs;
      while (Date.now() < deadline) {
        if (entry?.exited || !isProcessAlive(handle.pid)) {
          return { stopped: true };
        }
        await new Promise((resolve) => setTimeout(resolve, 25));
      }

      try {
        process.kill(handle.pid, 'SIGKILL');
      } catch {
        // Already exited
      }
      return { stopped: true };
    },

    async runTask({
      runId = 'run',
      task,
      agentName,
      role = 'worker',
      route,
      worktreePath,
      brief,
      baseCommit = 'HEAD',
      useTmux = false,
      env = process.env,
    }) {
      const driverId = route?.driverId ?? route?.driver ?? 'claude';
      const model = route?.model ?? null;
      const shouldUseTmux = Boolean(useTmux || route?.fallbackToTmux);
      const taskId = task?.id ?? null;

      const { handle, child, driver, tmuxWarning } = await adapter.spawnWorker({
        runId,
        task,
        agentName,
        role,
        driverId,
        model,
        worktreePath,
        brief,
        useTmux: shouldUseTmux,
        env,
      });

      // Attach stream/exit listeners immediately so fast-exiting workers cannot lose events during async setup
      let spawnError = null;
      let exitCode = 0;
      let childClosed = !child;
      const stderrChunks = [];
      let stdoutRemainder = '';
      const lineQueue = [];
      let resolveClose;
      const closePromise = child
        ? new Promise((resolve) => {
            resolveClose = resolve;
          })
        : Promise.resolve();

      if (child) {
        if (child.stdout) {
          child.stdout.on('data', (chunk) => {
            stdoutRemainder += chunk.toString('utf8');
            const parts = stdoutRemainder.split(/\r?\n/);
            stdoutRemainder = parts.pop() ?? '';
            for (const part of parts) lineQueue.push(part);
          });
        }
        if (child.stderr) {
          child.stderr.on('data', (chunk) => {
            const str = chunk.toString('utf8');
            stderrChunks.push(str);
          });
        }
        child.once('error', (err) => {
          spawnError = err;
          exitCode = err?.code === 'ENOENT' ? 127 : 1;
          childClosed = true;
          resolveClose();
        });
        child.once('close', (code) => {
          exitCode = typeof code === 'number' ? code : exitCode;
          childClosed = true;
          resolveClose();
        });
      }

      if (tmuxWarning) {
        await appendEvent(
          repoRoot,
          createNormalizedEvent({
            type: 'warning',
            actor: 'system',
            taskId,
            provenance: 'system',
            data: { code: 'TMUX_UNAVAILABLE', message: tmuxWarning, driver: driver.id },
          }),
        );
      }

      await upsertAgent(repoRoot, {
        name: agentName,
        role,
        model: model ?? driver.id,
        status: 'running',
        current_task_id: taskId,
        activity: {
          label: `Running ${driver.id} worker`,
          started_at: new Date().toISOString(),
          is_active_step: true,
        },
        isolation: {
          mode: task?.isolation?.mode ?? 'branch',
          branch: task?.isolation?.branch ?? null,
          worktree_path: worktreePath,
        },
        handle,
        usage: normalizeUsage({}),
        error: null,
      });

      let usage = normalizeUsage({});
      let quotaError = false;
      let lastSeq = null;
      let stderrTail = '';
      let lastMessage = '';

      // In tmux mode without an attached pipe, return handle immediately
      if (!child) {
        return {
          handle,
          attachCommand: adapter.getAttachCommand(handle),
          exitCode: null,
          usage,
          quotaError: false,
          outOfLease: [],
          lastMessage: '',
        };
      }

      const processLine = async (rawLine) => {
        const parsed = driver.parseLine(rawLine);
        if (!parsed || parsed.kind === 'empty') return;

        if (parsed.sessionId && !handle.conversation_id) {
          handle.conversation_id = parsed.sessionId;
        }
        if (parsed.isQuotaError) {
          quotaError = true;
        }
        if (parsed.usage) {
          usage = mergeUsage({
            prior: usage,
            incoming: parsed.usage,
            scope: parsed.usageScope,
            driverUsageMode: driver.usageMode,
          });
          const ev = await appendEvent(
            repoRoot,
            createNormalizedEvent({
              type: 'usage_snapshot',
              actor: agentName,
              taskId,
              provenance: 'system',
              data: { ...usage, driver: driver.id, model: model ?? null },
            }),
          );
          lastSeq = ev.seq;
        }

        if (parsed.kind === 'tool_step') {
          usage = { ...usage, steps: usage.steps + 1 };
          const ev = await appendEvent(
            repoRoot,
            createNormalizedEvent({
              type: 'tool_step',
              actor: agentName,
              taskId,
              provenance: 'system',
              data: {
                tool: parsed.tool,
                summary: parsed.summary,
                path: parsed.path ?? null,
                ok: parsed.ok !== false,
              },
            }),
          );
          lastSeq = ev.seq;
          await upsertAgent(repoRoot, {
            name: agentName,
            role,
            model: model ?? driver.id,
            status: 'running',
            current_task_id: taskId,
            activity: {
              label: parsed.summary || parsed.tool,
              started_at: new Date().toISOString(),
              is_active_step: true,
            },
            handle,
            usage,
            last_seq: lastSeq,
          });
        } else if (parsed.kind === 'message' || parsed.kind === 'result') {
          if (parsed.text) {
            lastMessage = parsed.text;
            const ev = await appendEvent(
              repoRoot,
              createNormalizedEvent({
                type: 'board_post',
                actor: agentName,
                taskId,
                provenance: 'agent',
                data: {
                  kind: parsed.kind === 'result' ? 'result' : 'message',
                  text: parsed.text.slice(0, 2000),
                },
              }),
            );
            lastSeq = ev.seq;
          }
          if (parsed.kind === 'result' && parsed.ok === false && exitCode === 0) {
            exitCode = 1;
          }
        } else if (parsed.kind === 'error') {
          stderrTail = `${stderrTail}\n${parsed.error}`.trim().slice(-2000);
          if (parsed.isQuotaError) quotaError = true;
        }
      };

      while (!childClosed || lineQueue.length > 0) {
        if (lineQueue.length > 0) {
          const line = lineQueue.shift();
          await processLine(line);
        } else if (!childClosed) {
          await Promise.race([closePromise, new Promise((resolve) => setTimeout(resolve, 10))]);
        }
      }

      if (stdoutRemainder.trim().length > 0) {
        const tail = stdoutRemainder;
        stdoutRemainder = '';
        await processLine(tail);
      }

      if (stderrChunks.length > 0) {
        const combinedStderr = stderrChunks.join('');
        if (detectQuotaError(combinedStderr)) quotaError = true;
        stderrTail = `${stderrTail}\n${combinedStderr}`.trim().slice(-2000);
      }

      if (spawnError) {
        let message = spawnError.message;
        if (spawnError.code === 'ENOENT') {
          const detected = await adapter.detectInstalledDrivers();
          const available = detected.filter((d) => d.available).map((d) => d.id);
          message = `CLI binary "${driver.binary}" not found (ENOENT).${available.length > 0 ? ` Available drivers: ${available.join(', ')}` : ' Install claude, codex, gemini, or opencode.'}`;
        }
        stderrTail = message;
      }

      // Deterministic git diff audit backstop (independent of hooks)
      let outOfLease = [];
      let dirtyCounts = { added: 0, modified: 0, deleted: 0 };
      if (worktreePath && fs.existsSync(path.join(worktreePath, '.git'))) {
        try {
          const status = await getWorktreeStatus(worktreePath, baseCommit);
          dirtyCounts = status.counts;
          const audit = auditDiffAgainstLeases(status.allChanged, task?.leases ?? []);
          outOfLease = audit.outOfLease;
          const ev = await appendEvent(
            repoRoot,
            createNormalizedEvent({
              type: 'diff_updated',
              actor: agentName,
              taskId,
              provenance: 'system',
              data: {
                added: status.counts.added,
                modified: status.counts.modified,
                deleted: status.counts.deleted,
                files: status.allChanged,
                out_of_lease: outOfLease,
              },
            }),
          );
          lastSeq = ev.seq;
        } catch {
          // Non-git or unreadable worktree
        }
      }

      const finalStatus = quotaError ? 'hitl_gate' : exitCode === 0 ? 'verifying' : 'failed';
      await upsertAgent(repoRoot, {
        name: agentName,
        role,
        model: model ?? driver.id,
        status: finalStatus,
        current_task_id: taskId,
        activity: {
          label: quotaError
            ? 'Quota limit reached (429)'
            : exitCode === 0
              ? 'Finished execution'
              : `Exited with code ${exitCode}`,
          started_at: new Date().toISOString(),
          is_active_step: false,
        },
        isolation: {
          mode: task?.isolation?.mode ?? 'branch',
          branch: task?.isolation?.branch ?? null,
          worktree_path: worktreePath,
          dirty_files: dirtyCounts,
        },
        handle,
        usage,
        last_seq: lastSeq,
        error:
          exitCode !== 0 || quotaError
            ? { exit_code: exitCode, stderr_tail: stderrTail, quota_error: quotaError }
            : null,
      });

      return {
        handle,
        attachCommand: adapter.getAttachCommand(handle),
        exitCode,
        usage,
        quotaError,
        outOfLease,
        dirtyCounts,
        lastMessage,
        stderrTail,
      };
    },
  };

  return adapter;
}
