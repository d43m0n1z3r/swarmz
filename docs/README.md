# `swarmz` — Research, Strategy & Architecture Plan

> **Canonical Naming:** Skill & package **`swarmz`** · Runtime state directory **`.swarmz/`** · Hybrid interactive UI **"Swarmz Live Studio"**
> **Target Scope (v1):** Cross-harness **CLI-first** (Claude Code, Codex, Gemini CLI, OpenCode) · 2–8 concurrent agents · Zero external DB daemons · Unified 4-view Studio · Human-in-the-loop merge gate ([`06-decisions-adr.md`](./06-decisions-adr.md))

---

## Executive Summary

Open-source multi-agent tooling (2024–2026) is split across **three incompatible layers**:

1. **Portable `SKILL.md` packs** (`obra/superpowers`, `agentskills/agentskills`, `vercel-labs/skills`) offer cheap distribution and review discipline, but have **no runtime isolation, durable state, budget caps, or live UI**.
2. **Workspace orchestrators & GUIs** (`gastownhall/gastown` + `beads`, `BloopAI/vibe-kanban`, `ParadevAI/Paradev`, `smtg-ai/claude-squad`, `dlorenc/multiclaude`) deliver `git worktree` isolation and diffs, but lack **structured inter-agent handoffs, DAG coordination, and cross-harness `SKILL.md` portability**.
3. **Foundational frameworks** (`langchain-ai/langgraph`, `crewAIInc/crewAI`, `openai/openai-agents-python`, `ag2ai/ag2`, `geekan/MetaGPT`) provide state machines, checkpointing, and typed HITL interrupts, but require **heavy SDK runtimes** ill-suited to interactive coding CLIs.

Antigravity's built-in tools mirror the same seam: native `swarm` has zero-token `swarm_wait` wakeups and workspace isolation, and `swarm_board` sets a high bar for calm monochrome observability (`#seq` citations, live activity shimmer, Hive map, sandboxed narrator iframe, 20 host theme tokens) — yet **`swarm_board` is strictly read-only** (`GET` routes only, `"allows_user_interactions": false`), has no diff/worktree inspector or token/budget telemetry, uses polling instead of SSE/WebSocket push, and is locked to Antigravity's internal directories.

**`swarmz` combines the best verified primitive from each layer into one coherent, CLI-first system:**
- A **progressive-disclosure `SKILL.md` control plane** with an upfront *"should this be a swarm?"* admission gate and **5 adaptive topologies** (Supervisor Fan-Out, Pipeline, Peer Blackboard, Spec+Verifier, Claim Pool) compiled to one DAG.
- A **primary cross-harness CLI runner** launching **heterogeneous headless `stream-json` subprocesses** across **Claude Code, Codex, Gemini CLI, and OpenCode** (with optional `tmux` attach escape hatch), isolated in `.swarmz/worktrees/<task-id>` with declared file leases, dual verification gates, bounded auto-repair (`max_attempts: 2`), and continuous budget/stall guardrails (`cache_read_tokens` included).
- A **single-writer, atomic/append-only `.swarmz/` contract** (`manifest.json`, `tasks.json`, `events.jsonl` monotonic `seq`, `agents/<name>.json`, `control.jsonl`).
- **Swarmz Live Studio**, a **unified 4-view Hybrid interactive UI** combining **Mission-Control Stage**, **Living Pixel-Workspace**, **Kanban & Diffs**, and **Graph & Replay** (with GIF89a export and optional sandboxed Narrator iframe). Served by a `127.0.0.1` loopback daemon (plus opt-in **`--remote-readonly`** Bearer-gated LAN viewer with `POST`/`PUT` hard-disabled) and an optional **secondary Phase 4 Antigravity MCP App bridge** (`ui://swarmz/app.html`).

---

## Reading Guide & Document Index

