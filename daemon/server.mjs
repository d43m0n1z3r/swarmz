import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile as execFileCb } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import {
  appendControl,
  appendEvent,
  atomicWriteJson,
  CONTROL_ACTIONS,
  getSwarmzPaths,
  NotInitializedError,
  readSnapshot,
  readUiState,
  RevisionConflictError,
  writeUiState,
} from '../scripts/lib/state-store.mjs';
import { auditDiffAgainstLeases } from '../scripts/lib/leases.mjs';
import { getWorktreeStatus } from '../scripts/lib/worktree.mjs';
import {
  authorizeRequest,
  ensureTokenFile,
  generateSessionToken,
  TOKEN_FILENAME,
} from './auth.mjs';

const execFile = promisify(execFileCb);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const DEFAULT_MAX_FILE_BYTES = 65536;
export const MAX_FILE_LIMIT_BYTES = 262144;
export const DEFAULT_MAX_DIFF_BYTES = 131072;
export const MAX_DIFF_LIMIT_BYTES = 262144;
export const NARRATOR_MAX_BYTES = 65536;
export const VERIFY_LOG_TAIL_BYTES = 16384;
export const MAX_BODY_BYTES = 65536;
export const SSE_BACKPRESSURE_LIMIT = 2 * 1024 * 1024;
export const WS_BACKPRESSURE_LIMIT = 1024 * 1024;
export const SNAPSHOT_EVENT_LIMIT = 200;

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9._:-]{4,128}$/;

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

function normalizeBindAddr(raw) {
  const s = String(raw ?? '127.0.0.1').trim();
  if (s.startsWith('[') && s.endsWith(']')) return s.slice(1, -1);
  return s;
}

function isLoopbackAddr(addr) {
  const norm = normalizeBindAddr(addr).toLowerCase();
  return norm === '127.0.0.1' || norm === '::1' || norm === 'localhost';
}

function buildAllowedSets(bindAddr, port) {
  const allowedHosts = new Set();
  const allowedOrigins = new Set();
  const addHost = (h) => {
    const lower = h.toLowerCase();
    const formatted = lower.includes(':') && !lower.startsWith('[') ? `[${lower}]` : lower;
    allowedHosts.add(`${formatted}:${port}`);
    allowedOrigins.add(`http://${formatted}:${port}`);
    if (port === 80) {
      allowedHosts.add(formatted);
      allowedOrigins.add(`http://${formatted}`);
    }
  };

  const norm = normalizeBindAddr(bindAddr);
  if (isLoopbackAddr(norm)) {
    addHost('127.0.0.1');
    addHost('localhost');
    addHost('::1');
  } else if (norm === '0.0.0.0' || norm === '::') {
    addHost('127.0.0.1');
    addHost('localhost');
    addHost(os.hostname());
    const ifaces = os.networkInterfaces();
    for (const list of Object.values(ifaces)) {
      for (const entry of list ?? []) {
        if (entry?.address) addHost(entry.address);
      }
    }
  } else {
    addHost(norm);
    addHost('127.0.0.1');
    addHost('localhost');
    addHost(os.hostname());
  }

  return { allowedHosts, allowedOrigins };
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function hasTraversalLike(raw) {
  if (typeof raw !== 'string') return true;
  if (raw.includes('\0')) return true;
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
      // Root may not exist yet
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
      if (err?.code === 'ENOENT' || err?.code === 'ENOTDIR') continue;
      return { ok: false, status: 403, reason: 'path_outside_allowed_root' };
    }

    for (const root of realRoots) {
      if (realTarget === root || realTarget.startsWith(root + path.sep)) {
        return { ok: true, realPath: realTarget, root };
      }
    }
    return { ok: false, status: 403, reason: 'path_outside_allowed_root' };
  }

  if (path.isAbsolute(decoded)) {
    return { ok: false, status: 403, reason: 'path_outside_allowed_root' };
  }
  return {
    ok: false,
    status: anyExisted ? 403 : 404,
    reason: anyExisted ? 'path_outside_allowed_root' : 'not_found',
  };
}

