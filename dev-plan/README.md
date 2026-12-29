# `swarmz` Master Development Plan

> **Status:** Verified & Ready for Implementation (24 Features · 4 Phases · `ADR-001`–`ADR-010` Covered)
> **Canonical Naming:** Skill & CLI **`swarmz`** · Runtime state **`.swarmz/`** · Interactive UI **"Swarmz Live Studio"**
> **Architecture & Decisions:** [`docs/04-swarmz-architecture.md`](../docs/04-swarmz-architecture.md) · [`docs/05-implementation-roadmap.md`](../docs/05-implementation-roadmap.md) · [`docs/06-decisions-adr.md`](../docs/06-decisions-adr.md)

---

## 1. Overview & How to Execute This Dev Plan

This directory breaks the full `swarmz` v1 roadmap into **four phase plans** containing **24 self-contained, agent-assignable features** (`P1-F01`–`P4-F06`). Every feature uses a strict 5-part specification (**Header & Metadata**, **Exact File Ownership & Module Interfaces**, **Implementation Tasks**, **Data Contracts & Edge Cases**, **Acceptance Criteria & Verification Tests**) and passed cross-phase verification for consistent file paths, exports, CLI subcommands, HTTP routes, capabilities flags, and test names.

### Execution Philosophy: Vertical Slices & CLI-First Priority
1. **CLI-First Primary Core (Phases 1–3):** Build and ship the zero-dependency Node.js `>= 20` ESM core, `.swarmz/` single-writer state protocol, isolated `git worktree` + file-lease isolation, and all 4 headless CLI drivers (`claude`, `codex`, `gemini`, `opencode`) **first** (`ADR-001`, `ADR-002`, `ADR-008`). Antigravity integration is strictly a **secondary Phase 4 adapter**.
2. **Shippable Value Every Phase:**
   - **Phase 1 ([`phase-1-core-and-cli-runner.md`](./phase-1-core-and-cli-runner.md)):** Working zero-UI cross-harness swarm CLI & 4-driver headless runner.
   - **Phase 2 ([`phase-2-live-studio-ui.md`](./phase-2-live-studio-ui.md)):** Loopback read-only daemon & unified 4-view **Swarmz Live Studio** with Replay + GIF89a export & sandboxed Narrator preview.
   - **Phase 3 ([`phase-3-steering-and-guardrails.md`](./phase-3-steering-and-guardrails.md)):** Authenticated bidirectional steering, Replay Safety Lock, `"Open in tmux"` escape hatch, opt-in `--remote-readonly` LAN mode (`403` write block), stall/budget/repair guardrails, hooks, and `doctor.mjs`.
   - **Phase 4 ([`phase-4-antigravity-plugin.md`](./phase-4-antigravity-plugin.md)):** Optional Antigravity plugin bundle, single-file `ui://swarmz/app.html` MCP App bridge, native `swarm` / safe `run_workflow` / `invoke_subagent` adapters, and cross-harness verification.
3. **Permanent v1 Non-Goals:** Zero external DB daemon (no Dolt, no SQLite+JSONL dual-sync), zero LLM proxy, zero vector-RAG daemon, zero embedded interactive PTY input in the browser (`ADR-004`), and sweet-spot concurrency of 2–8 agents.

### Assigning Features to Coding Sub-Agents
When delegating features from this plan to parallel coding agents (or working sequentially):
1. **Dispatch one feature ID per sub-agent** (e.g., *"Implement `P1-F02` from `dev-plan/phase-1-core-and-cli-runner.md`"*).
2. **Respect Sprint Wave boundaries** (Section 4) so two concurrent agents **never** edit the same file. Features within the same wave have strictly disjoint file ownership (or explicitly noted `git worktree` / branch separation).
3. **Require passing the feature's exact verification command** before marking complete or unlocking the next wave. Run the full cross-phase test suite at every phase gate.
4. **Preserve locked cross-phase contracts:**
   - Root `package.json` `"dependencies": {}` stays strictly empty (`ADR-008`; MCP bridge deps belong in `optionalDependencies` or `devDependencies`).
   - Daemon exports `createStudioServer(options)` and writes `.swarmz/daemon.json` (`{ url, pid, started_at }`, mode `0600`) on startup.
   - Snapshot `capabilities` uses canonical keys: `{ steering_enabled, read_only_remote, ui_state_writable, ws_logs_enabled }`.
   - Frontend transport exports `createSseTransport()` and `createMcpClient()` behind the shared `StudioTransport` interface; `ViewId` / `active_view` uses `'stage' | 'workspace' | 'kanban' | 'graph'`.
   - CLI attach command syntax is `node scripts/swarmz.mjs attach --agent <name>` (or `--task <id>`).
   - `TASK_STATUSES` contains exactly 13 states (`pending`, `ready`, `claimed`, `running`, `paused`, `verifying`, `repair`, `hitl_gate`, `blocked_upstream`, `stalled`, `orphaned`, `done`, `failed`).

