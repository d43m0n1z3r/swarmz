import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile as execFileCb, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { initRun, appendEvent, mutateState, readControlLog } from '../scripts/lib/state-store.mjs';
import { createWorktree, ensureGitRepo } from '../scripts/lib/worktree.mjs';

const execFile = promisify(execFileCb);
const BRIDGE_PATH = path.resolve('daemon/mcp-bridge.mjs');

function makeTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'swarmz-p4-mcp-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

async function setupGitRepo(t) {
  const dir = makeTempDir(t);
  await execFile('git', ['init', '-b', 'main'], { cwd: dir });
  await execFile('git', ['config', 'user.email', 't@e.com'], { cwd: dir });
  await execFile('git', ['config', 'user.name', 'T'], { cwd: dir });
  fs.writeFileSync(path.join(dir, 'big.txt'), 'line\n');
  await execFile('git', ['add', '.'], { cwd: dir });
  await execFile('git', ['commit', '-m', 'init'], { cwd: dir });
  return dir;
}

function startBridge(t, { dataDir, workspace, uiHtml }) {
  const child = spawn(
    process.execPath,
    [BRIDGE_PATH, '--data-dir', dataDir, '--workspace', workspace, '--ui-html', uiHtml],
    { stdio: ['pipe', 'pipe', 'pipe'] },
  );
  t.after(() => {
    try {
      child.kill('SIGTERM');
    } catch {
      // Ignore
    }
  });

  let stdoutBuf = '';
  const waiters = new Map();
  const rawLines = [];

  child.stdout.on('data', (chunk) => {
    stdoutBuf += chunk.toString('utf8');
    let nl = stdoutBuf.indexOf('\n');
    while (nl !== -1) {
      const line = stdoutBuf.slice(0, nl).trim();
      stdoutBuf = stdoutBuf.slice(nl + 1);
      if (line) {
        rawLines.push(line);
        const parsed = JSON.parse(line); // Asserts strict stdout JSON-RPC purity!
        const w = waiters.get(parsed.id);
        if (w) {
          waiters.delete(parsed.id);
          w.resolve(parsed);
        }
      }
      nl = stdoutBuf.indexOf('\n');
    }
  });

  let nextId = 1;
  function send(method, params = {}) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      waiters.set(id, { resolve, reject });
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      setTimeout(() => {
        if (waiters.has(id)) {
          waiters.delete(id);
          reject(new Error(`RPC timeout for ${method}`));
        }
      }, 4000);
    });
  }

  function notify(method, params = {}) {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
  }

  return { send, notify, rawLines, child };
}