function readJsonBody(req, { maxBytes = MAX_BODY_BYTES } = {}) {
  return new Promise((resolve, reject) => {
    const contentType = String(req.headers['content-type'] ?? '').toLowerCase();
    if (!contentType.includes('application/json')) {
      const err = new Error('Content-Type must be application/json');
      err.status = 415;
      err.code = 'unsupported_media_type';
      return reject(err);
    }

    const chunks = [];
    let total = 0;
    let settled = false;

    req.on('data', (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        settled = true;
        const err = new Error(`Request body exceeds ${maxBytes} bytes`);
        err.status = 413;
        err.code = 'payload_too_large';
        req.destroy();
        reject(err);
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw.trim()) {
        const err = new Error('Request body is empty');
        err.status = 400;
        err.code = 'invalid_json';
        return reject(err);
      }
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          const err = new Error('JSON body must be an object');
          err.status = 400;
          err.code = 'invalid_schema';
          return reject(err);
        }
        resolve(parsed);
      } catch (parseErr) {
        const err = new Error(`Invalid JSON: ${parseErr.message}`);
        err.status = 400;
        err.code = 'invalid_json';
        reject(err);
      }
    });

    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

function encodeWsFrame(text, opcode = 0x1) {
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function encodeWsClose(code = 1008, reason = '') {
  const reasonBuf = Buffer.from(reason, 'utf8');
  const payload = Buffer.alloc(2 + reasonBuf.length);
  payload.writeUInt16BE(code, 0);
  reasonBuf.copy(payload, 2);
  const header = Buffer.from([0x88, payload.length]);
  return Buffer.concat([header, payload]);
}

export function createEventTailer(eventsPath, callbacks = {}) {
  let byteOffset = 0;
  let carryBuffer = Buffer.alloc(0);
  let lastSeq = 0;
  let seqIndex = [];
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
      return { events, min_seq: seqIndex[0]?.seq ?? 0, max_seq: lastSeq, has_more: hasMore };
    },
    async readBeforeSeq(beforeSeq, limit = SNAPSHOT_EVENT_LIMIT) {
      const idx = lowerBound(beforeSeq);
      const start = Math.max(0, idx - limit);
      const slice = seqIndex.slice(start, idx);
      const events = await readEntries(slice);
      return { events, min_seq: events[0]?.seq ?? 0, max_seq: lastSeq, has_more: start > 0 };
    },
    async readLatest(limit = SNAPSHOT_EVENT_LIMIT) {
      const start = Math.max(0, seqIndex.length - limit);
      const slice = seqIndex.slice(start);
      const events = await readEntries(slice);
      return { events, min_seq: events[0]?.seq ?? 0, max_seq: lastSeq, has_more: start > 0 };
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
    return { exists: true, content: null, error: 'size_limit_exceeded', mtime: stat.mtime.toISOString() };
  }
  const content = await fs.promises.readFile(filePath, 'utf8');
  return { exists: true, content, error: null, mtime: stat.mtime.toISOString() };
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

function defaultUiState() {
  return {
    schema_version: '1.0',
    revision: 0,
    updated_at: null,
    active_view: 'stage',
    filters: { agent: null, status: null, hide_inactive_mentions: false },
    inspector: { open: false, task_id: null, agent: null, tab: 'diff' },
    drafts: { steer_text_by_target: {} },
    replay_prefs: { speed: 1, pacing: 'even' },
  };
}

function validateControlBody(body) {
  const action = body.action;
  if (!CONTROL_ACTIONS.includes(action)) {
    return { ok: false, error: `Invalid action "${action}". Expected one of: ${CONTROL_ACTIONS.join(', ')}` };
  }
  if (typeof body.idempotency_key !== 'string' || !IDEMPOTENCY_KEY_RE.test(body.idempotency_key)) {
    return { ok: false, error: 'idempotency_key must match /^[A-Za-z0-9._:-]{4,128}$/' };
  }
  if (
    body.expected_revision !== undefined &&
    (!Number.isSafeInteger(body.expected_revision) || body.expected_revision < 0)
  ) {
    return { ok: false, error: 'expected_revision must be a non-negative integer' };
  }
  const source = body.source ?? 'studio_web';
  if (!['studio_web', 'studio_mcp', 'cli'].includes(source)) {
    return { ok: false, error: 'Invalid source' };
  }
  const payload = body.payload && typeof body.payload === 'object' && !Array.isArray(body.payload)
    ? { ...body.payload }
    : {};

  if (action === 'steer') {
    if (typeof payload.instruction !== 'string' || payload.instruction.trim().length === 0) {
      return { ok: false, error: 'steer requires non-empty payload.instruction' };
    }
    if (payload.instruction.length > 4000) {
      return { ok: false, error: 'steer payload.instruction exceeds 4000 chars' };
    }
    payload.timing = payload.timing ?? 'next_turn';
  }

  if (action === 'raise_budget') {
    for (const k of ['max_total_tokens', 'max_cost_usd', 'max_wall_seconds']) {
      if (payload[k] !== undefined && (typeof payload[k] !== 'number' || !Number.isFinite(payload[k]) || payload[k] <= 0)) {
        return { ok: false, error: `raise_budget payload.${k} must be a positive finite number` };
      }
    }
  }

  return {
    ok: true,
    value: {
      action,
      target: body.target && typeof body.target === 'object' && !Array.isArray(body.target) ? body.target : {},
      payload,
      expected_revision: body.expected_revision,
      idempotency_key: body.idempotency_key,
      source,
      actor: typeof body.actor === 'string' && body.actor.trim() ? body.actor.trim() : 'human',
    },
  };
}

export function createStudioServer(options = {}) {
  const repoRoot = path.resolve(options.repoRoot ?? process.cwd());
  const swarmzDir = options.swarmzDir
    ? path.resolve(options.swarmzDir)
    : getSwarmzPaths(repoRoot).root;
  const defaultUiDist = path.resolve(__dirname, '..', 'ui', 'dist', 'web');
  const uiDistDir = options.uiDistDir ? path.resolve(options.uiDistDir) : defaultUiDist;

  const remoteReadonly = Boolean(options.remoteReadonly);
  const readOnly = Boolean(options.readOnly);
  const bindAddr = normalizeBindAddr(options.bind ?? options.host ?? '127.0.0.1');
  const port = options.port ?? 0;
  const watchDebounceMs = options.watchDebounceMs ?? 25;
  const heartbeatMs = options.heartbeatMs ?? 15000;
  const maxFileBytes = options.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES;
  const maxDiffBytes = options.maxDiffBytes ?? DEFAULT_MAX_DIFF_BYTES;
  const enableWs = options.enableWs !== false;
  const maxWsClients = options.maxWsClients ?? 16;
  const rotateToken = Boolean(options.rotateToken);
  const onBeforeRoute = typeof options.onBeforeRoute === 'function' ? options.onBeforeRoute : null;

  // ADR-010 hard invariant: never bind non-loopback without explicit --remote-readonly
  if (!isLoopbackAddr(bindAddr) && !remoteReadonly) {
    throw new Error(
      `Refusing non-loopback bind "${bindAddr}" without --remote-readonly (ADR-010).`,
    );
  }

  const sseClients = new Set();
  const wsClients = new Set();
  const stateCache = { manifest: null, tasks: null };
  let activeWatcher = null;
  let rootWatcher = null;
  let fallbackPollTimer = null;
  let heartbeatTimer = null;
  let debounceTimer = null;
  let closed = false;
  let lastRunId = null;
  let startedUrl = null;
  let actualPort = port;
  let daemonJsonWritten = false;
  let sessionToken = options.token ?? null;
  let tokenPath = path.join(swarmzDir, TOKEN_FILENAME);
  let allowedHosts = new Set();
  let allowedOrigins = new Set();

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

  function getCapabilities(waitingForInit = false) {
    const cap = remoteReadonly
      ? {
          steering_enabled: false,
          read_only_remote: true,
          ui_state_writable: false,
          ws_logs_enabled: enableWs,
        }
      : {
          steering_enabled: !readOnly,
          read_only_remote: false,
          ui_state_writable: !readOnly,
          ws_logs_enabled: enableWs,
        };
    if (waitingForInit) cap.waiting_for_init = true;
    return cap;
  }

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

  function broadcastWsLog(payload) {
    if (wsClients.size === 0) return;
    const frame = encodeWsFrame(JSON.stringify(payload));
    for (const socket of [...wsClients]) {
      if (socket.destroyed || !socket.writable) {
        wsClients.delete(socket);
        continue;
      }
      if (socket.writableLength > WS_BACKPRESSURE_LIMIT) {
        wsClients.delete(socket);
        socket.destroy();
        continue;
      }
      socket.write(frame);
    }
  }

  async function buildSnapshot() {
    const stateWarnings = [];
    const swarmzExists = fs.existsSync(swarmzDir);

    if (!swarmzExists) {
      return {
        schema_version: '1.0',
        mode: remoteReadonly ? 'remote_readonly' : readOnly ? 'readonly_local' : 'local',
        server_time: new Date().toISOString(),
        capabilities: getCapabilities(true),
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
      mode: remoteReadonly ? 'remote_readonly' : readOnly ? 'readonly_local' : 'local',
      server_time: new Date().toISOString(),
      capabilities: getCapabilities(!manifest),
      manifest,
      tasks: tasksDoc,
      agents,
      events: latest.events,
      seq_window: { min_seq: latest.min_seq, max_seq: latest.max_seq, has_more: latest.has_more },
      parse_warnings: allWarnings,
      narrator,
    };
  }

  async function writeDaemonJsonIfPossible() {
    if (!startedUrl || !fs.existsSync(swarmzDir)) return;
    try {
      await atomicWriteJson(daemonJsonPath, {
        url: startedUrl.replace(/\/$/, ''),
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
      activeWatcher = fs.watch(swarmzDir, { recursive: true }, () => scheduleSync(true));
      activeWatcher.on('error', () => {
        if (!fallbackPollTimer) fallbackPollTimer = setInterval(() => scheduleSync(false), 1000);
      });
      writeDaemonJsonIfPossible();
    } catch {
      try {
        activeWatcher = fs.watch(swarmzDir, () => scheduleSync(true));
        activeWatcher.on('error', () => {
          if (!fallbackPollTimer) fallbackPollTimer = setInterval(() => scheduleSync(false), 1000);
        });
      } catch {
        if (!fallbackPollTimer) fallbackPollTimer = setInterval(() => scheduleSync(false), 1000);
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
      if (resolved.status === 403) return sendJson(res, 403, { error: 'path_outside_allowed_root' });
      return sendJson(res, 404, {
        error: 'ui_not_built',
        message: 'Studio UI bundle not found. Run "npm --prefix ui run build".',
      });
    }

    const ext = path.extname(resolved.realPath).toLowerCase();
    const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
    const isHashedAsset = urlPath.startsWith('/assets/') && ext !== '.html';
    try {
      const stat = await fs.promises.stat(resolved.realPath);
      if (!stat.isFile()) return sendJson(res, 404, { error: 'not_found' });
      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': stat.size,
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'X-Frame-Options': 'DENY',
        'Cache-Control': isHashedAsset ? 'public, max-age=31536000, immutable' : 'no-store',
      });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(resolved.realPath).pipe(res);
    } catch {
      return sendJson(res, 404, { error: 'not_found' });
    }
  }

  async function handleApiFile(res, url) {
    const rawFilePath = url.searchParams.get('path');
    if (!rawFilePath) return sendJson(res, 400, { error: 'missing_path_param' });
    const resolved = await resolveContainedPath(rawFilePath, [repoRoot, swarmzDir]);
    if (!resolved.ok) return sendJson(res, resolved.status, { error: resolved.reason });

    let stat;
    try {
      stat = await fs.promises.stat(resolved.realPath);
      if (!stat.isFile()) return sendJson(res, 400, { error: 'not_a_file' });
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
    if (!taskId) return sendJson(res, 400, { error: 'missing_task_id' });

    const snap = await buildSnapshot();
    const task = snap.tasks?.tasks?.find((t) => t.id === taskId);
    if (!task) return sendJson(res, 404, { error: 'task_not_found' });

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
    if (!wtResolved.ok) return sendJson(res, wtResolved.status, { error: wtResolved.reason });

    const fileParam = url.searchParams.get('file');
    let relFileForGit = null;
    if (fileParam) {
      const fileResolved = await resolveContainedPath(fileParam, [wtResolved.realPath]);
      if (!fileResolved.ok) return sendJson(res, fileResolved.status, { error: fileResolved.reason });
      relFileForGit = path.relative(wtResolved.realPath, fileResolved.realPath).replace(/\\/g, '/');
    }

    let diffBase = snap.manifest?.base_commit || 'HEAD';
    let diffStdout = '';
    try {
      const args = ['diff', '--no-color', '--unified=3', diffBase];
      if (relFileForGit) args.push('--', relFileForGit);
      const out = await execFile('git', args, { cwd: wtResolved.realPath, maxBuffer: 20 * 1024 * 1024, windowsHide: true });
      diffStdout = out.stdout;
    } catch {
      diffBase = 'HEAD';
      try {
        const args = ['diff', '--no-color', '--unified=3', 'HEAD'];
        if (relFileForGit) args.push('--', relFileForGit);
        const out = await execFile('git', args, { cwd: wtResolved.realPath, maxBuffer: 20 * 1024 * 1024, windowsHide: true });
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
    if (!Number.isInteger(limit) || limit < 1) return sendJson(res, 400, { error: 'invalid_limit' });
    const clampedLimit = Math.min(limit, 200);

    await tailer.sync();
    let result;
    if (sinceRaw !== null) {
      const since = Number(sinceRaw);
      if (!Number.isInteger(since) || since < 0) return sendJson(res, 400, { error: 'invalid_since' });
      result = await tailer.readSinceSeq(since, clampedLimit);
    } else if (beforeRaw !== null) {
      const beforeSeq = Number(beforeRaw);
      if (!Number.isInteger(beforeSeq) || beforeSeq < 0) return sendJson(res, 400, { error: 'invalid_beforeSeq' });
      result = await tailer.readBeforeSeq(beforeSeq, clampedLimit);
    } else {
      result = await tailer.readLatest(clampedLimit);
    }
    return sendJson(res, 200, { ...result, parse_warnings: tailer.getParseWarnings() });
  }

  async function handleApiControl(req, res) {
    let body;
    try {
      body = await readJsonBody(req, { maxBytes: MAX_BODY_BYTES });
    } catch (err) {
      return sendJson(res, err.status ?? 400, { ok: false, code: err.code ?? 'bad_request', message: err.message });
    }

    const validated = validateControlBody(body);
    if (!validated.ok) {
      return sendJson(res, 400, { ok: false, code: 'invalid_schema', message: validated.error });
    }

    try {
      const resCtrl = await appendControl(repoRoot, validated.value);
      const snap = await readSnapshot(repoRoot);
      const currentRev = snap.manifest?.revision ?? 0;

      if (resCtrl.deduplicated) {
        return sendJson(res, 200, {
          ok: true,
          cmd_id: resCtrl.cmd?.cmd_id ?? null,
          deduplicated: true,
          revision: currentRev,
          event_seq: null,
        });
      }

      await tailer.sync();
      return sendJson(res, 202, {
        ok: true,
        cmd_id: resCtrl.cmd.cmd_id,
        deduplicated: false,
        revision: currentRev,
        event_seq: resCtrl.event?.seq ?? null,
      });
    } catch (err) {
      if (err instanceof RevisionConflictError) {
        await appendEvent(repoRoot, {
          type: 'control_applied',
          actor: validated.value.actor,
          task_id: validated.value.target?.task_id ?? null,
          refs: [],
          provenance: 'system',
          data: {
            action: validated.value.action,
            idempotency_key: validated.value.idempotency_key,
            expected_revision: err.expectedRevision,
            current_revision: err.currentRevision,
            result: 'conflict',
          },
        }).catch(() => {});
        return sendJson(res, 409, {
          ok: false,
          code: 'revision_conflict',
          expected_revision: err.expectedRevision,
          current_revision: err.currentRevision,
          message: err.message,
        });
      }
      if (err instanceof NotInitializedError) {
        return sendJson(res, 409, { ok: false, code: 'not_initialized', message: err.message });
      }
      return sendJson(res, 400, { ok: false, code: err.code ?? 'control_error', message: err.message });
    }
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
    res.write(`event: hello\ndata: ${JSON.stringify({ capabilities: getCapabilities() })}\n\n`);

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
    req.on('close', () => sseClients.delete(res));
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', `http://${req.headers.host || '127.0.0.1'}`);

      // 1. Validate Host header (DNS rebinding guard)
      const hostCheck = authorizeRequest(req, {
        token: sessionToken,
        allowedHosts,
        allowedOrigins,
        requireAuth: false,
      });
      if (!hostCheck.ok) {
        return sendJson(res, hostCheck.status, {
          ok: false,
          error: hostCheck.code,
          code: hostCheck.code,
          message: hostCheck.message,
        });
      }

      // 2. ADR-010 router-level hard block for --remote-readonly (runs BEFORE auth & routing)
      if (remoteReadonly && MUTATING_METHODS.has(req.method ?? '')) {
        return sendJson(res, 403, {
          ok: false,
          code: 'remote_readonly',
          message: 'Server is running in --remote-readonly mode; mutating requests are disabled.',
        });
      }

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

      // 3. Explicit Phase 2 legacy readOnly flag returns 405
      if (readOnly && MUTATING_METHODS.has(req.method ?? '')) {
        return sendJson(
          res,
          405,
          { error: 'read_only_daemon', message: 'Phase 2 daemon is read-only' },
          { Allow: 'GET, HEAD, OPTIONS' },
        );
      }

      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          Allow: remoteReadonly || readOnly ? 'GET, HEAD, OPTIONS' : 'GET, HEAD, OPTIONS, POST, PUT',
        });
        res.end();
        return;
      }

      // Enforce auth on all /api/v1/* GET routes when remoteReadonly is enabled
      const isApiRoute = url.pathname.startsWith('/api/');
      if (isApiRoute && remoteReadonly && req.method === 'GET') {
        const auth = authorizeRequest(req, {
          token: sessionToken,
          allowedHosts,
          allowedOrigins,
          requireAuth: true,
        });
        if (!auth.ok) {
          return sendJson(res, auth.status, { ok: false, code: auth.code, message: auth.message });
        }
      }

      // Mutating routes (loopback + Bearer + Origin)
      if (url.pathname === '/api/v1/control' && req.method === 'POST') {
        const auth = authorizeRequest(req, {
          token: sessionToken,
          allowedHosts,
          allowedOrigins,
          requireAuth: true,
          requireOrigin: false,
        });
        if (!auth.ok) {
          return sendJson(res, auth.status, { ok: false, code: auth.code, message: auth.message });
        }
        return await handleApiControl(req, res);
      }

      if (url.pathname === '/api/v1/ui-state' && req.method === 'PUT') {
        const auth = authorizeRequest(req, {
          token: sessionToken,
          allowedHosts,
          allowedOrigins,
          requireAuth: true,
          requireOrigin: false,
        });
        if (!auth.ok) {
          return sendJson(res, auth.status, { ok: false, code: auth.code, message: auth.message });
        }
        let body;
        try {
          body = await readJsonBody(req, { maxBytes: MAX_BODY_BYTES });
        } catch (err) {
          return sendJson(res, err.status ?? 400, { ok: false, code: err.code ?? 'bad_request', message: err.message });
        }
        const existing = (await readUiState(repoRoot)) ?? defaultUiState();
        const merged = {
          ...existing,
          ...(body.active_view !== undefined ? { active_view: body.active_view } : {}),
          ...(body.filters !== undefined ? { filters: body.filters } : {}),
          ...(body.inspector !== undefined ? { inspector: body.inspector } : {}),
          ...(body.drafts !== undefined ? { drafts: body.drafts } : {}),
          ...(body.replay_prefs !== undefined ? { replay_prefs: body.replay_prefs } : {}),
          schema_version: '1.0',
          revision: (existing.revision ?? 0) + 1,
        };
        const saved = await writeUiState(repoRoot, merged);
        return sendJson(res, 200, { ok: true, revision: saved.revision, updated_at: saved.updated_at });
      }

      if (url.pathname === '/api/v1/ui-state' && req.method === 'GET') {
        const state = (await readUiState(repoRoot)) ?? defaultUiState();
        return sendJson(res, 200, state);
      }

      if (MUTATING_METHODS.has(req.method ?? '')) {
        return sendJson(res, 405, { error: 'method_not_allowed' }, { Allow: 'GET, HEAD, OPTIONS' });
      }

      if (url.pathname === '/api/v1/snapshot') {
        await tailer.sync();
        const snap = await buildSnapshot();
        if (snap.manifest?.run_id) lastRunId = snap.manifest.run_id;
        return sendJson(res, 200, snap);
      }
      if (url.pathname === '/api/v1/events') return await handleApiEvents(res, url);
      if (url.pathname === '/api/v1/diff') return await handleApiDiff(res, url);
      if (url.pathname === '/api/v1/file') return await handleApiFile(res, url);
      if (url.pathname === '/api/v1/stream') return await handleSseStream(req, res, url);
      if (isApiRoute) return sendJson(res, 404, { error: 'not_found' });

      return await handleStatic(req, res, url.pathname);
    } catch (err) {
      if (!res.headersSent) {
        sendJson(res, 500, { error: 'internal_error', message: err?.message ?? String(err) });
      } else {
        res.end();
      }
    }
  });

  // Optional RFC 6455 read-only /ws log stream (strictly outbound, ADR-004)
  server.on('upgrade', (req, socket) => {
    const url = new URL(req.url ?? '/', `http://${req.headers.host || '127.0.0.1'}`);
    if (!enableWs || url.pathname !== '/ws') {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }
    if (wsClients.size >= maxWsClients) {
      socket.write('HTTP/1.1 503 Service Unavailable\r\n\r\n');
      socket.destroy();
      return;
    }

    const auth = authorizeRequest(req, {
      token: sessionToken,
      allowedHosts,
      allowedOrigins,
      requireAuth: true,
      allowWsSubprotocol: true,
    });
    if (!auth.ok) {
      socket.write(`HTTP/1.1 ${auth.status} ${auth.status === 401 ? 'Unauthorized' : 'Forbidden'}\r\n\r\n`);
      socket.destroy();
      return;
    }

    const wsKey = req.headers['sec-websocket-key'];
    if (typeof wsKey !== 'string' || !wsKey) {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }

    const accept = crypto
      .createHash('sha1')
      .update(`${wsKey}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64');

    const headers = [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`,
    ];
    const reqProto = req.headers['sec-websocket-protocol'];
    if (typeof reqProto === 'string') {
      const bearerProto = reqProto
        .split(',')
        .map((s) => s.trim())
        .find((s) => s.startsWith('swarmz.bearer.'));
      if (bearerProto) headers.push(`Sec-WebSocket-Protocol: ${bearerProto}`);
    }
    socket.write(headers.join('\r\n') + '\r\n\r\n');

    wsClients.add(socket);
    socket.on('close', () => wsClients.delete(socket));
    socket.on('error', () => wsClients.delete(socket));

    // Reject unsolicited inbound text/binary frames with WS close code 1008
    socket.on('data', (buf) => {
      if (buf.length < 2) return;
      const opcode = buf[0] & 0x0f;
      if (opcode === 0x8) {
        wsClients.delete(socket);
        socket.end();
      } else if (opcode === 0x9) {
        // ping -> pong
        socket.write(Buffer.from([0x8a, 0x00]));
      } else if (opcode === 0x1 || opcode === 0x2) {
        socket.write(encodeWsClose(1008, 'Read-only log stream'));
        wsClients.delete(socket);
        socket.end();
      }
    });
  });

  return {
    server,
    broadcast,
    broadcastWsLog,
    get readOnlyRemote() {
      return remoteReadonly;
    },
    get token() {
      return sessionToken;
    },
    get tokenPath() {
      return tokenPath;
    },
    get allowedHosts() {
      return allowedHosts;
    },
    get allowedOrigins() {
      return allowedOrigins;
    },
    get port() {
      return actualPort;
    },
    get host() {
      return bindAddr;
    },
    getStats() {
      return {
        clients: sseClients.size,
        wsClients: wsClients.size,
        lastSeq: tailer.getLastSeq(),
        offset: tailer.getOffset(),
        url: startedUrl,
        remoteReadonly,
      };
    },
    async start() {
      if (!sessionToken) {
        if (fs.existsSync(swarmzDir) || !readOnly) {
          const ensured = await ensureTokenFile(swarmzDir, { rotate: rotateToken });
          sessionToken = ensured.token;
          tokenPath = ensured.tokenPath;
        } else {
          sessionToken = generateSessionToken();
        }
      }

      await tailer.start();
      attachSwarmzWatcher();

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
          // Ignore
        }
      }

      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, bindAddr, () => {
          server.removeListener('error', reject);
          resolve();
        });
      });

      const addr = server.address();
      actualPort = typeof addr === 'object' && addr ? addr.port : port;
      const sets = buildAllowedSets(bindAddr, actualPort);
      allowedHosts = sets.allowedHosts;
      allowedOrigins = sets.allowedOrigins;
      const urlHost = bindAddr.includes(':') && !bindAddr.startsWith('[') ? `[${bindAddr}]` : bindAddr;
      startedUrl = `http://${urlHost}:${actualPort}/`;
      await writeDaemonJsonIfPossible();

      heartbeatTimer = setInterval(() => {
        for (const res of [...sseClients]) {
          if (res.writableEnded || res.destroyed) sseClients.delete(res);
          else res.write(': keepalive\n\n');
        }
      }, heartbeatMs);
      heartbeatTimer.unref?.();

      return {
        url: startedUrl,
        launchUrl: `${startedUrl}#token=${sessionToken}`,
        port: actualPort,
        host: bindAddr,
        token: sessionToken,
        tokenPath,
        remoteReadonly,
      };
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

      for (const socket of [...wsClients]) {
        try {
          socket.destroy();
        } catch {
          // Ignore
        }
      }
      wsClients.clear();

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
  const remoteReadonly = Boolean(flags.remoteReadonly);
  const bind = flags.bind ?? (remoteReadonly ? '0.0.0.0' : '127.0.0.1');

  const instance = createStudioServer({
    repoRoot: flags.repoRoot ?? process.cwd(),
    swarmzDir: flags.swarmzDir,
    uiDistDir: flags.uiDistDir,
    bind,
    port,
    remoteReadonly,
    rotateToken: Boolean(flags.rotateToken),
  });
  const info = await instance.start();
  return {
    ...info,
    close: () => instance.close(),
  };
}
