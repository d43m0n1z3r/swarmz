# HANDOFFS.md — Active Handoffs & Next Steps

---

## `H-006` — `v0.3.0` Released (Hand-Crafted Pixel-Art Linux Ops Arcade Bunker)

- **Date:** `2026-12-30`
- **Status:** **verified** (`v0.3.0` released; `98/98` tests, `11 pass, 1 warn, 0 fail` doctor, dark/light/client-portfolio visual QA verified)
- **Owner:** Released on `main`
- **Current Branch:** `main` (base commit: `d93f20f`; remote: `origin` → `https://github.com/d43m0n1z3r/swarmz.git`)

### Completed & Verified (Added in `v0.3.0`)
1. **Modular `440 × 256` Pixel-Art Bunker (`ui/src/views/bunker/`):**
   - [`ui/src/views/bunker/bunker-iso.ts`](ui/src/views/bunker/bunker-iso.ts) & [`ui/src/views/bunker/bunker-room.ts`](ui/src/views/bunker/bunker-room.ts): Isometric projection with `1px` `#0a0e1a` outlines, paneled back walls with coping rim, `12 × 12` beveled checkered floor tiles, 20 axis-aligned glowing cyan/magenta fiber conduits with safe-modulo animated pulses, 6 glowing 3D cyan junction cubes, and seamless outer background edges (`0` pixel seam in dark & light modes).
   - [`ui/src/views/bunker/bunker-props.ts`](ui/src/views/bunker/bunker-props.ts): 3 tall left + 5 tall right server racks with blade bays, vents, and twinkling LED matrices, plus 3 retro arcade cabinets (teal, magenta, purple) with animated CRTs, marquees, joysticks, coin doors, and side decals.
   - [`ui/src/views/bunker/bunker-furniture.ts`](ui/src/views/bunker/bunker-furniture.ts): Depth-layered (`back`/`front`) **Coding Desk**, **Test Bench**, **Verifier Table**, and **Waiting Lounge** (tufted purple 2-seater sofa, matching 1-seater armchair, coffee table with glowing cyan note), swivel chairs, and station labels.
   - [`ui/src/views/bunker/bunker-sprites.ts`](ui/src/views/bunker/bunker-sprites.ts): Cached `24 × 26` pixel-art horned daemons in 4 mockup palettes (`purple`, `cyan`, `magenta`, `amber`) with 3-tone shading and `1px` outlines across `typing_back`, `verifying_back`, `couch_front` (with blink), and 4-frame `walk` poses, plus rounded speech bubbles and name badges.
   - [`ui/src/views/LivingWorkspace.tsx`](ui/src/views/LivingWorkspace.tsx): Strict painter's-order composition onto `440 × 256` offscreen buffer blitted with `imageSmoothingEnabled = false` and `imageRendering: 'pixelated'`, native-DPI crisp labels/bubbles (selected or hovered daemon only, collision-lifted above station labels, double `#` prevented), top-level `driver` palette fallback, seamless `theme.bgOuter` fill, flicker-free `rAF`, and logical hit-testing.
   - Aligned all 6 version references to `0.3.0` (`package.json`, `ui/package.json`, `plugin.json`, `scripts/swarmz.mjs`, `daemon/mcp-bridge.mjs`, `ui/src/transport/mcp-client.ts`).
2. **Visual & Functional QA (`qa-verifier`):**
   - Verified dark 4-station demo (`purple`/`cyan`/`magenta`/`amber`), light `host-adaptive` mode, and real read-only `~/Projects/v1/client-portfolio` run (`0` console errors, `0` page errors, `0` HTTP `>= 400`).
   - Verified `t0 → t2` animation (`18,959 / 279,650` pixels changed, `6.78%`), hit-testing on all 4 stations, Replay, GIF export, zero overlapping labels, and zero vertical letterbox seam (`leftMaxDelta=0`, `rightMaxDelta=0` in dark `[6,9,18]` and light `[216,225,238]`).

