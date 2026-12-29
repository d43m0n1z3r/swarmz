# Graph Report - swarmz  (2026-12-30)

## Corpus Check
- 20 files · ~78,622 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 2 file(s) not represented in the graph (top: (none) 2)

## Summary
- 149 nodes · 484 edges · 8 communities
- Extraction: 96% EXTRACTED · 4% INFERRED · 0% AMBIGUOUS · INFERRED: 18 edges (avg confidence: 0.86)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- Phase 1 Core & State
- Trackers & Governance
- CLI Runner & 4 Drivers
- Live Studio & Plugin
- Second Brain Renderer
- OSS Research & ADRs
- Daemon Arcade UI Mockup
- UI Research & MCP Bridge

## God Nodes (most connected - your core abstractions)
1. `H-001: Pre-Phase-1 Kickoff Readiness` - 31 edges
2. `[Unreleased] Changelog Entries` - 25 edges
3. `README.md Project Overview` - 22 edges
4. `P1-F02: Single-Writer .swarmz/ State Store` - 19 edges
5. `P1-F05: CLI Runner & 4 Heterogeneous CLI Drivers` - 17 edges
6. `ADR-008: Node.js >=20 ESM Core + React/TS/Vite Studio` - 17 edges
7. `Workstream Status Snapshot` - 17 edges
8. `P1-F03: DAG Planner, Wave Scheduler & Fault-Domain Isolation` - 15 edges
9. `P1-F06: Unified swarmz CLI & Phase 1 Test Suite` - 15 edges
10. `01 Open-Source Swarm Research` - 14 edges

## Surprising Connections (you probably didn't know these)
- `Swarmz Studio UI Mockup (Daemon Arcade CRT Cockpit)` --visualizes_decision--> `ADR-011: Full Daemon Arcade Cabinet & Linux Ops Arcade Bunker`  [INFERRED]
  dev-plan/assets/swarmz-studio-ui-mockup.png → docs/06-decisions-adr.md
- `[Unreleased] Changelog Entries` --references--> `Swarmz Studio UI Mockup (Daemon Arcade CRT Cockpit)`  [EXTRACTED]
  CHANGELOG.md → dev-plan/assets/swarmz-studio-ui-mockup.png
- `EV-001: Initial Commit & Docs / Dev Plan Validation` --references--> `Swarmz Studio UI Mockup (Daemon Arcade CRT Cockpit)`  [EXTRACTED]
  EVIDENCES.md → dev-plan/assets/swarmz-studio-ui-mockup.png
- `H-001: Pre-Phase-1 Kickoff Readiness` --references--> `Swarmz Studio UI Mockup (Daemon Arcade CRT Cockpit)`  [EXTRACTED]
  HANDOFFS.md → dev-plan/assets/swarmz-studio-ui-mockup.png
- `README.md Project Overview` --references--> `Swarmz Studio UI Mockup (Daemon Arcade CRT Cockpit)`  [EXTRACTED]
  README.md → dev-plan/assets/swarmz-studio-ui-mockup.png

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

## Communities (8 total, 0 thin omitted)

### Community 0 - "Phase 1 Core & State"
Cohesion: 0.23
Nodes (22): P1-F01: Repo Scaffold & SKILL.md Pack, P1-F02: Single-Writer .swarmz/ State Store, P1-F03: DAG Planner, Wave Scheduler & Fault-Domain Isolation, P1-F04: File-Lease Engine & Isolated Git Worktree Manager, P1-F05: CLI Runner & 4 Heterogeneous CLI Drivers, P1-F06: Unified swarmz CLI & Phase 1 Test Suite, Phase 1 Plan: Core Skill, .swarmz/ & 4-CLI Runner, .swarmz/ Single-Writer State Protocol (+14 more)

### Community 1 - "Trackers & Governance"
Cohesion: 0.23
Nodes (27): bookkeeping Command, commit / commit by batch Command, AGENTS.md Working Rules, release Command, graphify-out/ Manual-Mode Second Brain, README & .gitignore Updates, [Unreleased] Changelog Entries, 24-Feature Master Registry (P1-F01–P4-F06) (+19 more)

