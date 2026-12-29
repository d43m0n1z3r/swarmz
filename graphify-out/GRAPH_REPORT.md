# Graph Report - swarmz  (2026-12-30)

## Corpus Check
- 60 files · ~125,628 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 2 file(s) not represented in the graph (top: (none) 2)

## Summary
- 664 nodes · 1661 edges · 20 communities
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 47 edges (avg confidence: 0.87)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `87038937`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- Phase 1 Core & State
- H-001: Pre-Phase-1 Kickoff Readiness
- swarmz.mjs
- cli-worktree.mjs
- Second Brain Renderer
- dag-and-leases.test.mjs
- types.ts
- `swarmz` Adaptive Topologies
- server.mjs
- main.tsx
- ui/package.json
- package.json
- GraphView.tsx
- narrator-host.ts
- createSseTransport
- LivingWorkspace.tsx
- KanbanDiffView.tsx
- compilerOptions
- gif.ts
- OverviewStage.tsx

## God Nodes (most connected - your core abstractions)
1. `H-001: Pre-Phase-1 Kickoff Readiness` - 31 edges
2. `[Unreleased] Changelog Entries` - 25 edges
3. `README.md Project Overview` - 22 edges
4. `04 swarmz System Architecture` - 21 edges
5. `createStudioServer()` - 20 edges
6. `P1-F02: Single-Writer .swarmz/ State Store` - 19 edges
7. `createSseTransport()` - 18 edges
8. `05 Implementation Roadmap` - 18 edges
9. `mutateState()` - 17 edges
10. `CliError` - 17 edges

## Surprising Connections (you probably didn't know these)
- `4. Task State Machine (13 States)` --references--> `propagateFaultDomain()`  [INFERRED]
  skills/swarmz/references/state-contract.md → scripts/lib/dag.mjs
- `3. `peer-blackboard`` --references--> `auditDiffAgainstLeases()`  [INFERRED]
  skills/swarmz/references/topologies.md → scripts/lib/leases.mjs
- `4. Human Merge Gate & Worktree Preservation` --references--> `archiveRun()`  [INFERRED]
  skills/swarmz/references/verification-and-safety.md → scripts/lib/state-store.mjs
- `4. Human Merge Gate & Worktree Preservation` --references--> `removeWorktree()`  [INFERRED]
  skills/swarmz/references/verification-and-safety.md → scripts/lib/worktree.mjs
- `Swarmz Studio UI Mockup (Daemon Arcade CRT Cockpit)` --visualizes_decision--> `ADR-011: Full Daemon Arcade Cabinet & Linux Ops Arcade Bunker`  [INFERRED]
  dev-plan/assets/swarmz-studio-ui-mockup.png → docs/06-decisions-adr.md

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Phase 1 Core & CLI Pipeline** — dev_plan_phase_1_core_and_cli_runner_p1_f01, dev_plan_phase_1_core_and_cli_runner_p1_f02, dev_plan_phase_1_core_and_cli_runner_p1_f03, dev_plan_phase_1_core_and_cli_runner_p1_f04, dev_plan_phase_1_core_and_cli_runner_p1_f05, dev_plan_phase_1_core_and_cli_runner_p1_f06 [EXTRACTED 1.00]
- **Swarmz Live Studio 4 Views** — dev_plan_phase_2_live_studio_ui_p2_f02, dev_plan_phase_2_live_studio_ui_p2_f03, dev_plan_phase_2_live_studio_ui_p2_f04, dev_plan_phase_2_live_studio_ui_p2_f05, dev_plan_phase_2_live_studio_ui_p2_f06 [EXTRACTED 1.00]
- **Phase 3 Security & Guardrails** — dev_plan_phase_3_steering_and_guardrails_p3_f01, dev_plan_phase_3_steering_and_guardrails_p3_f02, dev_plan_phase_3_steering_and_guardrails_p3_f03, dev_plan_phase_3_steering_and_guardrails_p3_f04, dev_plan_phase_3_steering_and_guardrails_p3_f05, dev_plan_phase_3_steering_and_guardrails_p3_f06 [EXTRACTED 1.00]
- **5 Adaptive Topologies Compiled to One DAG** — docs_04_swarmz_architecture_topo_supervisor_fanout, docs_04_swarmz_architecture_topo_pipeline, docs_04_swarmz_architecture_topo_peer_blackboard, docs_04_swarmz_architecture_topo_spec_verifier, docs_04_swarmz_architecture_topo_claim_pool, docs_04_swarmz_architecture_tasks_json [EXTRACTED 1.00]
- **4-CLI Driver Headless Runner Architecture** — docs_04_swarmz_architecture_cli_worktree_adapter, docs_04_swarmz_architecture_driver_claude, docs_04_swarmz_architecture_driver_codex, docs_04_swarmz_architecture_driver_gemini, docs_04_swarmz_architecture_driver_opencode [EXTRACTED 1.00]
- **Single-Writer .swarmz/ On-Disk State Contract** — docs_04_swarmz_architecture_swarmz_state_contract, docs_04_swarmz_architecture_manifest_json, docs_04_swarmz_architecture_tasks_json, docs_04_swarmz_architecture_events_jsonl, docs_04_swarmz_architecture_control_jsonl, docs_04_swarmz_architecture_agents_json [EXTRACTED 1.00]
- **Project Operations, Trackers & Second Brain Suite** — state_doc, handoffs_doc, changelog_doc, evidences_doc, agents_bookkeeping, agents_second_brain, scripts_render_second_brain [EXTRACTED 1.00]

