#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  registerAppResource,
  registerAppTool,
  RESOURCE_MIME_TYPE,
} from '@modelcontextprotocol/ext-apps/server';
import {
  appendControl,
  atomicWriteJson,
  CONTROL_ACTIONS,
  getSwarmzPaths,
  readEvents,
  readSnapshot,
  readUiState,
  RevisionConflictError,
  writeUiState,
} from '../scripts/lib/state-store.mjs';
import { auditDiffAgainstLeases } from '../scripts/lib/leases.mjs';
import { getWorktreeDiff, getWorktreeStatus } from '../scripts/lib/worktree.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.resolve(__dirname, '..');

export const UI_RESOURCE_URI = 'ui://swarmz/app.html';
export const MAX_UI_HTML_BYTES = 10 * 1024 * 1024; // 10 MiB hard cap
export const SAFE_PAYLOAD_BYTES = 900_000; // safe margin under 1 MiB CallToolResult cap
export const MAX_UI_STATE_BYTES = 65_536; // 64 KiB
export const MAX_DIFF_CHUNK_BYTES = 524_288; // 512 KiB
const VERIFY_LOG_TAIL_BYTES = 16_384;

export function parseBridgeArgs(argv = []) {
  const opts = {
    dataDir: process.env.PLUGIN_DATA ?? null,
    workspace: process.env.SWARMZ_DIR ? path.dirname(process.env.SWARMZ_DIR) : process.cwd(),
    uiHtml: process.env.SWARMZ_UI_HTML ?? path.join(PLUGIN_ROOT, 'ui', 'dist', 'mcp', 'app.html'),
    daemonUrl: process.env.SWARMZ_DAEMON_URL ?? null,
  };

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--data-dir') opts.dataDir = argv[++i] ?? opts.dataDir;
    else if (token.startsWith('--data-dir=')) opts.dataDir = token.slice('--data-dir='.length);
    else if (token === '--workspace') opts.workspace = path.resolve(argv[++i] ?? opts.workspace);
    else if (token.startsWith('--workspace=')) opts.workspace = path.resolve(token.slice('--workspace='.length));
    else if (token === '--ui-html') opts.uiHtml = path.resolve(argv[++i] ?? opts.uiHtml);
    else if (token.startsWith('--ui-html=')) opts.uiHtml = path.resolve(token.slice('--ui-html='.length));
    else if (token === '--daemon-url') opts.daemonUrl = argv[++i] ?? opts.daemonUrl;
    else if (token.startsWith('--daemon-url=')) opts.daemonUrl = token.slice('--daemon-url='.length);
  }
  return opts;
}

export function resolveSwarmzContext({ workspacePath, defaultWorkspace, dataDir } = {}) {
  const workspaceRoot = path.resolve(workspacePath || defaultWorkspace || process.cwd());
  const paths = getSwarmzPaths(workspaceRoot);
  const hasRepo = fs.existsSync(paths.manifest);
  const fallbackUiStatePath = dataDir ? path.join(path.resolve(dataDir), 'ui-state.json') : null;
  return {
    workspaceRoot,
    paths,
    hasRepo,
    fallbackUiStatePath,
  };
}

export async function readUiBundleHtml(htmlPath) {
  const resolved = path.resolve(htmlPath);
  let stat;
  try {
    stat = await fs.promises.stat(resolved);
  } catch (err) {
    throw new Error(`Swarmz MCP UI bundle not found at ${resolved}: ${err?.message ?? String(err)}`);
  }
  if (!stat.isFile()) {
    throw new Error(`Swarmz MCP UI bundle path is not a file: ${resolved}`);
  }
  if (stat.size === 0) {
    throw new Error(`Swarmz MCP UI bundle is empty: ${resolved}`);
  }
  if (stat.size >= MAX_UI_HTML_BYTES) {
    throw new Error(
      `Swarmz MCP UI bundle exceeds 10 MiB limit (${stat.size} >= ${MAX_UI_HTML_BYTES} bytes): ${resolved}`,
    );
  }
  const text = await fs.promises.readFile(resolved, 'utf8');
  if (!text.trim()) {
    throw new Error(`Swarmz MCP UI bundle is whitespace-only: ${resolved}`);
  }
  if (Buffer.byteLength(text, 'utf8') >= MAX_UI_HTML_BYTES) {
    throw new Error(`Swarmz MCP UI bundle UTF-8 byte length exceeds 10 MiB limit`);
  }
  return text;
}

