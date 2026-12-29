# `swarmz` Implementation Roadmap

> **Status:** Engineering-Ready Build Plan (v1.1 — aligned with locked `/grill-me` decisions)
> **Companion Docs:** [`04-swarmz-architecture.md`](./04-swarmz-architecture.md) · [`06-decisions-adr.md`](./06-decisions-adr.md)
> **Execution Strategy:** Cross-harness **CLI-first** vertical slices delivering usable value at the end of every phase — starting with the portable skill, `.swarmz/` protocol & 4-CLI headless runner, adding the read-only **4-view Swarmz Live Studio**, layering authenticated steering, opt-in `--remote-readonly` LAN viewing & guardrails, and finishing with the secondary Antigravity Plugin/MCP App bridge.

---

## Phase Dependency Overview

```mermaid
flowchart LR
  P1["Phase 1\nCore Skill, .swarmz/ &\n4-CLI Headless Runner"] --> P2["Phase 2\nRead-Only 4-View\nSwarmz Live Studio"]
  P2 --> P3["Phase 3\nSteering, --remote-readonly\n& Reliability Guardrails"]
  P3 --> P4["Phase 4 (Secondary)\nAntigravity Plugin /\nMCP App Bridge"]
```

---

## Phase 1: Core Skill, `.swarmz/` State Protocol & Primary 4-CLI Runner