### Exact Next Steps
1. Release `v0.3.0` is published via annotated tag `v0.3.0` and GitHub Releases; future work begins under `## [Unreleased]` in [`CHANGELOG.md`](CHANGELOG.md).
2. Note: `doctor.mjs` shows 1 expected warning on a fresh checkout (`swarmz-state-dir: .swarmz/ not yet listed in .git/info/exclude`) until `swarmz init` is run; CLI driver `gemini` is not currently installed on `PATH` (detected: `claude, codex, opencode, tmux`).

### Blockers & Open Questions
- **Blockers:** None.
- **Open Decisions:** None (`ADR-001`–`ADR-011` are locked).

---

## `H-005` — `v0.2.0` Released (Mockup-Matched 3-Column Studio & Full Browser QA)

- **Date:** `2026-12-30`
- **Status:** **verified** (completed; superseded by `H-006`)
- **Owner:** Released on `main`
- **Current Branch:** `main` (base commit: `edbf3a9`; remote: `origin` → `https://github.com/d43m0n1z3r/swarmz.git`)

### Completed & Verified (Added in `v0.2.0`)
1. **Mockup-Matched 3-Column Daemon Arcade Cabinet UI/UX:**
   - Single-row header with `SWARMZ` badge, live run title, pulsing status pill, 4 keycap tabs (`[1] STAGE`, `[2] OPS BUNKER`, `[3] KANBAN & DIFFS`, `[4] GRAPH`), summary pill, gradient budget meter (`steps` fallback when `telemetry_mode === 'steps_only'`), and `[CRT]`/`[HOST]`/`[STL]` theme cycle button ([`ui/src/main.tsx`](ui/src/main.tsx), [`ui/src/styles/tokens.css`](ui/src/styles/tokens.css)).
   - New persistent left [`ui/src/views/FleetRail.tsx`](ui/src/views/FleetRail.tsx) (`driver` color pills, live square status dot, shimmering activity, `wt/<leaf>`/`read-only`/lease tag).
   - New [`ui/src/views/TaskDagStrip.tsx`](ui/src/views/TaskDagStrip.tsx) docked below the Bunker (real wave columns, DOM-measured SVG Bezier connectors, 12-segment neon-green replay bar, `LIVE (#seq)`, speed cycle, real `EXPORT GIF`).
   - Upgraded [`ui/src/views/LivingWorkspace.tsx`](ui/src/views/LivingWorkspace.tsx) (8 tall server racks, 3 arcade cabinets, glowing 3D cyan floor junction nodes, non-overlapping selected-only speech bubble with leader line, flicker-free `stateRef`/`phaseStartRef` loop).
   - Upgraded [`ui/src/views/InspectorDrawer.tsx`](ui/src/views/InspectorDrawer.tsx) (cyan-to-magenta neon border frame, real provenance badges, auto-fetched inline diff preview & `verify.log` in `Checks` even in `lease` mode, docked `Steer next turn...` / `Pause` / `Open in tmux` / `Approve Merge` / `▾` steering footer).
   - Default active view set to `'workspace'` (`2 OPS BUNKER`) in `sse-client.ts` and `mcp-client.ts`.
   - Aligned all 6 version references to `0.2.0` (`package.json`, `ui/package.json`, `plugin.json`, `scripts/swarmz.mjs`, `daemon/mcp-bridge.mjs`, `ui/src/transport/mcp-client.ts`).
