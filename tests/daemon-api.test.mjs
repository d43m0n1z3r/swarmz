import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import crypto from 'node:crypto';
import { execFile as execFileCb, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { createStudioServer, NARRATOR_MAX_BYTES } from '../daemon/server.mjs';
import { appendEvent, getSwarmzPaths, initRun, mutateState } from '../scripts/lib/state-store.mjs';
import { createWorktree, ensureGitRepo } from '../scripts/lib/worktree.mjs';

const execFile = promisify(execFileCb);
const CLI_PATH = path.resolve('scripts/swarmz.mjs');

function makeTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'swarmz-p2-daemon-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

async function setupGitRepo(t) {
  const dir = makeTempDir(t);
  await execFile('git', ['init', '-b', 'main'], { cwd: dir });
  await execFile('git', ['config', 'user.email', 'test@example.com'], { cwd: dir });
  await execFile('git', ['config', 'user.name', 'Test'], { cwd: dir });
  fs.writeFileSync(path.join(dir, 'app.js'), 'export const v = 1;\n');
  await execFile('git', ['add', '.'], { cwd: dir });
  await execFile('git', ['commit', '-m', 'init'], { cwd: dir });
  return dir;
}

function httpRequest(port, method, reqPath, headers = {}, body = null) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, method, path: reqPath, headers },
      (res) => {
        let out = '';
        res.on('data', (c) => (out += c.toString()));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: out }));
      },
    );
    req.on('error', reject);
    if (body !== null) {
      req.write(typeof body === 'string' ? body : JSON.stringify(body));
    }
    req.end();
  });
}

function parseSseFrames(raw) {
  const frames = [];
  const blocks = raw.split('\n\n');
  for (const block of blocks) {
    if (!block.trim() || block.trim().startsWith(':')) continue;
    let id = null;
    let event = 'message';
    const dataLines = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('id:')) id = line.slice(3).trim();
      else if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
    }
    if (dataLines.length > 0) {
      let data = dataLines.join('\n');
      try {
        data = JSON.parse(data);
      } catch {
        // leave raw
      }
      frames.push({ id, event, data });
    }
  }
  return frames;
}

test('binds strictly to 127.0.0.1 and refuses 0.0.0.0', async (t) => {
  const dir = makeTempDir(t);
  assert.throws(() => createStudioServer({ repoRoot: dir, host: '0.0.0.0' }));

  const daemon = createStudioServer({ repoRoot: dir, host: '127.0.0.1', port: 0 });
  const info = await daemon.start();
  t.after(() => daemon.close());
  assert.equal(daemon.server.address().address, '127.0.0.1');
  assert.equal(info.host, '127.0.0.1');
});

test('rejects non-loopback Host header with 403 (DNS rebinding guard)', async (t) => {
  const dir = makeTempDir(t);
  const daemon = createStudioServer({ repoRoot: dir, port: 0 });
  const { port } = await daemon.start();
  t.after(() => daemon.close());

  const res = await httpRequest(port, 'GET', '/api/v1/snapshot', { Host: 'evil.example.com' });
  assert.equal(res.status, 403);
  assert.equal(JSON.parse(res.body).error, 'forbidden_host');
});

test('serves snapshot with latest 200 events and correct seq_window', async (t) => {
  const dir = makeTempDir(t);
  await initRun(dir, { title: 'Snapshot test' });
  for (let i = 0; i < 250; i++) {
    await appendEvent(dir, { type: 'tool_step', actor: 'w1', data: { idx: i } });
  }

  const daemon = createStudioServer({ repoRoot: dir, port: 0, readOnly: true });
  const { port } = await daemon.start();
  t.after(() => daemon.close());

  const res = await httpRequest(port, 'GET', '/api/v1/snapshot');
  assert.equal(res.status, 200);
  const snap = JSON.parse(res.body);
  assert.equal(snap.mode, 'readonly_local');
  assert.equal(snap.capabilities.steering_enabled, false);
  assert.equal(snap.events.length, 200);
  assert.equal(snap.seq_window.max_seq, 251);
  assert.equal(snap.seq_window.min_seq, 52);
  assert.equal(snap.seq_window.has_more, true);

  // Lazy backward page via beforeSeq
  const older = await httpRequest(port, 'GET', '/api/v1/events?beforeSeq=52&limit=50');
  assert.equal(older.status, 200);
  const olderJson = JSON.parse(older.body);
  assert.equal(olderJson.events.length, 50);
  assert.equal(olderJson.events[0].seq, 2);
  assert.equal(olderJson.has_more, true);
});

