# Phase 2 Development Plan — Live Read-Only 4-View "Swarmz Live Studio"

> **Phase:** Phase 2 of 4 · **Status:** Engineering-Ready Build Plan (v1.0)
> **Features Covered:** `P2-F01` through `P2-F06` (6 features, 4 parallel sprint waves)
> **Canonical Naming:** Skill & CLI **`swarmz`** · Runtime state **`.swarmz/`** · UI **"Swarmz Live Studio"**
> **Source Specs:** [`docs/04-swarmz-architecture.md`](../docs/04-swarmz-architecture.md) · [`docs/05-implementation-roadmap.md`](../docs/05-implementation-roadmap.md) · [`docs/06-decisions-adr.md`](../docs/06-decisions-adr.md) · [`docs/02-interactive-ui-research.md`](../docs/02-interactive-ui-research.md)
> **Key ADRs:** [ADR-003](../docs/06-decisions-adr.md#adr-003-unified-4-view-swarmz-live-studio) · [ADR-007](../docs/06-decisions-adr.md#adr-007-soft-warn-hard-auto-pause-budget--role-based-routing) · [ADR-008](../docs/06-decisions-adr.md#adr-008-nodejs-20-esm-core--react--typescript--vite-studio) · [ADR-009](../docs/06-decisions-adr.md#adr-009-v1-full-extended-scope) · [ADR-010](../docs/06-decisions-adr.md#adr-010-security-invariant-for-remote--lan-read-only-mode)

---

## 1. Phase 2 Overview

### Objective
Deliver a **read-only, portable, loopback-only** local daemon and the unified **4-view "Swarmz Live Studio"** frontend backed by a single shared Server-Sent Events (SSE) store with sub-250 ms push latency:

- **Daemon (`daemon/server.mjs`):** Node.js `>= 20` ESM zero-runtime-dependency HTTP server bound exclusively to `127.0.0.1` serving `ui/dist/web/` and read-only JSON/SSE endpoints (`GET /api/v1/{snapshot,events,diff,file,stream}`) driven by `fs.watch` + byte-offset tailing of `.swarmz/events.jsonl` and `realpath()` path containment.
- **View `1` — Mission-Control Stage (`OverviewStage.tsx`):** 3-second glance monochrome agent cards, CLI driver badges, `cache_read_tokens`-inclusive budget bars (`steps_only` fallback), urgency-ranked Attention Queue, hard provenance separation with `unverified`/`uncited` badges, and optional sandboxed AI-authored Narrator preview (`narrator-host.ts`).
- **View `2` — Living Pixel-Workspace (`LivingWorkspace.tsx`):** 2D animated pixel office/hive canvas with a deterministic 4-station state machine (**Coding Desk**, **Test Bench**, **Verifier Table**, **Waiting Lounge**) driven strictly by real `.swarmz/events.jsonl` transitions, cached offscreen sprites, `#seq` speech bubbles, hover tooltips, click-to-inspect, and `prefers-reduced-motion` static fallback.
- **View `3` — Kanban & Diffs + Shared Docked Inspector Drawer (`KanbanDiffView.tsx`, `InspectorDrawer.tsx`):** 5-column board (`Queued → Running → Verifying → Ready to Merge → Done` + collapsible Failed/Blocked lane), lazy-paged escaped side-by-side worktree diffs, isolation badges, `+A/~M/-D`, `out_of_lease` warning banner, verification exit code + `verify.log` tail, and `#seq` citation jump with auto-paging.
- **View `4` — Graph, Session Replay & GIF89a Export (`GraphView.tsx`, `ReplayControls.tsx`, `gif.ts`):** Three switchable graph modes (DAG waves, axial-spiral Hive honeycomb with message beams, directed SVG Mentions with `@all` toggle), full session replay scrubber (`0.5×–8×`, Live pill, Replay Safety banner), and zero-dependency GIF89a export supporting **both** Graph and Living Pixel-Workspace.

### Entry Prerequisites
- Phase 1 (`P1-F01`–`P1-F06`) complete and green (`node --test tests/state-store.test.mjs tests/dag-and-leases.test.mjs tests/cli-drivers.test.mjs`).
- Node.js `>= 20.0.0`, `git` with `worktree` support, and npm available for installing `ui/` dev dependencies (`react`, `react-dom`, `typescript`, `vite`, `@vitejs/plugin-react`, `@types/react`, `@types/react-dom`). Zero runtime dependencies added to the root `package.json` (daemon remains pure Node.js ESM).
- Valid `.swarmz/` fixture schema matching `docs/04-swarmz-architecture.md` §4.4 (`manifest.json`, `tasks.json`, `events.jsonl`, `agents/*.json`, `artifacts/<task-id>/verify.log`).

### Cross-Phase Contracts

| Direction | Feature / Contract | Consumed By / Provided To |
| :--- | :--- | :--- |
| **Upstream (Phase 1 → Phase 2)** | `P1-F02` (`scripts/lib/state-store.mjs`): atomic `.swarmz/` snapshot reads, torn-line recovery, `seq` cursor | `P2-F01` (`daemon/server.mjs` snapshot & tailing) |
| **Upstream (Phase 1 → Phase 2)** | `P1-F03` (`scripts/lib/dag.mjs`): wave numbers, task states, `blocked_upstream` | `P2-F05` (`KanbanDiffView` columns), `P2-F06` (`GraphView` DAG waves) |
| **Upstream (Phase 1 → Phase 2)** | `P1-F04` (`scripts/lib/worktree.mjs`, `leases.mjs`): worktree diff, `out_of_lease` audit | `P2-F01` (`GET /api/v1/diff`), `P2-F05` (`InspectorDrawer` + `KanbanDiffView`) |
| **Upstream (Phase 1 → Phase 2)** | `P1-F05` (CLI drivers): `driver`, `model`, `usage` (`cache_read_tokens`), `telemetry_mode` | `P2-F03` (CLI badge & budget bar), `P2-F04` (sprite activity labels) |
| **Upstream (Phase 1 → Phase 2)** | `P1-F06` (`scripts/swarmz.mjs`): CLI entrypoint command dispatcher | `P2-F01` (adds `serve [--port 0] [--open]`) |
| **Downstream (Phase 2 → Phase 3)** | `daemon/server.mjs` router factory (`createServer(options)`) & method gate | `P3-F01` (mounts `POST /api/v1/control`, `GET|PUT /api/v1/ui-state`, `/ws`), `P3-F02` (`--remote-readonly` Bearer + router-level `403` block) |
| **Downstream (Phase 2 → Phase 3)** | `InspectorDrawer.tsx` action slot & `ReplayControls.tsx` `isReplayMode` flag | `P3-F03` (mounts `SteeringBar.tsx`, Replay Safety Lock, `"Open in tmux"` button) |
| **Downstream (Phase 2 → Phase 3)** | `StudioHeader` connection & mode chip (`live` / `reconnecting` / `degraded`) | `P3-F02` (`Read-Only Remote View` badge), `P3-F04` (`orphaned` / `deadlock` banners) |
| **Downstream (Phase 2 → Phase 4)** | `ui/vite.config.ts` dual-target config & `StudioTransport` interface (`sse-client.ts`) | `P4` (`build:mcp` singlefile `dist/mcp/app.html` + `mcp-client.ts` adapter) |
| **Downstream (Phase 2 → Phase 4)** | `ui/src/lib/theme.ts` (`THEME_TOKENS` 20-token mapper + `syncScheme`) | `P4` (`applyHostStyleVariables` + `onhostcontextchanged` bridge) |

### Explicit Non-Goals for Phase 2
- No `POST`/`PUT`/`PATCH`/`DELETE` control endpoints, no Bearer auth token file, and no `--remote-readonly` LAN binding (deferred strictly to `P3-F01` and `P3-F02`).
- No interactive steering controls, merge approval buttons, kill buttons, or embedded PTY/tmux launcher (deferred strictly to `P3-F03`).
- No `hooks.json`, stall auto-nudge timer, budget auto-pause circuit breaker, or `doctor.mjs` (deferred to `P3-F04`–`P3-F06`).
- No `@modelcontextprotocol/ext-apps` dependency or `mcp-bridge.mjs` runtime code (deferred to Phase 4).

---

## 2. Internal Feature Dependency Graph

```mermaid
flowchart LR
  subgraph P1["Phase 1 Prerequisites"]
    P1F02["P1-F02\nState Store"]
    P1F03["P1-F03\nDAG & Waves"]
    P1F04["P1-F04\nLeases & Worktree"]
    P1F05["P1-F05\n4 CLI Drivers"]
    P1F06["P1-F06\nswarmz CLI"]
  end

  P2F01["P2-F01\nLoopback Read-Only Daemon\n& SSE Push Broker"]
  P2F02["P2-F02\nStudio Shell, Shared SSE Store\n& Monochrome Theme Engine"]
  P2F03["P2-F03\nView 1: Mission-Control Stage\n& Sandboxed Narrator Host"]
  P2F04["P2-F04\nView 2: Living Pixel-Workspace"]
  P2F05["P2-F05\nView 3: Kanban & Diffs\n+ Inspector Drawer"]
  P2F06["P2-F06\nView 4: Graph, Replay\n& GIF89a Export"]

  P1F02 --> P2F01
  P1F04 --> P2F01
  P1F06 --> P2F01
  P1F03 --> P2F05
  P1F03 --> P2F06
  P1F05 --> P2F03

  P2F01 --> P2F02
  P2F02 --> P2F03
  P2F02 --> P2F04
  P2F02 --> P2F05
  P2F02 --> P2F06

  P2F04 -. "FrameCaptureHandle\n(GIF89a canvas source)" .-> P2F06
  P2F03 -. "onSelect / onJumpToSeq" .-> P2F05
  P2F04 -. "onSelect / onJumpToSeq" .-> P2F05
  P2F06 -. "onSelect / onJumpToSeq" .-> P2F05
```

### Runtime SSE Data Flow

```mermaid
sequenceDiagram
  autonumber
  participant FS as .swarmz/events.jsonl
  participant D as daemon/server.mjs (127.0.0.1)
  participant SSE as ui/src/transport/sse-client.ts
  participant Store as Shared Studio Store
  participant Views as Views 1-4 + InspectorDrawer

  SSE->>D: GET /api/v1/snapshot
  D-->>SSE: 200 JSON (manifest, tasks, agents, latest 200 events, narrator, cursor)
  SSE->>D: GET /api/v1/stream (Last-Event-ID: <seq>)
  D-->>SSE: 200 text/event-stream (catch-up deltas + heartbeat)
  FS-->>D: fs.watch change event (debounced 25 ms)
  D->>FS: Byte-offset tail read (torn-line safe)
  D-->>SSE: event: delta / id: <seq> / data: {...}
  SSE->>Store: reduce(delta) [< 250 ms end-to-end]
  Store-->>Views: Synchronized reactive render (zero extra fetches on tab switch)
  Views->>Store: ensureSeqLoaded(#12) [if #12 < loadedMinSeq]
  Store->>D: GET /api/v1/events?beforeSeq=13&limit=50
  D-->>Store: 200 JSON (older slice, has_more)
```

---

## 3. Parallel Sprint Wave Execution Order

Each wave assigns disjoint files so parallel coding agents never edit the same file simultaneously.

| Wave | Features | Parallelizable? | File Ownership Boundaries | Exit Gate |
| :--- | :--- | :--- | :--- | :--- |
| **Wave 1** | `P2-F01` (Backend) + `P2-F02` (Frontend Shell) | **Yes** — once API response schemas in `P2-F01` §4 are frozen | `P2-F01`: `daemon/server.mjs`, `scripts/swarmz.mjs`, `tests/daemon-api.test.mjs`<br>`P2-F02`: `ui/package.json`, `ui/tsconfig.json`, `ui/vite.config.ts`, `ui/index.html`, `ui/src/main.tsx`, `ui/src/transport/sse-client.ts`, `ui/src/lib/theme.ts`, `ui/src/styles/tokens.css`, `ui/src/lib/types.ts` | `node --test tests/daemon-api.test.mjs` passes; `npm --prefix ui run build` compiles empty 4-view shell cleanly. |
| **Wave 2** | `P2-F03` + `P2-F04` + `P2-F05` (core views) | **Yes** — 100% disjoint files | `P2-F03`: `ui/src/views/OverviewStage.tsx`, `ui/src/lib/narrator-host.ts`<br>`P2-F04`: `ui/src/views/LivingWorkspace.tsx`<br>`P2-F05`: `ui/src/views/KanbanDiffView.tsx`, `ui/src/views/InspectorDrawer.tsx` | All 3 views build with strict TypeScript; Narrator CSP blocks malicious scripts; Inspector `#seq` auto-paging works. |
| **Wave 3** | `P2-F06` (Graph, Replay & GIF89a) | **No** (depends on `P2-F04` `FrameCaptureHandle` contract; starts in parallel with Wave 2 if mocked, finishes after Wave 2) | `P2-F06`: `ui/src/views/GraphView.tsx`, `ui/src/views/ReplayControls.tsx`, `ui/src/lib/gif.ts` | DAG/Hive/Mentions render; replay scrubber reconstructs any historical `#seq`; GIF89a exports valid animated `.gif` from **both** Graph and Living Workspace. |
| **Wave 4** | End-to-End Integration & Visual Verification | Sequential gate | No new production files; wires view mounts in `ui/src/main.tsx` only if contract tweaks are needed; runs full synthetic 300-event replay smoke test | All Automated Tests + 10 Acceptance Criteria pass across `360px` and `1440px`, light/dark themes, and `prefers-reduced-motion`. |

---

## 4. Feature-by-Feature Development Plan

---

### Feature `P2-F01`: Loopback Read-Only Daemon & SSE Push Broker

#### 1. Header & Metadata
- **Feature ID:** `P2-F01`
- **Title:** Loopback Read-Only Daemon & SSE Push Broker
- **Goal:** Ship a zero-dependency Node.js `>= 20` ESM HTTP daemon bound exclusively to `127.0.0.1` that serves the compiled Studio bundle (`ui/dist/web/`), exposes read-only REST endpoints (`/api/v1/{snapshot,events,diff,file}`), enforces `realpath()` traversal containment returning `403`, streams live `.swarmz/` updates via `fs.watch` + byte-offset tailing over SSE (`GET /api/v1/stream`) with `Last-Event-ID` catch-up, and extends `scripts/swarmz.mjs` with `serve [--port 0] [--open]`.
- **Traceability:** [ADR-008](../docs/06-decisions-adr.md#adr-008-nodejs-20-esm-core--react--typescript--vite-studio), [ADR-010](../docs/06-decisions-adr.md#adr-010-security-invariant-for-remote--lan-read-only-mode); `docs/04-swarmz-architecture.md` §4.1, §4.4, §6.1, §6.5; `docs/05-implementation-roadmap.md` Phase 2; `docs/02-interactive-ui-research.md` Part A.1/A.2 & Part C.
- **Dependencies:** `P1-F02` (`.swarmz/` snapshot/torn-line reader in `scripts/lib/state-store.mjs`), `P1-F04` (`git worktree` diff helpers in `scripts/lib/worktree.mjs`), `P1-F06` (`scripts/swarmz.mjs` CLI dispatcher).
- **Parallelizable With:** `P2-F02` (once the JSON response contract in Section 4 below is locked).

#### 2. Exact File Ownership & Module Interfaces
- **Create:** `daemon/server.mjs`
  - `export function createStudioServer(options)` → `{ server, start(), close(), broadcast(eventName, payload, id), getStats() }`
    - `options`: `{ repoRoot: string, swarmzDir?: string, uiDistDir?: string, port?: number, host?: '127.0.0.1', readOnly?: true, watchDebounceMs?: number, heartbeatMs?: number, maxFileBytes?: number, maxDiffBytes?: number, onBeforeRoute?: (req, res, ctx) => boolean }` *(hook seam reserved for `P3-F01` / `P3-F02` without rewriting the router)*
  - `export function resolveContainedPath(rawPath, allowedRoots)` → `Promise<{ ok: true, realPath: string, root: string } | { ok: false, status: 403 | 404, reason: string }>`
  - `export function createEventTailer(eventsPath, callbacks)` → `{ start(), close(), readSinceSeq(sinceSeq), readBeforeSeq(beforeSeq, limit), getOffset(), getLastSeq(), getParseWarnings() }`
  - `export function startCliServer(flags)` → `Promise<{ url: string, port: number, close: () => Promise<void> }>`
- **Edit:** `scripts/swarmz.mjs`
  - Add subcommand `serve [--port <n>] [--open] [--swarmz-dir <path>] [--ui-dist <path>]`
  - Default `--port 0` (ephemeral OS port); prints exact `http://127.0.0.1:<port>/` URL to stdout on `listening`; `--open` invokes OS browser opener via `child_process.spawn` with array args (`xdg-open` / `open` / `cmd /c start`) without shell interpolation.
  - Handles `SIGINT` / `SIGTERM` cleanly (closes SSE client sockets, clears `fs.watch` and heartbeat timers, exits `0`).
- **Create:** `tests/daemon-api.test.mjs` (Node built-in `node:test` + `node:assert/strict`).
- **HTTP Routes Registered (Strictly Read-Only: `GET` / `HEAD` / `OPTIONS`):**
  - `GET /` and `GET /assets/*` (plus SPA fallback for non-`/api/` paths to `ui/dist/web/index.html`)
  - `GET /api/v1/snapshot` — initial bootstrap (`manifest`, `tasks`, `agents`, latest 200 `events`, `min_seq`, `max_seq`, `has_more`, `parse_warnings`, `mode: "readonly_local"`, `narrator`: optional `{ view_json_raw, view_html_raw, parse_error }`)
  - `GET /api/v1/events?since=<n>&beforeSeq=<n>&limit=<1..200>` — delta (`since`) or backward lazy-page (`beforeSeq`) event slice
  - `GET /api/v1/diff?task_id=<id>&file=<rel?>&offset=<bytes?>&limit=<bytes?>` — lazy-paged worktree diff (`git diff <base_commit>`) + `out_of_lease` flags + `verify_log` tail metadata
  - `GET /api/v1/file?path=<path>&offset=<bytes?>&limit=<bytes?>` — `realpath()`-contained file reader (scoped strictly to `repo_root` or `.swarmz/`, e.g., `verify.log`, `completion.json`, leased source files)
  - `GET /api/v1/stream` — SSE stream (`text/event-stream; charset=utf-8`), honoring `Last-Event-ID` header or `?lastEventId=<seq>` query param
  - Any `POST`, `PUT`, `PATCH`, or `DELETE` request in Phase 2 returns `405 Method Not Allowed` with `Allow: GET, HEAD, OPTIONS` and JSON error `{ error: "read_only_daemon", message: "Phase 2 daemon is read-only" }`.

#### 3. Implementation Tasks (Ordered Checklist)
1. **Strict loopback enforcement:** In `createStudioServer()`, reject any `host` other than `'127.0.0.1'` with an explicit thrown `Error` (defense-in-depth for Phase 2; `P3-F02` will explicitly opt into `--remote-readonly --bind <addr>`). Set `Host` header check rejecting mismatched non-loopback hostnames (`403 Forbidden`) to block DNS rebinding.
2. **Static asset server with MIME map & containment:** Map `.html`, `.js`/`.mjs`, `.css`, `.svg`, `.png`, `.json`, `.woff2`, `.ico`. Resolve static file paths via `resolveContainedPath()` against `uiDistDir` so `/../../etc/passwd` returns `403`. Set `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `Cache-Control: no-store` on `/api/v1/*` and `index.html`, immutable cache on hashed `/assets/*`.
3. **Byte-offset tailer (`createEventTailer`):**
   - Maintain `byteOffset`, `carryBuffer` (partial trailing line bytes), `lastSeq`, and `seqIndex` (array of `{ seq, offset, length }` rebuilt once on start and updated on every appended line for O(log n) `beforeSeq` and `sinceSeq` queries without re-reading the entire file).
   - Detect file truncation/rotation (`stat.size < byteOffset`): reset `byteOffset = 0`, `carryBuffer = Buffer.alloc(0)`, `seqIndex = []`, rebuild from byte `0`, and broadcast SSE `event: reset` so clients cleanly resync.
   - Parse each complete `\n`-terminated UTF-8 line with `try/catch`; malformed lines increment `parseWarnings` and emit `event: warning` without crashing the daemon. Incomplete trailing bytes (no trailing `\n`) stay in `carryBuffer` until completed on the next watch event.
4. **File watching with debounce + safety fallback:**
   - Watch `.swarmz/` directory (not individual inode paths, because atomic `rename()` replaces `manifest.json`, `tasks.json`, and `agents/*.json` inodes!). Watch `events.jsonl` changes and debounce bursts by `25 ms` (well within `< 250 ms` SSE delivery target).
   - Detect missing `.swarmz/artifacts/narrator/` or `.swarmz/view.{json,html}` gracefully (`narrator: null`). Enforce `64 KiB` (`65536` bytes) hard cap per narrator file; if exceeded, return `{ view_json_raw: null, parse_error: "size_limit_exceeded" }` without loading unbounded bytes into memory.
   - Add a `1000 ms` lightweight `stat` safety net *only* when an `fs.watch` error occurs (fallback for network/FUSE filesystems); emit zero polling traffic during normal idle operation.
5. **SSE push broker (`GET /api/v1/stream`):**
   - Write SSE headers (`Content-Type: text/event-stream; charset=utf-8`, `Cache-Control: no-cache, no-transform`, `Connection: keep-alive`, `X-Accel-Buffering: no`) and flush immediately.
   - Parse `Last-Event-ID` header (fallback to `?lastEventId=`). If integer `>= 0` and `< lastSeq`, replay all events with `seq > lastEventId` (in chunks of 200 to prevent event-loop blocking) before switching to live push. If `lastEventId > lastSeq` (run reset/replaced), emit `event: reset`.
   - Maintain a `Set` of connected responses; on `req.on('close')`, remove immediately to avoid leaks. Send `: keepalive\n\n` comment every `15000 ms` (configurable) so intermediaries don't drop idle sockets.
   - Broadcast typed events: `event: delta` (new `events.jsonl` line(s) + updated `seq`), `event: state` (`manifest`/`tasks`/`agents` snapshot delta on atomic rename), `event: warning` (torn line / watch fallback), `event: reset` (truncation or new `run_id`).
6. **`GET /api/v1/snapshot` implementation:** Read `manifest.json`, `tasks.json`, all `agents/*.json` via `state-store.mjs` read helpers (never acquiring `writer.lock` for reads; atomic rename guarantees consistent JSON), attach the newest `200` events from `seqIndex`, `min_seq`, `max_seq`, `has_more`, `parse_warnings`, `repo_root`, `server_time`, `mode: "readonly_local"`, `capabilities: { steering_enabled: false, read_only_remote: false, ui_state_writable: false, ws_logs_enabled: false, has_worktrees: boolean }`, and bounded `narrator` fields.
7. **`GET /api/v1/events` implementation:** Validate query params strictly (`since` XOR `beforeSeq`, integer `>= 0`; `limit` clamped to `1..200`, default `200`). Return `{ events, min_seq, max_seq, has_more, parse_warnings }`. Reject non-numeric params with `400 Bad Request`.
8. **`GET /api/v1/diff` & `GET /api/v1/file` with `realpath()` containment:**
   - For `/api/v1/file`: require `path` query param; resolve relative paths against `repoRoot` (or allow `.swarmz/` prefix); reject null bytes (`\0`); run `fs.realpath()` on both target and allowed roots (`[realRepoRoot, realSwarmzDir]`); verify `realTarget === root || realTarget.startsWith(root + path.sep)`. Any escape (including symlinks pointing outside `repoRoot` / `.swarmz/`) returns **`403 Forbidden`**. Return sliced UTF-8 bytes (`offset` default `0`, `limit` clamped to `1..262144`, default `65536`) plus `{ path, total_bytes, offset, next_offset, has_more, truncated_binary, content }`. Detect binary buffers (null byte in first 8 KiB) and return `content: ""`, `truncated_binary: true`.
   - For `/api/v1/diff`: require valid `task_id` present in `tasks.json` (reject unknown IDs with `404`). Resolve `worktree_path` through `resolveContainedPath()` against `[realSwarmzDir, realRepoRoot]`. Run `git diff --no-color --unified=3 <base_commit>` (plus untracked file summary) with `execFile` (no shell!). If `file` param is provided, validate containment and diff only that path. Compute/include `out_of_lease` list from `leases.mjs` and slice output by `offset` / `limit` (default `131072` bytes, max `262144` bytes — well below MCP's 1 MiB future cap). Also include `verify_log_tail` metadata (`path`, `total_bytes`, `tail_content` last `16384` bytes, `exit_code`, `last_checked_at`).
9. **Wire `serve` subcommand into `scripts/swarmz.mjs`:** Parse `--port`, `--open`, `--swarmz-dir`, `--ui-dist`. Validate `--port` is integer `0..65535`. Log exact URL and graceful shutdown notice. Also export `server.mjs` cleanly so Phase 3 can extend without duplicating bootstrap logic.
10. **Write `tests/daemon-api.test.mjs`:** Spin up ephemeral temp git repos with `.swarmz/` fixtures, test all routes, SSE latency, `Last-Event-ID`, truncation/reset, malformed trailing JSONL, `realpath()` symlink escapes, and non-GET `405` rejection.

#### 4. Data Contracts & Edge Cases
- **JSON Envelope (`GET /api/v1/snapshot`):**
  ```json
  {
    "schema_version": "1.0",
    "mode": "readonly_local",
    "server_time": "2026-12-30T01:06:15Z",
    "capabilities": { "steering_enabled": false, "read_only_remote": false, "ui_state_writable": false, "ws_logs_enabled": false },
    "manifest": { "...": "docs/04 §4.4 schema" },
    "tasks": { "revision": 14, "tasks": [] },
    "agents": [],
    "events": [],
    "seq_window": { "min_seq": 1, "max_seq": 23, "has_more": false },
    "parse_warnings": [],
    "narrator": {
      "source": "view.json",
      "view_json_raw": null,
      "view_html_raw": null,
      "parse_error": null,
      "updated_at": null
    }
  }
  ```
- **SSE Frame Format:**
  ```text
  id: 24
  event: delta
  data: {"events":[{"seq":24,"ts":"...","type":"tool_step","actor":"worker-jwt","task_id":"t1","refs":[],"provenance":"system","data":{}}],"seq_window":{"min_seq":1,"max_seq":24}}

  ```
- **Path Traversal Invariants:**
  - `../`, URL-encoded `%2e%2e%2f`, double-encoded `%252e%252e`, backslash `..\\`, null byte `\0`, absolute paths outside `repoRoot`/`.swarmz/`, and symlinks inside `repoRoot` targeting `/etc/hosts` or `~/.ssh/id_rsa` MUST all return `403 Forbidden` with `{ error: "path_outside_allowed_root" }`.
- **Edge Cases & Failure Modes:**
  - **Missing `.swarmz/` directory at startup:** Wait gracefully (return `200` snapshot with `manifest: null`, `tasks: { revision: 0, tasks: [] }`, `agents: []`, `events: []`, `capabilities.waiting_for_init: true`) and watch `repoRoot` until `.swarmz/` appears — never crash on startup.
  - **Torn trailing JSONL line during crash:** Retain last good line; emit `parse_warnings: [{ code: "truncated_trailing_line", offset, bytes }]`; keep SSE open; once the next `\n` arrives, parse normally.
  - **Corrupt `manifest.json` / `tasks.json` (manual user edit):** Return last-known-good cached object with `parse_warnings: [{ file: "tasks.json", code: "invalid_json" }]` instead of `500`.
  - **Large diff (> 1 MiB):** Never load unbounded stdout into memory; slice to `limit` bytes (default 128 KiB, max 256 KiB) with `next_offset` and `has_more: true`.
  - **Uncommitted / detached HEAD or missing `base_commit`:** Fall back cleanly to `git diff HEAD` and report `diff_base: "HEAD"` warning instead of failing.
  - **Slow SSE client:** Check `res.writableLength`; if backpressure exceeds `2 MiB`, close that client socket so it reconnects via `Last-Event-ID` rather than OOMing the daemon.

#### 5. Acceptance Criteria & Verification Tests
- **Objective Pass/Fail Criteria:**
  1. Daemon listens exclusively on `127.0.0.1` (verified via `server.address().address === '127.0.0.1'`); attempting to construct with `host: '0.0.0.0'` throws.
  2. Appending a valid line to `.swarmz/events.jsonl` delivers an SSE `event: delta` frame to connected clients in `< 250 ms` (target `< 100 ms` on local ext4/tmpfs).
  3. Reconnecting with `Last-Event-ID: 10` when `max_seq === 25` replays exact events `11..25` in strictly ascending order with zero duplicates and zero drops.
  4. `GET /api/v1/diff` and `GET /api/v1/file` reject `../`, encoded `%2e%2e%2f`, and external symlink escapes with HTTP `403`.
  5. Truncating the final line of `events.jsonl` does not crash `GET /api/v1/snapshot` or `/api/v1/stream`; valid prior events remain intact and `parse_warnings` is non-empty.
  6. Every mutating verb (`POST`, `PUT`, `PATCH`, `DELETE`) returns `405 Method Not Allowed`.
  7. `node scripts/swarmz.mjs serve --port 0` prints `http://127.0.0.1:<port>/` and exits cleanly (`0`) on `SIGTERM`.
- **Automated Test Suite (`tests/daemon-api.test.mjs`):**
  - `binds strictly to 127.0.0.1 and refuses 0.0.0.0`
  - `rejects non-loopback Host header with 403 (DNS rebinding guard)`
  - `serves snapshot with latest 200 events and correct seq_window`
  - `streams newly appended events over SSE within 250ms`
  - `resumes missed events via Last-Event-ID without duplicates`
  - `emits reset event when events.jsonl is truncated`
  - `survives malformed and truncated trailing JSONL lines with parse_warning`
  - `returns 403 on ../, encoded traversal, null byte, and symlink escape for /api/v1/file and /api/v1/diff`
  - `pages large /api/v1/file and /api/v1/diff responses cleanly with offset/next_offset`
  - `returns 405 on POST, PUT, PATCH, DELETE in Phase 2 read-only mode`
  - `serves narrator view.json/view.html up to 64 KiB and rejects oversized narrator payload`
  - `handles missing .swarmz/ gracefully and switches to live when initialized`
  - `swarmz serve --port 0 prints loopback URL and shuts down cleanly on SIGTERM`
- **Verification Command:**
  ```bash
  node --test tests/daemon-api.test.mjs
  ```

---

### Feature `P2-F02`: Swarmz Live Studio Shell, Shared SSE Store & Monochrome Theme Engine

#### 1. Header & Metadata
- **Feature ID:** `P2-F02`
- **Title:** Swarmz Live Studio Shell, Shared SSE Store & Monochrome Theme Engine
- **Goal:** Scaffold the React + TypeScript + Vite Studio frontend with a single shared SSE event store (zero polling when idle, zero refetches on view switch, exponential reconnect backoff + `Last-Event-ID` resume, stale/degraded banner), a persistent 3-second sticky status & budget header, `1`–`4` keyboard view switching, the **Full Daemon Arcade Cabinet** default theme (`#060912` + neon cyan/magenta/purple/green/gold, CRT bezel, pixel borders, faint 48px grid, `0.035` scanlines, monospace-first, pure engineering copy) plus one-click **`Daemon Arcade | Host Adaptive | Minimal Stealth`** theme mode switching ([ADR-011](../docs/06-decisions-adr.md#adr-011-signature-visual-identity--full-daemon-arcade-cabinet--linux-ops-arcade-bunker)), 20-token host theme mapping with luminance `data-theme="light"|"dark"`, `SHIMMER_MS = 1925` wall-clock-phased shimmer CSS, `prefers-reduced-motion` support, and responsive `360px` → `≥1024px` layout.
- **Traceability:** [ADR-003](../docs/06-decisions-adr.md#adr-003-unified-4-view-swarmz-live-studio), [ADR-008](../docs/06-decisions-adr.md#adr-008-nodejs-20-esm-core--react--typescript--vite-studio), [ADR-009](../docs/06-decisions-adr.md#adr-009-v1-full-extended-scope), [ADR-011](../docs/06-decisions-adr.md#adr-011-signature-visual-identity--full-daemon-arcade-cabinet--linux-ops-arcade-bunker); `docs/04-swarmz-architecture.md` §6.1–§6.3; `docs/05-implementation-roadmap.md` Phase 2; `docs/02-interactive-ui-research.md` Part A.1 (`THEME_TOKENS`, `syncScheme`, `SHIMMER_MS = 1925`) & Part D.1/D.6/D.7.
- **Dependencies:** `P2-F01` (API response & SSE frame contracts).
- **Parallelizable With:** `P2-F01` (against frozen API contracts).

#### 2. Exact File Ownership & Module Interfaces
- **Create (Toolchain Bootstrap):**
  - `ui/package.json` — scripts: `"dev": "vite"`, `"typecheck": "tsc --noEmit"`, `"build": "tsc --noEmit && vite build"`, `"build:mcp": "tsc --noEmit && vite build --mode mcp"` (stubbed config mode; Phase 4 adds `vite-plugin-singlefile` plugin import dynamically only when `mode === 'mcp'`).
  - `ui/tsconfig.json` — `"strict": true`, `"noUncheckedIndexedAccess": true`, `"target": "ES2022"`, `"jsx": "react-jsx"`.
- **Create (Core Owned Files):**
  - `ui/vite.config.ts` — builds `ui/dist/web/` by default with dev proxy `/api` → `http://127.0.0.1:${process.env.SWARMZ_DEV_PORT ?? 7777}`. Includes commented-free conditional branch for `mode === 'mcp'` targeting `dist/mcp/app.html` (ready for Phase 4).
  - `ui/index.html` — root mount `#root`, minimal inline pre-paint `data-theme` bootstrap script, `<meta name="viewport" content="width=device-width, initial-scale=1">`, `<title>Swarmz Live Studio</title>`, CSP meta tag blocking unexpected external origins (`default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'`).
  - `ui/src/lib/types.ts` — Canonical TypeScript interfaces matching `docs/04-swarmz-architecture.md` §4.4: `Manifest`, `Task`, `TaskStatus`, `Agent`, `SwarmEvent`, `EventProvenance`, `SeqWindow`, `NarratorPayload`, `DiffPage`, `FilePage`, `StudioSnapshot`, `ConnectionState` (`'connecting' | 'live' | 'reconnecting' | 'degraded' | 'error'`), `ViewId` (`'stage' | 'workspace' | 'kanban' | 'graph'`), `InspectorTarget` (`{ kind: 'agent' | 'task' | 'event' | 'gate'; id: string; highlightSeq?: number }`), `FrameCaptureHandle`, `StudioViewProps`.
  - `ui/src/transport/sse-client.ts` —
    - `export interface StudioTransport { start(): void; stop(): void; fetchOlderEvents(beforeSeq: number, limit?: number): Promise<EventsResponse>; fetchDiff(taskId: string, opts?: { file?: string; offset?: number; limit?: number }): Promise<DiffPage>; fetchFile(path: string, opts?: { offset?: number; limit?: number }): Promise<FilePage>; subscribe(listener: () => void): () => void; getSnapshot(): StudioStoreState; }` *(transport interface reused by Phase 4 `mcp-client.ts`!)*
    - `export function createSseTransport(baseUrl?: string): StudioTransport`
    - `export function createStudioStore(transport: StudioTransport)` — exposes `useStudioStore()`, `ensureSeqLoaded(seq: number): Promise<void>`, `setView(view: ViewId)`, `selectInspector(target: InspectorTarget | null)`, `jumpToSeq(seq: number)`, `setReplayCursor(seq: number | null)` (shared with `P2-F06`!), `deriveStateAtSeq(seq: number | null)` (deterministic event-replay projection!), and `getBudgetSummary()`.
  - `ui/src/lib/theme.ts` —
    - `export const THEME_TOKENS: readonly string[]` (all 20 exact host tokens listed in §4 below)
    - `export const SHIMMER_MS = 1925`
    - `export function getShimmerDelayStyle(nowMs?: number): { animationDelay: string }` (`-${nowMs % 1925}ms`)
    - `export function parseColorLuminance(cssColor: string): number | null` (supports `#rgb`, `#rrggbb`, `rgb()`, `rgba()`, `hsl()`, falls back cleanly on unknown syntax)
    - `export function syncScheme(root?: HTMLElement): 'light' | 'dark'` (reads `--background` computed color → luminance `< 0.5` sets `data-theme="dark"`, else `"light"`; falls back to `window.matchMedia('(prefers-color-scheme: dark)')`)
    - `export function toggleThemeOverride(mode: 'daemon-arcade' | 'host-adaptive' | 'minimal-stealth' | 'light' | 'dark'): void`
    - `export function observeHostTokens(onThemeChange: (scheme: 'light' | 'dark') => void): () => void` (`MutationObserver` on `:root` `style` attribute + `matchMedia` listener)
  - `ui/src/styles/tokens.css` — 4 px spacing scale, **Full Daemon Arcade Cabinet default tokens** (`--bg: #060912`, `--panel: #0b0e18`, `--panel-2: #101829`, `--border: #24324f`, `--ink: #e6edf3`, `--muted: #8b949e`, `--cyan: #00e5ff`, `--magenta: #ff2a6d`, `--purple: #8b5cf6`, `--green: #39ff88`, `--yellow: #ffd166`, chunky 2px pixel borders, faint 48px tactical grid `rgba(18,26,44,0.35)`, whisper scanline overlay `opacity: 0.035`, monospace-first stack + pixel-bitmap display headings), plus `[data-theme="host-adaptive"]` (20-token `--sw-*` aliases) and `[data-theme="minimal-stealth"]` (disables scanlines & neon glows), fixed semantic dots, `animate-shimmer-text` keyframes (`1925ms linear infinite`), responsive layout breakpoints (`360px`, `520px`, `768px`, `1024px`, `1440px`), focus-visible rings (`--cyan` / `--sw-primary`), and `@media (prefers-reduced-motion: reduce)` overrides killing scanlines/shimmer/transitions/animations.
  - `ui/src/main.tsx` — mounts `<StudioApp />` with:
    - Sticky **3-second header**: run title, status counts (`Active`, `Waiting`, `Blocked`, `Done`), budget `%` pill/bar (`cache_read_tokens` included; `steps` when `telemetry_mode === 'steps_only'`), `Needs You` badge, connection/mode pill (`Live` / `Reconnecting` / `Degraded` / `Replay`), theme toggle (`Auto / Light / Dark`).
    - Keyboard switcher (`1`–`4` when focus is not inside `<input>`/`<textarea>`/`<select>`/`[contenteditable]`, plus `ArrowLeft`/`ArrowRight`/`Home`/`End` on the view tablist, `Esc` closes Inspector Drawer, `Space` forwarded to Replay when in View `4` and not on a button).
    - Responsive shell grid: narrow `360–520px` single-column + sticky bottom tab bar + bottom-sheet Inspector; `≥1024px` split master-detail layout with collapsible right docked Inspector Drawer (`380px`–`440px` resizable or fixed).
    - Lightweight React `ErrorBoundary` per view so a defect in one view never blanks the entire Studio shell.
- **Note on View Imports in Wave 1:** Initially render clean view-slot stubs with exact `StudioViewProps` signatures only during Wave 1 build verification; replaced by real `P2-F03`–`P2-F06` modules in Waves 2–3 (leaving zero stub/placeholder code in the finished Phase 2 build).

#### 3. Implementation Tasks (Ordered Checklist)
1. Scaffold `ui/package.json`, `ui/tsconfig.json`, `ui/vite.config.ts`, and `ui/index.html`. Pin React 18/19, TypeScript 5.x, Vite 5/6 cleanly with lockfile generation (`npm --prefix ui install`). Verify `npm --prefix ui run build` outputs self-contained static assets under `ui/dist/web/`.
2. Define all shared interfaces in `ui/src/lib/types.ts`, including `StudioViewProps`:
   ```ts
   export interface StudioViewProps {
     snapshot: StudioStoreState;
     activeTasks: Task[];          // replay-aware derived tasks
     activeAgents: Agent[];        // replay-aware derived agents
     activeEvents: SwarmEvent[];   // filtered up to replayCursor if set
     isReplayMode: boolean;
     scheme: 'light' | 'dark';
     onSelectInspector: (target: InspectorTarget) => void;
     onJumpToSeq: (seq: number) => void;
     onRegisterCaptureHandle?: (handle: FrameCaptureHandle | null) => void;
   }
   ```
3. Implement `ui/src/lib/theme.ts` mapping all **20 exact host theme tokens** to `--sw-*` aliases, luminance calculator, `syncScheme()`, `toggleThemeOverride()` (in-memory only — never depends on `localStorage` so Phase 4 ephemeral MCP iframes work identically), and `observeHostTokens()` via `MutationObserver`.
4. Author `ui/src/styles/tokens.css` with 4 px scale (`--sw-space-1: 4px` … `--sw-space-12: 48px`), monochrome surfaces, `--sw-primary` strictly for focus rings and "this is about you" highlights, `animate-shimmer-text` phased to `1925ms`, responsive CSS grid rules verified down to `360px` (zero horizontal scrollbar!), and `@media (prefers-reduced-motion: reduce)`.
5. Implement `ui/src/transport/sse-client.ts`:
   - Initial bootstrap via `GET /api/v1/snapshot`.
   - Open `EventSource('/api/v1/stream?lastEventId=' + lastSeq)`.
   - Reconnect with capped exponential backoff (`500ms → 1s → 2s → 4s → 8s → max 15s` + ±20% jitter) on `error`; surface `reconnecting` pill immediately after first dropped stream.
   - Deduplicate incoming events by integer `seq` (`Map<number, SwarmEvent>` or sorted array) so catch-up replays never duplicate rows.
   - Handle `event: reset` by clearing client event map and re-fetching `/api/v1/snapshot`.
   - Handle `event: warning` by switching connection badge to `degraded` with expandable parse warning tooltip.
   - Implement `ensureSeqLoaded(targetSeq)`: loops `fetchOlderEvents(minSeq, 200)` until `targetSeq >= loadedMinSeq` or `hasMore === false` (capped at 20 iterations per jump to prevent runaway loops on missing `#seq`).
   - Implement `deriveStateAtSeq(events, baseSnapshot, targetSeq)` so **every view** (`OverviewStage`, `LivingWorkspace`, `KanbanDiffView`, `GraphView`, `InspectorDrawer`) automatically reflects historical state when `ReplayControls` scrubs backward!
6. Build `ui/src/main.tsx` with the persistent 3-second sticky header, ARIA-compliant tablist (`role="tablist"`, `role="tab"`, `aria-selected`, `role="tabpanel"`), keyboard shortcuts (`1`–`4`, `Arrows`, `Home`/`End`, `Esc`), `ErrorBoundary`, and docked/bottom-sheet `InspectorDrawer` container.

#### 4. Data Contracts & Edge Cases
- **Exact 20 Host Theme Tokens Mapped (`THEME_TOKENS`):**
  1. `--background` → `--sw-bg`
  2. `--foreground` → `--sw-fg`
  3. `--card` → `--sw-card`
  4. `--card-foreground` → `--sw-card-fg`
  5. `--card-border` → `--sw-card-border`
  6. `--border` → `--sw-border`
  7. `--primary` → `--sw-primary`
  8. `--primary-foreground` → `--sw-primary-fg`
  9. `--secondary` → `--sw-secondary`
  10. `--secondary-foreground` → `--sw-secondary-fg`
  11. `--muted` → `--sw-muted`
  12. `--muted-foreground` → `--sw-muted-fg`
  13. `--accent` → `--sw-accent`
  14. `--accent-foreground` → `--sw-accent-fg`
  15. `--error` → `--sw-danger`
  16. `--placeholder` → `--sw-placeholder`
  17. `--code-foreground` → `--sw-code-fg`
  18. `--ring` → `--sw-ring`
  19. `--font-family` → `--sw-font-sans`
  20. `--editor-font-family` → `--sw-font-mono`
  *(Fixed status hues kept independent of host primary: `--sw-success`, `--sw-warning`, `--sw-danger`.)*
- **Shimmer Wall-Clock Phase Invariant:** Active live-step labels apply `style={{ animationDelay: \`-${Date.now() % 1925}ms\` }}` so React/SSE re-renders never restart the gradient sweep mid-frame.
- **No `localStorage` Dependency:** All UI state lives in the in-memory store (Phase 3/4 layers eager server persistence via `PUT /api/v1/ui-state` / `swarmz_save_ui_state`).
- **CSP Note for Narrator `srcdoc`:** Verify in Chromium/Firefox that parent `index.html` meta CSP does **not** set `frame-src 'none'` if that blocks `about:srcdoc` in the target browser — keep `frame-src 'none'` **only** if tested to permit `srcdoc` (otherwise use `frame-src 'self' data:`? Note: `srcdoc` inherits parent CSP unless explicitly permitted via `about:srcdoc` / omitting restrictive `frame-src`; the inner iframe carries its own strict `<meta http-equiv="Content-Security-Policy">` blocking `connect-src`, `frame-src`, `form-action`, `object-src`, `base-uri`). Confirm during `P2-F03` smoke test!
- **Edge Cases:**
  - Empty run (`manifest === null`, waiting for `swarmz init`): render calm empty-state banner showing CLI command `swarmz init --topology supervisor-fanout`.
  - Unknown `telemetry_mode` or missing token fields: fall back cleanly to `steps_only` without `NaN%`.
  - Rapid `1`/`2`/`3`/`4` keypresses: zero extra network calls, preserves `InspectorDrawer` open state and scroll position via hidden CSS or state retention.
  - `360px` narrow viewport: header wraps gracefully to 2 compact rows, no horizontal overflow (`document.documentElement.scrollWidth <= window.innerWidth`).

#### 5. Acceptance Criteria & Verification Tests
- **Objective Pass/Fail Criteria:**
  1. `npm --prefix ui run build` completes with exit code `0`, zero TypeScript errors, and zero warnings on strict mode.
  2. Pressing `1`, `2`, `3`, `4` switches views instantly with **zero** `/api/v1/*` network requests fired.
  3. Switching `data-theme` between `light` and `dark` (or updating `--background` inline on `:root`) updates `syncScheme()` automatically via `MutationObserver`.
  4. Active shimmer CSS sets `animation-delay` derived from `Date.now() % 1925`, and `@media (prefers-reduced-motion: reduce)` disables the animation cleanly (`animation: none`).
  5. At `360px` width and `1440px` width, `scrollWidth <= innerWidth` with zero clipped header controls.
  6. Killing and restarting the daemon transitions header pill `Live → Reconnecting → Live` and resumes strictly from `Last-Event-ID` with zero duplicated events.
- **Verification Commands:**
  ```bash
  npm --prefix ui run typecheck
  npm --prefix ui run build
  ```
  - Manual/automated check targets: theme luminance parser unit test (dark `#0d1117` → `'dark'`, light `#fafafa` → `'light'`, `rgb(18, 18, 18)` → `'dark'`), keyboard navigation check (`1`–`4`, `Arrows`, `Esc`), and network idle check (0 polls during 30 s idle).

---

### Feature `P2-F03`: View 1 — Mission-Control Stage & Optional Sandboxed Narrator Host

#### 1. Header & Metadata
- **Feature ID:** `P2-F03`
- **Title:** View 1 — Mission-Control Stage & Optional Sandboxed Narrator Host
- **Goal:** Build the primary `1` Mission-Control Stage displaying monochrome live agent cards (with CLI driver badge, model, wall-clock shimmer on live step text *only*, step progress, diff counts, and `cache_read_tokens`-inclusive budget bar / `steps_only` fallback), an urgency-ranked Attention Queue, strict provenance separation (system facts vs AI narrative with amber `unverified`/`uncited` badges), and an optional hardened iframe host for untrusted AI-authored `view.json` / `view.html` (≤ 64 KB each) using `sandbox="allow-scripts"`, strict CSP, `sanitizeView`, and activation-gated `postMessage`.
- **Traceability:** [ADR-003](../docs/06-decisions-adr.md#adr-003-unified-4-view-swarmz-live-studio), [ADR-006](../docs/06-decisions-adr.md#adr-006-dual-verification-gate--bounded-auto-repair), [ADR-007](../docs/06-decisions-adr.md#adr-007-soft-warn-hard-auto-pause-budget--role-based-routing), [ADR-009](../docs/06-decisions-adr.md#adr-009-v1-full-extended-scope); `docs/04-swarmz-architecture.md` §6.2, §6.5; `docs/05-implementation-roadmap.md` Phase 2; `docs/02-interactive-ui-research.md` Part A.1 (`NarratorFrameHost`, `sanitizeView`) & Part D.1/D.2.
- **Dependencies:** `P2-F02` (shell, `StudioViewProps`, `theme.ts`, `tokens.css`), `P1-F05` (CLI driver metadata & `usage` normalization).
- **Parallelizable With:** `P2-F04`, `P2-F05`.

#### 2. Exact File Ownership & Module Interfaces
- **Create:** `ui/src/lib/narrator-host.ts`
  - `export const NARRATOR_MAX_BYTES = 65536` (64 KB cap per file)
  - `export const NARRATOR_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'"`
  - `export interface SanitizedNarratorView { title: string; summary: string; cards: SanitizedCard[]; warnings: string[]; }`
  - `export interface SanitizedCard { id: string; kind: 'status' | 'progress' | 'risk' | 'finding' | 'handoff'; severity: 'info' | 'warning' | 'danger'; state: 'queued' | 'running' | 'waiting' | 'blocked' | 'done'; title: string; body: string; refs: number[]; unverified: boolean; uncited: boolean; action?: { type: 'file'; path: string } | { type: 'url'; url: string } | { type: 'seq'; seq: number }; }`
  - `export function sanitizeView(rawJson: string | null, context: { validSeqs: Set<number>; verifiedTaskIds: Set<string>; repoRoot?: string; allowedHosts?: string[] }): { view: SanitizedNarratorView | null; error: string | null }`
  - `export function buildSandboxedSrcdoc(rawHtml: string, theme: 'light' | 'dark'): string` (injects `<meta http-equiv="Content-Security-Policy" content="...">` as first tag in `<head>` + strict `postMessage` bootstrap snippet)
  - `export function isNarratorInboundAllowed(event: MessageEvent, iframe: HTMLIFrameElement | null, state: NarratorGateState): boolean` (enforces `event.source === iframe.contentWindow`, `<= 8192` bytes, `navigator.userActivation.isActive`, iframe focus check, `5500 ms` parent-input quiet window, `100 ms` deferral, `250 ms` rate limit)
  - `export interface NarratorFrameHostProps { narrator: NarratorPayload | null; scheme: 'light' | 'dark'; validSeqs: Set<number>; verifiedTaskIds: Set<string>; onNavigateSeq: (seq: number) => void; onOpenFile: (path: string) => void; }`
  - `export function NarratorFrameHost(props: NarratorFrameHostProps): JSX.Element | null`
- **Create:** `ui/src/views/OverviewStage.tsx`
  - `export function computeAttentionQueue(tasks: Task[], agents: Agent[], events: SwarmEvent[], manifest: Manifest | null): AttentionItem[]`
  - `export function computeProvenanceBadges(event: SwarmEvent, eventsBySeq: Map<number, SwarmEvent>, tasksById: Map<string, Task>): { isSystem: boolean; unverified: boolean; uncited: boolean }`
  - `export function OverviewStage(props: StudioViewProps): JSX.Element`

#### 3. Implementation Tasks (Ordered Checklist)
1. **Urgency-ranked Attention Queue (`computeAttentionQueue`):** Sort strictly by tier:
   - Tier `0`: Open Approval Gate / `hitl_gate` (`status === 'hitl_gate'` or unresolved `hitl_requested`)
   - Tier `1`: Failure / Quota (`429`) / Budget Cap (`>= 100%` or `budget_warning >= 75%`)
   - Tier `2`: Blocked (`blocked_upstream`) / Stalled (`stall_alert`) / Orphaned
   - Tier `3`: Diff Ready (`verifying` with `last_exit_code === 0` or pending verifier)
   - Tier `4`: Active (`running` / `claimed`)
   - Tier `5`: Queued (`pending` / `ready`)
   - Tier `6`: Done (`done`)
   Tie-break within tier by newest `seq` descending. Clicking any item calls `onSelectInspector(...)`.
2. **Monochrome Live Agent Cards:**
   - Render Coordinator first, then Active, Standing By, and collapsible Retired/Done group (collapsed by default).
   - Display: role badge, CLI driver badge (`claude` / `codex` / `gemini` / `opencode` / `antigravity`), model name, semantic status dot, isolation mode badge (`branch · shortPath` or `inherit`), dirty file counts (`+A / ~M / -D`), step count, and budget progress bar (`input + output + cache_read_tokens` / limit; amber at `>= 75%`, red at `>= 100%`; cleanly shows `<N> steps` when `telemetry_mode === 'steps_only'`).
   - Apply CSS `animate-shimmer-text` with `getShimmerDelayStyle()` **strictly** to the active live-step label (`agent.activity.is_active_step === true`). Idle/waiting/paused cards show static text with zero shimmer.
   - Include a compact optional **ambient mini-strip** (status dots + micro avatars showing active vs waiting vs blocked at a glance).
3. **Hard Provenance Split & Badges (`computeProvenanceBadges`):**
   - Visually separate **System Facts** (solid surface, monospace metrics: exit codes, diff counts, tokens, timestamps, CLI driver) from **Agent Prose** (subtle left border + explicit `AI-generated` tag).
   - Compute badges deterministically:
     - **`unverified` (amber):** Any `board_post` claiming `[done]` where the associated task lacks a `verification_result` with `exit_code === 0` (or task `verifier_verdict === 'fail'`).
     - **`uncited` (amber):** Any `provenance === 'agent'` `board_post` whose `refs` array is empty or contains any `#seq` that does not exist in `eventsBySeq`.
   - Render every valid `#seq` in `refs` as a clickable pill triggering `onJumpToSeq(seq)`.
4. **Hardened `narrator-host.ts` (`sanitizeView` + `NarratorFrameHost`):**
   - Reject `view.json` / `view.html` > `65536` bytes cleanly, keeping last-known-good parse on malformed/oversized updates.
   - `sanitizeView()` enforces closed enums (`kind`, `severity`, `state`), clamps string lengths (`title <= 120`, `summary <= 600`, `body <= 500`, `cards.length <= 24`), forces `unverified` / `uncited` flags if citations fail validation, blocks `javascript:` / `data:` URLs, allows `url` only for `https:` on `docs.google.com` or explicit `allowedHosts`, and canonicalizes `file` actions to relative paths (rejecting `..`, absolute outside paths, null bytes).
   - Render `view.html` exclusively inside `<iframe sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={buildSandboxedSrcdoc(...)} title="Sandboxed Narrator Preview" />` — **never** `allow-same-origin`, `allow-forms`, `allow-popups`, or `allow-top-navigation`.
   - Keep **zero** steering, approve, kill, or control buttons inside the iframe (and never render untrusted HTML over trusted chrome).
   - Implement bounded `postMessage` protocol (`<= 8192` bytes): inbound `READY`, `RENDERED`, `ERROR`, `NAVIGATE` (seq/file only, validated); outbound `DATA_UPDATE`, `THEME`. Enforce 3 s visibility-gated load watchdog (falls back to sanitized `view.json` card list or plain notice on timeout/error), `navigator.userActivation.isActive`, iframe focus check, `5500 ms` parent-input quiet window, `100 ms` deferral, and `250 ms` rate limit.
   - Provide an explicit toggle (`Structured View` / `Narrator Preview` / `Hide`) so users can always inspect the deterministic view without custom HTML.
5. **Compose `OverviewStage.tsx`:** Top Attention Queue (collapsed summary if empty), responsive grid of agent cards, hard-separated recent provenance feed (last 10 meaningful posts/facts), and collapsible Narrator slot at the bottom/side.

#### 4. Data Contracts & Edge Cases
- **Narrator CSP (exact string):**
  `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'`
- **Iframe Attributes:** `sandbox="allow-scripts"` ONLY (opaque `null` origin: zero cookies, zero `localStorage`, zero parent DOM access, zero network `fetch`).
- **Budget Calculation Invariant:**
  `counted_tokens = input_tokens + output_tokens + (policy.budget.include_cache_read_tokens ? cache_read_tokens : 0)`
  *(When `telemetry_mode === 'steps_only'`, display `steps` counter without rendering a fake `0%` dollar bar.)*
- **Edge Cases:**
  - Malicious `view.html` containing `<script>fetch('http://127.0.0.1/api/v1/snapshot')</script>` or `window.parent.document` → blocked by CSP + opaque origin; zero network hits and zero parent mutations.
  - Oversized `view.json` (70 KB) or invalid JSON → last good view retained + amber warning notice `Narrator payload rejected (> 64 KB)` or `Invalid JSON`.
  - `view.html` loops silently / never sends `READY` → 3 s visibility-gated watchdog fires and displays clean fallback to sanitized structured cards.
  - Unverified `[done]` claim posted before test completes → shows amber `unverified` badge until a `verification_result` (`exit_code: 0`) arrives, at which point badge clears automatically on next SSE delta.

#### 5. Acceptance Criteria & Verification Tests
- **Objective Pass/Fail Criteria:**
  1. Attention Queue strictly ranks `hitl_gate` above `failed`/`budget_exceeded` above `stalled`/`blocked`/`orphaned` above `verifying` above `running` above `queued` above `done`.
  2. Shimmer animation appears **only** on cards where `agent.activity.is_active_step === true`.
  3. Any agent `[done]` post lacking a passing `verification_result` displays an amber **`unverified`** badge; any agent post with empty or dangling `refs` displays an amber **`uncited`** badge.
  4. Agent card budget bars explicitly count `cache_read_tokens`, turn amber at `>= 75%`, red at `>= 100%`, and gracefully degrade to `steps_only` when token data is omitted.
  5. Malicious `view.html` attempting `fetch('http://127.0.0.1/...')`, `parent.postMessage` flooding, `document.cookie`, or `<a href="javascript:...">` is blocked by CSP/sandbox/gating and cannot interact with Studio chrome.
  6. `sanitizeView()` clamps/strips disallowed enum values, oversized payloads (> 64 KB), and invalid URL/file targets without throwing.
- **Verification Commands & Checks:**
  ```bash
  npm --prefix ui run build
  ```
  - Unit/fixture verification (automated in Node or Vitest-free ESM helper test if added under `ui/`, plus manual browser DevTools check):
    - Verify `sanitizeView` rejects `> 65536` bytes, clamps > 24 cards, flags dangling `#seq` as `uncited: true`, blocks `javascript:` URLs and `../` file paths.
    - Verify `computeAttentionQueue` ordering across all 7 urgency tiers.
    - Verify `computeProvenanceBadges` marks `[done]` without `exit_code: 0` as `unverified: true`.
    - Manual security smoke test: load synthetic `view.html` with `fetch('http://127.0.0.1/api/v1/snapshot')` and verify CSP violation in DevTools Console with zero outbound request in Network tab.

---

### Feature `P2-F04`: View 2 — Living Pixel-Workspace

#### 1. Header & Metadata
- **Feature ID:** `P2-F04`
- **Title:** View 2 — Living Pixel-Workspace
- **Goal:** Build the interactive 2D isometric **Linux Ops Arcade Bunker** canvas (`LivingWorkspace.tsx`) styled in `d43m0n1z3r`'s Full Daemon Arcade Cabinet identity ([ADR-011](../docs/06-decisions-adr.md#adr-011-signature-visual-identity--full-daemon-arcade-cabinet--linux-ops-arcade-bunker)): dark Kali/Linux server room fused with retro arcade cabinets, blinking steel rack LEDs (`#39FF88`, `#FF2A6D`, `#00E5FF`), floor fiber-optic cables pulsing cyan & magenta, and horned pixel-daemon sprites (`#8B5CF6` mascot + CLI-colored mini-daemons) carrying glowing commit packets deterministically between 4 semantic stations (**Coding Desk**, **Test Bench**, **Verifier Table**, **Waiting Lounge**) driven strictly by real `.swarmz/events.jsonl` state/tool transitions (zero decorative drift when idle/paused), with offscreen-cached pixel sprite frames, crisp device-pixel-ratio snapping, hover tooltips, live `#seq` speech bubbles, click-to-inspect opening `InspectorDrawer`, `prefers-reduced-motion` static fallback, and `FrameCaptureHandle` for `P2-F06` GIF89a export.
- **Traceability:** [ADR-003](../docs/06-decisions-adr.md#adr-003-unified-4-view-swarmz-live-studio), [ADR-009](../docs/06-decisions-adr.md#adr-009-v1-full-extended-scope), [ADR-011](../docs/06-decisions-adr.md#adr-011-signature-visual-identity--full-daemon-arcade-cabinet--linux-ops-arcade-bunker); `docs/04-swarmz-architecture.md` §6.2; `docs/05-implementation-roadmap.md` Phase 2; `docs/02-interactive-ui-research.md` Part A.1 (`drawBee`, `spriteCanvases`, `snapBees`) & Part B.1.
- **Dependencies:** `P2-F02` (shell, `StudioViewProps`, `theme.ts`, `tokens.css`).
- **Parallelizable With:** `P2-F03`, `P2-F05`. (Exports `FrameCaptureHandle` consumed by `P2-F06`.)

#### 2. Exact File Ownership & Module Interfaces
- **Create:** `ui/src/views/LivingWorkspace.tsx`
  - `export type StationId = 'coding_desk' | 'test_bench' | 'verifier_table' | 'waiting_lounge'`
  - `export interface AgentSpriteState { name: string; role: string; station: StationId; status: string; targetX: number; targetY: number; x: number; y: number; activeStep: string; lastSeq: number | null; speechText: string | null; speechSeq: number | null; isMoving: boolean; isAsleep: boolean; }`
  - `export function resolveStationForAgent(agent: Agent, task: Task | null, lastEvent: SwarmEvent | null): StationId`
  - `export function renderLivingWorkspaceFrame(ctx: CanvasRenderingContext2D, width: number, height: number, state: { agents: Agent[]; tasks: Task[]; events: SwarmEvent[]; seq: number | null }, scheme: 'light' | 'dark'): void` *(pure offscreen-friendly renderer so `P2-F06` can export Living Pixel-Workspace GIFs even when another tab is active)*
  - `export function LivingWorkspace(props: StudioViewProps): JSX.Element`
  - Registers a `FrameCaptureHandle` via `props.onRegisterCaptureHandle` so `P2-F06`'s `ReplayControls.tsx` + `gif.ts` can render deterministic frames at any replay `#seq` (including off-screen capture canvas).

#### 3. Implementation Tasks (Ordered Checklist)
1. **Deterministic 4-Station State Machine (`resolveStationForAgent`):** Map strictly from real `.swarmz/` state — zero random wandering:
   - **`coding_desk`:** `task.status === 'running' | 'repair' | 'claimed'` AND last tool step is coding/editing/searching (e.g., `edit_file`, `write_file`, `read_file`, `grep`, default active coding)
   - **`test_bench`:** `task.status === 'running'` with active shell/test/verify command (summary/tool matches `run_command`, `test`, `lint`, `build`, `typecheck`, `verify`) OR `verification_result` in flight
   - **`verifier_table`:** `agent.role === 'verifier'` active, OR `task.status === 'verifying'`, OR `task.status === 'hitl_gate'` (waiting on human review/approval at the table with amber beacon)
   - **`waiting_lounge`:** `agent.status === 'idle' | 'waiting' | 'paused' | 'queued' | 'done' | 'stalled' | 'orphaned'` (shows distinct static indicators: `zZ` sleeping dot for `paused`/`done`, amber `!` icon for `stalled`/`orphaned`, never drifting around when idle!)
2. **Offscreen-Cached Pixel Sprite Sheets (`spriteCache`):**
   - Pre-render crisp integer-grid pixel sprites (e.g., `24×24` logical pixels rendered via `imageSmoothingEnabled = false`) once into offscreen `<canvas>` instances keyed by `(role, frameIndex, scheme)` — e.g., Coordinator gets crown/badge, Verifier gets magnifier/clipboard, Worker gets CLI-color-neutral monochrome visor with subtle status dot.
   - Re-bake cache only when `scheme` (`'light' | 'dark'`) changes; zero per-frame allocation inside `requestAnimationFrame`.
3. **Room Layout & Device-Pixel-Grid Snapping:**
   - Draw the 4 labeled monochrome pixel zones (`Coding Desk`, `Test Bench`, `Verifier Table`, `Waiting Lounge`) using `--sw-*` theme colors computed via `getComputedStyle`.
   - Scale canvas cleanly with `window.devicePixelRatio` and snap every sprite `x`/`y` coordinate to integer logical pixels (`Math.round`) to keep pixel art razor sharp across `360px` stacked layout and `1440px` wide layout.
   - Allocate non-overlapping slot offsets inside each station for up to 8–12 concurrent agents (graceful wrapping grid inside station bounds).
4. **Event-Driven Animation Loop & Reduced-Motion Fallback:**
   - When an agent's resolved `station` changes due to a new `#seq` event, smoothly interpolate position (`targetX`, `targetY`) with a short bounded walk cycle (`~600–900ms` duration). Once arrived, run subtle working-frame toggle (e.g., 2-frame typing) *only* for active working agents at `coding_desk` / `test_bench` / `verifier_table`.
   - Pause animation frames entirely when `document.hidden === true`, when all agents are idle/paused/done (0% CPU when quiet!), OR when `window.matchMedia('(prefers-reduced-motion: reduce)').matches === true`. Under `prefers-reduced-motion`, snap sprites instantaneously to their station coordinates and draw static frames only.
5. **Interactive Overlays (Tooltips, Speech Bubbles, Click-to-Inspect):**
   - **Speech bubbles:** When a `board_post` or `stall_alert` event lands (or matches the active replay cursor), show a crisp compact speech bubble above the actor sprite displaying truncated text (≤ 44 chars) + `#seq` pill for `6 s` (or pinned during replay at that `#seq`). Clicking the bubble jumps to `#seq` via `onJumpToSeq(seq)`.
   - **Hover tooltip:** Accessible floating tooltip on pointer hover / keyboard focus showing agent name, role, CLI driver, station, active step, and `last_seq`.
   - **Click-to-inspect:** Hit-test pointer clicks against sprite bounding boxes; clicking opens `InspectorDrawer` via `onSelectInspector({ kind: 'agent', id: agent.name })`. Provide an accompanying hidden/compact accessible list of station buttons (`aria-label`) so keyboard-only users can focus and inspect any sprite without a mouse.
6. **Deterministic `FrameCaptureHandle` for GIF Export (`P2-F06`):**
   - Export `renderAtSeq(seq, targetCanvas?)`: synchronously resolves station positions (snapped cleanly to target station coordinates, zero timing flakiness), renders background + stations + sprites + active speech bubble for `seq`, and draws onto the supplied canvas context.

#### 4. Data Contracts & Edge Cases
- **Zero Decorative Drift Invariant:** If two consecutive renders have identical `(agent.status, task.status, lastEvent.seq)` and no agent is in active working state or walking between stations, `requestAnimationFrame` stops scheduling itself until a new store update arrives.
- **Theme Token Sync:** Canvas reads resolved hex/rgb colors from CSS custom properties (`--sw-bg`, `--sw-card`, `--sw-border`, `--sw-fg`, `--sw-muted-fg`, `--sw-success`, `--sw-warning`, `--sw-danger`, `--sw-primary`) whenever `props.scheme` changes.
- **Edge Cases:**
  - `> 8` agents in one station (e.g., all finish in `Waiting Lounge`): wrap into a compact sub-grid inside the lounge zone without overlapping labels or clipping off-canvas.
  - Replay scrub jump (`#120 → #15`): snap sprites directly to station positions at `#15` (do not animate across 105 skipped events) and show the active speech bubble for `#15` if it is a `board_post`.
  - Unknown/deleted agent referenced by historical event: synthesize a temporary muted sprite during replay so historical frames remain accurate.
  - Resize from `1440px` to `360px`: switch room layout from `2×2` horizontal stations to compact `2×2` scaled or `4×1` vertical stack via `ResizeObserver`, maintaining crisp integer scaling.

#### 5. Acceptance Criteria & Verification Tests
- **Objective Pass/Fail Criteria:**
  1. `resolveStationForAgent()` deterministically places editing workers at `coding_desk`, test runners at `test_bench`, verifiers/`verifying`/`hitl_gate` at `verifier_table`, and idle/paused/done/stalled agents at `waiting_lounge`.
  2. Offscreen sprite cache is created once per `(role, frame, scheme)` and reused across animation frames (verified zero canvas allocations inside `tick`).
  3. Under `prefers-reduced-motion: reduce`, sprites snap directly to stations with zero `requestAnimationFrame` movement loops.
  4. When all agents are `paused` or `done`, canvas renders once and stops scheduling `rAF` ticks.
  5. Clicking any sprite calls `onSelectInspector({ kind: 'agent', id })`; hovering displays the tooltip; speech bubbles show `#seq` and jump via `onJumpToSeq`.
  6. `renderAtSeq(seq)` produces deterministic pixel output ready for `P2-F06` GIF89a capture in both light and dark themes.
- **Verification Commands & Checks:**
  ```bash
  npm --prefix ui run typecheck
  npm --prefix ui run build
  ```
  - Manual & scripted checks: feed synthetic sequence (`task_claimed` → `tool_step(edit_file)` → `tool_step(run_command npm test)` → `board_post` → `verifying` → `task_done`), assert visual transition across all 4 stations, speech bubble `#seq` click, click-to-inspect opening `InspectorDrawer`, light/dark crispness at `DPR=2`, and static rendering under Chrome DevTools `prefers-reduced-motion: reduce`.

---

### Feature `P2-F05`: View 3 — Kanban & Diffs + Shared Docked Inspector Drawer

#### 1. Header & Metadata
- **Feature ID:** `P2-F05`
- **Title:** View 3 — Kanban & Diffs + Shared Docked Inspector Drawer
- **Goal:** Build the `3` Kanban & Diffs view (5 columns: `Queued → Running → Verifying → Ready to Merge → Done`, plus collapsible `Failed / Blocked` lane, worktree badges, `+A/~M/-D`, inline lazy-paged escaped side-by-side worktree diffs) **and** the shared docked right **Inspector Drawer** (`InspectorDrawer.tsx`) opened from any view (`OverviewStage`, `LivingWorkspace`, `KanbanDiffView`, `GraphView`) featuring isolation badge, dirty file counts, `out_of_lease` warning banner, escaped unified/side-by-side diff, check exit code + `verify.log` tail, and `#seq` citation jump with automatic lazy-paging of older history.
- **Traceability:** [ADR-003](../docs/06-decisions-adr.md#adr-003-unified-4-view-swarmz-live-studio), [ADR-005](../docs/06-decisions-adr.md#adr-005-isolated-git-worktrees--file-leases--human-merge-gate), [ADR-006](../docs/06-decisions-adr.md#adr-006-dual-verification-gate--bounded-auto-repair); `docs/04-swarmz-architecture.md` §3.3, §6.2, §6.5; `docs/05-implementation-roadmap.md` Phase 2; `docs/02-interactive-ui-research.md` Part A.1 (`#seq` citation pills) & Part B.2/D.1/D.4.
- **Dependencies:** `P2-F02` (shell, `StudioViewProps`, `ensureSeqLoaded`, `fetchDiff`/`fetchFile`), `P1-F03` (`TaskStatus` & `blocked_upstream` model), `P1-F04` (`worktree` diff + `out_of_lease` contract).
- **Parallelizable With:** `P2-F03`, `P2-F04`.

#### 2. Exact File Ownership & Module Interfaces
- **Create:** `ui/src/views/KanbanDiffView.tsx`
  - `export type KanbanColumnId = 'queued' | 'running' | 'verifying' | 'ready_to_merge' | 'done' | 'failed_blocked'`
  - `export function classifyTaskColumn(task: Task): KanbanColumnId`
  - `export function parseUnifiedDiffToSideBySide(rawDiff: string): ParsedDiffFile[]` (pure parser producing structured escaped lines: `{ path, added, deleted, hunks: Array<{ oldLine: number | null, newLine: number | null, type: 'context' | 'add' | 'del', oldText: string, newText: string }> }`)
  - `export function SideBySideDiffViewer(props: { diffPage: DiffPage | null; loading: boolean; error: string | null; mode: 'side-by-side' | 'unified'; onLoadMore: () => void; onToggleMode: () => void }): JSX.Element`
  - `export function KanbanDiffView(props: StudioViewProps): JSX.Element`
- **Create:** `ui/src/views/InspectorDrawer.tsx`
  - `export interface InspectorDrawerProps { target: InspectorTarget | null; tasks: Task[]; agents: Agent[]; events: SwarmEvent[]; minSeq: number; hasMoreEvents: boolean; isReplayMode: boolean; transport: StudioTransport; onClose: () => void; onJumpToSeq: (seq: number) => void; onEnsureSeqLoaded: (seq: number) => Promise<void>; actionBarSlot?: React.ReactNode; }` *(note `actionBarSlot` — clean extension seam for Phase 3 `SteeringBar.tsx` + `"Open in tmux"` button without rewriting `InspectorDrawer`!)*
  - `export function InspectorDrawer(props: InspectorDrawerProps): JSX.Element | null`

#### 3. Implementation Tasks (Ordered Checklist)
1. **Exact 5-Column Mapping (`classifyTaskColumn`):**
   - **`Queued`:** `pending`, `ready`, `claimed`
   - **`Running`:** `running`, `repair`, `paused`
   - **`Verifying`:** `verifying` (automated check running or independent verifier pending/reviewing)
   - **`Ready to Merge`:** `hitl_gate` with `gate_type === 'pre_merge'` OR (`verifying` with `last_exit_code === 0` AND `verifier_verdict === 'pass'` awaiting human approval)
   - **`Done`:** `done`
   - **Collapsible `Failed / Blocked` lane:** `failed`, `blocked_upstream`, `stalled`, `orphaned`, and non-merge `hitl_gate` (e.g., `budget_exceeded` — auto-expanded if count > 0, collapsed when 0).
2. **Kanban Ticket Cards:**
   - Show task ID, title, wave pill (`W1`, `W2`), owner agent + CLI driver badge, isolation badge (`branch · shortPath` or `inherit`), dirty file counts (`+A / ~M / -D`), `out_of_lease` warning pill when non-empty, verification badge (`exit 0`, `exit 1`, `pending`), and clickable `#seq` last-event pill.
   - Support an inline **"Preview Diff"** toggle on each card expanding a compact `SideBySideDiffViewer` directly inside View `3` (lazy-fetching `GET /api/v1/diff?task_id=...&offset=0&limit=131072` only when expanded; zero eager diff fetches on mount!). Clicking card header opens full `InspectorDrawer`.
3. **Pure Escaped Diff Renderer (`parseUnifiedDiffToSideBySide` + `SideBySideDiffViewer`):**
   - Zero `dangerouslySetInnerHTML` anywhere in diff or log rendering — every line renders as plain React text nodes (safe against `<script>`, `<img onerror=...>`, HTML entities in source files).
   - Provide **Side-by-Side** (default at `>= 768px`) / **Unified** toggle (auto-defaults to Unified on `< 520px` narrow panes so lines remain readable).
   - Render **"Load next chunk"** pagination button whenever `diffPage.has_more === true` (`offset = diffPage.next_offset`), appending parsed lines seamlessly.
   - Display explicit banner on `truncated_binary: true` or empty diff (`No uncommitted or branch changes against <base_commit>`).
4. **Shared Docked `InspectorDrawer.tsx`:**
   - Responsive container: docked right rail (`380px–440px`) on `>= 1024px`; slide-over bottom sheet on `< 1024px` (`360–520px`). Closes on `Esc` or `×` button.
   - Four compact tabs inside drawer (preserved while switching targets): **`Overview`**, **`Diff`**, **`Checks`**, **`Log (#seq)`**.
   - Header displays target badge (`task` / `agent` / `event` / `gate`), isolation badge (`branch · shortPath`), dirty counts (`+A / ~M / -D`), and a prominent amber **`out_of_lease`** banner listing exact violating paths whenever `out_of_lease.length > 0`.
   - **`Checks` tab:** exact verification command, `exit_code` pill (`0` green / non-zero red / `pending` muted), `verifier_verdict`, `last_checked_at`, and escaped `verify.log` tail (lazy-fetched via `GET /api/v1/file` or `diffPage.verify_log_tail`, capped to last 16 KiB with "Load full log" paging).
   - **`Log (#seq)` tab:** event stream filtered to the inspected task/agent, clickable `#seq` citation pills, hard provenance indicator (`system` vs `agent` + `unverified`/`uncited` badges).
   - **Auto-Paging `#seq` Jump:** When `target.highlightSeq` (or a clicked `#seq` pill) is `< minSeq` and `hasMoreEvents === true`, invoke `onEnsureSeqLoaded(seq)`, display subtle inline loading indicator (`Fetching earlier events to reach #12...`), scroll the referenced `#seq` row into view (`scrollIntoView({ block: 'center', behavior: reducedMotion ? 'auto' : 'smooth' })`), and pulse a crisp border highlight for `2.5 s`.
   - Expose `actionBarSlot` at the drawer footer (shows a calm read-only status note in Phase 2: `"Read-only Studio (Phase 2) — steering controls arrive in Phase 3"`; Phase 3 mounts `SteeringBar.tsx` + `"Open in tmux"` directly into this slot).

#### 4. Data Contracts & Edge Cases
- **XSS Safety Invariant:** Source diffs, `verify.log`, tool arguments, and agent messages MUST render strictly as escaped React text nodes (zero `dangerouslySetInnerHTML`, zero `innerHTML`).
- **Lazy-Paging Budget:** Initial `diff` page fetches `<= 131072` bytes (128 KiB); subsequent pages append via `offset = next_offset`. Ensures smooth UX and Phase 4 MCP App `1 MiB` compliance automatically.
- **Edge Cases:**
  - Task with `worktree_path: null` (`inherit` or `pending` wave 2 task): hide diff loader spinner, display calm note `No worktree assigned yet`.
  - `#seq` jump targeting a nonexistent/skipped sequence number (e.g., `#9999` or filtered out): exhaust auto-paging up to limit, then show inline toast `Event #9999 not found in run log`.
  - Malformed unified diff chunk header or file rename (`rename from / rename to`): degrade gracefully to raw escaped lines instead of throwing inside `parseUnifiedDiffToSideBySide`.
  - Narrow `360px` screen: Kanban columns scroll horizontally with CSS `scroll-snap-type: x mandatory`, keeping cards readable (`min-width: 280px`).

#### 5. Acceptance Criteria & Verification Tests
- **Objective Pass/Fail Criteria:**
  1. All 5 primary columns (`Queued`, `Running`, `Verifying`, `Ready to Merge`, `Done`) plus collapsible `Failed / Blocked` classify every `TaskStatus` enum value unambiguously.
  2. Expanding a card diff or opening `InspectorDrawer` loads paged diffs lazily (`0` diff requests fired on initial page load).
  3. Diffs containing `<script>alert(1)</script>` or `<img src=x onerror=alert(1)>` render literally as text with zero script execution.
  4. `out_of_lease` banner renders visibly in both Kanban card badge and `InspectorDrawer` header whenever out-of-lease files exist.
  5. Clicking `#12` when only events `50..250` are mounted automatically triggers `GET /api/v1/events?beforeSeq=...`, loads `#12`, switches to/scrolls the log row, and highlights it.
  6. `Checks` tab displays exact verification command, `exit_code`, and escaped `verify.log` tail.
- **Verification Commands & Checks:**
  ```bash
  npm --prefix ui run typecheck
  npm --prefix ui run build
  ```
  - Unit/smoke tests: verify `classifyTaskColumn()` across all 13 `TaskStatus` states, verify `parseUnifiedDiffToSideBySide()` handles multi-file diffs, additions-only, deletions-only, renames, and HTML-like source lines without errors; manual browser check with a 500 KB diff fixture verifying paged loading, `out_of_lease` banner, and `#12` auto-paging across 300 events.

---

### Feature `P2-F06`: View 4 — Graph (DAG/Hive/Mentions), Session Replay & GIF89a Export

#### 1. Header & Metadata
- **Feature ID:** `P2-F06`
- **Title:** View 4 — Graph (DAG/Hive/Mentions), Session Replay & GIF89a Export
- **Goal:** Build the `4` Graph & Replay view featuring **three switchable graph modes** — **(a) DAG Waves**, **(b) Axial-Spiral Hive Honeycomb** with progress arcs and animated message beams, and **(c) Directed SVG Mentions** with "Hide inactive" and `@all` dashed toggle — paired with the **Session Replay** scrubber (`start / back / play-pause / forward`, even vs real-time pacing, `0.5×–8×` speed, Live pill, Replay Safety banner) driving **all 4 views**, and a zero-dependency **GIF89a encoder** (`ui/src/lib/gif.ts`) exporting playable animated GIFs from **BOTH** **Graph** and **Living Pixel-Workspace**.
- **Traceability:** [ADR-003](../docs/06-decisions-adr.md#adr-003-unified-4-view-swarmz-live-studio), [ADR-008](../docs/06-decisions-adr.md#adr-008-nodejs-20-esm-core--react--typescript--vite-studio), [ADR-009](../docs/06-decisions-adr.md#adr-009-v1-full-extended-scope); `docs/04-swarmz-architecture.md` §3.2, §6.2; `docs/05-implementation-roadmap.md` Phase 2; `docs/02-interactive-ui-research.md` Part A.1 (`hive.js`, `gif.js`, replay controls) & Part D.5.
- **Dependencies:** `P2-F02` (shell, `StudioViewProps`, `setReplayCursor` & `deriveStateAtSeq`), `P1-F03` (DAG wave metadata & `depends_on` edges), `P2-F04` (`FrameCaptureHandle` interface for Living Pixel-Workspace GIF export).
- **Parallelizable With:** Wave 2 views if consuming `FrameCaptureHandle` interface mock; finalized after `P2-F04` lands.

#### 2. Exact File Ownership & Module Interfaces
- **Create:** `ui/src/lib/gif.ts` *(zero external dependencies)*
  - `export interface GifFrame { width: number; height: number; rgba: Uint8ClampedArray; delayCs: number; }` (`delayCs` in centiseconds, `>= 2`)
  - `export interface GifEncodeOptions { width: number; height: number; loop?: number; maxColors?: number; }` (`loop = 0` infinite, `maxColors <= 255`)
  - `export function encodeGif89a(frames: GifFrame[], options: GifEncodeOptions): Uint8Array`
    - Exact-palette fast path when unique RGB colors `<= 255`
    - 5-bit median-cut color quantization when unique RGB colors `> 255`
    - Variable-width LZW compression (`minCodeSize` 2..8, clear code / EOI handling)
    - Delta sub-frame cropping (`left, top, width, height` bounding box of changed pixels) using **disposal method 1** ("do not dispose") for compact file sizes
  - `export function triggerGifDownload(bytes: Uint8Array, filename: string, onFallbackPreview?: (dataUrl: string, filename: string) => void): void` (uses Blob `<a download>`, falling back cleanly to preview modal if `allow-downloads` is restricted in embedded iframes)
- **Create:** `ui/src/views/ReplayControls.tsx`
  - `export type ReplayPacing = 'even' | 'realtime'`
  - `export type ReplaySpeed = 0.5 | 1 | 2 | 4 | 8`
  - `export interface ReplayControlsProps { minSeq: number; maxSeq: number; events: SwarmEvent[]; cursorSeq: number | null; isPlaying: boolean; speed: ReplaySpeed; pacing: ReplayPacing; onScrub: (seq: number | null) => void; onTogglePlay: () => void; onSetSpeed: (speed: ReplaySpeed) => void; onSetPacing: (pacing: ReplayPacing) => void; exportSource: 'graph' | 'workspace'; onExportSourceChange: (src: 'graph' | 'workspace') => void; onExportGif: () => Promise<void>; exportingProgress: { active: boolean; current: number; total: number } | null; }`
  - `export function ReplayBanner(props: { cursorSeq: number; onReturnToLive: () => void }): JSX.Element` (shared top banner shown across **all 4 views** whenever `cursorSeq !== null`: `"Viewing #<seq> (paused) — Return to Live"`)
  - `export function ReplayControls(props: ReplayControlsProps): JSX.Element`
- **Create:** `ui/src/views/GraphView.tsx`
  - `export type GraphMode = 'dag' | 'hive' | 'mentions'`
  - `export function computeAxialSpiralCoords(count: number): Array<{ q: number; r: number }>` (center `(0, 0)` for Coordinator, expanding axial-spiral rings for workers)
  - `export function computeMentionEdges(events: SwarmEvent[], opts: { hideInactive: boolean; expandAll: boolean; knownAgents: string[] }): { nodes: MentionNode[]; edges: MentionEdge[] }`
  - `export function GraphView(props: StudioViewProps & { graphCaptureRef?: React.MutableRefObject<FrameCaptureHandle | null> }): JSX.Element`

#### 3. Implementation Tasks (Ordered Checklist)
1. **Zero-Dependency GIF89a Encoder (`ui/src/lib/gif.ts`):**
   - Write strict `GIF89a` header + Logical Screen Descriptor + Netscape 2.0 application looping extension (`NETSCAPE2.0`).
   - Implement exact-palette builder (`<= 255` unique opaque RGB colors packed into `uint32` map) + 5-bit median-cut quantizer (`r>>3, g>>3, b>>3` histogram splitting along widest channel range) for larger palettes.
   - Implement delta sub-frame bounding-box cropper comparing consecutive frames; emit Graphic Control Extension with **disposal method 1** (`0x04`) and `delayCs`; encode transparent index for unchanged pixels or tight cropped rect.
   - Implement variable-width LZW encoder with sub-block framing (`<= 255` bytes per sub-block, `0x00` terminator) and trailer byte `0x3B`.
   - Implement `triggerGifDownload()` with Blob URL revoke cleanup and modal preview fallback (reused in Phase 4 sandboxed MCP iframes where `allow-downloads` may be absent).
2. **Mode (a) — DAG Waves:**
   - Group `activeTasks` into horizontal columns by `task.wave` (`W1`, `W2`, …).
   - Draw SVG Bézier edges for `depends_on` relationships; highlight critical/blocked paths (`blocked_upstream` dashed amber/red).
   - Detect & render subtle amber overlap indicator if two tasks in the same wave declare overlapping `leases` under `isolation.mode === 'inherit'`.
   - Clicking any task node opens `InspectorDrawer` (`{ kind: 'task', id: task.id }`); clicking `#seq` jumps to event.
3. **Mode (b) — Axial-Spiral Hive Honeycomb (Canvas 2D):**
   - Place Coordinator at axial `(0, 0)` and remaining agents along `computeAxialSpiralCoords()`.
   - Scale smoothly across `full` / `mid` / `tiny` cell radii with pan (pointer drag) and zoom (`Ctrl/Cmd + wheel` + `+`/`-`/`Fit` buttons).
   - Render hex border **progress arcs** driven by task step/completion ratio, dashed waiting arrows with arrowheads (`waiting_on`), and **animated message-beam dot** traveling from sender hex to recipient hex whenever a `board_post` event lands (or at active replay `#seq`).
   - Expose deterministic `renderAtSeq(seq, targetCtx)` capture handle for GIF89a export directly from the Hive canvas!
4. **Mode (c) — Directed SVG Mentions Graph:**
   - Parse `data.mentions` on `board_post` events; aggregate directed pair weights `(actor → target, count)`.
   - Provide two toggle checkboxes: **`Hide inactive`** (hides agents with 0 inbound/outbound mentions in current window) and **`Expand @all`** (switches `@all` from badge count into dashed broadcast edges to every active agent).
   - Clicking an edge or node filters/opens `InspectorDrawer` showing the corresponding `#seq` posts.
5. **Session Replay Controls (`ReplayControls.tsx`):**
   - Controls: `|<` (start / `minSeq`), `<` (step back 1 event), `Play / Pause` (`Space` shortcut), `>` (step forward 1 event), range scrubber (`minSeq..maxSeq`), **Live pill** (solid green when `cursorSeq === null`; clickable `"Return to Live"` when paused), pacing selector (`Even` vs `Real-time`), speed selector (`0.5×`, `1×`, `2×`, `4×`, `8×`).
   - **`Real-time` pacing:** computes inter-event delta `(next.ts - curr.ts) / speed`, capped at `2000 ms` max gap so long silent stretches don't stall playback.
   - **`Even` pacing:** fixed interval `600 ms / speed`.
   - When `cursorSeq !== null`, render **`ReplayBanner`** at the top of the Studio shell across **all 4 views**, clearly marking the UI paused at `#<seq>` and reminding users they are viewing history (prepares the exact hook Phase 3 uses for Replay Safety Lock).
6. **Unified Dual-Source GIF89a Export:**
   - Dropdown/toggle beside **"Export GIF"**: **`Graph (Hive/DAG)`** | **`Living Pixel-Workspace`**.
   - Sampling pipeline: step through up to `60` evenly spaced keyframes across `[minSeq..maxSeq]` (keeping encoding fast `< 2 s` and output `< 3 MiB`), call the selected source's `FrameCaptureHandle.renderAtSeq(seq, offscreenCtx)` (for SVG DAG/Mentions, serialize cleanly onto canvas via `XMLSerializer` + `Image` data URI or route directly to Hive canvas; explicitly default Graph export to the Hive canvas when in `hive` mode and rasterize DAG/Mentions SVG cleanly when in `dag`/`mentions` mode), read `getImageData()`, feed into `encodeGif89a()`, update progress indicator (`Exporting 14/60…`), and trigger download (or modal fallback preview).

#### 4. Data Contracts & Edge Cases
- **GIF89a Binary Invariants:**
  - First 6 bytes MUST equal ASCII `GIF89a` (`[0x47, 0x49, 0x46, 0x38, 0x39, 0x61]`).
  - Final byte MUST equal trailer `0x3B`.
  - LZW code size `<= 8`, zero sub-block length `> 255`.
- **Replay State Determinism:** Scrubbing to `#40` then scrubbing forward to `#80` then back to `#40` MUST produce byte-identical derived task/agent/station states. Returning to Live (`cursorSeq = null`) immediately shows any SSE events that continued arriving silently in the background while paused!
- **Edge Cases:**
  - Run with `0` or `1` events: disable Play/scrubber gracefully; GIF export button disabled with tooltip `"Need >= 2 events to export GIF"`.
  - Live SSE event arrives while user is paused at `#40`: buffer event in store normally (`maxSeq` increases) **without** moving `cursorSeq` away from `#40`.
  - `prefers-reduced-motion: reduce`: Hive message beams render static directed line indicators instead of moving dots; GIF export remains fully functional on explicit user click.
  - Large run (`> 5000` events): GIF export samples max `60` keyframes to stay responsive; DAG/Mentions render smoothly with `useMemo` keyed to `(events.length, cursorSeq, opts)`.
  - Frame capture when user exports `Living Pixel-Workspace` while currently viewing `Graph`: mount a tiny offscreen headless capture renderer (or call exported pure `renderLivingWorkspaceFrame(canvas, state, scheme)` helper from `LivingWorkspace.tsx`) so export succeeds regardless of active tab!

#### 5. Acceptance Criteria & Verification Tests
- **Objective Pass/Fail Criteria:**
  1. All 3 graph modes (`DAG Waves`, `Hive Honeycomb`, `Mentions SVG`) switch cleanly with zero network fetches.
  2. `@all` toggle expands broadcast edges as dashed lines without duplicating non-broadcast edge counts.
  3. Scrubbing to `#40` displays the persistent `ReplayBanner` across **all 4 views**, reconstructs exact task/agent/station state at `#40`, buffers incoming live events without jumping cursor, and restores live state on clicking **`Live`**.
  4. Playback runs cleanly at `0.5×`, `1×`, `2×`, `4×`, and `8×` in both `even` and `realtime` pacing modes.
  5. `encodeGif89a()` emits a valid playable `GIF89a` binary (starts with `GIF89a`, ends with `0x3B`, opens cleanly in browsers and image viewers) with zero external packages.
  6. GIF export works cleanly for **both** `Graph` and `Living Pixel-Workspace` sources, including fallback preview modal when download attribute is blocked.
- **Verification Commands & Checks:**
  ```bash
  npm --prefix ui run typecheck
  npm --prefix ui run build
  ```
  - Unit check for `gif.ts` (runnable via Node ESM after stripping types or pure `.mjs` test harness / built artifact check): assert magic bytes `GIF89a`, trailer `0x3B`, exact-palette path (`<= 255` colors), median-cut path (`> 255` colors e.g. 1024-color gradient), and delta-crop path across 2 identical frames + 1 shifted frame.
  - Manual verification: scrub replay on a 300-event run, play at `4×`, export GIF from **Graph (Hive)** and from **Living Pixel-Workspace**, open both downloaded `.gif` files in browser to verify animated transitions and legible colors.

---

## 5. Cross-Feature Verification Matrix & End-to-End Smoke Test

| Check | Exact Command / Procedure | Pass Criterion |
| :--- | :--- | :--- |
| **Daemon unit & security tests** | `node --test tests/daemon-api.test.mjs` | All 13 cases pass; `0` failures; `403` on traversal/symlink/Host mismatch; `405` on non-GET; `< 250 ms` SSE push |
| **Phase 1 regression check** | `node --test tests/state-store.test.mjs tests/dag-and-leases.test.mjs tests/cli-drivers.test.mjs` | Phase 1 suite stays green after adding `serve` to `scripts/swarmz.mjs` |
| **Studio TypeScript strict check** | `npm --prefix ui run typecheck` | Exit code `0`, zero type errors |
| **Studio web production build** | `npm --prefix ui run build` | Exit code `0`, `ui/dist/web/index.html` generated, zero broken imports |
| **Zero root runtime deps** | Check `package.json` `dependencies` | Empty / absent (daemon remains zero-dependency Node.js `>= 20` ESM) |
| **End-to-end 300-event replay** | Launch `node scripts/swarmz.mjs serve --port 0 --open` against a scratch repo; run a synthetic replayer appending 300 mixed events (all 4 CLI drivers, `usage_snapshot` w/ `cache_read_tokens`, `diff_updated` w/ `out_of_lease`, unverified `board_post`, `verification_result`, `stall_alert`, `hitl_requested`) | All 4 views (`1`–`4`) update within `< 250 ms` with zero idle polling; `#12` citation jump auto-pages older history; Replay `#40` → Live works; both Graph & Living GIF exports animate properly |
| **Narrator sandbox & XSS test** | Load synthetic `view.html` with `<script>fetch('http://127.0.0.1/api/v1/snapshot')</script>` and diff containing `<img src=x onerror=alert(1)>` | CSP blocks outbound fetch; opaque origin blocks parent access; diff renders literally as escaped text |
| **Responsive & theme matrix** | Test light & dark themes, `360px` width & `1440px` width, and `prefers-reduced-motion: reduce` | Zero horizontal overflow (`scrollWidth <= innerWidth`), shimmer/station animations disabled under reduced motion, crisp DPR-2 pixel sprites |
| **Daemon restart resilience** | Stop and restart `swarmz serve` mid-stream while Studio tab stays open | Pill cycles `Live → Reconnecting → Live`; `Last-Event-ID` resumes cleanly with zero duplicate events |
