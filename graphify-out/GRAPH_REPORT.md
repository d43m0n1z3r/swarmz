# Graph Report - swarmz  (2026-12-30)

## Corpus Check
- 87 files · ~178,383 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 2 file(s) not represented in the graph (top: (none) 2)

## Summary
- 1026 nodes · 2535 edges · 38 communities (37 shown, 1 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 55 edges (avg confidence: 0.87)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `d93f20f5`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- doctor.mjs
- H-001: Pre-Phase-1 Kickoff Readiness
- dag-and-leases.test.mjs
- cli-worktree.mjs
- mcp-bridge.mjs
- bunker-sprites.ts
- bunker-props.ts
- `swarmz` Adaptive Topologies
- server.mjs
- main.tsx
- ui/package.json
- package.json
- GraphView.tsx
- narrator-host.ts
- createSseTransport
- state-store.mjs
- KanbanDiffView.tsx
- compilerOptions
- LivingWorkspace.tsx
- OverviewStage.tsx
- guardrails.mjs
- InspectorDrawer.tsx
- bunker-room.ts
- types.ts
- daemon-api.test.mjs
- antigravity-adapters.test.mjs
- bunker-furniture.ts
- ref_node_fs
- createMcpClient
- mcp-bridge.test.mjs
- GraphView.tsx
- antigravity-workflow.mjs
- auth.mjs
- render-second-brain.mjs
- createEventTailer
- appendEvent
- createBunkerContext
- AGENTS.md

## God Nodes (most connected - your core abstractions)
1. `createStudioServer()` - 35 edges
2. `H-001: Pre-Phase-1 Kickoff Readiness` - 31 edges
3. `createSseTransport()` - 27 edges
4. `[Unreleased] Changelog Entries` - 25 edges
5. `StudioApp()` - 23 edges
6. `readSnapshot()` - 22 edges
7. `README.md Project Overview` - 22 edges
8. `04 swarmz System Architecture` - 21 edges
9. `composeBunkerFrame()` - 19 edges
10. `P1-F02: Single-Writer .swarmz/ State Store` - 19 edges

## Surprising Connections (you probably didn't know these)
- `Built-In CLI Drivers (`scripts/lib/adapters/drivers/`)` --references--> `normalizeUsage()`  [INFERRED]
  skills/swarmz/references/adapters.md → scripts/lib/adapters/base.mjs
- `4. Task State Machine (13 States)` --references--> `propagateFaultDomain()`  [INFERRED]
  skills/swarmz/references/state-contract.md → scripts/lib/dag.mjs
- `3. `peer-blackboard`` --references--> `auditDiffAgainstLeases()`  [INFERRED]
  skills/swarmz/references/topologies.md → scripts/lib/leases.mjs
- `2. Secondary Integration Layer (Phase 4 — Antigravity Plugin)` --references--> `checkTaskLeaseClaim()`  [INFERRED]
  skills/swarmz/references/adapters.md → scripts/lib/leases.mjs
- `4. Human Merge Gate & Worktree Preservation` --references--> `archiveRun()`  [INFERRED]
  skills/swarmz/references/verification-and-safety.md → scripts/lib/state-store.mjs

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

## Communities (38 total, 1 thin omitted)

### Community 0 - "doctor.mjs"
Cohesion: 0.21
Nodes (8): ALLOWED_PLUGIN_KEYS, cliMain(), execFile, hasSnakeCaseKey(), runDoctor(), runHookFixture(), whichExists(), REPO_ROOT

### Community 1 - "H-001: Pre-Phase-1 Kickoff Readiness"
Cohesion: 0.05
Nodes (118): bookkeeping Command, commit / commit by batch Command, AGENTS.md Working Rules, release Command, graphify-out/ Manual-Mode Second Brain, README & .gitignore Updates, [Unreleased] Changelog Entries, Swarmz Studio UI Mockup (Daemon Arcade CRT Cockpit) (+110 more)

### Community 2 - "dag-and-leases.test.mjs"
Cohesion: 0.06
Nodes (87): allow(), deny(), extractTargetPath(), isProtectedSwarmzFile(), main(), PROTECTED_STATE_FILES, readStdin(), toRepoRelative() (+79 more)

### Community 3 - "cli-worktree.mjs"
Cohesion: 0.12
Nodes (22): detectQuotaError(), normalizeUsage(), toNonNegativeInt(), toOptionalCost(), validateDriver(), binaryExists(), createCliWorktreeAdapter(), DRIVER_REGISTRY (+14 more)

### Community 4 - "mcp-bridge.mjs"
Cohesion: 0.11
Nodes (27): buildSafeSnapshot(), createSwarmzMcpServer(), __dirname, discoverLoopbackDaemon(), enforcePayloadBudget(), main(), MAX_DIFF_CHUNK_BYTES, MAX_UI_HTML_BYTES (+19 more)

### Community 5 - "bunker-sprites.ts"
Cohesion: 0.08
Nodes (29): clampBubbleText(), COUCH_FRONT_0, COUCH_FRONT_1, COUCH_FRONT_2, DAEMON_PALETTES, DaemonPalette, DaemonPaletteColors, drawNameBadge() (+21 more)

### Community 6 - "bunker-props.ts"
Cohesion: 0.14
Nodes (24): IsoPoint, ARCADE_SPECS_DARK, ARCADE_SPECS_LIGHT, ArcadeCabinetSpec, DARK_PROPS, drawArcadeCabinet(), drawBunkerWallProps(), drawCabinetScreenGame() (+16 more)

### Community 7 - "`swarmz` Adaptive Topologies"
Cohesion: 0.05
Nodes (36): 1. Primary Adapter: `portable-cli-worktree`, 2. Secondary Integration Layer (Phase 4 — Antigravity Plugin), Built-In CLI Drivers (`scripts/lib/adapters/drivers/`), Heterogeneous Role Routing, MCP App Studio Entrypoints (`daemon/mcp-bridge.mjs`), Optional `tmux` Attach Escape Hatch, `swarmz` Runtime Adapters & CLI Drivers, 1. Role Summary & Recommended Tiers (+28 more)

### Community 8 - "server.mjs"
Cohesion: 0.07
Nodes (46): buildAllowedSets(), createStudioServer(), attachSwarmzWatcher(), broadcast(), broadcastWsLog(), buildSnapshot(), getCapabilities(), handleApiControl() (+38 more)

### Community 9 - "main.tsx"
Cohesion: 0.08
Nodes (33): applyHostTokenAliases(), channelToLinear(), getThemeMode(), hslToRgb(), observeHostTokens(), onMediaChange(), parseColorLuminance(), relativeLuminance() (+25 more)

### Community 10 - "ui/package.json"
Cohesion: 0.08
Nodes (30): react-dom, @types/react, @types/react-dom, typescript, vite, vite-plugin-singlefile, @vitejs/plugin-react, dependencies (+22 more)

### Community 11 - "package.json"
Cohesion: 0.07
Nodes (31): bin, swarmz, description, engines, node, exports, ./adapters/base, ./adapters/cli-worktree (+23 more)

### Community 12 - "GraphView.tsx"
Cohesion: 0.16
Nodes (16): buildMedianCutPalette(), buildPalette(), encodeGif89a(), GifEncodeOptions, lzwEncode(), nearestColorIndex(), triggerGifDownload(), writeSubBlocks() (+8 more)

### Community 13 - "narrator-host.ts"
Cohesion: 0.16
Nodes (17): buildSandboxedSrcdoc(), clampString(), isNarratorInboundAllowed(), NARRATOR_CSP, NARRATOR_MAX_BYTES, NarratorFrameHost(), NarratorFrameHostProps, NarratorGateState (+9 more)

### Community 14 - "createSseTransport"
Cohesion: 0.16
Nodes (13): captureTokenFromHash(), createSseTransport(), authHeaders(), connectFetchStream(), connectStream(), emit(), ensureSeqLoaded(), fetchOlderEvents() (+5 more)

### Community 15 - "state-store.mjs"
Cohesion: 0.11
Nodes (36): appendControl(), appendEventUnlocked(), archiveRun(), assertSafeId(), atomicWriteJson(), createDefaultPolicy(), DEFAULT_LOCK_RETRY_MS, DEFAULT_LOCK_TIMEOUT_MS (+28 more)

### Community 16 - "KanbanDiffView.tsx"
Cohesion: 0.21
Nodes (13): StudioViewProps, TaskStatus, classifyTaskColumn(), COLUMNS, KanbanColumnId, KanbanDiffView(), loadDiff(), renderCard() (+5 more)

### Community 17 - "compilerOptions"
Cohesion: 0.14
Nodes (13): compilerOptions, isolatedModules, jsx, lib, module, moduleResolution, noEmit, noUncheckedIndexedAccess (+5 more)

### Community 18 - "LivingWorkspace.tsx"
Cohesion: 0.13
Nodes (21): DaemonPose, STATION_DEFINITIONS, StationId, SPRITE_H, SPRITE_W, ACTIVE_AGENT_STATUSES, AgentMotionState, AgentSpriteState (+13 more)

### Community 19 - "OverviewStage.tsx"
Cohesion: 0.22
Nodes (13): getShimmerDelayStyle(), Manifest, ACTIVE_STATUSES, driverPillClass(), FleetRail(), formatIsolationTag(), statusSquareClass(), AttentionItem (+5 more)

### Community 20 - "guardrails.mjs"
Cohesion: 0.15
Nodes (23): applyOrphanAction(), checkPidAlive(), checkTmuxPaneAlive(), classifyIdleAgent(), computeUsageTotals(), createStallMonitor(), tick(), DEFAULT_BUDGET_POLICY (+15 more)

### Community 21 - "InspectorDrawer.tsx"
Cohesion: 0.18
Nodes (23): react, Agent, InspectorTarget, Task, ContextBlock, McpHostCapabilities, ControlRequest, ControlResponse (+15 more)

### Community 22 - "bunker-room.ts"
Cohesion: 0.14
Nodes (22): BunkerDrawContext, BunkerTheme, DARK_THEME, getBunkerTheme(), IsoBoxColors, LIGHT_THEME, LOGICAL_H, LOGICAL_W (+14 more)

### Community 23 - "types.ts"
Cohesion: 0.07
Nodes (27): AgentActivity, AgentHandle, AgentUsage, BudgetPolicy, ConnectionState, DiffPage, DirtyCounts, EventProvenance (+19 more)

### Community 24 - "daemon-api.test.mjs"
Cohesion: 0.14
Nodes (9): NARRATOR_MAX_BYTES, CLI_PATH, execFile, makeTempDir(), ADR-0010, setupGitRepo(), APP_HTML, MCP_CLIENT_SRC (+1 more)

### Community 25 - "antigravity-adapters.test.mjs"
Cohesion: 0.23
Nodes (13): ADAPTER_ID, buildSwarmAddPayload(), detectQuotaAndPlanModelSwitch(), ingestBoardPost(), mapIsolationToWorkspace(), normalizeMemberName(), parseMentions(), parseSeqRefs() (+5 more)

### Community 26 - "bunker-furniture.ts"
Cohesion: 0.21
Nodes (21): drawCodingDeskBack(), drawDeskKeyboard(), drawFloorShadow(), drawFourLeggedDesk(), drawLoungeFront(), drawRoundedRectPath(), drawSofaBack(), drawStationLabels() (+13 more)

### Community 27 - "ref_node_fs"
Cohesion: 0.29
Nodes (5): allow(), cont(), main(), readStdin(), renameToAppHtml()

### Community 28 - "createMcpClient"
Cohesion: 0.33
Nodes (10): applyMcpHostTokens(), createMcpClient(), applyHostContext(), applySnapshot(), callTool(), emit(), schedulePoll(), update() (+2 more)

### Community 29 - "mcp-bridge.test.mjs"
Cohesion: 0.28
Nodes (5): BRIDGE_PATH, execFile, makeTempDir(), setupGitRepo(), startBridge()

### Community 30 - "GraphView.tsx"
Cohesion: 0.15
Nodes (17): GifFrame, FrameCaptureHandle, SwarmEvent, AXIAL_DIRS, computeAxialSpiralCoords(), computeMentionEdges(), drawHiveFrame(), GraphMode (+9 more)

### Community 31 - "antigravity-workflow.mjs"
Cohesion: 0.21
Nodes (14): ALLOWED_WORKFLOW_MODELS, buildSubagentDispatch(), computeExternalBudgetEnvelope(), createAntigravitySubagentAdapter(), createAntigravityWorkflowAdapter(), generateSafeWorkflowScript(), ingestSubagentResult(), ingestWorkflowResults() (+6 more)

### Community 32 - "auth.mjs"
Cohesion: 0.29
Nodes (9): authorizeRequest(), constantTimeTokenEqual(), ensureTokenFile(), extractBearerToken(), generateSessionToken(), normalizeHostValue(), TOKEN_FILENAME, validateHostHeader() (+1 more)

### Community 33 - "render-second-brain.mjs"
Cohesion: 0.27
Nodes (9): buildHtml(), __dirname, escapeJsonForScript(), __filename, main(), normalizeGraphData(), parseArgs(), readJsonOptional() (+1 more)

### Community 34 - "createEventTailer"
Cohesion: 0.47
Nodes (4): createEventTailer(), getSeqWindow(), resetInternal(), syncFromDisk()

### Community 35 - "appendEvent"
Cohesion: 0.70
Nodes (4): main(), ok(), readStdin(), appendEvent()

### Community 36 - "createBunkerContext"
Cohesion: 0.60
Nodes (5): createBunkerContext(), drawIsoBox(), drawPoly(), iso(), snapCoord()

## Knowledge Gaps
- **18 isolated node(s):** `ADR-0010`, `RFC-6455`, `ADR-0004`, `ADR-0010`, `.swarmz/ Single-Writer State Protocol` (+13 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 297 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **1 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `H-001: Pre-Phase-1 Kickoff Readiness` connect `H-001: Pre-Phase-1 Kickoff Readiness` to `render-second-brain.mjs`?**
  _High betweenness centrality (0.095) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `createStudioServer()` (e.g. with `broadcast()` and `broadcastWsLog()`) actually correct?**
  _`createStudioServer()` has 3 INFERRED edges - model-reasoned connections that need verification._
- **What connects `ADR-0010`, `RFC-6455`, `ADR-0004` to the rest of the system?**
  _18 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `H-001: Pre-Phase-1 Kickoff Readiness` be split into smaller, more focused modules?**
  _Cohesion score 0.052505446623093685 - nodes in this community are weakly interconnected._
- **Why does `@modelcontextprotocol/sdk` connect `package.json` to `mcp-bridge.mjs`?**
  _High betweenness centrality (0.085) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `createSseTransport()` (e.g. with `ensureSeqLoaded()` and `fetchOlderEvents()`) actually correct?**
  _`createSseTransport()` has 3 INFERRED edges - model-reasoned connections that need verification._
- **Should `dag-and-leases.test.mjs` be split into smaller, more focused modules?**
  _Cohesion score 0.0554524840239126 - nodes in this community are weakly interconnected._