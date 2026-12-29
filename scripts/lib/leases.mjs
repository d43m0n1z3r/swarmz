export class LeasePathError extends Error {
  constructor(rawPath, reason) {
    super(`Invalid lease path "${rawPath}": ${reason}`);
    this.name = 'LeasePathError';
    this.code = 'LEASE_PATH_ERROR';
    this.rawPath = rawPath;
  }
}

export function normalizeLeasePath(rawPath) {
  if (typeof rawPath !== 'string') {
    throw new LeasePathError(String(rawPath), 'path must be a string');
  }
  let p = rawPath.trim();
  if (p.length === 0) {
    throw new LeasePathError(rawPath, 'path cannot be empty');
  }
  if (p.includes('\0')) {
    throw new LeasePathError(rawPath, 'path contains NUL byte');
  }
  // Convert Windows separators to POSIX /
  p = p.replace(/\\/g, '/');

  // Reject absolute POSIX or Windows drive paths
  if (p.startsWith('/') || /^[a-zA-Z]:\//.test(p) || /^[a-zA-Z]:$/.test(p)) {
    throw new LeasePathError(rawPath, 'absolute paths are not allowed');
  }

  // Collapse duplicate slashes
  p = p.replace(/\/+/g, '/');

  // Strip leading ./
  while (p.startsWith('./')) {
    p = p.slice(2);
  }

  // Strip trailing slash except if somehow root
  if (p.length > 1 && p.endsWith('/')) {
    p = p.replace(/\/+$/, '');
  }

  const rawSegments = p.split('/');
  const out = [];
  for (const seg of rawSegments) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') {
      throw new LeasePathError(rawPath, 'parent directory traversal (..) is not allowed');
    }
    out.push(seg);
  }

  if (out.length === 0) {
    throw new LeasePathError(rawPath, 'path resolves to empty');
  }
  return out.join('/');
}

function escapeRegExpChar(ch) {
  return ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
}

export function globToRegExp(globPattern) {
  const normalized = normalizeLeasePath(globPattern);
  let re = '^';
  let i = 0;

  while (i < normalized.length) {
    if (normalized[i] === '*' && normalized[i + 1] === '*') {
      if (normalized[i + 2] === '/') {
        // "**/": zero or more directories
        re += '(?:.*/)?';
        i += 3;
      } else if (i > 0 && normalized[i - 1] === '/' && i + 2 === normalized.length) {
        // trailing "/**" already had "/" emitted; make slash+rest optional
        re = re.slice(0, -1) + '(?:/.*)?';
        i += 2;
      } else {
        re += '.*';
        i += 2;
      }
      continue;
    }
    if (normalized[i] === '*') {
      re += '[^/]*';
      i += 1;
      continue;
    }
    if (normalized[i] === '?') {
      re += '[^/]';
      i += 1;
      continue;
    }
    re += escapeRegExpChar(normalized[i]);
    i += 1;
  }

  re += '$';
  return new RegExp(re);
}

export function matchesLease(filePath, leasePattern) {
  const normFile = normalizeLeasePath(filePath);
  const normPattern = normalizeLeasePath(leasePattern);
  if (normFile === normPattern) return true;
  return globToRegExp(normPattern).test(normFile);
}

function segmentsCanOverlap(segA, segB) {
  // Conservative single-segment glob overlap test (exact, *, ?)
  const memo = new Map();
  function match(i, j) {
    const key = `${i}:${j}`;
    if (memo.has(key)) return memo.get(key);
    let res = false;
    if (i === segA.length && j === segB.length) {
      res = true;
    } else if (i < segA.length && segA[i] === '*') {
      res = match(i + 1, j) || (j < segB.length && match(i, j + 1));
    } else if (j < segB.length && segB[j] === '*') {
      res = match(i, j + 1) || (i < segA.length && match(i + 1, j));
    } else if (i < segA.length && j < segB.length) {
      if (segA[i] === '?' || segB[j] === '?' || segA[i] === segB[j]) {
        res = match(i + 1, j + 1);
      }
    }
    memo.set(key, res);
    return res;
  }
  return match(0, 0);
}