| Doc | Focus | Key Contents | Primary Audience |
| :--- | :--- | :--- | :--- |
| [`01-opensource-swarm-research.md`](./01-opensource-swarm-research.md) | Open-Source Swarm Landscape | Deep-dives across 20 verified `SKILL.md` packs, workspace orchestrators, and frameworks (with rename/archive caveats); 10-column comparison matrix; 10 reusable patterns to harvest. | Research / Strategy |
| [`02-interactive-ui-research.md`](./02-interactive-ui-research.md) | Interactive UI Audit & Survey | Ground-truth audit of Antigravity's `swarm_board` sidecar (capabilities & limits); survey of Spatial/Living-Office, Kanban, Graph/Studio, and TUI UIs; delivery option comparison (MCP App vs Web vs Sidecar vs Hybrid); 8 UX principles. | UI / Design / Platform |
| [`03-gap-analysis-and-strategy.md`](./03-gap-analysis-and-strategy.md) | Gaps, Failure Modes & Synthesis | Native Antigravity baseline; **12-gap analysis matrix**; **10-item failure-mode taxonomy**; explicit **Combine / Adapt / Reject** strategy matrix; 8 core `swarmz` design principles. | Architecture / Product |
| [`04-swarmz-architecture.md`](./04-swarmz-architecture.md) | Technical Architecture Spec (v1.1) | Complete repo & plugin file tree (`SKILL.md`, `references/`, `scripts/`, 4 CLI drivers, `daemon/`, 4-view `ui/`, optional Antigravity plugin); 5 topologies & CLI-first adapters; exact `.swarmz/` JSON/JSONL schemas; guardrails; Swarmz Live Studio spec + Mermaid diagrams. | Implementation |
| [`05-implementation-roadmap.md`](./05-implementation-roadmap.md) | Build Plan & Risk Register (v1.1) | 4 vertical-slice phases (Core Skill + 4-CLI Runner → Read-Only 4-View Studio → Steering + `--remote-readonly` + Guardrails → Secondary Antigravity Plugin/MCP App) with exact file paths, acceptance criteria, verification steps, 11-item risk register, and ADR summary. | Execution / Planning |
| [`06-decisions-adr.md`](./06-decisions-adr.md) | Locked-In ADRs (ADR-001–011) | Finalized design decisions from `/grill-me` covering CLI-first priority, 4 CLI drivers, unified 4-view UI, tiered steering, worktree + human merge gate, dual verification, budget policy, tech stack, v1 extended scope, LAN read-only security invariant, and **Full Daemon Arcade Cabinet + Linux Ops Arcade Bunker** visual identity (`ADR-011`). | All / Review Gate |

---

## High-Level System Architecture

```mermaid
flowchart TB
  User["User / Operator"] --> Skill["skills/swarmz/SKILL.md\n(Admission Gate + 5 Topologies)"]
  Skill -. "lazy-load" .-> Refs["references/\n(Topologies, Roles, Schemas, Safety)"]
  Skill --> Engine["Orchestration Engine\n(DAG Planner + Runtime Adapter)"]

  subgraph Adapters["Runtime Adapters (CLI-First)"]
    CLI["PRIMARY: Portable CLI Runner\n(claude · codex · gemini · opencode\nstream-json + git worktree + tmux attach)"]
    AG["SECONDARY (Phase 4): Antigravity\n(swarm / invoke_subagent / run_workflow)"]
  end

  subgraph State["Single-Writer .swarmz/ Contract"]
    Files["manifest.json · tasks.json\nevents.jsonl · agents/*.json\ncontrol.jsonl · artifacts/ · worktrees/"]
  end

  subgraph Daemon["Local Daemon (127.0.0.1 default; opt-in --remote-readonly)"]
    Core["Serialized Writer (CAS + Lock)\nGuardrails (Stall / Lease / Budget / Verify)\nSSE Push + Bearer POST (403 on LAN readonly)"]
  end

  subgraph Studio["Swarmz Live Studio (Unified 4-View Hybrid UI)"]
    Web["Portable Web UI (Node/React/Vite)\n1 Stage · 2 Pixel Office · 3 Kanban/Diffs\n4 Graph/Replay + GIF + Narrator"]
    MCP["Thin MCP App Bridge (Phase 4)\n(ui://swarmz/app.html, visibility: app)"]
  end

  Engine --> AG & CLI
  AG & CLI --> Core
  Core --> Files
  Files --> Core
  Core -- "SSE / REST" --> Web
  Web -- "Authenticated POST /control" --> Core
  Core <--> MCP
  MCP -- "callServerTool / sendMessage / toggle-aux-pane" --> User
```

---

## Key Architectural Decisions