---

## 2. Complete 24-Feature Master Registry

| Feature ID | Phase | Title | Key Files | ADRs | Dependencies | Primary Verification Command | Plan File |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`P1-F01`** | Phase 1 | Repo Scaffold, Node `>=20` ESM Toolchain & Progressive-Disclosure `SKILL.md` Pack | `package.json`, `skills/swarmz/SKILL.md`, `skills/swarmz/references/*.md`, `skills/swarmz/examples/*.json` | `ADR-001`, `ADR-005`, `ADR-006`, `ADR-008` | None | `wc -l skills/swarmz/SKILL.md` & JSON/ESM check | [`phase-1`](./phase-1-core-and-cli-runner.md#p1-f01-repo-scaffold-node-20-esm-toolchain--progressive-disclosure-skillmd-pack) |
| **`P1-F02`** | Phase 1 | Single-Writer `.swarmz/` State Store | `scripts/lib/state-store.mjs` | `ADR-004`, `ADR-005`, `ADR-007`, `ADR-008` | `P1-F01` | `node --test tests/state-store.test.mjs` | [`phase-1`](./phase-1-core-and-cli-runner.md#p1-f02-single-writer-swarmz-state-store) |
| **`P1-F03`** | Phase 1 | DAG Planner, Wave Scheduler & Fault-Domain Isolation | `scripts/lib/dag.mjs` | `ADR-005`, `ADR-006`, `ADR-008` | `P1-F01` | `node --test tests/dag-and-leases.test.mjs` | [`phase-1`](./phase-1-core-and-cli-runner.md#p1-f03-dag-planner-wave-scheduler--fault-domain-isolation) |
| **`P1-F04`** | Phase 1 | File-Lease Engine & Isolated Git Worktree Manager | `scripts/lib/leases.mjs`, `scripts/lib/worktree.mjs` | `ADR-005`, `ADR-008` | `P1-F01` | `node --test tests/dag-and-leases.test.mjs` | [`phase-1`](./phase-1-core-and-cli-runner.md#p1-f04-file-lease-engine--isolated-git-worktree-manager) |
| **`P1-F05`** | Phase 1 | Primary Cross-Harness CLI Runner & 4 Heterogeneous CLI Drivers | `scripts/lib/adapters/base.mjs`, `scripts/lib/adapters/cli-worktree.mjs`, `scripts/lib/adapters/drivers/{claude,codex,gemini,opencode}.mjs` | `ADR-001`, `ADR-002`, `ADR-004`, `ADR-007`, `ADR-008`, `ADR-009` | `P1-F02`, `P1-F03`, `P1-F04` | `node --test tests/cli-drivers.test.mjs` | [`phase-1`](./phase-1-core-and-cli-runner.md#p1-f05-primary-cross-harness-cli-runner--4-heterogeneous-cli-drivers) |
| **`P1-F06`** | Phase 1 | Unified `swarmz` CLI & Phase 1 Automated Test Suite | `scripts/swarmz.mjs`, `tests/state-store.test.mjs`, `tests/dag-and-leases.test.mjs`, `tests/cli-drivers.test.mjs` | `ADR-001`, `ADR-002`, `ADR-004`, `ADR-005`, `ADR-006`, `ADR-008`, `ADR-009` | `P1-F02`, `P1-F03`, `P1-F04`, `P1-F05` | `npm test` | [`phase-1`](./phase-1-core-and-cli-runner.md#p1-f06-unified-swarmz-cli--phase-1-automated-test-suite) |
| **`P2-F01`** | Phase 2 | Loopback Read-Only Daemon & SSE Push Broker | `daemon/server.mjs`, `scripts/swarmz.mjs` (`serve`), `tests/daemon-api.test.mjs` | `ADR-008`, `ADR-010` | `P1-F02`, `P1-F04`, `P1-F06` | `node --test tests/daemon-api.test.mjs` | [`phase-2`](./phase-2-live-studio-ui.md#feature-p2-f01-loopback-read-only-daemon--sse-push-broker) |
| **`P2-F02`** | Phase 2 | Swarmz Live Studio Shell, Shared SSE Store & Monochrome Theme Engine | `ui/package.json`, `ui/tsconfig.json`, `ui/vite.config.ts`, `ui/index.html`, `ui/src/main.tsx`, `ui/src/transport/sse-client.ts`, `ui/src/lib/{types,theme}.ts`, `ui/src/styles/tokens.css` | `ADR-003`, `ADR-008`, `ADR-009` | `P2-F01` | `npm --prefix ui run typecheck && npm --prefix ui run build` | [`phase-2`](./phase-2-live-studio-ui.md#feature-p2-f02-swarmz-live-studio-shell-shared-sse-store--monochrome-theme-engine) |
| **`P2-F03`** | Phase 2 | View 1 — Mission-Control Stage & Optional Sandboxed Narrator Host | `ui/src/views/OverviewStage.tsx`, `ui/src/lib/narrator-host.ts` | `ADR-003`, `ADR-006`, `ADR-007`, `ADR-009` | `P2-F02`, `P1-F05` | `npm --prefix ui run build` | [`phase-2`](./phase-2-live-studio-ui.md#feature-p2-f03-view-1--mission-control-stage--optional-sandboxed-narrator-host) |
| **`P2-F04`** | Phase 2 | View 2 — Living Pixel-Workspace | `ui/src/views/LivingWorkspace.tsx` | `ADR-003`, `ADR-009` | `P2-F02` | `npm --prefix ui run typecheck && npm --prefix ui run build` | [`phase-2`](./phase-2-live-studio-ui.md#feature-p2-f04-view-2--living-pixel-workspace) |
| **`P2-F05`** | Phase 2 | View 3 — Kanban & Diffs + Shared Docked Inspector Drawer | `ui/src/views/KanbanDiffView.tsx`, `ui/src/views/InspectorDrawer.tsx` | `ADR-003`, `ADR-005`, `ADR-006` | `P2-F02`, `P1-F03`, `P1-F04` | `npm --prefix ui run typecheck && npm --prefix ui run build` | [`phase-2`](./phase-2-live-studio-ui.md#feature-p2-f05-view-3--kanban--diffs--shared-docked-inspector-drawer) |
| **`P2-F06`** | Phase 2 | View 4 — Graph (DAG/Hive/Mentions), Session Replay & GIF89a Export | `ui/src/views/GraphView.tsx`, `ui/src/views/ReplayControls.tsx`, `ui/src/lib/gif.ts` | `ADR-003`, `ADR-008`, `ADR-009` | `P2-F02`, `P1-F03`, `P2-F04` | `npm --prefix ui run typecheck && npm --prefix ui run build` | [`phase-2`](./phase-2-live-studio-ui.md#feature-p2-f06-view-4--graph-daghivementions-session-replay--gif89a-export) |
| **`P3-F01`** | Phase 3 | Authentication, CSRF Protection & Idempotent Control Queue API | `daemon/auth.mjs`, `daemon/server.mjs`, `tests/daemon-api.test.mjs` | `ADR-004`, `ADR-008`, `ADR-010` | `P1-F02`, `P2-F01` | `node --test tests/daemon-api.test.mjs` | [`phase-3`](./phase-3-steering-and-guardrails.md#p3-f01-authentication-csrf-protection--idempotent-control-queue-api) |
| **`P3-F02`** | Phase 3 | Opt-In `--remote-readonly` LAN Viewer Mode | `daemon/server.mjs`, `scripts/swarmz.mjs` (`serve`), `tests/daemon-api.test.mjs` | `ADR-009`, `ADR-010` | `P3-F01`, `P1-F06` | `node --test tests/daemon-api.test.mjs` | [`phase-3`](./phase-3-steering-and-guardrails.md#p3-f02-opt-in---remote-readonly-lan-viewer-mode) |
| **`P3-F03`** | Phase 3 | Trusted Steering Bar, Replay Safety Lock & `"Open in tmux"` Escape Hatch | `ui/src/views/SteeringBar.tsx`, `ui/src/views/InspectorDrawer.tsx`, `ui/src/transport/sse-client.ts`, `ui/src/main.tsx` | `ADR-003`, `ADR-004`, `ADR-005`, `ADR-010` | `P3-F01`, `P3-F02`, `P2-F02`, `P2-F05`, `P2-F06` | `npm --prefix ui run build` | [`phase-3`](./phase-3-steering-and-guardrails.md#p3-f03-trusted-steering-bar-replay-safety-lock--open-in-tmux-escape-hatch) |
| **`P3-F04`** | Phase 3 | Deterministic Stall, Deadlock & Orphan Recovery Monitor | `scripts/lib/guardrails.mjs` (stall engine) | `ADR-002`, `ADR-004` | `P1-F02`, `P1-F03`, `P1-F05` | `node --test --test-name-pattern="stall\|deadlock\|orphan" tests/guardrails.test.mjs` | [`phase-3`](./phase-3-steering-and-guardrails.md#p3-f04-deterministic-stall-deadlock--orphan-recovery-monitor) |
| **`P3-F05`** | Phase 3 | Continuous Budget Circuit Breaker (`cache_read_tokens`), Role Routing & Bounded Repair Loop | `scripts/lib/guardrails.mjs` (budget & repair engines), `tests/guardrails.test.mjs` | `ADR-006`, `ADR-007` | `P3-F04`, `P1-F02`, `P1-F03`, `P1-F05` | `node --test tests/guardrails.test.mjs` | [`phase-3`](./phase-3-steering-and-guardrails.md#p3-f05-continuous-budget-circuit-breaker-cache_read_tokens-role-routing--bounded-repair-loop) |
| **`P3-F06`** | Phase 3 | Lifecycle Hooks & `scripts/doctor.mjs` Self-Test | `hooks.json`, `scripts/hooks/*.mjs`, `scripts/doctor.mjs`, `scripts/swarmz.mjs` (`doctor`), `tests/doctor.test.mjs` | `ADR-005`, `ADR-006`, `ADR-008` | `P1-F01`, `P1-F02`, `P1-F04` | `node --test tests/doctor.test.mjs && node scripts/doctor.mjs` | [`phase-3`](./phase-3-steering-and-guardrails.md#p3-f06-lifecycle-hooks--scriptsdoctormjs-self-test) |
| **`P4-F01`** | Phase 4 | Antigravity Plugin Manifest & Packaging Bundle | `plugin.json`, `mcp_config.json`, `rules/AGENTS.md`, `assets/logo.svg`, `README.md` | `ADR-001`, `ADR-009` | `P1-F01`, `P3-F06` | `node scripts/doctor.mjs --check-plugin` | [`phase-4`](./phase-4-antigravity-plugin.md#p4-f01-antigravity-plugin-manifest--packaging-bundle) |
| **`P4-F02`** | Phase 4 | Thin MCP App Stdio Server Bridge | `daemon/mcp-bridge.mjs`, `package.json` (`optionalDependencies` / `mcp`) | `ADR-001`, `ADR-004`, `ADR-008`, `ADR-010` | `P1-F02`, `P1-F04`, `P3-F01` | `node --test tests/mcp-bridge.test.mjs` | [`phase-4`](./phase-4-antigravity-plugin.md#p4-f02-thin-mcp-app-stdio-server-bridge) |
| **`P4-F03`** | Phase 4 | Single-File MCP Studio Build & Host Client | `ui/vite.config.ts`, `ui/package.json`, `ui/src/transport/mcp-client.ts`, `ui/src/main.tsx`, `ui/src/lib/theme.ts`, `ui/src/views/{SteeringBar,InspectorDrawer}.tsx` | `ADR-003`, `ADR-004`, `ADR-008` | `P2-F02`, `P3-F03`, `P4-F02` | `npm --prefix ui run build:mcp && node --test tests/mcp-bundle.test.mjs` | [`phase-4`](./phase-4-antigravity-plugin.md#p4-f03-single-file-mcp-studio-build--host-client) |
| **`P4-F04`** | Phase 4 | Secondary Antigravity Native Swarm Adapter | `scripts/lib/adapters/antigravity-swarm.mjs` | `ADR-001`, `ADR-005`, `ADR-007` | `P1-F02`, `P1-F05`, `P3-F05` | `node --test tests/antigravity-adapters.test.mjs` | [`phase-4`](./phase-4-antigravity-plugin.md#p4-f04-secondary-antigravity-native-swarm-adapter) |
| **`P4-F05`** | Phase 4 | Safe Antigravity `run_workflow` & Subagent Adapters | `scripts/lib/adapters/antigravity-workflow.mjs` | `ADR-001`, `ADR-005`, `ADR-006`, `ADR-007` | `P1-F02`, `P1-F03`, `P1-F04`, `P1-F05` | `node --test tests/antigravity-adapters.test.mjs` | [`phase-4`](./phase-4-antigravity-plugin.md#p4-f05-safe-antigravity-run_workflow--subagent-adapters) |
| **`P4-F06`** | Phase 4 | End-to-End Cross-Harness & Antigravity Verification Suite | `scripts/doctor.mjs` (`--check-plugin`), `tests/{mcp-bridge,mcp-bundle,antigravity-adapters,doctor}.test.mjs`, `skills/swarmz/references/adapters.md` | `ADR-001`, `ADR-008`, `ADR-009`, `ADR-010` | `P3-F06`, `P4-F01`–`P4-F05` | `node --test tests/*.test.mjs && npm --prefix ui run build && npm --prefix ui run build:mcp && node scripts/doctor.mjs --check-plugin --check-bundle` | [`phase-4`](./phase-4-antigravity-plugin.md#p4-f06-end-to-end-cross-harness--antigravity-verification-suite) |

---

## 3. Cross-Phase Feature Dependency Graph

```mermaid
flowchart LR
  subgraph P1["Phase 1: Core Skill & 4-CLI Runner"]
    P1F01["P1-F01\nScaffold & SKILL"]
    P1F02["P1-F02\nState Store"]
    P1F03["P1-F03\nDAG & Waves"]
    P1F04["P1-F04\nLeases & Worktree"]
    P1F05["P1-F05\nCLI Runner & 4 Drivers"]
    P1F06["P1-F06\nswarmz CLI & Tests"]
  end

  subgraph P2["Phase 2: Read-Only 4-View Studio"]
    P2F01["P2-F01\nLoopback Daemon & SSE"]
    P2F02["P2-F02\nShell, Store & Theme"]
    P2F03["P2-F03\nView 1: Stage & Narrator"]
    P2F04["P2-F04\nView 2: Living Pixel"]
    P2F05["P2-F05\nView 3: Kanban & Inspector"]
    P2F06["P2-F06\nView 4: Graph, Replay & GIF"]
  end

  subgraph P3["Phase 3: Steering, LAN Read-Only & Guardrails"]
    P3F01["P3-F01\nAuth, CSRF & Control"]
    P3F02["P3-F02\n--remote-readonly"]
    P3F03["P3-F03\nSteeringBar & tmux"]
    P3F04["P3-F04\nStall & Orphan"]
    P3F05["P3-F05\nBudget & Repair"]
    P3F06["P3-F06\nHooks & doctor.mjs"]
  end

  subgraph P4["Phase 4 (Secondary): Antigravity Plugin & MCP"]
    P4F01["P4-F01\nPlugin Bundle"]
    P4F02["P4-F02\nMCP Stdio Bridge"]
    P4F03["P4-F03\nSinglefile Build & Client"]
    P4F04["P4-F04\nNative Swarm Adapter"]
    P4F05["P4-F05\nSafe Workflow Adapter"]
    P4F06["P4-F06\nE2E & Plugin Verify"]
  end

  P1F01 --> P1F02 & P1F03 & P1F04
  P1F02 & P1F03 & P1F04 --> P1F05
  P1F02 & P1F03 & P1F04 & P1F05 --> P1F06

  P1F02 & P1F04 & P1F06 --> P2F01
  P2F01 --> P2F02
  P2F02 --> P2F03 & P2F04 & P2F05 & P2F06
  P1F05 --> P2F03
  P1F03 & P1F04 --> P2F05
  P1F03 & P2F04 --> P2F06

  P1F02 & P2F01 --> P3F01
  P3F01 & P1F06 --> P3F02
  P3F01 & P3F02 & P2F02 & P2F05 & P2F06 --> P3F03
  P1F02 & P1F03 & P1F05 --> P3F04
  P3F04 --> P3F05
  P1F01 & P1F02 & P1F04 --> P3F06

  P1F01 & P3F06 --> P4F01
  P1F02 & P1F04 & P3F01 --> P4F02
  P2F02 & P3F03 & P4F02 --> P4F03
  P1F02 & P1F05 & P3F05 --> P4F04
  P1F02 & P1F03 & P1F04 & P1F05 --> P4F05
  P3F06 & P4F01 & P4F02 & P4F03 & P4F04 & P4F05 --> P4F06
```

---

## 4. Parallel Execution & Sprint Wave Playbook

Every wave below assigns **strictly disjoint file ownership** so parallel coding agents never collide on the same file.

| Phase | Wave | Concurrent Features | Conflict-Free Ownership Summary | Phase/Wave Exit Gate |
| :--- | :--- | :--- | :--- | :--- |
| **Phase 1** | Wave A | `P1-F01` | `package.json`, `skills/swarmz/**` | Node `>=20`, `SKILL.md < 200` lines, valid JSON examples |
| **Phase 1** | Wave B | `P1-F02` · `P1-F03` · `P1-F04` | `state-store.mjs` \| `dag.mjs` \| `leases.mjs` + `worktree.mjs` | Clean ESM imports, zero circular deps |
| **Phase 1** | Wave C | `P1-F05` | `scripts/lib/adapters/**` | All 4 CLI driver fixtures parse cleanly |
| **Phase 1** | Wave D | `P1-F06` | `scripts/swarmz.mjs`, `tests/{state-store,dag-and-leases,cli-drivers}.test.mjs` | `npm test` green (incl. 20-process stress test) |
| **Phase 2** | Wave 1 | `P2-F01` · `P2-F02` | `daemon/server.mjs`, `scripts/swarmz.mjs`, `tests/daemon-api.test.mjs` \| `ui/` shell + theme + `sse-client.ts` | Read daemon tests pass; `ui` shell builds |
| **Phase 2** | Wave 2 | `P2-F03` · `P2-F04` · `P2-F05` | `OverviewStage.tsx` + `narrator-host.ts` \| `LivingWorkspace.tsx` \| `KanbanDiffView.tsx` + `InspectorDrawer.tsx` | Strict TypeScript green; Narrator CSP verified |
| **Phase 2** | Wave 3 | `P2-F06` | `GraphView.tsx`, `ReplayControls.tsx`, `gif.ts` | Dual-source GIF89a export (Graph + Living) valid |
| **Phase 2** | Wave 4 | Integration Gate | Full 300-event replay smoke check (`360px` & `1440px`, light/dark, reduced motion) | All Phase 2 checks pass |
| **Phase 3** | Wave 1 | `P3-F01` · `P3-F04` · `P3-F06` | `daemon/{auth,server}.mjs` \| `scripts/lib/guardrails.mjs` (stall) \| `hooks.json`, `scripts/hooks/*`, `scripts/doctor.mjs`, `scripts/swarmz.mjs` (`doctor`), `tests/doctor.test.mjs` | Auth unit tests pass; stall exports ready; `doctor.mjs` exits `0` |
| **Phase 3** | Wave 2 | `P3-F02` · `P3-F05` | `daemon/server.mjs`, `scripts/swarmz.mjs` (`serve`), `tests/daemon-api.test.mjs` \| `scripts/lib/guardrails.mjs` (budget/repair), `tests/guardrails.test.mjs` | ADR-010 `403` write block green; `guardrails.test.mjs` green |
| **Phase 3** | Wave 3 | `P3-F03` | `ui/src/views/{SteeringBar,InspectorDrawer}.tsx`, `ui/src/transport/sse-client.ts`, `ui/src/main.tsx` | `ui` build green; Replay Lock & `Read-Only Remote View` verified |
| **Phase 3** | Wave 4 | Integration Gate | Full adversarial & manual verification suite | `node --test tests/{guardrails,daemon-api,doctor}.test.mjs && npm --prefix ui run build && node scripts/doctor.mjs` |
| **Phase 4** | Wave 1 | `P4-F01` · `P4-F02` · `P4-F04` · `P4-F05` | Root bundle files \| `daemon/mcp-bridge.mjs` + `package.json` \| `antigravity-swarm.mjs` \| `antigravity-workflow.mjs` | Plugin manifest valid; MCP stdio RPC responds; adapter tests pass |
| **Phase 4** | Wave 2 | `P4-F03` | `ui/vite.config.ts`, `ui/package.json`, `ui/src/transport/mcp-client.ts`, `ui/src/main.tsx`, `ui/src/lib/theme.ts`, `ui/src/views/{SteeringBar,InspectorDrawer}.tsx` | Single-file `ui/dist/mcp/app.html` `< 10 MiB`, CSP-clean |
| **Phase 4** | Wave 3 | `P4-F06` | `scripts/doctor.mjs` (`--check-plugin`), `tests/{mcp-bridge,mcp-bundle,antigravity-adapters,doctor}.test.mjs`, `skills/swarmz/references/adapters.md` | Full cross-phase suite + Runbooks A & B pass |

---

## 5. ADR Traceability Matrix

| ADR | Locked-In Decision | Mapped Feature IDs | Key Invariant Enforced |
| :--- | :--- | :--- | :--- |
| **[`ADR-001`](../docs/06-decisions-adr.md#adr-001-cross-harness-cli-first-primary-target)** | Cross-harness CLI-first primary target; Antigravity secondary | `P1-F01`, `P1-F05`, `P1-F06`, `P4-F01`, `P4-F02`, `P4-F04`, `P4-F05`, `P4-F06` | Phases 1–3 run with zero IDE dependency; Antigravity adapts *to* `.swarmz/` in Phase 4. |
| **[`ADR-002`](../docs/06-decisions-adr.md#adr-002-headless-cli-subprocesses--optional-tmux-attach)** | Headless `stream-json` subprocesses + optional `tmux` attach + heterogeneous mixes | `P1-F05`, `P1-F06`, `P3-F04` | All 4 CLI drivers parse structured JSON with `tmux` attach metadata/fallback and PID liveness tracking. |
| **[`ADR-003`](../docs/06-decisions-adr.md#adr-003-unified-4-view-swarmz-live-studio)** | Unified 4-view **Swarmz Live Studio** over one SSE store | `P2-F02`, `P2-F03`, `P2-F04`, `P2-F05`, `P2-F06`, `P3-F03`, `P4-F03` | Instant `1`–`4` switching (Stage, Living Pixel-Workspace, Kanban & Diffs, Graph & Replay) with zero idle polling. |
| **[`ADR-004`](../docs/06-decisions-adr.md#adr-004-tiered-bidirectional-steering-without-in-browser-pty)** | Tiered bidirectional steering, Replay Lock & `"Open in tmux"` (no embedded PTY input) | `P1-F02`, `P1-F05`, `P1-F06`, `P3-F01`, `P3-F03`, `P3-F04`, `P4-F02`, `P4-F03` | 3-tier friction controls in trusted chrome only, Replay Safety Lock, outbound-only `/ws` logs, safe copy-attach command. |
| **[`ADR-005`](../docs/06-decisions-adr.md#adr-005-isolated-git-worktrees--file-leases--human-merge-gate)** | Isolated `git worktree` + declared file leases + human merge gate | `P1-F01`, `P1-F02`, `P1-F03`, `P1-F04`, `P1-F06`, `P2-F05`, `P3-F03`, `P3-F06`, `P4-F04`, `P4-F05` | `.git/info/exclude`, POSIX glob overlap check, `out_of_lease` `git diff` backstop, `require_hitl_for_merge: true`, `allow_auto_worktree_cleanup: false`. |
| **[`ADR-006`](../docs/06-decisions-adr.md#adr-006-dual-verification-gate--bounded-auto-repair)** | Dual verification gate (`exit_code == 0` + independent Verifier) & bounded repair (`max_attempts: 2`) | `P1-F01`, `P1-F03`, `P1-F06`, `P2-F03`, `P2-F05`, `P3-F05`, `P3-F06`, `P4-F05` | Prose `[done]` without passing check renders **`unverified`**; `Stop` hook enforces `continuationActive` guard. |
| **[`ADR-007`](../docs/06-decisions-adr.md#adr-007-soft-warn-hard-auto-pause-budget--role-based-routing)** | Soft warn (75%) / hard auto-pause (100%, incl. `cache_read_tokens`) + role routing | `P1-F02`, `P1-F05`, `P2-F03`, `P3-F05`, `P4-F04`, `P4-F05` | Continuous `input + output + cache_read_tokens` accounting, `steps_only` fallback, quota `429` auto-park & model switch. |
| **[`ADR-008`](../docs/06-decisions-adr.md#adr-008-nodejs-20-esm-core--react--typescript--vite-studio)** | Node.js `>=20` zero-dep ESM core + React + TypeScript + Vite dual builds | `P1-F01`–`P1-F06`, `P2-F01`, `P2-F02`, `P2-F06`, `P3-F01`, `P3-F06`, `P4-F02`, `P4-F03`, `P4-F06` | Root `"dependencies": {}` stays empty; `ui/` builds `dist/web/` and singlefile `dist/mcp/app.html` (`< 10 MiB`). |
| **[`ADR-009`](../docs/06-decisions-adr.md#adr-009-v1-full-extended-scope)** | Full v1 extended scope (4 CLI drivers, Replay + GIF89a, Narrator, LAN read-only, Antigravity MCP) | `P1-F05`, `P1-F06`, `P2-F02`, `P2-F03`, `P2-F04`, `P2-F06`, `P3-F02`, `P4-F01`, `P4-F06` | All 5 extended capabilities delivered across Phases 1–4 without violating v1 non-goals. |
| **[`ADR-010`](../docs/06-decisions-adr.md#adr-010-security-invariant-for-remote--lan-read-only-mode)** | Strict `127.0.0.1` default; opt-in `--remote-readonly` Bearer auth + router-level `403` write block | `P2-F01`, `P3-F01`, `P3-F02`, `P3-F03`, `P4-F02`, `P4-F06` | `POST`/`PUT`/`PATCH`/`DELETE` return `403` in `--remote-readonly` even with valid Bearer token; Risk R11 regression-tested. |
| **[`ADR-011`](../docs/06-decisions-adr.md#adr-011-signature-visual-identity--full-daemon-arcade-cabinet--linux-ops-arcade-bunker)** | **Full Daemon Arcade Cabinet** theme + **Linux Ops Arcade Bunker** (View `2`) + pure engineering copy + 3-mode switcher | `P2-F02`, `P2-F03`, `P2-F04`, `P4-F03` | Exact `#060912` / `#00E5FF` / `#FF2A6D` / `#8B5CF6` / `#39FF88` / `#FFD166` palette default; one-click `Host Adaptive` & `Minimal Stealth`; zero arcade slang on labels/buttons. |

---

## 6. UI/UX Visual Concept (`ADR-011`: Full Daemon Arcade Cabinet)

![Swarmz Live Studio — Full Daemon Arcade Cabinet & Linux Ops Arcade Bunker](./assets/swarmz-studio-ui-mockup.png)

- **Signature `d43m0n1z3r` Palette & CRT Cabinet Chrome:** Deep `#060912` / `#0B0E18` / `#24324F` surfaces framed in a subtle CRT bezel with cyan (`#00E5FF`) / magenta (`#FF2A6D`) neon rims, faint 48px tactical blueprint grid, whisper scanlines, purple-horned pixel daemon mascot (`#8B5CF6` / `#00E5FF` / `#FF2A6D`), segmented budget bar, and **`[CRT]`** switcher (`Daemon Arcade | Host Adaptive | Minimal Stealth`).
- **Linux Ops Arcade Bunker (`2 OPS BUNKER`) + DAG/Replay:** Isometric dark server room fused with retro arcade cabinets, blinking rack LEDs, pulsing cyan/magenta floor fiber cables carrying commit packets, and 4 horned pixel daemons working across `Coding Desk`, `Test Bench`, `Verifier Table`, and `Waiting Lounge` above the `TASK DAG & REPLAY` wave graph and `LIVE · 1× · EXPORT GIF` scrubber.
- **Pure Engineering Copy & Trusted Steering Drawer:** Every header, tab, badge, and button stays in crisp technical wording (`FLEET (4)`, `Tests: exit 0`, `Verifier: PASS`, `+2 ~0 -0`, `Steer next turn...`, `Pause`, `Open in tmux`, `Approve Merge`).