2. **Full Live Browser QA Against `~/Projects/v1/client-portfolio` (All Bugs Fixed & Re-Verified):**
   - Fixed negative modulo `TypeError` freezing Bunker canvas animation.
   - Fixed infinite `MutationObserver` microtask freeze when cycling `[CRT]` → `[HOST]` in [`ui/src/lib/theme.ts`](ui/src/lib/theme.ts).
   - Fixed `4 GRAPH` Replay `Play` at `4×` (`Even`) timer reset / hang + auto-stopped playback on `Return to Live`.
   - Fixed React `#310` hook-order error in `InspectorDrawer.tsx`.
   - Fixed `DAG Waves` dark-on-dark button contrast, `Hive Honeycomb` & `Mentions SVG` label truncation, `Kanban` `repair` badge + `Preview Diff` selection + `5537px` height inflation, viewport-locked above-the-fold Replay & Steering at `1280×800` & `1440×900`, `1 STAGE` duplicate Fleet grid & urgent `Repair` queue, `Event #<seq>` header, pretty-printed `Log` JSON, `Open in tmux` copied-command toast, `×` collapse to 2 columns, and `Escape` closing auto-selected Inspector targets.

### Exact Next Steps
1. Release `v0.2.0` is published via annotated tag `v0.2.0` and GitHub Releases; future work begins under `## [Unreleased]` in [`CHANGELOG.md`](CHANGELOG.md).
2. Note: `doctor.mjs` shows 1 expected warning on a fresh checkout (`swarmz-state-dir: .swarmz/ not yet listed in .git/info/exclude`) until `swarmz init` is run; CLI driver `gemini` is not currently installed on `PATH` (detected: `claude, codex, opencode, tmux`).

### Blockers & Open Questions
- **Blockers:** None.
- **Open Decisions:** None (`ADR-001`–`ADR-011` are locked).

---

## `H-004` — `v0.1.0` Released (Phases 1–4 Complete & Real-User Verified)

- **Date:** `2026-12-30`
- **Status:** **verified** (completed; superseded by `H-005`)
- **Owner:** Released on `main`
- **Current Branch:** `main` (base commit: `1f56ecf`; remote: `origin` → `https://github.com/d43m0n1z3r/swarmz.git`)