1. **Cross-harness CLI-first (ADR-001, ADR-002):** Primary runner spawns headless `stream-json` subprocesses with built-in driver profiles for **all 4 CLIs (`claude`, `codex`, `gemini`, `opencode`)**, supports heterogeneous role mixes, and offers optional `tmux` attach. Antigravity's native `swarm`/`run_workflow` and MCP App bridge ship as a secondary Phase 4 adapter.
2. **Unified 4-view Swarmz Live Studio (ADR-003, ADR-009):** Combines **Mission-Control Stage**, **Living Pixel-Workspace**, **Kanban & Diffs**, and **Graph & Replay** (plus GIF89a export for Graph & Living Workspace, and optional sandboxed AI Narrator iframe) over one shared live SSE store.
3. **Single-writer atomic/append-only `.swarmz/` state (no Dolt, no SQLite+JSONL dual-sync):** Uses `writer.lock`, atomic temp/`fsync`/rename snapshots, and strictly monotonic `seq` appends in `events.jsonl`.
4. **Tiered safe steering, human merge gate & dual verification (ADR-004, ADR-005, ADR-006):** Isolated `git worktree` per writer + declared file leases + automated check (`exit_code == 0`) + optional independent Verifier + bounded repair (`max_attempts: 2`). Steering lives strictly in trusted chrome with Replay Safety Lock and `"Open in tmux"` escape hatch; merging always requires human approval.
5. **Security invariant for opt-in remote viewing (ADR-010):** Default bind stays strictly `127.0.0.1`. Opt-in `--remote-readonly` requires Bearer auth on all `GET`/SSE routes and **hard-disables all `POST`/`PUT`/`PATCH`/`DELETE` routes (`403`)** at the router level.

---

## Locked-In Design Decisions (ADR-001–ADR-011)

All design branches were resolved in the `/grill-me` interviews and captured in [`06-decisions-adr.md`](./06-decisions-adr.md). Key parameters:
- **Runtime & Frontend:** Node.js `>=20` (ESM, zero core deps) + React + TypeScript + Vite (`dist/web/` + single-file `dist/mcp/app.html`).
- **Signature Visual Identity (`ADR-011`):** **Full Daemon Arcade Cabinet** default theme (`#060912` / `#0B0E18` / `#24324F` + `#00E5FF` cyan, `#FF2A6D` magenta, `#8B5CF6` purple, `#39FF88` green, `#FFD166` gold, CRT/pixel borders, 48px grid, whisper scanlines, pure engineering copy) + **Linux Ops Arcade Bunker** View `2`, with one-click toggle to `Host Adaptive` or `Minimal Stealth`.
- **Budgets & Guardrails:** Soft warn at `75%`, hard auto-pause at `100%` (counting `cache_read_tokens`), role-based CLI/model routing with `steps_only` fallback, `max_concurrency: 4`, `max_attempts: 2`, `require_hitl_for_merge: true`, `allow_auto_worktree_cleanup: false`.
- **v1 Extended Scope:** All 4 CLI drivers (P1), Replay + GIF89a for Graph & Living Workspace (P2), sandboxed Narrator iframe (P2/P3), opt-in `--remote-readonly` LAN viewer (P3), and optional Antigravity plugin/MCP App bridge (P4).

> **Status:** Spec updated and paused for your review before starting Phase 1 implementation.

---

## Quick Start (Once Implementation Begins)

Follow the 4 vertical slices in [`05-implementation-roadmap.md`](./05-implementation-roadmap.md):
- **Phase 1:** Core `skills/swarmz/SKILL.md`, lazy `references/`, `.swarmz/` state store, DAG/lease/worktree libs, **primary 4-CLI runner (`claude`, `codex`, `gemini`, `opencode`)**, and unit/concurrency/driver tests.
- **Phase 2:** Read-only `127.0.0.1` SSE daemon + **unified 4-view Swarmz Live Studio** (Stage, Living Pixel-Workspace, Kanban/Diffs, Graph/Replay + GIF89a + sandboxed Narrator).
- **Phase 3:** Token-authenticated `POST /api/v1/control` steering (`"Open in tmux"` escape hatch), **opt-in `--remote-readonly` LAN viewer**, Replay Safety Lock, stall/budget/orphan guardrails, `PreToolUse` & `Stop` hooks, and `scripts/doctor.mjs`.
- **Phase 4 (Secondary):** Optional Antigravity plugin manifest (`plugin.json`, root `hooks.json`, `mcp_config.json`), thin `ui://swarmz/app.html` MCP App bridge, and native `swarm`/`run_workflow` adapters.
