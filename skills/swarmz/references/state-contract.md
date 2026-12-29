# `swarmz` `.swarmz/` State & Event Contract

All runtimes share the single-writer `.swarmz/` contract implemented in `scripts/lib/state-store.mjs`. Never hand-edit these files while a swarm is active.

Back to [`../SKILL.md`](../SKILL.md).

---

## 1. Directory Layout

```text
.swarmz/
├── writer.lock              # Ephemeral O_CREAT|O_EXCL mutex ({ pid, token, acquired_at })
├── manifest.json            # Run metadata, topology, adapter, policy, revision, usage_totals
├── tasks.json               # DAG tasks, dependencies, leases, isolation, verification, hitl_gate
├── events.jsonl             # Append-only monotonic seq event log (#seq source of truth)
├── control.jsonl            # Append-only steering queue (idempotency_key + expected_revision)
├── agents/<name>.json       # Per-agent status, handle, isolation, heartbeat, usage
├── artifacts/<task-id>/     # completion.json and verify.log
├── worktrees/<task-id>/     # Isolated git worktrees (excluded via .git/info/exclude)
├── ui-state.json            # Optional Studio UI preferences and drafts
└── runs/<run-id>/           # Archived completed runs
```

---

## 2. Single-Writer Concurrency Invariants

1. **Exclusive lock:** Every write acquires `writer.lock` using `O_CREAT | O_EXCL` with a random owner token. Stale locks older than `5000 ms` (with dead PID or expired age) are recovered safely after re-checking the lock token.
2. **Atomic snapshots:** `manifest.json`, `tasks.json`, `agents/<name>.json`, and `ui-state.json` are written to `.<name>.tmp.<pid>.<hex>`, `fsync`ed, closed, and atomically `rename()`d into place (`tasks.json` is written before `manifest.json`).
3. **Revision lockstep:** `manifest.json.revision === tasks.json.revision` after every committed `mutateState()`.
4. **Optimistic concurrency & idempotency:** Mutations accept `expected_revision` (throws `RevisionConflictError` on mismatch) and `idempotency_key` (rolling window of 1,000 seen keys prevents duplicate side effects).
5. **Append-only `events.jsonl`:** Monotonic integer `seq` (`1, 2, 3...`), trailing `\n`. Defensive readers drop incomplete trailing lines after a crash and record a `TRUNCATED_TRAILING_LINE` warning; the next append prefixes `\n` if needed so lines never fuse.

---

## 3. Core Record Shapes

### Event (`events.jsonl`)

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

- `provenance`: `"system"` (verified runtime facts, exit codes, diffs, lock events) or `"agent"` (LLM prose summaries).

### Control Command (`control.jsonl`)

```json
{
  "cmd_id": "cmd_01",
  "ts": "2026-12-30T01:07:41.000Z",
  "source": "studio_web",
  "actor": "human",
  "action": "approve",
  "target": { "task_id": "t1-jwt-verifier" },
  "payload": {},
  "expected_revision": 14,
  "idempotency_key": "ui-8f3c1a2e"
}
```

- `action` enum: `pause`, `resume`, `steer`, `approve`, `reject`, `redirect`, `raise_budget`, `kill`, `retry_from_checkpoint`, `requeue_orphan`.

### Telemetry Mode (`manifest.usage_totals.telemetry_mode`)

- `"tokens_and_cost"`: At least one agent reports token counts and `cost_usd !== null`.
- `"tokens_only"`: Token counts reported without dollar cost.
- `"steps_only"`: No token counts reported; fall back to step caps.

`total_tokens = input_tokens + output_tokens + cache_read_tokens`.

---

## 4. Task State Machine (13 States)

`pending`, `ready`, `claimed`, `running`, `paused`, `verifying`, `repair`, `hitl_gate`, `blocked_upstream`, `stalled`, `orphaned`, `done`, `failed`.

Terminal states: `done`, `failed`.

Key transition guards:
- `pending -> ready`: All `depends_on` tasks must be `done`.
- `ready -> claimed`: Must have zero blocking lease conflicts (`isolation.mode === "inherit"` blocks overlaps; `"branch"` / `"worktree"` allows parallel isolated edits).
- `verifying -> done`: Requires `last_exit_code === 0` (unless `verification.command === null`) and `verifier_verdict === "pass"` when `require_independent_verifier === true`.
- `verifying -> repair`: Allowed only when `attempts < max_attempts`; otherwise route to `hitl_gate`.
- `failed`: Triggers `propagateFaultDomain()` marking only transitive `pending` / `ready` dependents as `blocked_upstream`.
