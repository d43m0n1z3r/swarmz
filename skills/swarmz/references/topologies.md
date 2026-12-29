# `swarmz` Adaptive Topologies

All five topologies compile into one canonical `.swarmz/tasks.json` DAG and emit events to `.swarmz/events.jsonl`. Select the smallest topology that fits the dependency structure and file boundaries.

Back to [`../SKILL.md`](../SKILL.md).

---

## 1. `supervisor-fanout`

- **Best for:** Independent feature slices, multi-module refactors, parallel audits.
- **DAG shape:** Optional `plan` → parallel workers `[w1, w2, ..., wn]` → optional `verify` → `integrate`.
- **Defaults:** `max_concurrency: 4`, `isolation.mode: "branch"`, `max_attempts: 2`, `require_hitl_for_merge: true`.
- **Coordination:** Coordinator dispatches compact briefs; workers execute in isolated `.swarmz/worktrees/<task-id>` branches, emit `completion.json`, and pass verification before `integrate` reaches `hitl_gate`.
- **Runnable example:** [`../examples/supervisor-fanout.json`](../examples/supervisor-fanout.json).

---

## 2. `pipeline`

- **Best for:** Sequential stages where each stage benefits from a fresh context or different model tier (e.g., spec → implement → test → docs).
- **DAG shape:** `s1` → `s2` → `s3` → `s4` (each edge gated by an artifact and optional verification command).
- **Defaults:** `max_concurrency: 1`, `max_attempts: 2`, `require_hitl_for_merge: true`.
- **Coordination:** Stage `k` consumes only stage `k-1`'s structured `.swarmz/artifacts/<prev-id>/completion.json` and referenced `#seq` facts — never raw chat transcripts.

---

## 3. `peer-blackboard`

- **Best for:** Open-ended architecture research, trade-off comparisons, root-cause investigation.
- **DAG shape:** Parallel read-only researchers `[r1, r2, ..., rn]` → `synthesize`.
- **Defaults:** `max_concurrency: 4`, `isolation.mode: "inherit"`, `leases: []`, `max_rounds: 3`.
- **Coordination:** Researchers publish findings as `board_post` events citing prior `#seq` entries. Because `leases` is empty, `auditDiffAgainstLeases()` flags **any** file modification as `out_of_lease`.

---

## 4. `spec-verifier`

- **Best for:** High-risk bug fixes, security patches, strict specification changes.
- **DAG shape:** `impl` → `verify` (`require_independent_verifier: true`) with bounded `repair` loop (`max_attempts: 2`) → `hitl_gate` (`pre_merge`).
- **Defaults:** `max_concurrency: 1`, `isolation.mode: "branch"`, `max_attempts: 2`, `require_independent_verifier: true`.
- **Coordination:** A fresh independent verifier (separate context and optionally higher-tier CLI/model) inspects only the task spec, `completion.json`, `git diff`, and `verify.log`.
- **Runnable example:** [`../examples/spec-verifier.json`](../examples/spec-verifier.json).

---

## 5. `claim-pool`

- **Best for:** Homogeneous batch work (file migrations, test triage, codemods).
- **DAG shape:** Flat pool of independent leaf tasks `[t1, t2, ..., tn]` with `depends_on: []`, `wave: 1`, and initial `status: "ready"`.
- **Defaults:** `max_concurrency: 4`, `isolation.mode: "branch"`, `max_attempts: 2`.
- **Coordination:** Workers atomically race to claim tasks via `swarmz claim` (serialized by `writer.lock`). Overlapping leases are allowed **only** when both tasks run in isolated `branch`/`worktree` modes.

---

## Shared Fault-Domain Isolation Rule

On failure of task `T`:
- Only **transitive** `pending` or `ready` dependents of `T` transition to `blocked_upstream`.
- Unrelated sibling tasks continue running and preserve their worktrees and artifacts until the operator intervenes.
- Never apply fail-fast cancellation across independent branches.