### Completed & Verified (Phase 4 + Real-User Fixes Added on Top of `H-003`)
1. **Antigravity Plugin Bundle (`P4-F01`):** [`plugin.json`](plugin.json), [`mcp_config.json`](mcp_config.json), [`rules/AGENTS.md`](rules/AGENTS.md), [`assets/logo.svg`](assets/logo.svg) (`128x128`), and optional install notes in [`README.md`](README.md).
2. **MCP Stdio Bridge (`P4-F02`):** [`daemon/mcp-bridge.mjs`](daemon/mcp-bridge.mjs) serving `ui://swarmz/app.html`, `open_swarmz` (`aux_pane` with `hideFloatingComposer: true` + `global`), and 5 app-visibility tools (`swarmz_get_snapshot`, `swarmz_get_events`, `swarmz_get_diff`, `swarmz_control`, `swarmz_save_ui_state`). MCP SDK dependencies isolated in root `optionalDependencies` (`"dependencies": {}` preserved per `ADR-008`).
3. **Single-File MCP Studio Build & Client (`P4-F03`):** Dual Vite build in [`ui/vite.config.ts`](ui/vite.config.ts) outputting `ui/dist/web/` and sole self-contained `ui/dist/mcp/app.html` (`< 10 MiB`, zero external URLs); [`ui/src/transport/mcp-client.ts`](ui/src/transport/mcp-client.ts) registers all handlers before `app.connect()` with zero `localStorage`.
4. **Native Antigravity Adapters (`P4-F04`, `P4-F05`):** [`scripts/lib/adapters/antigravity-swarm.mjs`](scripts/lib/adapters/antigravity-swarm.mjs) and [`scripts/lib/adapters/antigravity-workflow.mjs`](scripts/lib/adapters/antigravity-workflow.mjs), documented in [`skills/swarmz/references/adapters.md`](skills/swarmz/references/adapters.md).
5. **Doctor Upgrade & Phase 4 Test Suites (`P4-F06`):** [`scripts/doctor.mjs`](scripts/doctor.mjs) (`--check-plugin`, `--check-bundle`), [`tests/mcp-bridge.test.mjs`](tests/mcp-bridge.test.mjs), [`tests/mcp-bundle.test.mjs`](tests/mcp-bundle.test.mjs), [`tests/antigravity-adapters.test.mjs`](tests/antigravity-adapters.test.mjs), and extended [`tests/doctor.test.mjs`](tests/doctor.test.mjs).
6. **Post-Phase-4 Real-User Fixes & Isometric Ops Bunker Upgrade:**
   - Fixed symlinked plugin root EOF bug by replacing `path.resolve` with `fs.realpathSync` in `isMain` checks of [`daemon/mcp-bridge.mjs`](daemon/mcp-bridge.mjs) and [`scripts/doctor.mjs`](scripts/doctor.mjs) (+ symlink regression test).
   - Registered/updated agents via `upsertAgent(repoRoot, { name, ... })` in `cmdClaim`, `cmdArtifact`, and `cmdVerify` in [`scripts/swarmz.mjs`](scripts/swarmz.mjs), plus `mergeTaskOwnerAgents()` UI fallback in [`ui/src/transport/sse-client.ts`](ui/src/transport/sse-client.ts) so CLI-driven runs populate Fleet, Ops Bunker, Hive, and Mentions.
   - Rebuilt [`ui/src/views/LivingWorkspace.tsx`](ui/src/views/LivingWorkspace.tsx) into an isometric **Linux Ops Arcade Bunker** with moving/patrolling pixel daemons, server racks, arcade cabinets, glowing floor conduits, Fleet Roster Rail, and flicker-free `stateRef`/`phaseStartRef` `rAF` loop (fixed `ResizeObserver` oscillation, imperative style conflict, hover spam, and tab visibility resume).
   - Upgraded Daemon Arcade cabinet chrome across [`ui/src/styles/tokens.css`](ui/src/styles/tokens.css), [`ui/src/main.tsx`](ui/src/main.tsx), [`ui/src/views/OverviewStage.tsx`](ui/src/views/OverviewStage.tsx), and [`ui/src/views/GraphView.tsx`](ui/src/views/GraphView.tsx).
   - Local environment wiring (outside repo): `npm link` (`swarmz 0.1.0`), `~/.gemini/config/plugins/swarmz` symlink, `~/.config/opencode/skills/swarmz` symlink, and `~/.config/opencode/commands/swarmz.md`.

### Exact Next Steps
1. Release `v0.1.0` is published via annotated tag `v0.1.0` and GitHub Releases; future work begins under `## [Unreleased]` in [`CHANGELOG.md`](CHANGELOG.md).
2. Note: `doctor.mjs` shows 1 expected warning on a fresh checkout (`swarmz-state-dir: .swarmz/ not yet listed in .git/info/exclude`) until `swarmz init` is run; CLI driver `gemini` is not currently installed on `PATH` (detected: `claude, codex, opencode, tmux`).

### Blockers & Open Questions
- **Blockers:** None.
- **Open Decisions:** None (`ADR-001`–`ADR-011` are locked).

---

## `H-003` — Phases 1–3 Complete → Phase 4 Kickoff Readiness

- **Date:** `2026-12-30`
- **Status:** **verified** (completed; superseded by `H-004`)
- **Owner:** Completed by Phase 4 implementation
- **Current Branch:** `main` (base commit: `2b53f38`; remote: `origin` → `https://github.com/d43m0n1z3r/swarmz.git`)

