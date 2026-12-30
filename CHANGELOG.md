# CHANGELOG.md

All notable changes to **`swarmz`** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.3.0] - 2026-12-30

### Added
- **Hand-Crafted `440 × 256` Modular Pixel-Art Linux Ops Arcade Bunker (`ui/src/views/bunker/`):**
  - `bunker-iso.ts` & `bunker-room.ts`: isometric projection (`LOGICAL_W = 440`, `LOGICAL_H = 256`), `1px` `#0a0e1a` outlines, paneled back walls with coping rim, `12 × 12` beveled checkered floor tiles, 20 axis-aligned glowing cyan/magenta fiber conduits with safe-modulo animated pulses, and 6 glowing 3D cyan floor junction cubes.
  - `bunker-props.ts`: 3 tall left + 5 tall right server racks with blade bays, vents, and twinkling green/cyan/amber/red LED matrices, plus 3 retro arcade cabinets (teal, magenta, purple) with animated pixel CRTs, marquees, joysticks, coin doors, and side decals.
  - `bunker-furniture.ts`: depth-layered (`back`/`front`) **Coding Desk** (widescreen code monitor, keyboard, mouse, spiral notebook, swivel chair), **Test Bench** (chunky CRT, green PCB, red/amber logic modules, swivel chair), **Verifier Table** (tilted checklist sheet with green checkmarks, 3 upright colored binders, verification pad), **Waiting Lounge** (tufted purple 2-seater sofa, matching 1-seater armchair, low coffee table with glowing cyan note), and station labels.
  - `bunker-sprites.ts`: cached `24 × 26` pixel-art horned daemons in 4 mockup palettes (`purple`, `cyan`, `magenta`, `amber`) with 3-tone shading and `1px` outlines across `typing_back`, `verifying_back`, `couch_front` (with blink), and 4-frame `walk` poses, plus rounded speech bubbles and name badges.

### Changed
- Rebuilt `ui/src/views/LivingWorkspace.tsx` to compose the `440 × 256` logical pixel-art buffer in strict painter's order (walls/floor → racks/cabinets → depth-sorted workstations & seated/walking daemons → particles → native-DPI crisp station labels, selected/hovered badges, and speech bubbles), blitted with `imageSmoothingEnabled = false` and `imageRendering: 'pixelated'`.
- Bumped all version references to `0.3.0` (`package.json`, `ui/package.json`, `plugin.json`, `scripts/swarmz.mjs`, `daemon/mcp-bridge.mjs`, `ui/src/transport/mcp-client.ts`).

### Fixed
- Eliminated vertical letterbox seam in dark and light modes by matching `bunker-room.ts` elliptical background fade edges to `theme.bgOuter` (`leftMaxDelta=0`, `rightMaxDelta=0`).
- Prevented name badge and station label collisions by rendering badges/bubbles only for the selected or hovered daemon and lifting them above overlapping station labels.
- Fixed double `#` prefix in speech bubbles when summary text already starts with `#`.
- Added top-level `driver` fallback alongside `handle.driver` when selecting daemon sprite palettes.

## [0.2.0] - 2026-12-30

### Added
- **Left `FleetRail` & Bottom `TaskDagStrip` Views:**
  - `ui/src/views/FleetRail.tsx`: persistent left `FLEET (N)` column with color-coded driver pills (`claude`, `codex`, `gemini`, `opencode`), live status squares, shimmering activity labels, and `wt/<leaf>` / `read-only` / lease tags.
  - `ui/src/views/TaskDagStrip.tsx`: `TASK DAG & REPLAY` panel docked beneath the Bunker with wave-grouped node cards, dynamic DOM-measured SVG Bezier connectors between `depends_on` edges, 12-segment neon-green replay scrubber, play/pause playback, `LIVE (#seq)` toggle, speed cycle (`0.5×`–`4×`), and real `EXPORT GIF`.

