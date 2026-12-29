# `swarmz` System Architecture

> **Status:** Engineering-Ready Design Specification (v1.1 — aligned with locked `/grill-me` decisions)
> **Canonical Naming:** Skill & package **`swarmz`** · Runtime state directory **`.swarmz/`** · Hybrid interactive UI **"Swarmz Live Studio"**
> **Grounded In:** [`01-opensource-swarm-research.md`](./01-opensource-swarm-research.md) · [`02-interactive-ui-research.md`](./02-interactive-ui-research.md) · [`03-gap-analysis-and-strategy.md`](./03-gap-analysis-and-strategy.md) · [`06-decisions-adr.md`](./06-decisions-adr.md) · Antigravity `agy-customizations` (`skills.md`, `plugins.md`, `hooks.md`, `mcp_servers.md`) & `mcp-app-development`

---

## 1. Architectural Summary

`swarmz` is a **cross-harness, CLI-first** multi-agent orchestration system ([ADR-001](./06-decisions-adr.md#adr-001-cross-harness-cli-first-primary-target)) that closes the gap between portable `SKILL.md` packs, `git worktree` workspace orchestrators, stateful DAG frameworks, and read-only observers by layering **one single-writer `.swarmz/` state & event contract** beneath two thin interfaces:

1. **A progressive-disclosure `SKILL.md` orchestration plane** optimized for terminal coding CLIs (**Claude Code, Codex, Gemini CLI, OpenCode**) spawned as **headless `stream-json` subprocesses** with optional `tmux` attach and **heterogeneous per-role CLI/model routing** ([ADR-002](./06-decisions-adr.md#adr-002-headless-cli-subprocesses--optional-tmux-attach), [ADR-007](./06-decisions-adr.md#adr-007-soft-warn-hard-auto-pause-budget--role-based-routing)). Antigravity's native `swarm` / `invoke_subagent` / `run_workflow` primitives plug in as a **secondary Phase 4 adapter**.
2. **Swarmz Live Studio**, a **unified 4-view Hybrid interactive UI** ([ADR-003](./06-decisions-adr.md#adr-003-unified-4-view-swarmz-live-studio)) combining **Mission-Control Stage**, **Living Pixel-Workspace**, **Kanban & Diffs**, and **Graph & Replay** over one shared SSE store. It is served by a hardened `127.0.0.1` loopback daemon (with **opt-in `--remote-readonly` LAN viewer mode**, [ADR-010](./06-decisions-adr.md#adr-010-security-invariant-for-remote--lan-read-only-mode)) plus an optional thin **Antigravity MCP App bridge** (`ui://swarmz/app.html` via `@modelcontextprotocol/ext-apps`) in Phase 4.

**Sweet-spot target (v1):** 2–8 concurrent agents, cross-harness CLI-first, zero external database daemons, BYO-harness/BYO-model, and human-in-the-loop authority as the final merge ratchet.

### High-Level System Architecture

```mermaid
flowchart TB
  subgraph Host["Primary CLI Harnesses & Secondary Host"]
    User["User Request"] --> Skill["skills/swarmz/SKILL.md\n(Admission Gate + Topology Selector)"]
    Skill -. "lazy-load" .-> Refs["references/\n(Topologies, Roles, Schemas, Checklists)"]
    Skill --> Engine["Orchestration Engine\n(DAG Planner + Adapter Router)"]
  end

  subgraph Adapters["Runtime Adapters (CLI-First)"]
    A1["portable-cli-worktree (PRIMARY)\n(claude · codex · gemini · opencode\nstream-json + git worktree + tmux attach)"]
    A2["antigravity-swarm (Phase 4)\n(native swarm + swarm_wait)"]
    A3["antigravity-subagent (Phase 4)\n(invoke_subagent)"]
    A4["antigravity-workflow (Phase 4)\n(run_workflow wrapper)"]
  end

  subgraph State["Single-Writer .swarmz/ Contract (Source of Truth)"]
    Lock["writer.lock + Atomic Rename"]
    Manifest["manifest.json"]
    Tasks["tasks.json\n(DAG + Leases + Gates)"]
    Events["events.jsonl\n(Append-Only Monotonic seq)"]
    Agents["agents/<name>.json\n(Status + Heartbeat + Usage)"]
    Control["control.jsonl\n(Idempotent Steering Queue)"]
    Artifacts["artifacts/ & worktrees/"]
  end

  subgraph Daemon["Local Daemon (127.0.0.1 default; opt-in --remote-readonly)"]
    Writer["Serialized State Writer\n(CAS + idempotency_key)"]
    Watcher["File Watcher + SSE/WS Broker"]
    Guard["Guardrails Engine\n(Stall / Lease / Budget / Verify)"]
    API["Token-Auth REST API\n(403 writes on --remote-readonly)"]
  end

  subgraph UI["Swarmz Live Studio (Unified 4-View Hybrid UI)"]
    Web["Portable Web App\n(Mission-Control · Living Pixel ·\nKanban/Diffs · Graph/Replay + Narrator)"]
    MCP["Thin MCP App Bridge (Phase 4)\n(ui://swarmz/app.html, visibility: app)"]
  end

  Engine --> A1 & A2 & A3 & A4
  A1 & A2 & A3 & A4 -- "events / usage / artifacts" --> Writer
  Writer --> Lock --> Manifest & Tasks & Events & Agents & Artifacts
  Guard --> Writer
  Watcher --> API
  Events & Tasks & Agents & Manifest --> Watcher
  API -- "SSE push / REST" --> Web
  Web -- "Bearer POST /control (loopback only)" --> API
  API <--> MCP
  MCP -- "callServerTool / sendMessage / toggle-aux-pane" --> Host
  API -- "append command" --> Control
  Control -- "consume & ack" --> Writer
  Control -. "dispatch nudge / pause / kill" .-> Engine
```

---

## 2. Target Directory & Packaging Structure

`swarmz` ships as a **standalone, portable skill repository** that can be installed in two ways without duplicating core logic:

1. **Skill-only mode (cross-harness):** Copy or install `skills/swarmz/` via `npx skills add` or place it under `.agents/skills/swarmz/` (workspace) or `~/.gemini/config/skills/swarmz/` (global).
2. **Full Antigravity Plugin mode:** Install the root directory as `~/.gemini/config/plugins/swarmz/` (or `.agents/plugins/swarmz/`). All Antigravity-specific packaging (`plugin.json`, `mcp_config.json`, root `hooks.json`, `rules/AGENTS.md`, `assets/logo.svg`) wraps the exact same `skills/swarmz/`, `scripts/`, and `ui/` code.

```text
swarmz/                                    # Repo root & Antigravity plugin dir (<dir> = "swarmz")
├── plugin.json                            # Optional Antigravity plugin manifest (strict allowed keys only)
├── mcp_config.json                        # Optional MCP server config (namespaced "swarmz_studio")
├── hooks.json                             # Optional lifecycle hooks (MUST live at plugin root for native discovery)
├── README.md                              # Human-facing install/usage guide (never injected into agent context)
├── package.json                           # Node >=20 workspace scripts (daemon, ui, mcp, tests)
├── assets/
│   └── logo.svg                           # >=128x128 transparent high-contrast icon, ~10% margin
├── rules/
│   └── AGENTS.md                          # Thin always-on rule (only when plugin enabled): no raw edits to .swarmz/
├── skills/
│   └── swarmz/
│       ├── SKILL.md                       # Concise entrypoint (~180 lines max): frontmatter, gate, selector, contract links
│       ├── references/                    # Lazy-loaded ONLY when needed (progressive disclosure)
│       │   ├── topologies.md              # 5 topology specs + DAG compilation templates
│       │   ├── roles.md                   # Coordinator, Worker, Verifier, Watchdog role briefs
│       │   ├── state-contract.md          # Canonical .swarmz/ JSON schemas + transition rules
│       │   ├── adapters.md                # Runtime adapter selection & host capability mapping
│       │   └── verification-and-safety.md # Lease checks, dual review gate, retry/budget policies
│       └── examples/
│           ├── supervisor-fanout.json     # Ready-to-copy manifest + tasks DAG example
│           └── spec-verifier.json         # Implementer + Verifier DAG example
├── scripts/
│   ├── swarmz.mjs                         # Unified CLI entrypoint (init, claim, emit, control, verify, serve, doctor)
│   ├── lib/
│   │   ├── state-store.mjs                # Single-writer lock, atomic temp+rename, monotonic seq, CAS checks
│   │   ├── dag.mjs                        # Cycle check, wave scheduler, fault-domain isolation
│   │   ├── leases.mjs                     # Glob normalization, overlap matrix, git-diff scope audit
│   │   ├── guardrails.mjs                 # Stall detector, budget/cache_read_tokens accounting, retry policy
│   │   ├── worktree.mjs                   # git worktree add/status/diff/cleanup wrapper
│   │   └── adapters/
│   │       ├── base.mjs                   # Adapter interface contract
│   │       ├── cli-worktree.mjs           # PRIMARY: headless stream-json subprocesses + git worktree + optional tmux attach
│   │       ├── drivers/                   # Built-in CLI driver profiles (heterogeneous mixes, ADR-002 / ADR-009)
│   │       │   ├── claude.mjs             # Claude Code stream-json + cache_read_tokens normalization
│   │       │   ├── codex.mjs              # Codex CLI JSON stream + usage normalization
│   │       │   ├── gemini.mjs             # Gemini CLI JSON stream + usage normalization
│   │       │   └── opencode.mjs           # OpenCode JSON stream + usage normalization
│   │       ├── antigravity-swarm.mjs      # SECONDARY (Phase 4): event/control mapper for native swarm
│   │       └── antigravity-workflow.mjs   # SECONDARY (Phase 4): safe branch-preserving run_workflow helper
│   ├── hooks/
│   │   ├── pre-tool-lease-guard.mjs       # PreToolUse hook (camelCase protojson stdout)
│   │   ├── post-tool-audit.mjs            # PostToolUse hook recording tool events
│   │   └── stop-verify-gate.mjs           # Stop hook (checks continuationActive to prevent loops)
│   └── doctor.mjs                         # Self-test: hook schemas, plugin.json, MCP naming, git, CLI drivers
├── daemon/
│   ├── server.mjs                         # 127.0.0.1 HTTP server (SSE/WS + Bearer POST control; opt-in --remote-readonly)
│   ├── auth.mjs                           # CSPRNG token generation, Origin/Host checks, constant-time compare
│   └── mcp-bridge.mjs                     # Phase 4 thin @modelcontextprotocol/ext-apps stdio server ("swarmz_studio")
├── ui/                                    # Shared frontend source ("Swarmz Live Studio" — unified 4-view shell)
│   ├── index.html                         # Single entry HTML
│   ├── vite.config.ts                     # Dual targets: web (dist/web/) & singlefile MCP (dist/mcp/app.html)
│   └── src/
│       ├── main.tsx                       # Auto-detects standalone HTTP vs MCP App host bridge
│       ├── transport/
│       │   ├── sse-client.ts              # Standalone EventSource + Bearer POST control client
│       │   └── mcp-client.ts              # @modelcontextprotocol/ext-apps App wrapper + host theme sync
│       ├── views/
│       │   ├── OverviewStage.tsx          # View 1: Mission-Control Stage (live cards, shimmer, budgets, queue)
│       │   ├── LivingWorkspace.tsx        # View 2: Living Pixel-Workspace (2D canvas office/hive, station anims)
│       │   ├── KanbanDiffView.tsx         # View 3: Kanban & Diffs (columns + inline side-by-side worktree diffs)
│       │   ├── GraphView.tsx              # View 4: Task DAG waves, Honeycomb Hive map, SVG Mention graph
│       │   ├── InspectorDrawer.tsx        # Shared docked drawer: worktree, diff, check log, #seq, "Open in tmux"
│       │   ├── SteeringBar.tsx            # Tiered-friction controls (trusted chrome only, Replay Lock, Read-Only guard)
│       │   └── ReplayControls.tsx         # Live pill, scrubber, speed 0.5x-8x, GIF89a export (Graph & Living)
│       ├── lib/
│       │   ├── gif.ts                     # Zero-dep GIF89a encoder (adapted from swarm_board pattern)
│       │   ├── narrator-host.ts           # Optional untrusted narrator srcdoc iframe host + sanitizeView
│       │   └── theme.ts                   # 20 host tokens -> --sw-* mapping + luminance scheme detection
│       └── styles/tokens.css              # Monochrome 4px-grid design tokens + prefers-reduced-motion
└── tests/
    ├── state-store.test.mjs               # Atomic writes, writer lock, concurrent claims, torn-line recovery
    ├── dag-and-leases.test.mjs            # Cycle detection, overlap checks, fault-domain isolation
    ├── cli-drivers.test.mjs               # Stream-json parsing & usage normalization across all 4 CLI drivers
    ├── guardrails.test.mjs                # Stall timers, cache_read_tokens budget cap, max_attempts escalation
    ├── daemon-api.test.mjs                # Loopback binding, --remote-readonly 403 block, Bearer/Origin, SSE replay
    └── doctor.test.mjs                    # Hook protojson camelCase validation & plugin.json linting
```

### Progressive Disclosure & Antigravity Packaging Rules

| Rule | Concrete Implementation in `swarmz` | Source Constraint |
| :--- | :--- | :--- |
| **Lean `SKILL.md` (< 200 lines)** | YAML frontmatter contains only lowercase hyphenated `name: swarmz` and a third-person trigger `description`. Body holds the admission gate, topology table, `.swarmz/` summary, and relative links to `references/*.md` and `scripts/swarmz.mjs`. | `agy-customizations/docs/skills.md` |
| **Strict `plugin.json` manifest** | Uses **only** documented top-level fields: `name`, `displayName`, `version`, `description`, `logo`, `suggestedPrompts` (exactly 3), `author`, `homepage`, `repository`. Unknown top-level keys are silently dropped by Antigravity. | `plugin/SKILL.md` |
| **Root-level `hooks.json`** | Native plugins do **not** run extension staging; `hooks.json` sits directly at the plugin root (`swarmz/hooks.json`) and references bundled scripts via relative paths (`./scripts/hooks/...`). | `agy-customizations/docs/plugins.md` & `hooks.md` |
| **Plugin env vars & namespacing** | `mcp_config.json` uses `${PLUGIN_ROOT}` and `${PLUGIN_DATA}` (substituted by host). Hook commands receive `PLUGIN_ROOT` and `PLUGIN_DATA` as process env vars (not substituted in command strings). MCP server key is prefixed **`swarmz_studio`** (namespaced by Antigravity as `swarmz_swarmz_studio`) to prevent global collisions. | `mcp-app-development/SKILL.md` & `hooks.md` |
| **Deduplication & precedence** | Workspace `.agents/skills/swarmz/` overrides global `~/.gemini/config/skills/swarmz/` cleanly; `scripts/doctor.mjs` warns if two discovered plugins claim `name: "swarmz"`. | `agy-customizations/SKILL.md` |

### Canonical `plugin.json` & `mcp_config.json`

```json
{
  "name": "swarmz",
  "displayName": "Swarmz",
  "version": "0.1.0",
  "description": "Adaptive multi-agent swarm orchestration with durable .swarmz/ state, file-lease isolation, verification gates, and Swarmz Live Studio.",
  "logo": "assets/logo.svg",
  "suggestedPrompts": [
    "Plan and run a parallel swarmz refactor with isolated worktrees and verification gates",
    "Open Swarmz Live Studio for the current .swarmz/ run and inspect blocked tasks",
    "Run swarmz doctor to verify hooks, file leases, and plugin configuration"
  ]
}
```

```json
{
  "mcpServers": {
    "swarmz_studio": {
      "command": "node",
      "args": ["${PLUGIN_ROOT}/daemon/mcp-bridge.mjs", "--data-dir", "${PLUGIN_DATA}"],
      "env": {
        "SWARMZ_UI_HTML": "${PLUGIN_ROOT}/ui/dist/mcp/app.html"
      }
    }
  }
}
```

---

## 3. Orchestration Engine & Adaptive Topologies

### 3.1 Mandatory Admission Gate ("Should This Be a Swarm?")

Before initializing `.swarmz/` or spawning any worker, `SKILL.md` executes a deterministic 4-point intake check:

1. **Independence:** Are there **≥ 2–3 discrete slices** that can progress in parallel or need an independent verifier context?
2. **File Separation:** Can concurrent code-writing slices run in isolated `git worktree` branches or hold disjoint declared file `leases`?
3. **Verifiable Done Criteria:** Does each slice have an objective check (command exit code, schema validation, or independent review rubric)?
4. **Net Efficiency:** Does expected parallel time saved (or isolation quality gained) outweigh coordination + token overhead?

If **any** check fails, `swarmz` **refuses fan-out** and executes as a single agent (or single sequential subagent) without spawning a swarm.

### 3.2 Five Adaptive Topologies (Single Unified DAG Contract)

Every topology compiles into the exact same `.swarmz/tasks.json` DAG and `.swarmz/events.jsonl` stream — no bespoke state format per pattern:

| Topology ID | Best For | Structure & DAG Shape | Coordination Pattern | Default Roles & Limits |
| :--- | :--- | :--- | :--- | :--- |
| **`supervisor-fanout`** | Independent feature slices, multi-module refactors, parallel audits | `plan` → parallel `[w1, w2, ... wn]` → `verify` → `integrate` | Coordinator dispatches bounded briefs; workers emit completion artifacts; coordinator integrates after verification. | 1 Coordinator + 2–6 Workers + 1 Verifier. `max_concurrency: 4`. |
| **`pipeline`** | Sequential stages requiring distinct contexts/models (spec → impl → test → docs) | `s1` → `s2` → `s3` → `s4` (each gated by artifact check) | Stage `k` consumes only stage `k-1`'s structured artifact (never raw chat history). | 1 Coordinator + 1 active Worker/stage + automated gate per edge. |
| **`peer-blackboard`** | Open-ended architecture/design research, root-cause investigation | Shared investigation graph; workers publish `#seq` findings to `events.jsonl` | Bounded peer exchange via `#seq` citations (`max_rounds: 3` per topic). Read-only by default; no shared file writes. | 1 Coordinator + 2–5 Researchers + 1 Synthesizer. |
| **`spec-verifier`** | High-risk bug fixes, security patches, strict spec implementation | `impl` → `spec_check` & `quality_check` → (`repair` loop ≤ `max_attempts`) → `hitl_approve` | Fresh `verifier` (separate context/model) audits diff + test exit code against acceptance criteria (`obra/superpowers` dual-gate + bounded `ralph` loop). | 1 Implementer + 1 Independent Verifier + HITL gate before merge. |
| **`claim-pool`** | Homogeneous batch work (e.g., migrating 12 files, triaging 10 failing tests) | Flat pool of independent leaf tasks `[t1..tN]` with pre-declared `leases` | Workers atomically claim the next ready task whose `leases` do not collide with active leases via `swarmz claim` (`writer.lock`). | 1 Coordinator (optional) + 2–6 interchangeable Workers + automated check per task. |

**Fault-Domain Isolation Rule:** Unlike fail-fast `parallel()`, a failed node marks **only its transitive dependents** as `blocked_upstream`. Independent sibling branches continue executing and persist their worktrees/artifacts until the user resolves the failure or requests cleanup.

### 3.3 Task State Machine

```mermaid
stateDiagram-v2
  [*] --> pending
  pending --> ready: all depends_on == done
  ready --> claimed: lease check passes (writer.lock)
  claimed --> running: worker started + heartbeat
  running --> paused: HITL pause OR budget soft/hard cap
  paused --> running: control resume / raise_budget
  running --> verifying: worker emitted artifact + diff
  verifying --> done: checks exit 0 & verifier pass (merge gate ok)
  verifying --> repair: check/verifier fail & attempts < max_attempts
  repair --> running: repair brief + error digest
  verifying --> hitl_gate: attempts == max_attempts OR merge approval required
  running --> hitl_gate: ambiguity / out-of-lease edit / quota 429
  hitl_gate --> running: control redirect / retry
  hitl_gate --> done: control approve
  hitl_gate --> failed: control reject / abort
  pending --> blocked_upstream: dependency failed
  claimed --> stalled: heartbeat timeout (watchdog nudge sent)
  running --> stalled: heartbeat timeout (watchdog nudge sent)
  stalled --> running: worker responded
  stalled --> orphaned: PID/handle gone or max nudges hit
  orphaned --> ready: operator requeue (clean lease)
  orphaned --> failed: operator kill
  failed --> [*]
  done --> [*]
```

### 3.4 Runtime Adapters (Pluggable Execution Layer — CLI-First)

| Adapter ID | Priority | Underlying Primitive | Isolation Mechanism | Steering / Wakeup | Telemetry Fidelity | Known Constraints & Mitigation |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`portable-cli-worktree`** | **Primary (v1 Phase 1)** | Headless CLI subprocesses via 4 built-in drivers (`claude`, `codex`, `gemini`, `opencode`) parsing structured JSON / `stream-json` — supports **heterogeneous mixes** routed by role + optional `tmux` attach fallback | `git worktree add` at `.swarmz/worktrees/<task-id>` on branch `swarmz/<run-id>/<task-id>` (excluded via `.git/info/exclude`) | Structured subprocess lifecycle + `control.jsonl` applied `next_turn` + optional `tmux` attach escape hatch | Full OS `pid`, stdout/stderr `stream-json` events, git diff, exit code; token/cost (`input` + `output` + `cache_read_tokens`) normalized per driver or `steps_only` fallback | Zero IDE dependency. Daemon tracks OS `pid` + optional `tmux` pane ID to detect and recover orphaned workers; drivers fall back to `tmux` wrapper if a CLI lacks streaming JSON. |
| **`antigravity-swarm`** | Secondary (Phase 4) | Native `swarm` (`add`, `post_message`, `swarm_wait`, `model`, `kill`) | `workspace: "share"` / `"branch"` (readers keep `"inherit"`) | Zero-token `swarm_wait` + `@name` doorbell; `model` switch on quota exhaustion | Transcript mtime, step summary, planner activity; tokens when host exposes | Native board is internal to `<appData>/brain/<conv>/.system_generated/swarm/`; bridge script mirrors structured milestones into `.swarmz/events.jsonl` and consumes `.swarmz/control.jsonl` into `@mention` posts. |
| **`antigravity-subagent`** | Secondary (Phase 4) | Native `invoke_subagent` | Fresh isolated subagent context; explicit file `leases` (shared tree unless worktree prepared) | Synchronous/async completion return + coordinator re-dispatch | Full tool/result summary; step counts | Best for `spec-verifier` and short read-only `peer-blackboard` tasks. Enforce strict non-overlapping `leases` before dispatching concurrent writers. |
| **`antigravity-workflow`** | Secondary (Phase 4) | Native `run_workflow` (Python script) | Ephemeral `share`/`branch` workspaces | Deterministic `parallel`/`pipeline`/`phase` + `schema` output | `tokens_used()` (counts `cache_read_tokens`) + `with_budget` | **Mitigates two native traps:** (1) `parallel()` is fail-fast → wrapper runs isolated `try/except` branches and exports git patches/branches before return; (2) `max_tokens` is checked post-turn (`0` on failed runs) → wrapper enforces per-attempt wall-time and retry caps externally. |

---

## 4. On-Disk `.swarmz/` State & Event Contract

### 4.1 Concurrency Model (Preventing the Beads SQLite+JSONL Failure Mode)

Concurrent multi-writer writes directly to JSON/JSONL files cause torn lines, lost claims, and silent overwrites. `swarmz` avoids both **dual-source SQLite+JSONL sync** and **heavyweight Dolt/DB servers** via a strict **single-writer contract**:

1. **Single Serialized Writer:** All mutations to `.swarmz/manifest.json`, `.swarmz/tasks.json`, `.swarmz/agents/<name>.json`, and `.swarmz/events.jsonl` go through `scripts/lib/state-store.mjs` (invoked by the daemon or via `swarmz` CLI).
2. **Cross-Process Lock (`writer.lock`):** Acquires an advisory exclusive lock (`O_CREAT | O_EXCL` lockfile with PID + mtime stale-lock recovery after 5 s; `flock` helper where available) before reading revision, mutating, and releasing.
3. **Atomic Snapshot Replacement:** `manifest.json`, `tasks.json`, and `agents/<name>.json` are written to `.<file>.tmp.<pid>.<rand>`, `fsync`ed, and atomically `rename()`d into place. Readers never observe partial JSON.
4. **Append-Only Monotonic Event Log:** `events.jsonl` is strictly append-only (`O_APPEND`) with monotonically increasing integer `seq` (`1, 2, 3...`), trailing `\n`, and byte-offset tracking so the daemon streams deltas without re-reading the whole file.
5. **Defensive Reader & Recovery:** If a crash truncates the final line of `events.jsonl`, the daemon logs a `parse_warning`, retains the last valid snapshot, ignores the incomplete trailing bytes, and surfaces a degraded-stream indicator in Swarmz Live Studio.
6. **Optimistic Concurrency & Idempotency:** Every mutating API call and `control.jsonl` entry carries `idempotency_key` and optional `expected_revision` (checked against `tasks.json.revision` / `manifest.json.revision`). Stale or duplicate commands return `409 Conflict` / `deduplicated: true` without corrupting state.
7. **Git Hygiene:** `swarmz init` adds `.swarmz/` to `.git/info/exclude` (local-only, never pollutes team `.gitignore` unexpectedly) or offers an opt-in tracked `archive/` copy. Completed runs archive under `.swarmz/runs/<run-id>/` when a new run starts.

### 4.2 Entity Relationships

```mermaid
erDiagram
  MANIFEST ||--o{ TASK : defines_dag
  MANIFEST ||--o{ AGENT : tracks
  MANIFEST ||--o{ EVENT : emits
  MANIFEST ||--o{ CONTROL_CMD : receives
  TASK ||--o{ TASK : depends_on
  TASK }o--o| AGENT : assigned_to
  TASK ||--o{ EVENT : logs_progress
  TASK ||--o| ARTIFACT : produces
  AGENT ||--o{ EVENT : posts
  CONTROL_CMD ||--o| EVENT : records_control_applied
```

### 4.3 Directory Layout Under `.swarmz/`

```text
.swarmz/
├── writer.lock                  # Ephemeral single-writer mutex (PID + timestamp)
├── manifest.json                # Run metadata, topology, adapter, budget policy, global revision
├── tasks.json                   # Task DAG, dependencies, file leases, verification & HITL gates
├── events.jsonl                 # Append-only monotonic seq event log (#seq source of truth)
├── control.jsonl                # Append-only HITL steering queue + ack events
├── agents/
│   └── <name>.json              # Per-agent live status, isolation/worktree, handle, heartbeat, usage
├── artifacts/
│   └── <task-id>/               # Compact completion packets, diff snapshots, check logs
│       ├── completion.json
│       └── verify.log
├── worktrees/                   # Isolated git worktrees (portable-cli-worktree adapter)
│   └── <task-id>/
├── ui-state.json                # Server-persisted UI prefs & steering drafts (survives MCP reload)
└── runs/                        # Archived prior runs (<run-id>/)
```

### 4.4 File Schemas & Exact JSON Examples

#### `.swarmz/manifest.json`

```json
{
  "schema_version": "1.0",
  "run_id": "run_20261230_auth_refactor",
  "revision": 14,
  "title": "Split auth middleware into JWT verifier and session guard",
  "status": "running",
  "topology": "supervisor-fanout",
  "adapter": "antigravity-swarm",
  "repo_root": "/abs/path/to/repo",
  "base_branch": "main",
  "base_commit": "a1b2c3d4e5f6",
  "created_at": "2026-12-30T01:00:00Z",
  "updated_at": "2026-12-30T01:06:12Z",
  "policy": {
    "max_concurrency": 4,
    "default_max_attempts": 2,
    "require_hitl_for_merge": true,
    "allow_auto_worktree_cleanup": false,
    "budget": {
      "max_total_tokens": 500000,
      "include_cache_read_tokens": true,
      "soft_warn_ratio": 0.75,
      "max_cost_usd": 4.00,
      "max_wall_seconds": 1800
    },
    "stall": {
      "warn_idle_seconds": 120,
      "nudge_idle_seconds": 240,
      "orphan_idle_seconds": 480
    }
  },
  "usage_totals": {
    "input_tokens": 64200,
    "output_tokens": 11850,
    "cache_read_tokens": 41200,
    "total_tokens": 117250,
    "cost_usd": 0.84,
    "telemetry_mode": "tokens_and_cost"
  }
}
```

> `telemetry_mode` is one of `"tokens_and_cost"`, `"tokens_only"`, or `"steps_only"` so the UI degrades cleanly when a CLI harness omits usage data.

#### `.swarmz/tasks.json`

```json
{
  "schema_version": "1.0",
  "run_id": "run_20261230_auth_refactor",
  "revision": 14,
  "updated_at": "2026-12-30T01:06:12Z",
  "tasks": [
    {
      "id": "t1-jwt-verifier",
      "title": "Extract stateless JWT verifier module",
      "wave": 1,
      "status": "verifying",
      "owner": "worker-jwt",
      "depends_on": [],
      "leases": ["src/auth/jwt.ts", "tests/auth/jwt.test.ts"],
      "isolation": {
        "mode": "branch",
        "branch": "swarmz/run_20261230/t1-jwt-verifier",
        "worktree_path": ".swarmz/worktrees/t1-jwt-verifier"
      },
      "attempts": 1,
      "max_attempts": 2,
      "verification": {
        "command": "npm test -- tests/auth/jwt.test.ts",
        "require_independent_verifier": true,
        "last_exit_code": 0,
        "last_checked_at": "2026-12-30T01:05:58Z",
        "verifier_verdict": "pending"
      },
      "hitl_gate": null,
      "artifact_path": ".swarmz/artifacts/t1-jwt-verifier/completion.json",
      "last_seq": 19,
      "updated_at": "2026-12-30T01:06:00Z"
    },
    {
      "id": "t2-session-guard",
      "title": "Implement session guard adapter",
      "wave": 1,
      "status": "running",
      "owner": "worker-session",
      "depends_on": [],
      "leases": ["src/auth/session.ts", "tests/auth/session.test.ts"],
      "isolation": {
        "mode": "branch",
        "branch": "swarmz/run_20261230/t2-session-guard",
        "worktree_path": ".swarmz/worktrees/t2-session-guard"
      },
      "attempts": 1,
      "max_attempts": 2,
      "verification": {
        "command": "npm test -- tests/auth/session.test.ts",
        "require_independent_verifier": true,
        "last_exit_code": null,
        "last_checked_at": null,
        "verifier_verdict": null
      },
      "hitl_gate": null,
      "artifact_path": null,
      "last_seq": 17,
      "updated_at": "2026-12-30T01:05:20Z"
    },
    {
      "id": "t3-wire-middleware",
      "title": "Wire new verifier and guard into HTTP middleware",
      "wave": 2,
      "status": "pending",
      "owner": null,
      "depends_on": ["t1-jwt-verifier", "t2-session-guard"],
      "leases": ["src/middleware/auth.ts", "tests/middleware/auth.test.ts"],
      "isolation": { "mode": "branch", "branch": null, "worktree_path": null },
      "attempts": 0,
      "max_attempts": 2,
      "verification": {
        "command": "npm test -- tests/middleware/auth.test.ts && npm run typecheck",
        "require_independent_verifier": true,
        "last_exit_code": null,
        "last_checked_at": null,
        "verifier_verdict": null
      },
      "hitl_gate": {
        "required_on": "pre_merge",
        "status": "none",
        "reason": null
      },
      "artifact_path": null,
      "last_seq": null,
      "updated_at": "2026-12-30T01:00:00Z"
    }
  ]
}
```

#### `.swarmz/events.jsonl` (Exact JSONL Line Examples)

Every line is a self-contained JSON object with monotonic `seq`, ISO-8601 `ts`, `type`, `actor`, optional `task_id`, `refs` (referenced `#seq` integers for clickable citation pills), `provenance` (`"system"` for hard facts vs. `"agent"` for LLM prose), and `data`.

```jsonl
{"seq":1,"ts":"2026-12-30T01:00:00Z","type":"run_started","actor":"coordinator","task_id":null,"refs":[],"provenance":"system","data":{"run_id":"run_20261230_auth_refactor","topology":"supervisor-fanout","adapter":"antigravity-swarm","task_count":3}}
{"seq":4,"ts":"2026-12-30T01:00:12Z","type":"task_claimed","actor":"worker-jwt","task_id":"t1-jwt-verifier","refs":[1],"provenance":"system","data":{"leases":["src/auth/jwt.ts","tests/auth/jwt.test.ts"],"branch":"swarmz/run_20261230/t1-jwt-verifier","attempt":1}}
{"seq":11,"ts":"2026-12-30T01:02:45Z","type":"tool_step","actor":"worker-jwt","task_id":"t1-jwt-verifier","refs":[4],"provenance":"system","data":{"tool":"edit_file","summary":"Editing src/auth/jwt.ts","path":"src/auth/jwt.ts","ok":true,"duration_ms":420}}
{"seq":14,"ts":"2026-12-30T01:04:01Z","type":"diff_updated","actor":"worker-jwt","task_id":"t1-jwt-verifier","refs":[11],"provenance":"system","data":{"added":2,"modified":0,"deleted":0,"files":["src/auth/jwt.ts","tests/auth/jwt.test.ts"],"out_of_lease":[]}}
{"seq":16,"ts":"2026-12-30T01:04:55Z","type":"usage_snapshot","actor":"worker-jwt","task_id":"t1-jwt-verifier","refs":[],"provenance":"system","data":{"input_tokens":31200,"output_tokens":6400,"cache_read_tokens":20100,"cost_usd":0.43,"model":"sonnet","budget_ratio":0.23}}
{"seq":18,"ts":"2026-12-30T01:05:58Z","type":"verification_result","actor":"system","task_id":"t1-jwt-verifier","refs":[14],"provenance":"system","data":{"kind":"command","command":"npm test -- tests/auth/jwt.test.ts","exit_code":0,"duration_ms":2140,"log_path":".swarmz/artifacts/t1-jwt-verifier/verify.log"}}
{"seq":19,"ts":"2026-12-30T01:06:00Z","type":"board_post","actor":"worker-jwt","task_id":"t1-jwt-verifier","refs":[14,18],"provenance":"agent","data":{"mentions":["verifier"],"kind":"artifact_handoff","text":"[done] Extracted verifyJwt() with RS256/HS256 allowlist. Tests pass (#18). Gotcha: callers must pass clockToleranceSec explicitly.","artifact_path":".swarmz/artifacts/t1-jwt-verifier/completion.json"}}
{"seq":20,"ts":"2026-12-30T01:06:30Z","type":"stall_alert","actor":"watchdog","task_id":"t2-session-guard","refs":[],"provenance":"system","data":{"state":"stalled","idle_seconds":245,"nudge_attempt":1,"reason":"No tool step or heartbeat for 245s"}}
{"seq":21,"ts":"2026-12-30T01:07:10Z","type":"hitl_requested","actor":"system","task_id":"t1-jwt-verifier","refs":[18,19],"provenance":"system","data":{"gate_id":"gate_01","gate_type":"pre_merge","severity":"normal","summary":"t1-jwt-verifier passed automated tests and verifier review; approve merge to base branch.","allowed_actions":["approve","reject","redirect"]}}
{"seq":22,"ts":"2026-12-30T01:07:42Z","type":"control_applied","actor":"human","task_id":"t1-jwt-verifier","refs":[21],"provenance":"system","data":{"cmd_id":"cmd_01","action":"approve","idempotency_key":"ui-8f3c1a2e","expected_revision":14,"result":"accepted"}}
{"seq":23,"ts":"2026-12-30T01:07:45Z","type":"task_done","actor":"system","task_id":"t1-jwt-verifier","refs":[18,19,22],"provenance":"system","data":{"verified_by":["command","verifier","human"],"merged_commit":"f9e8d7c6b5a4"}}
```

#### `.swarmz/agents/<name>.json`

```json
{
  "schema_version": "1.0",
  "name": "worker-jwt",
  "role": "worker",
  "model": "sonnet",
  "status": "verifying",
  "current_task_id": "t1-jwt-verifier",
  "activity": {
    "label": "Waiting on verifier review",
    "started_at": "2026-12-30T01:06:00Z",
    "is_active_step": false
  },
  "isolation": {
    "mode": "branch",
    "branch": "swarmz/run_20261230/t1-jwt-verifier",
    "worktree_path": ".swarmz/worktrees/t1-jwt-verifier",
    "dirty_files": { "added": 2, "modified": 0, "deleted": 0 }
  },
  "handle": {
    "adapter": "antigravity-swarm",
    "conversation_id": "conv-abc-123",
    "pid": null,
    "tmux_pane": null
  },
  "heartbeat_at": "2026-12-30T01:06:02Z",
  "last_seq": 19,
  "usage": {
    "input_tokens": 31200,
    "output_tokens": 6400,
    "cache_read_tokens": 20100,
    "cost_usd": 0.43,
    "steps": 14
  },
  "error": null
}
```

#### `.swarmz/control.jsonl` (HITL Steering Queue)

Every command is appended with a unique `cmd_id`, `idempotency_key`, and `expected_revision`. Status transitions (`queued` → `applied` | `conflict` | `rejected`) are mirrored as `control_applied` entries in `events.jsonl` — never by overwriting prior lines in `control.jsonl`.

```jsonl
{"cmd_id":"cmd_01","ts":"2026-12-30T01:07:41Z","source":"studio_web","actor":"human","action":"approve","target":{"task_id":"t1-jwt-verifier","gate_id":"gate_01"},"payload":{"note":"Looks clean, merge to main"},"expected_revision":14,"idempotency_key":"ui-8f3c1a2e"}
{"cmd_id":"cmd_02","ts":"2026-12-30T01:08:05Z","source":"studio_mcp","actor":"human","action":"steer","target":{"agent":"worker-session","task_id":"t2-session-guard"},"payload":{"instruction":"Use the explicit clockToleranceSec option added in #19","timing":"next_turn"},"expected_revision":15,"idempotency_key":"mcp-4b19d0aa"}
```

**Allowed `action` enum:** `pause`, `resume`, `steer`, `approve`, `reject`, `redirect`, `raise_budget`, `kill`, `retry_from_checkpoint`, `requeue_orphan`.

---

## 5. Guardrails & Reliability

### 5.1 Stall Monitor & Deadlock Prevention
- **Static intake validation:** `dag.mjs` runs Kahn's topological sort before launch; cyclic dependencies reject immediately.
- **Deterministic daemon timers first (zero LLM tokens):**
  1. `warn_idle_seconds` (default `120 s`): UI marks active row amber (`slow`).
  2. `nudge_idle_seconds` (default `240 s`): emits `stall_alert` + sends **1** automatic nudge (or wakes `@watchdog` on Antigravity native `swarm`).
  3. `orphan_idle_seconds` (default `480 s`): checks OS `pid` / `tmux` pane / conversation handle; distinguishes **`waiting_on_human`** (parked on open gate — never alerted as stuck), **`deadlock`** (all non-monitor agents parked with unfinished DAG nodes), and **`orphaned`** (dead coordinator or lost handle → UI shows 1-click **Attach / Requeue / Kill**).
- **Backoff & dormancy:** Watchdog caps nudges at 2 per stall episode before escalating to HITL banner and goes dormant when no tasks are `claimed`/`running`.

### 5.2 File-Lease Collision Check (Defense in Depth)
- **Pre-dispatch check (`leases.mjs`):** Normalizes POSIX paths and expands glob segments (`src/auth/**`, `package-lock.json`). Two tasks in the same wave may **only** run concurrently on a shared tree if their lease sets are mathematically disjoint. Overlapping leases either serialize into consecutive waves or require `isolation.mode: "branch" | "worktree"`.
- **Runtime `PreToolUse` hook (`scripts/hooks/pre-tool-lease-guard.mjs`):** Intercepts file-mutating tool calls, checks target path against the active agent's leases, and emits valid camelCase protojson `{"decision": "deny", "reason": "Path outside assigned lease [...]"}` on conflict.
- **Fail-open backstop:** Because Antigravity **user/workspace `hooks.json` hooks fail open** on timeout, error, or malformed JSON, the daemon/verifier **also** runs `git diff --name-only <base_commit>` after every task completes and flags any `out_of_lease` edits in `diff_updated` (`events.jsonl`) and the Verifier gate.

### 5.3 Independent Verifier Gate & Bounded Repair Loop
- A task **cannot** transition to `done` on agent prose alone (`[done]` posts without a passing `verification_result` render with an amber **`unverified`** badge in Swarmz Live Studio).
- **Dual-gate verification:**
  1. **Automated check:** Executes `task.verification.command` in the task's worktree; captures stdout/stderr to `.swarmz/artifacts/<task-id>/verify.log` and records exact `exit_code`.
  2. **Independent `verifier` agent (when `require_independent_verifier: true`):** Fresh context (optionally higher-tier model) receives **only** the task spec, compact artifact, `git diff`, and `verify.log` — checks spec compliance, missing edge cases, and suspicious test-assertion edits.
- **Bounded `ralph` repair loop:** On failure with `attempts < max_attempts` (default `2`), enters `repair` with the compact failure digest; on exhaustion, parks in `hitl_gate`.
- **`Stop` hook loop safety (`scripts/hooks/stop-verify-gate.mjs`):** Checks `continuationActive === true` before ever emitting `{"decision": "continue", "reason": "..."}` so a hook never traps an agent in an infinite stop loop.

### 5.4 Turn, Token & Cost Budgets
- **Continuous accounting:** Counts `input_tokens + output_tokens + cache_read_tokens` (matching Antigravity `run_workflow`'s `cache_read_tokens` semantics so heavy cached-prefix loops cannot hide) plus `cost_usd` when available, gracefully degrading to `steps_only` when omitted.
- **Soft & hard circuit breakers:**
  - `>= soft_warn_ratio` (default `0.75`): amber gauge + `budget_warning` event.
  - `>= 1.00` (tokens, cost, or `max_wall_seconds`): daemon pauses new dispatches, appends `hitl_requested` (`gate_type: "budget_exceeded"`), and preserves all healthy worktrees.
- **Role-tiered routing:** Strong reasoning models assigned to `coordinator` / `verifier`; faster/cheaper models to bounded `worker` tasks (`model` pinned per agent; quota `429` regex triggers auto-park + model-switch recommendation).

### 5.5 Self-Test (`scripts/doctor.mjs`)
Validates before runs: (1) `hooks.json` sits at plugin root and each hook returns valid camelCase protojson on a synthetic fixture, (2) `plugin.json` contains only allowed top-level keys, (3) no duplicate `swarmz` plugin/MCP names, (4) `git worktree` available and repo clean enough to branch, (5) `.swarmz/` writable & excluded via `.git/info/exclude`, and (6) Node `>= 20`.

---

## 6. Interactive UI Architecture — "Swarmz Live Studio"

### 6.1 Hybrid Transport & Bidirectional Control Flow

Swarmz Live Studio uses **one single frontend bundle** (`ui/src/`) compiled to two targets:
- `ui/dist/web/` — served directly by `daemon/server.mjs` on `http://127.0.0.1:<port>/` with **SSE push** (`GET /api/v1/stream`) and **Bearer-authenticated `POST` control routes** (`POST /api/v1/control`). Optional WebSocket upgrade (`ws://127.0.0.1:<port>/ws`) streams high-frequency raw CLI stdout/PTY output without saturating SSE.
- `ui/dist/mcp/app.html` — single self-contained HTML bundle (`vite-plugin-singlefile`, well under the 10 MiB MCP App limit) served as `ui://swarmz/app.html` by `daemon/mcp-bridge.mjs` over `@modelcontextprotocol/ext-apps`.

```mermaid
sequenceDiagram
  autonumber
  participant Worker as Worker / Adapter
  participant Store as .swarmz/ State Store
  participant Daemon as Loopback Daemon (127.0.0.1)
  participant Web as Browser Studio (SSE + REST)
  participant MCP as MCP App (ui://swarmz/app.html)
  participant Host as Antigravity Host

  Worker->>Store: emit event (writer.lock + append seq)
  Store-->>Daemon: fs.watch triggers byte-offset tail read
  Daemon-->>Web: SSE event: delta {seq, task, agent}
  MCP->>Daemon: callServerTool("swarmz_get_events", {since})
  Daemon-->>MCP: structuredContent delta (<1 MiB paged)

  Note over Web,MCP: User clicks "Steer" (Live mode only; Replay Lock enforced)
  Web->>Daemon: POST /api/v1/control (Bearer + Origin + idempotency_key + expected_revision)
  Daemon->>Store: verify revision & append control.jsonl
  Daemon->>Store: append events.jsonl (control_applied)
  Daemon-->>Web: 202 Accepted {cmd_id, revision}
  Store-->>Worker: dispatch steer instruction (next_turn)

  MCP->>Host: app.callServerTool("swarmz_control", payload) [visibility: app]
  Host->>Daemon: forward via stdio MCP bridge
  Daemon->>Store: verify revision & append control.jsonl
  MCP-->>Host: optional app.sendMessage() / toggle-aux-pane (fileView)
```

### 6.2 Unified 4-View Workspace & Shared Chrome ([ADR-003](./06-decisions-adr.md#adr-003-unified-4-view-swarmz-live-studio))

Swarmz Live Studio unifies **all four multi-agent visualization paradigms** inside one shell driven by the same live SSE event store, with instant keyboard switching (`1`–`4`), a persistent **3-second status & budget header** (`Active / Waiting / Blocked / Done`, budget % bar, Needs You count, Live/Replay/Read-Only Remote pill), and a **docked right Inspector Drawer**:

| Key / View | Speed Tier | Capabilities & Provenance Rules |
| :--- | :--- | :--- |
| **`1` Mission-Control Stage** (`OverviewStage.tsx`) | **3 s glance → 30 s triage** | Monochrome live agent cards (CLI driver badge, model, active tool/file shimmer phased to `Date.now() % 1925` on live step text *only*, step progress, diff counts, token/step budget bar) + optional compact ambient strip. **Urgency-ranked Attention Queue**: Approval Gates → Failure/Quota/Budget → Blocked/Stalled/Orphaned → Diff Ready → Active → Queued → Done. Every AI summary is labeled and shows amber `unverified`/`uncited` badges when `#seq` refs or check exit codes are missing. Hosts the optional sandboxed AI-authored **Narrator** preview (`sandbox="allow-scripts"`, strict CSP). |
| **`2` Living Pixel-Workspace — Linux Ops Arcade Bunker** (`LivingWorkspace.tsx`) | **Ambient glance** | Interactive 2D isometric **Linux Ops Arcade Bunker** canvas ([ADR-011](./06-decisions-adr.md#adr-011-signature-visual-identity--full-daemon-arcade-cabinet--linux-ops-arcade-bunker)): dark Kali/Linux server room fused with retro arcade cabinets, blinking rack LEDs, floor fiber cables pulsing `#00E5FF` cyan & `#FF2A6D` magenta, and horned pixel daemons (`#8B5CF6` mascot + CLI-colored mini-daemons) carrying glowing commit packets across 4 labeled stations (**Coding Desk**, **Test Bench**, **Verifier Table**, **Waiting Lounge**). Driven strictly by real `.swarmz/events.jsonl` transitions (zero decorative drift when paused/idle). Supports hover tooltips, `#seq` speech bubbles, click-to-open Inspector Drawer, replay scrubbing, and GIF89a export. |
| **`3` Kanban & Diffs** (`KanbanDiffView.tsx`) | **30 s triage → 3 min review** | Five task columns (**Queued → Running → Verifying → Ready to Merge → Done**, plus collapsible Failed/Blocked lane) with worktree branch tags, `out_of_lease` warning pills, and **inline side-by-side worktree diffs** paged lazily (well below the 1 MiB MCP App cap). Merge approvals stay gated behind explicit human confirmation (`require_hitl_for_merge: true`). |
| **`4` Graph & Replay** (`GraphView.tsx` + `ReplayControls.tsx`) | **30 s triage → Post-mortem** | Three switchable graph modes: **(a) DAG Waves** (dependencies, wave columns, lease overlap warnings, fault-domain status), **(b) Hive Honeycomb** (axial-spiral hex cells with progress arcs and animated message beams on new posts), **(c) Mentions SVG** (directed `@mention` counts, "Hide inactive", dashed `@all` toggle). Paired with the **Session Replay** scrubber (`start / back / play-pause / forward`, even vs real-time pacing, `0.5×–8×` speed, Live pill) and zero-dep **GIF89a export** covering both **Graph** and **Living Pixel-Workspace**. |
| **Shared Inspector Drawer & Steering Bar** (`InspectorDrawer.tsx`, `SteeringBar.tsx`) | **3 min deep dive & control** | Opens from any agent, card, pixel sprite, Kanban ticket, or graph node: isolation badge (`branch · shortPath`), dirty file counts (`+A / ~M / -D`), `out_of_lease` banner, escaped unified/side-by-side diff, verification command + exit code + `verify.log` tail, token/cost sparkline, filtered `#seq`/tool log stream, and an **"Open in `tmux`"** / copy-attach escape hatch (no embedded interactive PTY input, [ADR-004](./06-decisions-adr.md#adr-004-tiered-bidirectional-steering-without-in-browser-pty)). **Tiered-friction controls live strictly in trusted chrome:** *1-click* (Pause/Resume, Follow/Filter, Open Diff), *inline audited* (Steer defaulting to `next_turn`), *confirmed modal* (Approve/Reject Merge, Kill showing dirty file count, Raise Budget, Retry from Checkpoint). **Strict Replay Safety Lock** disables mutations whenever `replay != live`; **`--remote-readonly`** hides/disables controls with a `Read-Only Remote View` badge. |

### 6.3 Responsive Layout & Theming

- **Narrow (`360–520 px`, Antigravity `aux_pane` / mobile LAN viewer):** Single-column tabs (`1 Stage · 2 Ops Bunker · 3 Kanban · 4 Graph`), bottom-sheet Inspector Drawer, `hideFloatingComposer: true` on the `aux_pane` entrypoint so bottom controls never collide with the host composer.
- **Wide (`≥ 1024 px`, standalone desktop browser / `global` sidebar):** Three-pane split — left rail (workstreams, heterogeneous CLI workers, budget gauge), center canvas (active view `1`–`4`), right Inspector Drawer (diff, checks, `#seq` logs, `"Open in tmux"`, steering).
- **Signature Theme — Full Daemon Arcade Cabinet ([ADR-011](./06-decisions-adr.md#adr-011-signature-visual-identity--full-daemon-arcade-cabinet--linux-ops-arcade-bunker)):** Default theme (`data-theme="daemon-arcade"`) reflects `d43m0n1z3r`'s exact palette (`--bg: #060912`, `--panel: #0b0e18`, `--panel-2: #101829`, `--border: #24324f`, `--ink: #e6edf3`, `--muted: #8b949e`, `--cyan: #00e5ff`, `--magenta: #ff2a6d`, `--purple: #8b5cf6`, `--green: #39ff88`, `--yellow: #ffd166`), CRT cabinet bezel framing, chunky 2px pixel borders (`shape-rendering: crispEdges`), faint 48px tactical grid, whisper scanlines (`opacity: 0.035`), monospace-first typography with pixel-bitmap section titles, and **pure standard engineering copy** (no arcade slang on labels/buttons).
- **3-Mode Theme Switcher & Host Token Sync:** One-click header toggle switches between **`Daemon Arcade`** (default), **`Host Adaptive`** (syncs Antigravity's 20 host tokens via `applyHostStyleVariables` + `applyDocumentTheme` + `onhostcontextchanged` with luminance-based `light`/`dark` scheme), and **`Minimal Stealth`** (disables CRT scanlines & neon glows for distraction-free diff reading). Full keyboard nav (`1`–`4` view switch, `Arrow`/`Home`/`End` tabs, `Space` replay toggle, `Esc` close drawer) and `prefers-reduced-motion` support.

### 6.4 MCP App Tool Surface (`daemon/mcp-bridge.mjs`)

| Tool / Resource | Visibility | `_meta` / Constraints | Purpose |
| :--- | :--- | :--- | :--- |
| `ui://swarmz/app.html` | Resource | `text/html;profile=mcp-app`, `prefersBorder: false` | Single-file Studio UI bundle (< 10 MiB). |
| `open_swarmz` | `["model", "app"]` | `resourceUri: ui://swarmz/app.html`; entrypoints: `aux_pane` (`title: "Swarmz"`, `hideFloatingComposer: true`), `global` (`title: "Swarmz"`) | Accepts `{}` (all args optional); returns compact snapshot (< 1 MiB) + opens Studio. |
| `swarmz_get_snapshot` | `["app"]` | App-only; hidden from model | Fetches current `manifest`, `tasks`, `agents`, latest `seq` cursor, capabilities. |
| `swarmz_get_events` | `["app"]` | App-only; `since`, `beforeSeq`, `limit <= 200` | Paged event/board delta fetch (stays well below 1 MiB `CallToolResult` cap). |
| `swarmz_get_diff` | `["app"]` | App-only; `task_id`, `file?`, `offset?` | Returns paged git diff & `verify.log` tail for one task/file. |
| `swarmz_control` | `["app"]` | App-only; validates `idempotency_key` + `expected_revision` | Forwards HITL commands to `.swarmz/control.jsonl` via daemon store. |
| `swarmz_save_ui_state` | `["app"]` | App-only; eager persistence | Persists filters/drafts to `.swarmz/ui-state.json` (since MCP Apps have no `ui/resource-teardown` event and discard `localStorage`). |

**Capability gating:** Studio checks `app.getHostCapabilities()` before showing `sendMessage` or `updateModelContext` controls (both are absent in Antigravity `global` views).

### 6.5 Security & CSP Model

| Surface | Enforcement Mechanism |
| :--- | :--- |
| **Loopback daemon (`daemon/server.mjs`)** | Binds **strictly** to `127.0.0.1` by default (ephemeral port or `--port`, never `0.0.0.0`). Generates a 256-bit CSPRNG session token stored at mode `0600` (`.swarmz/daemon.token`, injected in launch URL fragment `#token=` or MCP bridge env). Every mutating route (`POST`/`PUT`) validates `Authorization: Bearer <token>` (constant-time compare), exact `Host`, and matching `Origin` header (rejecting cross-origin DNS-rebinding/CSRF requests with `403`). |
| **Opt-in Remote / LAN Read-Only Viewer (`--remote-readonly`, [ADR-010](./06-decisions-adr.md#adr-010-security-invariant-for-remote--lan-read-only-mode))** | Enabled **only** when `--remote-readonly` (with optional `--bind <addr>`) is explicitly passed. Requires valid Bearer token on all `GET` API and SSE routes, **hard-disables all mutating routes (`POST`/`PUT`/`PATCH`/`DELETE` return `403 Forbidden` at router level)** regardless of token validity, and renders a persistent `Read-Only Remote View` badge in Studio. |
| **MCP App default CSP** | Keeps strict `default-src 'none'` with **no** `connectDomains` needed by default (all reads/mutations go through auditable `app.callServerTool()` RPCs). Inline scripts/styles bundled cleanly; `data:`/`blob:` permitted for pixel sprites & GIF export. |
| **Optional narrator/AI HTML preview** | Untrusted `view.json` / `view.html` (≤ 64 KB each) validated by `sanitizeView` (closed enums, clamped strings, `file://` canonicalized inside repo/artifact root). Rendered in `srcdoc` with `sandbox="allow-scripts"` only (opaque origin) and CSP `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'`. Steering controls **never** render inside the sandbox. |
| **Diff & log rendering** | Strictly escaped text rendering (zero `dangerouslySetInnerHTML` on diffs, tool args, or agent markdown). |
| **Path traversal protection** | `/api/v1/diff`, `/api/v1/file`, and `verify.log` endpoints resolve symlinks with `realpath()` and enforce containment inside `repo_root` or `.swarmz/`. |
| **No-teardown / ephemeral storage resilience** | UI never depends on `localStorage`/`IndexedDB`; all steering drafts and filter prefs persist eagerly through `swarmz_save_ui_state` / `PUT /api/v1/ui-state`. |