### Completed & Verified (Phase 3 Added on Top of `H-002`)
1. **Authentication, CSRF, Control Queue & `--remote-readonly` (`P3-F01`, `P3-F02`):**
   - [`daemon/auth.mjs`](daemon/auth.mjs): 256-bit hex `daemon.token` (`0600` mode), Bearer verification, `Origin`/`Host` CSRF guards.
   - [`daemon/server.mjs`](daemon/server.mjs): idempotent CAS `POST /api/v1/control`, `GET|PUT /api/v1/ui-state`, read-only `/ws` log tailer (rejects inbound frames with `1008`), action/size/content-type validation (`413`/`415`), and opt-in `--remote-readonly` mode requiring Bearer auth on reads and returning router-level `403` on all `POST`/`PUT`/`PATCH`/`DELETE` routes even with valid tokens (`ADR-010`).
   - [`scripts/swarmz.mjs`](scripts/swarmz.mjs): enforces `ADR-010` CLI bind safety (`--bind 0.0.0.0` without `--remote-readonly` fails with `UNSAFE_BIND`, exit `2`).
   - Extended [`tests/daemon-api.test.mjs`](tests/daemon-api.test.mjs) covering auth, CSRF, CAS conflicts (`409`), `idempotency_key` deduplication, `ui-state` persistence, `/ws` guardrails, and `--remote-readonly` invariants.
2. **Trusted Steering Bar, Replay Safety Lock & `tmux` Attach UI (`P3-F03`):**
   - [`ui/src/views/SteeringBar.tsx`](ui/src/views/SteeringBar.tsx), [`ui/src/views/InspectorDrawer.tsx`](ui/src/views/InspectorDrawer.tsx), [`ui/src/transport/sse-client.ts`](ui/src/transport/sse-client.ts), and [`ui/src/main.tsx`](ui/src/main.tsx): wired authenticated steering controls, Replay Safety Lock, `"Open in tmux"` escape hatch, and read-only remote gating.
   - UI typecheck & Vite build green (`39 modules`, `871ms`, `dist/web/index.html` `0.86 kB` / `859` B, JS `311.53 kB` / `311526` B) — see [`EVIDENCES.md`](EVIDENCES.md) `EV-005`.
3. **Guardrails, Root Hooks & `doctor.mjs` Self-Test (`P3-F04`, `P3-F05`, `P3-F06`):**
   - [`scripts/lib/guardrails.mjs`](scripts/lib/guardrails.mjs): deterministic stall/deadlock/orphan recovery (`120s / 240s / 480s`, `max_nudges_per_episode: 2`, HITL-safe, PID death requeue preserving worktrees), continuous `cache_read_tokens`-inclusive budget circuit breaker (`75%` warn / `100%` pause, `max_cost_usd`, `max_wall_seconds`, `steps_only` fallback), quota/429 detection, role routing, and bounded repair loop (`max_attempts: 2`).
   - [`hooks.json`](hooks.json) at repo root + `scripts/hooks/{pre-tool-lease-guard,post-tool-audit,stop-verify-gate}.mjs` (strict camelCase JSON contract).
   - [`scripts/doctor.mjs`](scripts/doctor.mjs) (plus `swarmz doctor`), [`tests/guardrails.test.mjs`](tests/guardrails.test.mjs), and [`tests/doctor.test.mjs`](tests/doctor.test.mjs).
   - Verification summary: `npm test` **`82/82` pass** (`5056.16 ms`), `node scripts/doctor.mjs` **`7 pass, 1 warn, 0 fail`** (`exit 0`), `swarmz serve --bind 0.0.0.0` **`EXIT=2`**, root `"dependencies": {}` — see [`EVIDENCES.md`](EVIDENCES.md) `EV-005`.

### Exact Next Steps (Phase 4 — [`dev-plan/phase-4-antigravity-plugin.md`](dev-plan/phase-4-antigravity-plugin.md))
1. **Run Phase 4 Wave 1 in parallel (zero file overlap):**
   - **`P4-F01`:** Create root `plugin.json` (strict Antigravity allowlist), `mcp_config.json` (`swarmz_studio`), `rules/AGENTS.md` (plain markdown, no YAML frontmatter), `assets/logo.svg` (`128x128`), verify root `hooks.json` placement (read-only), and add optional Antigravity plugin install notes to already-populated [`README.md`](README.md).
   - **`P4-F02`:** Create `daemon/mcp-bridge.mjs` (thin stdio MCP App server bridge) and configure root [`package.json`](package.json) `optionalDependencies` / `devDependencies` (keeping `"dependencies": {}` empty per `ADR-008`).
   - **`P4-F04`:** Create `scripts/lib/adapters/antigravity-swarm.mjs` (secondary native `swarm` adapter).
   - **`P4-F05`:** Create `scripts/lib/adapters/antigravity-workflow.mjs` (fault-isolated `run_workflow` & subagent adapters).
