<div align="center">

<img src="./assets/banner.svg" alt="SWARMZ — Cross-Harness Multi-Agent Swarm Skill and Live Studio" width="100%" />

<br />

<img src="https://img.shields.io/badge/STATUS-v0.3.0_%C2%B7_PHASES_1--4_VERIFIED-39FF88?style=for-the-badge&logoColor=060912" alt="Status: v0.3.0 · Phases 1-4 Verified" />
<img src="https://img.shields.io/badge/CLI--FIRST-CLAUDE_%C2%B7_CODEX_%C2%B7_GEMINI_%C2%B7_OPENCODE-00E5FF?style=for-the-badge&logoColor=060912" alt="CLI-First: Claude, Codex, Gemini, OpenCode" />
<img src="https://img.shields.io/badge/NODE-%3E%3D20_ESM-39FF88?style=for-the-badge&logo=nodedotjs&logoColor=060912" alt="Node >= 20 ESM" />
<img src="https://img.shields.io/badge/PLAN-24_FEATURES_%C2%B7_11_ADRS-FF2A6D?style=for-the-badge" alt="24 Features, 11 ADRs" />
<img src="https://img.shields.io/badge/UI-4--VIEW_LIVE_STUDIO-FFD166?style=for-the-badge&logoColor=060912" alt="4-View Live Studio" />

<br />

**A cross-harness, CLI-first agent swarm skill with isolated `git worktree` execution, dual verification gates, continuous budgets, and a 4-view interactive command center.**

