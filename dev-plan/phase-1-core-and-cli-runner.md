# Phase 1 Development Plan: Core Skill, `.swarmz/` State Protocol & Primary 4-CLI Runner

> **Phase:** 1 of 4 (Primary CLI-First Core)
> **Status:** Ready for Implementation
> **Target Runtime:** Node.js `>= 20.0.0` (ESM, zero core runtime dependencies), `git` with `worktree` support; optional `tmux` and any subset of `claude` / `codex` / `gemini` / `opencode` CLIs
> **Primary ADRs:** [`ADR-001`](../docs/06-decisions-adr.md#adr-001-cross-harness-cli-first-primary-target), [`ADR-002`](../docs/06-decisions-adr.md#adr-002-headless-cli-subprocesses--optional-tmux-attach), [`ADR-005`](../docs/06-decisions-adr.md#adr-005-isolated-git-worktrees--file-leases--human-merge-gate), [`ADR-006`](../docs/06-decisions-adr.md#adr-006-dual-verification-gate--bounded-auto-repair), [`ADR-007`](../docs/06-decisions-adr.md#adr-007-soft-warn-hard-auto-pause-budget--role-based-routing), [`ADR-008`](../docs/06-decisions-adr.md#adr-008-nodejs-20-esm-core--react--typescript--vite-studio), [`ADR-009`](../docs/06-decisions-adr.md#adr-009-v1-full-extended-scope)
> **Source Specs:** [`03-gap-analysis-and-strategy.md`](../docs/03-gap-analysis-and-strategy.md) · [`04-swarmz-architecture.md`](../docs/04-swarmz-architecture.md) · [`05-implementation-roadmap.md`](../docs/05-implementation-roadmap.md) · [`06-decisions-adr.md`](../docs/06-decisions-adr.md)

---

## 1. Phase 1 Overview

Phase 1 delivers a complete, zero-UI, **cross-harness CLI-first** `swarmz` runtime that runs independently of Antigravity or any browser studio. At the end of Phase 1, an operator or coding agent can install `skills/swarmz/`, pass the 4-point admission gate, compile any of the 5 adaptive topologies into a validated `.swarmz/` DAG, isolate parallel writers in dedicated `git worktree` checkouts with declared file leases, execute heterogeneous mixes of `claude`, `codex`, `gemini`, and `opencode` workers as headless `stream-json` subprocesses (with optional `tmux` attach metadata), collect structured completion artifacts, run automated verification gates, inspect diffs, and archive completed runs — all backed by a crash-safe, single-writer `.swarmz/` protocol.

### Scope Boundaries & Explicit Non-Goals
- **In scope (6 features, `P1-F01`–`P1-F06`):** Node `>= 20` ESM scaffold, progressive-disclosure `SKILL.md` pack (5 references + 2 examples), single-writer `.swarmz/` state store, DAG planner + 5 topology compilers + fault-domain state machine, POSIX file-lease engine + `git worktree` manager, headless CLI runner + 4 CLI driver profiles, unified `swarmz` CLI (`init|plan|run|claim|emit|artifact|verify|diff|attach|status|archive`), and 3 automated test suites including a 20-process concurrency stress test.
- **Deferred to later phases (not built here):** Loopback HTTP/SSE daemon & 4-view Swarmz Live Studio UI (Phase 2 — `ADR-003`), Bearer auth/CSRF steering routes, `--remote-readonly` LAN mode, stall/budget/repair runtime daemon loop, lifecycle `hooks.json` & `scripts/doctor.mjs` (Phase 3 — `ADR-004`, `ADR-010`), Antigravity `plugin.json` / MCP App bridge / native `swarm` & `run_workflow` adapters (Phase 4 — `ADR-001`).
- **Permanent v1 non-goals:** Zero external DB daemon (no Dolt, no SQLite+JSONL dual-source sync), zero LLM API proxy, zero vector-RAG daemon, zero embedded PTY input, and sweet-spot concurrency of 2–8 agents.

### Risks Mitigated in Phase 1
- **R1 (Silent fail-open hooks):** `P1-F04` builds the `git diff --name-only` out-of-lease audit directly into the core engine as a deterministic backstop independent of hooks.
- **R2 (Concurrent `.swarmz/` write races):** `P1-F02` enforces `O_CREAT|O_EXCL` `writer.lock`, atomic temp+`fsync`+rename snapshots, `O_APPEND` monotonic `seq`, `expected_revision` CAS, `idempotency_key` dedup, and torn trailing-line recovery.
- **R4 (Runaway token burn / hidden `cache_read_tokens`):** `P1-F01` encodes the 4-point admission gate; `P1-F05` normalizes `input_tokens + output_tokens + cache_read_tokens` across all 4 CLI drivers with `steps_only` fallback and role-tiered routing.
- **R9 (Cross-platform locking & path mismatches):** `P1-F02` uses portable `O_CREAT|O_EXCL` lockfiles (never Unix-only `flock` binaries); `P1-F04` normalizes all lease paths to POSIX `/` separators.
- **R10 (Scope creep):** `P1-F01` fixes zero core runtime dependencies in `package.json`.

### Phase 1 Internal Dependency Diagram

```mermaid
flowchart LR
  F01["P1-F01\nRepo Scaffold &\nSKILL.md Pack"]
  F02["P1-F02\nSingle-Writer\n.swarmz/ State Store"]
  F03["P1-F03\nDAG Planner, Waves &\nState Machine"]
  F04["P1-F04\nFile-Lease Engine &\nGit Worktree Manager"]
  F05["P1-F05\nCLI Runner &\n4 CLI Drivers"]
  F06["P1-F06\nUnified swarmz CLI &\nPhase 1 Test Suite"]

  F01 --> F02
  F01 --> F03
  F01 --> F04
  F02 --> F05
  F03 --> F05
  F04 --> F05
  F02 --> F06
  F03 --> F06
  F04 --> F06
  F05 --> F06
```

### Parallel Sprint Wave Execution Order

Zero two features in the same wave edit the same file, enabling parallel coding sub-agent execution:

| Sprint Wave | Concurrent Features | Exclusive File Ownership | Gate to Next Wave |
| :--- | :--- | :--- | :--- |
| **Wave A (Foundation)** | `P1-F01` | `package.json`, `skills/swarmz/**` | `node --version` >= 20; `SKILL.md` line count < 200; JSON examples parse cleanly |
| **Wave B (Core Libraries — parallel)** | `P1-F02`, `P1-F03`, `P1-F04` | `state-store.mjs` / `dag.mjs` / `leases.mjs` + `worktree.mjs` | Module exports import cleanly via ESM; zero circular imports between `dag.mjs`, `leases.mjs`, and `state-store.mjs` |
| **Wave C (Execution Adapter)** | `P1-F05` | `scripts/lib/adapters/**` | All 4 drivers parse sample fixtures into canonical events + usage totals |
| **Wave D (CLI & Verification Gate)** | `P1-F06` | `scripts/swarmz.mjs`, `tests/{state-store,dag-and-leases,cli-drivers}.test.mjs` | `node --test tests/state-store.test.mjs tests/dag-and-leases.test.mjs tests/cli-drivers.test.mjs` passes with 0 failures |

> **Fast-start overlap tip:** Because `P1-F06` test files target each Wave B library directly, `tests/state-store.test.mjs` and `tests/dag-and-leases.test.mjs` can be authored in parallel with Wave C while `P1-F05` implements the CLI runner and 4 drivers, then integrated with `scripts/swarmz.mjs` and `tests/cli-drivers.test.mjs` in Wave D.

---

## 2. Feature Plans (`P1-F01`–`P1-F06`)

---

### `P1-F01`: Repo Scaffold, Node `>=20` ESM Toolchain & Progressive-Disclosure `SKILL.md` Pack

#### 1. Header & Metadata
- **Feature ID:** `P1-F01`
- **Title:** Repo Scaffold, Node `>=20` ESM Toolchain & Progressive-Disclosure `SKILL.md` Pack
- **Goal:** Establish the zero-dependency Node.js `>=20` ESM root package configuration and ship the portable, progressive-disclosure `skills/swarmz/` skill pack (`SKILL.md` < 200 lines with mandatory 4-point admission gate, 5 lazy-loaded `references/*.md` specs, and 2 valid example DAG JSON files).
- **Traceability:**
  - ADRs: `ADR-001`, `ADR-005`, `ADR-006`, `ADR-008`
  - Source docs: `docs/03-gap-analysis-and-strategy.md` §3 (Gaps #2, #6, #8, #10), `docs/04-swarmz-architecture.md` §2 & §3.1–3.2, `docs/05-implementation-roadmap.md` Phase 1
- **Dependencies:** None (root foundation)
- **Parallelizable With:** None in Wave A (must land before Wave B imports ESM package config and validates JSON examples against `dag.mjs`).

#### 2. Exact File Ownership & Module Interfaces
- `package.json` — root ESM manifest:
  - `"name": "swarmz"`, `"version": "0.1.0"`, `"type": "module"`, `"private": true`
  - `"engines": { "node": ">=20.0.0" }`
  - `"bin": { "swarmz": "./scripts/swarmz.mjs" }`
  - `"dependencies": {}` (strictly zero runtime dependencies)
  - `"scripts"`:
    - `"swarmz": "node scripts/swarmz.mjs"`
    - `"test": "node --test tests/state-store.test.mjs tests/dag-and-leases.test.mjs tests/cli-drivers.test.mjs"`
    - `"test:p1": "node --test tests/state-store.test.mjs tests/dag-and-leases.test.mjs tests/cli-drivers.test.mjs"`
  - `"exports"` map exposing `./state-store`, `./dag`, `./leases`, `./worktree`, `./adapters/base`, `./adapters/cli-worktree` (so external tests or Phase 2–4 modules can resolve cleanly).
- `skills/swarmz/SKILL.md` — primary skill entrypoint (< 200 lines, YAML frontmatter with strictly `name: swarmz` and third-person `description`).
- `skills/swarmz/references/topologies.md` — exact specs & DAG compilation templates for all 5 topologies (`supervisor-fanout`, `pipeline`, `peer-blackboard`, `spec-verifier`, `claim-pool`).
- `skills/swarmz/references/roles.md` — concise role brief templates for Coordinator, Worker, Independent Verifier, and Watchdog (including role-tiered CLI/model routing guidance and `#seq` citation rules).
- `skills/swarmz/references/state-contract.md` — canonical `.swarmz/` file schemas (`manifest.json`, `tasks.json`, `events.jsonl`, `agents/<name>.json`, `control.jsonl`, `completion.json`), task state machine rules, and single-writer invariants.
- `skills/swarmz/references/adapters.md` — CLI-first `portable-cli-worktree` driver selection (`claude`, `codex`, `gemini`, `opencode`), heterogeneous mixing, `tmux` attach fallback, and secondary Phase 4 Antigravity adapter capability map.
- `skills/swarmz/references/verification-and-safety.md` — file-lease rules, worktree isolation, dual verification gate (`exit_code == 0` + independent verifier), bounded `max_attempts: 2` repair loop, `cache_read_tokens` budgets (75% soft / 100% hard), and HITL merge gate defaults.
- `skills/swarmz/examples/supervisor-fanout.json` — valid, runnable manifest + tasks DAG example (matching `docs/04-swarmz-architecture.md` §4.4 auth refactor structure).
- `skills/swarmz/examples/spec-verifier.json` — valid, runnable `spec-verifier` DAG example (implementer → automated check + independent verifier → optional repair → `hitl_gate`).

#### 3. Implementation Tasks (Ordered Checklist)
1. Create root `package.json` with `"type": "module"`, `"engines": { "node": ">=20.0.0" }`, `"bin"`, `"exports"`, zero `"dependencies"`, and `node --test` scripts. Do not add any build tool, linter, or framework dependency at root.
2. Create `skills/swarmz/SKILL.md` with YAML frontmatter containing only:
   - `name: swarmz`
   - `description`: concise third-person trigger description explaining when to activate `swarmz` (parallel multi-file refactors, independent verifier reviews, multi-CLI orchestration) and when not to (single-file sequential edits).
3. Author `SKILL.md` body strictly under **200 total lines** (including frontmatter) containing:
   - **Mandatory 4-Point Admission Gate** (`Independence >= 2–3 slices`, `File Separation via worktrees/leases`, `Verifiable Done Criteria`, `Net Efficiency > overhead`) with explicit refusal rule (execute as single agent if any check fails).
   - **5-Topology Selector Table** linking directly to `references/topologies.md`.
   - **Compact CLI Workflow** (`init` → `plan` → `run` / `claim` → `emit` / `artifact` → `verify` → `diff` → `archive`).
   - **`.swarmz/` Contract Summary & Hard Rules** (never hand-edit `.swarmz/` JSON directly; never merge without human approval; never trust unverified `[done]` prose).
   - **Relative Links** to all 5 files under `references/` and both files under `examples/`.
4. Write `skills/swarmz/references/topologies.md` documenting DAG shapes, coordination rules, default concurrency/round limits, and example task specs for `supervisor-fanout`, `pipeline`, `peer-blackboard`, `spec-verifier`, and `claim-pool`.
5. Write `skills/swarmz/references/roles.md` defining brief inputs, allowed writes, output artifact contracts, `#seq` citation formatting, `[done]` completion markers, and recommended model tiers per role.
6. Write `skills/swarmz/references/state-contract.md` mirroring the exact JSON schemas, field types, enums (`status`, `provenance`, `telemetry_mode`, `control.jsonl` `action`), and concurrency rules from `docs/04-swarmz-architecture.md` §4.
7. Write `skills/swarmz/references/adapters.md` documenting `portable-cli-worktree` flags, per-role driver assignment (`claude`, `codex`, `gemini`, `opencode`), `tmux` fallback behavior, and capability comparison against secondary Antigravity adapters.
8. Write `skills/swarmz/references/verification-and-safety.md` detailing POSIX lease declarations, `git diff --name-only` backstop, dual verification gate, bounded repair (`max_attempts: 2`), `cache_read_tokens` accounting (`75%` warn / `100%` pause), and `require_hitl_for_merge: true` / `allow_auto_worktree_cleanup: false`.
9. Author `skills/swarmz/examples/supervisor-fanout.json` and `skills/swarmz/examples/spec-verifier.json` as self-contained plan inputs (`schema_version: "1.0"`, `topology`, `title`, `policy`, `tasks[]` with valid `depends_on`, POSIX `leases`, `isolation`, `verification.command`, `max_attempts`, and `hitl_gate`).

#### 4. Data Contracts & Edge Cases
- **Frontmatter invariant:** `skills/swarmz/SKILL.md` frontmatter must contain strictly lowercase hyphenated `name: swarmz` and third-person `description` (no uppercase, no spaces, no unrequested keys that break `agy-customizations` skill discovery).
- **Line-count invariant:** `wc -l skills/swarmz/SKILL.md` must be `< 200` (target `140–180` lines) to keep startup context tax minimal.
- **Portability invariant:** All links inside `SKILL.md` and `references/*.md` must be **relative POSIX paths** (`./references/topologies.md`, `./examples/supervisor-fanout.json`) — never machine-specific absolute paths.
- **Example JSON contract:** Both example files must use `"schema_version": "1.0"`, acyclic `depends_on` arrays, non-empty `leases` on code-writing tasks, `max_attempts: 2`, and `require_hitl_for_merge: true`.
- **Zero-dependency invariant:** `package.json` must have zero entries in `dependencies`; copying `skills/swarmz/` alone into `.agents/skills/swarmz/` or `~/.gemini/config/skills/swarmz/` must work cleanly without `npm install`.
- **Cross-phase constraint:** Do **not** create `plugin.json`, `mcp_config.json`, `hooks.json`, `rules/AGENTS.md`, or `assets/logo.svg` in Phase 1 (owned by Phase 3 `hooks.json` and Phase 4 plugin bundle). Note in `skills/swarmz/references/adapters.md` that Phase 4 wraps this same directory without duplicating `skills/swarmz/`.

#### 5. Acceptance Criteria & Verification Tests
- **Objective pass/fail criteria:**
  1. `node -e "const p=JSON.parse(fs.readFileSync('package.json','utf8')); if(p.type!=='module'||Object.keys(p.dependencies||{}).length!==0) process.exit(1)"` exits `0`.
  2. `skills/swarmz/SKILL.md` has `< 200` lines, valid YAML frontmatter (`name: swarmz`, third-person `description`), all 4 admission-gate criteria, and zero broken relative links to `references/*.md` or `examples/*.json`.
  3. All 5 `references/*.md` files and both `examples/*.json` files exist, contain complete engineering specs with zero stub markers, and both JSON examples parse validly and conform to the `P1-F03` DAG schema (verified in `tests/dag-and-leases.test.mjs`).
- **Verification commands:**
  ```bash
  wc -l skills/swarmz/SKILL.md
  node -e "import('node:fs').then(fs => { const pkg = JSON.parse(fs.readFileSync('package.json','utf8')); console.assert(pkg.type==='module', 'ESM'); console.assert(Object.keys(pkg.dependencies||{}).length===0, 'zero deps'); for (const f of ['supervisor-fanout.json','spec-verifier.json']) JSON.parse(fs.readFileSync('skills/swarmz/examples/'+f,'utf8')); console.log('P1-F01 OK'); })"
  ```

---

### `P1-F02`: Single-Writer `.swarmz/` State Store

#### 1. Header & Metadata
- **Feature ID:** `P1-F02`
- **Title:** Single-Writer `.swarmz/` State Store
- **Goal:** Implement `scripts/lib/state-store.mjs` as the sole serialized writer and defensive reader for `.swarmz/` (`writer.lock` with 5 s stale-lock recovery, atomic temp+`fsync`+rename snapshots, strictly append-only monotonic `seq` `events.jsonl`, torn trailing-line recovery, `expected_revision` CAS, and `idempotency_key` deduplication).
- **Traceability:**
  - ADRs: `ADR-004` (control queue schema), `ADR-005` (policy defaults), `ADR-007` (`usage_totals` incl. `cache_read_tokens`, `telemetry_mode`), `ADR-008` (Node `>=20` zero-dep ESM)
  - Source docs: `docs/03-gap-analysis-and-strategy.md` §3 (Gap #9) & §4 (Failure Mode #2), `docs/04-swarmz-architecture.md` §4.1–4.4, `docs/05-implementation-roadmap.md` Phase 1
- **Dependencies:** `P1-F01`
- **Parallelizable With:** `P1-F03`, `P1-F04`

#### 2. Exact File Ownership & Module Interfaces
- `scripts/lib/state-store.mjs` — exported API:
  - Constants:
    - `SCHEMA_VERSION = '1.0'`
    - `SWARMZ_DIR = '.swarmz'`
    - `LOCK_STALE_MS = 5000`
    - `DEFAULT_LOCK_TIMEOUT_MS = 10000`
    - `DEFAULT_LOCK_RETRY_MS = 15`
    - `CONTROL_ACTIONS = Object.freeze(['pause','resume','steer','approve','reject','redirect','raise_budget','kill','retry_from_checkpoint','requeue_orphan'])`
    - `PROVENANCE_TYPES = Object.freeze(['system','agent'])`
    - `TELEMETRY_MODES = Object.freeze(['tokens_and_cost','tokens_only','steps_only'])`
  - Error classes:
    - `StateStoreError` (base, carries `.code`)
    - `LockTimeoutError` (`code: 'LOCK_TIMEOUT'`)
    - `RevisionConflictError` (`code: 'REVISION_CONFLICT'`, carries `.expectedRevision`, `.currentRevision`)
    - `SchemaValidationError` (`code: 'SCHEMA_VALIDATION'`)
    - `NotInitializedError` (`code: 'NOT_INITIALIZED'`)
  - Path & utility functions:
    - `getSwarmzPaths(repoRoot) -> { root, lock, manifest, tasks, events, control, agentsDir, artifactsDir, worktreesDir, uiState, runsDir, daemonToken }`
    - `isProcessAlive(pid) -> boolean`
    - `atomicWriteJson(filePath, data) -> Promise<void>` (temp file `.<base>.tmp.<pid>.<rand>`, `handle.sync()`, `handle.close()`, `rename()`, parent dir `fsync` best-effort on POSIX)
    - `withWriterLock(repoRoot, fn, opts?) -> Promise<T>` (`O_CREAT | O_EXCL`, PID + timestamp JSON payload, 5 s stale recovery when PID dead or age > `LOCK_STALE_MS`, jittered retry backoff, `finally` unlink only if lock token matches owner)
  - Initialization & archive:
    - `initRun(repoRoot, { runId, title, topology, adapter, baseBranch, baseCommit, policy, tasks }) -> Promise<{ manifest, tasks, initialEvent }>`
    - `archiveRun(repoRoot, { label? }) -> Promise<{ archivedPath, runId }>` (moves active `manifest.json`, `tasks.json`, `events.jsonl`, `control.jsonl`, `agents/`, `artifacts/`, `ui-state.json` into `.swarmz/runs/<run-id>/`; never deletes dirty `worktrees/` when `allow_auto_worktree_cleanup` is `false`)
  - Serialized mutators (every one acquires `withWriterLock`):
    - `mutateState(repoRoot, mutatorFn, opts?) -> Promise<{ manifest, tasks, events, result, deduplicated }>` (supports `expectedRevision` CAS check and `idempotencyKey` lookup)
    - `appendEvent(repoRoot, eventInput, opts?) -> Promise<EventRecord>` (assigns `seq = lastSeq + 1`, appends single JSON line via `O_APPEND` + `fsync`, updates byte offset)
    - `upsertAgent(repoRoot, agentRecord, opts?) -> Promise<AgentRecord>` (atomic snapshot to `.swarmz/agents/<safeName>.json`, recomputes `manifest.usage_totals` when `usage` present)
    - `appendControl(repoRoot, cmdInput, opts?) -> Promise<{ cmd, event, deduplicated }>` (validates `CONTROL_ACTIONS`, `idempotency_key`, `expected_revision`; appends to `control.jsonl` and mirrors `control_applied` in `events.jsonl`)
    - `writeArtifact(repoRoot, taskId, { completion?, verifyLog? }) -> Promise<{ completionPath?, verifyLogPath? }>`
    - `writeUiState(repoRoot, uiState, opts?) -> Promise<object>` (for Phase 2–4 reuse; atomic snapshot to `.swarmz/ui-state.json`)
  - Defensive readers (lock-free, safe during concurrent writes):
    - `readSnapshot(repoRoot) -> Promise<{ manifest, tasks, agents, lastSeq, parseWarnings, uiState }>`
    - `readEvents(repoRoot, { since?, beforeSeq?, limit?, byteOffset? }) -> Promise<{ events, lastSeq, nextByteOffset, parseWarnings }>`
    - `readControlLog(repoRoot) -> Promise<{ commands, parseWarnings }>`
    - `readUiState(repoRoot) -> Promise<object | null>`

#### 3. Implementation Tasks (Ordered Checklist)
1. Implement `getSwarmzPaths(repoRoot)` returning canonical absolute paths for every file/directory under `.swarmz/` defined in `docs/04-swarmz-architecture.md` §4.3.
2. Implement `atomicWriteJson(filePath, data)`:
   - Ensure parent directory exists (`mkdir(..., { recursive: true })`).
   - Serialize with `JSON.stringify(data, null, 2) + '\n'`.
   - Write to sibling temp path `path.join(dir, '.' + base + '.tmp.' + process.pid + '.' + crypto.randomBytes(6).toString('hex'))` using `fs.promises.open(tmpPath, 'w', 0o600)`.
   - Call `await handle.writeFile(buf)`, `await handle.sync()`, `await handle.close()`, then `await fs.promises.rename(tmpPath, filePath)`.
   - On any error, remove `tmpPath` inside `catch` before rethrowing.
3. Implement `withWriterLock(repoRoot, fn, { staleMs = 5000, timeoutMs = 10000 })`:
   - Write JSON payload `{ pid: process.pid, token: crypto.randomUUID(), acquired_at: Date.now() }` using `fs.open(lockPath, 'wx')` (`O_CREAT | O_EXCL | O_WRONLY`).
   - On `EEXIST`: read lock metadata; if corrupt/empty and `mtimeMs` older than `staleMs`, OR if `Date.now() - acquired_at >= staleMs` and (`!isProcessAlive(pid)` or force-stale expired), remove stale lock atomically (re-stat/verify `token` before unlinking to avoid racing another recoverer) and retry.
   - Wait with jittered backoff (`10–35 ms`) up to `timeoutMs`, then throw `LockTimeoutError`.
   - In `finally`, re-read `token` and unlink `writer.lock` only if `token` still matches the holder.
4. Implement `isSafeId(name)` rejecting empty strings, `..`, `/`, `\`, NUL bytes, and characters outside `/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/` for agent names and task IDs.
5. Implement `readEvents(repoRoot, opts)` with byte-offset tailing and torn-line recovery:
   - Read from `byteOffset` (default `0`) to EOF using a Buffer.
   - If the chunk does not end with `\n` (possible mid-write or crash-truncated trailing line), drop the trailing incomplete slice, record `{ code: 'TRUNCATED_TRAILING_LINE', byteOffset, droppedBytes }` in `parseWarnings`, and advance `nextByteOffset` **only** to the end of the last complete `\n`-terminated line.
   - Parse each complete line in `try/catch`; skip any corrupted line with `{ code: 'MALFORMED_JSON_LINE', lineNumber, message }` without crashing.
   - Compute `lastSeq` from the highest valid integer `seq` observed; apply `since` (strictly `ev.seq > since`), `beforeSeq` (strictly `ev.seq < beforeSeq`), and `limit`.
6. Implement `appendEvent` (internal unlocked variant used inside `withWriterLock` + exported locked wrapper):
   - Determine `nextSeq` from the tail of `events.jsonl` (falling back to full scan if tail has malformed lines).
   - Validate required fields: `type`, `actor`, `provenance` (`'system' | 'agent'`), `data` (plain object), `refs` (array of positive integers), `task_id` (`string | null`), ISO-8601 `ts`.
   - Append single line `JSON.stringify(record) + '\n'` with `fs.open(eventsPath, 'a')` (`O_APPEND`), `writeFile`, `sync`, `close`.
   - Guarantee no embedded raw newlines inside JSON string (guaranteed by `JSON.stringify`).
7. Implement `mutateState(repoRoot, mutatorFn, { expectedRevision, idempotencyKey })`:
   - Inside `withWriterLock`, load `manifest.json`, `tasks.json`, and seen idempotency keys (tracked in `manifest.seen_idempotency_keys` capped as a rolling window of the most recent 1,000 keys, or checked against `control.jsonl`).
   - If `idempotencyKey` was already processed, return `{ manifest, tasks, events: [], result: null, deduplicated: true }` immediately without bumping `revision` or appending events.
   - If `expectedRevision !== undefined && manifest.revision !== expectedRevision`, throw `RevisionConflictError(expectedRevision, manifest.revision)`.
   - Invoke `mutatorFn({ manifest, tasks })`; increment `manifest.revision = (manifest.revision ?? 0) + 1`, sync `tasks.revision = manifest.revision`, update `updated_at` timestamps on both.
   - Record `idempotencyKey` if supplied.
   - Append any returned events via `appendEventUnlocked`, then atomically replace `tasks.json` and `manifest.json`.
8. Implement `recomputeUsageTotals(manifest, agents)`:
   - Aggregate `input_tokens`, `output_tokens`, `cache_read_tokens`, `total_tokens = input + output + cache_read`, and `cost_usd` across all `agents/*.json` files.
   - Set `telemetry_mode`: `'tokens_and_cost'` if any agent reports `cost_usd !== null` and tokens; `'tokens_only'` if tokens reported without cost; `'steps_only'` if zero agents report token counts.
9. Implement `initRun`, `upsertAgent`, `appendControl`, `writeArtifact`, `writeUiState`, `readSnapshot`, `readControlLog`, `readUiState`, and `archiveRun`.
10. Verify zero circular dependencies: `state-store.mjs` imports only Node built-ins (`node:fs`, `node:path`, `node:crypto`).

#### 4. Data Contracts & Edge Cases
- **Single-writer revision invariant:** `manifest.json.revision === tasks.json.revision` after every committed `mutateState()`. Always write `tasks.json` before `manifest.json` so readers polling `manifest.revision` never see a higher revision than `tasks.json`.
- **Event record exact shape:**
  ```json
  {
    "seq": 1,
    "ts": "2026-12-30T01:00:00.000Z",
    "type": "run_started",
    "actor": "coordinator",
    "task_id": null,
    "refs": [],
    "provenance": "system",
    "data": {}
  }
  ```
- **Default `manifest.policy`:**
  - `max_concurrency: 4`, `default_max_attempts: 2`, `require_hitl_for_merge: true`, `allow_auto_worktree_cleanup: false`
  - `budget`: `{ max_total_tokens: 500000, include_cache_read_tokens: true, soft_warn_ratio: 0.75, max_cost_usd: 4.00, max_wall_seconds: 1800 }`
  - `stall`: `{ warn_idle_seconds: 120, nudge_idle_seconds: 240, orphan_idle_seconds: 480 }`
- **Control command exact shape (`control.jsonl`):**
  `{ cmd_id, ts, source, actor, action, target, payload, expected_revision, idempotency_key }`. Reject unknown `action` values with `SchemaValidationError`.
- **Failure modes handled:**
  - *Stale lock from SIGKILL'd process:* Reclaimed after `5000 ms` (or immediately when PID is confirmed dead and lock file age exceeds `5000 ms`; note double-check `mtimeMs` and lock `token` before unlinking to prevent deleting a freshly acquired lock from a third process).
  - *Crash leaving torn trailing line in `events.jsonl`:* `readEvents()` returns all valid preceding events, drops incomplete trailing bytes, records `TRUNCATED_TRAILING_LINE` warning, and `appendEvent()` prefixes `\n` if the existing file does not end with `\n` so subsequent events never fuse onto the torn line.
  - *Duplicate `idempotency_key`:* Returns `{ deduplicated: true }` without double-mutating state or emitting duplicate `control_applied` events.
  - *Stale `expected_revision`:* Throws `RevisionConflictError` containing both `expectedRevision` and `currentRevision` (maps directly to HTTP `409 Conflict` in Phase 3).
  - *Windows rename quirks:* Retry `rename()` up to 3 times with 10 ms backoff on `EPERM`/`EBUSY` (antivirus/indexer lock).

#### 5. Acceptance Criteria & Verification Tests
- **Objective pass/fail criteria:**
  1. Concurrent `withWriterLock()` callers serialize cleanly with zero lost updates and strictly monotonic `seq` (`1..N`).
  2. Dead-PID / >5 s stale `writer.lock` is automatically recovered; live fresh lock is never stolen.
  3. Crash-truncated trailing JSONL line produces a `parseWarnings` entry without crashing `readEvents()` or `readSnapshot()`, and the next `appendEvent()` writes cleanly on a new line.
  4. `expected_revision` mismatch throws `RevisionConflictError` leaving files untouched.
  5. Repeated `idempotency_key` deduplicates cleanly on both `mutateState()` and `appendControl()`.
  6. `archiveRun()` preserves dirty worktrees when `allow_auto_worktree_cleanup` is `false`.
- **Automated tests in `tests/state-store.test.mjs`** (authored in `P1-F06`):
  - `initRun creates canonical .swarmz layout and matching revision`
  - `atomicWriteJson writes valid JSON and leaves no tmp files`
  - `withWriterLock recovers stale lock after 5s threshold`
  - `withWriterLock never steals active fresh lock and times out cleanly`
  - `readEvents recovers from torn trailing line and next appendEvent isolates new line`
  - `mutateState enforces expected_revision CAS with RevisionConflictError`
  - `appendControl deduplicates idempotency_key and records control_applied event`
  - `recomputeUsageTotals includes cache_read_tokens and falls back to steps_only`
  - `20-process concurrent claim and emit stress test produces monotonic seq and zero corruption`
- **Verification command:**
  ```bash
  node --test tests/state-store.test.mjs
  ```

---

### `P1-F03`: DAG Planner, Wave Scheduler & Fault-Domain Isolation

#### 1. Header & Metadata
- **Feature ID:** `P1-F03`
- **Title:** DAG Planner, Wave Scheduler & Fault-Domain Isolation
- **Goal:** Implement `scripts/lib/dag.mjs` providing Kahn cycle detection, wave computation, compilers for all 5 adaptive topologies into the single `.swarmz/tasks.json` DAG contract, non-fail-fast `blocked_upstream` fault-domain propagation, and strict enforcement of the 13-state task state machine.
- **Traceability:**
  - ADRs: `ADR-005` (isolation mode & merge gate fields), `ADR-006` (dual verification gate & `max_attempts: 2` repair transitions), `ADR-008` (zero-dep Node `>=20` ESM)
  - Source docs: `docs/03-gap-analysis-and-strategy.md` §3 (Gap #8) & §4 (Failure Modes #1, #5, #7), `docs/04-swarmz-architecture.md` §3.2–3.3, `docs/05-implementation-roadmap.md` Phase 1
- **Dependencies:** `P1-F01`
- **Parallelizable With:** `P1-F02`, `P1-F04`

#### 2. Exact File Ownership & Module Interfaces
- `scripts/lib/dag.mjs` — pure deterministic module (zero filesystem I/O, zero external deps):
  - Constants:
    - `TOPOLOGIES = Object.freeze(['supervisor-fanout','pipeline','peer-blackboard','spec-verifier','claim-pool'])`
    - `TASK_STATUSES = Object.freeze(['pending','ready','claimed','running','paused','verifying','repair','hitl_gate','blocked_upstream','stalled','orphaned','done','failed'])`
    - `TERMINAL_STATUSES = Object.freeze(['done','failed'])`
    - `ALLOWED_TRANSITIONS` — frozen map from each status to its valid next statuses matching `docs/04-swarmz-architecture.md` §3.3.
  - Error classes:
    - `DagCycleError` (`code: 'DAG_CYCLE'`, carries `.cycle: string[]`)
    - `InvalidDependencyError` (`code: 'INVALID_DEPENDENCY'`, carries `.taskId`, `.missingDep`)
    - `InvalidTransitionError` (`code: 'INVALID_TRANSITION'`, carries `.taskId`, `.from`, `.to`)
    - `InvalidTopologyError` (`code: 'INVALID_TOPOLOGY'`, carries `.topology`)
  - Exported functions:
    - `validateDag(tasks) -> { valid: true, topoOrder: string[], maxWave: number, waves: Map<number, string[]> }` (throws `InvalidDependencyError` or `DagCycleError`)
    - `computeWaves(tasks) -> { tasks: Task[], waves: Array<{ wave: number, taskIds: string[] }> }` (assigns 1-indexed `wave` per task; returns deep-cloned normalized tasks)
    - `compileTopology(topology, spec) -> { topology, tasks: Task[], policyOverrides: object }` (compiles high-level specs for any of the 5 topologies into normalized `tasks.json` entries)
    - `assertTransition(fromStatus, toStatus, context?) -> void` (throws `InvalidTransitionError` if edge not in `ALLOWED_TRANSITIONS` or guard fails)
    - `transitionTask(tasks, taskId, toStatus, meta?) -> { tasks: Task[], changed: Array<{ id, from, to, reason }> }` (applies transition, promotes newly satisfied `pending -> ready`, and runs fault propagation on `failed`)
    - `propagateFaultDomain(tasks, failedTaskId) -> { tasks: Task[], blockedIds: string[] }` (marks *only* transitive `pending`/`ready` dependents of `failedTaskId` as `blocked_upstream`; never cancels unrelated sibling branches)
    - `getReadyTasks(tasks, opts?) -> Task[]` (returns tasks currently in `ready` sorted by wave then id; optional `maxConcurrency` filter counts active `claimed|running|verifying|repair` tasks)
    - `summarizeDag(tasks) -> { countsByStatus, readyCount, activeCount, doneCount, failedCount, blockedCount, isComplete, hasDeadlock }`

#### 3. Implementation Tasks (Ordered Checklist)
1. Define the frozen `TASK_STATUSES`, `TERMINAL_STATUSES`, and `ALLOWED_TRANSITIONS` state machine matching `docs/04-swarmz-architecture.md` §3.3 (reproduced visually below):

```mermaid
stateDiagram-v2
  [*] --> pending
  pending --> ready
  pending --> blocked_upstream
  ready --> claimed
  ready --> blocked_upstream
  claimed --> running
  claimed --> stalled
  running --> paused
  running --> verifying
  running --> hitl_gate
  running --> stalled
  paused --> running
  verifying --> done
  verifying --> repair
  verifying --> hitl_gate
  repair --> running
  hitl_gate --> running
  hitl_gate --> done
  hitl_gate --> failed
  stalled --> running
  stalled --> orphaned
  orphaned --> ready
  orphaned --> failed
  failed --> [*]
  done --> [*]
```

2. Implement `validateDag(tasks)`:
   - Reject duplicate `task.id` values and missing `depends_on` targets (`InvalidDependencyError`).
   - Reject self-dependency (`id` in `depends_on`).
   - Run Kahn's algorithm with zero-indegree queue; if `topoOrder.length !== tasks.length`, extract and report a deterministic cycle path in `DagCycleError.cycle` (e.g. `['t1','t2','t1']`).
3. Implement `computeWaves(tasks)`:
   - After `validateDag(tasks)`, compute `wave = 1` for nodes with empty `depends_on`, and `wave = 1 + max(wave[dep] for dep in depends_on)` otherwise.
   - Group sorted task IDs by wave number (`1..maxWave`).
4. Implement all 5 topology compilers in `compileTopology(topology, spec)`:
   - **`supervisor-fanout`:** Optional `plan` node → parallel worker nodes `[w1..wN]` → optional `verify` node → `integrate` node (with `hitl_gate: { required_on: 'pre_merge', status: 'none', reason: null }`). Defaults: `max_concurrency: 4`.
   - **`pipeline`:** Sequential chain `s1 -> s2 -> ... -> sK`, each stage depending strictly on `s(k-1)`. Defaults: `max_concurrency: 1`.
   - **`peer-blackboard`:** Parallel read-only researcher nodes (`isolation.mode: 'inherit'`, `leases: []`) → `synthesize` node depending on all researchers. Sets `max_rounds: spec.max_rounds ?? 3` metadata.
   - **`spec-verifier`:** `impl` node → `verify` node (`require_independent_verifier: true`, `max_attempts: spec.max_attempts ?? 2`, `hitl_gate` on `pre_merge`). Note: automated check + independent verifier + repair loop operate on task transitions without duplicating nodes.
   - **`claim-pool`:** Flat independent leaf nodes `[t1..tN]` with `depends_on: []`, `wave: 1`, `status: 'ready'`, pre-declared `leases`, and default `isolation.mode: 'branch'`.
   - If `spec.tasks` already provides an explicit DAG matching the schema, validate and normalize missing optional fields (`wave`, `status`, `owner`, `attempts`, `max_attempts`, `verification`, `hitl_gate`, `artifact_path`, `last_seq`, `updated_at`).
5. Implement transition guard checks in `assertTransition(from, to, context)`:
   - Block `verifying -> done` when `context.lastExitCode !== 0` (unless `verification.command` is explicitly `null` for pure research tasks) or when `require_independent_verifier === true && context.verifierVerdict !== 'pass'`.
   - Block `verifying -> repair` when `context.attempts >= context.maxAttempts` (must route to `hitl_gate`).
   - Block `pending -> ready` when any dependency is not `done`.
   - Block `ready -> claimed` when `context.leaseConflict === true`.
6. Implement `propagateFaultDomain(tasks, failedTaskId)`:
   - Traverse reverse adjacency list (BFS from `failedTaskId`).
   - Mark every transitive dependent whose status is `pending` or `ready` as `blocked_upstream`.
   - **Never** modify sibling tasks that do not transitively depend on `failedTaskId`, and never overwrite already `done` or `running` unrelated tasks.
7. Implement `summarizeDag(tasks)` including deterministic `hasDeadlock`: true when `activeCount === 0`, `readyCount === 0`, no task is in `hitl_gate`/`paused`, and at least one task remains in `pending`.
8. Ensure all exported functions are pure (never mutate caller arrays/objects in place) and deterministic.

#### 4. Data Contracts & Edge Cases
- **Task entry contract:** Every compiled task conforms identically to `docs/04-swarmz-architecture.md` §4.4 (`id`, `title`, `wave`, `status`, `owner`, `depends_on`, `leases`, `isolation`, `attempts`, `max_attempts`, `verification`, `hitl_gate`, `artifact_path`, `last_seq`, `updated_at`).
- **Initial status rule:** After compilation, root tasks (`depends_on.length === 0`) start as `'ready'`; tasks with dependencies start as `'pending'`.
- **Edge cases:**
  - *Empty task list:* `validateDag([])` returns `{ valid: true, topoOrder: [], maxWave: 0, waves: new Map() }`.
  - *Diamond DAG (`A -> B`, `A -> C`, `B -> D`, `C -> D`):* Waves are `{1: ['A'], 2: ['B','C'], 3: ['D']}`. If `B` fails while `C` is running, `D` becomes `blocked_upstream`, while `C` keeps running and can finish as `done`.
  - *Orphan requeue:* `orphaned -> ready` resets `owner` to `null` (caller releases lease cleanly before re-claim).
  - *Repair exhaustion:* Attempting `verifying -> repair` when `attempts === max_attempts` throws `InvalidTransitionError` instructing caller to transition to `hitl_gate`.
  - *Unverified `[done]` claim:* Attempting `verifying -> done` with `lastExitCode: 1` or `verifierVerdict: 'pending'` throws `InvalidTransitionError` (`ADR-006`).
  - *3-node cycle (`a -> b -> c -> a`) and self-cycle (`a -> a`):* Both throw `DagCycleError` with `.cycle` populated.

#### 5. Acceptance Criteria & Verification Tests
- **Objective pass/fail criteria:**
  1. Cyclic graphs (self-loop, 2-node, 3-node) and unknown `depends_on` IDs reject deterministically with typed errors.
  2. All 5 topologies compile into valid acyclic DAGs matching the exact `.swarmz/tasks.json` schema.
  3. Diamond DAG computes exact wave indices (`1, 2, 3`) and isolates a failed branch to *only* its transitive dependents.
  4. State machine guards reject invalid transitions, unverified `verifying -> done`, and `repair` past `max_attempts`.
  5. Both example files (`skills/swarmz/examples/supervisor-fanout.json`, `spec-verifier.json`) pass `validateDag()` with zero errors.
- **Automated tests in `tests/dag-and-leases.test.mjs`** (authored in `P1-F06`):
  - `validateDag rejects self-cycle, 2-node cycle, 3-node cycle, and missing dependency`
  - `computeWaves computes exact waves for diamond DAG`
  - `compileTopology produces valid DAGs for all 5 topologies`
  - `propagateFaultDomain marks only transitive dependents blocked_upstream while siblings finish done`
  - `assertTransition enforces state machine, dual verification gate, and max_attempts repair cap`
  - `summarizeDag detects deadlocked pending graph without false positive on hitl_gate`
  - `bundled SKILL examples pass validateDag`
- **Verification command:**
  ```bash
  node --test tests/dag-and-leases.test.mjs
  ```

---

### `P1-F04`: File-Lease Engine & Isolated Git Worktree Manager

#### 1. Header & Metadata
- **Feature ID:** `P1-F04`
- **Title:** File-Lease Engine & Isolated Git Worktree Manager
- **Goal:** Implement `scripts/lib/leases.mjs` (POSIX path normalization, glob overlap matrix, wave-level collision checks, and `git diff --name-only` out-of-lease audit) and `scripts/lib/worktree.mjs` (`.swarmz/worktrees/<task-id>` creation/status/diff/removal and local-only `.git/info/exclude` hygiene).
- **Traceability:**
  - ADRs: `ADR-005` (isolated `git worktree` + declared file leases + `.git/info/exclude` + `allow_auto_worktree_cleanup: false`), `ADR-008` (Node `>=20` zero-dep ESM)
  - Source docs: `docs/03-gap-analysis-and-strategy.md` §3 (Gap #3) & §4 (Failure Mode #3), `docs/04-swarmz-architecture.md` §4.1, §5.2, `docs/05-implementation-roadmap.md` Phase 1
- **Dependencies:** `P1-F01`
- **Parallelizable With:** `P1-F02`, `P1-F03`

#### 2. Exact File Ownership & Module Interfaces
- `scripts/lib/leases.mjs` — pure POSIX lease & glob engine (zero external deps):
  - `normalizeLeasePath(rawPath) -> string` (converts `\` → `/`, strips leading `./`, collapses `//`, resolves `.` segments, rejects `..` escape and absolute paths outside repo with `LeasePathError`)
  - `globToRegExp(globPattern) -> RegExp` (supports `*`, `**`, `?`, character escaping for `.+^${}()|[]\`)
  - `matchesLease(filePath, leasePattern) -> boolean`
  - `leasesOverlap(patternA, patternB) -> boolean` (exact, prefix-directory, wildcard, and `**` conservative overlap test — never produces false negatives)
  - `findLeaseConflicts(leasesA, leasesB) -> Array<{ a: string, b: string }>`
  - `checkTaskLeaseClaim(candidateTask, activeTasks) -> { allowed: boolean, conflicts: Array<{ withTaskId, a, b }> }` (permits overlapping leases **only** when both candidate and active task run in isolated modes `'branch'` or `'worktree'`; blocks when either uses `'inherit'`)
  - `buildOverlapMatrix(tasks) -> Array<{ taskA, taskB, sameWave: boolean, conflicts: Array<{ a, b }>, resolution: 'ok_isolated' | 'serialize_or_isolate' | 'disjoint' }>`
  - `auditDiffAgainstLeases(changedFiles, leases) -> { inLease: string[], outOfLease: string[] }`
- `scripts/lib/worktree.mjs` — safe `execFile('git', ...)` wrapper (never shell string interpolation):
  - `ensureGitRepo(repoRoot) -> Promise<{ repoRoot: string, baseBranch: string, baseCommit: string }>`
  - `ensureGitInfoExclude(repoRoot, pattern = '.swarmz/') -> Promise<{ updated: boolean, excludePath: string }>`
  - `getWorktreePath(repoRoot, taskId) -> string` (`<repoRoot>/.swarmz/worktrees/<taskId>`)
  - `getWorktreeBranch(runId, taskId) -> string` (`swarmz/<shortRunId>/<taskId>`)
  - `createWorktree(repoRoot, { runId, taskId, baseCommit }) -> Promise<{ worktreePath, branch, created: boolean }>` (idempotent if already exists and matches branch)
  - `getWorktreeStatus(worktreePath, baseCommit) -> Promise<{ added: string[], modified: string[], deleted: string[], untracked: string[], allChanged: string[], counts: { added: number, modified: number, deleted: number } }>`
  - `getWorktreeDiff(worktreePath, baseCommit, { file?, offset?, maxBytes? }) -> Promise<{ diff: string, files: string[], totalBytes: number, nextOffset: number | null, truncated: boolean }>`
  - `removeWorktree(repoRoot, taskId, { force = false, allowAutoCleanup = false }) -> Promise<{ removed: boolean, reason: string }>` (refuses removal of dirty worktrees unless `force === true` explicitly passed by operator)

#### 3. Implementation Tasks (Ordered Checklist)
1. Implement `normalizeLeasePath(rawPath)` converting Windows backslashes to `/`, trimming whitespace, stripping leading `./`, collapsing duplicate slashes, normalizing `.`, and rejecting `..` traversal or absolute POSIX/Windows drive paths (`C:/...`, `/etc/...`).
2. Implement `globToRegExp(pattern)` carefully distinguishing single `*` (`[^/]*`) from `**/` (`(?:.*/)?`) and trailing `/**` (`(?:/.*)?`) and `?` (`[^/]`), anchoring with `^...$`.
3. Implement conservative `leasesOverlap(a, b)`:
   - Fast exact match and regex-cross match (`matchesLease(stripWildcards(a), b)` / vice versa).
   - Segment-by-segment structural overlap matcher (handling `src/**/*.ts` vs `src/auth/jwt.ts`, `src/**` vs `src/auth/**`, `src/*/index.ts` vs `src/auth/*.ts`, and `**/*.json` vs `package.json`).
   - Guarantee zero false negatives: if two patterns could both match a common concrete POSIX path, return `true`.
4. Implement `checkTaskLeaseClaim(candidateTask, activeTasks)`:
   - If `candidateTask.isolation?.mode` is `'branch'` or `'worktree'` AND every overlapping active task also has `'branch'` or `'worktree'`, return `{ allowed: true, conflicts: [] }` (parallel isolated worktrees permitted).
   - If either task uses `'inherit'` (or missing isolation mode), return `{ allowed: false, conflicts }` for any overlapping lease pair.
5. Implement `auditDiffAgainstLeases(changedFiles, leases)` normalizing every changed file path to POSIX `/` and classifying each file into `inLease` or `outOfLease` (empty `leases` marks every changed file as `outOfLease` for read-only tasks!).
6. Implement `ensureGitInfoExclude(repoRoot, pattern = '.swarmz/')`:
   - Resolve actual git common dir via `git rev-parse --git-common-dir` (handles linked worktrees properly).
   - Create `<gitCommonDir>/info` if missing, read `exclude`, append `.swarmz/` only if no exact line exists (preserving existing lines and trailing newline).
   - Never touch tracked `.gitignore`.
7. Implement `createWorktree(repoRoot, { runId, taskId, baseCommit })`:
   - Validate `taskId` against safe identifier regex (prevent path traversal).
   - Ensure `.swarmz/` is in `.git/info/exclude` first.
   - Check if worktree path already exists; if valid git worktree on expected branch, return `{ created: false }`.
   - Run `git worktree add -b <branch> <worktreePath> <baseCommit>` using `execFile` (no shell).
8. Implement `getWorktreeStatus` and `getWorktreeDiff`:
   - Use `git diff --name-status <baseCommit>` plus `git ls-files --others --exclude-standard` (excluding `.swarmz/`).
   - Categorize `A` + untracked → `added`, `M`/`R`/`C` → `modified`, `D` → `deleted`.
   - Support paged byte slicing (`offset`, `maxBytes` default `524288` / 512 KiB — well below Phase 4's 1 MiB MCP App `CallToolResult` cap) and optional single-file diff with `realpath()` verification that `file` stays inside `worktreePath`.
9. Implement `removeWorktree`:
   - Check `getWorktreeStatus()` first; if `allChanged.length > 0 && !force`, refuse with `{ removed: false, reason: 'DIRTY_WORKTREE' }` (`ADR-005`: `allow_auto_worktree_cleanup: false`).
   - Otherwise run `git worktree remove` (with `--force` only when `force === true`) without deleting the git branch unless explicitly requested.

#### 4. Data Contracts & Edge Cases
- **POSIX normalization invariant:** `src\\auth\\jwt.ts`, `./src/auth/jwt.ts`, and `src//auth/jwt.ts` all normalize identically to `src/auth/jwt.ts`.
- **Command-injection safety:** Every `git` invocation uses `node:child_process` `execFile('git', args, { cwd })` with argument arrays — never `exec()` string concatenation.
- **Branch naming:** `swarmz/<sanitizedRunId>/<taskId>` (sanitize non-`[a-zA-Z0-9._-]` chars).
- **Failure modes handled:**
  - *Path traversal in lease (`../secret.env`) or worktree diff (`file: ../../etc/passwd`):* Throws `LeasePathError` / rejects before spawning `git`.
  - *Linked repo where `.git` is a file, not a directory:* `git rev-parse --git-common-dir` resolves the real `info/exclude` path correctly.
  - *Read-only task (`leases: []`) modifying any file:* `auditDiffAgainstLeases` puts every modified path into `outOfLease` so verifier/daemon catches unauthorized edits even when hooks fail open.
  - *Detached HEAD or unborn repo (0 commits):* `ensureGitRepo` returns a clear actionable error explaining that at least one commit is required for `git worktree add`.
  - *Dirty worktree removal guard:* Default `removeWorktree()` refuses to delete uncommitted work.

#### 5. Acceptance Criteria & Verification Tests
- **Objective pass/fail criteria:**
  1. Windows backslash, `./`, and `//` paths normalize to canonical POSIX paths; `..` traversal and absolute paths throw.
  2. Overlapping globs (`src/auth/**` vs `src/auth/jwt.ts`, `**/*.json` vs `package.json`, `src/*/a.ts` vs `src/x/*.ts`) block concurrent `inherit` claims and allow isolated `branch`/`worktree` claims.
  3. `auditDiffAgainstLeases` flags every out-of-lease edit (including any edit by a read-only task with `leases: []`).
  4. `ensureGitInfoExclude` writes `.swarmz/` to `.git/info/exclude` idempotently while leaving `git status` clean and tracked `.gitignore` unmodified.
  5. `createWorktree`, `getWorktreeStatus`, `getWorktreeDiff` (incl. pagination), and dirty-protected `removeWorktree` operate cleanly against a real temp git repo.
- **Automated tests in `tests/dag-and-leases.test.mjs`** (authored in `P1-F06`):
  - `normalizeLeasePath converts separators and rejects traversal and absolute paths`
  - `leasesOverlap matrix covers exact, *, **, ?, and disjoint patterns`
  - `checkTaskLeaseClaim blocks inherit overlap and allows isolated branch/worktree overlap`
  - `auditDiffAgainstLeases flags out-of-lease and read-only task edits`
  - `ensureGitInfoExclude updates .git/info/exclude idempotently without touching .gitignore`
  - `worktree lifecycle creates isolated branch, diffs changes, pages output, and protects dirty worktree`
- **Verification command:**
  ```bash
  node --test tests/dag-and-leases.test.mjs
  ```

---

### `P1-F05`: Primary Cross-Harness CLI Runner & 4 Heterogeneous CLI Drivers

#### 1. Header & Metadata
- **Feature ID:** `P1-F05`
- **Title:** Primary Cross-Harness CLI Runner & 4 Heterogeneous CLI Drivers
- **Goal:** Implement the pluggable adapter interface (`base.mjs`), the primary headless subprocess + `git worktree` runner (`cli-worktree.mjs`), and all 4 built-in CLI driver profiles (`claude`, `codex`, `gemini`, `opencode`) supporting `stream-json` parsing, `input`/`output`/`cache_read_tokens` extraction, `steps_only` fallback, heterogeneous per-role routing, and optional `tmux` attach metadata & fallback.
- **Traceability:**
  - ADRs: `ADR-001` (CLI-first primary runtime), `ADR-002` (headless `stream-json` + optional `tmux` attach + heterogeneous mixes), `ADR-004` (`tmux` attach handle metadata), `ADR-007` (`input`/`output`/`cache_read_tokens`, `steps_only` fallback, role-based routing), `ADR-008` (Node `>=20` ESM), `ADR-009` (all 4 CLI drivers in v1 Phase 1)
  - Source docs: `docs/04-swarmz-architecture.md` §2, §3.4, §4.4, `docs/05-implementation-roadmap.md` Phase 1
- **Dependencies:** `P1-F02`, `P1-F03`, `P1-F04`
- **Parallelizable With:** None directly in Wave C (consumes Wave B modules; test files can be scaffolded in parallel).

#### 2. Exact File Ownership & Module Interfaces
- `scripts/lib/adapters/base.mjs` — adapter & driver interface contract:
  - `validateAdapter(adapter)` — asserts `id`, `spawnWorker()`, `pollWorker()`, `stopWorker()`, `getAttachCommand()`
  - `validateDriver(driver)` — asserts `id`, `binary`, `buildArgs()`, `parseLine()`, `extractUsage()`, `supportsStreamJson`
  - `createNormalizedEvent({ type, actor, taskId, refs, provenance, data })`
  - `normalizeUsage(raw)` -> `{ input_tokens, output_tokens, cache_read_tokens, cost_usd, steps, telemetry_mode }`
  - `detectQuotaError(text)` -> `boolean` (matches HTTP `429`, `rate limit`, `quota exceeded`, `insufficient_quota`)
- `scripts/lib/adapters/drivers/claude.mjs` — Claude Code CLI driver (`id: 'claude'`, `binary: 'claude'`, `--output-format stream-json --verbose`, parses `assistant`/`tool_use`/`tool_result`/`result` events, extracts `input_tokens`, `output_tokens`, `cache_read_input_tokens -> cache_read_tokens`, `total_cost_usd -> cost_usd`).
- `scripts/lib/adapters/drivers/codex.mjs` — Codex CLI driver (`id: 'codex'`, `binary: 'codex'`, `exec --json`, parses `turn.*`/`item.*`/`agent_message`/`command_execution`/`file_change` events, extracts `usage.input_tokens`, `usage.output_tokens`, `usage.cached_input_tokens -> cache_read_tokens`, optional `cost_usd`).
- `scripts/lib/adapters/drivers/gemini.mjs` — Gemini CLI driver (`id: 'gemini'`, `binary: 'gemini'`, `--output-format stream-json`, parses `init`/`message`/`tool_use`/`tool_result`/`result` events, extracts `stats.input_tokens`/`prompt_tokens`, `stats.output_tokens`/`candidates_tokens`, `stats.cached`/`cache_read_tokens`, optional `cost_usd`).
- `scripts/lib/adapters/drivers/opencode.mjs` — OpenCode CLI driver (`id: 'opencode'`, `binary: 'opencode'`, `run --format json`, parses `step_start`/`text`/`tool_use`/`step_finish`/`error` events, extracts `tokens.input`, `tokens.output`, `tokens.cache.read -> cache_read_tokens`, `cost -> cost_usd`).
- `scripts/lib/adapters/cli-worktree.mjs` — primary `portable-cli-worktree` adapter:
  - `DRIVER_REGISTRY`: `{ claude, codex, gemini, opencode }`
  - `getDriver(driverId)`
  - `resolveRoleRoute(role, roleRouting, defaultDriver)` -> `{ driverId, model, fallbackToTmux }`
  - `buildWorkerPrompt({ task, role, artifactPaths, upstreamArtifacts })` -> compact artifact-first brief (never raw chat transcripts)
  - `isTmuxAvailable()` -> `Promise<boolean>`
  - `createCliWorktreeAdapter({ repoRoot, spawnFn?, tmuxFn?, drivers? })` implementing:
    - `id: 'portable-cli-worktree'`
    - `detectInstalledDrivers()` -> `Promise<Array<{ id, binary, available }>>`
    - `spawnWorker({ runId, task, agentName, role, driverId, model, worktreePath, brief, useTmux?, env? })` -> `Promise<{ handle, completionPromise? }>`
    - `pollWorker(handle)` -> `Promise<{ alive, exitCode, tmuxPane }>`
    - `stopWorker(handle, { signal = 'SIGTERM', graceMs = 3000 })` -> `Promise<{ stopped }>`
    - `getAttachCommand(handle)` -> `string | null` (e.g. `tmux attach-session -t swarmz-<run>-<agent>`)
    - `runTask({ runId, task, agentName, role, route, worktreePath, brief })` -> executes headless subprocess, streams line-delimited JSON through driver's `parseLine()`, persists `tool_step`, `usage_snapshot`, `diff_updated`, `board_post` events via `state-store.mjs`, writes agent heartbeat + PID + `tmux_pane` to `.swarmz/agents/<name>.json`, runs `auditDiffAgainstLeases()`, and returns structured execution summary.

#### 3. Implementation Tasks (Ordered Checklist)
1. Implement `scripts/lib/adapters/base.mjs`:
   - Validation helpers (`validateAdapter`, `validateDriver`) so Phase 4's `antigravity-swarm.mjs` and `antigravity-workflow.mjs` plug into the exact same contract.
   - `normalizeUsage(raw)`: coerce missing/NaN numeric fields to `0` (tokens/steps) or `null` (`cost_usd`), compute `telemetry_mode`: `'tokens_and_cost'` when tokens > 0 and `cost_usd !== null`, `'tokens_only'` when tokens > 0 and `cost_usd === null`, `'steps_only'` when no token fields were emitted.
   - `detectQuotaError(text)` regex covering `429`, `rate.?limit`, `quota.?exceed`, `insufficient_quota`, `resource_exhausted`.
2. Implement all 4 CLI drivers (`claude.mjs`, `codex.mjs`, `gemini.mjs`, `opencode.mjs`) with identical pure exported contract:
   - `buildArgs({ prompt, model, cwd, extraArgs })` producing safe argv arrays (no shell escaping needed).
   - `parseLine(line)` handling empty/non-JSON preamble lines gracefully (returning `{ kind: 'raw_text', text }` instead of throwing), JSON tool events (`tool_step`), text messages (`board_post` / activity summary), usage blocks (`usage_snapshot`), completion markers (`result`), and errors (setting `isQuotaError`).
   - `extractUsage(parsed)` mapping each CLI's provider-specific field names cleanly into `{ input_tokens, output_tokens, cache_read_tokens, cost_usd, steps }`.
   - Include `binary` name and `supportsStreamJson: true` so `cli-worktree.mjs` knows whether to run headless JSON or trigger `tmux` fallback.
3. Implement `resolveRoleRoute(role, roleRouting, defaultDriver)` allowing heterogeneous CLI mixes in a single swarm (e.g., `{ coordinator: { driver: 'claude', model: 'opus' }, verifier: { driver: 'codex', model: 'o3' }, worker: { driver: 'gemini', model: 'flash' }, reviewer: { driver: 'opencode' } }`).
4. Implement line-buffered stdout/stderr streaming inside `cli-worktree.mjs`:
   - Never drop split JSON lines across chunk boundaries; flush final buffer on stream `close`.
   - Map each parsed `tool_step` into `.swarmz/events.jsonl` (`provenance: 'system'`).
   - Update `.swarmz/agents/<name>.json` with `heartbeat_at`, `activity.label`, `usage`, `handle: { adapter: 'portable-cli-worktree', driver: driverId, conversation_id: sessionId, pid: child.pid, tmux_pane: paneId }`.
   - Track cumulative token totals accurately whether a driver emits **incremental** deltas per step or **cumulative** totals on `result` (each driver declares `usageMode: 'cumulative' | 'delta'` so tokens are never double-counted!).
5. Implement optional `tmux` attach metadata & fallback:
   - When `useTmux: true` OR when a driver has `supportsStreamJson === false` (fallback for a CLI release lacking JSON streaming): spawn inside detached `tmux new-session -d -s <session> -c <worktreePath> ...`, capture `%pane_id` via `tmux display-message -p`, pipe output log to `.swarmz/artifacts/<task-id>/stdout.log`, and populate `handle.tmux_pane` and `handle.tmux_session`.
   - If `tmux` is not installed when requested, degrade cleanly to headless subprocess with a warning event rather than crashing.
6. After worker exit, run `getWorktreeStatus()` + `auditDiffAgainstLeases()`, emit `diff_updated` (`added`, `modified`, `deleted`, `files`, `out_of_lease`), and detect quota errors via `detectQuotaError()` (routing task to `hitl_gate` with `reason: 'quota_exceeded'` if matched).
7. Support injectable `spawnFn` and `tmuxFn` options so automated tests run deterministically with fake mock CLI subprocesses without requiring live API keys or installed vendor binaries.

#### 4. Data Contracts & Edge Cases
- **Normalized usage contract (all 4 drivers):**
  ```json
  {
    "input_tokens": 0,
    "output_tokens": 0,
    "cache_read_tokens": 0,
    "cost_usd": null,
    "steps": 1,
    "telemetry_mode": "steps_only"
  }
  ```
- **Double-count prevention:** `usageMode: 'cumulative'` (e.g., final `result` message carries run total) replaces prior totals on the agent record; `usageMode: 'delta'` sums increments.
- **Agent `handle` contract:**
  `{ adapter: 'portable-cli-worktree', driver: 'claude'|'codex'|'gemini'|'opencode', conversation_id: string|null, pid: number|null, tmux_pane: string|null, tmux_session: string|null }`.
- **Edge cases:**
  - *Split UTF-8 / chunked JSON line:* Buffered until `\n` before calling `driver.parseLine()`.
  - *Non-JSON banner / ANSI warning on stdout:* Driver returns `{ kind: 'raw_text' }` without aborting stream or throwing `SyntaxError`.
  - *CLI omits token usage completely:* `normalizeUsage()` emits `telemetry_mode: 'steps_only'` with accurate `steps` count and `cost_usd: null`.
  - *Process killed / exits non-zero:* Updates agent `status: 'failed'`, records `error: { exit_code, stderr_tail, quota_error }`, preserves worktree intact (`ADR-005`).
  - *Heterogeneous run:* `worker-a` (`claude`) and `worker-b` (`codex`) execute concurrently in separate worktrees and both aggregate cleanly into `manifest.usage_totals` (with `telemetry_mode` degrading conservatively if one driver is `steps_only` and another reports tokens — document exact rule: aggregate all reported tokens, mark `telemetry_mode: 'steps_only'` only if **zero** agents emit tokens, otherwise include `partial_telemetry: true` in snapshot summary if mixed).
  - *Missing `driver` binary (`ENOENT`):* Emits clear error naming the missing binary and suggesting alternatives from `detectInstalledDrivers()`.

#### 5. Acceptance Criteria & Verification Tests
- **Objective pass/fail criteria:**
  1. All 4 drivers (`claude`, `codex`, `gemini`, `opencode`) parse realistic `stream-json` fixtures into valid canonical `tool_step`, `usage_snapshot`, and `board_post` events.
  2. `input_tokens`, `output_tokens`, and `cache_read_tokens` extract accurately from every driver that reports them, and omit cleanly to `steps_only` when absent.
  3. No double-counting between cumulative `result` events and per-step deltas.
  4. Heterogeneous per-role routing assigns distinct drivers/models to `coordinator`, `worker`, and `verifier` in a single run.
  5. `tmux` fallback records `tmux_pane`/`tmux_session` and produces a valid `getAttachCommand()` string; missing `tmux` degrades gracefully.
  6. Quota `429` error output is detected and flagged via `detectQuotaError()`.
- **Automated tests in `tests/cli-drivers.test.mjs`** (authored in `P1-F06`):
  - `claude driver parses stream-json, extracts cache_read_tokens and cost_usd, avoids double-count`
  - `codex driver parses JSON events and cached_input_tokens`
  - `gemini driver parses stream-json and stats tokens`
  - `opencode driver parses json stream, nested cache.read tokens, and cost`
  - `all 4 drivers tolerate non-JSON preamble lines and degrade to steps_only when usage omitted`
  - `resolveRoleRoute supports heterogeneous 4-CLI mix in one swarm`
  - `cli-worktree runner streams mocked subprocess into .swarmz/events.jsonl and audits out-of-lease diff`
  - `cli-worktree runner generates tmux attach metadata and falls back gracefully when tmux absent`
  - `detectQuotaError flags HTTP 429 and rate-limit responses`
- **Verification command:**
  ```bash
  node --test tests/cli-drivers.test.mjs
  ```

---

### `P1-F06`: Unified `swarmz` CLI & Phase 1 Automated Test Suite

#### 1. Header & Metadata
- **Feature ID:** `P1-F06`
- **Title:** Unified `swarmz` CLI & Phase 1 Automated Test Suite
- **Goal:** Implement `scripts/swarmz.mjs` exposing all 11 Phase 1 subcommands (`init|plan|run|claim|emit|artifact|verify|diff|attach|status|archive`) with consistent `--json` / human output and exit codes, plus the 3 Phase 1 automated test suites (`tests/state-store.test.mjs`, `tests/dag-and-leases.test.mjs`, `tests/cli-drivers.test.mjs`) including a real **20-process concurrency stress test**.
- **Traceability:**
  - ADRs: `ADR-001`, `ADR-002`, `ADR-004` (`attach` command), `ADR-005` (`diff`, worktree hygiene, `archive`), `ADR-006` (`verify`), `ADR-008` (`node --test`), `ADR-009`
  - Source docs: `docs/04-swarmz-architecture.md` §2 & §4, `docs/05-implementation-roadmap.md` Phase 1
- **Dependencies:** `P1-F02`, `P1-F03`, `P1-F04`, `P1-F05`
- **Parallelizable With:** None in Wave D (integrates all Wave B–C modules; unit test suites for `state-store` and `dag-and-leases` may be drafted earlier once Wave B stabilizes).

#### 2. Exact File Ownership & Module Interfaces
- `scripts/swarmz.mjs` — executable ESM entrypoint (`#!/usr/bin/env node`), using Node `node:util` `parseArgs` (zero deps). Supports global flags `--repo <path>` (default `process.cwd()`), `--json` (machine-readable stdout), `--help`, `--version`:
  1. `init --topology <t> --title <str> [--adapter portable-cli-worktree] [--run-id <id>] [--max-concurrency <n>] [--max-tokens <n>]` — checks `ensureGitRepo()`, adds `.swarmz/` to `.git/info/exclude`, initializes `.swarmz/` via `initRun()`.
  2. `plan --file <path> [--topology <t>] [--dry-run]` — loads plan JSON (e.g. `skills/swarmz/examples/supervisor-fanout.json`), validates/compiles DAG via `compileTopology()` + `validateDag()`, builds lease overlap matrix via `buildOverlapMatrix()`, writes `tasks.json` (unless `--dry-run`).
  3. `run [--wave <n>] [--task <id>] [--driver <id>] [--route <json>] [--tmux] [--dry-run]` — dispatches ready tasks (respecting `max_concurrency` and lease checks) using `cli-worktree.mjs`, creates isolated worktrees, tracks heterogeneous CLI role routes, updates task states and events, isolates failures via `propagateFaultDomain()`.
  4. `claim --task <id> --agent <name> [--mode branch|worktree|inherit] [--expected-revision <n>] [--idempotency-key <k>]` — atomically checks `checkTaskLeaseClaim()` inside `mutateState()`, assigns owner, optionally provisions worktree, transitions `ready -> claimed`, emits `task_claimed`.
  5. `emit --type <event_type> --actor <name> [--task <id>] [--provenance system|agent] [--refs <1,2>] [--data <json>] [--expected-revision <n>]` — validates and appends one event to `events.jsonl` via `appendEvent()`.
  6. `artifact --task <id> --agent <name> --summary <str> [--file <jsonPath>] [--gotchas <str>] [--refs <1,2>]` — writes `.swarmz/artifacts/<task-id>/completion.json`, transitions `running -> verifying` (if allowed), emits `board_post` (`kind: 'artifact_handoff'`).
  7. `verify --task <id> [--command <cmd>] [--verdict pass|fail] [--verifier <name>]` — executes `task.verification.command` in the task's worktree (or repo root if `inherit`), captures stdout/stderr to `.swarmz/artifacts/<task-id>/verify.log`, runs `auditDiffAgainstLeases()`, emits `verification_result`, records `verifier_verdict` when supplied, transitions to `done` (only if dual gate passes), `repair` (if `attempts < max_attempts`), or `hitl_gate`.
  8. `diff --task <id> [--file <path>] [--offset <n>] [--max-bytes <n>]` — prints paged diff and `+A/~M/-D` counts plus any `out_of_lease` warnings.
  9. `attach --task <id> | --agent <name>` — prints the `tmux` attach command (or PID / stdout log path if headless), optionally exec-attaching with `--exec` when run in an interactive TTY.
  10. `status [--since <seq>] [--events <limit>]` — prints run summary (revision, topology, task counts by status, active agents, usage totals + `telemetry_mode`, degraded/parse warnings from `readSnapshot()`/`readEvents()`).
  11. `archive [--label <str>]` — archives current run metadata into `.swarmz/runs/<run-id>/` while preserving dirty worktrees when `allow_auto_worktree_cleanup` is `false`.
- `tests/state-store.test.mjs` — covers all `P1-F02` unit tests + **20-process concurrent `swarmz claim` / `swarmz emit` stress test** spawning 20 real child processes (`node scripts/swarmz.mjs ...`) against one shared temp `.swarmz/` directory.
- `tests/dag-and-leases.test.mjs` — covers all `P1-F03` and `P1-F04` unit & temp-git-repo integration tests.
- `tests/cli-drivers.test.mjs` — covers all `P1-F05` driver normalization tests (4 CLIs with self-contained inline fixtures), heterogeneous routing, mocked subprocess streaming, `tmux` fallback, and CLI smoke tests (`init`, `plan`, `status`, `archive`).

#### 3. Implementation Tasks (Ordered Checklist)
1. Implement `scripts/swarmz.mjs` command dispatcher using `node:util` `parseArgs` with clear per-subcommand usage help, exit code mapping, and structured `--json` output mode (ensuring human text never pollutes stdout when `--json` is passed).
2. Wire exit code contract consistently across every subcommand:
   - `0`: success
   - `1`: operational / verification failure (e.g., check command exited non-zero, unexpected error)
   - `2`: invalid CLI usage / unknown subcommand / schema validation failure / cyclic DAG
   - `3`: concurrency or lease conflict (`RevisionConflictError`, `leaseConflict`, task already claimed)
   - `4`: lock timeout (`LockTimeoutError`) or not initialized (`NotInitializedError`)
3. Implement `verify --task <id>` spawning `task.verification.command` inside the task's worktree (timeout configurable, default `120000 ms`), saving combined stdout+stderr to `.swarmz/artifacts/<task-id>/verify.log`, computing `out_of_lease` via `auditDiffAgainstLeases()`, updating `task.verification.{last_exit_code, last_checked_at, verifier_verdict}`, and applying the exact state machine transition (`done` / `repair` / `hitl_gate`).
4. Implement `run` supporting wave-ordered execution using `getReadyTasks()` and `Promise.allSettled()` so a failed worker triggers `propagateFaultDomain()` *without* cancelling healthy sibling subprocesses or deleting their worktrees.
5. Leave clean command-extension hooks in `scripts/swarmz.mjs` (commented registry map or explicit unknown-subcommand error pointing to `swarmz --help`) so Phase 2 adds `serve` and Phase 3 adds `--remote-readonly` / `--bind` without rewriting Phase 1 subcommands.
6. Author `tests/state-store.test.mjs`:
   - Isolate every test in `fs.mkdtempSync(path.join(os.tmpdir(), 'swarmz-p1-'))` cleaned up in `t.after()`.
   - Implement the **20-process concurrency stress test**: seed a run with 1 contested task + 20 worker claims racing for it AND 20 concurrent `swarmz emit` subprocesses writing distinct markers. Assert: **exact 1 claim winner** (19 receive exit code `3`), **zero** JSON parse errors across `manifest.json`/`tasks.json`/`events.jsonl`, and **strictly contiguous monotonic `seq`** (`1..N`) with zero gaps or duplicates and all 20 emits present.
7. Author `tests/dag-and-leases.test.mjs` covering cycle rejection, diamond waves, all 5 topologies, fault-domain isolation, state-machine guards, bundled examples, POSIX normalization, glob overlap matrix, lease audits, `.git/info/exclude`, and full temp-repo `git worktree` lifecycle.
8. Author `tests/cli-drivers.test.mjs` with realistic inline `stream-json` fixtures for all 4 CLIs (`claude`, `codex`, `gemini`, `opencode`), non-JSON preamble handling, `steps_only` degradation, cumulative vs delta accounting, heterogeneous 4-CLI routing, mocked executable subprocess streaming end-to-end through `cli-worktree.mjs`, `tmux` attach metadata & missing-`tmux` fallback, quota error detection, and `swarmz` CLI end-to-end smoke flow (`init -> plan -> claim -> emit -> artifact -> verify -> diff -> status -> archive`).

#### 4. Data Contracts & Edge Cases
- **JSON output contract (`--json`):** Every subcommand writes exactly one valid JSON object to stdout (`{ ok: true, ... }` on success, `{ ok: false, code, message, details? }` to stderr on failure).
- **Subcommand idempotency & atomicity:** `claim` checks ownership and lease conflicts *inside* `withWriterLock()` — never as a check-then-act outside the lock.
- **`verify` security & shell handling:** Only execute `task.verification.command` declared in `tasks.json` or explicitly passed by operator via `--command`; stream stdout/stderr to `verify.log` with `maxBuffer` safety (cap log snapshot stored in event metadata, keep full log on disk).
- **Dirty repo hygiene:** `swarmz init` must leave `git status --short` clean with respect to `.swarmz/` and leave tracked `.gitignore` byte-for-byte unchanged.
- **Torn trailing-line CLI behavior:** `swarmz status` on a `.swarmz/events.jsonl` whose final line is truncated must exit `0`, render last-good snapshot, and surface the `TRUNCATED_TRAILING_LINE` warning clearly in both human and `--json` output.

#### 5. Acceptance Criteria & Verification Tests
- **Objective pass/fail criteria (maps 1:1 to Phase 1 Roadmap Acceptance Criteria 1–7):**
  1. `skills/swarmz/SKILL.md` is `< 200` lines, valid frontmatter (`name: swarmz`, third-person `description`), enforces 4-point admission gate.
  2. 20-process concurrent `swarmz claim` / `swarmz emit` stress test produces **0 duplicate owners**, **0 corrupted JSON files**, and **strictly monotonic `seq` (`1..N`)**.
  3. `dag.mjs` rejects cyclic graphs non-zero and isolates failures strictly to transitive dependents while healthy siblings transition to `done`.
  4. `leases.mjs` blocks overlapping concurrent leases when `isolation.mode === 'inherit'`, allows them on separate branches/worktrees, and flags out-of-lease edits via `git diff`.
  5. All 4 CLI drivers (`claude`, `codex`, `gemini`, `opencode`) normalize fixtures, extract `input`/`output`/`cache_read_tokens`, and degrade cleanly to `steps_only`.
  6. Truncated trailing line in `events.jsonl` does not crash `swarmz status`; reader retains last-good state and emits parse warning.
  7. `swarmz init` writes `.swarmz/` to `.git/info/exclude` without touching tracked `.gitignore`.
- **Verification commands:**
  ```bash
  chmod +x scripts/swarmz.mjs
  node --test tests/state-store.test.mjs tests/dag-and-leases.test.mjs tests/cli-drivers.test.mjs
  npm test
  ```
- **Manual CLI smoke check (scratch git repo):**
  ```bash
  TMP_REPO=$(mktemp -d) && git -C "$TMP_REPO" init -b main && git -C "$TMP_REPO" commit --allow-empty -m "init"
  node scripts/swarmz.mjs --repo "$TMP_REPO" init --topology supervisor-fanout --title "Smoke test"
  node scripts/swarmz.mjs --repo "$TMP_REPO" plan --file skills/swarmz/examples/supervisor-fanout.json
  node scripts/swarmz.mjs --repo "$TMP_REPO" status
  git -C "$TMP_REPO" status --short   # must be empty (.swarmz/ excluded via .git/info/exclude)
  ```

---

## 3. Cross-Phase Contracts Consumed by Phases 2–4

Downstream phases build directly on these Phase 1 invariants **without modifying their core schemas**:

| Consumer Phase | Phase 1 Contract Consumed | Interface / Path Guarantee |
| :--- | :--- | :--- |
| **Phase 2 (`daemon/server.mjs`, 4-view Studio UI)** | Read-only snapshots, byte-offset event tailing, diff/file inspection, `ui-state.json`, CLI `serve` extension | `readSnapshot()`, `readEvents({ since, beforeSeq, limit, byteOffset })`, `getWorktreeDiff()`, `getWorktreeStatus()`, `getSwarmzPaths()`. `events.jsonl` guarantees `seq`, `ts`, `type`, `actor`, `task_id`, `refs`, `provenance`, `data`. `agents/<name>.json` guarantees `usage` + `handle.driver` + `telemetry_mode`. `scripts/swarmz.mjs` reserves `serve [--port 0] [--open]`. |
| **Phase 3 (Auth/Steering, `--remote-readonly`, Guardrails, Hooks, `doctor`)** | Single-writer CAS/idempotency, `control.jsonl`, `ui-state.json`, lease engine, state machine, `policy.budget`/`policy.stall` | `appendControl()` enforces `CONTROL_ACTIONS`, `expected_revision` (`RevisionConflictError` → HTTP `409`), and `idempotency_key` dedup. `writeUiState()` / `readUiState()` back `/api/v1/ui-state`. `leases.mjs` powers `pre-tool-lease-guard.mjs`. `dag.mjs` powers repair/orphan/pause transitions (`max_attempts: 2`, `hitl_gate`). `detectQuotaError()` and `manifest.policy.{budget,stall}` feed `scripts/lib/guardrails.mjs`. `scripts/swarmz.mjs` reserves `serve --remote-readonly [--bind <addr>]`. |
| **Phase 4 (Antigravity Plugin, MCP App Bridge, Native Adapters)** | Adapter contract, paged diffs, skill pack layout, `ui-state.json` persistence | `scripts/lib/adapters/base.mjs` (`validateAdapter`, `createNormalizedEvent`, `normalizeUsage`) defines the contract implemented by `antigravity-swarm.mjs` and `antigravity-workflow.mjs`. `getWorktreeDiff({ offset, maxBytes })` caps chunks safely below the 1 MiB MCP App `CallToolResult` limit. `skills/swarmz/` ships intact inside the root plugin bundle with zero duplication. |