export function enforcePayloadBudget(obj, maxBytes = SAFE_PAYLOAD_BYTES) {
  const serialized = JSON.stringify(obj);
  if (Buffer.byteLength(serialized, 'utf8') <= maxBytes) {
    return obj;
  }

  // Deep clone and trim event arrays / large text fields conservatively
  const clone = JSON.parse(serialized);
  if (Array.isArray(clone.events)) {
    for (const ev of clone.events) {
      if (ev?.data && typeof ev.data === 'object') {
        for (const k of ['text', 'raw', 'output', 'diff']) {
          if (typeof ev.data[k] === 'string' && ev.data[k].length > 1024) {
            ev.data[k] = ev.data[k].slice(0, 1024) + '…';
            ev.truncated = true;
          }
        }
      }
    }
    while (
      clone.events.length > 1 &&
      Buffer.byteLength(JSON.stringify(clone), 'utf8') > maxBytes
    ) {
      clone.events.shift();
      clone.has_more = true;
    }
    if (
      clone.events.length === 1 &&
      Buffer.byteLength(JSON.stringify(clone), 'utf8') > maxBytes
    ) {
      const ev = clone.events[0];
      ev.data = { truncated: true, summary: 'Oversized event preview trimmed to fit 1 MiB MCP limit' };
      ev.truncated = true;
    }
  }
  if (typeof clone.chunk === 'string' && Buffer.byteLength(JSON.stringify(clone), 'utf8') > maxBytes) {
    const budgetForChunk = Math.max(0, maxBytes - 4096);
    clone.chunk = Buffer.from(clone.chunk, 'utf8').subarray(0, budgetForChunk).toString('utf8');
    clone.has_more = true;
  }
  return clone;
}

async function resolveContained(rawPath, allowedRoots) {
  if (typeof rawPath !== 'string' || !rawPath || rawPath.includes('\0')) {
    return { ok: false, reason: 'path outside allowed workspace/worktree root' };
  }
  const realRoots = [];
  for (const r of allowedRoots) {
    if (!r) continue;
    try {
      realRoots.push(await fs.promises.realpath(r));
    } catch {
      // Skip missing root
    }
  }
  if (realRoots.length === 0) {
    return { ok: false, reason: 'path outside allowed workspace/worktree root' };
  }
  const candidates = path.isAbsolute(rawPath)
    ? [path.resolve(rawPath)]
    : realRoots.map((r) => path.resolve(r, rawPath.replace(/\\/g, '/')));

  for (const c of candidates) {
    let realTarget;
    try {
      realTarget = await fs.promises.realpath(c);
    } catch (err) {
      if (err?.code === 'ENOENT' || err?.code === 'ENOTDIR') continue;
      return { ok: false, reason: 'path outside allowed workspace/worktree root' };
    }
    if (realRoots.some((root) => realTarget === root || realTarget.startsWith(root + path.sep))) {
      return { ok: true, realPath: realTarget };
    }
    return { ok: false, reason: 'path outside allowed workspace/worktree root' };
  }
  if (path.isAbsolute(rawPath) || rawPath.includes('..')) {
    return { ok: false, reason: 'path outside allowed workspace/worktree root' };
  }
  return { ok: false, reason: 'file_not_found' };
}

async function discoverLoopbackDaemon(ctx, explicitDaemonUrl) {
  if (!ctx.hasRepo) return null;
  let url = explicitDaemonUrl;
  if (!url) {
    try {
      const info = JSON.parse(await fs.promises.readFile(path.join(ctx.paths.root, 'daemon.json'), 'utf8'));
      if (typeof info?.url === 'string' && /^http:\/\/127\.0\.0\.1:\d+/.test(info.url)) {
        url = info.url;
      }
    } catch {
      return null;
    }
  }
  if (!url || !/^http:\/\/127\.0\.0\.1:\d+/.test(url)) return null;
  let token = null;
  try {
    token = (await fs.promises.readFile(ctx.paths.daemonToken, 'utf8')).trim();
  } catch {
    token = null;
  }
  return { url: url.replace(/\/$/, ''), token };
}

async function readFallbackUiState(filePath) {
  if (!filePath) return null;
  try {
    return JSON.parse(await fs.promises.readFile(filePath, 'utf8'));
  } catch {
    return null;
  }
}

