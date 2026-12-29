import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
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

function httpRequest(port, method, reqPath, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, method, path: reqPath, headers },
      (res) => {
        let body = '';
        res.on('data', (c) => (body += c.toString()));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
      },
    );
    req.on('error', reject);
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

  const daemon = createStudioServer({ repoRoot: dir, port: 0 });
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
  const daemon = createStudioServer({ repoRoot: dir, port: 0 });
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
