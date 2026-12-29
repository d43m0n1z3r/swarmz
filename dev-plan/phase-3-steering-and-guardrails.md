# Phase 3 Development Plan — Bidirectional Steering, Opt-In LAN Read-Only Mode & Reliability Guardrails

> **Phase Goal:** Upgrade **Swarmz Live Studio** from a read-only observer into an **authenticated, audited steering console** (with an `"Open in tmux"` terminal escape hatch and zero embedded PTY input), add **opt-in `--remote-readonly` LAN viewer mode** protected by router-level `403` write blocking, and wire deterministic reliability guardrails (stall/deadlock/orphan recovery, `cache_read_tokens`-inclusive budget circuit breakers, bounded `ralph` repair loops, lifecycle hooks, and `scripts/doctor.mjs` self-tests).
> **Status:** Engineering-Ready Build Plan (aligned with locked ADRs `ADR-001`–`ADR-010`)
> **Source Specs:** [`docs/04-swarmz-architecture.md`](../docs/04-swarmz-architecture.md) · [`docs/05-implementation-roadmap.md`](../docs/05-implementation-roadmap.md) · [`docs/06-decisions-adr.md`](../docs/06-decisions-adr.md) · [`docs/03-gap-analysis-and-strategy.md`](../docs/03-gap-analysis-and-strategy.md)
> **Entry Prerequisites:** Phase 1 (`P1-F01`–`P1-F06`) and Phase 2 (`P2-F01`–`P2-F06`) complete with all unit, daemon read-route, and `ui` build checks passing. Node.js `>= 20` (ESM, zero core runtime dependencies).

---

## 1. Phase 3 Feature Scope

Phase 3 delivers exactly **6 features** (`P3-F01`–`P3-F06`):

| Feature ID | Title | Primary Files | ADRs & Risk Mitigations |
| :--- | :--- | :--- | :--- |
| **`P3-F01`** | Authentication, CSRF Protection & Idempotent Control Queue API | `daemon/auth.mjs`, `daemon/server.mjs`, `tests/daemon-api.test.mjs` | `ADR-004`, `ADR-008`, `ADR-010`, Risk `R2`, `R8` |
| **`P3-F02`** | Opt-In `--remote-readonly` LAN Viewer Mode | `daemon/server.mjs`, `scripts/swarmz.mjs`, `tests/daemon-api.test.mjs` | `ADR-009`, `ADR-010`, Risk `R11` |
| **`P3-F03`** | Trusted Steering Bar, Replay Safety Lock & `"Open in tmux"` Escape Hatch | `ui/src/views/SteeringBar.tsx`, `ui/src/views/InspectorDrawer.tsx`, `ui/src/transport/sse-client.ts`, `ui/src/main.tsx` | `ADR-003`, `ADR-004`, `ADR-005`, `ADR-010`, Risk `R8`, `R9` |
| **`P3-F04`** | Deterministic Stall, Deadlock & Orphan Recovery Monitor | `scripts/lib/guardrails.mjs` (stall engine) | `ADR-002`, `ADR-004`, Risk `R6` |
| **`P3-F05`** | Continuous Budget Circuit Breaker (`cache_read_tokens`), Role Routing & Bounded Repair Loop | `scripts/lib/guardrails.mjs` (budget & repair engines), `tests/guardrails.test.mjs` | `ADR-006`, `ADR-007`, Risk `R4` |
| **`P3-F06`** | Lifecycle Hooks & `scripts/doctor.mjs` Self-Test | `hooks.json`, `scripts/hooks/*.mjs`, `scripts/doctor.mjs`, `scripts/swarmz.mjs` (`doctor`), `tests/doctor.test.mjs` | `ADR-005`, `ADR-006`, Risk `R1`, `R7`, `R9` |

---

## 2. Internal Dependency Graph

```mermaid
flowchart LR
  subgraph P1P2["Upstream Prerequisites (Phases 1 & 2)"]
    P1F01["P1-F01\nRepo & SKILL.md"]
    P1F02["P1-F02\nstate-store.mjs"]
    P1F03["P1-F03\ndag.mjs"]
    P1F04["P1-F04\nleases.mjs & worktree.mjs"]
    P1F05["P1-F05\ncli-worktree & 4 drivers"]
    P1F06["P1-F06\nswarmz CLI"]
    P2F01["P2-F01\nRead-Only Daemon"]
    P2F02["P2-F02\nStudio Shell & SSE"]
    P2F05["P2-F05\nInspectorDrawer"]
    P2F06["P2-F06\nReplayControls"]
  end

  subgraph P3["Phase 3 Features"]
    F01["P3-F01\nAuth, CSRF & Control API"]
    F02["P3-F02\n--remote-readonly Mode"]
    F03["P3-F03\nSteeringBar, Replay Lock\n& Open in tmux"]
    F04["P3-F04\nStall, Deadlock &\nOrphan Monitor"]
    F05["P3-F05\nBudget Breaker, Routing\n& Bounded Repair"]
    F06["P3-F06\nHooks & doctor.mjs"]
  end

  P1F02 --> F01
  P2F01 --> F01
  F01 --> F02
  P1F06 --> F02

  F01 --> F03
  F02 --> F03
  P2F02 --> F03
  P2F05 --> F03
  P2F06 --> F03

  P1F02 --> F04
  P1F03 --> F04
  P1F05 --> F04
  F04 --> F05

  P1F01 --> F06
  P1F02 --> F06
  P1F04 --> F06
```

---

## 3. Parallel Sprint Wave Execution Order

Waves are structured so **no two concurrent features edit the same file**:

| Wave | Features (Run in Parallel) | File-Isolation Guarantee | Exit Gate |
| :--- | :--- | :--- | :--- |
| **Wave 1** | `P3-F01` · `P3-F04` · `P3-F06` | `P3-F01` owns `daemon/{auth,server}.mjs` + `tests/daemon-api.test.mjs`; `P3-F04` creates `scripts/lib/guardrails.mjs`; `P3-F06` owns `hooks.json`, `scripts/hooks/*`, `scripts/doctor.mjs`, `scripts/swarmz.mjs` (`doctor` forwarder), `tests/doctor.test.mjs`. Zero overlap. | Auth unit checks pass; stall engine exports verified; `node scripts/doctor.mjs` exits `0`. |
| **Wave 2** | `P3-F02` · `P3-F05` | `P3-F02` edits `daemon/server.mjs`, `scripts/swarmz.mjs` (`serve` flags), and `tests/daemon-api.test.mjs` after `P3-F01` finishes; `P3-F05` extends `scripts/lib/guardrails.mjs` and creates `tests/guardrails.test.mjs` after `P3-F04` finishes. Zero overlap. | ADR-010 `403` tests pass; `tests/guardrails.test.mjs` passes (both stall and budget/repair suites). |
| **Wave 3** | `P3-F03` | Exclusively owns `ui/src/views/SteeringBar.tsx`, `ui/src/views/InspectorDrawer.tsx`, `ui/src/transport/sse-client.ts`, and `ui/src/main.tsx`. Wires live against `P3-F01`/`P3-F02` daemon contracts and `P3-F04`/`P3-F05` gate/orphan states. | `npm --prefix ui run build` passes with zero TS/Vite errors; live Replay Lock & Read-Only Remote UI verified. |
| **Wave 4** | Verification Gate | Integration run across all Phase 3 test suites + manual adversarial checks (cross-origin `POST`, `--remote-readonly` write block, double-click idempotency, failing-test repair exhaustion, simulated dead PID orphan). | `node --test tests/guardrails.test.mjs tests/daemon-api.test.mjs tests/doctor.test.mjs && npm --prefix ui run build && node scripts/doctor.mjs` exits `0`. |

---

## 4. Feature Specifications

### `P3-F01`: Authentication, CSRF Protection & Idempotent Control Queue API

#### 1. Header & Metadata
- **Feature ID:** `P3-F01`
- **Title:** Authentication, CSRF Protection & Idempotent Control Queue API
- **Goal:** Harden `daemon/server.mjs` with a 256-bit CSPRNG session token, constant-time Bearer verification, strict `Host`/`Origin` DNS-rebinding and CSRF checks, idempotent CAS-checked `POST /api/v1/control`, persistent `GET|PUT /api/v1/ui-state`, and an optional read-only RFC 6455 `/ws` raw CLI log stream (zero external npm dependencies).
- **Traceability:** `ADR-004`, `ADR-008`, `ADR-010`; `docs/04-swarmz-architecture.md` Sections 4.1, 4.4 (`control.jsonl`), 6.1, 6.5; `docs/05-implementation-roadmap.md` Phase 3; `docs/03-gap-analysis-and-strategy.md` Gap #1, #9, Failure Mode #9.
- **Dependencies:** `P1-F02` (`scripts/lib/state-store.mjs` for `writer.lock`, atomic writes, `expected_revision` CAS, `idempotency_key` ledger, `appendEvent`), `P2-F01` (`daemon/server.mjs` base HTTP server and read routes).
- **Parallelizable With:** `P3-F04`, `P3-F06`.

#### 2. Exact File Ownership & Module Interfaces
- **Create:** `daemon/auth.mjs`
  - `export const TOKEN_FILENAME = 'daemon.token'`
  - `export function generateSessionToken(): string` — returns 64-char lowercase hex string from `crypto.randomBytes(32)`.
  - `export function ensureTokenFile(swarmzDir: string, options?: { rotate?: boolean }): Promise<{ token: string, tokenPath: string, created: boolean }>` — creates `.swarmz/daemon.token` atomically with mode `0o600` (enforces `chmod 0o600` if existing file has looser permissions; warns if running on a filesystem that ignores POSIX mode bits).
  - `export function constantTimeTokenEqual(candidate: string, expected: string): boolean` — UTF-8 buffers compared via `crypto.timingSafeEqual` after equal-length check.
  - `export function extractBearerToken(req: http.IncomingMessage, options?: { allowWsSubprotocol?: boolean }): string | null` — parses `Authorization: Bearer <token>`; when `allowWsSubprotocol: true` (for `/ws` upgrade only), also accepts `Sec-WebSocket-Protocol: swarmz.bearer.<token>` so browser `WebSocket` clients never leak tokens in query strings or logs.
  - `export function validateHostHeader(hostHeader: string | undefined, allowedHosts: Set<string>): { ok: boolean, reason?: string }` — exact match (case-insensitive hostname, exact port match when non-default). Rejects missing `Host`, trailing dots, IPv6 bracket mismatches, or unexpected DNS names.
  - `export function validateOriginHeader(originHeader: string | undefined, allowedOrigins: Set<string>, options?: { requireOrigin: boolean }): { ok: boolean, reason?: string }` — exact scheme+host+port match against loopback allowlist (e.g. `http://127.0.0.1:<port>`, `http://localhost:<port>`). Mutating routes (`POST`/`PUT`) reject mismatched `Origin` with `403`. When `Origin` is absent: allow only for non-browser CLI callers presenting a valid Bearer token (`requireOrigin: false` on token-authed API requests). Reject `Origin: null` with `403` to block sandboxed iframe CSRF.
  - `export function authorizeRequest(req: http.IncomingMessage, ctx: { token: string, allowedHosts: Set<string>, allowedOrigins: Set<string>, requireAuth: boolean, requireOrigin?: boolean, allowWsSubprotocol?: boolean }): { ok: true } | { ok: false, status: 401 | 403, code: string, message: string }`