### Changed
- **Mockup-Matched 3-Column Daemon Arcade Cabinet Redesign:**
  - Single-row cabinet header in `ui/src/main.tsx` (`SWARMZ`, live run title, pulsing `LIVE` badge, keycap tabs `[1]`–`[4]`, summary pill, gradient budget meter, `[CRT]`/`[HOST]`/`[STL]` theme cycle button).
  - Viewport-locked 3-column desktop grid in `ui/src/styles/tokens.css` (`224px` Fleet · center workspace · `365px` neon Inspector) keeping both Replay and Steering controls visible above the fold at `1280×800` and `1440×900`, with internal scrolling inside Fleet, Kanban columns, and Inspector `Log`.
  - Upgraded `ui/src/views/LivingWorkspace.tsx` to 8 tall isometric server racks (4 left + 4 right), 3 animated arcade cabinets, glowing 3D cyan floor junction nodes, and clean selected-only speech bubbles with leader line.
  - Upgraded `ui/src/views/InspectorDrawer.tsx` with cyan-to-magenta gradient glowing border, auto-selected priority task/agent, real provenance badges, auto-fetched inline diff preview, and docked bottom steering footer (`Steer next turn...`, `Pause`/`Resume`, `Open in tmux`, `Approve Merge`, `▾` popover).
  - Set default active view to `'workspace'` (`2 OPS BUNKER`) in `ui/src/transport/sse-client.ts` and `ui/src/transport/mcp-client.ts`.
  - Bumped all version references to `0.2.0` (`package.json`, `ui/package.json`, `plugin.json`, `scripts/swarmz.mjs`, `daemon/mcp-bridge.mjs`, `ui/src/transport/mcp-client.ts`).

### Fixed
- **Live Browser QA Audit Fixes (verified against `~/Projects/v1/client-portfolio`):**
  - Fixed negative modulo `TypeError` freezing Bunker `<canvas>` animation (`LivingWorkspace.tsx`).
  - Fixed infinite `MutationObserver` microtask loop freezing the tab when cycling `[CRT]` → `[HOST]` (`ui/src/lib/theme.ts`).
  - Fixed `4 GRAPH` Replay `Play` at `4×` (`Even`) resetting timer / freezing tab, auto-stopped playback on `Return to Live`, removed heavy `shadowBlur` and SVG `<line>` glow filter (`GraphView.tsx`).
  - Fixed React `#310` hook-order crash in `InspectorDrawer.tsx` by moving `latestVerifyEvent` and `verifyOutOfLease` `useMemo` hooks above the early `if (!target)` return.
  - Fixed `4 GRAPH → DAG Waves` near-black card text contrast (`GraphView.tsx`, `tokens.css`), `Hive Honeycomb` and `Mentions SVG` agent name truncation, and header wrapping.
  - Removed worktree-only gate in `InspectorDrawer.tsx` so `Checks` displays `verify.log`, `out_of_lease`, `Log:` path, and `repair` status in `lease` mode; formatted `Log` JSON with `JSON.stringify(..., null, 2)`; replaced `seq-<N>` header with `Event #<seq>`; showed copied command in `Open in tmux` notice; removed duplicate `Return to Live` button.
  - Fixed `3 KANBAN & DIFFS` `5537px` inflated height, added explicit amber `repair` badge and border, and wired `Preview Diff` to also select the task in the Inspector (`KanbanDiffView.tsx`).
  - Flagged `repair` tasks as tier 2 urgent (`3 urgent`) and hid duplicate desktop Fleet grid in `OverviewStage.tsx`.
  - Added `events.length` fallback for header `steps` count in `computeBudgetSummary` (`sse-client.ts`).
  - Fixed `×` close button to collapse the empty 365px Inspector column and `Escape` shortcut to dismiss auto-selected Inspector targets (`main.tsx`, `tokens.css`).

## [0.1.0] - 2026-12-30