2. **After Wave 1 exit gate (`P4-F02` tool schemas frozen) — Phase 4 Wave 2 (`P4-F03`):**
   - Update `ui/vite.config.ts`, `ui/package.json` (`build:mcp` via `vite-plugin-singlefile`), add `ui/src/transport/mcp-client.ts`, and wire `ui/src/main.tsx`, `ui/src/lib/theme.ts`, `ui/src/views/SteeringBar.tsx`, and `ui/src/views/InspectorDrawer.tsx` to produce single-file `ui/dist/mcp/app.html` (`< 10 MiB`, zero external URLs).
3. **Phase 4 Wave 3 (`P4-F06` — Verification & Polish):**
   - Enhance [`scripts/doctor.mjs`](scripts/doctor.mjs) (`--check-plugin` / `--check-bundle`), add `tests/mcp-bridge.test.mjs`, `tests/mcp-bundle.test.mjs`, `tests/antigravity-adapters.test.mjs`, extend [`tests/doctor.test.mjs`](tests/doctor.test.mjs), and update `skills/swarmz/references/adapters.md`.
   - Gate command: `node --test tests/*.test.mjs && npm --prefix ui run build && npm --prefix ui run build:mcp && node scripts/doctor.mjs --check-plugin --check-bundle`.

### Blockers & Open Questions
- **Blockers:** None.
- **Open Decisions:** None (`ADR-001`–`ADR-011` are locked).
- **Note:** `doctor.mjs` reports 1 expected warning on a fresh checkout (`swarmz-state-dir: .swarmz/ not yet listed in .git/info/exclude`) until `swarmz init` is run; CLI driver `gemini` is not currently installed on `PATH` (detected: `claude, codex, opencode, tmux`).

---

## `H-002` — Phases 1–2 Complete → Phase 3 Kickoff Readiness

- **Date:** `2026-12-30`
- **Status:** **verified** (completed; superseded by `H-003`)
- **Owner:** Completed by Phase 3 implementation
- **Current Branch:** `main` (base commit: `8703893`; remote: `origin` → `https://github.com/d43m0n1z3r/swarmz.git`)

### Completed & Verified
1. **Phase 1 — Core Skill & 4-CLI Runner (`P1-F01`–`P1-F06`):**
   - Root [`package.json`](package.json): Node `>=20.0.0`, ESM, `"dependencies": {}`, `swarmz` bin and module exports.
   - Progressive-disclosure skill pack: [`skills/swarmz/SKILL.md`](skills/swarmz/SKILL.md) (`78` lines, `< 200`), 5 `skills/swarmz/references/*.md` files, and 2 `skills/swarmz/examples/*.json` fixtures (validated against DAG checker).
   - Core libraries: [`scripts/lib/state-store.mjs`](scripts/lib/state-store.mjs) (writer lock, stale recovery, atomic temp/rename, CAS, `idempotency_key`, `cache_read_tokens`), [`scripts/lib/dag.mjs`](scripts/lib/dag.mjs) (5 topologies, waves, fault domains, dual-gate state machine), [`scripts/lib/leases.mjs`](scripts/lib/leases.mjs), and [`scripts/lib/worktree.mjs`](scripts/lib/worktree.mjs).
   - Runtime adapters: [`scripts/lib/adapters/base.mjs`](scripts/lib/adapters/base.mjs), [`scripts/lib/adapters/cli-worktree.mjs`](scripts/lib/adapters/cli-worktree.mjs), and 4 headless drivers under `scripts/lib/adapters/drivers/` (`claude.mjs`, `codex.mjs`, `gemini.mjs`, `opencode.mjs`).
   - Unified CLI [`scripts/swarmz.mjs`](scripts/swarmz.mjs) and test suites ([`tests/state-store.test.mjs`](tests/state-store.test.mjs), [`tests/dag-and-leases.test.mjs`](tests/dag-and-leases.test.mjs), [`tests/cli-drivers.test.mjs`](tests/cli-drivers.test.mjs)), including 20-process concurrent claim/emit stress test.
