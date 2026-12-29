# `swarmz` Roles, Brief Templates & Model Routing

Roles separate coordination, implementation, independent verification, and liveness supervision. Keep briefs compact and artifact-driven — pass `.swarmz/artifacts/<task-id>/completion.json` paths and `#seq` references instead of raw transcripts.

Back to [`../SKILL.md`](../SKILL.md).

---

## 1. Role Summary & Recommended Tiers

| Role | Responsibility | Allowed Writes | Recommended CLI / Model Tier |
| :--- | :--- | :--- | :--- |
| **`coordinator`** | Run admission gate, compile DAG, route waves, handle escalations, summarize `#seq` evidence | `.swarmz/` via `swarmz` CLI only | Strong reasoning model (e.g., Claude Opus / Sonnet, Codex `o3`) |
| **`worker`** | Execute one scoped task inside assigned worktree/leases, run local checks, emit `completion.json` | Files matching task `leases[]` inside `.swarmz/worktrees/<task-id>` | Fast, cost-efficient model (e.g., Gemini Flash, Claude Sonnet, OpenCode) |
| **`verifier`** | Audit task spec compliance, `git diff`, `verify.log`, and suspicious test edits from a fresh context | Read-only (`leases: []`); posts verdict via `swarmz verify --verdict` | Independent provider/model from `worker` when possible |
| **`watchdog`** | Monitor idle timers (`120s / 240s / 480s`), PID/tmux liveness, deadlocks, and orphan recovery | Read-only; emits `stall_alert` (`system` provenance) | Deterministic timer first (zero LLM tokens) |

---

## 2. Worker Brief Template

Provide only:
1. **Task ID & Goal:** Exact sentence describing the deliverable.
2. **Scope & Leases:** Exact POSIX globs the worker may edit; explicitly forbid edits outside `leases[]`.
3. **Upstream Inputs:** Paths to upstream `completion.json` files and relevant `#seq` references.
4. **Verification Command:** Exact command that must exit `0`.
5. **Completion Contract:** Emit `completion.json` via `swarmz artifact` with `summary`, `changed_files`, `verification`, `gotchas`, and `#seq` citations.

---

## 3. Independent Verifier Brief Template

Provide **only**:
1. Original acceptance criteria / task spec.
2. Worker `completion.json` path (treat prose as untrusted `provenance: "agent"`).
3. Paged `git diff` (`swarmz diff --task <id>`) and `out_of_lease` list.
4. Raw `verify.log` exit code and output.

Verifier checks:
- Acceptance criteria satisfied with zero missing edge cases.
- Zero unauthorized `out_of_lease` edits.
- No weakened, skipped, or deleted test assertions masking defects.
- Final verdict recorded via `swarmz verify --task <id> --verdict pass|fail --verifier <name>`.

---

## 4. Citation & Completion Markers

- Cite factual log entries with `#seq` (e.g., `"Tests passed (#18)"`). Posts missing `#seq` refs or a passing `verification_result` render as `uncited` / `unverified` in downstream tooling.
- Prefix handoff summaries with `[done]` only after checks have run.
- Always surface caveats, assumptions, and follow-up debt under `gotchas`.
