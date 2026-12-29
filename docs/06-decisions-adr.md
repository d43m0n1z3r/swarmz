# `swarmz` Architecture Decision Records (ADRs)

> **Status:** Accepted / Locked In (2026-12-30) — finalized via `/grill-me` design interview.
> **Scope:** Governs [`04-swarmz-architecture.md`](./04-swarmz-architecture.md), [`05-implementation-roadmap.md`](./05-implementation-roadmap.md), and [`README.md`](./README.md). Historical research inputs (`01`–`03`) remain unchanged as provenance.

---

## Decision Summary Matrix

| ADR | Area | Locked-In Decision | Primary Impact |
| :--- | :--- | :--- | :--- |
| **[ADR-001](#adr-001-cross-harness-cli-first-primary-target)** | Target Harness & Portability | **Cross-harness CLI-first** (Claude Code, Codex, Gemini CLI, OpenCode); Antigravity is a **secondary Phase 4 adapter** | Adapter priority, plugin packaging, roadmap ordering |
| **[ADR-002](#adr-002-headless-cli-subprocesses--optional-tmux-attach)** | CLI Worker Execution | **Headless `stream-json` subprocesses by default**, optional `tmux` attach escape hatch, **heterogeneous CLI mixes** | `cli-worktree.mjs`, 4 CLI drivers, event normalization |
| **[ADR-003](#adr-003-unified-4-view-swarmz-live-studio)** | Primary UI Metaphor | **Combine all 4 views** in one shell (`1` Mission-Control, `2` Living Pixel-Workspace, `3` Kanban & Diffs, `4` Graph & Replay) | `ui/src/views/*`, shared SSE store, docked Inspector |
| **[ADR-004](#adr-004-tiered-bidirectional-steering-without-in-browser-pty)** | Human Steering Depth | **Tiered Bidirectional Steering** + Replay Safety Lock + **"Open in `tmux`"** escape hatch (no embedded PTY input) | `SteeringBar.tsx`, `control.jsonl`, safety UX |
| **[ADR-005](#adr-005-isolated-git-worktrees--file-leases--human-merge-gate)** | Isolation & Merge Policy | **Isolated `git worktree` per writer** (`.swarmz/worktrees/`) + **declared file leases** + **human-approved merge gate** | `worktree.mjs`, `leases.mjs`, merge workflow |
| **[ADR-006](#adr-006-dual-verification-gate--bounded-auto-repair)** | Verification & Retry Policy | **Automated checks (`exit_code == 0`) + optional independent Verifier**, bounded repair (`max_attempts: 2`) → HITL | `guardrails.mjs`, Verifier role, `Stop` hook |
| **[ADR-007](#adr-007-soft-warn-hard-auto-pause-budget--role-based-routing)** | Budget & Model Routing | **Soft warn (75%) + hard auto-pause (100%, incl. `cache_read_tokens`)** + **role-based CLI/model routing** + step-cap fallback | `guardrails.mjs`, driver usage parsers, `manifest.json` |
| **[ADR-008](#adr-008-nodejs-20-esm-core--react--typescript--vite-studio)** | Engineering Tech Stack | **Node.js `>=20` (ESM, zero core deps)** for CLI/daemon + **React + TypeScript + Vite** for Swarmz Live Studio | Repo toolchain, dual `web` + singlefile MCP builds |
| **[ADR-009](#adr-009-v1-full-extended-scope)** | v1 Feature Boundaries | Include **all 4 CLI drivers**, **Replay + GIF89a**, **sandboxed Narrator iframe**, **opt-in LAN read-only viewer**, and **Phase 4 Antigravity plugin/MCP App** | Phase 1–4 deliverables & acceptance criteria |
| **[ADR-010](#adr-010-security-invariant-for-remote--lan-read-only-mode)** | Remote Viewer Security | Default bind strictly **`127.0.0.1`**; explicit `--remote-readonly` requires Bearer token and **hard-disables `POST`/`PUT` (`403`)** | `daemon/server.mjs`, `daemon/auth.mjs`, Risk R11 |
| **[ADR-011](#adr-011-signature-visual-identity--full-daemon-arcade-cabinet--linux-ops-arcade-bunker)** | Signature Visual Identity & UI Theme | **Full Daemon Arcade Cabinet** (`#060912` + neon cyan/magenta/purple/green/gold, CRT/pixel borders) + **Linux Ops Arcade Bunker** (View `2`) + **pure engineering copy** + 3-mode theme switcher | `tokens.css`, `theme.ts`, `LivingWorkspace.tsx`, `main.tsx` |

---

## ADR-001: Cross-Harness CLI-First Primary Target
- **Status:** Accepted
- **Context:** `swarmz` must work seamlessly across multiple terminal coding-agent CLIs (`claude`, `codex`, `gemini`, `opencode`) rather than coupling its core architecture or development sequence to a single IDE host.
- **Decision:** Optimize Phases 1–3 primarily for **cross-harness CLI workflows** backed by `.swarmz/` state, `git worktree`, and the portable `127.0.0.1` web UI. Package Antigravity's native `swarm` / `invoke_subagent` / `run_workflow` adapters and `ui://swarmz/app.html` MCP App bridge as a **secondary integration layer** in Phase 4.
- **Consequences:**
  - Zero IDE dependency to run or test Phases 1–3.
  - `.swarmz/` remains the canonical protocol for every runtime; Antigravity adapts *to* `.swarmz/`, never the reverse.
- **Revisit Trigger:** Only if a future Antigravity-native capability cannot be mapped cleanly through the Phase 4 adapter.

---

## ADR-002: Headless CLI Subprocesses + Optional `tmux` Attach
- **Status:** Accepted
- **Context:** Pure `tmux` scraping produces fragile ANSI text logs and weak token/usage visibility, while pure headless subprocesses hide raw interactive recovery when an agent stalls.
- **Decision:** Launch CLI workers as **headless subprocesses by default**, invoking each CLI's structured JSON / `stream-json` mode to emit normalized `.swarmz/events.jsonl` events and token/cost usage. Provide an **optional `tmux` session wrapper / attach fallback** for interactive inspection and allow **heterogeneous CLI mixes** (e.g., Claude + Codex + Gemini + OpenCode) in a single swarm.
- **Consequences:**
  - Clean structured activity, tool summaries, diffs, and token accounting out of the box.
  - Operators retain terminal escape-hatch recovery via `tmux` when needed.
  - Requires per-CLI driver adapters (`scripts/lib/adapters/drivers/{claude,codex,gemini,opencode}.mjs`).
- **Revisit Trigger:** A supported CLI removes or breaks structured JSON streaming flags in a major release (fall back to `tmux` wrapper for that driver).

---

## ADR-003: Unified 4-View "Swarmz Live Studio"
- **Status:** Accepted
- **Context:** Each multi-agent UI paradigm solves a different operational need — ambient awareness (pixel office), fast triage (mission-control cards), parallel code review (Kanban + diffs), and causal debugging (DAG + replay).
- **Decision:** Ship **all 4 views as first-class switchable workspace modes** inside one unified Swarmz Live Studio shell sharing a persistent 3-second status/budget header, docked right Inspector Drawer, Trusted Steering Bar, and single live SSE event store:
  1. **`1` Mission-Control Stage** — monochrome live agent cards with active tool/file shimmer, step progress, diffs, budgets, urgency-ranked Attention Queue, and optional compact ambient strip.
  2. **`2` Living Pixel-Workspace** — interactive 2D animated pixel office/hive canvas where sub-agents move between stations (coding desk, test bench, verifier table, waiting lounge) driven by real tool/state events; clicking an agent opens the Inspector Drawer.
  3. **`3` Kanban & Diffs** — task columns (`Queued → Running → Verifying → Ready to Merge → Done`) with inline side-by-side worktree diffs.
  4. **`4` Graph & Replay** — Task DAG waves, Honeycomb Hive map, and directed SVG `@mention` edges with animated beams, time-travel replay scrubber, and zero-dependency GIF89a export (covering both Graph and Living Workspace).
- **Consequences:**
  - Delivers ambient delight, crisp operational triage, diff-first review, and causal replay without forcing users to install multiple tools.
  - Requires shared client state selectors so switching tabs stays instantaneous with zero extra fetches.
- **Revisit Trigger:** Frame rate drops below 30 fps on `LivingWorkspace` or `GraphView` for large replays (> 20k events) — trigger canvas virtualization or optional SQLite read cache.

---

## ADR-004: Tiered Bidirectional Steering (Without In-Browser PTY)
- **Status:** Accepted
- **Context:** Read-only boards leave humans helpless during runaway loops, while embedding raw bidirectional PTY terminals inside the browser adds heavy WebSocket/security surface and weakens auditability.
- **Decision:** Implement **tiered-friction bidirectional steering** exclusively in trusted chrome:
  - *1-click reversible:* Pause / Resume worker, Follow / Filter, Jump to `#seq`, Open Diff / File.
  - *Inline audited composer:* Steer / Redirect (defaults to `next_turn`, logged as human-attributed in `control.jsonl` and `events.jsonl`).
  - *Explicit confirmation modal:* Approve / Reject Merge, Kill Worker (displays dirty file count), Raise Budget Cap, Retry from Checkpoint.
  - *Temporal safeguard:* Strict **Replay Safety Lock** disabling mutations whenever `replay != live`.
  - *Terminal escape hatch:* **"Open in `tmux`"** / copy-attach command button in the Inspector Drawer for raw shell intervention when needed.
- **Consequences:**
  - Every mutation is authenticated, idempotent (`idempotency_key`), concurrency-checked (`expected_revision`), and auditable.
  - Avoids fragile in-browser PTY multiplexing security risks in v1.
- **Revisit Trigger:** Users routinely need direct interactive stdin replies inside the browser on headless/remote machines without `tmux`.

---

## ADR-005: Isolated `git worktree` + File Leases + Human Merge Gate
- **Status:** Accepted
- **Context:** Parallel writers editing a shared working tree corrupt files and produce unreviewable tangled diffs; blind auto-merge risks landing subtle regressions.
- **Decision:** Every concurrent code writer receives an **isolated `git worktree`** at `.swarmz/worktrees/<task-id>` (excluded via `.git/info/exclude`, never polluting tracked `.gitignore`) **plus declared file `leases`** in `.swarmz/tasks.json`. Merging back into the user's branch **always requires human approval** (`require_hitl_for_merge: true`), and dirty worktrees are never auto-deleted (`allow_auto_worktree_cleanup: false`).
- **Consequences:**
  - Eliminates silent write overwrites across parallel tasks and flags out-of-lease edits via `git diff`.
  - Preserves healthy sibling worktrees even if another task fails or crashes.
- **Revisit Trigger:** A repo's bundler/linter walks ignored `.swarmz/` directories despite `.git/info/exclude` (add option for sibling `../<repo>.swarmz-wt/`).

---

## ADR-006: Dual Verification Gate + Bounded Auto-Repair
- **Status:** Accepted
- **Context:** LLM prose summaries suffer from plausible-completion bias ("all tests passed!" without running them), while unbounded retry loops burn severe API budget.
- **Decision:** Require **automated checks (`exit_code == 0`)** (tests/lint/typecheck) plus an **optional independent `verifier` sub-agent** (separate context/model auditing spec compliance, diff, and test edits) on risky or code-writing tasks before a task can become `done` or ready for merge. Failed checks enter a **bounded repair loop (`max_attempts: 2`)** with a compact error digest before escalating to `hitl_gate`.
- **Consequences:**
  - Prevents phantom `[done]` claims and silently broken parallel output.
  - Caps retry blast radius deterministically.
- **Revisit Trigger:** Specific project types (e.g., pure docs/research) opt into relaxed check commands per task definition.

---

## ADR-007: Soft-Warn / Hard-Auto-Pause Budget & Role-Based Routing
- **Status:** Accepted
- **Context:** Multi-agent coding swarms burn tokens rapidly — especially via large repeated `cache_read_tokens` prefixes — and not every CLI exposes dollar costs identically.
- **Decision:** Enforce continuous budgets counting **`input_tokens + output_tokens + cache_read_tokens`** (plus `cost_usd` when exposed) with **soft warning at `75%`** (amber gauge + `budget_warning`) and **hard auto-pause at `100%`** (parks new dispatches behind `hitl_gate: budget_exceeded` while preserving worktrees). Route roles by capability/cost (strong model/CLI for coordinator & verifier, fast/cheap CLI or model for routine workers), gracefully falling back to **step caps** (`steps_only`) when a CLI omits token telemetry.
- **Consequences:**
  - Prevents unattended runaway spend without destroying in-progress code.
  - Keeps budget visibility honest across heterogeneous CLIs.
- **Revisit Trigger:** CLI drivers adopt standardized OpenTelemetry/cost-streaming schemas across providers.

---

## ADR-008: Node.js `>=20` (ESM) Core + React + TypeScript + Vite Studio
- **Status:** Accepted
- **Context:** Swarmz Live Studio spans 4 rich interactive views (Mission-Control cards, 2D pixel canvas, Kanban + side-by-side diffs, DAG/Hive/Replay + GIF export) plus an optional single-file `@modelcontextprotocol/ext-apps` MCP App bundle.
- **Decision:** Build the CLI and local loopback daemon on **Node.js `>=20` (ESM, zero core runtime dependencies)** using native `fs`, `http`, `crypto`, `child_process`, and `node --test`. Build **Swarmz Live Studio** with **React + TypeScript + Vite** producing dual outputs: `ui/dist/web/` (standalone browser) and `ui/dist/mcp/app.html` (`vite-plugin-singlefile`, `< 10 MiB`).
- **Consequences:**
  - Single language/toolchain across daemon, MCP bridge, tests, and UI.
  - Zero compilation step for the CLI/daemon (`npx`-friendly), typed maintainability across 4 complex views, and native `@modelcontextprotocol/ext-apps/react` hooks.
- **Revisit Trigger:** Daemon memory/latency becomes a bottleneck at > 50k events or single-file MCP bundle approaches 5 MiB.

---

## ADR-009: v1 Full Extended Scope
- **Status:** Accepted
- **Context:** Rather than deferring key differentiating capabilities past v1, the user locked in all five extended capabilities for v1 delivery.
- **Decision:** Include in v1 (across Phases 1–4):
  1. **Built-in CLI driver profiles for all 4 CLIs** (`claude`, `codex`, `gemini`, `opencode`) with `stream-json` parsing and usage normalization (**Phase 1**).
  2. **Interactive Session Replay scrubber + zero-dependency GIF89a export** supporting both **Graph** and **Living Pixel-Workspace** views (**Phase 2**).
  3. **Optional custom AI-authored Narrator iframe** (`sandbox="allow-scripts"`, strict CSP, `sanitizeView` provenance badges, zero steering buttons inside iframe) (**Phase 2/3**).
  4. **Opt-in Remote / LAN read-only viewer mode** (`--remote-readonly` / `--bind <addr>`) (**Phase 3**, governed by [ADR-010](#adr-010-security-invariant-for-remote--lan-read-only-mode)).
  5. **Optional Antigravity plugin & MCP App bridge** (`ui://swarmz/app.html`, `aux_pane` + `global` entrypoints, native `swarm` and safe `run_workflow` adapters) (**Phase 4**).
- **Consequences:**
  - Delivers the complete `swarmz` vision in v1 while maintaining strict vertical-slice test gates at each phase.
  - Non-goals remain enforced: no vector-RAG/neural daemon, no Dolt/SQLite dual-sync DB, no LLM proxy, no factory-scale 20–50 agent jargon, and no microVM requirement.

---

## ADR-010: Security Invariant for Remote / LAN Read-Only Mode
- **Status:** Accepted
- **Context:** Including an opt-in LAN/remote viewer in v1 introduces network exposure risk if steering/control routes or unauthenticated reads were ever reachable off-host.
- **Decision:**
  - **Default daemon mode** binds **exclusively to `127.0.0.1`** (never `0.0.0.0`), with Bearer token + exact `Host`/`Origin` validation on all mutating endpoints.
  - **Opt-in remote viewer mode** (`--remote-readonly`, optional `--bind <addr>`) requires a valid Bearer token on all `GET` API and SSE routes **and hard-disables every mutating route (`POST`/`PUT`/`PATCH`/`DELETE` return `403 Forbidden` at the router level)** regardless of token validity.
  - Remote UI hides or disables steering controls with an explicit **`Read-Only Remote View`** indicator.
- **Consequences:**
  - Safe monitoring from a second laptop, tablet, or SSH/LAN host without exposing code-execution or steering authority to the network.
  - Remote writes/approvals remain intentionally disallowed unless TLS + full remote auth are designed in a future v2 ADR.
- **Revisit Trigger:** Demand for authenticated remote approval workflows over HTTPS / Tailscale / mTLS in v2.

---

## ADR-011: Signature Visual Identity — Full Daemon Arcade Cabinet & Linux Ops Arcade Bunker
- **Status:** Accepted
- **Context:** Generic monochrome developer chrome did not reflect Danilo Merdegia Jr. (`d43m0n1z3r`)'s personal design language established on `https://github.com/d43m0n1z3r/d43m0n1z3r` and *Daemon Arcade*.
- **Decision:** Adopt **Full Daemon Arcade Cabinet** as the signature default theme (`data-theme="daemon-arcade"`) paired with a **Linux Ops Arcade Bunker** View `2` world, while strictly preserving **standard engineering copy** and accessibility:
  - **Exact `d43m0n1z3r` Color Palette:**
    - Surfaces & borders: `--bg: #060912`, `--panel: #0b0e18`, `--panel-2: #101829`, `--border: #24324f`
    - Typography: `--ink: #e6edf3`, `--muted: #8b949e`, monospace-first (`Cascadia Mono`, `SFMono-Regular`, `Menlo`, `Consolas`) with pixel-bitmap display headings
    - Accents: `--cyan: #00e5ff` (focus rims, active tab, pulsing fiber cables), `--magenta: #ff2a6d` (daemon horns, alert rims, accent cables), `--purple: #8b5cf6` (daemon mascot body & subtle ambient glow), `--green: #39ff88` (live pixel, passing checks), `--yellow: #ffd166` (Needs You & soft budget warn)
  - **Chrome & Atmosphere:** CRT cabinet bezel framing, chunky crisp 2px pixel-stepped borders (`shape-rendering: crispEdges`), faint 48px dark-blue tactical blueprint grid (`rgba(18, 26, 44, 0.35)`), whisper horizontal CRT scanlines (`opacity: 0.035`), and square glowing status pixels.
  - **Mascot & View `2` (`LivingWorkspace.tsx`):** Purple-horned pixel daemon mascot (`#8B5CF6` body, `#00E5FF` cyan eyes, `#FF2A6D` magenta horns) plus color-coded mini-daemons inside a **Linux Ops Arcade Bunker** — dark Kali/Linux server room fused with retro arcade cabinets, blinking rack LEDs, pulsing cyan/magenta floor fiber cables, and pixel daemons carrying glowing commit packets across the 4 stations (`Coding Desk`, `Test Bench`, `Verifier Table`, `Waiting Lounge`).
  - **Copy Invariant:** **Pure visual arcade, standard engineering copy** — zero arcade slang on labels/buttons (`SWARMZ`, `1 Stage`, `2 Ops Bunker`, `3 Kanban & Diffs`, `4 Graph`, `Fleet (4)`, `Live`, `Active`, `Needs You`, `Tests: exit 0`, `Verifier: PASS`, `Steer next turn...`, `Pause`, `Open in tmux`, `Approve Merge`, `Export GIF`).
  - **3-Mode Theme Switcher:** One-click header toggle between **`Daemon Arcade`** (default everywhere), **`Host Adaptive`** (syncs Antigravity's 20 host tokens light/dark), and **`Minimal Stealth`** (disables CRT scanlines & neon glows for distraction-free diff reading). Full `prefers-reduced-motion` support kills scanline/pulse/walk animations cleanly.
- **Consequences:**
  - Unmistakable personal brand identity without compromising diff readability, button clarity, or host/accessibility compatibility.
  - `theme.ts` remains in-memory/server-persisted (zero `localStorage` dependency) for Phase 4 MCP App compatibility.
- **Revisit Trigger:** User requests switching default theme mode to `host-adaptive` or `minimal-stealth` for shared enterprise distribution.