### Added
- **Phase 4 — Antigravity Plugin Bundle, MCP App Bridge, Single-File Studio & Native Adapters (`P4-F01`–`P4-F06`):**
  - Root Antigravity plugin bundle: `plugin.json` (allowlisted metadata + 3 `suggestedPrompts`), `mcp_config.json` (`swarmz_studio`), `rules/AGENTS.md` (plain markdown), `assets/logo.svg` (`128x128`), and optional install instructions in `README.md`.
  - `daemon/mcp-bridge.mjs` stdio MCP App server (`McpServer`, `StdioServerTransport`, `ui://swarmz/app.html`, `open_swarmz` with `aux_pane` `hideFloatingComposer: true` and `global` entrypoints, plus 5 app-visibility tools) with `@modelcontextprotocol/sdk`, `@modelcontextprotocol/ext-apps`, and `zod` isolated in root `optionalDependencies` (`"dependencies": {}` preserved per `ADR-008`).
  - Dual Vite build in `ui/vite.config.ts` (`dist/web/` + self-contained single-file `dist/mcp/app.html` `< 10 MiB` via `vite-plugin-singlefile`), `ui/src/transport/mcp-client.ts` (zero `localStorage`, handlers registered before `app.connect()`), `applyMcpHostTokens()` in `ui/src/lib/theme.ts`, and capability-gated UI slots in `SteeringBar.tsx`, `InspectorDrawer.tsx`, and `main.tsx`.
  - Secondary native adapters `scripts/lib/adapters/antigravity-swarm.mjs` and `scripts/lib/adapters/antigravity-workflow.mjs`, plus updated `skills/swarmz/references/adapters.md`.
  - Upgraded `scripts/doctor.mjs` with `--check-plugin` and `--check-bundle` checks, and added `tests/mcp-bridge.test.mjs`, `tests/mcp-bundle.test.mjs`, `tests/antigravity-adapters.test.mjs`, and extended `tests/doctor.test.mjs` (`98/98` total passing).
- **Phase 3 — Steering, `--remote-readonly`, Guardrails, Hooks & Doctor (`P3-F01`–`P3-F06`):**
  - `daemon/auth.mjs` and hardened `daemon/server.mjs` with 256-bit `daemon.token` (`0600`), Bearer auth, `Origin`/`Host` CSRF protection, action/size/content-type validation (`413`/`415`), idempotent CAS `POST /api/v1/control` (`409` on stale `expected_revision`), persistent `GET|PUT /api/v1/ui-state`, and read-only `/ws` log tailer (`1008` on inbound frames).
  - Opt-in `--remote-readonly` LAN viewer mode requiring Bearer auth on reads/SSE and returning router-level `403` on all mutating HTTP routes (`ADR-010`), plus CLI guard refusing non-loopback `--bind` without `--remote-readonly` (exit `2`).
  - `ui/src/views/SteeringBar.tsx` and updates to `InspectorDrawer.tsx`, `sse-client.ts`, and `main.tsx` adding trusted steering controls, Replay Safety Lock, `"Open in tmux"` escape hatch, and read-only remote gating.
  - `scripts/lib/guardrails.mjs` implementing deterministic stall/deadlock/orphan recovery (`120s / 240s / 480s`, `max_nudges_per_episode: 2`), continuous `cache_read_tokens`-inclusive budget circuit breaker (`75%`/`100%`, `max_cost_usd`, `max_wall_seconds`, `steps_only` fallback), quota/429 detection, role routing, and bounded repair loop (`max_attempts: 2`).
  - Root `hooks.json` with `scripts/hooks/{pre-tool-lease-guard,post-tool-audit,stop-verify-gate}.mjs`, `scripts/doctor.mjs` (`swarmz doctor`), and test suites `tests/guardrails.test.mjs`, `tests/doctor.test.mjs`, plus expanded `tests/daemon-api.test.mjs` (`82/82` total passing).
