# `swarmz` Runtime Adapters & CLI Drivers

`swarmz` is **CLI-first**: Phases 1–3 run purely with Node.js `>= 20`, `git`, and any subset of supported terminal coding CLIs. Antigravity host integration wraps this same `skills/swarmz/` directory in Phase 4 without duplicating core logic.

Back to [`../SKILL.md`](../SKILL.md).

---

## 1. Primary Adapter: `portable-cli-worktree`

Implemented in `scripts/lib/adapters/cli-worktree.mjs`. Spawns heterogeneous headless subprocesses inside isolated `.swarmz/worktrees/<task-id>` checkouts, streams line-buffered JSON into `.swarmz/events.jsonl`, tracks OS PIDs and optional `tmux` panes, and audits `git diff` against declared `leases[]`.

### Built-In CLI Drivers (`scripts/lib/adapters/drivers/`)

| Driver ID | Binary | Headless JSON Args | `cache_read_tokens` Source | `cost_usd` Source | Usage Mode |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `claude` | `claude` | `--output-format stream-json --verbose` | `cache_read_input_tokens` | `total_cost_usd` | `cumulative` (on `result`) |
| `codex` | `codex` | `exec --json` | `usage.cached_input_tokens` | `usage.cost_usd` (optional) | `delta` / `cumulative` |
| `gemini` | `gemini` | `--output-format stream-json` | `stats.cached` / `stats.cache_read_tokens` | `stats.cost_usd` (optional) | `cumulative` (on `result`) |
| `opencode` | `opencode` | `run --format json` | `tokens.cache.read` | `cost` | `delta` |

- Drivers tolerate non-JSON preamble/banner lines (`{ kind: "raw_text", text }`) without crashing.
- When a CLI omits token counts, `normalizeUsage()` emits `telemetry_mode: "steps_only"` and counts `steps`.
- Quota/rate-limit output (`429`, `rate limit`, `quota exceeded`, `insufficient_quota`, `resource_exhausted`) is flagged via `detectQuotaError()` so the runner routes the task to `hitl_gate` (`reason: "quota_exceeded"`).

### Heterogeneous Role Routing

Assign different CLIs and models per role in a single run via `--route`:

```json
{
  "coordinator": { "driver": "claude", "model": "opus" },
  "verifier": { "driver": "codex", "model": "o3" },
  "worker": { "driver": "gemini", "model": "flash" },
  "reviewer": { "driver": "opencode" }
}
```

### Optional `tmux` Attach Escape Hatch

- Pass `--tmux` to `swarmz run` to spawn workers inside detached `tmux` sessions (`swarmz-<run>-<agent>`) with pane metadata recorded on `.swarmz/agents/<name>.json` (`handle.tmux_pane`, `handle.tmux_session`).
- Inspect the attach command anytime with `node scripts/swarmz.mjs attach --agent <name>` (or `--task <id>`).
- If `tmux` is unavailable on the host, the runner degrades cleanly to a headless subprocess and records a warning event.

---

## 2. Secondary Integration Layer (Phase 4 — Antigravity Plugin)

The Phase 4 Antigravity plugin wraps this exact repository root (`skills/swarmz/`, `scripts/`, `ui/`) without duplicating skill files. Planned secondary adapters implement `scripts/lib/adapters/base.mjs`:

| Adapter ID | Underlying Primitive | Role |
| :--- | :--- | :--- |
| `antigravity-swarm` | Native `swarm` (`add`, `post_message`, `swarm_wait`) | Mirrors native board events into `.swarmz/events.jsonl` |
| `antigravity-workflow` | Native `run_workflow` (Python) | Fault-isolated wrapper preventing fail-fast branch loss |

Use `portable-cli-worktree` whenever IDE independence or heterogeneous CLI mixes are required.
