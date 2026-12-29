---
name: swarmz
description: Orchestrates cross-harness, CLI-first multi-agent swarms with isolated git worktrees, declared file leases, dual verification gates, and a single-writer .swarmz/ ledger. Use for parallel multi-file refactors, independent verifier reviews, or heterogeneous Claude/Codex/Gemini/OpenCode runs; skip for single-file or sequential edits.
---

# `swarmz` — Cross-Harness Swarm Skill

`swarmz` coordinates 2–8 concurrent coding agents over a single-writer `.swarmz/` state contract and isolated `git worktree` checkouts. Prefer headless `stream-json` CLI subprocesses (`claude`, `codex`, `gemini`, `opencode`) with optional `tmux` attach fallback.

## 1. Mandatory 4-Point Admission Gate

Check **all four** criteria before running `swarmz init` or spawning any worker:

1. **Independence:** At least **2–3 discrete slices** can progress in parallel or benefit from an independent verifier context.
2. **File Separation:** Concurrent writers run in isolated `git worktree` branches (`branch` / `worktree` mode) or hold mathematically disjoint declared POSIX `leases`.
3. **Verifiable Done Criteria:** Every slice has an objective check (command exit code, schema validation, or independent review rubric).
4. **Net Efficiency:** Expected parallel time saved or isolation quality outweighs coordination and token overhead (`input + output + cache_read_tokens`).

> **Refusal rule:** If **any** check fails, do **not** initialize a swarm. Execute the task as a single agent or a single sequential subagent.

## 2. Topology Selector

All 5 topologies compile into the same `.swarmz/tasks.json` DAG and `.swarmz/events.jsonl` stream. See [`./references/topologies.md`](./references/topologies.md) for templates and defaults.

| Topology | Use When | DAG Shape | Default Concurrency |
| :--- | :--- | :--- | :---: |
| `supervisor-fanout` | Independent feature slices, multi-module refactors | `plan` → `[w1..wn]` → `verify` → `integrate` | `4` |
| `pipeline` | Sequential stages needing distinct contexts/models | `s1` → `s2` → `s3` → `s4` | `1` |
| `peer-blackboard` | Open-ended research or root-cause investigation (read-only) | `[r1..rn]` → `synthesize` (`max_rounds: 3`) | `4` |
| `spec-verifier` | High-risk bug fixes or strict spec changes | `impl` → dual gate → bounded `repair` → `hitl_gate` | `1` |
| `claim-pool` | Homogeneous batch work (migrations, test triage) | Flat pool `[t1..tn]` claimed via `writer.lock` | `4` |

## 3. Compact CLI Workflow

Run from the target repository root (or pass `--repo <path>`). Add `--json` for structured output.

```bash
# 1. Initialize .swarmz/ (adds .swarmz/ to .git/info/exclude; never edits .gitignore)
node scripts/swarmz.mjs init --topology supervisor-fanout --title "Split auth middleware"

# 2. Validate, check lease overlaps, and compile DAG
node scripts/swarmz.mjs plan --file ./skills/swarmz/examples/supervisor-fanout.json

# 3. Dispatch ready waves via CLI runner (optional --route JSON or --tmux)
node scripts/swarmz.mjs run --wave 1

# Or manually claim / emit / hand off artifacts per worker
node scripts/swarmz.mjs claim --task t1-jwt-verifier --agent worker-jwt --mode branch
node scripts/swarmz.mjs emit --type tool_step --actor worker-jwt --task t1-jwt-verifier --data '{"summary":"edit jwt.ts"}'
node scripts/swarmz.mjs artifact --task t1-jwt-verifier --agent worker-jwt --summary "Extracted JWT verifier"

# 4. Run dual verification gate, inspect paged diff, attach if needed, check status, archive
node scripts/swarmz.mjs verify --task t1-jwt-verifier
node scripts/swarmz.mjs diff --task t1-jwt-verifier --offset 0 --max-bytes 16384
node scripts/swarmz.mjs attach --agent worker-jwt
node scripts/swarmz.mjs status
node scripts/swarmz.mjs archive
```

Exit codes: `0` success · `1` operational/verify failure · `2` usage/schema/cycle error · `3` revision/lease/claim conflict · `4` lock timeout or uninitialized.

## 4. Hard Rules & `.swarmz/` Contract

- **Never hand-edit `.swarmz/` JSON or JSONL directly.** All mutations must go through `scripts/swarmz.mjs` or `scripts/lib/state-store.mjs` (`writer.lock`, atomic temp/`fsync`/rename, monotonic `seq`, `expected_revision` CAS, `idempotency_key` dedup).
- **Never merge without human approval.** `require_hitl_for_merge` defaults to `true`, and `allow_auto_worktree_cleanup` defaults to `false` (dirty worktrees are never auto-deleted).
- **Never trust unverified `[done]` prose.** Code-writing tasks require `exit_code == 0` (plus an independent `verifier` pass when `require_independent_verifier: true`). Failed checks enter bounded repair (`max_attempts: 2`) before escalating to `hitl_gate`.
- **Fault-domain isolation:** A failed task marks only its transitive dependents `blocked_upstream`; healthy sibling worktrees keep running and remain intact.
- **Count cached tokens in budgets:** Budgets track `input_tokens + output_tokens + cache_read_tokens` (`75%` soft warn / `100%` hard auto-pause), degrading to `steps_only` when a CLI omits token counts.

## 5. References & Examples (Load On Demand)

- **Topologies & DAG templates:** [`./references/topologies.md`](./references/topologies.md)
- **Role briefs & routing:** [`./references/roles.md`](./references/roles.md)
- **`.swarmz/` schemas & state machine:** [`./references/state-contract.md`](./references/state-contract.md)
- **CLI drivers & adapter map:** [`./references/adapters.md`](./references/adapters.md)
- **Leases, verification & safety:** [`./references/verification-and-safety.md`](./references/verification-and-safety.md)
- **Example DAG — `supervisor-fanout`:** [`./examples/supervisor-fanout.json`](./examples/supervisor-fanout.json)
- **Example DAG — `spec-verifier`:** [`./examples/spec-verifier.json`](./examples/spec-verifier.json)
