# Open-Source Agent Swarm Research (2024–2026)

> **Scope & Verification Note:** Every project, repository slug, and URL below was verified via web search for this study. No unverified star counts, benchmarks, or fabricated URLs are included. Rebrands, archives, and proprietary entries are explicitly flagged.

---

## 1. Executive Takeaways

1. **The ecosystem has converged on three distinct layers that rarely live cleanly in one tool:**
   - **Instruction & Skill Layer (`SKILL.md` / Agent Skills):** Portable markdown procedures with progressive disclosure (`agentskills/agentskills`, `vercel-labs/skills`, `obra/superpowers`). Strong portability and review discipline, weak runtime enforcement and observability.
   - **Workspace & Process Orchestration Layer:** Parallel CLI agent managers built on **`git worktree` + `tmux` (or isolated directories)** (`gastownhall/gastown`, `dlorenc/multiclaude`, `smtg-ai/claude-squad`, `BloopAI/vibe-kanban`, `ParadevAI/Paradev`, `jayminwest/overstory`). Strong file isolation and parallel throughput, weak cross-agent reasoning structure and harness-agnostic `SKILL.md` packaging.
   - **Framework Primitive Layer:** In-process Python/SDK orchestration engines (`openai/openai-agents-python`, `langchain-ai/langgraph`, `crewAIInc/crewAI`, `ag2ai/ag2`, `geekan/MetaGPT`). Strong state machines, checkpointing, interrupts, retries, and typed SOP artifacts, weak native fit for interactive coding-agent CLIs.

2. **`git worktree` isolation is the undisputed standard for parallel code writers.** Every serious coding-agent workspace orchestrator provisions one branch + worktree per worker to prevent file-write collisions, lock corruption, and tangled diffs. Shared-working-tree swarms are viable only for read-only work or strictly disjoint file ownership enforced by policy.

3. **Externalized durable state beats in-context memory.** Long-running swarms fail when coordination lives only inside an LLM's context window. High-reliability systems externalize state into git/Dolt-backed issue trackers (`gastownhall/beads`), SQLite mail logs (`jayminwest/overstory`), thread checkpointers (`langchain-ai/langgraph`), or structured markdown/JSON task boards (Claude Code Agent Teams, `obra/superpowers`).

4. **Independent verification gates and bounded retry loops separate toy swarms from usable ones.** Patterns like Superpowers' spec-compliance + code-quality review gates, OMC's `verify`/`ralph` loops, Claude Code's `TaskCompleted` hooks, and Gas Town's `Refinery` merge queue prevent silently broken parallel output.

5. **Token burn and control fragility are the dominant failure modes.** Parallel fleets (especially Gas Town and always-on loops) consume API budget rapidly unless paired with cost budgets, wave-based scheduling, role-tiered models, and stalled-worker supervision (`Witness`/`Deacon` in Gas Town, `Supervisor` in Multiclaude).

6. **Interactive UIs exist mostly on the workspace/framework side—not on portable skill packs.** Portable `SKILL.md` packs lack live dashboards, whereas rich GUIs (`BloopAI/vibe-kanban`, `ParadevAI/Paradev`, `conductor.build`, LangGraph Studio) are tied to their own runtime or desktop app. That gap is a prime opportunity for `swarmz`.

---

## 2. Categorized Deep-Dives

### Category A: Skill-Based & Coding-Agent Swarm Packs