- **Phase 1 — Core Skill Pack & 4-CLI Runner (`P1-F01`–`P1-F06`):**
  - Root `package.json` (`swarmz@0.1.0`, Node `>=20.0.0`, ESM, zero runtime `"dependencies": {}`, `swarmz` bin and library exports).
  - Progressive-disclosure skill pack: `skills/swarmz/SKILL.md` (`78` lines), 5 lazy `skills/swarmz/references/*.md` guides (`adapters`, `roles`, `state-contract`, `topologies`, `verification-and-safety`), and 2 validated DAG fixtures (`skills/swarmz/examples/{spec-verifier,supervisor-fanout}.json`).
  - Core ESM libraries: `scripts/lib/state-store.mjs` (writer lock with stale recovery, atomic writes, CAS, `idempotency_key`, `cache_read_tokens` accounting), `scripts/lib/dag.mjs` (5 topologies, wave scheduler, fault-domain isolation, dual-gate state machine), `scripts/lib/leases.mjs`, and `scripts/lib/worktree.mjs`.
  - Cross-harness runner & 4 CLI drivers: `scripts/lib/adapters/{base,cli-worktree}.mjs` and `scripts/lib/adapters/drivers/{claude,codex,gemini,opencode}.mjs` with `tmux` attach metadata and `steps_only` fallback.
  - Unified CLI `scripts/swarmz.mjs` and automated test suites (`tests/state-store.test.mjs`, `tests/dag-and-leases.test.mjs`, `tests/cli-drivers.test.mjs`, including 20-process concurrent stress test).
- **Phase 2 — Loopback Read-Only Daemon & 4-View Live Studio (`P2-F01`–`P2-F06`):**
  - `daemon/server.mjs` loopback (`127.0.0.1`) HTTP/SSE daemon with DNS-rebinding `Host` guard, `Last-Event-ID` resume, truncation reset, malformed-JSONL resilience, traversal/symlink-escape protection, paged `/api/v1/file` and `/api/v1/diff`, narrator asset routes (`<= 64 KiB`), and `405` on mutating methods.
  - `ui/` React + TypeScript + Vite 4-view Swarmz Live Studio (`OverviewStage.tsx` + `narrator-host.ts`, `LivingWorkspace.tsx`, `KanbanDiffView.tsx` + `InspectorDrawer.tsx`, `GraphView.tsx` + `ReplayControls.tsx` + `gif.ts`), SSE transport (`ui/src/transport/sse-client.ts`), and theme/token engine (`ui/src/lib/theme.ts`, `ui/src/styles/tokens.css`).
  - `tests/daemon-api.test.mjs` covering loopback bind, SSE streaming/resume, safety guards, paging, narrator bounds, and `swarmz serve --port 0` shutdown.
- **Research & Strategy Suite (`docs/`):**
  - `docs/01-opensource-swarm-research.md` — Verified survey of 20 OSS swarm skills, orchestrators, and frameworks.
  - `docs/02-interactive-ui-research.md` — Audit of Antigravity `swarm_board` sidecar, OSS multi-agent UIs, Hybrid delivery analysis, and 8 UX principles.
  - `docs/03-gap-analysis-and-strategy.md` — 12-gap matrix, 10-item failure-mode taxonomy, and Combine / Adapt / Reject strategy blueprint.
  - `docs/04-swarmz-architecture.md` (v1.1) — CLI-first architecture, 5 adaptive topologies, `.swarmz/` JSON/JSONL schemas, guardrails, and 4-view Swarmz Live Studio spec.
  - `docs/05-implementation-roadmap.md` (v1.1) — 4-phase vertical-slice build roadmap, verification matrix, and 11-item risk register (`R1`–`R11`).
  - `docs/06-decisions-adr.md` — Locked-in Architecture Decision Records **`ADR-001`–`ADR-011`**.
  - `docs/README.md` — Master documentation index.
- **Phase-by-Feature Development Plan (`dev-plan/`):**
  - `dev-plan/README.md` — 24-feature master registry, cross-phase Mermaid dependency graph, parallel sprint wave playbook, and ADR traceability matrix.
  - `dev-plan/phase-1-core-and-cli-runner.md` (`P1-F01`–`P1-F06`).
  - `dev-plan/phase-2-live-studio-ui.md` (`P2-F01`–`P2-F06`).
  - `dev-plan/phase-3-steering-and-guardrails.md` (`P3-F01`–`P3-F06`).
  - `dev-plan/phase-4-antigravity-plugin.md` (`P4-F01`–`P4-F06`).
