import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFile as execFileCb } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import {
  atomicWriteJson,
  getSwarmzPaths,
} from '../scripts/lib/state-store.mjs';
import { auditDiffAgainstLeases } from '../scripts/lib/leases.mjs';
import { getWorktreeStatus } from '../scripts/lib/worktree.mjs';

const execFile = promisify(execFileCb);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const DEFAULT_MAX_FILE_BYTES = 65536; // 64 KiB
export const MAX_FILE_LIMIT_BYTES = 262144; // 256 KiB
export const DEFAULT_MAX_DIFF_BYTES = 131072; // 128 KiB
export const MAX_DIFF_LIMIT_BYTES = 262144; // 256 KiB
export const NARRATOR_MAX_BYTES = 65536; // 64 KiB
export const VERIFY_LOG_TAIL_BYTES = 16384; // 16 KiB
export const SSE_BACKPRESSURE_LIMIT = 2 * 1024 * 1024; // 2 MiB
export const SNAPSHOT_EVENT_LIMIT = 200;

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function isLoopbackHostHeader(hostHeader) {
  if (!hostHeader || typeof hostHeader !== 'string') return false;
  const trimmed = hostHeader.trim().toLowerCase();
  if (trimmed.startsWith('[')) {
    const closeIdx = trimmed.indexOf(']');
    if (closeIdx === -1) return false;
    return LOOPBACK_HOSTS.has(trimmed.slice(0, closeIdx + 1));
  }
  const hostOnly = trimmed.split(':')[0];
  return LOOPBACK_HOSTS.has(hostOnly);
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function hasTraversalLike(raw) {
  if (typeof raw !== 'string') return true;
  if (raw.includes('\0')) return true;
  // Check raw and repeatedly URL-decoded variants for encoded traversal
  let current = raw;
  for (let i = 0; i < 3; i++) {
    if (current.includes('\0')) return true;
    const norm = current.replace(/\\/g, '/');
    if (norm === '..' || norm.startsWith('../') || norm.includes('/../') || norm.endsWith('/..')) {
      return true;
    }
    try {
      const decoded = decodeURIComponent(current);
      if (decoded === current) break;
      current = decoded;
    } catch {
      return true;
    }
  }
  return false;
}

export async function resolveContainedPath(rawPath, allowedRoots) {
  if (typeof rawPath !== 'string' || rawPath.length === 0) {
    return { ok: false, status: 403, reason: 'invalid_path' };
  }
  if (rawPath.includes('\0') || hasTraversalLike(rawPath)) {
    return { ok: false, status: 403, reason: 'path_outside_allowed_root' };
  }

  let decoded;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return { ok: false, status: 403, reason: 'invalid_encoding' };
  }
  if (decoded.includes('\0')) {
    return { ok: false, status: 403, reason: 'path_outside_allowed_root' };
  }

  const realRoots = [];
  for (const root of allowedRoots) {
    if (!root) continue;
    try {
      realRoots.push(await fs.promises.realpath(root));
    } catch {
      // Root may not exist yet (e.g., .swarmz/ before init)
    }
  }
  if (realRoots.length === 0) {
    return { ok: false, status: 404, reason: 'root_not_found' };
  }

  const normalizedInput = decoded.replace(/\\/g, '/');
  const candidatePaths = path.isAbsolute(decoded)
    ? [path.resolve(decoded)]
    : realRoots.map((r) => path.resolve(r, normalizedInput));

  let anyExisted = false;
  for (const candidate of candidatePaths) {
    let realTarget;
    try {
      realTarget = await fs.promises.realpath(candidate);
      anyExisted = true;
    } catch (err) {
      if (err?.code === 'ENOENT' || err?.code === 'ENOTDIR') {
        continue;
      }
      return { ok: false, status: 403, reason: 'path_outside_allowed_root' };
    }

    for (const root of realRoots) {
      if (realTarget === root || realTarget.startsWith(root + path.sep)) {
        return { ok: true, realPath: realTarget, root };
      }
    }
    // Target exists (e.g., symlink pointing outside allowedRoots) -> 403
    return { ok: false, status: 403, reason: 'path_outside_allowed_root' };
  }

  if (path.isAbsolute(decoded)) {
    return { ok: false, status: 403, reason: 'path_outside_allowed_root' };
  }
  return { ok: false, status: anyExisted ? 403 : 404, reason: anyExisted ? 'path_outside_allowed_root' : 'not_found' };
}