export function leasesOverlap(patternA, patternB) {
  const a = normalizeLeasePath(patternA);
  const b = normalizeLeasePath(patternB);
  if (a === b) return true;

  // Quick concrete cross-match checks
  if (!/[*?]/.test(a) && matchesLease(a, b)) return true;
  if (!/[*?]/.test(b) && matchesLease(b, a)) return true;

  const segsA = a.split('/');
  const segsB = b.split('/');
  const memo = new Map();

  function overlap(i, j) {
    const key = `${i}:${j}`;
    if (memo.has(key)) return memo.get(key);
    let res = false;

    if (i === segsA.length && j === segsB.length) {
      res = true;
    } else if (i < segsA.length && segsA[i] === '**') {
      // ** matches 0 segments or >= 1 segment of segsB
      res = overlap(i + 1, j) || (j < segsB.length && overlap(i, j + 1));
    } else if (j < segsB.length && segsB[j] === '**') {
      res = overlap(i, j + 1) || (i < segsA.length && overlap(i + 1, j));
    } else if (i < segsA.length && j < segsB.length) {
      if (segmentsCanOverlap(segsA[i], segsB[j])) {
        res = overlap(i + 1, j + 1);
      }
    }

    memo.set(key, res);
    return res;
  }

  return overlap(0, 0);
}

export function findLeaseConflicts(leasesA = [], leasesB = []) {
  const conflicts = [];
  for (const a of leasesA) {
    for (const b of leasesB) {
      if (leasesOverlap(a, b)) {
        conflicts.push({ a: normalizeLeasePath(a), b: normalizeLeasePath(b) });
      }
    }
  }
  return conflicts;
}

function isIsolatedMode(task) {
  const mode = task?.isolation?.mode;
  return mode === 'branch' || mode === 'worktree';
}

export function checkTaskLeaseClaim(candidateTask, activeTasks = []) {
  const candidateLeases = Array.isArray(candidateTask?.leases) ? candidateTask.leases : [];
  if (candidateLeases.length === 0) {
    return { allowed: true, conflicts: [] };
  }

  const conflicts = [];
  for (const active of activeTasks) {
    if (!active || active.id === candidateTask?.id) continue;
    const activeLeases = Array.isArray(active.leases) ? active.leases : [];
    if (activeLeases.length === 0) continue;

    // Isolated worktrees/branches permit overlapping edits safely
    if (isIsolatedMode(candidateTask) && isIsolatedMode(active)) {
      continue;
    }

    const pairs = findLeaseConflicts(candidateLeases, activeLeases);
    for (const pair of pairs) {
      conflicts.push({
        withTaskId: active.id,
        a: pair.a,
        b: pair.b,
      });
    }
  }

  return {
    allowed: conflicts.length === 0,
    conflicts,
  };
}

export function buildOverlapMatrix(tasks = []) {
  const matrix = [];
  for (let i = 0; i < tasks.length; i++) {
    for (let j = i + 1; j < tasks.length; j++) {
      const taskA = tasks[i];
      const taskB = tasks[j];
      const sameWave = (taskA.wave ?? 1) === (taskB.wave ?? 1);
      const conflicts = findLeaseConflicts(taskA.leases ?? [], taskB.leases ?? []);
      let resolution = 'disjoint';
      if (conflicts.length > 0) {
        resolution = isIsolatedMode(taskA) && isIsolatedMode(taskB)
          ? 'ok_isolated'
          : 'serialize_or_isolate';
      }
      matrix.push({
        taskA: taskA.id,
        taskB: taskB.id,
        sameWave,
        conflicts,
        resolution,
      });
    }
  }
  return matrix;
}

export function auditDiffAgainstLeases(changedFiles = [], leases = []) {
  const normalizedLeases = Array.isArray(leases) ? leases.map((l) => normalizeLeasePath(l)) : [];
  const inLease = [];
  const outOfLease = [];

  for (const rawFile of changedFiles) {
    let normFile;
    try {
      normFile = normalizeLeasePath(rawFile);
    } catch {
      outOfLease.push(rawFile);
      continue;
    }

    if (normalizedLeases.length === 0) {
      outOfLease.push(normFile);
      continue;
    }

    const matched = normalizedLeases.some((pattern) => matchesLease(normFile, pattern));
    if (matched) {
      inLease.push(normFile);
    } else {
      outOfLease.push(normFile);
    }
  }

  return { inLease, outOfLease };
}