## Communities (20 total, 0 thin omitted)

### Community 0 - "Phase 1 Core & State"
Cohesion: 0.16
Nodes (33): P1-F01: Repo Scaffold & SKILL.md Pack, P1-F02: Single-Writer .swarmz/ State Store, P1-F03: DAG Planner, Wave Scheduler & Fault-Domain Isolation, P1-F04: File-Lease Engine & Isolated Git Worktree Manager, P1-F05: CLI Runner & 4 Heterogeneous CLI Drivers, P1-F06: Unified swarmz CLI & Phase 1 Test Suite, .swarmz/ Single-Writer State Protocol, 13-State Task State Machine & Dual Verification Gate (+25 more)

### Community 1 - "H-001: Pre-Phase-1 Kickoff Readiness"
Cohesion: 0.06
Nodes (85): bookkeeping Command, commit / commit by batch Command, AGENTS.md Working Rules, release Command, graphify-out/ Manual-Mode Second Brain, README & .gitignore Updates, [Unreleased] Changelog Entries, Swarmz Studio UI Mockup (Daemon Arcade CRT Cockpit) (+77 more)

### Community 2 - "swarmz.mjs"
Cohesion: 0.07
Nodes (75): buildWorkerPrompt(), getReadyTasks(), appendControl(), appendEvent(), appendEventUnlocked(), archiveRun(), assertSafeId(), atomicWriteJson() (+67 more)

### Community 3 - "cli-worktree.mjs"
Cohesion: 0.07
Nodes (42): NARRATOR_MAX_BYTES, createNormalizedEvent(), detectQuotaError(), normalizeUsage(), toNonNegativeInt(), toOptionalCost(), validateDriver(), binaryExists() (+34 more)

### Community 4 - "Second Brain Renderer"
Cohesion: 0.27
Nodes (9): buildHtml(), __dirname, escapeJsonForScript(), __filename, main(), normalizeGraphData(), parseArgs(), readJsonOptional() (+1 more)

### Community 5 - "dag-and-leases.test.mjs"
Cohesion: 0.09
Nodes (37): ALLOWED_TRANSITIONS, assertTransition(), cloneTask(), compileTopology(), computeWaves(), DagCycleError, findCyclePath(), dfs() (+29 more)

### Community 6 - "types.ts"
Cohesion: 0.08
Nodes (31): Agent, AgentActivity, AgentHandle, AgentUsage, BudgetPolicy, ConnectionState, DiffPage, DirtyCounts (+23 more)

### Community 7 - "`swarmz` Adaptive Topologies"
Cohesion: 0.05
Nodes (34): 1. Primary Adapter: `portable-cli-worktree`, 2. Secondary Integration Layer (Phase 4 — Antigravity Plugin), Heterogeneous Role Routing, Optional `tmux` Attach Escape Hatch, `swarmz` Runtime Adapters & CLI Drivers, 1. Role Summary & Recommended Tiers, 2. Worker Brief Template, 3. Independent Verifier Brief Template (+26 more)

### Community 8 - "server.mjs"
Cohesion: 0.09
Nodes (34): createEventTailer(), getSeqWindow(), resetInternal(), syncFromDisk(), createStudioServer(), attachSwarmzWatcher(), broadcast(), buildSnapshot() (+26 more)

### Community 9 - "main.tsx"
Cohesion: 0.11
Nodes (23): applyHostTokenAliases(), channelToLinear(), getThemeMode(), hslToRgb(), observeHostTokens(), onMediaChange(), parseColorLuminance(), relativeLuminance() (+15 more)

