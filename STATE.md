# STATE.md — Canonical Project State (`swarmz`)

> **Updated:** `2026-12-30` · **Branch:** `main` · **Base Commit:** `be887e5`
> **Active Stage:** Phases 1–4 Complete & Verified (`98/98` tests, web & MCP Studio bundles built, `doctor.mjs` green) → **Ready for `v0.1.0` release**

---

## Snapshot

| Workstream | Artifact(s) | Status | Notes |
| :--- | :--- | :--- | :--- |
| **OSS Swarm Research** | [`docs/01-opensource-swarm-research.md`](docs/01-opensource-swarm-research.md) | **verified** | 20 verified OSS projects, 10-column matrix, 10 reusable patterns. |
| **Interactive UI Research** | [`docs/02-interactive-ui-research.md`](docs/02-interactive-ui-research.md) | **verified** | Audited Antigravity `swarm_board`, OSS UIs, Hybrid delivery recommendation. |
| **Gap Analysis & Strategy** | [`docs/03-gap-analysis-and-strategy.md`](docs/03-gap-analysis-and-strategy.md) | **verified** | 12-gap matrix, 10 failure modes, Combine / Adapt / Reject blueprint. |
| **Architecture & Roadmap** | [`docs/04-swarmz-architecture.md`](docs/04-swarmz-architecture.md), [`docs/05-implementation-roadmap.md`](docs/05-implementation-roadmap.md) | **verified** | v1.1 CLI-first spec, `.swarmz/` schemas, 4-view Studio, 11-item risk register. |
| **Locked ADRs** | [`docs/06-decisions-adr.md`](docs/06-decisions-adr.md) | **verified** | `ADR-001`–`ADR-011` accepted via `/grill-me` interviews. |
| **24-Feature Dev Plan** | [`dev-plan/README.md`](dev-plan/README.md), `dev-plan/phase-1..4*.md` | **verified** | `P1-F01`–`P4-F06` cross-audited by `plan-verifier`; zero placeholders. |
| **Visual Identity & Assets** | [`assets/banner.svg`](assets/banner.svg), [`dev-plan/assets/swarmz-studio-ui-mockup.png`](dev-plan/assets/swarmz-studio-ui-mockup.png) | **verified** | Full Daemon Arcade Cabinet + Linux Ops Arcade Bunker (`ADR-011`). |
| **Root Documentation & Rules** | [`README.md`](README.md), [`AGENTS.md`](AGENTS.md), [`.gitignore`](.gitignore) | **verified** | Command vocabulary (`bookkeeping`, `commit`, `push`, `release`) + manual Graphify rules. |
| **Second Brain (`graphify-out/`)** | [`graphify-out/graph.json`](graphify-out/graph.json), [`graphify-out/GRAPH_REPORT.md`](graphify-out/GRAPH_REPORT.md), [`graphify-out/graph.html`](graphify-out/graph.html), [`scripts/render-second-brain.mjs`](scripts/render-second-brain.mjs) | **verified** | Custom offline Pixel-Cyber-Harness UI; refreshed during `bookkeeping`. |
| **Phase 1: Core & 4-CLI Runner** | `P1-F01`–`P1-F06` ([`package.json`](package.json), [`skills/swarmz/SKILL.md`](skills/swarmz/SKILL.md), `scripts/lib/`, [`scripts/swarmz.mjs`](scripts/swarmz.mjs), `tests/`) | **verified** | Zero-dep ESM core (`"dependencies": {}`); `SKILL.md` is `78` lines; `state-store`, `dag-and-leases`, and `cli-drivers` suites pass (`EV-004`). |
| **Phase 2: 4-View Live Studio** | `P2-F01`–`P2-F06` ([`daemon/server.mjs`](daemon/server.mjs), [`ui/`](ui/), [`tests/daemon-api.test.mjs`](tests/daemon-api.test.mjs)) | **verified** | Loopback read-only SSE daemon (`405` on writes, DNS-rebinding & traversal guards); React/TS/Vite 4-view UI builds cleanly (`0.86 kB` `index.html`, `EV-004`). |
| **Phase 3: Steering & Guardrails** | `P3-F01`–`P3-F06` ([`daemon/auth.mjs`](daemon/auth.mjs), [`daemon/server.mjs`](daemon/server.mjs), [`scripts/lib/guardrails.mjs`](scripts/lib/guardrails.mjs), [`hooks.json`](hooks.json), `scripts/hooks/`, [`scripts/doctor.mjs`](scripts/doctor.mjs), [`ui/src/views/SteeringBar.tsx`](ui/src/views/SteeringBar.tsx), `tests/`) | **verified** | Bearer auth/CSRF/CAS control queue, `/ws` read-only logs, `--remote-readonly` `403` write block (`ADR-010`, exit `2` on unsafe bind), `SteeringBar` + Replay Safety Lock + `tmux` attach, stall/budget/repair guardrails, root `hooks.json` + `doctor.mjs` (`7 pass, 1 warn, 0 fail`; `EV-005`). |
| **Phase 4: Antigravity Plugin / MCP** | `P4-F01`–`P4-F06` ([`plugin.json`](plugin.json), [`mcp_config.json`](mcp_config.json), [`rules/AGENTS.md`](rules/AGENTS.md), [`assets/logo.svg`](assets/logo.svg), [`daemon/mcp-bridge.mjs`](daemon/mcp-bridge.mjs), [`ui/src/transport/mcp-client.ts`](ui/src/transport/mcp-client.ts), `scripts/lib/adapters/antigravity-*.mjs`, `tests/mcp-*.test.mjs`, `tests/antigravity-adapters.test.mjs`) | **verified** | Single-file `ui/dist/mcp/app.html` (`< 10 MiB`, zero external loaders), `open_swarmz` (`aux_pane` & `global`), 5 app-visibility tools, native `swarm`/`run_workflow` adapters, symlink-safe entrypoints, CLI `upsertAgent` + UI owner fallback, Isometric Linux Ops Arcade Bunker with moving pixel daemons & flicker-free `rAF` (`98/98` tests, `11 pass, 1 warn, 0 fail`; `EV-006`). |

---

## Key Parameters (Locked)

- **Target Priority:** Cross-harness **CLI-first** (`claude`, `codex`, `gemini`, `opencode`); Antigravity is secondary (Phase 4) (`ADR-001`, `ADR-002`).
- **Stack:** Node.js `>=20` (zero-dep ESM core) + React + TypeScript + Vite (`ADR-008`).
- **State Contract:** Single-writer `.swarmz/` (`writer.lock`, atomic temp/`fsync`/rename, monotonic `seq` `events.jsonl`, `control.jsonl`).
- **Safety & Budgets:** Isolated `git worktree` + file leases + human merge gate (`ADR-005`); dual verification + `max_attempts: 2` (`ADR-006`); `75%` soft warn / `100%` auto-pause incl. `cache_read_tokens` (`ADR-007`); `--remote-readonly` Bearer auth + router-level `403` write block (`ADR-010`).
- **Signature Theme:** `Daemon Arcade` default (`#060912` / `#00E5FF` / `#FF2A6D` / `#8B5CF6` / `#39FF88` / `#FFD166`) + `Host Adaptive` + `Minimal Stealth` (`ADR-011`).

---

## Health & Blockers

- **Blockers:** None.
- **Tracked Risks:** `R1`–`R11` in [`docs/05-implementation-roadmap.md`](docs/05-implementation-roadmap.md#risk-register).
- **Remote:** `origin` → `https://github.com/d43m0n1z3r/swarmz.git` (`main`).