export function createEventTailer(eventsPath, callbacks = {}) {
  let byteOffset = 0;
  let carryBuffer = Buffer.alloc(0);
  let lastSeq = 0;
  let seqIndex = []; // Array<{ seq, offset, length }>
  let parseWarnings = [];
  let running = false;

  function resetInternal() {
    byteOffset = 0;
    carryBuffer = Buffer.alloc(0);
    lastSeq = 0;
    seqIndex = [];
    parseWarnings = [];
  }

  async function syncFromDisk() {
    let stat;
    try {
      stat = await fs.promises.stat(eventsPath);
    } catch (err) {
      if (err?.code === 'ENOENT') {
        const hadData = byteOffset > 0 || seqIndex.length > 0;
        if (hadData) {
          resetInternal();
          callbacks.onReset?.({ reason: 'file_removed' });
        }
        return { newEvents: [], reset: hadData };
      }
      return { newEvents: [], reset: false };
    }

    let reset = false;
    if (stat.size < byteOffset) {
      resetInternal();
      reset = true;
      callbacks.onReset?.({ reason: 'file_truncated' });
    }

    if (stat.size === byteOffset) {
      return { newEvents: [], reset };
    }

    const readLen = stat.size - byteOffset;
    let chunk;
    const handle = await fs.promises.open(eventsPath, 'r');
    try {
      chunk = Buffer.alloc(readLen);
      await handle.read(chunk, 0, readLen, byteOffset);
    } finally {
      await handle.close();
    }

    const chunkStartFileOffset = byteOffset - carryBuffer.length;
    const combined = carryBuffer.length > 0 ? Buffer.concat([carryBuffer, chunk]) : chunk;
    byteOffset = stat.size;

    const newEvents = [];
    let cursor = 0;
    let warnedTruncated = false;

    while (cursor < combined.length) {
      const nlIdx = combined.indexOf(0x0a, cursor);
      if (nlIdx === -1) {
        // Partial trailing line
        carryBuffer = Buffer.from(combined.subarray(cursor));
        parseWarnings = parseWarnings.filter((w) => w.code !== 'truncated_trailing_line');
        parseWarnings.push({
          code: 'truncated_trailing_line',
          offset: chunkStartFileOffset + cursor,
          bytes: carryBuffer.length,
        });
        warnedTruncated = true;
        break;
      }

      const lineBuf = combined.subarray(cursor, nlIdx);
      const lineFileOffset = chunkStartFileOffset + cursor;
      const lineLength = nlIdx - cursor;
      cursor = nlIdx + 1;

      const text = lineBuf.toString('utf8').trim();
      if (!text) continue;

      try {
        const parsed = JSON.parse(text);
        if (!parsed || typeof parsed !== 'object') {
          throw new Error('event line is not an object');
        }
        const seq = Number.isInteger(parsed.seq) ? parsed.seq : lastSeq + 1;
        if (seq > lastSeq) lastSeq = seq;
        seqIndex.push({ seq, offset: lineFileOffset, length: lineLength });
        newEvents.push(parsed);
      } catch (err) {
        const warning = {
          code: 'malformed_json_line',
          offset: lineFileOffset,
          message: err?.message ?? String(err),
        };
        parseWarnings.push(warning);
        if (parseWarnings.length > 50) parseWarnings = parseWarnings.slice(-50);
        callbacks.onWarning?.(warning);
      }
    }

    if (!warnedTruncated) {
      carryBuffer = Buffer.alloc(0);
      parseWarnings = parseWarnings.filter((w) => w.code !== 'truncated_trailing_line');
    }

    if (newEvents.length > 0) {
      callbacks.onEvents?.(newEvents, getSeqWindow());
    }

    return { newEvents, reset };
  }

  async function readEntries(entries) {
    if (entries.length === 0) return [];
    let handle;
    try {
      handle = await fs.promises.open(eventsPath, 'r');
      const out = [];
      for (const entry of entries) {
        if (entry.length <= 0) continue;
        const buf = Buffer.alloc(entry.length);
        await handle.read(buf, 0, entry.length, entry.offset);
        try {
          out.push(JSON.parse(buf.toString('utf8')));
        } catch {
          // Skip corrupted line
        }
      }
      return out;
    } catch (err) {
      if (err?.code === 'ENOENT') return [];
      throw err;
    } finally {
      if (handle) await handle.close();
    }
  }

  function getSeqWindow() {
    if (seqIndex.length === 0) {
      return { min_seq: 0, max_seq: lastSeq, has_more: false };
    }
    return {
      min_seq: seqIndex[0].seq,
      max_seq: seqIndex[seqIndex.length - 1].seq,
      has_more: false,
    };
  }

  function lowerBound(targetSeq) {
    let lo = 0;
    let hi = seqIndex.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (seqIndex[mid].seq < targetSeq) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  return {
    async start() {
      running = true;
      await syncFromDisk();
    },
    async close() {
      running = false;
    },
    async sync() {
      if (!running) return { newEvents: [], reset: false };
      return syncFromDisk();
    },
    async readSinceSeq(sinceSeq = 0, limit = SNAPSHOT_EVENT_LIMIT) {
      const idx = lowerBound(sinceSeq + 1);
      const slice = seqIndex.slice(idx, idx + limit);
      const events = await readEntries(slice);
      const hasMore = idx + slice.length < seqIndex.length;
      return {
        events,
        min_seq: seqIndex[0]?.seq ?? 0,
        max_seq: lastSeq,
        has_more: hasMore,
      };
    },
    async readBeforeSeq(beforeSeq, limit = SNAPSHOT_EVENT_LIMIT) {
      const idx = lowerBound(beforeSeq);
      const start = Math.max(0, idx - limit);
      const slice = seqIndex.slice(start, idx);
      const events = await readEntries(slice);
      return {
        events,
        min_seq: events[0]?.seq ?? 0,
        max_seq: lastSeq,
        has_more: start > 0,
      };
    },
    async readLatest(limit = SNAPSHOT_EVENT_LIMIT) {
      const start = Math.max(0, seqIndex.length - limit);
      const slice = seqIndex.slice(start);
      const events = await readEntries(slice);
      return {
        events,
        min_seq: events[0]?.seq ?? 0,
        max_seq: lastSeq,
        has_more: start > 0,
      };
    },
    getOffset() {
      return byteOffset;
    },
    getLastSeq() {
      return lastSeq;
    },
    getParseWarnings() {
      return [...parseWarnings];
    },
    getSeqWindow,
  };
}

async function readJsonSafe(filePath, cache, key, warnings) {
  try {
    const raw = await fs.promises.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    cache[key] = parsed;
    return parsed;
  } catch (err) {
    if (err?.code === 'ENOENT') {
      cache[key] = null;
      return null;
    }
    warnings.push({ file: path.basename(filePath), code: 'invalid_json', message: err?.message ?? String(err) });
    return cache[key] ?? null;
  }
}

async function readBoundedNarratorFile(filePath) {
  let stat;
  try {
    stat = await fs.promises.stat(filePath);
  } catch (err) {
    if (err?.code === 'ENOENT') return { exists: false, content: null, error: null, mtime: null };
    return { exists: false, content: null, error: err?.message ?? String(err), mtime: null };
  }
  if (stat.size > NARRATOR_MAX_BYTES) {
    return {
      exists: true,
      content: null,
      error: 'size_limit_exceeded',
      mtime: stat.mtime.toISOString(),
    };
  }
  const content = await fs.promises.readFile(filePath, 'utf8');
  return {
    exists: true,
    content,
    error: null,
    mtime: stat.mtime.toISOString(),
  };
}

async function readNarratorPayload(swarmzDir) {
  const jsonCandidates = [
    path.join(swarmzDir, 'view.json'),
    path.join(swarmzDir, 'artifacts', 'narrator', 'view.json'),
  ];
  const htmlCandidates = [
    path.join(swarmzDir, 'view.html'),
    path.join(swarmzDir, 'artifacts', 'narrator', 'view.html'),
  ];

  let jsonRes = { exists: false, content: null, error: null, mtime: null };
  let jsonSource = null;
  for (const p of jsonCandidates) {
    const res = await readBoundedNarratorFile(p);
    if (res.exists) {
      jsonRes = res;
      jsonSource = path.relative(swarmzDir, p).replace(/\\/g, '/');
      break;
    }
  }

  let htmlRes = { exists: false, content: null, error: null, mtime: null };
  let htmlSource = null;
  for (const p of htmlCandidates) {
    const res = await readBoundedNarratorFile(p);
    if (res.exists) {
      htmlRes = res;
      htmlSource = path.relative(swarmzDir, p).replace(/\\/g, '/');
      break;
    }
  }

  if (!jsonRes.exists && !htmlRes.exists) return null;

  return {
    source: jsonSource ?? htmlSource,
    view_json_raw: jsonRes.content,
    view_html_raw: htmlRes.content,
    parse_error: jsonRes.error ?? htmlRes.error ?? null,
    updated_at: htmlRes.mtime ?? jsonRes.mtime ?? null,
  };
}

async function readVerifyLogTail(swarmzDir, taskId, verification) {
  const logPath = path.join(swarmzDir, 'artifacts', taskId, 'verify.log');
  let stat;
  try {
    stat = await fs.promises.stat(logPath);
  } catch {
    return null;
  }
  const start = Math.max(0, stat.size - VERIFY_LOG_TAIL_BYTES);
  const len = stat.size - start;
  let tailContent = '';
  if (len > 0) {
    const handle = await fs.promises.open(logPath, 'r');
    try {
      const buf = Buffer.alloc(len);
      await handle.read(buf, 0, len, start);
      tailContent = buf.toString('utf8');
    } finally {
      await handle.close();
    }
  }
  return {
    path: `.swarmz/artifacts/${taskId}/verify.log`,
    total_bytes: stat.size,
    tail_content: tailContent,
    exit_code: verification?.last_exit_code ?? null,
    last_checked_at: verification?.last_checked_at ?? null,
  };
}

export function createStudioServer(options = {}) {
  const repoRoot = path.resolve(options.repoRoot ?? process.cwd());
  const swarmzDir = options.swarmzDir
    ? path.resolve(options.swarmzDir)
    : getSwarmzPaths(repoRoot).root;
  const defaultUiDist = path.resolve(__dirname, '..', 'ui', 'dist', 'web');
  const uiDistDir = options.uiDistDir ? path.resolve(options.uiDistDir) : defaultUiDist;
  const host = options.host ?? '127.0.0.1';
  const port = options.port ?? 0;
  const watchDebounceMs = options.watchDebounceMs ?? 25;
  const heartbeatMs = options.heartbeatMs ?? 15000;
  const maxFileBytes = options.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES;
  const maxDiffBytes = options.maxDiffBytes ?? DEFAULT_MAX_DIFF_BYTES;
  const onBeforeRoute = typeof options.onBeforeRoute === 'function' ? options.onBeforeRoute : null;

  if (host !== '127.0.0.1') {
    throw new Error(
      `Phase 2 daemon refuses non-loopback host "${host}". Only "127.0.0.1" is permitted (ADR-010).`,
    );
  }

  const sseClients = new Set();
  const stateCache = { manifest: null, tasks: null };
  let activeWatcher = null;
  let rootWatcher = null;
  let fallbackPollTimer = null;
  let heartbeatTimer = null;
  let debounceTimer = null;
  let closed = false;
  let lastRunId = null;
  let startedUrl = null;
  let daemonJsonWritten = false;

  const eventsPath = path.join(swarmzDir, 'events.jsonl');
  const manifestPath = path.join(swarmzDir, 'manifest.json');
  const tasksPath = path.join(swarmzDir, 'tasks.json');
  const agentsDir = path.join(swarmzDir, 'agents');
  const daemonJsonPath = path.join(swarmzDir, 'daemon.json');

  const tailer = createEventTailer(eventsPath, {
    onEvents(newEvents, seqWindow) {
      if (newEvents.length === 0) return;
      const lastId = newEvents[newEvents.length - 1].seq;
      broadcast('delta', { events: newEvents, seq_window: seqWindow }, lastId);
    },
    onWarning(warning) {
      broadcast('warning', warning);
    },
    onReset(info) {
      broadcast('reset', info);
    },
  });

  function broadcast(eventName, payload, id) {
    if (sseClients.size === 0) return;
    const idLine = id !== undefined && id !== null ? `id: ${id}\n` : '';
    const frame = `${idLine}event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const res of [...sseClients]) {
      if (res.writableEnded || res.destroyed) {
        sseClients.delete(res);
        continue;
      }
      if (res.writableLength > SSE_BACKPRESSURE_LIMIT) {
        sseClients.delete(res);
        res.destroy();
        continue;
      }
      res.write(frame);
    }
  }

  async function buildSnapshot() {
    const stateWarnings = [];
    const swarmzExists = fs.existsSync(swarmzDir);

    if (!swarmzExists) {
      return {
        schema_version: '1.0',
        mode: 'readonly_local',
        server_time: new Date().toISOString(),
        capabilities: {
          steering_enabled: false,
          read_only_remote: false,
          ui_state_writable: false,
          ws_logs_enabled: false,
          waiting_for_init: true,
        },
        manifest: null,
        tasks: { revision: 0, tasks: [] },
        agents: [],
        events: [],
        seq_window: { min_seq: 0, max_seq: 0, has_more: false },
        parse_warnings: [],
        narrator: null,
      };
    }

    const manifest = await readJsonSafe(manifestPath, stateCache, 'manifest', stateWarnings);
    const tasksDoc = (await readJsonSafe(tasksPath, stateCache, 'tasks', stateWarnings)) ?? {
      revision: 0,
      tasks: [],
    };
    const agents = [];
    try {
      const entries = await fs.promises.readdir(agentsDir);
      for (const entry of entries.sort()) {
        if (!entry.endsWith('.json') || entry.startsWith('.')) continue;
        try {
          const data = JSON.parse(await fs.promises.readFile(path.join(agentsDir, entry), 'utf8'));
          agents.push(data);
        } catch (err) {
          stateWarnings.push({
            file: `agents/${entry}`,
            code: 'invalid_json',
            message: err?.message ?? String(err),
          });
        }
      }
    } catch {
      // agents dir may not exist yet
    }

    const latest = await tailer.readLatest(SNAPSHOT_EVENT_LIMIT);
    const narrator = await readNarratorPayload(swarmzDir);
    const allWarnings = [...stateWarnings, ...tailer.getParseWarnings()];

    return {
      schema_version: '1.0',
      mode: 'readonly_local',
      server_time: new Date().toISOString(),
      capabilities: {
        steering_enabled: false,
        read_only_remote: false,
        ui_state_writable: false,
        ws_logs_enabled: false,
        ...(manifest ? {} : { waiting_for_init: true }),
      },
      manifest,
      tasks: tasksDoc,
      agents,
      events: latest.events,
      seq_window: {
        min_seq: latest.min_seq,
        max_seq: latest.max_seq,
        has_more: latest.has_more,
      },
      parse_warnings: allWarnings,
      narrator,
    };
  }

  async function writeDaemonJsonIfPossible() {
    if (!startedUrl || !fs.existsSync(swarmzDir)) return;
    try {
      await atomicWriteJson(daemonJsonPath, {
        url: startedUrl,
        pid: process.pid,
        started_at: new Date().toISOString(),
      });
      daemonJsonWritten = true;
    } catch {
      // Best effort
    }
  }

  function scheduleSync(emitState = true) {
    if (closed) return;
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(async () => {
      debounceTimer = null;
      if (closed) return;
      await writeDaemonJsonIfPossible();
      const { reset } = await tailer.sync();
      if (closed) return;
      if (emitState && !reset) {
        const snap = await buildSnapshot();
        if (lastRunId && snap.manifest?.run_id && snap.manifest.run_id !== lastRunId) {
          lastRunId = snap.manifest.run_id;
          broadcast('reset', { reason: 'run_changed', run_id: lastRunId });
          return;
        }
        if (snap.manifest?.run_id) lastRunId = snap.manifest.run_id;
        broadcast('state', {
          manifest: snap.manifest,
          tasks: snap.tasks,
          agents: snap.agents,
          seq_window: snap.seq_window,
          parse_warnings: snap.parse_warnings,
          narrator: snap.narrator,
        });
      }
    }, watchDebounceMs);
  }

  function attachSwarmzWatcher() {
    if (activeWatcher || !fs.existsSync(swarmzDir)) return;
    try {
      activeWatcher = fs.watch(swarmzDir, { recursive: true }, () => {
        scheduleSync(true);
      });
      activeWatcher.on('error', () => {
        // Fallback safety net only on fs.watch error
        if (!fallbackPollTimer) {
          fallbackPollTimer = setInterval(() => scheduleSync(false), 1000);
        }
      });
      writeDaemonJsonIfPossible();
    } catch {
      try {
        activeWatcher = fs.watch(swarmzDir, () => scheduleSync(true));
        activeWatcher.on('error', () => {
          if (!fallbackPollTimer) {
            fallbackPollTimer = setInterval(() => scheduleSync(false), 1000);
          }
        });
      } catch {
        if (!fallbackPollTimer) {
          fallbackPollTimer = setInterval(() => scheduleSync(false), 1000);
        }
      }
    }
  }

  async function handleStatic(req, res, urlPath) {
    let relPath = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
    let resolved = await resolveContainedPath(relPath, [uiDistDir]);
    if (!resolved.ok && resolved.status === 404 && !path.extname(relPath)) {
      resolved = await resolveContainedPath('index.html', [uiDistDir]);
    }
    if (!resolved.ok) {
      if (resolved.status === 403) {
        return sendJson(res, 403, { error: 'path_outside_allowed_root' });
      }
      return sendJson(res, 404, {
        error: 'ui_not_built',
        message: 'Studio UI bundle not found. Run "npm --prefix ui run build".',
      });
    }

    const ext = path.extname(resolved.realPath).toLowerCase();
    const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
    const isHashedAsset = urlPath.startsWith('/assets/') && ext !== '.html';
    const headers = {
      'Content-Type': contentType,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': isHashedAsset ? 'public, max-age=31536000, immutable' : 'no-store',
    };

    try {
      const stat = await fs.promises.stat(resolved.realPath);
      if (!stat.isFile()) {
        return sendJson(res, 404, { error: 'not_found' });
      }
      headers['Content-Length'] = stat.size;
      res.writeHead(200, headers);
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      fs.createReadStream(resolved.realPath).pipe(res);
    } catch {
      return sendJson(res, 404, { error: 'not_found' });
    }
  }

  async function handleApiFile(res, url) {
    const rawFilePath = url.searchParams.get('path');
    if (!rawFilePath) {
      return sendJson(res, 400, { error: 'missing_path_param' });
    }
    const resolved = await resolveContainedPath(rawFilePath, [repoRoot, swarmzDir]);
    if (!resolved.ok) {
      return sendJson(res, resolved.status, { error: resolved.reason });
    }

    let stat;
    try {
      stat = await fs.promises.stat(resolved.realPath);
      if (!stat.isFile()) {
        return sendJson(res, 400, { error: 'not_a_file' });
      }
    } catch {
      return sendJson(res, 404, { error: 'not_found' });
    }

    const rawOffset = Number(url.searchParams.get('offset') ?? '0');
    const rawLimit = Number(url.searchParams.get('limit') ?? String(maxFileBytes));
    if (!Number.isInteger(rawOffset) || rawOffset < 0 || !Number.isInteger(rawLimit) || rawLimit < 1) {
      return sendJson(res, 400, { error: 'invalid_pagination_params' });
    }
    const limit = Math.min(rawLimit, MAX_FILE_LIMIT_BYTES);
    const offset = Math.min(rawOffset, stat.size);

    // Binary check on first 8 KiB
    const handle = await fs.promises.open(resolved.realPath, 'r');
    try {
      const probeLen = Math.min(8192, stat.size);
      if (probeLen > 0) {
        const probe = Buffer.alloc(probeLen);
        await handle.read(probe, 0, probeLen, 0);
        if (probe.includes(0x00)) {
          return sendJson(res, 200, {
            path: rawFilePath,
            total_bytes: stat.size,
            offset: 0,
            next_offset: null,
            has_more: false,
            truncated_binary: true,
            content: '',
          });
        }
      }

      const toRead = Math.min(limit, stat.size - offset);
      const buf = Buffer.alloc(toRead);
      if (toRead > 0) await handle.read(buf, 0, toRead, offset);
      const nextOffset = offset + toRead < stat.size ? offset + toRead : null;

      return sendJson(res, 200, {
        path: rawFilePath,
        total_bytes: stat.size,
        offset,
        next_offset: nextOffset,
        has_more: nextOffset !== null,
        truncated_binary: false,
        content: buf.toString('utf8'),
      });
    } finally {
      await handle.close();
    }
  }

  async function handleApiDiff(res, url) {
    const taskId = url.searchParams.get('task_id');
    if (!taskId) {
      return sendJson(res, 400, { error: 'missing_task_id' });
    }

    const snap = await buildSnapshot();
    const task = snap.tasks?.tasks?.find((t) => t.id === taskId);
    if (!task) {
      return sendJson(res, 404, { error: 'task_not_found' });
    }

    const rawOffset = Number(url.searchParams.get('offset') ?? '0');
    const rawLimit = Number(url.searchParams.get('limit') ?? String(maxDiffBytes));
    if (!Number.isInteger(rawOffset) || rawOffset < 0 || !Number.isInteger(rawLimit) || rawLimit < 1) {
      return sendJson(res, 400, { error: 'invalid_pagination_params' });
    }
    const limit = Math.min(rawLimit, MAX_DIFF_LIMIT_BYTES);

    const verifyLogTail = await readVerifyLogTail(swarmzDir, taskId, task.verification);
    const wtRel = task.isolation?.worktree_path;
    if (!wtRel) {
      return sendJson(res, 200, {
        task_id: taskId,
        diff_base: null,
        files: [],
        counts: { added: 0, modified: 0, deleted: 0 },
        out_of_lease: [],
        total_bytes: 0,
        offset: 0,
        next_offset: null,
        has_more: false,
        diff: '',
        verify_log_tail: verifyLogTail,
      });
    }

    const wtResolved = await resolveContainedPath(wtRel, [swarmzDir, repoRoot]);
    if (!wtResolved.ok) {
      return sendJson(res, wtResolved.status, { error: wtResolved.reason });
    }

    const fileParam = url.searchParams.get('file');
    let relFileForGit = null;
    if (fileParam) {
      const fileResolved = await resolveContainedPath(fileParam, [wtResolved.realPath]);
      if (!fileResolved.ok) {
        return sendJson(res, fileResolved.status, { error: fileResolved.reason });
      }
      relFileForGit = path.relative(wtResolved.realPath, fileResolved.realPath).replace(/\\/g, '/');
    }

    let diffBase = snap.manifest?.base_commit || 'HEAD';
    let diffStdout = '';
    try {
      const args = ['diff', '--no-color', '--unified=3', diffBase];
      if (relFileForGit) args.push('--', relFileForGit);
      const out = await execFile('git', args, {
        cwd: wtResolved.realPath,
        maxBuffer: 20 * 1024 * 1024,
        windowsHide: true,
      });
      diffStdout = out.stdout;
    } catch {
      diffBase = 'HEAD';
      try {
        const args = ['diff', '--no-color', '--unified=3', 'HEAD'];
        if (relFileForGit) args.push('--', relFileForGit);
        const out = await execFile('git', args, {
          cwd: wtResolved.realPath,
          maxBuffer: 20 * 1024 * 1024,
          windowsHide: true,
        });
        diffStdout = out.stdout;
      } catch {
        diffStdout = '';
      }
    }

    let status = { allChanged: [], counts: { added: 0, modified: 0, deleted: 0 } };
    try {
      status = await getWorktreeStatus(wtResolved.realPath, diffBase);
    } catch {
      // Non-git fallback
    }
    const { outOfLease } = auditDiffAgainstLeases(status.allChanged, task.leases ?? []);

    const buf = Buffer.from(diffStdout, 'utf8');
    const offset = Math.min(rawOffset, buf.length);
    const end = Math.min(buf.length, offset + limit);
    const nextOffset = end < buf.length ? end : null;

    return sendJson(res, 200, {
      task_id: taskId,
      diff_base: diffBase,
      files: status.allChanged,
      counts: status.counts,
      out_of_lease: outOfLease,
      total_bytes: buf.length,
      offset,
      next_offset: nextOffset,
      has_more: nextOffset !== null,
      diff: buf.subarray(offset, end).toString('utf8'),
      verify_log_tail: verifyLogTail,
    });
  }

  async function handleApiEvents(res, url) {
    const sinceRaw = url.searchParams.get('since');
    const beforeRaw = url.searchParams.get('beforeSeq');
    const limitRaw = url.searchParams.get('limit') ?? String(SNAPSHOT_EVENT_LIMIT);

    if (sinceRaw !== null && beforeRaw !== null) {
      return sendJson(res, 400, { error: 'mutually_exclusive_params', message: 'Use since XOR beforeSeq' });
    }
    const limit = Number(limitRaw);
    if (!Number.isInteger(limit) || limit < 1) {
      return sendJson(res, 400, { error: 'invalid_limit' });
    }
    const clampedLimit = Math.min(limit, 200);

    await tailer.sync();

    let result;
    if (sinceRaw !== null) {
      const since = Number(sinceRaw);
      if (!Number.isInteger(since) || since < 0) {
        return sendJson(res, 400, { error: 'invalid_since' });
      }
      result = await tailer.readSinceSeq(since, clampedLimit);
    } else if (beforeRaw !== null) {
      const beforeSeq = Number(beforeRaw);
      if (!Number.isInteger(beforeSeq) || beforeSeq < 0) {
        return sendJson(res, 400, { error: 'invalid_beforeSeq' });
      }
      result = await tailer.readBeforeSeq(beforeSeq, clampedLimit);
    } else {
      result = await tailer.readLatest(clampedLimit);
    }

    return sendJson(res, 200, {
      ...result,
      parse_warnings: tailer.getParseWarnings(),
    });
  }

  async function handleSseStream(req, res, url) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      'X-Content-Type-Options': 'nosniff',
    });
    res.flushHeaders?.();
    res.write(': connected\n\n');

    await tailer.sync();

    const lastEventIdRaw = req.headers['last-event-id'] ?? url.searchParams.get('lastEventId');
    if (lastEventIdRaw !== undefined && lastEventIdRaw !== null && lastEventIdRaw !== '') {
      const parsedId = Number(lastEventIdRaw);
      const currentMax = tailer.getLastSeq();
      if (Number.isInteger(parsedId) && parsedId >= 0) {
        if (parsedId > currentMax) {
          res.write(`event: reset\ndata: ${JSON.stringify({ reason: 'cursor_ahead', max_seq: currentMax })}\n\n`);
        } else if (parsedId < currentMax) {
          let cursor = parsedId;
          while (cursor < currentMax && !res.destroyed) {
            const page = await tailer.readSinceSeq(cursor, 200);
            if (page.events.length === 0) break;
            const pageMax = page.events[page.events.length - 1].seq;
            res.write(
              `id: ${pageMax}\nevent: delta\ndata: ${JSON.stringify({ events: page.events, seq_window: { min_seq: page.min_seq, max_seq: page.max_seq } })}\n\n`,
            );
            cursor = pageMax;
            if (!page.has_more) break;
          }
        }
      }
    }

    sseClients.add(res);
    req.on('close', () => {
      sseClients.delete(res);
    });
  }

  const server = http.createServer(async (req, res) => {
    try {
      // DNS rebinding guard: accept only loopback Host headers
      if (!isLoopbackHostHeader(req.headers.host)) {
        return sendJson(res, 403, { error: 'forbidden_host' });
      }

      const url = new URL(req.url ?? '/', `http://${req.headers.host}`);

      if (onBeforeRoute) {
        const handled = await onBeforeRoute(req, res, {
          url,
          repoRoot,
          swarmzDir,
          broadcast,
          buildSnapshot,
        });
        if (handled) return;
      }

      // Phase 2 is strictly read-only
      if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method ?? '')) {
        return sendJson(
          res,
          405,
          { error: 'read_only_daemon', message: 'Phase 2 daemon is read-only' },
          { Allow: 'GET, HEAD, OPTIONS' },
        );
      }

      if (req.method === 'OPTIONS') {
        res.writeHead(204, { Allow: 'GET, HEAD, OPTIONS' });
        res.end();
        return;
      }

      if (url.pathname === '/api/v1/snapshot') {
        await tailer.sync();
        const snap = await buildSnapshot();
        if (snap.manifest?.run_id) lastRunId = snap.manifest.run_id;
        return sendJson(res, 200, snap);
      }
      if (url.pathname === '/api/v1/events') {
        return await handleApiEvents(res, url);
      }
      if (url.pathname === '/api/v1/diff') {
        return await handleApiDiff(res, url);
      }
      if (url.pathname === '/api/v1/file') {
        return await handleApiFile(res, url);
      }
      if (url.pathname === '/api/v1/stream') {
        return await handleSseStream(req, res, url);
      }
      if (url.pathname.startsWith('/api/')) {
        return sendJson(res, 404, { error: 'not_found' });
      }

      return await handleStatic(req, res, url.pathname);
    } catch (err) {
      if (!res.headersSent) {
        sendJson(res, 500, { error: 'internal_error', message: err?.message ?? String(err) });
      } else {
        res.end();
      }
    }
  });

  return {
    server,
    broadcast,
    getStats() {
      return {
        clients: sseClients.size,
        lastSeq: tailer.getLastSeq(),
        offset: tailer.getOffset(),
        url: startedUrl,
      };
    },
    async start() {
      await tailer.start();
      attachSwarmzWatcher();

      // If .swarmz/ does not exist yet, watch repoRoot until it appears
      if (!activeWatcher && fs.existsSync(repoRoot)) {
        try {
          rootWatcher = fs.watch(repoRoot, (_eventType, filename) => {
            if (!filename || filename === '.swarmz') {
              if (fs.existsSync(swarmzDir)) {
                rootWatcher?.close();
                rootWatcher = null;
                attachSwarmzWatcher();
                scheduleSync(true);
              }
            }
          });
          rootWatcher.on('error', () => {});
        } catch {
          // Ignore watch errors on repoRoot
        }
      }

      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => {
          server.removeListener('error', reject);
          resolve();
        });
      });

      const addr = server.address();
      const actualPort = typeof addr === 'object' && addr ? addr.port : port;
      startedUrl = `http://${host}:${actualPort}/`;
      await writeDaemonJsonIfPossible();

      heartbeatTimer = setInterval(() => {
        for (const res of [...sseClients]) {
          if (res.writableEnded || res.destroyed) {
            sseClients.delete(res);
          } else {
            res.write(': keepalive\n\n');
          }
        }
      }, heartbeatMs);
      heartbeatTimer.unref?.();

      return { url: startedUrl, port: actualPort, host };
    },
    async close() {
      closed = true;
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      if (fallbackPollTimer) clearInterval(fallbackPollTimer);
      activeWatcher?.close();
      rootWatcher?.close();
      activeWatcher = null;
      rootWatcher = null;

      for (const res of [...sseClients]) {
        try {
          res.end();
        } catch {
          // Ignore
        }
      }
      sseClients.clear();
      await tailer.close();

      if (daemonJsonWritten) {
        await fs.promises.unlink(daemonJsonPath).catch(() => {});
        daemonJsonWritten = false;
      }

      await new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

export async function startCliServer(flags = {}) {
  const port = flags.port !== undefined ? Number(flags.port) : 0;
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`Invalid --port value: ${flags.port}. Must be an integer 0..65535.`);
  }
  const instance = createStudioServer({
    repoRoot: flags.repoRoot ?? process.cwd(),
    swarmzDir: flags.swarmzDir,
    uiDistDir: flags.uiDistDir,
    host: '127.0.0.1',
    port,
  });
  const info = await instance.start();
  return {
    ...info,
    close: () => instance.close(),
  };
}