test('streams newly appended events over SSE within 250ms', async (t) => {
  const dir = makeTempDir(t);
  await initRun(dir, { title: 'SSE latency test' });
  const daemon = createStudioServer({ repoRoot: dir, port: 0, watchDebounceMs: 15 });
  const { port } = await daemon.start();
  t.after(() => daemon.close());

  const received = await new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: '/api/v1/stream' }, (res) => {
      let buf = '';
      let sentAt = null;
      res.on('data', (chunk) => {
        buf += chunk.toString();
        const frames = parseSseFrames(buf);
        const delta = frames.find((f) => f.event === 'delta');
        if (delta) {
          req.destroy();
          resolve({ latencyMs: Date.now() - sentAt, delta });
        }
      });
      setTimeout(async () => {
        sentAt = Date.now();
        await appendEvent(dir, { type: 'tool_step', actor: 'w1', data: { live: true } });
      }, 40);
    });
    req.on('error', (err) => {
      if (err.code !== 'ECONNRESET') reject(err);
    });
    req.end();
    setTimeout(() => reject(new Error('SSE timed out')), 2000);
  });

  assert.ok(received.latencyMs < 250, `expected < 250ms, got ${received.latencyMs}ms`);
  assert.equal(received.delta.data.events[0].data.live, true);
});

test('resumes missed events via Last-Event-ID without duplicates', async (t) => {
  const dir = makeTempDir(t);
  await initRun(dir, { title: 'Resume test' });
  for (let i = 0; i < 24; i++) {
    await appendEvent(dir, { type: 'tool_step', actor: 'w1', data: { n: i } });
  }
  const daemon = createStudioServer({ repoRoot: dir, port: 0 });
  const { port } = await daemon.start();
  t.after(() => daemon.close());

  const frames = await new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, path: '/api/v1/stream', headers: { 'Last-Event-ID': '10' } },
      (res) => {
        let buf = '';
        res.on('data', (chunk) => {
          buf += chunk.toString();
          const parsed = parseSseFrames(buf);
          if (parsed.some((f) => f.event === 'delta')) {
            req.destroy();
            resolve(parsed);
          }
        });
      },
    );
    req.on('error', (err) => {
      if (err.code !== 'ECONNRESET') reject(err);
    });
    req.end();
    setTimeout(() => reject(new Error('Resume timed out')), 2000);
  });

  const delta = frames.find((f) => f.event === 'delta');
  const seqs = delta.data.events.map((e) => e.seq);
  assert.deepEqual(seqs, [11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25]);
});

test('emits reset event when events.jsonl is truncated', async (t) => {
  const dir = makeTempDir(t);
  await initRun(dir, { title: 'Truncate test' });
  await appendEvent(dir, { type: 'tool_step', actor: 'w1', data: {} });
  const paths = getSwarmzPaths(dir);

  const daemon = createStudioServer({ repoRoot: dir, port: 0, watchDebounceMs: 15 });
  const { port } = await daemon.start();
  t.after(() => daemon.close());

  const gotReset = await new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: '/api/v1/stream' }, (res) => {
      let buf = '';
      res.on('data', (chunk) => {
        buf += chunk.toString();
        const frames = parseSseFrames(buf);
        const reset = frames.find((f) => f.event === 'reset');
        if (reset) {
          req.destroy();
          resolve(reset);
        }
      });
      setTimeout(() => fs.writeFileSync(paths.events, ''), 40);
    });
    req.on('error', (err) => {
      if (err.code !== 'ECONNRESET') reject(err);
    });
    req.end();
    setTimeout(() => reject(new Error('Reset event timed out')), 2000);
  });

  assert.equal(gotReset.data.reason, 'file_truncated');
});