[Preview](#swarmz-live-studio-preview) · [Why `swarmz`](#why-swarmz) · [Topologies](#adaptive-topologies) · [Architecture](#architecture-at-a-glance) · [Docs](#repository-map) · [Dev Plan](#development-roadmap)

</div>

---

## Swarmz Live Studio Preview

<div align="center">

<img src="./dev-plan/assets/swarmz-studio-ui-mockup.png" alt="Swarmz Live Studio — Full Daemon Arcade Cabinet and Linux Ops Arcade Bunker" width="100%" />

<sub><em>Swarmz Live Studio concept — Full Daemon Arcade Cabinet default theme (<code>#060912</code> / <code>#00E5FF</code> / <code>#FF2A6D</code> / <code>#8B5CF6</code> / <code>#39FF88</code> / <code>#FFD166</code>) with pure engineering copy (<code>ADR-011</code>).</em></sub>

</div>

| View Key | Workspace Mode | What It Shows |
| :---: | :--- | :--- |
| **`1`** | **Mission-Control Stage** | Live agent cards (CLI driver badge, shimmer activity, budget bar), urgency-ranked Attention Queue, provenance badges (`unverified` / `uncited`), optional sandboxed Narrator frame. |
| **`2`** | **Linux Ops Arcade Bunker** | Isometric dark server room fused with retro arcade cabinets, pulsing cyan/magenta fiber cables, and horned pixel daemons working across **Coding Desk · Test Bench · Verifier Table · Waiting Lounge**. |
| **`3`** | **Kanban & Diffs** | 5-column board (`Queued → Running → Verifying → Ready to Merge → Done`) with lazy-paged, escaped side-by-side worktree diffs and `out_of_lease` warnings. |
| **`4`** | **Graph & Replay** | Switchable **Task DAG Waves**, **Honeycomb Hive**, and **SVG `@mention` Graph** with `0.5×–8×` time-travel replay scrubber and zero-dependency **GIF89a export** (Graph & Ops Bunker). |

> **One-click theme modes:** **`Daemon Arcade`** (signature default) · **`Host Adaptive`** (20 host light/dark tokens) · **`Minimal Stealth`** (disables CRT scanlines & neon glows for distraction-free diff reading) — with full `prefers-reduced-motion` support.

---

## Why `swarmz`?

Open-source swarm tooling fractures into portable `SKILL.md` packs with no runtime control, `git worktree` GUIs with weak DAG coordination, and heavy SDK frameworks locked to Python or one IDE. **`swarmz` fuses the strongest proven primitive from each layer into one lean system:**

- **Skill-first, CLI-first (`ADR-001`, `ADR-002`):** Progressive-disclosure `SKILL.md` with an upfront 4-point *"should this be a swarm?"* admission gate. Primary runner spawns heterogeneous headless `stream-json` subprocesses across **Claude Code, Codex, Gemini CLI, and OpenCode** — with optional `tmux` attach escape hatch.
- **Zero-collision isolation (`ADR-005`):** Every concurrent writer gets an isolated `git worktree` under `.swarmz/worktrees/<task-id>` (excluded via `.git/info/exclude`), declared POSIX file `leases`, and a **human-approved merge gate** (`require_hitl_for_merge: true`, `allow_auto_worktree_cleanup: false`).
- **Single-writer durable ledger:** Atomic temp/`fsync`/rename snapshots (`manifest.json`, `tasks.json`, `agents/<name>.json`) plus append-only monotonic `seq` `events.jsonl` and `control.jsonl` — zero Dolt server, zero SQLite+JSONL dual-sync corruption.
- **Evidence over prose (`ADR-006`):** Automated checks (`exit_code == 0`) + optional independent `verifier` sub-agent gate `done`, with bounded auto-repair (`max_attempts: 2`) before escalating to human review.
- **Continuous budgets & stall guardrails (`ADR-007`):** Tracks `input + output + cache_read_tokens` continuously (**75%** soft warn / **100%** hard auto-pause preserving worktrees), role-based CLI/model routing, `steps_only` fallback, deterministic stall/deadlock/orphan detection (`120s / 240s / 480s`), and `scripts/doctor.mjs`.
- **Safe steering & opt-in LAN viewing (`ADR-004`, `ADR-010`):** Tiered controls live strictly in trusted chrome (`Pause`, `Steer next turn...`, `Open in tmux`, confirmed `Approve Merge` / `Kill`), guarded by **Replay Safety Lock** and `expected_revision` / `idempotency_key`. Default bind stays `127.0.0.1`; explicit `--remote-readonly` enforces Bearer auth and **router-level `403` blocks on all `POST`/`PUT`/`PATCH`/`DELETE` routes**.
- **Secondary Antigravity integration (Phase 4):** Optional plugin bundle (`plugin.json`, root `hooks.json`, `mcp_config.json`), thin `ui://swarmz/app.html` MCP App bridge (`visibility: ["app"]` tools), and native `swarm` / fault-isolated `run_workflow` adapters.

---

## Adaptive Topologies

All 5 topologies compile down to the exact same `.swarmz/tasks.json` DAG and `.swarmz/events.jsonl` ledger:

| Topology | Best For | Execution Shape |
| :--- | :--- | :--- |
| **`supervisor-fanout`** | Independent feature slices, multi-module refactors | `plan` → parallel `[w1..wn]` → `verify` → `integrate` |
| **`pipeline`** | Sequential stages with distinct models/contexts | `s1` → `s2` → `s3` → `s4` (artifact-gated edges) |
| **`peer-blackboard`** | Open-ended research & architecture investigation | Bounded `#seq` exchange (`max_rounds: 3`, read-only) |
| **`spec-verifier`** | High-risk bug fixes & strict spec changes | `impl` → dual gate → bounded `repair` → `hitl_gate` |
| **`claim-pool`** | Homogeneous batch work (migrations, test triage) | Leaf task pool claimed atomically via `writer.lock` |

---

## Architecture at a Glance

```mermaid
flowchart TB
  User["User / Operator"] --> Skill["skills/swarmz/SKILL.md\n(Admission Gate + 5 Topologies)"]
  Skill -. "lazy-load" .-> Refs["references/\n(Topologies, Roles, Schemas, Safety)"]
  Skill --> Engine["Orchestration Engine\n(DAG Planner + Adapter Router)"]

  subgraph Adapters["Runtime Adapters (CLI-First)"]
    CLI["PRIMARY: portable-cli-worktree\n(claude · codex · gemini · opencode\nstream-json + git worktree + tmux)"]
    AG["SECONDARY (Phase 4): Antigravity\n(swarm / invoke_subagent / run_workflow)"]
  end

  subgraph State["Single-Writer .swarmz/ Contract"]
    Files["manifest.json · tasks.json\nevents.jsonl · agents/*.json\ncontrol.jsonl · artifacts/ · worktrees/"]
  end

  subgraph Daemon["Local Daemon (127.0.0.1 default; opt-in --remote-readonly)"]
    Core["Serialized Writer (Lock + CAS)\nGuardrails (Stall / Lease / Budget / Verify)\nSSE Push + Bearer POST (403 on LAN readonly)"]
  end

  subgraph Studio["Swarmz Live Studio (4-View Hybrid UI)"]
    Web["Portable Web UI (React + TS + Vite)\n1 Stage · 2 Ops Bunker · 3 Kanban/Diffs · 4 Graph/Replay"]
    MCP["Thin MCP App Bridge (Phase 4)\n(ui://swarmz/app.html, visibility: app)"]
  end

  Engine --> CLI & AG
  CLI & AG --> Core
  Core --> Files
  Files --> Core
  Core -- "SSE / REST" --> Web
  Web -- "Bearer POST /control" --> Core
  Core <--> MCP
  MCP -- "callServerTool / sendMessage / toggle-aux-pane" --> User
```

---

## Repository Map

### Research, Strategy & Architecture (`./docs/`)

| Document | Summary |
| :--- | :--- |
| **[`docs/README.md`](./docs/README.md)** | Master index, executive summary, high-level architecture, and locked ADR overview. |
| **[`docs/01-opensource-swarm-research.md`](./docs/01-opensource-swarm-research.md)** | Verified survey of 20 OSS swarm skills, workspace orchestrators, and frameworks + 10-column matrix. |
| **[`docs/02-interactive-ui-research.md`](./docs/02-interactive-ui-research.md)** | Audit of Antigravity's `swarm_board` sidecar, OSS multi-agent UIs, delivery comparison, and 8 UX principles. |
| **[`docs/03-gap-analysis-and-strategy.md`](./docs/03-gap-analysis-and-strategy.md)** | 12-gap analysis matrix, 10-item failure-mode taxonomy, and Combine / Adapt / Reject strategy matrix. |
| **[`docs/04-swarmz-architecture.md`](./docs/04-swarmz-architecture.md)** | Full technical spec: repo/plugin tree, topologies, adapters, `.swarmz/` JSON/JSONL schemas, guardrails, and Studio UI. |
| **[`docs/05-implementation-roadmap.md`](./docs/05-implementation-roadmap.md)** | High-level 4-phase roadmap, verification matrix, 11-item risk register, and locked decisions summary. |
| **[`docs/06-decisions-adr.md`](./docs/06-decisions-adr.md)** | Formal Architecture Decision Records **`ADR-001` through `ADR-011`**. |

### Phase-by-Feature Development Plan (`./dev-plan/`)

| Document | Scope | Features |
| :--- | :--- | :---: |
| **[`dev-plan/README.md`](./dev-plan/README.md)** | Master registry, cross-phase dependency graph, parallel sprint wave playbook, and ADR traceability matrix. | `24 total` |
| **[`dev-plan/phase-1-core-and-cli-runner.md`](./dev-plan/phase-1-core-and-cli-runner.md)** | Node `>=20` scaffold, `SKILL.md` pack, `.swarmz/` store, DAG, leases/worktrees, 4-CLI runner, CLI & stress tests. | `P1-F01`–`P1-F06` |
| **[`dev-plan/phase-2-live-studio-ui.md`](./dev-plan/phase-2-live-studio-ui.md)** | `127.0.0.1` SSE daemon, Daemon Arcade theme engine, 4-view Studio, Narrator sandbox, Replay & GIF89a export. | `P2-F01`–`P2-F06` |
| **[`dev-plan/phase-3-steering-and-guardrails.md`](./dev-plan/phase-3-steering-and-guardrails.md)** | Auth/CSRF/CAS control API, `--remote-readonly` LAN mode, Steering Bar, stall/budget/repair guardrails, hooks & `doctor.mjs`. | `P3-F01`–`P3-F06` |
| **[`dev-plan/phase-4-antigravity-plugin.md`](./dev-plan/phase-4-antigravity-plugin.md)** | Secondary Antigravity plugin bundle, MCP App bridge, single-file `<10 MiB` build, native adapters & E2E runbooks. | `P4-F01`–`P4-F06` |

### Implementation (`Phases 1–4` Verified)

| Path | Purpose |
| :--- | :--- |
| **[`package.json`](./package.json)** | Root Node `>=20` ESM manifest (`"dependencies": {}`; MCP SDK in `optionalDependencies`), `swarmz` bin, library exports, and `npm test` scripts. |
| **[`plugin.json`](./plugin.json)** / **[`mcp_config.json`](./mcp_config.json)** | Optional Antigravity plugin bundle (`rules/AGENTS.md`, `assets/logo.svg`, root `hooks.json`, `swarmz_studio` stdio MCP server). |
| **[`skills/swarmz/SKILL.md`](./skills/swarmz/SKILL.md)** | Progressive-disclosure swarm skill (`78` lines) + `references/` guides and validated `examples/` DAGs. |
| **[`scripts/swarmz.mjs`](./scripts/swarmz.mjs)** | Unified `swarmz` CLI, plus zero-dep core libraries under `scripts/lib/` (`.swarmz/` store, DAG, leases, worktrees, 4-CLI drivers, `guardrails.mjs`, Antigravity swarm/workflow adapters). |
| **[`hooks.json`](./hooks.json)** | Root lifecycle hooks config wired to `scripts/hooks/` (lease guard, tool audit, stop verify gate). |
| **[`scripts/doctor.mjs`](./scripts/doctor.mjs)** | Environment, hook-schema, plugin manifest, and MCP bundle diagnostics (`swarmz doctor`) — `11 pass, 1 warn, 0 fail`. |
| **[`daemon/server.mjs`](./daemon/server.mjs)** | Loopback (`127.0.0.1`) HTTP/SSE/WS daemon with `daemon/auth.mjs` Bearer/CSRF/CAS steering and opt-in `--remote-readonly` `403` write block (`ADR-010`). |
| **[`daemon/mcp-bridge.mjs`](./daemon/mcp-bridge.mjs)** | Thin stdio MCP App bridge serving `ui://swarmz/app.html`, `open_swarmz` (`aux_pane` & `global`), and 5 app-visibility tools. |
| **[`ui/`](./ui/)** | React + TypeScript + Vite 4-view **Swarmz Live Studio** (`Stage`, Isometric **Ops Bunker** with moving pixel daemons & Fleet Rail, `KanbanDiffView`, `GraphView`, `ReplayControls`, `SteeringBar`, GIF89a export) + single-file MCP build (`ui/dist/mcp/app.html`). |
| **[`tests/`](./tests/)** | Automated `node --test` suites (`state-store`, `dag-and-leases`, `cli-drivers`, `daemon-api`, `guardrails`, `doctor`, `mcp-bridge`, `mcp-bundle`, `antigravity-adapters`) — `98/98` passing. |

### Project Operations & Second Brain

| Path | Purpose |
| :--- | :--- |
| **[`AGENTS.md`](./AGENTS.md)** | Working rules, command vocabulary (`bookkeeping`, `commit`, `push`, `release`), and manual Graphify policy. |
| **[`STATE.md`](./STATE.md)** | Canonical project state snapshot and workstream status table. |
| **[`HANDOFFS.md`](./HANDOFFS.md)** | Active handoff notes, completed milestones, and exact next steps. |
| **[`CHANGELOG.md`](./CHANGELOG.md)** | Keep a Changelog history (`[Unreleased]` and future releases). |
| **[`EVIDENCES.md`](./EVIDENCES.md)** | Timestamped command outputs and verification evidence log. |
| **[`graphify-out/graph.html`](./graphify-out/graph.html)** | Offline Pixel-Cyber-Harness interactive second-brain viewer (re-rendered via **[`scripts/render-second-brain.mjs`](./scripts/render-second-brain.mjs)**). |
| **[`graphify-out/GRAPH_REPORT.md`](./graphify-out/GRAPH_REPORT.md)** | Generated community, god-node, and graph health summary. |

---

### Optional Antigravity Plugin Mode (Phase 4)

The repository root doubles as a zero-copy Antigravity plugin (`plugin.json`, `mcp_config.json`, root `hooks.json`, `rules/AGENTS.md`, `assets/logo.svg`). Antigravity is **optional** — Phases 1–3 run standalone with zero IDE dependency:

```bash
# Install into global Antigravity plugins directory (avoid duplicates with .agents/plugins/swarmz/)
ln -s "$(pwd)" ~/.gemini/config/plugins/swarmz

# Build single-file MCP App UI bundle and validate plugin manifest/hooks/bundle
npm --prefix ui run build:mcp
node scripts/doctor.mjs --check-plugin --check-bundle
```

Open **`Swarmz`** from the side-pane **`+`** menu (`aux_pane`) or left sidebar (`global`). Manage plugin details via `customization://swarmz` (keyed on the install directory name `swarmz`, never `plugin.json`'s `name`).

---

## Development Roadmap

```text
Phase 1  [P1-F01..F06]  Core Skill · .swarmz/ Store · DAG · Leases/Worktrees · 4-CLI Runner
   └─▶  Phase 2  [P2-F01..F06]  Read-Only 4-View Swarmz Live Studio (SSE · Ops Bunker · Kanban · Replay/GIF)
           └─▶  Phase 3  [P3-F01..F06]  Steering · --remote-readonly (403 writes) · Guardrails · Hooks · Doctor
                   └─▶  Phase 4  [P4-F01..F06]  Secondary Antigravity Plugin · MCP App Bridge · Native Adapters
```

> **Current state:** **`v0.3.0` released** — hand-crafted `440 × 256` modular pixel-art **Linux Ops Arcade Bunker** (`bunker-{iso,room,props,furniture,sprites}.ts` with 3 arcade cabinets, 8 tall server racks, 4 depth-layered workstations, tufted purple couch/armchair, 4-palette chunky horned daemons, seamless dark/light blending), inside the 3-column **Daemon Arcade Cabinet** Live Studio. All 4 phases (`P1-F01`–`P4-F06`) verified (`98/98` tests passing, web & single-file MCP Studio bundles built, `doctor.mjs --check-plugin --check-bundle` `11 pass, 1 warn, 0 fail`, zero root runtime dependencies).

---

<div align="center">

<sub>built by <b>Danilo Merdegia Jr.</b> (<a href="https://github.com/d43m0n1z3r">d43m0n1z3r</a>) · <a href="https://danilome.vercel.app">danilome.vercel.app</a> · the daemon doesn't sleep, it queues.</sub>

</div>