2. **Phase 2 — Loopback Read-Only Daemon & 4-View Live Studio (`P2-F01`–`P2-F06`):**
   - [`daemon/server.mjs`](daemon/server.mjs): strict `127.0.0.1` loopback bind, DNS-rebinding `Host` guard, SSE live push with `Last-Event-ID` resume and truncation reset, torn-JSONL tolerance, path traversal / symlink escape blocking, paged `/api/v1/file` and `/api/v1/diff`, narrator endpoint (`<= 64 KiB`), and `405` on mutating HTTP methods.
   - [`ui/`](ui/): React + TypeScript + Vite Studio shell (`sse-client.ts`, `types.ts`, `theme.ts`, `tokens.css`), View 1 (`OverviewStage.tsx` + `narrator-host.ts`), View 2 (`LivingWorkspace.tsx`), View 3 (`KanbanDiffView.tsx` + `InspectorDrawer.tsx`), and View 4 (`GraphView.tsx` + `ReplayControls.tsx` + `gif.ts`).
   - Verified via [`tests/daemon-api.test.mjs`](tests/daemon-api.test.mjs), `npm test` (`47/47` pass, `5039.68 ms`), `npm --prefix ui run typecheck` (`exit 0`), and `npm --prefix ui run build` (`vite v6.4.6`, `dist/web/index.html` `0.86 kB` / `859` bytes) — see [`EVIDENCES.md`](EVIDENCES.md) `EV-004`.

### Exact Next Steps (Phase 3 — [`dev-plan/phase-3-steering-and-guardrails.md`](dev-plan/phase-3-steering-and-guardrails.md))
1. **Run Phase 3 Wave 1 in parallel (zero file overlap):**
   - **`P3-F01`:** Create `daemon/auth.mjs` and harden [`daemon/server.mjs`](daemon/server.mjs) with 256-bit Bearer token auth, `Host`/`Origin` CSRF checks, idempotent CAS `POST /api/v1/control`, `GET|PUT /api/v1/ui-state`, and read-only `/ws` log tailer; extend [`tests/daemon-api.test.mjs`](tests/daemon-api.test.mjs).
   - **`P3-F04`:** Create `scripts/lib/guardrails.mjs` (deterministic stall, deadlock, and orphan recovery monitor).
   - **`P3-F06`:** Add `hooks.json`, `scripts/hooks/*.mjs`, `scripts/doctor.mjs`, wire `doctor` in [`scripts/swarmz.mjs`](scripts/swarmz.mjs), and create `tests/doctor.test.mjs`.
2. **After Wave 1 exit gate — Run Phase 3 Wave 2 in parallel (zero file overlap):**
   - **`P3-F02`:** Add opt-in `--remote-readonly` LAN viewer mode with Bearer auth and router-level `403` write blocking (`ADR-010`) in `daemon/server.mjs`, `scripts/swarmz.mjs` (`serve` flags), and `tests/daemon-api.test.mjs`.
   - **`P3-F05`:** Extend `scripts/lib/guardrails.mjs` with continuous `cache_read_tokens`-inclusive budget circuit breaker (`75%`/`100%`), role routing, and bounded repair loop; add `tests/guardrails.test.mjs`.