- **Visual Identity & Documentation:**
  - `dev-plan/assets/swarmz-studio-ui-mockup.png` — 1344×756 Full Daemon Arcade Cabinet + Linux Ops Arcade Bunker UI/UX mockup (`ADR-011`).
  - `assets/banner.svg` — 1200×280 pixel-daemon hero banner in the `d43m0n1z3r` palette.
  - `README.md` and `.gitignore`.
- **Working Rules & Governance (`AGENTS.md`):**
  - Defined `bookkeeping`, `commit` / `commit <all | by batch>` (with zero `Co-authored:` tail), `push`, and `release`.
  - Documented manual `graphify-out/` second-brain rules and status vocabulary.
- **Project Second Brain (`graphify-out/`):**
  - `.graphifyignore` and `scripts/render-second-brain.mjs` (zero-dependency offline Pixel-Cyber-Harness HTML generator).
  - Generated `graphify-out/graph.json`, `graphify-out/GRAPH_REPORT.md`, `graphify-out/graph.html`, `graphify-out/.graphify_analysis.json`, `graphify-out/.graphify_labels.json`, and `graphify-out/manifest.json`.
- **Project Trackers:**
  - `STATE.md`, `HANDOFFS.md`, `CHANGELOG.md`, and `EVIDENCES.md`.

### Changed
- **Isometric Linux Ops Arcade Bunker & Daemon Arcade Cabinet UI/UX:**
  - Rebuilt `ui/src/views/LivingWorkspace.tsx` as an isometric server bunker with tiled floor, neon edge trim, blinking server racks, retro arcade cabinets, glowing floor conduits with traveling packets, 4 sculpted workstations (`CODING DESK`, `TEST BENCH`, `VERIFIER TABLE`, `WAITING LOUNGE`), smooth walking/patrolling pixel daemons (4-frame stride, typing bob, directional facing, particles, `zZ`, untruncated labels, speech bubbles), and a `224px` desktop Fleet Roster Rail.
  - Upgraded Daemon Arcade cabinet styling across `ui/src/styles/tokens.css`, `ui/src/main.tsx`, `ui/src/views/OverviewStage.tsx`, and `ui/src/views/GraphView.tsx` (glass surfaces, gradient accent hairline, pulsing live dots, gradient budget meter, dark scrollbars, radial glow backdrops, and light/dark/stealth overrides).
  - Updated `README.md`, `STATE.md`, `HANDOFFS.md`, `CHANGELOG.md`, and `EVIDENCES.md` for Phase 4 and real-user polish.
- Updated `README.md` repository map with the **Project Operations & Second Brain** section.
- Updated `.gitignore` to exclude transient `graphify-out/` caches, backups, and machine-local sidecars while tracking core second-brain artifacts.

### Fixed
- **Symlinked plugin root EOF on MCP `initialize`:** Switched `isMain` checks in `daemon/mcp-bridge.mjs` and `scripts/doctor.mjs` to `fs.realpathSync()` so launching via symlinked plugin paths (`~/.gemini/config/plugins/swarmz`) executes `main()` cleanly (+ regression test in `tests/mcp-bridge.test.mjs`).
- **Empty Ops Bunker / Fleet / Hive / Mentions on CLI-driven runs:** Added `upsertAgent()` calls in `cmdClaim`, `cmdArtifact`, and `cmdVerify` in `scripts/swarmz.mjs`, plus `mergeTaskOwnerAgents()` fallback in `ui/src/transport/sse-client.ts`.
- **Ops Bunker canvas glitching/flickering & frozen agents:** Recognized `'working'` as an active status in `LivingWorkspace.tsx` and `OverviewStage.tsx`, moved live props into `stateRef` and clock into persistent `phaseStartRef`, narrowed `rAF` dependencies to `[size.width, size.height, isReplayMode]`, stabilized canvas height/ResizeObserver, removed imperative `canvas.style` fights, deduplicated hover updates, and added `visibilitychange` resume handling.
- **False-positive comment match in `tests/mcp-bundle.test.mjs`:** Stripped JS comments before verifying handler registration order relative to `.connect()`.
