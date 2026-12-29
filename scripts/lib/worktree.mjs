import fs from 'node:fs';
import path from 'node:path';
import { execFile as execFileCb } from 'node:child_process';
import { promisify } from 'node:util';
import { isSafeId, SWARMZ_DIR } from './state-store.mjs';

const execFile = promisify(execFileCb);

export const DEFAULT_MAX_DIFF_BYTES = 524288; // 512 KiB (under 1 MiB MCP App cap)

function sanitizeBranchSegment(value) {
  return String(value).replace(/[^a-zA-Z0-9._-]/g, '-').slice(0, 40);
}

async function runGit(args, cwd) {
  try {
    const { stdout, stderr } = await execFile('git', args, {
      cwd,
      maxBuffer: 20 * 1024 * 1024,
      windowsHide: true,
    });
    return { stdout, stderr };
  } catch (err) {
    const detail = (err?.stderr || err?.stdout || err?.message || '').trim();
    const wrapped = new Error(`git ${args.join(' ')} failed: ${detail}`);
    wrapped.code = err?.code ?? 'GIT_ERROR';
    wrapped.stderr = err?.stderr ?? '';
    wrapped.stdout = err?.stdout ?? '';
    throw wrapped;
  }
}

export async function ensureGitRepo(repoRoot) {
  const resolved = path.resolve(repoRoot);
  const { stdout: topLevel } = await runGit(['rev-parse', '--show-toplevel'], resolved);
  const actualRoot = topLevel.trim();

  let baseCommit;
  try {
    const { stdout } = await runGit(['rev-parse', 'HEAD'], actualRoot);
    baseCommit = stdout.trim();
  } catch {
    throw new Error(
      `Repository at ${actualRoot} has no commits yet. Create at least one commit before using git worktrees with swarmz.`,
    );
  }

  let baseBranch = 'HEAD';
  try {
    const { stdout } = await runGit(['rev-parse', '--abbrev-ref', 'HEAD'], actualRoot);
    const branch = stdout.trim();
    if (branch) baseBranch = branch;
  } catch {
    baseBranch = 'HEAD';
  }

  return { repoRoot: actualRoot, baseBranch, baseCommit };
}

export async function ensureGitInfoExclude(repoRoot, pattern = '.swarmz/') {
  const { stdout: commonDirRaw } = await runGit(['rev-parse', '--git-common-dir'], repoRoot);
  const commonDir = path.resolve(repoRoot, commonDirRaw.trim());
  const infoDir = path.join(commonDir, 'info');
  const excludePath = path.join(infoDir, 'exclude');

  await fs.promises.mkdir(infoDir, { recursive: true });
  let existing = '';
  try {
    existing = await fs.promises.readFile(excludePath, 'utf8');
  } catch (err) {
    if (err?.code !== 'ENOENT') throw err;
  }

  const lines = existing.split(/\r?\n/);
  if (lines.includes(pattern)) {
    return { updated: false, excludePath };
  }

  const sep = existing.length === 0 || existing.endsWith('\n') ? '' : '\n';
  await fs.promises.writeFile(excludePath, `${existing}${sep}${pattern}\n`, 'utf8');
  return { updated: true, excludePath };
}

export function getWorktreePath(repoRoot, taskId) {
  if (!isSafeId(taskId)) {
    throw new Error(`Invalid taskId for worktree path: ${JSON.stringify(taskId)}`);
  }
  return path.join(path.resolve(repoRoot), SWARMZ_DIR, 'worktrees', taskId);
}

export function getWorktreeBranch(runId, taskId) {
  if (!isSafeId(taskId)) {
    throw new Error(`Invalid taskId for worktree branch: ${JSON.stringify(taskId)}`);
  }
  const shortRunId = sanitizeBranchSegment(runId).slice(0, 24) || 'run';
  return `swarmz/${shortRunId}/${taskId}`;
}

export async function createWorktree(repoRoot, { runId, taskId, baseCommit }) {
  if (!isSafeId(taskId)) {
    throw new Error(`Invalid taskId for worktree: ${JSON.stringify(taskId)}`);
  }
  const worktreePath = getWorktreePath(repoRoot, taskId);
  const branch = getWorktreeBranch(runId, taskId);

  await ensureGitInfoExclude(repoRoot, `${SWARMZ_DIR}/`);

  // Idempotent check if worktree already exists
  try {
    await fs.promises.access(worktreePath);
    const { stdout } = await runGit(['rev-parse', '--abbrev-ref', 'HEAD'], worktreePath);
    if (stdout.trim() === branch) {
      return { worktreePath, branch, created: false };
    }
    throw new Error(
      `Worktree path ${worktreePath} already exists on branch "${stdout.trim()}" (expected "${branch}")`,
    );
  } catch (err) {
    if (err?.code !== 'ENOENT') throw err;
  }

  await fs.promises.mkdir(path.dirname(worktreePath), { recursive: true });
  await runGit(['worktree', 'add', '-b', branch, worktreePath, baseCommit || 'HEAD'], repoRoot);
  return { worktreePath, branch, created: true };
}