test('mcp-bridge: initialize, resources/read, tools/list, open_swarmz, paging, traversal, control, ui-state', async (t) => {
  const repo = await setupGitRepo(t);
  const dataDir = makeTempDir(t);
  const emptyDir = makeTempDir(t);
  const uiHtml = path.join(dataDir, 'app.html');
  fs.writeFileSync(uiHtml, '<!doctype html><html><body>Swarmz MCP Test</body></html>');

  const gitInfo = await ensureGitRepo(repo);
  await initRun(repo, {
    title: 'MCP bridge test',
    baseBranch: gitInfo.baseBranch,
    baseCommit: gitInfo.baseCommit,
  });
  const wt = await createWorktree(repo, { runId: 'run_mcp', taskId: 't1', baseCommit: gitInfo.baseCommit });
  // Create > 1.5 MiB diff inside worktree
  fs.writeFileSync(path.join(wt.worktreePath, 'big.txt'), 'X'.repeat(1_600_000) + '\n');
  await mutateState(repo, ({ tasks }) => {
    tasks.tasks.push({
      id: 't1',
      title: 'Big diff task',
      wave: 1,
      status: 'running',
      owner: 'w1',
      depends_on: [],
      leases: ['big.txt'],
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
  await appendEvent(repo, {
    type: 'board_post',
    actor: 'w1',
    task_id: 't1',
    provenance: 'agent',
    data: { text: 'A'.repeat(1_000_000) },
  });

  const rpc = startBridge(t, { dataDir, workspace: repo, uiHtml });

  // 1. initialize
  const initRes = await rpc.send('initialize', {
    protocolVersion: '2024-11-05',
    capabilities: {},
    clientInfo: { name: 'test-client', version: '0.1.0' },
  });
  assert.ok(initRes.result?.capabilities?.resources);
  assert.ok(initRes.result?.capabilities?.tools);
  rpc.notify('notifications/initialized');

  // 2. resources/read
  const readRes = await rpc.send('resources/read', { uri: 'ui://swarmz/app.html' });
  assert.equal(readRes.result.contents[0].mimeType, 'text/html;profile=mcp-app');
  assert.ok(readRes.result.contents[0].text.includes('Swarmz MCP Test'));
  assert.equal(readRes.result.contents[0]._meta?.ui?.prefersBorder, false);

  // 3. tools/list
  const listRes = await rpc.send('tools/list');
  const tools = listRes.result.tools;
  const openTool = tools.find((x) => x.name === 'open_swarmz');
  assert.ok(openTool);
  const entrypoints = openTool._meta?.['com.google.antigravity/ui']?.entrypoints;
  assert.ok(entrypoints.some((e) => e.type === 'aux_pane' && e.hideFloatingComposer === true));
  assert.ok(entrypoints.some((e) => e.type === 'global'));

  for (const name of [
    'swarmz_get_snapshot',
    'swarmz_get_events',
    'swarmz_get_diff',
    'swarmz_control',
    'swarmz_save_ui_state',
  ]) {
    const tool = tools.find((x) => x.name === name);
    assert.ok(tool, `missing tool ${name}`);
    assert.deepEqual(tool._meta?.ui?.visibility, ['app'], name);
  }

  // 4. open_swarmz({}) in populated repo and empty dir
  const openRepo = await rpc.send('tools/call', { name: 'open_swarmz', arguments: {} });
  assert.equal(openRepo.result.structuredContent.capabilities.has_repo, true);
  assert.ok(Buffer.byteLength(JSON.stringify(openRepo.result.structuredContent)) < 950_000);

  const openEmpty = await rpc.send('tools/call', {
    name: 'open_swarmz',
    arguments: { workspace_path: emptyDir },
  });
  assert.equal(openEmpty.result.structuredContent.capabilities.has_repo, false);

  // 5. swarmz_get_events: limit > 200 rejected; oversized event trimmed < 900_000
  const badLimit = await rpc.send('tools/call', { name: 'swarmz_get_events', arguments: { limit: 201 } });
  assert.equal(badLimit.result.isError, true);

  const evRes = await rpc.send('tools/call', { name: 'swarmz_get_events', arguments: { limit: 10 } });
  const evBytes = Buffer.byteLength(JSON.stringify(evRes.result.structuredContent), 'utf8');
  assert.ok(evBytes < 950_000, `expected < 950KB, got ${evBytes}`);

  // 6. swarmz_get_diff: pages > 1.5 MiB diff & blocks path traversal
  const diffPage = await rpc.send('tools/call', {
    name: 'swarmz_get_diff',
    arguments: { task_id: 't1', offset: 0, max_bytes: 262144 },
  });
  assert.equal(diffPage.result.structuredContent.has_more, true);
  assert.ok(diffPage.result.structuredContent.total_bytes > 1_500_000);
  assert.ok(Buffer.byteLength(JSON.stringify(diffPage.result.structuredContent)) < 1_048_576);

  const badDiff = await rpc.send('tools/call', {
    name: 'swarmz_get_diff',
    arguments: { task_id: 't1', file: '../../etc/passwd' },
  });
  assert.equal(badDiff.result.isError, true);

  // 7. swarmz_control: idempotency, conflict, source: studio_mcp
  const ctrl1 = await rpc.send('tools/call', {
    name: 'swarmz_control',
    arguments: { action: 'pause', idempotency_key: 'mcp-idem-1', expected_revision: 2 },
  });
  assert.equal(ctrl1.result.structuredContent.ok, true);
  assert.equal(ctrl1.result.structuredContent.deduplicated, false);

  const ctrlDup = await rpc.send('tools/call', {
    name: 'swarmz_control',
    arguments: { action: 'pause', idempotency_key: 'mcp-idem-1', expected_revision: 2 },
  });
  assert.equal(ctrlDup.result.structuredContent.deduplicated, true);

  const ctrlConflict = await rpc.send('tools/call', {
    name: 'swarmz_control',
    arguments: { action: 'pause', idempotency_key: 'mcp-idem-2', expected_revision: 99 },
  });
  assert.equal(ctrlConflict.result.structuredContent.conflict, true);

  const log = await readControlLog(repo);
  assert.equal(log.commands.length, 1);
  assert.equal(log.commands[0].source, 'studio_mcp');

  // 8. swarmz_save_ui_state: persist and cap 64 KiB
  const saveOk = await rpc.send('tools/call', {
    name: 'swarmz_save_ui_state',
    arguments: { state: { active_view: 'kanban' } },
  });
  assert.equal(saveOk.result.structuredContent.ok, true);
  assert.equal(saveOk.result.structuredContent.storage, 'repo');

  const saveTooBig = await rpc.send('tools/call', {
    name: 'swarmz_save_ui_state',
    arguments: { state: { blob: 'x'.repeat(70000) } },
  });
  assert.equal(saveTooBig.result.isError, true);

  // Oversized UI HTML check
  const bigHtml = path.join(dataDir, 'big.html');
  fs.writeFileSync(bigHtml, 'x'.repeat(10 * 1024 * 1024 + 5));
  const rpcBig = startBridge(t, { dataDir, workspace: repo, uiHtml: bigHtml });
  await rpcBig.send('initialize', {
    protocolVersion: '2024-11-05',
    capabilities: {},
    clientInfo: { name: 'test-client', version: '0.1.0' },
  });
  const bigRead = await rpcBig.send('resources/read', { uri: 'ui://swarmz/app.html' });
  assert.ok(bigRead.error, 'expected error for >10 MiB HTML resource');
});

test('mcp-bridge: initializes cleanly when launched through a symlinked plugin root', async (t) => {
  const tmpDir = makeTempDir(t);
  const dataDir = path.join(tmpDir, 'data');
  const linkRoot = path.join(tmpDir, 'swarmz-plugin-link');
  const repoRoot = path.resolve('.');
  fs.symlinkSync(repoRoot, linkRoot, 'dir');

  const symlinkBridge = path.join(linkRoot, 'daemon', 'mcp-bridge.mjs');
  const uiHtml = path.join(dataDir, 'app.html');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(uiHtml, '<!doctype html><html><body>Symlink Test</body></html>');

  const child = spawn(
    process.execPath,
    [symlinkBridge, '--data-dir', dataDir, '--workspace', tmpDir, '--ui-html', uiHtml],
    { stdio: ['pipe', 'pipe', 'pipe'] },
  );
  t.after(() => {
    try {
      child.kill('SIGTERM');
    } catch {
      // Ignore
    }
  });

  const initResp = await new Promise((resolve, reject) => {
    let stdoutBuf = '';
    const timer = setTimeout(() => reject(new Error('EOF or timeout initializing symlinked mcp-bridge')), 4000);
    child.stdout.on('data', (chunk) => {
      stdoutBuf += chunk.toString('utf8');
      const nl = stdoutBuf.indexOf('\n');
      if (nl !== -1) {
        clearTimeout(timer);
        resolve(JSON.parse(stdoutBuf.slice(0, nl).trim()));
      }
    });
    child.on('exit', (code) => {
      if (!stdoutBuf.includes('\n')) {
        clearTimeout(timer);
        reject(new Error(`symlinked mcp-bridge exited early with code ${code} (EOF)`));
      }
    });
    child.stdin.write(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'symlink-test', version: '0.1.0' },
        },
      }) + '\n',
    );
  });

  assert.equal(initResp.result?.serverInfo?.name, 'swarmz_studio');
});