async function buildSafeSnapshot(ctx, daemonUrl) {
  const daemon = await discoverLoopbackDaemon(ctx, daemonUrl);
  if (!ctx.hasRepo) {
    const uiState = await readFallbackUiState(ctx.fallbackUiStatePath);
    return {
      manifest: null,
      tasks: [],
      agents: [],
      ui_state: uiState,
      latest_seq: 0,
      capabilities: {
        read_only_remote: false,
        steering_enabled: false,
        ui_state_writable: true,
        ws_logs_enabled: false,
        has_repo: false,
        has_daemon: Boolean(daemon),
        workspace_root: ctx.workspaceRoot,
      },
      warnings: [],
    };
  }

  const snap = await readSnapshot(ctx.workspaceRoot);
  return {
    manifest: snap.manifest,
    tasks: snap.tasks?.tasks ?? [],
    agents: snap.agents ?? [],
    ui_state: snap.uiState ?? null,
    latest_seq: snap.lastSeq ?? 0,
    capabilities: {
      read_only_remote: false,
      steering_enabled: true,
      ui_state_writable: true,
      ws_logs_enabled: false,
      has_repo: true,
      has_daemon: Boolean(daemon),
      workspace_root: ctx.workspaceRoot,
    },
    warnings: snap.parseWarnings ?? [],
  };
}