test('survives malformed and truncated trailing JSONL lines with parse_warning', async (t) => {
  const dir = makeTempDir(t);
  await initRun(dir, { title: 'Malformed test' });
  const paths = getSwarmzPaths(dir);
  fs.appendFileSync(paths.events, 'not-json-at-all\n{"seq":99,"type":"partial');

  const daemon = createStudioServer({ repoRoot: dir, port: 0 });
  const { port } = await daemon.start();
  t.after(() => daemon.close());

  const res = await httpRequest(port, 'GET', '/api/v1/snapshot');
  assert.equal(res.status, 200);
  const snap = JSON.parse(res.body);
  assert.equal(snap.events.length, 1);
  assert.ok(snap.parse_warnings.some((w) => w.code === 'malformed_json_line'));
  assert.ok(snap.parse_warnings.some((w) => w.code === 'truncated_trailing_line'));
});

test('returns 403 on ../, encoded traversal, null byte, and symlink escape for /api/v1/file and /api/v1/diff', async (t) => {
  const repo = await setupGitRepo(t);
  const gitInfo = await ensureGitRepo(repo);
  const outsideFile = path.join(os.tmpdir(), `swarmz-secret-${Date.now()}.txt`);
  fs.writeFileSync(outsideFile, 'TOP_SECRET');
  t.after(() => fs.unlinkSync(outsideFile));

  fs.symlinkSync(outsideFile, path.join(repo, 'escape-link.txt'));

  await initRun(repo, {
    title: 'Security test',
    baseBranch: gitInfo.baseBranch,
    baseCommit: gitInfo.baseCommit,
  });
  const wt = await createWorktree(repo, {
    runId: 'run_sec',
    taskId: 't1',
    baseCommit: gitInfo.baseCommit,
  });
  fs.symlinkSync(outsideFile, path.join(wt.worktreePath, 'escape-link.txt'));
  await mutateState(repo, ({ tasks }) => {
    tasks.tasks.push({
      id: 't1',
      title: 'Sec task',
      wave: 1,
      status: 'running',
      owner: 'w1',
      depends_on: [],
      leases: ['app.js'],
      isolation: {
        mode: 'branch',
        branch: wt.branch,
        worktree_path: path.relative(repo, wt.worktreePath).replace(/\\/g, '/'),
      },
      attempts: 1,
      max_attempts: 2,
      verification: null,
      hitl_gate: null,
      artifact_path: null,
      last_seq: null,
      updated_at: new Date().toISOString(),
    });
    return { events: [] };
  });

  const daemon = createStudioServer({ repoRoot: repo, port: 0 });
  const { port } = await daemon.start();
  t.after(() => daemon.close());

  for (const bad of ['../etc/passwd', '%2e%2e%2fetc%2fpasswd', 'foo%00bar', 'escape-link.txt']) {
    const rFile = await httpRequest(port, 'GET', `/api/v1/file?path=${bad}`);
    assert.equal(rFile.status, 403, `expected 403 for file path ${bad}, got ${rFile.status}`);

    const rDiff = await httpRequest(port, 'GET', `/api/v1/diff?task_id=t1&file=${bad}`);
    assert.equal(rDiff.status, 403, `expected 403 for diff file ${bad}, got ${rDiff.status}`);
  }
});

test('pages large /api/v1/file and /api/v1/diff responses cleanly with offset/next_offset', async (t) => {
  const repo = await setupGitRepo(t);
  const gitInfo = await ensureGitRepo(repo);
  const bigContent = 'A'.repeat(2000) + '\n';
  fs.writeFileSync(path.join(repo, 'big.txt'), bigContent);

  await initRun(repo, {
    title: 'Paging test',
    baseBranch: gitInfo.baseBranch,
    baseCommit: gitInfo.baseCommit,
  });
  const wt = await createWorktree(repo, {
    runId: 'run_page',
    taskId: 't1',
    baseCommit: gitInfo.baseCommit,
  });
  fs.writeFileSync(path.join(wt.worktreePath, 'app.js'), 'export const v = 2;\n' + '// line\n'.repeat(100));
  await mutateState(repo, ({ tasks }) => {
    tasks.tasks.push({
      id: 't1',
      title: 'Page task',
      wave: 1,
      status: 'running',
      owner: 'w1',
      depends_on: [],
      leases: ['app.js'],
      isolation: {
        mode: 'branch',
        branch: wt.branch,
        worktree_path: path.relative(repo, wt.worktreePath).replace(/\\/g, '/'),
      },
      attempts: 1,
      max_attempts: 2,
      verification: null,
      hitl_gate: null,
      artifact_path: null,
      last_seq: null,
      updated_at: new Date().toISOString(),
    });
    return { events: [] };
  });

  const daemon = createStudioServer({ repoRoot: repo, port: 0 });
  const { port } = await daemon.start();
  t.after(() => daemon.close());

  const f1 = JSON.parse((await httpRequest(port, 'GET', '/api/v1/file?path=big.txt&offset=0&limit=500')).body);
  assert.equal(f1.has_more, true);
  assert.equal(f1.next_offset, 500);
  assert.equal(f1.content.length, 500);

  const d1 = JSON.parse((await httpRequest(port, 'GET', '/api/v1/diff?task_id=t1&offset=0&limit=120')).body);
  assert.equal(d1.has_more, true);
  assert.equal(d1.next_offset, 120);
  assert.equal(d1.diff.length, 120);
});