#### A1. Superpowers — `subagent-driven-development` (`obra/superpowers`)
- **Source:** [github.com/obra/superpowers](https://github.com/obra/superpowers) — key file: [`skills/subagent-driven-development/SKILL.md`](https://github.com/obra/superpowers/blob/main/skills/subagent-driven-development/SKILL.md)
- **Architecture:** An agentic skills framework (`SKILL.md` + companion prompt templates like `implementer-prompt.md` and review templates) targeting coding agents such as Claude Code, Cursor, and Codex. Executes multi-task implementation plans by dispatching a **fresh subagent per discrete task**, forwarding accumulated discoveries/gotchas, running focused **spec-compliance** and **code-quality** review gates after each task, and finishing with a holistic branch review.
- **Strengths:** Extremely portable pure-markdown packaging; directly combats context rot and scope drift; clean separation between implementer and reviewer roles; minimal runtime dependencies.
- **Weaknesses:** Primarily sequential task-by-task execution rather than true concurrent multi-writer parallelism; no built-in live UI, durable database, cost telemetry, or automatic crash recovery; relies on host subagent primitives.

#### A2. Claude Code Agent Teams (Official Experimental Feature)
- **Source:** Claude Code documentation on `code.claude.com` (gated by `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1` in shell env or `settings.json`).
- **Architecture:** Coordinates a **Team Lead** session with independent **Teammates** (separate full Claude Code instances, each with its own context window, `CLAUDE.md`, MCP servers, and skills). State is coordinated via a local **shared task list** (`~/.claude/tasks/{team}/` with pending/in-progress/completed status and dependencies) and **JSON-backed mailboxes/inboxes** (`~/.claude/teams/{name}/inboxes/`). Config lives in `~/.claude/teams/{name}/config.json`. Spawn backends auto-select **in-process**, **`tmux`**, or **iTerm2** splits. Supports deterministic **quality-gate hooks** (e.g., `TaskCompleted` running `npm test` before closing a task).
- **Strengths:** Peer-to-peer direct messaging (not just lead-only fan-in); direct human-to-teammate interaction without routing through the lead; native hook-based verification gates; explicit guidance on when *not* to use teams (sequential tasks, single-file edits).
- **Weaknesses:** Experimental and disabled by default; CLI-only (not supported in Claude Desktop layout); coupled tightly to Claude Code's runtime and local `~/.claude/` directories; no built-in GUI board or cost-budget hard stop documented; higher token overhead than subagents.

#### A3. Ruflo (formerly Claude Flow) (`ruvnet/ruflo`)
- **Source:** [github.com/ruvnet/ruflo](https://github.com/ruvnet/ruflo) · [ruflo.pro](https://ruflo.pro) *(renamed/migrated from `ruvnet/claude-flow`; legacy `.claude-flow/` references still appear in tooling)*
- **Architecture:** Independent MIT-licensed multi-agent meta-harness and MCP orchestration platform extending coding CLIs such as Claude Code and Codex. Offers configurable topologies (**hierarchical/queen-worker, mesh, ring, star, adaptive**), persistent **shared vector memory** (HNSW-backed vector RAG and neural pattern storage), lifecycle automation hooks, an autonomous **background daemon**, and federation/audit features.
- **Strengths:** Ambitious breadth (topologies, vector memory, MCP tool ecosystem, background daemon); active CLI (`npx ruflo@latest`); supports distributed/multi-machine setups.
- **Weaknesses:** Heavyweight surface area relative to lightweight `SKILL.md` skills; high abstraction complexity and learning curve; risk of over-engineering for small/medium repos; tight ecosystem coupling around its own CLI/daemon/memory stack.

#### A4. `oh-my-claudecode` (OMC) (`Yeachan-Heo/oh-my-claudecode`)
- **Source:** [github.com/Yeachan-Heo/oh-my-claudecode](https://github.com/Yeachan-Heo/oh-my-claudecode)
- **Architecture:** Teams-first multi-agent orchestration framework built for Claude Code, combining lifecycle hooks, custom slash-command skills, persistent state under `.omc/`, and a **HUD** (Heads-Up Display) monitor. Notable primitives include `/team` coordinated role pipelines, **`tmux`**-backed parallel CLI workers (including mixing Claude with Codex/Gemini workers), **`verify`** independent QA/architectural review gates, **`ultrawork`** high-parallelism execution mode, and **`ralph`** persistence/retry loops that keep iterating through verification until a strict definition-of-done passes.
- **Strengths:** Practical coding-agent ergonomics (HUD for state/token awareness, composable modifiers like `/team ralph`); enforces verification before completion; pragmatic multi-CLI worker support via `tmux`.
- **Weaknesses:** Tightly bound to Claude Code conventions and `.omc/` state layout; steep command/mode vocabulary; GUI is limited to terminal HUD rather than rich interactive visual inspection/steering.

#### A5. `oh-my-openagent` / `oh-my-opencode` (OmO) (`code-yeongyu/oh-my-openagent`)
- **Source:** [github.com/code-yeongyu/oh-my-openagent](https://github.com/code-yeongyu/oh-my-openagent)
- **Architecture:** Model-agnostic multi-agent orchestration harness (originally for OpenCode/Pi-style runtimes) supporting Claude, DeepSeek, Gemini, and OpenAI models. Uses **asynchronous background subagents**, strict **role boundaries** separating high-level orchestrators (e.g., *Sisyphus*, *Atlas*) from worker agents to prevent config corruption, and **parallel-wave DAG execution** (e.g., `OmO Herdr DAG` / `mass ulw`). Mandates automated linter, type-check, and test verification gates before marking tasks complete.
- **Strengths:** Genuine model-agnostic routing (mix reasoning/cost tiers per role); DAG wave batching reduces serial latency; strong guardrail separation between orchestrator and worker permissions.
- **Weaknesses:** Harness-specific runtime plugin structure (not a drop-in zero-dependency `SKILL.md` across IDEs); complex configuration surface and bespoke persona naming.

#### A6. `claude-swarm` — Two Distinct Open-Source Projects
1. **Paulo Arruda's `claude-swarm` (`parruda/claude-swarm`)**
   - **Source:** [github.com/parruda/claude-swarm](https://github.com/parruda/claude-swarm)
   - **Architecture:** Launches multiple independent Claude Code instances organized into a **tree hierarchy** communicating over **MCP**, designed especially for multi-repo or microservice teams where each agent owns a domain directory. *Evolution note:* The author later redesigned the concept into **`SwarmSDK`** (`swarm_sdk`, `swarm_cli`, `swarm_memory`)—a single-process Ruby framework with direct method calls, FAISS semantic memory, hooks, node workflows, and multi-provider support—while preserving v1 for multi-process Claude Code users. *(Exact GitHub URL for `SwarmSDK` was not verified in this search.)*
   - **Strengths:** Clean domain-per-directory mental model; clear documented trade-off showing why multi-process MCP overhead pushed the v2 redesign toward in-process dispatch.
   - **Weaknesses:** v1 incurs multi-process/MCP startup and IPC overhead; v2 shifts away from coding-CLI agents into a Ruby SDK.
2. **Affaan-M's `claude-swarm` (`affaan-m/claude-swarm`)**
   - **Source:** [github.com/affaan-m/claude-swarm](https://github.com/affaan-m/claude-swarm)
   - **Architecture:** Multi-agent orchestrator for Claude Code that decomposes complex tasks into a **dependency graph** (using Opus), executes parallel subtask agents via the Claude Agent SDK, tracks **file conflict detection**, enforces **cost budgets**, and ships an `htop`-style **TUI dashboard with session replay**.
   - **Strengths:** Rare combination of explicit **file-conflict detection**, **cost budget enforcement**, and **session replay** in a CLI swarm tool.
   - **Weaknesses:** Tied to the Claude Agent SDK ecosystem rather than harness-agnostic skill specs.

#### A7. Agent Skills Standard & `skills.sh` Registry
- **Source:** [github.com/agentskills/agentskills](https://github.com/agentskills/agentskills) · [agentskills.io](https://agentskills.io) · [github.com/vercel-labs/skills](https://github.com/vercel-labs/skills) · [skills.sh](https://skills.sh)
- **Architecture:** An **open packaging and distribution standard**, not a runtime orchestrator. Each skill is a self-contained directory containing a `SKILL.md` file with YAML frontmatter (`name`, `description`, tool hints) and markdown instructions using **progressive disclosure** (only metadata loads at startup; full instructions load on demand). The `vercel-labs/skills` CLI (`npx skills add/find/use/sync/init`) installs skills from Git repos and `skills.sh` with lockfile support (`skills-lock.json`) across Claude Code, Cursor, Codex, Gemini CLI, etc.
- **Strengths:** Highest portability in the industry; minimal context bloat via progressive disclosure; clean git/lockfile distribution.
- **Weaknesses:** Purely declarative—provides zero runtime isolation, messaging transport, checkpointing, failure recovery, or UI on its own. Community multi-agent skills on `skills.sh` must delegate actual execution to whatever primitives the host harness exposes.

---

### Category B: Coding-Agent Multi-Agent Workspaces & Orchestrators

#### B1. Gas Town & Beads (`gastownhall/gastown` & `gastownhall/beads`)
- **Source:** [github.com/gastownhall/gastown](https://github.com/gastownhall/gastown) · [github.com/gastownhall/beads](https://github.com/gastownhall/beads) *(created by Steve Yegge)*
- **Architecture:** A "Kubernetes for AI coding agents" managing 20–30 concurrent agents in `tmux` + isolated `git worktree`s using specialized operational roles:
  - **Mayor:** Primary AI foreman/coordinator receiving user intent and dispatching work.
  - **Polecats:** Ephemeral worker agents executing tasks in isolated git worktrees.
  - **Witness:** Per-rig watchdog monitoring polecat health, sending nudges, and cleaning up.
  - **Deacon:** Town-level persistent daemon handling heartbeats, monitoring, and plugins.
  - **Refinery:** Per-rig merge-queue processor running automated verification/tests and landing code.
  - **Beads (Data/Control Plane):** Externalized issue-tracking and durable memory (`gt-abc12` IDs). Evolved from fragile SQLite+JSONL sync (merge conflicts, last-write-wins) to **Dolt** (versioned, branchable SQL database).
- **Strengths:** Most mature operational topology for high-scale coding fleets (dedicated watchdog + heartbeat + merge-queue roles); durable external state survives agent crashes and context compaction; strong lesson learned on why JSONL+SQLite breaks under concurrent writes.
- **Weaknesses:** Extremely heavy operational complexity ("factory scale"); notorious **token/cost burn** (reports citing upwards of $100/hr under heavy parallel churn); steep cognitive load and custom vocabulary; `tmux`-centric UX rather than visual board.

#### B2. Overstory (`jayminwest/overstory`) — *Archived*
- **Source:** [github.com/jayminwest/overstory](https://github.com/jayminwest/overstory) *(public archive; author moved active development to **Warren** — repo URL not verified in this search)*
- **Architecture:** Project-agnostic orchestrator scaling a single coding session into a fleet via the `ov` CLI, hooks, and a pluggable `AgentRuntime` interface (Claude Code, Pi, Aider, Gemini CLI, Goose, etc.). Isolates workers in **git worktrees**, coordinates via a **SQLite-backed mail system** (`ov mail check --inject`), resolves merges with **tiered conflict resolution**, and exposes status via a local web view (`ov serve`) or optional `tmux` panes.
- **Strengths:** Clean pluggable runtime abstraction; lightweight zero-server IPC via SQLite mail + hook injection; explicit tiered merge conflict resolution.
- **Weaknesses:** Archived / no longer actively maintained; local-only architecture pushed the author toward a cloud-sandboxed successor.

#### B3. Multiclaude (`dlorenc/multiclaude`)
- **Source:** [github.com/dlorenc/multiclaude](https://github.com/dlorenc/multiclaude) *(by Dan Lorenc)*
- **Architecture:** Spawns fleets of autonomous Claude Code instances in dedicated `tmux` windows + `git worktree`s. Roles are **extensible markdown files** (`supervisor.md`, `worker.md`, merge queue/PR shepherds). Follows the **"Brownian Ratchet" philosophy**: treat human attention as the bottleneck, let parallel workers push branches/PRs, have the Supervisor nudge stuck agents, and rely on **CI as the ultimate merge ratchet**.
- **Strengths:** Simple, hackable markdown-defined roles; low ceremony; clear philosophy pairing autonomous execution with deterministic CI gates.
- **Weaknesses:** Relies on remote CI/PR cycles as the primary quality gate (slower feedback than local pre-commit/verifier agents); Claude Code-centric; no built-in rich web dashboard or cost governance.

#### B4. Claude Squad (`smtg-ai/claude-squad`)
- **Source:** [github.com/smtg-ai/claude-squad](https://github.com/smtg-ai/claude-squad) *(CLI binary `cs`)*
- **Architecture:** Go-style lightweight **TUI manager** combining `git worktree` (one branch/dir per task) with background `tmux` sessions. Supports multiple terminal agents (Claude Code, Aider, Codex, etc. via `-p`/profiles), a unified diff/preview tab, pause/commit/push via `gh` CLI, and an experimental auto-accept flag (`-y` / `--autoyes`).
- **Strengths:** Minimal setup and rock-solid Unix primitives (`tmux` + `git worktree` + `gh`); agent-agnostic across terminal CLIs; practical human review + diff tab before pushing.
- **Weaknesses:** **Human-orchestrated parallelism**, not an autonomous swarm—no inter-agent messaging, task DAG, coordinator agent, or automatic conflict resolution between workers.

#### B5. Vibe Kanban (`BloopAI/vibe-kanban`)
- **Source:** [github.com/BloopAI/vibe-kanban](https://github.com/BloopAI/vibe-kanban) · [vibekanban.com](https://vibekanban.com) *(Apache 2.0; Bloop startup shut down, now community-maintained)*
- **Architecture:** Local **Rust (`Axum`) + React** web app (`npx vibe-kanban`) wrapping coding agents (Claude Code, Codex, Gemini CLI) in isolated `git worktree`s with per-workspace branch, terminal, and dev server. Visualizes issues/sub-issues on a **Kanban board**, tracks automatic status updates, supports switching modes (e.g., Plan → Execute), and offers inline diff review/PR tooling.
- **Strengths:** Best-in-class mental model for human oversight (asynchronous junior devs on a Kanban board); built-in diff review + dev server testing; cross-platform localhost web UI; agent-agnostic.
- **Weaknesses:** Focuses on human-assigned parallel tickets rather than autonomous agent-to-agent coordination/DAGs; original backing startup shut down (long-term maintenance depends on community).

#### B6. Superset → Paradev (`ParadevAI/Paradev`)
- **Source:** [github.com/ParadevAI/Paradev](https://github.com/ParadevAI/Paradev) · [paradev.com](https://paradev.com) *(rebranded from `superset-sh/superset` / `superset.sh`)*
- **Architecture:** Open-source agentic IDE/desktop orchestrator managing parallel CLI agents (Claude Code, Codex, OpenCode, Cursor Agent, Gemini CLI) in isolated `git worktree`s without proxying LLM calls. Provides unified terminal monitoring, side-by-side diffs, PR checks, plus a **CLI (`paradev`) and MCP server** allowing agents themselves to spawn and coordinate child workspaces.
- **Strengths:** BYO-agent/BYO-key (zero lock-in to LLM proxy); exposes workspace creation via **MCP server**, bridging visual IDE orchestration with programmatic agent-spawning; side-by-side diff review.
- **Weaknesses:** Desktop app distribution footprint (heavier than a pure `SKILL.md` or lightweight web sidecar); focused on workspace management rather than durable DAG/SOP state machines.

#### B7. Conductor (`conductor.build`) — *Proprietary Benchmark*
- **Source:** [conductor.build](https://conductor.build) *(proprietary macOS app — included strictly as an architectural reference, not open source)*
- **Architecture:** Native macOS desktop workspace orchestrator running parallel agents (Claude Code, Codex, Cursor, OpenCode) in local **git worktrees** or **Conductor Cloud** (Firecracker microVMs). Deep GitHub/Linear integration (read issues, open PRs, reply to review comments) and multiplayer shared workspace links.
- **Strengths:** Polished UX baseline for parallel workspace switching; optional microVM isolation eliminates local port/env/CPU contention; multiplayer reviewability.
- **Weaknesses:** Closed source and macOS-only; cannot be forked or embedded inside portable open-source skills.

---

### Category C: Foundational Multi-Agent Frameworks (Orchestration Primitives)

#### C1. OpenAI Swarm → OpenAI Agents SDK (`openai/swarm` → `openai/openai-agents-python`)
- **Source:** [github.com/openai/swarm](https://github.com/openai/swarm) *(experimental/educational)* · [github.com/openai/openai-agents-python](https://github.com/openai/openai-agents-python) *(official production successor)*
- **Architecture:** Pioneered ultra-minimal **Agents + Handoffs** (in Swarm, returning an `Agent` from a tool call; in Agents SDK, declaring `handoffs=[agent_b]` which auto-generates routing tools). Agents SDK layers on **tracing**, **input/output guardrails**, **session management**, and **HITL breakpoints**.
- **Strengths:** Cleanest, lowest-boilerplate handoff primitive in the ecosystem; built-in tracing tree of multi-hop handoffs; guardrails validate boundaries during transfers.
- **Weaknesses:** Stateless Swarm predecessor was not production-ready; Python SDK runtime is meant for API-level agents, not directly supervising local terminal coding CLIs without wrappers; minimal built-in workspace/git isolation.

#### C2. LangGraph & LangGraph Studio (`langchain-ai/langgraph`)
- **Source:** [github.com/langchain-ai/langgraph](https://github.com/langchain-ai/langgraph)
- **Architecture:** Models workflows as typed **stateful graphs (DAGs + cycles)** with explicit nodes, conditional edges, and mandatory **checkpointers** (`InMemorySaver`, `SqliteSaver`, `AsyncPostgresSaver`) snapshotting state per `thread_id` after every node. First-class primitives include **`RetryPolicy` / `TimeoutPolicy`** (exponential backoff, jitter), dynamic **`interrupt()`** / static `interrupt_before`/`interrupt_after` paused-state serialization, and **`Command(resume=...)`** to inject human edits/approvals. **LangGraph Studio** adds visual graph inspection and **time-travel state rewind/forking**.
- **Strengths:** Gold standard for durable execution, fault tolerance, HITL pause/resume, and time-travel debugging; explicit separation between deterministic control edges and LLM nodes.
- **Weaknesses:** Heavyweight framework boilerplate and LangChain ecosystem gravity; overkill for lightweight repo-local markdown skills; no native coding-agent CLI/git-worktree primitives.

#### C3. CrewAI (`crewAIInc/crewAI`)
- **Source:** [github.com/crewAIInc/crewAI](https://github.com/crewAIInc/crewAI) · [crewai.com](https://crewai.com)
- **Architecture:** Dual-layer design separating **Crews** (autonomous role-playing agents with tools, memory, and guardrails collaborating flexibly) from **Flows** (deterministic event-driven Python orchestration via `@start`, `@listen`, `@router`, and `@persist` SQLite-backed state objects). Supports MCP, sandboxed code execution (E2B, Daytona), checkpointing/replay/forking, and async A2A patterns.
- **Strengths:** Best conceptual split between *autonomous collaboration* (Crews) and *deterministic control flow* (Flows); accessible decorator API; clear role definitions and checkpointed recovery.
- **Weaknesses:** Python runtime lock-in; enterprise/cloud platform divergence; less naturally suited to local git-worktree coding CLIs than terminal orchestrators.

#### C4. AutoGen → AG2 (`microsoft/autogen` → `ag2ai/ag2`)
- **Source:** [github.com/ag2ai/ag2](https://github.com/ag2ai/ag2) · [github.com/ag2ai/ag2-classic](https://github.com/ag2ai/ag2-classic) · [docs.ag2.ai](https://docs.ag2.ai) *(community evolution preserving original `autogen.*` namespace under `ag2-classic`)*
- **Architecture:** Conversational multi-agent framework built around **`GroupChat`**, **`GroupChatManager`**, and **`ConversableAgent`** (including `UserProxyAgent` with configurable `human_input_mode` and code execution). Multiple specialized agents share a single conversation thread; the manager selects the next speaker via round-robin, random, manual, or **LLM-based dynamic routing**, bounded by `max_round`.
- **Strengths:** Flexible emergent debate/critique workflows (e.g., Coder ↔ Reviewer ↔ UserProxy); easy to plug human approval straight into a turn loop; strong community momentum via AG2.
- **Weaknesses:** Shared group-chat transcripts bloat context windows quickly and drift off-spec without strict artifacts; non-deterministic speaker selection can loop or burn tokens; weak file-level/branch-level isolation by default.

#### C5. MetaGPT (`geekan/MetaGPT` / FoundationAgents)
- **Source:** [github.com/geekan/MetaGPT](https://github.com/geekan/MetaGPT) · [foundationagents.org](https://foundationagents.org)
- **Architecture:** Encodes software-engineering teams around the thesis **`Code = SOP(Team)`**. Specialized roles (Product Manager, Architect, Project Manager, Engineer, QA/Tester) communicate primarily through **structured intermediate artifacts**—PRDs, user stories, API/data-structure designs, system architecture specs, modular code, and test scripts—rather than free-form chat.
- **Strengths:** Strongly reduces cascading hallucinations compared to unformatted multi-agent chat; produces human-auditable specs/plans before code generation; clean role-to-artifact contracts.
- **Weaknesses:** Rigid waterfall-like SOP assembly line struggles with iterative real-world brownfield repo edits; brittle when early artifact errors cascade; Python framework rather than a portable coding-CLI skill.

---

### Verification Caveats & Unverified Items
- **Rebrands / Migrations:** `ruvnet/claude-flow` → `ruvnet/ruflo`; `superset-sh/superset` → `ParadevAI/Paradev` (`paradev.com`); `openai/swarm` → `openai/openai-agents-python`; `microsoft/autogen` → `ag2ai/ag2` (`ag2-classic`).
- **Archived / Shut Down:** `jayminwest/overstory` is a public archive (author transitioned to **Warren**, whose GitHub URL was not verified here). Bloop (creator of `BloopAI/vibe-kanban`) shut down; repo continues as community-maintained Apache 2.0.
- **Proprietary Reference:** `conductor.build` is closed-source macOS software, included only for workspace isolation and UI comparison.
- **Unverified Repo URLs Omitted:** Exact GitHub URLs for `SwarmSDK` (successor to `parruda/claude-swarm`) and `Warren` (successor to `jayminwest/overstory`) were not confirmed in search output and are intentionally omitted.
- **Star Counts Omitted:** Live GitHub star counts were not directly retrieved and are intentionally omitted to avoid fabrication.

---

## 3. Markdown Comparison Matrix

| Project | Category | Topology | Isolation | Communication | State / Memory | Failure Recovery | HITL | Portability | UI |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`obra/superpowers`** (`subagent-driven-dev`) | Skill pack (`SKILL.md`) | Hub-and-spoke sequential pipeline + review gates | Fresh subagent context per task (host-dependent) | Prompt-passed plan + accumulated discoveries | Markdown plan files + conversation state | Re-dispatch / reviewer fix loops (manual/prompt-driven) | Between-plan/review checkpoints via host | High (`SKILL.md` for Claude Code, Cursor, Codex) | None (host chat only) |
| **Claude Code Agent Teams** | Native CLI feature (exp.) | Lead + peer-to-peer mesh team | Separate full context windows; optional worktree (manual) | Shared task list + JSON inbox mailboxes (`~/.claude/teams/`) | Local JSON task/team configs on disk | `TaskCompleted` hooks; manual re-prompting of stuck teammates | Direct chat to lead or any individual teammate | Low (Claude Code CLI experimental flag only) | `tmux` / iTerm2 panes (no GUI) |
| **`ruvnet/ruflo`** (ex-Claude Flow) | Meta-harness / MCP swarm | Hierarchical, mesh, ring, star, adaptive | Logical agent contexts + MCP tool scoping | MCP tools, lifecycle hooks, federation messaging | Shared HNSW vector RAG + persistent `.claude-flow/` state | Background daemon workers & hook-driven recovery | CLI / interactive wizard & daemon controls | Medium (CLI + MCP across Claude Code/Codex/Cursor) | CLI / daemon logs |
| **`Yeachan-Heo/oh-my-claudecode`** | Skill + hook framework | Teams-first hierarchical/parallel pipelines | `tmux` sessions/panes + role-scoped subagents | Shared task list + hooks + `.omc/` state files | Persistent `.omc/` state directory | `ralph` retry-until-done loop + `verify` QA gate | Slash commands (`/team`, `/team ralph`) | Low–Medium (Claude Code host; spawns Codex/Gemini CLIs) | Terminal HUD + `tmux` |
| **`code-yeongyu/oh-my-openagent`** | Multi-model harness | Orchestrator-worker + parallel-wave DAG (`Herdr DAG`) | Async background subagents + strict role boundaries | Structured task DAG + orchestrator handoffs | Harness task/DAG state | Automated lint/typecheck/test verification gates | Config & keyword triggers (`mass ulw`) | Medium (model-agnostic; OpenCode/Pi runtime) | CLI / harness output |
| **`parruda/claude-swarm`** (v1) | Multi-process CLI swarm | Tree hierarchy (multi-repo domains) | Separate Claude Code processes per repo/dir | MCP tool calls between parent/child agents | Per-instance context (+ FAISS in `SwarmSDK` v2) | Parent restarts/re-delegates (limited) | Host terminal interaction | Low (v1 Claude Code; v2 Ruby `SwarmSDK`) | Terminal output |
| **`affaan-m/claude-swarm`** | CLI orchestrator + TUI | Hierarchical DAG (Plan → Execute → Synthesize) | Parallel subtask agents (Claude Agent SDK) + conflict detection | Dependency graph orchestration | Session logs + replay snapshots | Cost budget caps + file-conflict detection | Interactive TUI oversight | Low (Claude Agent SDK / Claude Code) | Rich `htop`-style TUI + replay |
| **`agentskills/agentskills`** / `skills.sh` | Open packaging standard | None (host/skill-defined) | None (host-defined) | None (host-defined) | Progressive-disclosure `SKILL.md` + `skills-lock.json` | None (declarative spec only) | None (host-defined) | Very High (Claude Code, Cursor, Codex, Gemini CLI, etc.) | None (CLI installer only) |
| **`gastownhall/gastown` + `beads`** | Workspace fleet orchestrator | Mayor → Polecats + Witness + Deacon + Refinery | Isolated `git worktree` + `tmux` per worker | Beads issue IDs + nudges + merge queue | **Dolt** versioned SQL database (evolved from SQLite+JSONL) | Witness watchdogs + Deacon heartbeats + Refinery CI gate | Human talks to Mayor or inspects Beads/tmux | Medium (CLI agents in `tmux` + git) | `tmux` panes / Beads CLI |
| **`jayminwest/overstory`** *(archived)* | Workspace swarm orchestrator | Orchestrator + worker fleet | Isolated `git worktree` per worker | SQLite mail (`ov mail check --inject`) + hooks | Local SQLite DB | Tiered merge conflict resolution | CLI (`ov`) + local web view | High (pluggable `AgentRuntime`: Claude, Aider, Gemini, Goose) | Local web UI (`ov serve`) + `tmux` |
| **`dlorenc/multiclaude`** | Workspace fleet orchestrator | Supervisor + Workers + Merge Queue/PR Shepherds | Isolated `git worktree` + `tmux` window per worker | Markdown role prompts + PR/branch workflow | Git branches, PRs, markdown role files | Supervisor nudges stuck agents; CI "Brownian Ratchet" | Async PR review / tmux inspect | Low (Claude Code-centric) | `tmux` windows |
| **`smtg-ai/claude-squad`** | Parallel agent TUI | Flat human-managed fleet (no coordinator agent) | Isolated `git worktree` + background `tmux` session | None between agents (human bridges) | Git branches/worktrees + `tmux` buffers | Manual pause/restart; diff review before push | Manual approval per agent (optional `--autoyes`) | High (Claude Code, Aider, Codex, etc.) | Unified TUI + diff preview tab |
| **`BloopAI/vibe-kanban`** | Kanban web workspace | Flat human-assigned parallel issues/sub-issues | Isolated `git worktree` + branch + dev server | None between agents (shared board state) | Local Rust/Axum backend issue board | Manual retry/mode switch (Plan → Execute) | Drag/drop Kanban, inline diff comments, PR review | High (Claude Code, Codex, Gemini CLI) | Local web app (React + Axum) |
| **`ParadevAI/Paradev`** (ex-Superset) | Agentic IDE orchestrator | Flat or agent-spawned workspaces via MCP | Isolated `git worktree` per workspace | MCP server + CLI (`paradev`) workspace spawning | Local workspace & git state | Manual restart + side-by-side diff inspection | Unified terminal, diff & PR controls | High (BYO CLI agents, zero LLM proxy) | Cross-platform desktop IDE |
| **`conductor.build`** *(proprietary)* | Desktop workspace app | Flat parallel workspaces (local or cloud) | Local `git worktree` or Firecracker microVMs | GitHub/Linear issues + multiplayer links | App/cloud workspace state | Cloud microVM isolation + PR review loops | Native macOS UI + multiplayer links | Low (macOS-only, closed source) | Native macOS GUI + cloud |
| **`openai/openai-agents-python`** (ex-Swarm) | SDK framework | Dynamic handoffs / triage trees | Logical agent contexts (in-process) | Tool-call `handoffs=[...]` | Session state + tracing spans | Guardrails on handoff input/output | Native HITL breakpoints | Medium (Python SDK, API agents) | Tracing UI (external/platform) |
| **`langchain-ai/langgraph`** | Stateful graph framework | Typed DAGs + cycles + supervisor/subgraphs | Node-scoped state transitions | Shared typed state (`TypedDict`/Pydantic) + edges | Mandatory checkpointer (`SQLite`/`Postgres`) per `thread_id` | Node `RetryPolicy` (backoff/jitter), `TimeoutPolicy`, time-travel rewind | Dynamic `interrupt()` + static breakpoints + `Command(resume=...)` | Low–Medium (Python/JS SDK, API agents) | **LangGraph Studio** (visual DAG + rewind) |
| **`crewAIInc/crewAI`** | Role + Flow framework | Autonomous `Crews` inside event-driven `Flows` | Role-scoped agents + optional E2B/Daytona sandboxes | Flow decorators (`@start`, `@listen`, `@router`) + A2A | `@persist` SQLite-backed Flow state + Crew memory | Step checkpointing, replay, fork, task retry | Callback hooks & review/resume endpoints | Medium (Python SDK + MCP support) | Execution logs / external dashboards |
| **`ag2ai/ag2`** (ex-AutoGen) | Conversational framework | Shared-thread `GroupChat` + `GroupChatManager` | Per-agent prompt/tool roles (shared transcript) | Shared message history; round-robin/LLM speaker routing | In-memory conversation history (`max_round` cap) | `max_round` bounds + code-execution feedback loop | `UserProxyAgent` (`human_input_mode`) | Medium (Python SDK, model-agnostic) | CLI / external studios |
| **`geekan/MetaGPT`** | SOP team framework | Sequential/layered software-company assembly line | Role-scoped contexts | Published **structured artifacts** (PRDs, specs, APIs, code) | Artifact repository / workspace docs | QA/Tester review & debug cycle | Spec/PRD checkpoints | Low–Medium (Python framework) | CLI + generated artifact docs |

---

## 4. Top Reusable Patterns to Harvest for `swarmz`

1. **Progressive-Disclosure `SKILL.md` Packaging (`agentskills/agentskills`, `vercel-labs/skills`, `obra/superpowers`)**
   - Keep orchestrator entrypoints lean so the host agent only pays full context cost when invoking `swarmz`. Store role prompts, verification checklists, and topology templates as lazy-loaded companion files.

2. **Two-Tier Control: Deterministic Flows Around Autonomous Roles (`crewAIInc/crewAI`, `langchain-ai/langgraph`, `code-yeongyu/oh-my-openagent`)**
   - Never let an LLM run an unbounded chat loop to decide overall execution order. Model macro-execution as an explicit **task DAG / parallel waves** (like `Herdr DAG` / LangGraph `StateGraph` / CrewAI `Flows`), while giving individual workers autonomous execution inside their bounded node.

3. **Artifact-First Handoffs Instead of Transcript Forwarding (`geekan/MetaGPT`, `obra/superpowers`)**
   - Pass compact structured artifacts (spec, API contract, changed-file list, accumulated gotchas, test output) across stages—never dump raw worker chat histories into peer contexts. This prevents context rot and token explosion seen in naive `GroupChat` designs.

4. **Mandatory `git worktree` (or Disjoint Ownership) Isolation (`gastownhall/gastown`, `dlorenc/multiclaude`, `smtg-ai/claude-squad`, `BloopAI/vibe-kanban`, `ParadevAI/Paradev`)**
   - Default concurrent code-writing workers to isolated `git worktree` branches, or explicitly enforce disjoint file-ownership locks when the host runtime lacks worktree spawning. Add lightweight **file-conflict detection** (as in `affaan-m/claude-swarm`) before merge.

5. **Externalized, Conflict-Safe State Store (`gastownhall/beads`, `jayminwest/overstory`, `langchain-ai/langgraph`)**
   - Do not sync multi-writer swarm state through naive JSONL files under concurrent writes (the exact failure mode that forced Beads from SQLite+JSONL to Dolt). Use a single-writer/transactional local store (e.g., SQLite with WAL mode or append-only sequenced log) for tasks, mail, and checkpoints.

6. **Separated Supervision Roles: Health Watchdog + Merge/Verify Gate (`gastownhall/gastown`, `dlorenc/multiclaude`, `Yeachan-Heo/oh-my-claudecode`, `obra/superpowers`)**
   - Split concerns cleanly instead of overloading the coordinator:
     - **Implementer** writes in isolation.
     - **Independent Verifier** runs spec-compliance + code-quality + automated test/lint checks (Superpowers dual-gate + OMC `verify` + Claude Code `TaskCompleted` hook).
     - **Bounded Retry Loop** (`ralph`-style with hard attempt & cost caps) repairs failures before escalating.
     - **Watchdog / Supervisor** detects stalled workers, nudges once, then escalates or tears down (`Witness`/`Deacon` in Gas Town, `Supervisor` in Multiclaude).

7. **Typed Interrupt / Checkpoint / Resume HITL (`langchain-ai/langgraph`, `BloopAI/vibe-kanban`)**
   - Support declarative pause points (before destructive merges, budget breaches, repeated verification failures, or architecture ambiguity) that serialize pending decisions cleanly and accept structured human responses (`approve`, `edit`, `redirect`, `abort`) without losing completed sibling work.

8. **Explicit Cost & Concurrency Guardrails (`affaan-m/claude-swarm`, Gas Town lessons, `code-yeongyu/oh-my-openagent`)**
   - Route expensive reasoning models to planning/review and cheaper/faster models to bounded implementation tasks. Require an explicit per-swarm budget cap, `max_concurrency`, and an upfront **"Should this even be a swarm?" gate** (borrowed from Claude Code Agent Teams guidance) to avoid wasting tokens on strictly sequential or single-file edits.

9. **MCP-Exposed Workspace & Spawn Control + Agent-Agnostic UX (`ParadevAI/Paradev`, `jayminwest/overstory`)**
   - Avoid locking into a single CLI agent or LLM proxy. Define a thin adapter contract so `swarmz` runs natively on Antigravity primitives where available while degrading gracefully to any `SKILL.md`-compatible host.

10. **Human-Centered Asynchronous Review UI (`BloopAI/vibe-kanban`, `affaan-m/claude-swarm`, `langchain-ai/langgraph` Studio)**
    - Pair a **glanceable task/wave board** (Kanban/DAG status) with **diff review**, **session replay**, and **time-travel state inspection** rather than forcing humans to babysit raw `tmux` panes.