export function createSwarmzMcpServer(options = {}) {
  const opts = {
    dataDir: options.dataDir ?? null,
    workspace: options.workspace ?? process.cwd(),
    uiHtml: options.uiHtml ?? path.join(PLUGIN_ROOT, 'ui', 'dist', 'mcp', 'app.html'),
    daemonUrl: options.daemonUrl ?? null,
  };

  const server = new McpServer(
    { name: 'swarmz_studio', version: '0.1.0' },
    { capabilities: { resources: {}, tools: {} } },
  );

  // Resource: ui://swarmz/app.html (read fresh every time for hot UI dev)
  registerAppResource(
    server,
    'Swarmz Live Studio',
    UI_RESOURCE_URI,
    {
      mimeType: RESOURCE_MIME_TYPE,
      description: 'Swarmz Live Studio single-file interactive 4-view UI',
      _meta: { ui: { prefersBorder: false } },
    },
    async () => {
      const html = await readUiBundleHtml(opts.uiHtml);
      return {
        contents: [
          {
            uri: UI_RESOURCE_URI,
            mimeType: RESOURCE_MIME_TYPE,
            text: html,
            _meta: { ui: { prefersBorder: false } },
          },
        ],
      };
    },
  );

  // Tool 1: open_swarmz (model + app visible, aux_pane + global entrypoints)
  registerAppTool(
    server,
    'open_swarmz',
    {
      title: 'Swarmz',
      description: 'Open Swarmz Live Studio for the active .swarmz/ run.',
      inputSchema: {
        run_id: z.string().optional(),
        workspace_path: z.string().optional(),
        view: z.enum(['stage', 'workspace', 'kanban', 'graph']).optional(),
        focus_task_id: z.string().optional(),
        focus_seq: z.number().int().positive().optional(),
      },
      _meta: {
        ui: { resourceUri: UI_RESOURCE_URI },
        'com.google.antigravity/ui': {
          entrypoints: [
            { type: 'aux_pane', title: 'Swarmz', hideFloatingComposer: true },
            { type: 'global', title: 'Swarmz' },
          ],
        },
      },
    },
    async (args = {}) => {
      const ctx = resolveSwarmzContext({
        workspacePath: args.workspace_path,
        defaultWorkspace: opts.workspace,
        dataDir: opts.dataDir,
      });
      const snap = await buildSafeSnapshot(ctx, opts.daemonUrl);
      const summary = snap.manifest
        ? `Swarmz run ${snap.manifest.run_id}: ${snap.tasks.length} task(s), ${snap.agents.length} agent(s), latest #${snap.latest_seq}.`
        : 'No active .swarmz/ run found in this workspace.';
      const structured = enforcePayloadBudget({
        ...snap,
        initial_view: args.view ?? snap.ui_state?.active_view ?? 'stage',
        focus_task_id: args.focus_task_id ?? null,
        focus_seq: args.focus_seq ?? null,
      });
      return {
        content: [{ type: 'text', text: summary }],
        structuredContent: structured,
      };
    },
  );

  // App-only tool 2: swarmz_get_snapshot
  registerAppTool(
    server,
    'swarmz_get_snapshot',
    {
      description: 'Read current .swarmz/ snapshot for Studio UI.',
      inputSchema: {
        run_id: z.string().optional(),
        workspace_path: z.string().optional(),
      },
      _meta: { ui: { visibility: ['app'] } },
    },
    async (args = {}) => {
      const ctx = resolveSwarmzContext({
        workspacePath: args.workspace_path,
        defaultWorkspace: opts.workspace,
        dataDir: opts.dataDir,
      });
      const snap = enforcePayloadBudget(await buildSafeSnapshot(ctx, opts.daemonUrl));
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: snap };
    },
  );

  // App-only tool 3: swarmz_get_events (limit 1..200)
  registerAppTool(
    server,
    'swarmz_get_events',
    {
      description: 'Read paged .swarmz/events.jsonl entries for Studio UI.',
      inputSchema: {
        since: z.number().int().min(0).optional(),
        beforeSeq: z.number().int().positive().optional(),
        limit: z.number().int().min(1).max(200).optional(),
        task_id: z.string().optional(),
        actor: z.string().optional(),
        workspace_path: z.string().optional(),
      },
      _meta: { ui: { visibility: ['app'] } },
    },
    async (args = {}) => {
      const ctx = resolveSwarmzContext({
        workspacePath: args.workspace_path,
        defaultWorkspace: opts.workspace,
        dataDir: opts.dataDir,
      });
      if (!ctx.hasRepo) {
        return {
          content: [{ type: 'text', text: 'ok' }],
          structuredContent: { events: [], latest_seq: 0, has_more: false, next_cursor: null, parse_warning: null },
        };
      }
      const limit = args.limit ?? 100;
      const res = await readEvents(ctx.workspaceRoot, {
        since: args.since,
        beforeSeq: args.beforeSeq,
        limit,
      });
      let filtered = res.events;
      if (args.task_id) filtered = filtered.filter((e) => e.task_id === args.task_id);
      if (args.actor) filtered = filtered.filter((e) => e.actor === args.actor);

      const parseWarning =
        res.parseWarnings.length > 0
          ? { byte_offset: res.parseWarnings[0].byteOffset ?? 0, message: res.parseWarnings[0].code }
          : null;
      const payload = enforcePayloadBudget({
        events: filtered,
        latest_seq: res.lastSeq,
        has_more: res.events.length === limit,
        next_cursor: filtered.length > 0 ? filtered[filtered.length - 1].seq : res.lastSeq,
        parse_warning: parseWarning,
      });
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: payload };
    },
  );

  // App-only tool 4: swarmz_get_diff (paged, realpath-contained)
  registerAppTool(
    server,
    'swarmz_get_diff',
    {
      description: 'Read paged git worktree diff with realpath containment.',
      inputSchema: {
        task_id: z.string().min(1),
        file: z.string().optional(),
        offset: z.number().int().min(0).optional(),
        max_bytes: z.number().int().min(1).max(MAX_DIFF_CHUNK_BYTES).optional(),
        include_verify_log: z.boolean().optional(),
        log_tail_bytes: z.number().int().min(1).max(65536).optional(),
        workspace_path: z.string().optional(),
      },
      _meta: { ui: { visibility: ['app'] } },
    },
    async (args) => {
      const ctx = resolveSwarmzContext({
        workspacePath: args.workspace_path,
        defaultWorkspace: opts.workspace,
        dataDir: opts.dataDir,
      });
      if (!ctx.hasRepo) {
        return {
          isError: true,
          content: [{ type: 'text', text: 'No active .swarmz/ run in workspace' }],
        };
      }
      if (args.task_id.includes('..') || args.task_id.includes('/') || args.task_id.includes('\\')) {
        return {
          isError: true,
          content: [{ type: 'text', text: 'path outside allowed workspace/worktree root' }],
        };
      }
      const snap = await readSnapshot(ctx.workspaceRoot);
      const task = (snap.tasks?.tasks ?? []).find((t) => t.id === args.task_id);
      if (!task) {
        return { isError: true, content: [{ type: 'text', text: `Task "${args.task_id}" not found` }] };
      }

      const wtRel = task.isolation?.worktree_path;
      const wtTarget = wtRel ? path.resolve(ctx.workspaceRoot, wtRel) : ctx.workspaceRoot;
      const wtCheck = await resolveContained(wtTarget, [ctx.workspaceRoot, ctx.paths.root]);
      if (!wtCheck.ok) {
        return {
          isError: true,
          content: [{ type: 'text', text: 'path outside allowed workspace/worktree root' }],
        };
      }

      if (args.file) {
        const fileCheck = await resolveContained(args.file, [wtCheck.realPath]);
        if (!fileCheck.ok) {
          return {
            isError: true,
            content: [{ type: 'text', text: 'path outside allowed workspace/worktree root' }],
          };
        }
      }

      const baseCommit = snap.manifest?.base_commit ?? 'HEAD';
      const offset = args.offset ?? 0;
      const maxBytes = Math.min(args.max_bytes ?? 262_144, MAX_DIFF_CHUNK_BYTES);
      const diffRes = await getWorktreeDiff(wtCheck.realPath, baseCommit, {
        file: args.file,
        offset,
        maxBytes,
      });
      const status = await getWorktreeStatus(wtCheck.realPath, baseCommit);
      const { outOfLease } = auditDiffAgainstLeases(status.allChanged, task.leases ?? []);

      let verifyLogTail = null;
      if (args.include_verify_log !== false) {
        const logPath = path.join(ctx.paths.artifactsDir, task.id, 'verify.log');
        const logCheck = await resolveContained(logPath, [ctx.paths.artifactsDir]);
        if (logCheck.ok) {
          const stat = await fs.promises.stat(logCheck.realPath);
          const tailBytes = args.log_tail_bytes ?? VERIFY_LOG_TAIL_BYTES;
          const start = Math.max(0, stat.size - tailBytes);
          const len = stat.size - start;
          const buf = Buffer.alloc(len);
          const h = await fs.promises.open(logCheck.realPath, 'r');
          try {
            if (len > 0) await h.read(buf, 0, len, start);
          } finally {
            await h.close();
          }
          verifyLogTail = buf.toString('utf8');
        }
      }

      const payload = enforcePayloadBudget({
        task_id: task.id,
        branch: task.isolation?.branch ?? null,
        files: status.allChanged,
        out_of_lease: outOfLease,
        selected_file: args.file ?? null,
        chunk: diffRes.diff,
        offset,
        total_bytes: diffRes.totalBytes,
        next_offset: diffRes.nextOffset,
        has_more: diffRes.truncated,
        verify_log_tail: verifyLogTail,
      });
      return { content: [{ type: 'text', text: 'ok' }], structuredContent: payload };
    },
  );

  // App-only tool 5: swarmz_control (source: "studio_mcp")
  registerAppTool(
    server,
    'swarmz_control',
    {
      description: 'Queue an audited, idempotent control command from Studio MCP UI.',
      inputSchema: {
        action: z.enum(CONTROL_ACTIONS),
        target: z
          .object({
            task_id: z.string().optional(),
            agent: z.string().optional(),
            gate_id: z.string().optional(),
          })
          .optional(),
        payload: z.record(z.string(), z.unknown()).optional(),
        expected_revision: z.number().int().min(0).optional(),
        idempotency_key: z.string().min(1).max(128),
        workspace_path: z.string().optional(),
      },
      _meta: { ui: { visibility: ['app'] } },
    },
    async (args) => {
      const ctx = resolveSwarmzContext({
        workspacePath: args.workspace_path,
        defaultWorkspace: opts.workspace,
        dataDir: opts.dataDir,
      });
      if (!ctx.hasRepo) {
        return {
          content: [{ type: 'text', text: 'error' }],
          structuredContent: { ok: false, error: 'not_initialized', deduplicated: false, conflict: false },
        };
      }

      // Proxy to healthy loopback daemon when available
      const daemon = await discoverLoopbackDaemon(ctx, opts.daemonUrl);
      if (daemon?.token) {
        try {
          const resp = await fetch(`${daemon.url}/api/v1/control`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${daemon.token}`,
            },
            body: JSON.stringify({
              action: args.action,
              target: args.target ?? {},
              payload: args.payload ?? {},
              expected_revision: args.expected_revision,
              idempotency_key: args.idempotency_key,
              source: 'studio_mcp',
              actor: 'human',
            }),
          });
          const body = await resp.json().catch(() => ({}));
          if (resp.status === 403) {
            return {
              content: [{ type: 'text', text: 'error' }],
              structuredContent: { ok: false, error: 'read_only_remote', deduplicated: false, conflict: false },
            };
          }
          if (resp.status === 409) {
            return {
              content: [{ type: 'text', text: 'conflict' }],
              structuredContent: {
                ok: false,
                conflict: true,
                current_revision: body.current_revision,
                error: 'revision_conflict',
                deduplicated: false,
              },
            };
          }
          if (resp.ok) {
            return {
              content: [{ type: 'text', text: 'ok' }],
              structuredContent: {
                ok: true,
                cmd_id: body.cmd_id ?? null,
                revision: body.revision,
                deduplicated: Boolean(body.deduplicated),
                conflict: false,
              },
            };
          }
        } catch {
          // Fall back to direct single-writer store below
        }
      }

      try {
        const res = await appendControl(ctx.workspaceRoot, {
          source: 'studio_mcp',
          actor: 'human',
          action: args.action,
          target: args.target ?? {},
          payload: args.payload ?? {},
          expected_revision: args.expected_revision,
          idempotency_key: args.idempotency_key,
        });
        const snap = await readSnapshot(ctx.workspaceRoot);
        return {
          content: [{ type: 'text', text: 'ok' }],
          structuredContent: {
            ok: true,
            cmd_id: res.cmd?.cmd_id ?? null,
            revision: snap.manifest?.revision ?? 0,
            deduplicated: Boolean(res.deduplicated),
            conflict: false,
          },
        };
      } catch (err) {
        if (err instanceof RevisionConflictError) {
          return {
            content: [{ type: 'text', text: 'conflict' }],
            structuredContent: {
              ok: false,
              conflict: true,
              current_revision: err.currentRevision,
              error: 'revision_conflict',
              deduplicated: false,
            },
          };
        }
        return {
          content: [{ type: 'text', text: 'error' }],
          structuredContent: {
            ok: false,
            conflict: false,
            deduplicated: false,
            error: err?.message ?? String(err),
          },
        };
      }
    },
  );

  // App-only tool 6: swarmz_save_ui_state (<= 64 KiB)
  registerAppTool(
    server,
    'swarmz_save_ui_state',
    {
      description: 'Persist Studio UI preferences and steering drafts atomically.',
      inputSchema: {
        state: z.record(z.string(), z.unknown()),
        workspace_path: z.string().optional(),
      },
      _meta: { ui: { visibility: ['app'] } },
    },
    async (args) => {
      const byteLength = Buffer.byteLength(JSON.stringify(args.state ?? {}), 'utf8');
      if (byteLength > MAX_UI_STATE_BYTES) {
        return {
          isError: true,
          content: [{ type: 'text', text: `UI state payload exceeds ${MAX_UI_STATE_BYTES} bytes (${byteLength})` }],
        };
      }
      const ctx = resolveSwarmzContext({
        workspacePath: args.workspace_path,
        defaultWorkspace: opts.workspace,
        dataDir: opts.dataDir,
      });

      if (ctx.hasRepo) {
        const existing = (await readUiState(ctx.workspaceRoot)) ?? {};
        const saved = await writeUiState(ctx.workspaceRoot, { ...existing, ...args.state });
        return {
          content: [{ type: 'text', text: 'ok' }],
          structuredContent: { ok: true, saved_at: saved.updated_at, storage: 'repo', byte_length: byteLength },
        };
      }

      if (ctx.fallbackUiStatePath) {
        const now = new Date().toISOString();
        await fs.promises.mkdir(path.dirname(ctx.fallbackUiStatePath), { recursive: true });
        await atomicWriteJson(ctx.fallbackUiStatePath, { ...args.state, updated_at: now });
        return {
          content: [{ type: 'text', text: 'ok' }],
          structuredContent: { ok: true, saved_at: now, storage: 'plugin_data', byte_length: byteLength },
        };
      }

      return {
        isError: true,
        content: [{ type: 'text', text: 'No workspace .swarmz/ or --data-dir available to persist UI state' }],
      };
    },
  );

  return server;
}

async function main() {
  const opts = parseBridgeArgs(process.argv.slice(2));
  const server = createSwarmzMcpServer(opts);
  const transport = new StdioServerTransport();

  const shutdown = async () => {
    await server.close().catch(() => {});
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await server.connect(transport);
  console.error(`swarmz_studio MCP bridge ready (workspace: ${opts.workspace})`);
}

function resolveRealPath(p) {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

const isMain =
  Boolean(process.argv[1]) &&
  resolveRealPath(process.argv[1]) === resolveRealPath(fileURLToPath(import.meta.url));
if (isMain) {
  main().catch((err) => {
    console.error('swarmz_studio MCP bridge fatal:', err?.message ?? String(err));
    process.exit(1);
  });
}