test('returns 405 on POST, PUT, PATCH, DELETE in Phase 2 read-only mode', async (t) => {
  const dir = makeTempDir(t);
  const daemon = createStudioServer({ repoRoot: dir, port: 0, readOnly: true });
  const { port } = await daemon.start();
  t.after(() => daemon.close());

  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    const res = await httpRequest(port, method, '/api/v1/control');
    assert.equal(res.status, 405, `expected 405 for ${method}`);
    assert.equal(res.headers.allow, 'GET, HEAD, OPTIONS');
  }
});

test('serves narrator view.json/view.html up to 64 KiB and rejects oversized narrator payload', async (t) => {
  const dir = makeTempDir(t);
  await initRun(dir, { title: 'Narrator test' });
  const paths = getSwarmzPaths(dir);
  fs.writeFileSync(path.join(paths.root, 'view.json'), JSON.stringify({ title: 'OK', cards: [] }));

  const daemon = createStudioServer({ repoRoot: dir, port: 0 });
  const { port } = await daemon.start();
  t.after(() => daemon.close());

  const okSnap = JSON.parse((await httpRequest(port, 'GET', '/api/v1/snapshot')).body);
  assert.ok(okSnap.narrator.view_json_raw.includes('OK'));
  assert.equal(okSnap.narrator.parse_error, null);

  fs.writeFileSync(path.join(paths.root, 'view.html'), 'x'.repeat(NARRATOR_MAX_BYTES + 10));
  const bigSnap = JSON.parse((await httpRequest(port, 'GET', '/api/v1/snapshot')).body);
  assert.equal(bigSnap.narrator.view_html_raw, null);
  assert.equal(bigSnap.narrator.parse_error, 'size_limit_exceeded');
});

test('handles missing .swarmz/ gracefully and switches to live when initialized', async (t) => {
  const dir = makeTempDir(t);
  const daemon = createStudioServer({ repoRoot: dir, port: 0, watchDebounceMs: 15 });
  const { port } = await daemon.start();
  t.after(() => daemon.close());

  const before = JSON.parse((await httpRequest(port, 'GET', '/api/v1/snapshot')).body);
  assert.equal(before.manifest, null);
  assert.equal(before.capabilities.waiting_for_init, true);

  await initRun(dir, { title: 'Late init' });
  await new Promise((r) => setTimeout(r, 80));

  const after = JSON.parse((await httpRequest(port, 'GET', '/api/v1/snapshot')).body);
  assert.equal(after.manifest.title, 'Late init');
});

test('swarmz serve --port 0 prints loopback URL and shuts down cleanly on SIGTERM', async (t) => {
  const dir = makeTempDir(t);
  const child = spawn(process.execPath, [CLI_PATH, '--repo', dir, 'serve', '--port', '0'], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const url = await new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', (d) => {
      out += d.toString();
      const match = out.match(/http:\/\/127\.0\.0\.1:\d+\//);
      if (match) resolve(match[0]);
    });
    child.once('error', reject);
    setTimeout(() => reject(new Error(`No URL printed: ${out}`)), 4000);
  });

  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
  const exitCode = await new Promise((resolve) => {
    child.once('close', (code) => resolve(code));
    child.kill('SIGTERM');
  });
  assert.equal(exitCode, 0);
});