- **Edit:** `daemon/server.mjs`
  - **New/updated HTTP routes:**
    - `POST /api/v1/control` — body: `{ action, target?, payload?, expected_revision?, idempotency_key, source?, actor? }`. Returns:
      - `202 Accepted` `{ ok: true, cmd_id, deduplicated: false, revision, event_seq }`
      - `200 OK` `{ ok: true, cmd_id, deduplicated: true, revision, event_seq }` on duplicate `idempotency_key`
      - `409 Conflict` `{ ok: false, code: 'revision_conflict', expected_revision, current_revision, message }` when `expected_revision` mismatches current `tasks.json.revision`
      - `400 Bad Request` for invalid schema / disallowed `action` / missing `idempotency_key` / body > 64 KB
      - `401 Unauthorized` for missing/invalid Bearer token
      - `403 Forbidden` for invalid `Host`, mismatched `Origin`, or `Origin: null`
    - `GET /api/v1/ui-state` — returns `{ schema_version: '1.0', revision, updated_at, active_view, filters, inspector, drafts, replay_prefs }` from `.swarmz/ui-state.json` (defaults if file does not yet exist). Requires valid `Host`; requires Bearer token when `requireAuth` is enabled (always in `--remote-readonly`, optional or enforced on loopback per `authMode`).
    - `PUT /api/v1/ui-state` — validates Bearer + `Host` + `Origin`, rejects payloads > 64 KB, merges/replaces validated UI state fields, writes atomically via `state-store.mjs` under `writer.lock`, returns `200 OK` `{ ok: true, revision, updated_at }`.
    - `GET /ws` (RFC 6455 HTTP `Upgrade: websocket`, optional raw CLI stdout/log tailer) — authenticates via `authorizeRequest(..., { requireAuth: true, allowWsSubprotocol: true })`, completes SHA-1 `Sec-WebSocket-Accept` handshake, streams read-only JSON frames `{ type: 'cli_log', task_id, agent, stream: 'stdout' | 'stderr', line, ts }` (or ping every `25s`). **Strictly outbound log stream:** never writes inbound frames to any subprocess `stdin` (`ADR-004`). Closes connection with code `1008` (Policy Violation) if a client sends unexpected application text/binary frames.
  - **HTML launch token injection:** Print launch URL with `#token=<hex>` fragment (fragment never sent to HTTP servers or `Referer` headers) in stdout on startup. Static `GET /` serves `ui/dist/web/index.html` with `Cache-Control: no-store` and strict headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`).
  - **Daemon discovery metadata (`.swarmz/daemon.json`):** On listening startup, atomically write `.swarmz/daemon.json` (`{ "url": "http://<host>:<port>", "pid": process.pid, "started_at": "<ISO-8601>" }`, temp + `chmod(0o600)` + rename) and unlink it on graceful shutdown (`close()` / `SIGINT` / `SIGTERM`) so Phase 4 `daemon/mcp-bridge.mjs` (`P4-F02`) discovers the live daemon cleanly.
  - **Exported helper:** `export function createStudioServer(options)` extended with `{ token?, rotateToken?, enableWs?, maxWsClients? }` and returns `{ server, port, host, token, tokenPath, allowedHosts, allowedOrigins, readOnlyRemote, close }` (aligns directly with `P2-F01` factory name).
- **Extend:** `tests/daemon-api.test.mjs`

#### 3. Implementation Tasks (Ordered Checklist)
1. Implement `daemon/auth.mjs` using exclusively Node built-in modules (`node:crypto`, `node:fs/promises`, `node:path`).
2. Add atomic token file creation in `ensureTokenFile()` using temp file + `chmod(0o600)` + `rename()`; verify existing token is reused across daemon restarts unless `rotate: true` is passed, and tighten mode to `0o600` if widened.
3. Build `allowedHosts` and `allowedOrigins` sets automatically from the bound address and actual listening port (critical when `--port 0` assigns an ephemeral port): include `127.0.0.1:<port>` and `localhost:<port>` for loopback binds.
4. Implement strict JSON body reader `readJsonBody(req, { maxBytes: 65536 })` rejecting non-`application/json` content types with `415 Unsupported Media Type` and oversized bodies with `413 Payload Too Large` (destroying socket gracefully without crashing server).
5. Define strict schema validator for `POST /api/v1/control`:
   - `ALLOWED_ACTIONS = ['pause', 'resume', 'steer', 'approve', 'reject', 'redirect', 'raise_budget', 'kill', 'retry_from_checkpoint', 'requeue_orphan']`
   - Require non-empty string `idempotency_key` matching `/^[A-Za-z0-9._:-]{4,128}$/`.
   - Require `expected_revision` (when provided) to be a non-negative safe integer.
   - Default `source` to `'studio_web'` (allow `'studio_mcp'`, `'cli'`), `actor` to `'human'`.
   - For `steer`, default `payload.timing` to `'next_turn'` and validate non-empty `payload.instruction` (`<= 4000` chars).
   - For `raise_budget`, validate finite positive numbers for `max_total_tokens` / `max_cost_usd` / `max_wall_seconds`.
6. Wire `POST /api/v1/control` through `state-store.mjs` under `writer.lock`:
   - Check `idempotency_key` against existing entries in `.swarmz/control.jsonl` (or in-memory index rebuilt from `control.jsonl` on startup and synced under lock) **before** mutating. On match, return `200 OK` `{ ok: true, cmd_id, deduplicated: true, revision, event_seq }`.
   - Check `expected_revision` against current `tasks.json.revision` (or `manifest.json.revision` for run-wide actions like `raise_budget`/`pause`/`resume`). On mismatch, append a `conflict` record only to `events.jsonl` (`control_applied` with `result: 'conflict'`) — **do not** queue into `control.jsonl` — and return `409 Conflict` with `current_revision`.
   - On success, append the command line (`O_APPEND` + trailing `\n`) to `.swarmz/control.jsonl`, emit `control_applied` (`result: 'accepted'`) with monotonic `seq` to `.swarmz/events.jsonl`, and return `202 Accepted`.
7. Implement `GET /api/v1/ui-state` and `PUT /api/v1/ui-state` backed by `.swarmz/ui-state.json` (atomic temp + `fsync` + rename under `writer.lock`). Validate keys strictly (`active_view`, `filters`, `inspector`, `drafts`, `replay_prefs`) and cap total payload at `64 KB`.
8. Implement optional RFC 6455 `/ws` upgrade handler using `node:crypto` (`createHash('sha1')`) and bounded client list (`maxWsClients = 16`, backpressure check on `socket.writableLength > 1_048_576`). Enforce `authorizeRequest` before writing `HTTP/1.1 101 Switching Protocols`. Tail `.swarmz/artifacts/*/cli.log` (or subscribed agent stream buffers) read-only; handle `ping`/`pong`/`close` frames cleanly and close with `1008` on inbound data frames.
9. Ensure every mutating error path emits **zero** partial writes to `control.jsonl`, `events.jsonl`, or `ui-state.json`.
10. Add security, CSRF, idempotency, conflict, `ui-state`, and `/ws` test cases to `tests/daemon-api.test.mjs`.

#### 4. Data Contracts & Edge Cases
- **`.swarmz/control.jsonl` record schema (canonical, matches `docs/04-swarmz-architecture.md` Section 4.4):**
  ```json
  {"cmd_id":"cmd_01","ts":"2026-12-30T01:08:05Z","source":"studio_web","actor":"human","action":"steer","target":{"agent":"worker-session","task_id":"t2-session-guard"},"payload":{"instruction":"Use the explicit clockToleranceSec option added in #19","timing":"next_turn"},"expected_revision":15,"idempotency_key":"mcp-4b19d0aa"}
  ```
- **`.swarmz/events.jsonl` paired audit event:**
  ```json
  {"seq":22,"ts":"2026-12-30T01:08:05Z","type":"control_applied","actor":"human","task_id":"t2-session-guard","refs":[],"provenance":"system","data":{"cmd_id":"cmd_01","action":"steer","idempotency_key":"mcp-4b19d0aa","expected_revision":15,"result":"accepted"}}
  ```
- **Token file contract:** `.swarmz/daemon.token` contains raw 64-hex token + trailing `\n`, mode `0600`. Never returned by any `GET` API route, never logged to stderr/events.
- **`.swarmz/ui-state.json` schema:**
  ```json
  {
    "schema_version": "1.0",
    "revision": 3,
    "updated_at": "2026-12-30T01:10:00Z",
    "active_view": "stage",
    "filters": { "agent": null, "status": null, "hide_inactive_mentions": false },
    "inspector": { "open": false, "task_id": null, "agent": null, "tab": "diff" },
    "drafts": { "steer_text_by_target": {} },
    "replay_prefs": { "speed": 1, "pacing": "even" }
  }
  ```
- **Edge cases & failure modes:**
  - *Cross-origin DNS-rebinding attack:* Request with `Host: attacker.com:43123` fails `validateHostHeader` with `403` before route handlers run.
  - *Sandboxed iframe CSRF (`Origin: null`):* Narrator `srcdoc` iframe sends `Origin: null`; `validateOriginHeader` rejects `Origin: null` with `403` even if a token were somehow guessed.
  - *Double-click / network retry:* Same `idempotency_key` sent twice (sequentially or concurrently racing on `writer.lock`) produces exactly **one** line in `control.jsonl` and **one** `control_applied` event; second caller gets `200 OK` with `deduplicated: true`.
  - *Stale UI revision:* Two tabs open at `revision: 14`; Tab A approves (`revision` becomes `15`), Tab B sends `expected_revision: 14` → Tab B receives `409 Conflict` with `current_revision: 15` and `control.jsonl` stays clean.
  - *Crash recovery of idempotency cache:* Daemon restart rebuilds the `idempotency_key -> cmd_id` map from `.swarmz/control.jsonl` (ignoring any torn trailing line with a `parse_warning`).
  - *Timing attack:* Token comparison always uses `crypto.timingSafeEqual` on equal-length Buffers (never `===`).
  - *Token in `/ws` URL query:* Rejected (`401`); `/ws` accepts only `Authorization: Bearer <token>` or `Sec-WebSocket-Protocol: swarmz.bearer.<token>`.

#### 5. Acceptance Criteria & Verification Tests
1. `.swarmz/daemon.token` is created with mode `0600` and length 64 hex chars (256 bits entropy).
2. `POST /api/v1/control` and `PUT /api/v1/ui-state` reject missing/wrong Bearer tokens with `401`, wrong `Host`/`Origin`/`Origin: null` with `403`, and leave `.swarmz/control.jsonl` and `.swarmz/ui-state.json` untouched.
3. Duplicate `idempotency_key` (including 10 concurrent identical `POST`s) yields 1 `202 Accepted` + 9 `200 OK` (`deduplicated: true`) and strictly 1 entry in `control.jsonl`.
4. Stale `expected_revision` returns `409 Conflict` with `current_revision` and writes no command to `control.jsonl`.
5. `PUT /api/v1/ui-state` persists across daemon restart and returns identically from `GET /api/v1/ui-state`.
6. `/ws` upgrade rejects unauthenticated or cross-origin clients (`401`/`403`), streams outbound JSON lines to valid clients, and disconnects clients sending unsolicited text frames (`1008`).
- **Automated tests in `tests/daemon-api.test.mjs`:**
  - `auth: creates daemon.token with 256-bit hex entropy and 0600 permissions`
  - `auth: rejects missing/invalid Bearer token on POST /control and PUT /ui-state (401)`
  - `csrf: rejects mismatched Origin, Origin: null, and spoofed Host header (403)`
  - `control: validates action enum, body size limit (413), and content-type (415)`
  - `control: deduplicates concurrent duplicate idempotency_key submissions`
  - `control: returns 409 Conflict with current_revision on stale expected_revision`
  - `ui-state: round-trips PUT and GET across daemon restart`
  - `ws: rejects unauthorized upgrade, streams log frame, rejects inbound text frame (1008)`
- **Verification command:**
  ```bash
  node --test tests/daemon-api.test.mjs
  ```

---

### `P3-F02`: Opt-In `--remote-readonly` LAN Viewer Mode

#### 1. Header & Metadata
- **Feature ID:** `P3-F02`
- **Title:** Opt-In `--remote-readonly` LAN Viewer Mode
- **Goal:** Provide a strictly opt-in remote/LAN observation mode (`swarmz serve --remote-readonly [--bind <addr>]`) that requires Bearer authentication on every `GET`/SSE/`/ws` route, **hard-blocks all `POST`/`PUT`/`PATCH`/`DELETE` methods at the router level with `403 Forbidden` even when a valid Bearer token is presented**, and advertises `read_only_remote: true` so the UI renders `Read-Only Remote View`.
- **Traceability:** `ADR-009`, `ADR-010`; `docs/04-swarmz-architecture.md` Sections 1, 6.2, 6.5; `docs/05-implementation-roadmap.md` Phase 3 & Risk `R11`.
- **Dependencies:** `P3-F01` (auth/token/Host/Origin middleware & write routes in `daemon/server.mjs`), `P1-F06` (`scripts/swarmz.mjs` CLI command dispatcher).
- **Parallelizable With:** `P3-F05`.

#### 2. Exact File Ownership & Module Interfaces
- **Edit:** `daemon/server.mjs`
  - Extend `createStudioServer(options)` signature with:
    - `remoteReadonly?: boolean` (default `false`)
    - `bind?: string` (default `'127.0.0.1'`). **Hard invariant:** if `bind !== '127.0.0.1'` and `bind !== '::1'` and `!remoteReadonly`, throw `Error('Refusing non-loopback bind without --remote-readonly (ADR-010)')` before calling `server.listen()`.
  - **Router-level method guard (runs BEFORE auth and BEFORE route dispatch):**
    ```js
    const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
    if (state.remoteReadonly && MUTATING_METHODS.has(req.method)) {
      return sendJson(res, 403, {
        ok: false,
        code: 'remote_readonly',
        message: 'Server is running in --remote-readonly mode; mutating requests are disabled.'
      });
    }
    ```
  - **Mandatory read authentication in `--remote-readonly` mode:** Every `/api/v1/*` `GET` route (`snapshot`, `events`, `diff`, `file`, `ui-state`, `stream` SSE) and `/ws` upgrade passes `{ requireAuth: true }`. Only static web shell assets (`GET /`, `/assets/*`, `/favicon.svg`) are served without Bearer headers so the browser can load the UI and prompt for/read the `#token=` fragment.
  - **Origin/Host allowlist for LAN bind:** Populate `allowedHosts` and `allowedOrigins` with the exact `--bind` address (+ port) and `os.hostname()` only when explicitly bound; reject arbitrary `Host` headers. Never emit wildcard `Access-Control-Allow-Origin: *`.
  - **Capabilities field in `GET /api/v1/snapshot`:**
    ```json
    {
      "capabilities": {
        "steering_enabled": false,
        "read_only_remote": true,
        "ui_state_writable": false,
        "ws_logs_enabled": true
      }
    }
    ```
    (On default loopback mode: `steering_enabled: true`, `read_only_remote: false`, `ui_state_writable: true`.)
- **Edit:** `scripts/swarmz.mjs`
  - Extend `serve` subcommand flag parser:
    - `--remote-readonly` (boolean, default `false`)
    - `--bind <addr>` (string, default `'127.0.0.1'`; rejects non-loopback values unless `--remote-readonly` is explicitly passed; `--remote-readonly` without `--bind` defaults to `'0.0.0.0'` and prints an explicit security banner showing bound address, port, read-only warning, and `#token=` share URL).
    - `--port <n>` (existing, default `0`)
    - `--open` (existing; skipped or warned when binding non-loopback headless)
    - `--rotate-token` (optional convenience to rotate `.swarmz/daemon.token` on start)
- **Extend:** `tests/daemon-api.test.mjs`

#### 3. Implementation Tasks (Ordered Checklist)
1. Add startup guard in `createStudioServer()` refusing any non-loopback `--bind` (`addr !== '127.0.0.1' && addr !== '::1'`) when `remoteReadonly !== true`.
2. Insert the router-level `MUTATING_METHODS` (`POST`, `PUT`, `PATCH`, `DELETE`) `403 Forbidden` block at the very top of the HTTP request handler (immediately after `validateHostHeader`, **before** any route lookup or token check, guaranteeing `403` even with a valid Bearer token and even on unknown paths like `POST /api/v1/does-not-exist`).
3. Gate all `/api/v1/*` `GET` routes, SSE `/api/v1/stream`, and `/ws` with `requireAuth: true` when `remoteReadonly === true`; keep static asset routes (`GET /`, `/assets/*`) unauthenticated so the browser renders the Studio login/fragment prompt cleanly.
4. Set `Cache-Control: no-store` on all API responses and static `index.html`; verify `Access-Control-Allow-Origin` is never set to `*`.
5. Include `capabilities: { steering_enabled, read_only_remote, ui_state_writable, ws_logs_enabled }` in `GET /api/v1/snapshot` and on the initial SSE `hello` event so Studio enters **`Read-Only Remote View`** instantly on connect without probing a `POST`.
6. Update `scripts/swarmz.mjs` `serve` command to parse `--remote-readonly`, `--bind <addr>`, and `--rotate-token`, enforce the non-loopback safety guard with exit code `2` and actionable error text, and print a clear stderr/stdout startup banner (never printing the raw token into `.swarmz/events.jsonl`).
7. Write ADR-010 & Risk R11 regression tests in `tests/daemon-api.test.mjs` exercising every mutating HTTP verb (`POST`, `PUT`, `PATCH`, `DELETE`) with **valid** Bearer token, **invalid** Bearer token, and **no** Bearer token, plus `GET`/SSE auth rejection without token.

#### 4. Data Contracts & Edge Cases
- **`403` Remote Read-Only Error Envelope:**
  ```json
  { "ok": false, "code": "remote_readonly", "message": "Server is running in --remote-readonly mode; mutating requests are disabled." }
  ```
- **Edge cases & failure modes:**
  - *Attempted non-loopback bind without `--remote-readonly`:* `swarmz serve --bind 0.0.0.0` exits immediately with code `2` and never opens a socket.
  - *Valid token used for writes in `--remote-readonly`:* `POST /api/v1/control`, `PUT /api/v1/ui-state`, `PATCH /api/v1/control`, `DELETE /api/v1/control` ALL return `403 Forbidden` with `code: 'remote_readonly'`; `.swarmz/control.jsonl` and `.swarmz/ui-state.json` remain byte-for-byte unchanged.
  - *HTTP method override headers:* Ignore `X-HTTP-Method-Override` / `X-Method-Override` headers entirely (never route based on override headers).
  - *IPv6 loopback `::1` vs LAN IPv6:* Normalize `[::1]` brackets cleanly when checking loopback vs non-loopback (`::1` and `127.0.0.1` treated as loopback; `0.0.0.0`, `::`, `192.168.*`, `10.*`, `172.16-31.*` treated as non-loopback).
  - *Unauthenticated SSE stream attempt:* `GET /api/v1/stream` without valid Bearer token returns `401` JSON (never opens `text/event-stream`).
  - *Token via `Authorization` on `EventSource`:* Documented in Studio client (`P3-F03`): when `read_only_remote` or auth is enabled on SSE, `sse-client.ts` uses `fetch()` streaming parser with `Authorization: Bearer <token>` header rather than native `EventSource` (which cannot attach custom headers).
  - *No TLS in v1:* Startup banner explicitly reminds operators that `--remote-readonly` speaks plain HTTP intended for trusted LAN/SSH-tunnel viewing only (`ADR-010` revisit trigger).

#### 5. Acceptance Criteria & Verification Tests
1. Default `swarmz serve` binds strictly to `127.0.0.1` and never listens on `0.0.0.0` or LAN interfaces.
2. `swarmz serve --bind 0.0.0.0` (without `--remote-readonly`) refuses to start with non-zero exit code (`2`).
3. With `--remote-readonly`, `GET /api/v1/snapshot`, `GET /api/v1/events`, `GET /api/v1/diff`, `GET /api/v1/file`, `GET /api/v1/ui-state`, and `GET /api/v1/stream` return `401` without a valid Bearer token and `200` with a valid Bearer token.
4. With `--remote-readonly`, `POST`, `PUT`, `PATCH`, and `DELETE` requests to `/api/v1/control`, `/api/v1/ui-state`, and unknown paths ALL return `403 Forbidden` **even when carrying a valid Bearer token and matching `Host`/`Origin`**.
5. `GET /api/v1/snapshot` reports `capabilities.read_only_remote === true` and `capabilities.steering_enabled === false`.
- **Automated tests in `tests/daemon-api.test.mjs`:**
  - `remote-readonly (ADR-010 / R11): refuses non-loopback --bind without --remote-readonly`
  - `remote-readonly (ADR-010 / R11): requires valid Bearer token on all GET routes and SSE stream (401)`
  - `remote-readonly (ADR-010 / R11): blocks POST/PUT/PATCH/DELETE with 403 even with valid Bearer token`
  - `remote-readonly (ADR-010 / R11): ignores X-HTTP-Method-Override and leaves control.jsonl untouched`
  - `remote-readonly (ADR-010 / R11): snapshot exposes capabilities.read_only_remote=true`
  - `cli serve: parses --remote-readonly and --bind flags cleanly`
- **Verification commands:**
  ```bash
  node --test tests/daemon-api.test.mjs
  node scripts/swarmz.mjs serve --bind 0.0.0.0 # expects exit code 2
  ```

---

### `P3-F03`: Trusted Steering Bar, Replay Safety Lock & `"Open in tmux"` Escape Hatch

#### 1. Header & Metadata
- **Feature ID:** `P3-F03`
- **Title:** Trusted Steering Bar, Replay Safety Lock & `"Open in tmux"` Escape Hatch
- **Goal:** Build the tiered-friction human steering console strictly inside trusted Swarmz Live Studio chrome (never inside untrusted narrator iframes), enforce the Replay Safety Lock whenever scrubbing history, render an explicit `Read-Only Remote View` state when `read_only_remote === true`, and add the `"Open in tmux"` / copy-attach escape hatch inside `InspectorDrawer.tsx` without embedding raw PTY input.
- **Traceability:** `ADR-003`, `ADR-004`, `ADR-005`, `ADR-010`; `docs/04-swarmz-architecture.md` Sections 6.2, 6.3, 6.5; `docs/05-implementation-roadmap.md` Phase 3; `docs/03-gap-analysis-and-strategy.md` Gaps #1, #11, #12, Failure Modes #8, #9.
- **Dependencies:** `P3-F01` (`POST /api/v1/control`, `GET|PUT /api/v1/ui-state`, `#token=` auth contract), `P3-F02` (`capabilities.read_only_remote`), `P2-F02` (`ui/src/main.tsx`, `sse-client.ts`, `tokens.css`), `P2-F05` (`ui/src/views/InspectorDrawer.tsx`), `P2-F06` (`ui/src/views/ReplayControls.tsx` replay `isLive` state).
- **Parallelizable With:** None in Wave 3 (dedicated UI integration wave; zero file overlap with Wave 1/2 backend files).

#### 2. Exact File Ownership & Module Interfaces
- **Create:** `ui/src/views/SteeringBar.tsx`
  - **Props:**
    ```ts
    export interface SteeringBarProps {
      mode: 'live' | 'replay';
      replaySeq: number | null;
      latestSeq: number;
      readOnlyRemote: boolean;
      revision: number;
      selectedTask: TaskRecord | null;
      selectedAgent: AgentRecord | null;
      activeGate: HitlGateSummary | null;
      draftText: string;
      onDraftChange: (targetKey: string, text: string) => void;
      onSendControl: (cmd: ControlRequest) => Promise<ControlResponse>;
      onJumpToLive: () => void;
    }
    ```
  - **Exported components/helpers:**
    - `export function SteeringBar(props: SteeringBarProps): JSX.Element`
    - `export function ConfirmActionModal(props: ConfirmActionModalProps): JSX.Element` — accessible focus-trapped dialog (`Esc` cancels, explicit confirm button label stating blast radius).
    - `export function assertSteeringAllowed(mode: 'live' | 'replay', readOnlyRemote: boolean): { allowed: true } | { allowed: false, code: 'replay_locked' | 'remote_readonly', message: string }` — shared client-side guard invoked both by button `disabled` state and inside `handleAction()` so programmatic bypass returns a clear error banner.
- **Edit:** `ui/src/views/InspectorDrawer.tsx`
  - Add `"Open in tmux"` / copy-attach action strip whenever `agent.handle?.tmux_pane` or `agent.isolation?.worktree_path` is present:
    - Generates deterministic escaped shell command: `node scripts/swarmz.mjs attach --agent <agent-name>` (or `tmux attach-session -t swarmz-<run-short>-<agent>` when `tmux_pane` is recorded).
    - Displays **Copy attach command** button (using `navigator.clipboard.writeText` with fallback read-only selectable `<input>`) + brief toast (`Copied`). **Never** renders an interactive PTY terminal or sends stdin over HTTP/WS (`ADR-004`).
  - Surface orphan recovery strip when `agent.status === 'orphaned'` or `task.status === 'orphaned'` with 1-click **Requeue** (triggers `requeue_orphan` confirmation or direct action per policy) and **Kill** (opens Kill modal showing exact dirty-file count `+A / ~M / -D`).
- **Edit:** `ui/src/transport/sse-client.ts`
  - Read `#token=` once on load into memory (never `localStorage`), strip `#token=` from `window.location` via `history.replaceState` so it is not casually shoulder-surfed or leaked in bookmarks/screenshots.
  - Switch SSE connection to authenticated `fetch()` stream parser (`Authorization: Bearer <token>`) when a token is present (falling back cleanly to unauthenticated `EventSource` only on loopback anonymous read mode).
  - Export `sendControl(req: ControlRequest): Promise<ControlResponse>` — attaches `Authorization: Bearer`, generates `idempotency_key` (`ui-<crypto.randomUUID().slice(0, 12)>`), attaches `expected_revision`, handles `409 Conflict` by returning structured `{ conflict: true, current_revision }` so UI can offer calm `"Refresh & retry"`.
  - Export `loadUiState(): Promise<UiState>` and `saveUiState(state: Partial<UiState>): Promise<void>` (debounced `250 ms` eager persistence of steering drafts and filters).
- **Edit:** `ui/src/main.tsx`
  - Mount `<SteeringBar />` strictly inside trusted top-level chrome (adjacent to `ReplayControls` / header footer dock — **never** inside `NarratorFrameHost` `srcdoc` iframe).
  - Pass `capabilities.read_only_remote`, `isReplay`, `revision`, `activeGate`, and selected task/agent from shared SSE store.
  - Display persistent **`Read-Only Remote View`** pill in header whenever `capabilities.read_only_remote === true`.

#### 3. Implementation Tasks (Ordered Checklist)
1. Update `ui/src/transport/sse-client.ts` to capture `#token=` from `window.location.hash` into module memory, clear the URL hash cleanly, add authenticated `fetch()` SSE streaming with `Last-Event-ID` reconnect backoff, and export `sendControl()`, `loadUiState()`, and `saveUiState()`.
2. Implement `assertSteeringAllowed(mode, readOnlyRemote)` in `ui/src/views/SteeringBar.tsx` returning deterministic guard codes for both Replay Lock and Read-Only Remote mode.
3. Implement **Tier 1 (1-click reversible)** controls: `Pause` / `Resume` (scoped to selected worker or global run), `Follow / Filter`, `Jump to #seq`, `Open Diff`. Immediately show subtle pending spinner during request; guard against double-clicks by reusing the pending `idempotency_key` until response arrives.
4. Implement **Tier 2 (inline audited composer)**: `Steer / Redirect` input bound to server-persisted `drafts.steer_text_by_target[targetKey]`, defaulting to `timing: 'next_turn'`, displaying human-attribution note (`Logged in control.jsonl · applied next_turn`). Clear draft only after `202`/`200` ack.
5. Implement **Tier 3 (explicit confirmation modals via `ConfirmActionModal`)**:
   - **Approve Merge:** shows task ID, branch name, verification `exit_code`, verifier verdict (and **amber warning** if `verifier_verdict !== 'pass'` or `out_of_lease.length > 0`).
   - **Reject Merge:** requires optional rationale note; confirms task transitions to `failed` / stays on branch without auto-deleting worktree.
   - **Kill Worker:** prominently displays **dirty-file count** (`+A / ~M / -D`) and reminds operator that dirty worktrees are preserved (`allow_auto_worktree_cleanup: false`).
   - **Raise Budget:** numeric inputs pre-populated with current caps (`max_total_tokens` incl. `cache_read_tokens`, `max_cost_usd`, `max_wall_seconds`).
   - **Retry from Checkpoint:** shows current `attempts / max_attempts`, branch/checkpoint SHA, and optional repair hint.
6. Render **Replay Safety Lock** banner whenever `mode === 'replay'` (`Viewing historical #N — Steering locked. [Return to Live]`): disable all Tier 1/2/3 buttons and composer input; intercept any direct invocation via `assertSteeringAllowed()` and display a calm client-side guard error banner.
7. Render **`Read-Only Remote View`** badge and disabled steering bar state whenever `readOnlyRemote === true`: hide mutating submit actions, explain `"Connected via --remote-readonly (ADR-010); steering disabled."`, while keeping all 4 views, Replay, `#seq` navigation, Diff inspection, and `"Open in tmux"` copy command usable.
8. Handle `409 Conflict` responses gracefully: show non-alarming inline notice (`State changed (rev 14 → 15). Refreshed snapshot — review before retrying.`), preserve user's draft text, and refresh snapshot automatically.
9. Update `ui/src/views/InspectorDrawer.tsx` with the **`"Open in tmux"` / copy-attach** button and orphan **Requeue / Kill** actions (with dirty-file count read from `agent.isolation.dirty_files`). Ensure shell-escaping rejects/quotes unsafe characters in copied command arguments.
10. Mount `<SteeringBar />` in `ui/src/main.tsx` with keyboard accessibility (`Esc` closes modals/drawer, visible `--primary` focus rings, zero layout overflow at `360 px` narrow column and `1440 px` desktop split view).

#### 4. Data Contracts & Edge Cases
- **Control request payload sent by `sse-client.ts`:**
  ```ts
  export interface ControlRequest {
    action:
      | 'pause' | 'resume' | 'steer' | 'approve' | 'reject' | 'redirect'
      | 'raise_budget' | 'kill' | 'retry_from_checkpoint' | 'requeue_orphan';
    target?: { task_id?: string; agent?: string; gate_id?: string };
    payload?: Record<string, unknown>;
    expected_revision: number;
    idempotency_key?: string; // generated automatically if omitted
  }
  ```
- **Edge cases & failure modes:**
  - *Rapid double-click on Approve Merge:* Button disables in-flight and holds a single `idempotency_key` until completion, preventing duplicate submissions even if network retries occur.
  - *Bypassing disabled button via DevTools / keyboard:* `handleAction()` re-checks `assertSteeringAllowed()` before issuing `fetch()`, displaying a client-side guard error (`Cannot steer while in Replay mode` or `Read-Only Remote View`) with zero network request sent.
  - *Narrator iframe trust boundary:* `NarratorFrameHost` remains isolated in `sandbox="allow-scripts"` with `connect-src 'none'`; zero steering props or callbacks are passed to it.
  - *Token missing in standalone browser:* If user visits `http://127.0.0.1:<port>/` without `#token=`, show a minimal token-paste prompt on first `401` (stored only in memory — never `localStorage`).
  - *Clipboard API unavailable (plain HTTP LAN viewer):* `"Open in tmux"` falls back cleanly to a focused selectable read-only `<input>` with the exact command so operators can copy with `Ctrl+C`/`Cmd+C`.
  - *Missing `tmux_pane`:* Show `node scripts/swarmz.mjs attach --agent <agent-name>` (labeled `"Attach command"`) with clear hint that interactive `tmux` is optional (`ADR-002`).
  - *Shell-injection defense in copied command:* Strictly validate/single-quote `agent-name` and `tmux_pane` (`/^[A-Za-z0-9._:-]+$/` or POSIX single-quote escaping) before rendering the command string.

#### 5. Acceptance Criteria & Verification Tests
1. Steering controls render exclusively in trusted top-level Studio chrome and never inside any iframe.
2. All 3 friction tiers work: 1-click Pause/Resume, inline audited Steer defaulting to `timing: 'next_turn'`, and confirmation modals for Approve/Reject Merge, Kill (with dirty-file count), Raise Budget, and Retry from Checkpoint.
3. Scrubbing replay backward locks and disables every steering button and composer, displays the Replay banner with `Return to Live`, and returns a client-side guard error if bypassed programmatically.
4. When daemon returns `capabilities.read_only_remote: true`, Studio renders `Read-Only Remote View`, disables all steering controls, and sends zero `POST`/`PUT` requests.
5. Steering drafts survive page reload (persisted eagerly via `PUT /api/v1/ui-state`, never `localStorage`).
6. `InspectorDrawer` renders a safe, copyable `"Open in tmux"` / attach command and shows dirty-file counts (`+A / ~M / -D`) before killing an agent.
7. Narrow `360 px` and wide `1440 px` viewports render cleanly with zero horizontal overflow and zero TypeScript/Vite build errors.
- **Automated build & verification checks:**
  - `npm --prefix ui run build` (strict TypeScript compilation + Vite bundle check)
  - Optional component/logic unit check via Node test runner (after compiling helper or using `tsx`/strip-types) or targeted Playwright check if browser installed; mandatory automated command:
    ```bash
    npm --prefix ui run build && node -e "import('node:fs').then(fs => { const html = fs.readFileSync('ui/dist/web/index.html','utf8'); if (!html.includes('script')) process.exit(1); })"
    ```
- **Manual verification script (executed in Wave 4):**
  1. Rapidly double-click **Approve Merge** → confirm 1 entry in `.swarmz/control.jsonl` and 1 `control_applied` event.
  2. Scrub replay back to `#10` → confirm banner + locked buttons; click **Return to Live** → buttons unlock.
  3. Open Studio against `--remote-readonly` daemon → confirm **`Read-Only Remote View`** pill and disabled steering bar.
  4. Open Inspector on a dirty worker → confirm `+A / ~M / -D` count in Kill modal and safe copyable `"Open in tmux"` command.

---

### `P3-F04`: Deterministic Stall, Deadlock & Orphan Recovery Monitor

#### 1. Header & Metadata
- **Feature ID:** `P3-F04`
- **Title:** Deterministic Stall, Deadlock & Orphan Recovery Monitor
- **Goal:** Implement the zero-token deterministic stall/deadlock/orphan detection engine inside `scripts/lib/guardrails.mjs` with tiered idle timers (`120s` slow / `240s` single nudge / `480s` orphan check), explicit state classification (`waiting_on_human` vs `deadlock` vs `orphaned`), PID/`tmux` liveness reconciliation on daemon reconnect, and actionable recovery descriptors for 1-click **Requeue / Kill**.
- **Traceability:** `ADR-002`, `ADR-004`; `docs/04-swarmz-architecture.md` Sections 3.3, 5.1; `docs/05-implementation-roadmap.md` Phase 3 & Risk `R6`; `docs/03-gap-analysis-and-strategy.md` Gap #4, Failure Modes #1, #8.
- **Dependencies:** `P1-F02` (`scripts/lib/state-store.mjs`), `P1-F03` (`scripts/lib/dag.mjs` unfinished DAG detection & state transitions), `P1-F05` (`agents/<name>.json` handle metadata `{ adapter, pid, tmux_pane, conversation_id }`).
- **Parallelizable With:** `P3-F01`, `P3-F06`.

#### 2. Exact File Ownership & Module Interfaces
- **Create:** `scripts/lib/guardrails.mjs` (stall, deadlock, and orphan engine exports; extended in `P3-F05` with budget & repair exports)
  - `export const DEFAULT_STALL_POLICY = { warn_idle_seconds: 120, nudge_idle_seconds: 240, orphan_idle_seconds: 480, max_nudges_per_episode: 2 }`
  - `export function checkPidAlive(pid: number | null | undefined): boolean` — safe `process.kill(pid, 0)` probe treating `ESRCH` as dead and `EPERM` as alive.
  - `export function checkTmuxPaneAlive(tmuxPane: string | null | undefined, execFn?: ExecFn): boolean` — runs `tmux list-panes -a -F "#{pane_id}"` (or `has-session` for session names) safely via `execFileSync` (no shell interpolation); returns `false` if `tmux` is unavailable or pane is gone.
  - `export function classifyIdleAgent(agent: AgentRecord, task: TaskRecord | null, context: { nowMs: number, policy?: Partial<StallPolicy>, liveness?: LivenessProbe }): StallAssessment`
    - Returns `{ agent: string, task_id: string | null, idle_seconds: number, classification: 'active' | 'waiting_on_human' | 'slow' | 'nudge_due' | 'escalate_hitl' | 'orphaned' | 'dormant', nudge_count: number, reason: string, recommended_actions: Array<'nudge' | 'attach' | 'requeue_orphan' | 'kill'> }`.
  - `export function detectDeadlock(tasks: TaskRecord[], agents: AgentRecord[]): { deadlocked: boolean, reason: string | null, parked_agents: string[], unfinished_task_ids: string[] }` — returns `true` when unfinished non-terminal tasks exist (excluding tasks already waiting on `hitl_gate` or `paused`), zero tasks are actively progressing (`running`/`verifying`/`repair`), and all non-monitor agents are `waiting`/`stopped`/`idle`.
  - `export function evaluateStalls(snapshot: { manifest: Manifest, tasks: TaskRecord[], agents: AgentRecord[] }, options?: { nowMs?: number, episodeState?: Map<string, EpisodeState>, liveness?: LivenessProbe }): { dormant: boolean, assessments: StallAssessment[], deadlock: DeadlockReport, eventsToEmit: EventDraft[], actions: WatchdogAction[], nextEpisodeState: Map<string, EpisodeState> }`
    - Pure deterministic evaluation function (zero side effects, clock-injectable for fast unit tests).
  - `export function reconcileOrphansOnReconnect(snapshot: { manifest: Manifest, tasks: TaskRecord[], agents: TaskRecord[] }, options?: { nowMs?: number, liveness?: LivenessProbe }): { orphans: StallAssessment[], eventsToEmit: EventDraft[] }`
    - Runs immediately on daemon startup/reconnect regardless of idle timer thresholds when an agent claims `status: 'claimed' | 'running' | 'stalled'` with a dead OS `pid` or missing `tmux_pane`.
  - `export function createStallMonitor(deps: { readSnapshot, emitEvent, sendNudge, updateAgentStatus, intervalMs?: number }): { start(), stop(), tick(), getStatus() }` — lightweight daemon timer wrapper that goes dormant when no tasks are `claimed`/`running`.

#### 3. Implementation Tasks (Ordered Checklist)
1. Create `scripts/lib/guardrails.mjs` with `DEFAULT_STALL_POLICY` matching `manifest.json` (`120s` / `240s` / `480s`) and injectable `liveness` (`checkPidAlive`, `checkTmuxPaneAlive`) + clock (`nowMs`).
2. Implement `waiting_on_human` guard **first** in `classifyIdleAgent()`: if `task?.status === 'hitl_gate'` or `task?.hitl_gate?.status === 'pending'` or `task?.status === 'paused'` or `agent.status === 'waiting_on_human'`, return `waiting_on_human` immediately — never trigger amber warning, nudge, or orphan alert.
3. Implement dormancy check: when zero tasks have status `claimed`, `running`, `verifying`, `repair`, or `stalled`, return `{ dormant: true, assessments: [], actions: [] }` so idle swarms do zero timer work and emit zero noise.
4. Implement tiered inactivity thresholds on active (`claimed` / `running` / `stalled`) tasks using `Math.max(heartbeat_at, activity.started_at)`:
   - `< 120s` → `active` (clears prior stall episode state when heartbeat advances!).
   - `120s <= idle < 240s` → `slow` (UI renders amber status; zero nudge, zero event spam).
   - `240s <= idle < 480s` → `nudge_due` when `episode.nudges < 1` (emits single `stall_alert` with `state: 'stalled'`, `nudge_attempt: 1`, sends **1** automatic nudge; subsequent ticks hold until threshold or `max_nudges_per_episode: 2`).
   - `>= 480s` → run `liveness` probe (`pid` / `tmux_pane` / `conversation_id`). If dead/lost → `orphaned` (actions: `['requeue_orphan', 'kill']`, plus `'attach'` if `tmux_pane` alive). If handle is alive but unresponsive and `episode.nudges < max_nudges_per_episode` → send final nudge (`nudge_attempt: 2`); if nudges exhausted → `escalate_hitl` (`hitl_requested` with `gate_type: 'stall_escalated'`).
5. Implement `detectDeadlock()` distinguishing true silent deadlocks (every non-monitor agent parked while ready/pending/blocked non-HITL tasks remain and no coordinator is actively dispatching) from legitimate human waits (`hitl_gate` / `paused`).
6. Implement `reconcileOrphansOnReconnect()` to run immediately whenever the daemon starts/reconnects: checks every `claimed`/`running`/`stalled` agent's `pid` and `tmux_pane` without waiting 480 s, marking dead processes `orphaned` and emitting `stall_alert` (`state: 'orphaned'`, `reason: 'PID <n> not alive on daemon reconnect'`).
7. Implement `applyOrphanAction()` helper (used by daemon control consumer for `requeue_orphan` and `kill`):
   - `requeue_orphan`: releases file lease safely, resets task `status: 'ready'` (`owner: null`), preserves worktree if dirty (`allow_auto_worktree_cleanup: false`), emits `control_applied` + task transition event.
   - `kill`: sends `SIGTERM` (graceful, escalating to `SIGKILL` after timeout only if still alive) to live `pid`, records `dirty_files` snapshot, marks agent `stopped`/`failed`, task `failed` (propagating `blocked_upstream` via `dag.mjs`), preserves worktree.
8. Ensure `stall_alert` payload matches `docs/04-swarmz-architecture.md` Section 4.4 schema exactly (`state`, `idle_seconds`, `nudge_attempt`, `reason`).

#### 4. Data Contracts & Edge Cases
- **`stall_alert` event payload (canonical):**
  ```json
  {"seq":20,"ts":"2026-12-30T01:06:30Z","type":"stall_alert","actor":"watchdog","task_id":"t2-session-guard","refs":[],"provenance":"system","data":{"state":"stalled","idle_seconds":245,"nudge_attempt":1,"reason":"No tool step or heartbeat for 245s"}}
  ```
- **Edge cases & failure modes:**
  - *Task waiting for human approval (`hitl_gate`) for 30 minutes:* MUST classify as `waiting_on_human` (never `slow`, `stalled`, `deadlock`, or `orphaned`).
  - *All workers sleeping, one task at `hitl_gate` and dependent tasks `pending`:* `detectDeadlock()` returns `deadlocked: false` because progress awaits human input, not a circular wakeup wait.
  - *All workers sleeping, `t1` ready and `owner: null` (or coordinator crashed):* `detectDeadlock()` returns `deadlocked: true` with `parked_agents` and `unfinished_task_ids`.
  - *Stalled worker wakes up at 260 s and posts a heartbeat:* Episode state resets (`nudges = 0`); a future stall starts cleanly at Tier 1 again.
  - *`EPERM` from `process.kill(pid, 0)`:* Treated as **alive** (owned by another user), never falsely classified as `orphaned`.
  - *`tmux` binary not installed:* `checkTmuxPaneAlive()` returns `false` only when `tmux_pane` is explicitly set and cannot be checked; when `tmux_pane === null`, rely on `pid` (CLI) or `conversation_id` (host adapter).
  - *Corrupt/missing `heartbeat_at` timestamp:* Treat as `idle_seconds = Infinity` → safe diagnostic warning and liveness probe rather than `NaN` comparison bugs.
  - *Zero-token guarantee:* All timer checks, PID probes, and deadlock graph checks run purely in Node.js with zero LLM invocations; a nudge only happens once at `240s` (max `2` per episode).

#### 5. Acceptance Criteria & Verification Tests
1. Idle progression strictly follows `active` (`<120s`) → `slow` (`120s`) → single nudge `nudge_due` (`240s`, `nudge_attempt: 1`) → `orphaned` / `escalate_hitl` (`480s`).
2. Tasks with open `hitl_gate` or `paused` status never trigger stall warnings, nudges, orphan alerts, or false deadlocks.
3. Monitor caps nudges at `max_nudges_per_episode: 2` and reports `dormant: true` when no tasks are active.
4. `detectDeadlock()` accurately distinguishes true deadlock (all agents parked, unfinished non-HITL DAG nodes) from waiting-on-human or active runs.
5. `reconcileOrphansOnReconnect()` detects a dead worker `pid` immediately on reconnect and exposes 1-click `requeue_orphan` / `kill` actions without deleting dirty worktrees.
- **Automated tests (created in `tests/guardrails.test.mjs` alongside `P3-F05`):**
  - `stall: classifies <120s active, 120-239s slow, 240s single nudge, 480s orphan`
  - `stall: caps nudges at max_nudges_per_episode (2) then escalates to HITL`
  - `stall: never alerts tasks parked on waiting_on_human / hitl_gate / paused`
  - `stall: goes dormant when no tasks are claimed or running`
  - `stall: resets episode state cleanly when worker heartbeat resumes`
  - `deadlock: flags parked agents with unfinished non-HITL DAG nodes`
  - `orphan: reconcileOrphansOnReconnect detects dead PID immediately and preserves worktree on requeue`
- **Verification command:**
  ```bash
  node --test --test-name-pattern="stall|deadlock|orphan" tests/guardrails.test.mjs
  ```
  *(Executed as part of full `tests/guardrails.test.mjs` once `P3-F05` lands in Wave 2.)*

---

### `P3-F05`: Continuous Budget Circuit Breaker (`cache_read_tokens`), Role Routing & Bounded Repair Loop

#### 1. Header & Metadata
- **Feature ID:** `P3-F05`
- **Title:** Continuous Budget Circuit Breaker (`cache_read_tokens`), Role Routing & Bounded Repair Loop
- **Goal:** Complete `scripts/lib/guardrails.mjs` with continuous budget enforcement counting `input_tokens + output_tokens + cache_read_tokens` (plus `cost_usd` and `max_wall_seconds`), soft `75%` warning and hard `100%` auto-pause preserving all healthy worktrees, HTTP `429`/quota detection with model-switch recommendations, `steps_only` fallback, role-tiered CLI/model routing, and the bounded `max_attempts: 2` `ralph` repair loop escalating to `hitl_gate`, backed by `tests/guardrails.test.mjs`.
- **Traceability:** `ADR-006`, `ADR-007`; `docs/04-swarmz-architecture.md` Sections 3.3, 4.4, 5.3, 5.4; `docs/05-implementation-roadmap.md` Phase 3 & Risk `R4`; `docs/03-gap-analysis-and-strategy.md` Gaps #4, #5, Failure Modes #4, #5.
- **Dependencies:** `P3-F04` (existing `scripts/lib/guardrails.mjs` module), `P1-F02` (`state-store.mjs`), `P1-F03` (`dag.mjs`), `P1-F05` (`drivers/*.mjs` normalized usage objects and `telemetry_mode`).
- **Parallelizable With:** `P3-F02`.

#### 2. Exact File Ownership & Module Interfaces
- **Edit:** `scripts/lib/guardrails.mjs` (append budget, quota, role-routing, and repair engines)
  - `export const DEFAULT_BUDGET_POLICY = { max_total_tokens: 500000, include_cache_read_tokens: true, soft_warn_ratio: 0.75, max_cost_usd: 4.0, max_wall_seconds: 1800, max_steps: 200 }`
  - `export const DEFAULT_ROLE_ROUTING = { coordinator: { tier: 'strong', recommended: ['claude', 'codex'] }, verifier: { tier: 'strong', recommended: ['claude', 'codex'] }, worker: { tier: 'fast', recommended: ['gemini', 'opencode', 'claude-haiku'] }, watchdog: { tier: 'none', recommended: [] } }`
  - `export const QUOTA_ERROR_RE: RegExp` — matches HTTP `429`, `rate[ _-]?limit`, `quota exceeded`, `insufficient_quota`, `overloaded_error`, `credit balance is too low`, `RESOURCE_EXHAUSTED` (case-insensitive).
  - `export function computeUsageTotals(agents: AgentRecord[], policy?: Partial<BudgetPolicy>, runStartIso?: string, nowMs?: number): UsageTotalsSummary`
    - Always computes `effective_tokens = input_tokens + output_tokens + (include_cache_read_tokens ? cache_read_tokens : 0)` (defaults `include_cache_read_tokens: true`).
    - Computes `telemetry_mode`: `'tokens_and_cost'` | `'tokens_only'` | `'steps_only'` dynamically from agent records.
    - Returns `{ input_tokens, output_tokens, cache_read_tokens, total_tokens: effective_tokens, cost_usd, total_steps, elapsed_seconds, telemetry_mode, ratios: { tokens, cost, wall, steps, max } }`.
  - `export function evaluateBudget(manifest: Manifest, agents: AgentRecord[], options?: { nowMs?: number, alreadyWarned?: boolean }): BudgetEvaluation`
    - Returns `{ status: 'ok' | 'soft_warn' | 'hard_pause', ratio: number, breached: Array<'tokens' | 'cost' | 'wall' | 'steps'>, totals: UsageTotalsSummary, should_pause_dispatches: boolean, preserve_worktrees: true, eventsToEmit: EventDraft[] }`.
  - `export function detectQuotaError(textOrError: string | null | undefined): { matched: boolean, signature: string | null, recommendation: string | null }`
  - `export function resolveRoleRoute(role: 'coordinator' | 'verifier' | 'worker' | 'watchdog', overrides?: RoleRouteConfig, currentModel?: string | null): { role, tier, cli, model, fallback_models }`
    - Suggests next available model/CLI tier when switching away from a quota-exhausted provider.
  - `export function evaluateRepairDecision(task: TaskRecord, verification: { exit_code: number | null, verifier_verdict?: string | null, error_digest?: string }, options?: { previousErrorSignatures?: string[], budgetStatus?: 'ok' | 'soft_warn' | 'hard_pause' }): RepairDecision`
    - Returns `{ next_status: 'done' | 'verifying' | 'repair' | 'hitl_gate', attempts: number, max_attempts: number, escalate_reason: string | null, compact_digest: string | null, gate_type: 'pre_merge' | 'verification_exhausted' | 'repeated_error' | 'budget_exceeded' | null }`.
- **Create:** `tests/guardrails.test.mjs` — complete unit test suite covering both `P3-F04` and `P3-F05`.

#### 3. Implementation Tasks (Ordered Checklist)
1. Implement `computeUsageTotals()` explicitly summing `input_tokens + output_tokens + cache_read_tokens` by default (never silently excluding `cache_read_tokens`!) and falling back cleanly to `steps_only` (`max_steps`) when drivers omit token counts.
2. Implement `evaluateBudget()` checking all four dimensions (`tokens`, `cost`, `wall`, `steps`) continuously on every `usage_snapshot` and periodic tick (not just post-turn!):
   - `ratio < 0.75` → `status: 'ok'`.
   - `0.75 <= ratio < 1.0` → `status: 'soft_warn'`; emits `budget_warning` once per threshold crossing (`alreadyWarned` deduplication flag).
   - `ratio >= 1.0` → `status: 'hard_pause'`, `should_pause_dispatches: true`, `preserve_worktrees: true`; emits `hitl_requested` with `gate_type: 'budget_exceeded'` and `allowed_actions: ['raise_budget', 'kill', 'redirect']`.
   - Enforce `preserve_worktrees: true` invariant unconditionally — hard pause **never** deletes or cleans up any active/dirty worktree (`ADR-005`).
3. Implement `QUOTA_ERROR_RE` and `detectQuotaError()` scanning tool/stderr error strings and stream events; on match, return structured auto-park decision (`hitl_requested`, `gate_type: 'quota_exceeded'`) with concrete `resolveRoleRoute()` fallback model suggestion.
4. Implement `resolveRoleRoute()` defaulting `coordinator` and `verifier` to `tier: 'strong'` and bounded `worker` slices to `tier: 'fast'`, allowing explicit per-task or per-manifest overrides for heterogeneous CLI mixes (`ADR-002`, `ADR-007`).
5. Implement `evaluateRepairDecision()` enforcing the dual verification gate (`ADR-006`) and bounded `ralph` loop:
   - Automated `exit_code === 0` AND (`!require_independent_verifier` OR `verifier_verdict === 'pass'`) → `'done'` (or `'hitl_gate'` with `gate_type: 'pre_merge'` when `require_hitl_for_merge: true`).
   - Automated `exit_code === 0` AND `require_independent_verifier` AND `verifier_verdict === 'pending' | null` → stay `'verifying'`.
   - On failure (`exit_code !== 0` OR `verifier_verdict === 'fail'`):
     - Check budget first: if `budgetStatus === 'hard_pause'` → `'hitl_gate'` (`gate_type: 'budget_exceeded'`).
     - Compute normalized error signature (strip timestamps/line-column noise) and compare to `previousErrorSignatures`; if the exact same signature repeats consecutively and `attempts >= max_attempts` (or policy `stop_on_identical_error: true`), escalate immediately to `'hitl_gate'` (`gate_type: 'repeated_error'`).
     - Truncate `compact_digest` to `<= 2048` chars (tail of failure output + failing command) so repair prompts never bloat context.
     - If `attempts < max_attempts` (default `2`) → `'repair'` with incremented `attempts` and `compact_digest`.
     - If `attempts >= max_attempts` → `'hitl_gate'` (`gate_type: 'verification_exhausted'`).
6. Write `tests/guardrails.test.mjs` covering all `P3-F04` stall/deadlock/orphan scenarios and all `P3-F05` budget, `cache_read_tokens`, `steps_only`, quota `429`, role routing, and bounded repair scenarios.

#### 4. Data Contracts & Edge Cases
- **`budget_warning` event payload:**
  ```json
  {"seq":31,"ts":"2026-12-30T01:12:00Z","type":"budget_warning","actor":"system","task_id":null,"refs":[],"provenance":"system","data":{"ratio":0.78,"metric":"tokens","total_tokens":390000,"cache_read_tokens":210000,"max_total_tokens":500000,"telemetry_mode":"tokens_and_cost"}}
  ```
- **`budget_exceeded` `hitl_requested` event payload:**
  ```json
  {"seq":44,"ts":"2026-12-30T01:15:10Z","type":"hitl_requested","actor":"system","task_id":null,"refs":[31],"provenance":"system","data":{"gate_id":"gate_budget_01","gate_type":"budget_exceeded","severity":"high","summary":"Token budget reached 101% (incl. 295000 cache_read_tokens). New dispatches paused; all worktrees preserved.","allowed_actions":["raise_budget","redirect","kill"],"breached":["tokens"],"preserve_worktrees":true}}
  ```
- **Edge cases & failure modes:**
  - *Hidden `cache_read_tokens` runaway:* Agent reports `input: 1000, output: 500, cache_read_tokens: 499000` with `max_total_tokens: 500000` → `effective_tokens = 500500` → **hard auto-pause triggers** at `100.1%`!
  - *CLI omits token/cost fields (`steps_only`):* `ratios.tokens` and `ratios.cost` are `null`; `telemetry_mode` is `'steps_only'`; circuit breaker still enforces `max_steps` and `max_wall_seconds` without producing `NaN`.
  - *Mixed heterogeneous swarm (one `claude` with cost, one `opencode` with `steps_only`):* Aggregates available tokens/cost faithfully and flags `telemetry_mode: 'tokens_only'` or `'steps_only'` conservatively so UI never displays misleading `$0.00` as full spend.
  - *Zero / disabled cap (`max_cost_usd: null`):* Null metric is skipped cleanly rather than dividing by zero.
  - *`max_attempts` cap boundary:* With `max_attempts: 2`: attempt 1 fails → enters `repair` (`attempts: 1 < 2`); attempt 2 fails → **escalates to `hitl_gate`** (never enters attempt 3!).
  - *Raising budget after `hard_pause`:* Calling `evaluateBudget()` with new higher `max_total_tokens` transitions cleanly back to `'ok'` (or `'soft_warn'` if between 75%–99%).

#### 5. Acceptance Criteria & Verification Tests
1. Budget accounting strictly includes `cache_read_tokens` by default; `>= 75%` emits a single `budget_warning`; `>= 100%` (tokens, cost, wall time, or steps) sets `should_pause_dispatches: true`, emits `hitl_requested` (`gate_type: 'budget_exceeded'`), and sets `preserve_worktrees: true`.
2. `steps_only` telemetry never produces `NaN` and still enforces `max_steps` / `max_wall_seconds`.
3. HTTP `429` / quota error strings trigger `detectQuotaError().matched === true` with a concrete fallback recommendation from `resolveRoleRoute()`.
4. `evaluateRepairDecision()` retries once on attempt 1 failure (`max_attempts: 2`), caps at 2 attempts total, escalates to `hitl_gate` on exhaustion or repeated identical error, and truncates `compact_digest` to `<= 2048` chars.
5. All `P3-F04` and `P3-F05` tests pass with zero failures in `tests/guardrails.test.mjs`.
- **Automated tests in `tests/guardrails.test.mjs`:**
  - *(All 7 `stall` / `deadlock` / `orphan` tests listed in `P3-F04`, plus:)*
  - `budget: counts cache_read_tokens in total and triggers hard pause at 100%`
  - `budget: emits soft warning once at 75% and pauses dispatches while preserving worktrees at 100%`
  - `budget: enforces max_cost_usd and max_wall_seconds independently`
  - `budget: degrades cleanly to steps_only mode and enforces max_steps without NaN`
  - `quota: matches HTTP 429, rate_limit, RESOURCE_EXHAUSTED and suggests fallback role route`
  - `routing: assigns strong tier to coordinator/verifier and fast tier to worker`
  - `repair: transitions verifying->repair on attempt 1 fail and escalates to hitl_gate at max_attempts=2`
  - `repair: escalates early on repeated identical error signature and requires verifier pass before done`
- **Verification command:**
  ```bash
  node --test tests/guardrails.test.mjs
  ```

---

### `P3-F06`: Lifecycle Hooks & `scripts/doctor.mjs` Self-Test

#### 1. Header & Metadata
- **Feature ID:** `P3-F06`
- **Title:** Lifecycle Hooks & `scripts/doctor.mjs` Self-Test
- **Goal:** Ship root-level `hooks.json` and the 3 lifecycle hook scripts emitting strict camelCase protojson (`pre-tool-lease-guard.mjs`, `post-tool-audit.mjs`, `stop-verify-gate.mjs` with `continuationActive` loop guard), plus `scripts/doctor.mjs` self-test validating hook placement & schemas, `plugin.json` allowed top-level keys, duplicate `swarmz` plugin/MCP names, `git worktree`, `.swarmz/` writability/`.git/info/exclude`, and Node `>= 20`.
- **Traceability:** `ADR-005`, `ADR-006`, `ADR-008`; `docs/04-swarmz-architecture.md` Sections 2, 5.2, 5.3, 5.5; `docs/05-implementation-roadmap.md` Phase 3 & Risks `R1`, `R7`, `R9`; `docs/03-gap-analysis-and-strategy.md` Failure Mode #10.
- **Dependencies:** `P1-F01` (`package.json`, repo layout), `P1-F02` (`scripts/lib/state-store.mjs` for `post-tool-audit.mjs` event append), `P1-F04` (`scripts/lib/leases.mjs` for POSIX normalization & lease check).
- **Parallelizable With:** `P3-F01`, `P3-F04`.

#### 2. Exact File Ownership & Module Interfaces
- **Create:** `hooks.json` (MUST reside directly at repo/plugin root — native Antigravity plugins do NOT stage `hooks/hooks.json`!)
  - Named hooks using relative commands (`timeout: 10`):
    - `swarmz-lease-guard`: `PreToolUse` matcher `"write_file|edit_file|replace_file_content|multi_replace_file_content|run_command"` → `node ./scripts/hooks/pre-tool-lease-guard.mjs`
    - `swarmz-tool-audit`: `PostToolUse` matcher `"*"` → `node ./scripts/hooks/post-tool-audit.mjs`
    - `swarmz-verify-gate`: `Stop` (flat array) → `node ./scripts/hooks/stop-verify-gate.mjs`
- **Create:** `scripts/hooks/pre-tool-lease-guard.mjs`
  - Reads camelCase `PreToolUse` JSON payload from `stdin` (`toolCall: { id, name, args }`, `stepIdx`, `conversationId`, `cwd`, `workspacePaths`).
  - Resolves target path(s) from `args.Path` / `args.TargetFile` / `args.path` (normalizes via `leases.mjs` POSIX helper; skips cleanly with `allow` if no active `.swarmz/tasks.json` or agent has no assigned lease).
  - Never blocks non-swarm conversations: if `.swarmz/manifest.json` is absent or `manifest.status !== 'running'`, prints `{"decision":"allow"}` and exits `0`.
  - When a file-mutating tool targets a path **outside** the agent's assigned `leases` (and not inside `.swarmz/artifacts/<task-id>/`), prints `{"decision":"deny","reason":"Path <p> is outside assigned lease [<leases>]"}` and **exits `0`** (per Antigravity hook contract — non-zero exit fails open!).
  - Direct writes to `.swarmz/manifest.json`, `.swarmz/tasks.json`, or `.swarmz/events.jsonl` by a worker emit `{"decision":"deny","reason":"Direct mutation of .swarmz/ state is forbidden; use scripts/swarmz.mjs CLI"}` (exit `0`).
- **Create:** `scripts/hooks/post-tool-audit.mjs`
  - Reads camelCase `PostToolUse` JSON payload from `stdin` (`toolCall`, `stepIdx`, optional `error`, `conversationId`, `cwd`).
  - When an active `.swarmz/` run exists, appends a compact `tool_step` event via `state-store.mjs` (`provenance: 'system'`, redacted/truncated `summary <= 160 chars`, `ok: !payload.error`, optional `path`).
  - Always prints `{}` (valid empty protojson object) on `stdout` and exits `0`. Failures write a brief diagnostic to `stderr` only and still emit `{}` so the agent loop is never broken.
- **Create:** `scripts/hooks/stop-verify-gate.mjs`
  - Reads camelCase `Stop` JSON payload from `stdin` (`executionNum`, `terminationReason`, `error`, `fullyIdle`, `continuationActive`, `conversationId`, `cwd`).
  - **CRITICAL loop guard:** If `payload.continuationActive === true`, **immediately** output `{"decision":"allow"}` and exit `0` — never re-emit `"continue"` when already inside a hook-triggered continuation!
  - Also allow stop immediately if `terminationReason` is NOT `'NO_TOOL_CALL'` (e.g., `'USER_CANCELED'`, `'ERROR'`, `'MAX_INVOCATIONS'`, `'MAX_TOKEN_BUDGET_EXCEEDED'`), or if no active `.swarmz/` run exists, or if the agent's claimed task already passed verification (`last_exit_code === 0`) or is parked in `hitl_gate`/`paused`.
  - When `terminationReason === 'NO_TOOL_CALL'`, `continuationActive !== true`, and the active worker holds a `running` task whose `verification.command` has `last_exit_code === null` (or `!== 0`) with `attempts < max_attempts`, emit `{"decision":"continue","reason":"Task <id> has not passed verification check: <command>. Run verification and emit artifact before stopping."}` and exit `0`.
- **Create:** `scripts/doctor.mjs`
  - Exported programmatic API: `export async function runDoctor(options?: { rootDir?: string, repoDir?: string, checkPlugin?: boolean, checkHookFixtures?: boolean }): Promise<{ ok: boolean, checks: DoctorCheck[], summary: { pass: number, warn: number, fail: number } }>`
  - CLI flags: `--repo <path>`, `--check-plugin`, `--json`, `--strict` (treats warnings as exit `1`).
  - Checks performed:
    1. `node-version`: Node major version `>= 20`.
    2. `git-worktree`: `git --version` and `git worktree list` succeed; repo is a valid git worktree root (warns if dirty tracked files exceed threshold).
    3. `swarmz-state-dir`: `.swarmz/` writable (temp file probe cleaned up) and listed in `.git/info/exclude` (warns if unexcluded).
    4. `hooks-location`: `hooks.json` exists directly at plugin/repo root (fails if only `hooks/hooks.json` exists).
    5. `hooks-schema`: Executes every script referenced in `hooks.json` against synthetic camelCase protojson fixtures (`PreToolUse` in-lease allow, `PreToolUse` out-of-lease deny, `PreToolUse` raw `.swarmz/` edit deny, `PostToolUse` `{}` output, `Stop` `continuationActive: true` → `"allow"`, `Stop` unverified task → `"continue"`). Verifies **strict camelCase keys only** (fails on any snake_case key such as `allow_tool`, `deny_reason`, `overwrite_result`, `continuation_active`, `permission_overrides`, or non-zero exit code).
    6. `plugin-manifest` (runs whenever `plugin.json` exists or `--check-plugin` is passed): validates ONLY documented top-level keys (`name`, `displayName`, `version`, `description`, `logo`, `suggestedPrompts`, `author`, `homepage`, `repository`, `disabled`), checks `suggestedPrompts.length === 3` when present, checks `logo` path exists.
    7. `duplicate-names` (scans standard customization roots if readable): warns if two discovered plugins claim `name: "swarmz"` or duplicate MCP server key `swarmz_studio`.
    8. `cli-drivers`: informational check reporting which of `claude`, `codex`, `gemini`, `opencode`, and `tmux` are on `PATH` (never fails — warnings only so zero-CLI test environments pass cleanly).
- **Edit:** `scripts/swarmz.mjs`
  - Add thin `doctor` subcommand forwarding remaining argv flags to `scripts/doctor.mjs` (runs in Wave 1 before `P3-F02` touches `serve` flags in Wave 2).
- **Create:** `tests/doctor.test.mjs`

#### 3. Implementation Tasks (Ordered Checklist)
1. Author root `hooks.json` matching Antigravity's exact schema (`PreToolUse` and `PostToolUse` wrapped in `{ matcher, hooks }`; `Stop` flat array; `type: "command"`, relative `./scripts/hooks/...` paths, `timeout: 10`).
2. Implement `scripts/hooks/pre-tool-lease-guard.mjs` using `scripts/lib/leases.mjs` for POSIX normalization and glob matching; read `SWARMZ_AGENT` env var or match `conversationId` against `.swarmz/agents/*.json` to identify active task leases. Always exit `0` with strict camelCase JSON on stdout.
3. Implement `scripts/hooks/post-tool-audit.mjs` appending compact `tool_step` events through `scripts/lib/state-store.mjs` (respecting `writer.lock`); guard against missing `.swarmz/` and keep stdout strictly `{}`.
4. Implement `scripts/hooks/stop-verify-gate.mjs` with `continuationActive === true` guard as the very first branch, strict `terminationReason === 'NO_TOOL_CALL'` check, and valid camelCase `{"decision":"allow"|"continue","reason"?}` stdout.
5. Implement `scripts/doctor.mjs` covering all 8 checks, supporting both CLI execution (exit `0` on pass, `1` on any `fail`, JSON report via `--json`) and programmatic import (`runDoctor()`). Validate `plugin.json` against the exact allowed top-level key set when present or when `--check-plugin` is supplied (reused directly by Phase 4 `P4-F06`!).
6. Wire `doctor` subcommand forwarder in `scripts/swarmz.mjs`.
7. Write `tests/doctor.test.mjs` testing valid layout (exit `0`), snake_case hook output rejection (actionable failure diagnostic), misplaced `hooks/hooks.json` detection, `Stop` `continuationActive: true` safety, `PreToolUse` out-of-lease deny & raw `.swarmz/` write deny, and unknown `plugin.json` key detection.

#### 4. Data Contracts & Edge Cases
- **Exact Antigravity Hook Protojson Contracts (strict camelCase):**
  - `PreToolUse` stdout allow: `{"decision":"allow"}`
  - `PreToolUse` stdout deny: `{"decision":"deny","reason":"Path src/other.ts is outside assigned lease [src/auth/**]"}`
  - `PostToolUse` stdout: `{}`
  - `Stop` stdout allow: `{"decision":"allow"}`
  - `Stop` stdout continue: `{"decision":"continue","reason":"Task t1-jwt has not passed verification check."}`
- **Forbidden snake_case keys caught by `doctor.mjs`:** `/_[a-z]/` regex applied recursively to every JSON object key in hook stdout (except `overwrite` argument bags matching original tool arg keys).
- **Edge cases & failure modes:**
  - *Fail-open reality (`Risk R1`):* Because user/workspace `hooks.json` hooks fail open on error/timeout/invalid JSON, `pre-tool-lease-guard.mjs` must never rely on throwing/exit(1) to deny a call; it must always exit `0` with `{"decision":"deny"}`. The daemon/verifier `git diff --name-only` lease audit remains the hard backstop.
  - *Malformed stdin:* Gracefully output `{"decision":"allow"}` (`PreToolUse`/`Stop`) or `{}` (`PostToolUse`) and exit `0` with a brief stderr message.
  - *Infinite `Stop` loop:* `continuationActive === true` unconditionally emits `{"decision":"allow"}` — even if tests still fail — guaranteeing at most one forced continuation per turn.
  - *Hook runs outside a swarm repo:* Missing `.swarmz/manifest.json` immediately passes through (`allow` / `{}`) in `< 15 ms` with zero file creation.
  - *Windows paths:* Target paths normalized to POSIX `/` before lease matching (`Risk R9`); `hooks.json` uses forward-slash relative path `./scripts/hooks/...` handled by Node.
  - *No `plugin.json` yet in Phase 3:* `doctor.mjs` reports `plugin-manifest` as `skip/pass` unless `plugin.json` exists or `--check-plugin` is explicitly passed (in which case missing `plugin.json` fails cleanly for Phase 4).

#### 5. Acceptance Criteria & Verification Tests
1. `hooks.json` resides directly at the repo/plugin root and defines valid `PreToolUse`, `PostToolUse`, and `Stop` entries pointing to existing scripts.
2. `pre-tool-lease-guard.mjs` exits `0` and emits valid camelCase `{"decision":"deny","reason":"..."}` on out-of-lease edits and direct worker writes to `.swarmz/{manifest,tasks,events}.json*`, and `{"decision":"allow"}` on in-lease edits or non-swarm repos.
3. `post-tool-audit.mjs` records `tool_step` events in `.swarmz/events.jsonl` when a run is active and always emits `{}` on stdout (exit `0`).
4. `stop-verify-gate.mjs` emits `{"decision":"allow"}` unconditionally when `continuationActive === true` and `{"decision":"continue","reason":"..."}` only on unverified normal stops (`NO_TOOL_CALL`).
5. `node scripts/doctor.mjs` exits `0` on a valid repository layout and exits `1` with actionable diagnostics when a hook outputs snake_case JSON, `hooks.json` is misplaced under `hooks/hooks.json`, or `plugin.json` contains unknown top-level keys.
- **Automated tests in `tests/doctor.test.mjs`:**
  - `doctor: passes with exit 0 on valid repo layout and root hooks.json`
  - `doctor: fails when hooks.json is misplaced at hooks/hooks.json instead of root`
  - `doctor: fails with actionable message when a hook emits snake_case JSON keys`
  - `doctor: rejects unknown top-level keys in plugin.json under --check-plugin`
  - `hooks/pre-tool-lease-guard: allows in-lease path and denies out-of-lease and raw .swarmz/ writes (exit 0)`
  - `hooks/post-tool-audit: appends tool_step event and outputs {}`
  - `hooks/stop-verify-gate: returns allow unconditionally when continuationActive is true`
  - `hooks/stop-verify-gate: returns continue for unverified NO_TOOL_CALL stop`
- **Verification commands:**
  ```bash
  node --test tests/doctor.test.mjs
  node scripts/doctor.mjs
  ```

---

## 5. Cross-Phase Contracts Exported to Phase 4

Phase 4 (`P4-F01`–`P4-F06`) consumes these exact Phase 3 contracts without modifying them:
- **Idempotent Control API (`P3-F01`):** `daemon/mcp-bridge.mjs` forwards `swarmz_control` calls to `POST /api/v1/control` with `source: 'studio_mcp'`, `idempotency_key`, and `expected_revision`, and forwards `swarmz_save_ui_state` to `PUT /api/v1/ui-state`.
- **Read-Only Remote Flag (`P3-F02`):** `capabilities.read_only_remote` schema in `GET /api/v1/snapshot` remains unchanged for MCP clients.
- **Trusted Chrome Separation (`P3-F03`):** `SteeringBar.tsx` and `InspectorDrawer.tsx` render identically inside the Phase 4 single-file MCP bundle (`ui/dist/mcp/app.html`).
- **Guardrails Module (`P3-F04`, `P3-F05`):** `antigravity-swarm.mjs` and `antigravity-workflow.mjs` reuse `evaluateStalls()`, `evaluateBudget()`, `detectQuotaError()`, `resolveRoleRoute()`, and `evaluateRepairDecision()` directly.
- **Root `hooks.json` & Doctor (`P3-F06`):** `scripts/doctor.mjs --check-plugin` serves as Phase 4's manifest/hook/MCP naming gate (`P4-F01`, `P4-F06`).