### Community 2 - "CLI Runner & 4 Drivers"
Cohesion: 0.11
Nodes (24): gastownhall/gastown & beads, Yeachan-Heo/oh-my-claudecode (OMC), BloopAI/vibe-kanban, 10-Item Failure-Mode Taxonomy, .swarmz/agents/<name>.json, portable-cli-worktree Primary Adapter, .swarmz/control.jsonl Steering Queue, Loopback Daemon (daemon/server.mjs) (+16 more)

### Community 3 - "Live Studio & Plugin"
Cohesion: 0.24
Nodes (17): Zero-Dependency GIF89a Encoder, Sandboxed Narrator Host, P2-F01: Loopback Read-Only Daemon & SSE Push Broker, P2-F02: Studio Shell, Shared SSE Store & Theme Engine, P2-F03: View 1 — Mission-Control Stage & Narrator Host, P2-F04: View 2 — Living Pixel-Workspace, P2-F05: View 3 — Kanban & Diffs + Inspector Drawer, P2-F06: View 4 — Graph, Session Replay & GIF89a Export (+9 more)

### Community 4 - "Second Brain Renderer"
Cohesion: 0.20
Nodes (10): EV-002: Initial Graphify Second Brain & Custom UI, buildHtml(), __dirname, escapeJsonForScript(), __filename, main(), normalizeGraphData(), parseArgs() (+2 more)

### Community 5 - "OSS Research & ADRs"
Cohesion: 0.29
Nodes (10): langchain-ai/langgraph & Studio, geekan/MetaGPT (SOP Artifacts), obra/superpowers (subagent-driven-dev), .swarmz/tasks.json DAG, claim-pool Topology, peer-blackboard Topology, pipeline Topology, spec-verifier Topology (+2 more)

### Community 6 - "Daemon Arcade UI Mockup"
Cohesion: 0.33
Nodes (8): Swarmz Studio UI Mockup (Daemon Arcade CRT Cockpit), Four Isometric Bunker Stations, Fleet (4) Left Sidebar Rail, Top HUD Header Bar, Inspector & Trusted Steering Drawer, Linux Ops Arcade Bunker Canvas, Daemon Arcade CRT Palette & Aesthetic, Task DAG & Replay Scrubber Panel

### Community 7 - "UI Research & MCP Bridge"
Cohesion: 0.33
Nodes (9): ParadevAI/Paradev (ex-Superset), 02 Interactive UI Research, Hybrid UI Delivery Architecture, MCP Apps (SEP-1865 / @modelcontextprotocol/ext-apps), NarratorFrameHost Sandboxed Iframe, pixel-agents-hq/pixel-agents, Antigravity swarm_board Sidecar, Thin MCP App Bridge (daemon/mcp-bridge.mjs) (+1 more)

## Knowledge Gaps
- **14 isolated node(s):** `Parallel Sprint Wave Playbook`, `.swarmz/ Single-Writer State Protocol`, `13-State Task State Machine & Dual Verification Gate`, `Sandboxed Narrator Host`, `Zero-Dependency GIF89a Encoder` (+9 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 22 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `H-001: Pre-Phase-1 Kickoff Readiness` connect `Trackers & Governance` to `Phase 1 Core & State`, `CLI Runner & 4 Drivers`, `Live Studio & Plugin`, `Second Brain Renderer`, `Daemon Arcade UI Mockup`, `UI Research & MCP Bridge`?**
  _High betweenness centrality (0.248) - this node is a cross-community bridge._
- **What connects `Parallel Sprint Wave Playbook`, `.swarmz/ Single-Writer State Protocol`, `13-State Task State Machine & Dual Verification Gate` to the rest of the system?**
  _14 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `CLI Runner & 4 Drivers` be split into smaller, more focused modules?**
  _Cohesion score 0.11231884057971014 - nodes in this community are weakly interconnected._
- **Why does `README.md Project Overview` connect `Trackers & Governance` to `Phase 1 Core & State`, `CLI Runner & 4 Drivers`, `Live Studio & Plugin`, `OSS Research & ADRs`, `Daemon Arcade UI Mockup`, `UI Research & MCP Bridge`?**
  _High betweenness centrality (0.127) - this node is a cross-community bridge._
- **Why does `[Unreleased] Changelog Entries` connect `Trackers & Governance` to `Phase 1 Core & State`, `CLI Runner & 4 Drivers`, `Live Studio & Plugin`, `Second Brain Renderer`, `Daemon Arcade UI Mockup`, `UI Research & MCP Bridge`?**
  _High betweenness centrality (0.115) - this node is a cross-community bridge._