function isSwarmzInternal(filePath) {
  const norm = filePath.replace(/\\/g, '/');
  return norm === SWARMZ_DIR || norm.startsWith(`${SWARMZ_DIR}/`);
}

export async function getWorktreeStatus(worktreePath, baseCommit = 'HEAD') {
  const added = [];
  const modified = [];
  const deleted = [];
  const untracked = [];

  const { stdout: diffOut } = await runGit(['diff', '--name-status', baseCommit], worktreePath);
  for (const line of diffOut.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const parts = line.split('\t');
    const code = parts[0]?.[0];
    const file = parts[parts.length - 1];
    if (!file || isSwarmzInternal(file)) continue;
    const norm = file.replace(/\\/g, '/');
    if (code === 'A') {
      added.push(norm);
    } else if (code === 'D') {
      deleted.push(norm);
    } else {
      modified.push(norm);
    }
  }

  const { stdout: untrackedOut } = await runGit(
    ['ls-files', '--others', '--exclude-standard'],
    worktreePath,
  );
  for (const line of untrackedOut.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || isSwarmzInternal(trimmed)) continue;
    const norm = trimmed.replace(/\\/g, '/');
    untracked.push(norm);
    if (!added.includes(norm)) added.push(norm);
  }

  const allChanged = [...new Set([...added, ...modified, ...deleted])].sort();
  return {
    added: added.sort(),
    modified: modified.sort(),
    deleted: deleted.sort(),
    untracked: untracked.sort(),
    allChanged,
    counts: {
      added: added.length,
      modified: modified.length,
      deleted: deleted.length,
    },
  };
}

export async function getWorktreeDiff(
  worktreePath,
  baseCommit = 'HEAD',
  { file, offset = 0, maxBytes = DEFAULT_MAX_DIFF_BYTES } = {},
) {
  const args = ['diff', baseCommit];

  if (file !== undefined && file !== null) {
    if (typeof file !== 'string' || file.includes('\0')) {
      throw new Error('Invalid diff file path');
    }
    const realRoot = await fs.promises.realpath(worktreePath);
    const candidate = path.resolve(realRoot, file);
    let realTarget;
    try {
      realTarget = await fs.promises.realpath(candidate);
    } catch {
      realTarget = candidate;
    }
    const relative = path.relative(realRoot, realTarget);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      throw new Error(`Diff file path escapes worktree root: ${file}`);
    }
    args.push('--', relative.replace(/\\/g, '/'));
  }

  const { stdout } = await runGit(args, worktreePath);
  const status = await getWorktreeStatus(worktreePath, baseCommit);

  const buf = Buffer.from(stdout, 'utf8');
  const totalBytes = buf.length;
  const safeOffset = Math.max(0, Math.min(offset, totalBytes));
  const safeMax = Math.max(1, maxBytes);
  const end = Math.min(totalBytes, safeOffset + safeMax);
  const diff = buf.subarray(safeOffset, end).toString('utf8');
  const truncated = end < totalBytes;

  return {
    diff,
    files: status.allChanged,
    totalBytes,
    nextOffset: truncated ? end : null,
    truncated,
  };
}

export async function removeWorktree(
  repoRoot,
  taskId,
  { force = false, allowAutoCleanup = false } = {},
) {
  if (!isSafeId(taskId)) {
    throw new Error(`Invalid taskId for worktree removal: ${JSON.stringify(taskId)}`);
  }
  const worktreePath = getWorktreePath(repoRoot, taskId);
  try {
    await fs.promises.access(worktreePath);
  } catch {
    return { removed: false, reason: 'NOT_FOUND' };
  }

  const status = await getWorktreeStatus(worktreePath, 'HEAD');
  if (status.allChanged.length > 0 && !force) {
    return { removed: false, reason: 'DIRTY_WORKTREE' };
  }
  if (!force && !allowAutoCleanup && status.allChanged.length > 0) {
    return { removed: false, reason: 'AUTO_CLEANUP_DISABLED' };
  }

  const args = ['worktree', 'remove'];
  if (force) args.push('--force');
  args.push(worktreePath);
  await runGit(args, repoRoot);
  return { removed: true, reason: 'REMOVED' };
}
