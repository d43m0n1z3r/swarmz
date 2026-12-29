# Swarmz Plugin Rules

- Never directly edit `.swarmz/manifest.json`, `.swarmz/tasks.json`, `.swarmz/events.jsonl`, `.swarmz/agents/*.json`, or `.swarmz/control.jsonl`. Route all state mutations through `scripts/swarmz.mjs` or `scripts/lib/state-store.mjs`.
- Run the 4-point admission gate in `skills/swarmz/SKILL.md` before initializing a swarm or spawning concurrent workers.
- Respect declared POSIX file `leases` and isolated `git worktree` branches; read-only tasks must not modify files.
- Never trust unverified `[done]` prose claims. Require passing automated checks (`exit_code == 0`) and independent verifier approval when configured.
- Never auto-merge branches or auto-delete dirty worktrees without explicit human approval (`require_hitl_for_merge: true`, `allow_auto_worktree_cleanup: false`).