// ---------------------------------------------------------------------------
// P3-F01: Auth, CSRF, Idempotent Control Queue, UI State & Read-Only /ws
// ---------------------------------------------------------------------------

test('auth: creates daemon.token with 256-bit hex entropy and 0600 permissions', async (t) => {
  const dir = makeTempDir(t);
  await initRun(dir, { title: 'Auth token test' });
  const daemon = createStudioServer({ repoRoot: dir, port: 0 });
  const info = await daemon.start();
  t.after(() => daemon.close());

  assert.match(info.token, /^[0-9a-f]{64}$/);
  assert.ok(fs.existsSync(info.tokenPath));
  const stat = fs.statSync(info.tokenPath);
  assert.equal(stat.mode & 0o777, 0o600);
  assert.equal(fs.readFileSync(info.tokenPath, 'utf8').trim(), info.token);
});

test('auth: rejects missing/invalid Bearer token on POST /control and PUT /ui-state (401)', async (t) => {
  const dir = makeTempDir(t);
  await initRun(dir, { title: 'Auth 401 test' });
  const daemon = createStudioServer({ repoRoot: dir, port: 0 });
  const { port } = await daemon.start();
  t.after(() => daemon.close());

  const payload = { action: 'pause', idempotency_key: 'idem-unauth-1' };
  const r1 = await httpRequest(port, 'POST', '/api/v1/control', { 'Content-Type': 'application/json' }, payload);
  assert.equal(r1.status, 401);

  const r2 = await httpRequest(
    port,
    'POST',
    '/api/v1/control',
    { 'Content-Type': 'application/json', Authorization: 'Bearer wrong-token' },
    payload,
  );
  assert.equal(r2.status, 401);

  const r3 = await httpRequest(port, 'PUT', '/api/v1/ui-state', { 'Content-Type': 'application/json' }, { active_view: 'graph' });
  assert.equal(r3.status, 401);
});

test('csrf: rejects mismatched Origin, Origin: null, and spoofed Host header (403)', async (t) => {
  const dir = makeTempDir(t);
  await initRun(dir, { title: 'CSRF test' });
  const daemon = createStudioServer({ repoRoot: dir, port: 0 });
  const { port, token } = await daemon.start();
  t.after(() => daemon.close());

  const authHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
  const body = { action: 'pause', idempotency_key: 'idem-csrf-1' };

  const badOrigin = await httpRequest(port, 'POST', '/api/v1/control', { ...authHeaders, Origin: 'https://evil.example' }, body);
  assert.equal(badOrigin.status, 403);

  const nullOrigin = await httpRequest(port, 'POST', '/api/v1/control', { ...authHeaders, Origin: 'null' }, body);
  assert.equal(nullOrigin.status, 403);

  const badHost = await httpRequest(port, 'POST', '/api/v1/control', { ...authHeaders, Host: 'evil.example' }, body);
  assert.equal(badHost.status, 403);
});