**Objective:** Deliver a fully functional, zero-UI, **cross-harness CLI-first** `swarmz` skill backed by the single-writer `.swarmz/` contract, DAG validator, file-lease checker, `git worktree` helper, and **primary headless runner supporting all 4 CLI drivers (`claude`, `codex`, `gemini`, `opencode`)** with heterogeneous role routing and optional `tmux` attach ([ADR-001](./06-decisions-adr.md#adr-001-cross-harness-cli-first-primary-target), [ADR-002](./06-decisions-adr.md#adr-002-headless-cli-subprocesses--optional-tmux-attach)).

**Entry Prerequisites:** Node.js `>= 20`, `git` with `worktree` support, repo test runner (`node --test`). Optional: `tmux` for attach fallback and any subset of `claude` / `codex` / `gemini` / `opencode` CLIs for live smoke testing.

### Deliverables & Exact File Paths
- **Skill & progressive-disclosure references:**
  - `skills/swarmz/SKILL.md` (admission gate, 5-topology selector, concise CLI workflow, relative links to `references/`)
  - `skills/swarmz/references/topologies.md`
  - `skills/swarmz/references/roles.md`
  - `skills/swarmz/references/state-contract.md`
  - `skills/swarmz/references/adapters.md`
  - `skills/swarmz/references/verification-and-safety.md`
  - `skills/swarmz/examples/supervisor-fanout.json`
  - `skills/swarmz/examples/spec-verifier.json`
- **Core state & orchestration libraries:**
  - `package.json` (zero-dependency core scripts, `node --test` harness)
  - `scripts/lib/state-store.mjs` (`writer.lock` w/ stale-lock recovery, atomic temp+`fsync`+`rename`, monotonic `seq` `O_APPEND` for `events.jsonl`, defensive truncated-line recovery, `expected_revision` CAS)
  - `scripts/lib/dag.mjs` (Kahn cycle check, wave computation, `blocked_upstream` fault-domain propagation, task state transitions)
  - `scripts/lib/leases.mjs` (POSIX path normalization, glob overlap matrix, `git diff --name-only` out-of-lease audit)
  - `scripts/lib/worktree.mjs` (`git worktree add/status/diff/remove`, `.git/info/exclude` setup for `.swarmz/`)
- **Primary cross-harness CLI runner & 4 driver profiles:**
  - `scripts/lib/adapters/base.mjs` (adapter contract)
  - `scripts/lib/adapters/cli-worktree.mjs` (headless subprocess launcher, heterogeneous per-role CLI routing, `pid` + optional `tmux` attach metadata, `steps_only` fallback)
  - `scripts/lib/adapters/drivers/claude.mjs` (`stream-json` parser + `cache_read_tokens` normalization)
  - `scripts/lib/adapters/drivers/codex.mjs` (JSON stream parser + usage normalization)
  - `scripts/lib/adapters/drivers/gemini.mjs` (JSON stream parser + usage normalization)
  - `scripts/lib/adapters/drivers/opencode.mjs` (JSON stream parser + usage normalization)
  - `scripts/swarmz.mjs` (CLI subcommands: `init`, `plan`, `run`, `claim`, `emit`, `artifact`, `verify`, `diff`, `attach`, `status`, `archive`)
- **Automated unit & concurrency tests:**
  - `tests/state-store.test.mjs`
  - `tests/dag-and-leases.test.mjs`
  - `tests/cli-drivers.test.mjs`

### Acceptance Criteria
1. `skills/swarmz/SKILL.md` is under 200 lines, has valid `name: swarmz` + third-person `description` YAML frontmatter, and enforces the 4-point admission gate before spawning.
2. Stress test firing 20 concurrent `swarmz claim` / `swarmz emit` subprocesses produces **zero** duplicate task owners, **zero** corrupted JSON files, and strictly monotonic `seq` values (`1..N`) in `.swarmz/events.jsonl`.
3. `dag.mjs` rejects cyclic `depends_on` graphs with exit code non-zero and isolates a failed node to *only* its transitive dependents while healthy siblings transition to `done`.
4. `leases.mjs` blocks overlapping concurrent file leases in the same wave when `isolation.mode === "inherit"`, permits them when isolated on separate branches/worktrees, and flags out-of-lease edits via `git diff`.
5. All 4 driver profiles (`claude`, `codex`, `gemini`, `opencode`) normalize sample `stream-json` fixtures into canonical `.swarmz/events.jsonl` events, extract `input`/`output`/`cache_read_tokens` when present, and degrade cleanly to `steps_only` when omitted.
6. Truncating the last line of `events.jsonl` does not crash `swarmz status`; reader keeps last-good state and emits a parse warning.
7. Running `swarmz init` adds `.swarmz/` to `.git/info/exclude` (leaving tracked `.gitignore` untouched).

### Verification Steps
- **Automated:** `node --test tests/state-store.test.mjs tests/dag-and-leases.test.mjs tests/cli-drivers.test.mjs` — asserts 0 failures, lock contention recovery, atomic rename, cycle rejection, lease overlap matrix, driver normalization across all 4 CLIs, and truncated-JSONL resilience.
- **Manual:**
  1. Copy `skills/swarmz/` into a scratch git repo and run `node scripts/swarmz.mjs init --topology supervisor-fanout --title "Smoke test"`.
  2. Load `skills/swarmz/examples/supervisor-fanout.json`, run `claim`, `emit`, `artifact`, and `verify` across two simulated worktrees (and optionally mix two installed CLIs via `cli-worktree.mjs`).
  3. Confirm `git status` in the repo root stays clean and `.swarmz/tasks.json`, `manifest.json`, `events.jsonl`, and `agents/*.json` match schemas in `04-swarmz-architecture.md` Section 4.4.

---

## Phase 2: Live Read-Only 4-View "Swarmz Live Studio"

**Objective:** Build the portable loopback daemon and read-only **unified 4-view Swarmz Live Studio** ([ADR-003](./06-decisions-adr.md#adr-003-unified-4-view-swarmz-live-studio)) with sub-250 ms SSE push, **Mission-Control Stage**, **Living Pixel-Workspace**, **Kanban & Diffs**, **Graph & Replay** (with GIF89a export for both Graph and Living Workspace), and optional sandboxed Narrator preview.

**Entry Prerequisites:** Phase 1 complete and passing tests; Vite + React + TypeScript toolchain configured under `ui/`.

### Deliverables & Exact File Paths
- **Daemon (read-only surface first):**
  - `daemon/server.mjs` (binds strictly to `127.0.0.1` by default; `GET /`, static `ui/dist/web/`, `GET /api/v1/snapshot`, `GET /api/v1/events`, `GET /api/v1/diff`, `GET /api/v1/file` with `realpath()` containment, `GET /api/v1/stream` SSE broker driven by `fs.watch` + byte-offset tailing)
  - `scripts/swarmz.mjs` extended with `serve [--port 0] [--open]`
- **Shared 4-view Studio frontend (`ui/`):**
  - `ui/vite.config.ts` (`dist/web/` target ready; `dist/mcp/app.html` singlefile config stubbed for Phase 4)
  - `ui/index.html`
  - `ui/src/main.tsx` (shared SSE store + `1`–`4` keyboard view switcher)
  - `ui/src/transport/sse-client.ts` (reconnect with backoff, `Last-Event-ID` resume, degraded/stale stream indicator)
  - `ui/src/styles/tokens.css` (monochrome 4 px scale, `--sw-*` semantic vars, `animate-shimmer-text`, `prefers-reduced-motion`)
  - `ui/src/lib/theme.ts` (20 host token mappings + luminance `data-theme="light"|"dark"`)
  - `ui/src/views/OverviewStage.tsx` (View `1`: 3 s header, CLI driver badge, budget % bar incl. `cache_read_tokens` + `steps_only` fallback, urgency-ranked queue, `unverified`/`uncited` badges, optional Narrator slot)
  - `ui/src/views/LivingWorkspace.tsx` (View `2`: 2D animated pixel office/hive canvas with station transitions driven by real `.swarmz/events.jsonl` tool/state events, hover tooltips, speech bubbles, click-to-inspect)
  - `ui/src/views/KanbanDiffView.tsx` (View `3`: 5 columns `Queued → Running → Verifying → Ready to Merge → Done`, worktree badges, inline side-by-side worktree diffs)
  - `ui/src/views/GraphView.tsx` (View `4`: DAG wave view, Honeycomb Hive map with message beams, directed SVG Mentions graph, clickable `#seq` pills)
  - `ui/src/views/InspectorDrawer.tsx` (shared docked drawer: worktree badge, `+A / ~M / -D`, `out_of_lease` banner, escaped unified/side-by-side diff, check exit code + `verify.log` tail, filtered `#seq` stream)
  - `ui/src/views/ReplayControls.tsx` (Live pill, scrubber, `0.5×–8×` pacing, Replay Safety banner, `ui/src/lib/gif.ts` zero-dep GIF89a export for **Graph & Living Workspace**)
  - `ui/src/lib/narrator-host.ts` (optional untrusted AI-authored narrator `srcdoc` iframe host: `sandbox="allow-scripts"`, strict CSP, `sanitizeView`, 64 KB cap, user-activation gated `postMessage`, zero steering buttons inside iframe)
- **Tests:**
  - `tests/daemon-api.test.mjs` (read routes, SSE delta ordering, `Last-Event-ID` catch-up, `realpath()` traversal rejection, malformed trailing JSONL handling)

### Acceptance Criteria
1. Daemon binds exclusively to `127.0.0.1` by default and never listens on `0.0.0.0` or LAN interfaces.
2. Appending a new event to `.swarmz/events.jsonl` renders across all 4 views (`1`–`4`) within `< 250 ms` over SSE with zero polling requests while idle and zero extra fetches when switching views.
3. All `#seq` citation pills scroll to and highlight the referenced event, lazily fetching older slices when `seq` is outside the initial 200-event window.
4. `OverviewStage` visibly separates system facts (exit code, diff count, tokens, CLI driver) from agent prose and marks `[done]` posts without passing verification as **`unverified`**.
5. `LivingWorkspace` moves sprites between stations exclusively from real event state changes (idles cleanly when paused or `prefers-reduced-motion` is on) and opens `InspectorDrawer` on click.
6. `KanbanDiffView` places tasks accurately across all 5 columns and renders paged side-by-side worktree diffs safely (strictly escaped text).
7. Switching light/dark themes, resizing from `360 px` narrow column to `1440 px` split view, and enabling `prefers-reduced-motion` render with zero layout overflow or stuck animations.
8. Session replay accurately reconstructs task/agent/station states at any historical `#seq`, shows the paused Replay banner, and exports valid playable GIF89a files from both **Graph** and **Living Pixel-Workspace**.
9. Malicious `view.html` in `narrator-host.ts` is blocked by strict CSP and cannot access host DOM or steering controls.
10. Path traversal attempts (`../`, symlink escape) against `/api/v1/diff` and `/api/v1/file` return `403`.

### Verification Steps
- **Automated:**
  - `node --test tests/daemon-api.test.mjs`
  - `npm --prefix ui run build` (zero TypeScript/Vite errors)
- **Manual:**
  1. Run a synthetic event-replayer script appending 300 mixed events (heterogeneous CLI drivers, `usage_snapshot` with `cache_read_tokens`, `diff_updated`, unverified `board_post`, `verification_result`, `stall_alert`) while Studio is open.
  2. Switch between `1` Mission-Control, `2` Living Pixel-Workspace, `3` Kanban & Diffs, and `4` Graph & Replay; verify live shimmer, station movement, side-by-side diffs, `#seq` jump (`#12`), replay scrubbing (`#40` → Live), GIF export from both Graph and Living Workspace, and `360 px` mobile layout.
  3. Test a synthetic `view.html` containing `<script>fetch('http://127.0.0.1/...')</script>` in `narrator-host.ts` (confirm CSP blocks it and steering chrome stays isolated).
  4. Kill and restart daemon mid-session; verify SSE reconnects cleanly with no duplicated events.

---

## Phase 3: Bidirectional Steering, Opt-In LAN Read-Only Mode & Reliability Guardrails

**Objective:** Upgrade Swarmz Live Studio from read-only observer to **authenticated, audited steering console** (with **"Open in `tmux`"** escape hatch), add **opt-in `--remote-readonly` LAN viewer mode** ([ADR-010](./06-decisions-adr.md#adr-010-security-invariant-for-remote--lan-read-only-mode)), and wire deterministic guardrails (stall monitor, `PreToolUse` lease guard, `Stop` verify gate, bounded repair loops, budget circuit breakers, orphan recovery, and `scripts/doctor.mjs`).

**Entry Prerequisites:** Phase 2 complete and verified.

### Deliverables & Exact File Paths
- **Authenticated Control API, Opt-In LAN Read-Only & Steering UI:**
  - `daemon/auth.mjs` (256-bit CSPRNG token written mode `0600` to `.swarmz/daemon.token`, constant-time Bearer compare, strict `Host`/`Origin` validation)
  - `daemon/server.mjs` extended with `POST /api/v1/control`, `PUT /api/v1/ui-state`, `GET /api/v1/ui-state`, optional WebSocket upgrade `/ws` for raw CLI output tailing, and **`--remote-readonly [--bind <addr>]`** (Bearer-gated `GET`/SSE; router-level `403` block on all `POST`/`PUT`/`PATCH`/`DELETE`)
  - `scripts/swarmz.mjs` `serve` extended with `--remote-readonly` and `--bind <addr>`
  - `ui/src/views/SteeringBar.tsx` (tiered friction: 1-click pause/resume, inline audited steer defaulting to `next_turn`, confirmation modals for kill w/ dirty-file count, approve/reject merge, raise budget, retry from checkpoint; strict **Replay Safety Lock**; auto-disabled **`Read-Only Remote View`** state when daemon reports read-only mode)
  - `ui/src/views/InspectorDrawer.tsx` updated with **"Open in `tmux`"** / copy-attach command action ([ADR-004](./06-decisions-adr.md#adr-004-tiered-bidirectional-steering-without-in-browser-pty))
- **Reliability Guardrails & Hooks:**
  - `scripts/lib/guardrails.mjs` (tiered stall timers distinguishing `waiting_on_human` vs `deadlock` vs `orphaned`; `cache_read_tokens`-inclusive soft/hard budget caps; `max_attempts` `ralph` repair loop; HTTP `429`/quota regex detector)
  - `scripts/hooks/pre-tool-lease-guard.mjs` (camelCase protojson `PreToolUse` hook denying out-of-lease writes)
  - `scripts/hooks/post-tool-audit.mjs` (`PostToolUse` hook appending `tool_step` events)
  - `scripts/hooks/stop-verify-gate.mjs` (`Stop` hook checking `continuationActive` before returning `decision: "continue"`)
  - `hooks.json` (placed at plugin root)
  - `scripts/doctor.mjs` (validates hook schemas, `plugin.json`, MCP naming, `git worktree`, `.swarmz/` writability, Node version)
- **Tests:**
  - `tests/guardrails.test.mjs`
  - `tests/daemon-api.test.mjs` extended for auth/CSRF/idempotency/conflict tests
  - `tests/doctor.test.mjs`

### Acceptance Criteria
1. Every `POST /api/v1/control` and `PUT /api/v1/ui-state` call without a valid Bearer token, or with a mismatched `Origin`/`Host`, returns `401`/`403` and leaves `.swarmz/control.jsonl` untouched.
2. In **`--remote-readonly`** mode, `GET`/SSE routes reject missing/invalid Bearer tokens (`401`), and **every mutating route (`POST`/`PUT`/`PATCH`/`DELETE`) returns `403 Forbidden` at the router level even with a valid Bearer token** ([ADR-010](./06-decisions-adr.md#adr-010-security-invariant-for-remote--lan-read-only-mode)).
3. Duplicate `idempotency_key` submissions are ignored cleanly (`deduplicated: true`); stale `expected_revision` returns `409 Conflict` with the current revision.
4. Scrubbing replay backward visibly locks/disables all steering buttons; attempts to bypass return a client-side guard error.
5. Budget circuit breaker pauses new dispatches at 100% of `max_total_tokens` (explicitly counting `cache_read_tokens`) or `max_cost_usd`, creates a `budget_exceeded` `hitl_gate`, and preserves every healthy worktree.
6. Stall monitor triggers amber warning → single nudge → `orphaned` classification without firing false alerts on tasks waiting at `hitl_gate`.
7. Repair loop stops after `max_attempts` (default `2`) and escalates to `hitl_gate`; `stop-verify-gate.mjs` never emits `continue` when `continuationActive === true`.
8. `node scripts/doctor.mjs` passes with exit code `0` on a valid layout and fails with actionable diagnostics when a hook emits snake_case JSON or `hooks.json` is misplaced.

### Verification Steps
- **Automated:** `node --test tests/guardrails.test.mjs tests/daemon-api.test.mjs tests/doctor.test.mjs`
- **Manual:**
  1. Test cross-origin `POST` from `curl -H "Origin: https://evil.example"` (confirm `403`).
  2. Start daemon with `--remote-readonly`, verify valid-token `GET /api/v1/snapshot` succeeds while valid-token `POST /api/v1/control` returns `403` and Studio renders **`Read-Only Remote View`**.
  3. Double-click **Approve Merge** rapidly in Studio (confirm single `control.jsonl` entry and single `control_applied` event).
  4. Trigger a deliberate failing test check with `max_attempts: 2` (confirm bounded retry then `hitl_gate` escalation).
  5. Simulate a crashed worker PID in `.swarmz/agents/worker-x.json` (confirm Studio displays `orphaned` with 1-click **Requeue / Kill** and **"Open in `tmux`"** copy-attach command).

---

## Phase 4 (Secondary Integration): Antigravity Plugin / MCP App Bridge & Polish

**Objective:** Layer the optional **secondary Antigravity integration** ([ADR-001](./06-decisions-adr.md#adr-001-cross-harness-cli-first-primary-target)) onto the completed CLI-first core: package `swarmz` as a discoverable Antigravity plugin with a thin `@modelcontextprotocol/ext-apps` MCP App bridge and wire the native `swarm` and safe `run_workflow` adapters.

**Entry Prerequisites:** Phase 3 complete; `@modelcontextprotocol/ext-apps` and `vite-plugin-singlefile` installed for MCP build target.

### Deliverables & Exact File Paths
- **Antigravity Plugin Bundle:**
  - `plugin.json` (strict allowed top-level fields, 3 `suggestedPrompts`)
  - `mcp_config.json` (`swarmz_studio` server using `${PLUGIN_ROOT}` and `${PLUGIN_DATA}`)
  - `rules/AGENTS.md` (concise plain-markdown rule: never hand-edit `.swarmz/` directly; use `swarmz` CLI)
  - `assets/logo.svg` (`>=128×128`, transparent, high-contrast, ~10% margin)
  - `README.md` (user install guide for both `npx skills add` CLI-first mode and optional Antigravity plugin mode)
- **Thin MCP App Bridge & Single-File Build:**
  - `daemon/mcp-bridge.mjs` (registers `ui://swarmz/app.html`, `open_swarmz` with `aux_pane` [`hideFloatingComposer: true`] & `global` entrypoints, plus `visibility: ["app"]` tools: `swarmz_get_snapshot`, `swarmz_get_events`, `swarmz_get_diff`, `swarmz_control`, `swarmz_save_ui_state`)
  - `ui/src/transport/mcp-client.ts` (`App` handshake before handlers, `applyHostStyleVariables` + `onhostcontextchanged`, capability-gated `sendMessage`/`updateModelContext`, `com.google.antigravity/toggle-aux-pane` w/ `-32601` fallback)
  - `ui/vite.config.ts` producing `ui/dist/mcp/app.html` (< 10 MiB self-contained HTML)
- **Secondary Antigravity Runtime Adapters:**
  - `scripts/lib/adapters/antigravity-swarm.mjs` (maps `.swarmz/` tasks/controls ↔ native `swarm` posts/members/model switches)
  - `scripts/lib/adapters/antigravity-workflow.mjs` (branch-preserving, non-fail-fast `run_workflow` template + external retry/budget tracking)

### Acceptance Criteria
1. `ui/dist/mcp/app.html` builds as one self-contained HTML file well under 10 MiB with zero external script/style URLs (passes strict `default-src 'none'` CSP).
2. Installing/symlinking the repo under `~/.gemini/config/plugins/swarmz/` exposes `swarmz` skill, `swarmz_swarmz_studio` MCP server, root `hooks.json`, and `Swarmz` in both the side pane **`+`** menu and left sidebar.
3. Opening `Swarmz` via `aux_pane` works with `{}` empty arguments, hides the floating composer overlay, syncs live light/dark host theme changes immediately, and opens workspace files in side-pane tabs via `toggle-aux-pane`.
4. Opening `Swarmz` via `global` sidebar cleanly hides conversation-only buttons (`sendMessage`, `updateModelContext`) based on `app.getHostCapabilities()`.
5. Reloading/closing the MCP App frame loses **zero** steering drafts or filters (eagerly persisted via `swarmz_save_ui_state`).
6. Large diffs (> 1 MiB) load via paged `swarmz_get_diff` calls without hitting Antigravity's 1 MiB `CallToolResult` cap.
7. Cross-harness smoke test passes in skill-only mode using `cli-worktree.mjs` + standalone browser (`http://127.0.0.1:<port>`) with zero Antigravity host present.

### Verification Steps
- **Automated:**
  - `npm --prefix ui run build:mcp` + assertion checking bundle size `< 10 MiB` and zero external `http(s)://` script/link tags.
  - `node scripts/doctor.mjs --check-plugin` validating `plugin.json`, `mcp_config.json`, `hooks.json`, and `logo.svg`.
  - Integration test spawning `daemon/mcp-bridge.mjs` over stdio verifying JSON-RPC `resources/read` (`text/html;profile=mcp-app`), `tools/list` (`visibility: ["app"]` set correctly), and paged `swarmz_get_diff`.
- **Manual:**
  1. Run a real 3-agent `supervisor-fanout` swarm inside Antigravity using `antigravity-swarm` adapter with `Swarmz` open in `aux_pane`; toggle Antigravity theme light ↔ dark; steer one worker inline; click a file path to confirm `toggle-aux-pane` opens it.
  2. Open `Swarmz` from the global left sidebar; verify no broken `sendMessage` buttons appear.
  3. In a clean terminal outside Antigravity, launch a 2-worker `cli-worktree` run + `swarmz serve --open` and confirm full live SSE, diff review, approval gate, and clean worktree removal.

---

## Cross-Phase Verification Matrix

| Layer | Test Command / Gate | First Enforced |
| :--- | :--- | :--- |
| State atomicity, locking, CAS, truncated JSONL | `node --test tests/state-store.test.mjs` | Phase 1 |
| DAG cycles, wave scheduling, lease overlap, fault isolation | `node --test tests/dag-and-leases.test.mjs` | Phase 1 |
| 4-CLI `stream-json` parsing & usage normalization | `node --test tests/cli-drivers.test.mjs` | Phase 1 |
| Daemon read routes, SSE deltas, path traversal | `node --test tests/daemon-api.test.mjs` | Phase 2 |
| UI 4-view web build + TypeScript strict check | `npm --prefix ui run build` | Phase 2 |
| Auth/CSRF, `--remote-readonly` 403 block, idempotency, Replay Lock, stalls, budgets, repair cap | `node --test tests/guardrails.test.mjs tests/daemon-api.test.mjs` | Phase 3 |
| Hook protojson schemas & plugin manifest lint | `node scripts/doctor.mjs` | Phase 3 |
| MCP single-file bundle (<10 MiB, CSP-clean) & stdio RPC contract | `npm --prefix ui run build:mcp && node scripts/doctor.mjs --check-plugin` | Phase 4 |

---

## Risk Register

| ID | Risk | Likelihood / Impact | Early Signal | Concrete Mitigation | Phase |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **R1** | **Silent fail-open hooks** (`hooks.json` error/snake_case disables lease guard silently) | High / High | Out-of-lease files appear without hook denial log | Validate all hook stdout schemas in `scripts/doctor.mjs`; always run daemon/verifier `git diff --name-only` lease audit as hard backstop (defense in depth). | Phase 1 & 3 |
| **R2** | **Concurrent `.swarmz/` write races** (lost claims, torn JSONL lines) | Medium / High | JSON parse warnings, duplicate owners, regressed `seq` | Single-writer `writer.lock` + atomic temp/`fsync`/rename + `O_APPEND` monotonic `seq` + `expected_revision` CAS + stress test in CI. | Phase 1 |
| **R3** | **MCP App payload/lifecycle limits** (1 MiB `CallToolResult`, no teardown event, ephemeral origin) | High / Medium | Blank/partial view on large diffs; lost filters on reload | Page diffs/events via `visibility: ["app"]` tools (`limit <= 200`, chunked diffs); persist UI state eagerly via `swarmz_save_ui_state`; never rely on `localStorage`. | Phase 4 |
| **R4** | **Runaway token burn / hidden `cache_read_tokens`** | High / High | Burn rate spike, repeated identical test failures, HTTP `429` | Upfront admission gate; role-tiered model routing; count `cache_read_tokens` in budget totals; soft 75% warning + hard 100% auto-park; `max_attempts: 2` cap. | Phase 1 & 3 |
| **R5** | **`run_workflow` fail-fast destroys healthy sibling branches** | Medium / High | Missing branch/patch after 1 optional subtask errors | Wrap each parallel branch in fault-isolated `try/except` in `antigravity-workflow.mjs` and commit/export patches to named refs before returning. | Phase 4 |
| **R6** | **Orphaned background CLI/`tmux` workers** keep editing files after coordinator exits | Medium / High | Stale heartbeat with live OS `pid` and dirty worktree | Store `pid`/`tmux_pane`/`conversation_id` in `agents/<name>.json`; daemon reconciles liveness on reconnect and surfaces 1-click **Requeue / Kill**. | Phase 3 |
| **R7** | **Global plugin or MCP server name collisions** silently drop customization | Low / High | `swarmz` disappears from skill/MCP discovery | Prefix MCP key `swarmz_studio` (`swarmz_swarmz_studio`); warn on duplicate plugin `name` inside `scripts/doctor.mjs`. | Phase 4 |
| **R8** | **Prompt injection / hallucinated prose in narrator preview or agent summaries** | Medium / High | Uncited "all tests pass!" text tricks user into approving merge | Hard provenance split (`system` vs `agent` + `unverified`/`uncited` badges); sandbox any custom narrator HTML (`allow-scripts` only, strict CSP); keep steering controls exclusively in trusted chrome. | Phase 2 & 3 |
| **R9** | **Cross-platform locking & path differences** (Windows `git worktree`, advisory lock semantics, symlinks) | Medium / Medium | Lock errors or backslash lease mismatches on Windows | Normalize lease paths to POSIX `/` internally; use portable atomic `O_CREAT | O_EXCL` lockfile (with PID + stale-timeout reclaim) instead of Unix-only `flock` binary; test `realpath()` containment on Linux/macOS/Windows paths. | Phase 1 & 4 |
| **R10** | **Scope creep into factory-scale orchestration** (20–50 agents, Dolt, vector RAG, microVMs) | High / Medium | Heavy dependencies creeping into `package.json` | Enforce v1 non-goals strictly (2–8 agents, zero DB daemon, zero LLM proxy, no embedded PTY input). Reject new daemon dependencies unless a benchmark proves JSON/JSONL fails. | All |
| **R11** | **Opt-in `--remote-readonly` accidental write or unauthenticated LAN exposure** | Medium / High | Mutating route reachable on non-loopback interface or missing Bearer check | Default bind stays strictly `127.0.0.1`; `--remote-readonly` requires Bearer token on all `GET`/SSE routes, **hard-disables `POST`/`PUT`/`PATCH`/`DELETE` (`403` at router level)**, and is regression-tested in `tests/daemon-api.test.mjs`. | Phase 3 |

---

## Locked-In Decisions Summary

All open questions were resolved via `/grill-me` and formally recorded in [`06-decisions-adr.md`](./06-decisions-adr.md):

| ADR | Decision Area | Locked-In Choice |
| :--- | :--- | :--- |
| **ADR-001** | Target Harness | **Cross-harness CLI-first** (`claude`, `codex`, `gemini`, `opencode`); Antigravity is a **secondary Phase 4 adapter**. |
| **ADR-002** | CLI Worker Execution | **Headless `stream-json` subprocesses** by default + optional `tmux` attach + **heterogeneous CLI mixes** per role. |
| **ADR-003** | Primary UI Metaphor | **Combine all 4 views** in Swarmz Live Studio: `1` Mission-Control, `2` Living Pixel-Workspace, `3` Kanban & Diffs, `4` Graph & Replay. |
| **ADR-004** | Steering Depth | **Tiered Bidirectional Steering** + Replay Safety Lock + **"Open in `tmux`"** escape hatch (no embedded PTY input). |
| **ADR-005** | Isolation & Merge | Isolated **`git worktree`** (`.swarmz/worktrees/<task-id>`, `.git/info/exclude`) + **file leases** + **human-approved merge gate** (`require_hitl_for_merge: true`, `allow_auto_worktree_cleanup: false`). |
| **ADR-006** | Verification & Retry | **Dual Gate** (automated `exit_code == 0` + optional independent Verifier) + bounded repair (`max_attempts: 2`) → `hitl_gate`. |
| **ADR-007** | Budget & Routing | **Soft warn (75%) + hard auto-pause (100%, incl. `cache_read_tokens`)** + role-based CLI/model routing + `steps_only` fallback. |
| **ADR-008** | Tech Stack | **Node.js `>=20` (ESM, zero core deps)** + **React + TypeScript + Vite** (dual `web` + singlefile MCP builds). |
| **ADR-009** | v1 Extended Scope | **All 5 included in v1:** 4 CLI drivers (P1), Replay + GIF89a for Graph & Living Workspace (P2), sandboxed Narrator iframe (P2/P3), opt-in `--remote-readonly` LAN viewer (P3), Antigravity plugin/MCP App bridge (P4). |
| **ADR-010** | Remote Security Invariant | Default bind strictly `127.0.0.1`; `--remote-readonly` requires Bearer token and hard-disables `POST`/`PUT`/`PATCH`/`DELETE` (`403`). |