### Community 10 - "ui/package.json"
Cohesion: 0.10
Nodes (25): react, react-dom, @types/react, @types/react-dom, typescript, vite, @vitejs/plugin-react, dependencies (+17 more)

### Community 11 - "package.json"
Cohesion: 0.09
Nodes (22): bin, swarmz, dependencies, description, engines, node, exports, ./adapters/base (+14 more)

### Community 12 - "GraphView.tsx"
Cohesion: 0.15
Nodes (18): triggerGifDownload(), FrameCaptureHandle, SwarmEvent, AXIAL_DIRS, computeAxialSpiralCoords(), computeMentionEdges(), drawHiveFrame(), GraphMode (+10 more)

### Community 13 - "narrator-host.ts"
Cohesion: 0.16
Nodes (17): buildSandboxedSrcdoc(), clampString(), isNarratorInboundAllowed(), NARRATOR_CSP, NARRATOR_MAX_BYTES, NarratorFrameHost(), NarratorFrameHostProps, NarratorGateState (+9 more)

### Community 14 - "createSseTransport"
Cohesion: 0.20
Nodes (9): createSseTransport(), connectStream(), emit(), ensureSeqLoaded(), fetchOlderEvents(), loadSnapshot(), scheduleReconnect(), update() (+1 more)

### Community 15 - "LivingWorkspace.tsx"
Cohesion: 0.21
Nodes (11): StudioViewProps, AgentSpriteState, drawBunkerRoom(), getDaemonSprite(), getStationZones(), LivingWorkspace(), renderLivingWorkspaceFrame(), resolveStationForAgent() (+3 more)

### Community 16 - "KanbanDiffView.tsx"
Cohesion: 0.21
Nodes (13): TaskStatus, InspectorDrawer(), classifyTaskColumn(), COLUMNS, KanbanColumnId, KanbanDiffView(), loadDiff(), renderCard() (+5 more)

### Community 17 - "compilerOptions"
Cohesion: 0.14
Nodes (13): compilerOptions, isolatedModules, jsx, lib, module, moduleResolution, noEmit, noUncheckedIndexedAccess (+5 more)

### Community 18 - "gif.ts"
Cohesion: 0.26
Nodes (9): buildMedianCutPalette(), buildPalette(), encodeGif89a(), GifEncodeOptions, GifFrame, lzwEncode(), nearestColorIndex(), writeSubBlocks() (+1 more)

### Community 19 - "OverviewStage.tsx"
Cohesion: 0.43
Nodes (7): getShimmerDelayStyle(), AttentionItem, computeAttentionQueue(), computeProvenanceBadges(), OverviewStage(), renderAgentCard(), statusDotClass()

## Knowledge Gaps
- **14 isolated node(s):** `.swarmz/ Single-Writer State Protocol`, `13-State Task State Machine & Dual Verification Gate`, `CamelCase Protojson Hook Contract`, `12-Gap Analysis Matrix`, `Combine / Adapt / Reject Strategy Matrix` (+9 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 197 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `H-001: Pre-Phase-1 Kickoff Readiness` connect `H-001: Pre-Phase-1 Kickoff Readiness` to `Phase 1 Core & State`, `Second Brain Renderer`?**
  _High betweenness centrality (0.086) - this node is a cross-community bridge._
- **Are the 2 inferred relationships involving `createStudioServer()` (e.g. with `broadcast()` and `buildSnapshot()`) actually correct?**
  _`createStudioServer()` has 2 INFERRED edges - model-reasoned connections that need verification._
- **What connects `.swarmz/ Single-Writer State Protocol`, `13-State Task State Machine & Dual Verification Gate`, `CamelCase Protojson Hook Contract` to the rest of the system?**
  _14 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `H-001: Pre-Phase-1 Kickoff Readiness` be split into smaller, more focused modules?**
  _Cohesion score 0.06347962382445141 - nodes in this community are weakly interconnected._
- **Why does `[Unreleased] Changelog Entries` connect `H-001: Pre-Phase-1 Kickoff Readiness` to `Phase 1 Core & State`, `Second Brain Renderer`?**
  _High betweenness centrality (0.049) - this node is a cross-community bridge._
- **Should `swarmz.mjs` be split into smaller, more focused modules?**
  _Cohesion score 0.06762897620956963 - nodes in this community are weakly interconnected._
- **Why does `auditDiffAgainstLeases()` connect `dag-and-leases.test.mjs` to `swarmz.mjs`, `cli-worktree.mjs`, ``swarmz` Adaptive Topologies`, `server.mjs`?**
  _High betweenness centrality (0.032) - this node is a cross-community bridge._