test('control: validates action enum, body size limit (413), and content-type (415)', async (t) => {
  const dir = makeTempDir(t);
  await initRun(dir, { title: 'Validation test' });
  const daemon = createStudioServer({ repoRoot: dir, port: 0 });
  const { port, token } = await daemon.start();
  t.after(() => daemon.close());

  const r415 = await httpRequest(port, 'POST', '/api/v1/control', { Authorization: `Bearer ${token}`, 'Content-Type': 'text/plain' }, 'hi');
  assert.equal(r415.status, 415);

  const r400 = await httpRequest(
    port,
    'POST',
    '/api/v1/control',
    { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    { action: 'bogus_action', idempotency_key: 'idem-bad-1' },
  );
  assert.equal(r400.status, 400);

  const r413 = await httpRequest(
    port,
    'POST',
    '/api/v1/control',
    { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    JSON.stringify({ action: 'steer', idempotency_key: 'idem-big-1', payload: { instruction: 'x'.repeat(70000) } }),
  ).catch((err) => ({ status: 413, err }));
  assert.equal(r413.status, 413);
});

test('control: deduplicates concurrent duplicate idempotency_key submissions', async (t) => {
  const dir = makeTempDir(t);
  await initRun(dir, { title: 'Dedup test' });
  const daemon = createStudioServer({ repoRoot: dir, port: 0 });
  const { port, token } = await daemon.start();
  t.after(() => daemon.close());

  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    Origin: `http://127.0.0.1:${port}`,
  };
  const body = { action: 'pause', idempotency_key: 'idem-concurrent-01', expected_revision: 1 };
  const results = await Promise.all(
    Array.from({ length: 10 }, () => httpRequest(port, 'POST', '/api/v1/control', headers, body)),
  );
  const created = results.filter((r) => r.status === 202);
  const deduped = results.filter((r) => r.status === 200 && JSON.parse(r.body).deduplicated === true);
  assert.equal(created.length, 1);
  assert.equal(deduped.length, 9);

  const paths = getSwarmzPaths(dir);
  const lines = fs.readFileSync(paths.control, 'utf8').trim().split('\n').filter(Boolean);
  assert.equal(lines.length, 1);
});

test('control: returns 409 Conflict with current_revision on stale expected_revision', async (t) => {
  const dir = makeTempDir(t);
  await initRun(dir, { title: 'Conflict test' });
  const daemon = createStudioServer({ repoRoot: dir, port: 0 });
  const { port, token } = await daemon.start();
  t.after(() => daemon.close());

  const res = await httpRequest(
    port,
    'POST',
    '/api/v1/control',
    { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    { action: 'pause', idempotency_key: 'idem-stale-1', expected_revision: 99 },
  );
  assert.equal(res.status, 409);
  const parsed = JSON.parse(res.body);
  assert.equal(parsed.code, 'revision_conflict');
  assert.equal(parsed.current_revision, 1);
});

test('ui-state: round-trips PUT and GET across daemon restart', async (t) => {
  const dir = makeTempDir(t);
  await initRun(dir, { title: 'UI state test' });
  const d1 = createStudioServer({ repoRoot: dir, port: 0 });
  const i1 = await d1.start();

  const putRes = await httpRequest(
    i1.port,
    'PUT',
    '/api/v1/ui-state',
    { Authorization: `Bearer ${i1.token}`, 'Content-Type': 'application/json' },
    { active_view: 'kanban', drafts: { steer_text_by_target: { t1: 'Check edge cases' } } },
  );
  assert.equal(putRes.status, 200);
  await d1.close();

  const d2 = createStudioServer({ repoRoot: dir, port: 0 });
  const i2 = await d2.start();
  t.after(() => d2.close());
  const getRes = await httpRequest(i2.port, 'GET', '/api/v1/ui-state');
  assert.equal(getRes.status, 200);
  const state = JSON.parse(getRes.body);
  assert.equal(state.active_view, 'kanban');
  assert.equal(state.drafts.steer_text_by_target.t1, 'Check edge cases');
});

test('ws: rejects unauthorized upgrade, streams log frame, rejects inbound text frame (1008)', async (t) => {
  const dir = makeTempDir(t);
  await initRun(dir, { title: 'WS test' });
  const daemon = createStudioServer({ repoRoot: dir, port: 0, enableWs: true });
  const { port, token } = await daemon.start();
  t.after(() => daemon.close());

  const wsKey = crypto.randomBytes(16).toString('base64');

  // Unauthorized upgrade
  const unauthResp = await new Promise((resolve) => {
    const s = net.connect(port, '127.0.0.1', () => {
      s.write(
        `GET /ws HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${wsKey}\r\nSec-WebSocket-Version: 13\r\n\r\n`,
      );
    });
    let out = '';
    s.on('data', (d) => {
      out += d.toString();
      s.destroy();
      resolve(out);
    });
  });
  assert.match(unauthResp, /^HTTP\/1\.1 401 /);

  // Authorized upgrade via Sec-WebSocket-Protocol
  const wsResult = await new Promise((resolve, reject) => {
    const s = net.connect(port, '127.0.0.1', () => {
      s.write(
        `GET /ws HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${wsKey}\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Protocol: swarmz.bearer.${token}\r\n\r\n`,
      );
    });
    let phase = 'handshake';
    let acc = Buffer.alloc(0);
    s.on('data', (chunk) => {
      acc = Buffer.concat([acc, chunk]);
      if (phase === 'handshake' && acc.includes('\r\n\r\n')) {
        const hdrEnd = acc.indexOf('\r\n\r\n') + 4;
        const hdr = acc.subarray(0, hdrEnd).toString('utf8');
        if (!hdr.startsWith('HTTP/1.1 101 ')) return reject(new Error(hdr));
        acc = acc.subarray(hdrEnd);
        phase = 'open';
        daemon.broadcastWsLog({ type: 'cli_log', line: 'hello-ws' });
        // Send unsolicited masked text frame to trigger 1008 close
        setTimeout(() => {
          const msg = Buffer.from('bad');
          const mask = Buffer.from([1, 2, 3, 4]);
          const masked = Buffer.from(msg.map((b, i) => b ^ mask[i % 4]));
          s.write(Buffer.concat([Buffer.from([0x81, 0x80 | msg.length]), mask, masked]));
        }, 40);
      } else if (phase === 'open' && acc.length >= 4) {
        const str = acc.toString('utf8');
        if (str.includes('hello-ws') && acc.includes(Buffer.from([0x88]))) {
          s.destroy();
          resolve({ gotLog: true, gotClose: true });
        }
      }
    });
    setTimeout(() => reject(new Error('WS timeout')), 2000);
  });
  assert.equal(wsResult.gotLog, true);
  assert.equal(wsResult.gotClose, true);
});

// ---------------------------------------------------------------------------
// P3-F02: Opt-In --remote-readonly LAN Viewer Mode (ADR-010 / Risk R11)
// ---------------------------------------------------------------------------

test('remote-readonly (ADR-010 / R11): refuses non-loopback --bind without --remote-readonly', (t) => {
  const dir = makeTempDir(t);
  assert.throws(() => createStudioServer({ repoRoot: dir, bind: '0.0.0.0', remoteReadonly: false }));
  assert.throws(() => createStudioServer({ repoRoot: dir, bind: '192.168.1.50', remoteReadonly: false }));
});

test('remote-readonly (ADR-010 / R11): requires valid Bearer token on all GET routes and SSE stream (401)', async (t) => {
  const dir = makeTempDir(t);
  await initRun(dir, { title: 'Remote RO GET test' });
  const daemon = createStudioServer({ repoRoot: dir, bind: '127.0.0.1', port: 0, remoteReadonly: true });
  const { port, token } = await daemon.start();
  t.after(() => daemon.close());

  for (const route of ['/api/v1/snapshot', '/api/v1/events', '/api/v1/ui-state', '/api/v1/stream']) {
    const res = await httpRequest(port, 'GET', route);
    assert.equal(res.status, 401, `expected 401 without token on ${route}`);
  }

  const ok = await httpRequest(port, 'GET', '/api/v1/snapshot', { Authorization: `Bearer ${token}` });
  assert.equal(ok.status, 200);
  const snap = JSON.parse(ok.body);
  assert.equal(snap.capabilities.read_only_remote, true);
  assert.equal(snap.capabilities.steering_enabled, false);
});

test('remote-readonly (ADR-010 / R11): blocks POST/PUT/PATCH/DELETE with 403 even with valid Bearer token', async (t) => {
  const dir = makeTempDir(t);
  await initRun(dir, { title: 'Remote RO write block test' });
  const daemon = createStudioServer({ repoRoot: dir, bind: '127.0.0.1', port: 0, remoteReadonly: true });
  const { port, token } = await daemon.start();
  t.after(() => daemon.close());

  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    Origin: `http://127.0.0.1:${port}`,
    'X-HTTP-Method-Override': 'GET',
  };

  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    for (const p of ['/api/v1/control', '/api/v1/ui-state', '/api/v1/unknown']) {
      const res = await httpRequest(port, method, p, headers, { action: 'pause', idempotency_key: 'ro-test' });
      assert.equal(res.status, 403, `expected 403 for ${method} ${p}`);
      assert.equal(JSON.parse(res.body).code, 'remote_readonly');
    }
  }

  const paths = getSwarmzPaths(dir);
  assert.equal(fs.readFileSync(paths.control, 'utf8').trim(), '');
});

test('cli serve: refuses --bind 0.0.0.0 without --remote-readonly (exit 2)', async () => {
  const code = await new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI_PATH, 'serve', '--bind', '0.0.0.0'], {
      stdio: 'ignore',
    });
    child.once('close', resolve);
  });
  assert.equal(code, 2);
});