3. **Phase 3 Wave 3 (`P3-F03`):** Add `ui/src/views/SteeringBar.tsx`, wire Replay Safety Lock, `"Open in tmux"` escape hatch, and read-only remote gating into `InspectorDrawer.tsx`, `sse-client.ts`, and `main.tsx`.
4. **Phase 3 Wave 4 (Verification Gate):** Run `node --test tests/guardrails.test.mjs tests/daemon-api.test.mjs tests/doctor.test.mjs && npm --prefix ui run build && node scripts/doctor.mjs` (plus full `npm test`), then run `bookkeeping`.

### Blockers & Open Questions
- **Blockers:** None.
- **Open Decisions:** None (`ADR-001`–`ADR-011` are locked).

---

## `H-001` — Pre-Phase-1 Kickoff Readiness

- **Date:** `2026-12-30`
- **Status:** **verified** (completed; superseded by `H-002`)
- **Owner:** Completed by Phase 1 & Phase 2 implementation
- **Current Branch:** `main` (remote: `origin` → `https://github.com/d43m0n1z3r/swarmz.git`)

### Completed & Verified
1. **Research & Strategy (`docs/01`–`03`):** Verified 20 OSS swarm projects, audited Antigravity's `swarm_board` sidecar, mapped 12 gaps and 10 failure modes, and defined the Combine / Adapt / Reject strategy matrix.
2. **Architecture, Roadmap & ADRs (`docs/04`–`06`, `docs/README.md`):** Locked `ADR-001`–`ADR-011` including CLI-first 4-CLI headless runner, unified 4-view Swarmz Live Studio, `--remote-readonly` `403` write-block invariant, and Full Daemon Arcade Cabinet + Linux Ops Arcade Bunker visual identity.
3. **24-Feature Development Plan (`dev-plan/README.md`, `phase-1..4*.md`):** All 24 features (`P1-F01`–`P4-F06`) authored using the 5-part implementation template and cross-phase audited by `plan-verifier`.
4. **Visual Assets & Root README:** Created custom pixel-daemon SVG banner (`assets/banner.svg`), UI/UX mockup (`dev-plan/assets/swarmz-studio-ui-mockup.png`), and aesthetic root `README.md`.
5. **Governance & Second Brain:** Configured `AGENTS.md` (`bookkeeping`, `commit` / `commit <all | by batch>` with no `Co-authored:` tail, `push`, `release`), `.graphifyignore`, `scripts/render-second-brain.mjs`, `graphify-out/` (custom Pixel-Cyber-Harness `graph.html`), and core trackers (`STATE.md`, `HANDOFFS.md`, `CHANGELOG.md`, `EVIDENCES.md`).

### Exact Next Steps
1. **Start Phase 1 Wave A — `P1-F01`** (follow [`dev-plan/phase-1-core-and-cli-runner.md`](dev-plan/phase-1-core-and-cli-runner.md)):
   - Create root `package.json` (Node `>=20`, ESM, `"dependencies": {}`, `node --test`).
   - Create `skills/swarmz/SKILL.md` (<200 lines, 4-point admission gate, 5-topology selector).
   - Create the 5 lazy `skills/swarmz/references/*.md` files and 2 `skills/swarmz/examples/*.json` fixtures.
2. **After `P1-F01` exit gate — Run Phase 1 Wave B in parallel (zero file overlap):**
   - `P1-F02`: `scripts/lib/state-store.mjs`
   - `P1-F03`: `scripts/lib/dag.mjs`
   - `P1-F04`: `scripts/lib/leases.mjs` + `scripts/lib/worktree.mjs`
3. **Wave C (`P1-F05`) & Wave D (`P1-F06`):** Build the 4-CLI headless runner (`claude`, `codex`, `gemini`, `opencode`), unified `scripts/swarmz.mjs` CLI, and automated unit + 20-process concurrency stress tests.
4. **After meaningful code/doc changes:** Run `bookkeeping` (update trackers + manual `graphify` refresh + `node scripts/render-second-brain.mjs`).

### Blockers & Open Questions
- **Blockers:** None.
- **Open Decisions:** None (`ADR-001`–`ADR-011` are locked).
