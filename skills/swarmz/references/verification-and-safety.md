# `swarmz` Verification, Isolation & Safety Policies

These invariants protect repositories from silent write collisions, phantom `[done]` claims, runaway token spend, and accidental branch merges.

Back to [`../SKILL.md`](../SKILL.md).

---

## 1. Worktree Isolation & POSIX File Leases

- **Isolated worktrees:** Concurrent writers run inside `.swarmz/worktrees/<task-id>` on branch `swarmz/<shortRunId>/<task-id>`.
- **Clean git hygiene:** `swarmz init` adds `.swarmz/` to `.git/info/exclude` (resolved via `git rev-parse --git-common-dir`), leaving tracked `.gitignore` untouched.
- **POSIX path normalization:** All lease paths convert `\` → `/`, strip leading `./`, collapse `//`, and reject `..` traversal and absolute paths (`LeasePathError`).
- **Overlap rules:**
  - Two overlapping tasks using `isolation.mode: "inherit"` are **blocked** from running concurrently.
  - Two overlapping tasks that both use `isolation.mode: "branch"` or `"worktree"` may run concurrently in isolated checkouts and merge later via human review.
- **Deterministic backstop (`git diff`):** Even if runtime hooks fail open or are absent, `auditDiffAgainstLeases()` checks every changed and untracked file against declared `leases[]`. Read-only tasks (`leases: []`) treat **every** modified file as `out_of_lease`.

---

## 2. Dual Verification Gate & Bounded Repair

1. **Automated check:** `swarmz verify --task <id>` executes `task.verification.command` inside the task's worktree and writes combined stdout/stderr to `.swarmz/artifacts/<task-id>/verify.log`. Exact `exit_code` is persisted (`provenance: "system"`).
2. **Independent verifier (when `require_independent_verifier: true`):** A separate verifier context audits spec compliance, `git diff`, `out_of_lease` warnings, and `verify.log`, recording `--verdict pass|fail`.
3. **Bounded repair loop:** On check or verifier failure with `attempts < max_attempts` (default `2`), the task transitions to `repair` with a compact error digest. When `attempts >= max_attempts`, further `repair` transitions are blocked and the task escalates to `hitl_gate`.

A prose `[done]` message without a passing check exit code (and required verifier verdict) never transitions a task to `done`.

---

## 3. Continuous Budgets (Including `cache_read_tokens`)

Default `manifest.policy.budget`:
- `max_total_tokens`: `500000`
- `include_cache_read_tokens`: `true` (`total_tokens = input_tokens + output_tokens + cache_read_tokens`)
- `soft_warn_ratio`: `0.75` (amber warning)
- `max_cost_usd`: `4.00`
- `max_wall_seconds`: `1800`

At `100%` of any cap, new dispatches pause behind `hitl_gate` (`budget_exceeded`) while preserving all worktrees. When a CLI driver omits token telemetry, tracking falls back to `telemetry_mode: "steps_only"`.

---

## 4. Human Merge Gate & Worktree Preservation

- `require_hitl_for_merge: true` — merging task branches into the base branch always requires explicit human approval.
- `allow_auto_worktree_cleanup: false` — `removeWorktree()` and `archiveRun()` never delete dirty worktrees unless the operator explicitly forces removal.
- **No shell interpolation:** All `git` invocations use `execFile('git', args, { cwd })` with argument arrays and `realpath()` containment checks for single-file diffs.
