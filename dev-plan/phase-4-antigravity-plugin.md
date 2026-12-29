# Phase 4 Development Plan: Secondary Antigravity Plugin, MCP App Bridge & Verification

> **Status:** Engineering-Ready Implementation Plan (v1.0)
> **Scope:** Phase 4 (**Secondary Antigravity Integration**) — `P4-F01` through `P4-F06`
> **Source Specs:** [`04-swarmz-architecture.md`](../docs/04-swarmz-architecture.md) · [`05-implementation-roadmap.md`](../docs/05-implementation-roadmap.md) · [`06-decisions-adr.md`](../docs/06-decisions-adr.md) · [`02-interactive-ui-research.md`](../docs/02-interactive-ui-research.md)
> **Platform References:** Antigravity `mcp-app-development`, `plugin`, `agy-customizations` (`plugins.md`, `hooks.md`), and `run-workflow` built-in docs

---

## 1. Phase 4 Overview

Phase 4 layers the optional **secondary Antigravity integration** ([ADR-001](../docs/06-decisions-adr.md#adr-001-cross-harness-cli-first-primary-target), [ADR-009](../docs/06-decisions-adr.md#adr-009-v1-full-extended-scope)) cleanly on top of the completed CLI-first core (Phases 1–3). Every native Antigravity surface **adapts to** the canonical `.swarmz/` single-writer state contract and portable daemon — zero core logic is forked or duplicated, and CLI-first usage (`cli-worktree.mjs` + `127.0.0.1` web Studio) remains completely functional with no Antigravity host installed.

### Entry Prerequisites (from Phases 1–3)
- **Phase 1 complete:** `scripts/lib/state-store.mjs` (`P1-F02`), `scripts/lib/dag.mjs` (`P1-F03`), `scripts/lib/leases.mjs` & `scripts/lib/worktree.mjs` (`P1-F04`), `scripts/lib/adapters/base.mjs` & `cli-worktree.mjs` (`P1-F05`), `scripts/swarmz.mjs` (`P1-F06`), and `skills/swarmz/` (`P1-F01`).
- **Phase 2 complete:** `daemon/server.mjs` read API (`P2-F01`), `ui/` 4-view Swarmz Live Studio shell & `ui/vite.config.ts` (`P2-F02`–`P2-F06`).
- **Phase 3 complete:** `daemon/auth.mjs` & authenticated idempotent control queue (`P3-F01`), `--remote-readonly` `403` guard (`P3-F02`), `SteeringBar.tsx` & `InspectorDrawer.tsx` (`P3-F03`), stall/budget/repair guardrails (`P3-F04`–`P3-F05`), root `hooks.json`, lifecycle hooks & `scripts/doctor.mjs` (`P3-F06`).
- **Toolchain additions for Phase 4:** `@modelcontextprotocol/ext-apps`, `@modelcontextprotocol/sdk`, `zod`, and `vite-plugin-singlefile` (scoped strictly to the MCP App bridge and `build:mcp` target so CLI-only core stays zero-dependency per [ADR-008](../docs/06-decisions-adr.md#adr-008-nodejs-20-esm-core--react--typescript--vite-studio)). Optional: Python `>= 3.8` for syntax-checking generated `run_workflow` scripts.

### Key Antigravity Platform Constraints Enforced
1. **Strict `plugin.json` allowlist:** Unknown top-level keys are silently dropped by Antigravity.
2. **Root-level `hooks.json`:** Native plugins (containing `plugin.json`) do not run extension staging; `hooks.json` must live directly at `<plugin_root>/hooks.json` and read `PLUGIN_ROOT` / `PLUGIN_DATA` as process env vars (not substituted in `command`).
3. **MCP App packaging & lifecycle:** Single self-contained HTML (`< 10 MiB`, `text/html;profile=mcp-app`), default CSP `default-src 'none'`, `CallToolResult` capped at `1 MiB`, no `ui/resource-teardown` event, ephemeral iframe origin (`localStorage` unreliable/discarded), and `global` sidebar lacks `message` / `updateModelContext` capabilities.
4. **Native `run_workflow` traps:** `parallel()` is fail-fast (cancels healthy siblings), `share`/`branch` workspaces are ephemeral and deleted on agent exit, and `max_tokens` (which includes `cache_read_tokens`) is checked only post-turn (`0` recorded on failed/cancelled/timed-out runs).
5. **Global namespaces:** Plugin `name` (`swarmz`) and MCP server key (`swarmz_studio` → namespaced `swarmz_swarmz_studio`) must not collide across installed plugins.

### Non-Goals for Phase 4
- Replacing or deprecating the CLI-first `portable-cli-worktree` adapter or standalone `127.0.0.1` web daemon.
- Coupling core UI components to `sidecar_sdk`, `window.sidecar.*`, or Antigravity's internal `brain/<conv>/.system_generated/swarm/` directory layout.
- Widening MCP App default CSP with `connectDomains` when `app.callServerTool()` suffices.
- Editing `~/.gemini/config/config.json` or calling restricted Language Server mutation RPCs (`JetboxWriteState`, `DeletePlugin`, `InstallCustomization`).

---

## 2. Internal Feature Dependency Graph

```mermaid
flowchart LR
  P1F02["P1-F02 State Store"] --> P4F02
  P1F04["P1-F04 Leases & Worktrees"] --> P4F02 & P4F05
  P1F05["P1-F05 Adapter Base & CLI"] --> P4F04 & P4F05
  P2F02["P2-F02 Studio Shell & Vite"] --> P4F03
  P3F01["P3-F01 Auth & Control API"] --> P4F02
  P3F03["P3-F03 Steering & Inspector"] --> P4F03
  P3F06["P3-F06 Hooks & Doctor"] --> P4F01 & P4F06

  P4F01["P4-F01 Plugin Manifest & Bundle"] --> P4F06
  P4F02["P4-F02 MCP App Stdio Bridge"] --> P4F03
  P4F02 --> P4F06
  P4F03["P4-F03 Single-File Build & MCP Client"] --> P4F06
  P4F04["P4-F04 Native Swarm Adapter"] --> P4F06
  P4F05["P4-F05 Safe Workflow & Subagent Adapters"] --> P4F06
```

---

## 3. Parallel Sprint Wave Execution Order

All six features are decomposed with **disjoint file ownership** within every wave so parallel coding agents can execute concurrently with zero merge conflicts.

| Wave | Features Executed in Parallel | File-Ownership Isolation | Exit Gate |
| :--- | :--- | :--- | :--- |
| **Wave 1 — Foundations** | `P4-F01` · `P4-F02` · `P4-F04` · `P4-F05` | `P4-F01`: root `plugin.json`, `mcp_config.json`, `rules/AGENTS.md`, `assets/logo.svg`, `README.md` (read-only check on `hooks.json`).<br>`P4-F02`: `daemon/mcp-bridge.mjs`, root `package.json`.<br>`P4-F04`: `scripts/lib/adapters/antigravity-swarm.mjs`.<br>`P4-F05`: `scripts/lib/adapters/antigravity-workflow.mjs`. | Manifest & SVG validate; `daemon/mcp-bridge.mjs` responds to stdio `initialize`, `resources/read`, and `tools/list`; both adapters pass standalone unit checks. |
| **Wave 2 — Single-File UI & Client** | `P4-F03` *(starts once `P4-F02` tool schemas freeze)* | `P4-F03`: `ui/vite.config.ts`, `ui/package.json`, `ui/src/transport/mcp-client.ts`, `ui/src/main.tsx`, `ui/src/lib/theme.ts`, `ui/src/views/SteeringBar.tsx`, `ui/src/views/InspectorDrawer.tsx`. | `npm --prefix ui run build:mcp` outputs single self-contained `ui/dist/mcp/app.html` (`< 10 MiB`, zero external URLs) and standalone `npm --prefix ui run build` remains green. |
| **Wave 3 — Verification & Polish** | `P4-F06` | `P4-F06`: `scripts/doctor.mjs` (`--check-plugin`), `tests/mcp-bridge.test.mjs`, `tests/mcp-bundle.test.mjs`, `tests/antigravity-adapters.test.mjs`, `tests/doctor.test.mjs`, `skills/swarmz/references/adapters.md`. | `node scripts/doctor.mjs --check-plugin` exits `0`; all Phase 4 automated tests and manual `aux_pane` / `global` / CLI-first smoke runbooks pass. |

---

## 4. Feature-by-Feature Development Plan

### `P4-F01`: Antigravity Plugin Manifest & Packaging Bundle

#### 1. Header & Metadata
- **Feature ID:** `P4-F01`
- **Title:** Antigravity Plugin Manifest & Packaging Bundle
- **Goal:** Package the existing `swarmz` repository root as a zero-copy, auto-discoverable Antigravity plugin (`~/.gemini/config/plugins/swarmz/` or `.agents/plugins/swarmz/`) with strict manifest keys, namespaced MCP server wiring, root-level `hooks.json` verification, thin always-on rule, compliant SVG icon, and dual-mode `README.md`.
- **Traceability:** [ADR-001](../docs/06-decisions-adr.md#adr-001-cross-harness-cli-first-primary-target), [ADR-009](../docs/06-decisions-adr.md#adr-009-v1-full-extended-scope), Risk **R7** (plugin/MCP name collision); [`04-swarmz-architecture.md`](../docs/04-swarmz-architecture.md) §2 ("Progressive Disclosure & Antigravity Packaging Rules", "Canonical `plugin.json` & `mcp_config.json`"); [`05-implementation-roadmap.md`](../docs/05-implementation-roadmap.md) Phase 4.
- **Dependencies:** `P1-F01` (`skills/swarmz/SKILL.md`), `P3-F06` (root `hooks.json` and `scripts/hooks/*.mjs`).
- **Parallelizable With:** `P4-F02`, `P4-F04`, `P4-F05`.

#### 2. Exact File Ownership & Module Interfaces
| Action | Exact Path | Responsibility / Schema |
| :--- | :--- | :--- |
| Create | `plugin.json` | Antigravity plugin manifest using **strictly** allowed top-level keys (`name`, `displayName`, `version`, `description`, `logo`, `suggestedPrompts`, optional `author`, `homepage`, `repository`, `disabled`). |
| Create | `mcp_config.json` | Declares `mcpServers.swarmz_studio` launching `node ${PLUGIN_ROOT}/daemon/mcp-bridge.mjs --data-dir ${PLUGIN_DATA}` with `env.SWARMZ_UI_HTML = "${PLUGIN_ROOT}/ui/dist/mcp/app.html"`. |
| Create | `rules/AGENTS.md` | Plain markdown rule (zero YAML frontmatter), always active only while plugin is enabled, prohibiting raw manual edits to `.swarmz/` files and directing agents to `scripts/swarmz.mjs`. |
| Create | `assets/logo.svg` | Square vector icon `viewBox="0 0 128 128"`, transparent background, high-contrast stroke/fill legible on both light & dark themes, `~10%` empty outer margin (`13 px` safe inset per side). |
| Edit | `README.md` | Currently empty `0`-byte file. Populate concise human-facing install & usage guide covering **both** CLI-first / skill-only mode (`npx skills add` / `.agents/skills/swarmz/` + `cli-worktree.mjs` + `swarmz serve --open`) and optional Antigravity plugin mode (`~/.gemini/config/plugins/swarmz/`). Never injected into agent context. |
| Verify (read-only) | `hooks.json` | Confirm root placement (never nested under `hooks/hooks.json`), valid JSON, relative `./scripts/hooks/...` command paths, and no `${PLUGIN_ROOT}` string-substitution assumptions inside `command`. |

Canonical `plugin.json`:
```json
{
  "name": "swarmz",
  "displayName": "Swarmz",
  "version": "0.1.0",
  "description": "Adaptive multi-agent swarm orchestration with durable .swarmz/ state, file-lease isolation, verification gates, and Swarmz Live Studio.",
  "logo": "assets/logo.svg",
  "suggestedPrompts": [
    "Plan and run a parallel swarmz refactor with isolated worktrees and verification gates",
    "Open Swarmz Live Studio for the current .swarmz/ run and inspect blocked tasks",
    "Run swarmz doctor to verify hooks, file leases, and plugin configuration"
  ]
}
```

Canonical `mcp_config.json`:
```json
{
  "mcpServers": {
    "swarmz_studio": {
      "command": "node",
      "args": ["${PLUGIN_ROOT}/daemon/mcp-bridge.mjs", "--data-dir", "${PLUGIN_DATA}"],
      "env": {
        "SWARMZ_UI_HTML": "${PLUGIN_ROOT}/ui/dist/mcp/app.html"
      }
    }
  }
}
```

#### 3. Implementation Tasks (Ordered Checklist)
1. Create `plugin.json` matching the canonical schema above; confirm `name` is lowercase kebab-case (`"swarmz"`), `logo` is a relative path (`"assets/logo.svg"`), and `suggestedPrompts` contains **exactly 3** non-empty actionable strings.
2. Create `mcp_config.json` with server key `"swarmz_studio"` (namespaced by Antigravity as `swarmz_swarmz_studio`), passing `${PLUGIN_ROOT}` and `${PLUGIN_DATA}` verbatim without shell wrappers or hardcoded absolute paths.
3. Verify existing root `hooks.json` (delivered by `P3-F06`): confirm it sits at repo/plugin root, uses only `type: "command"`, invokes `./scripts/hooks/pre-tool-lease-guard.mjs`, `./scripts/hooks/post-tool-audit.mjs`, and `./scripts/hooks/stop-verify-gate.mjs` via relative paths, and references `$PLUGIN_DATA` only via environment variable expansion if needed.
4. Create `rules/AGENTS.md` (plain markdown, **no YAML frontmatter**, ≤ 35 lines) stating: (a) never directly edit `.swarmz/manifest.json`, `tasks.json`, `events.jsonl`, `agents/*.json`, or `control.jsonl` — route all mutations through `scripts/swarmz.mjs`, (b) run the 4-point admission gate before launching a swarm, (c) respect assigned file `leases` and worktree branches, and (d) never auto-merge without passing checks and human approval.
5. Author `assets/logo.svg`: `width="128" height="128" viewBox="0 0 128 128"`, transparent root (`fill="none"`), clean geometric hex-node swarm mark kept inside `[13, 115]` on both axes (~10% padding), high-contrast palette (`#0F172A` outer hex / `#38BDF8` or `#2563EB` accents with neutral white/light contrast outline or `currentColor` fallback so it reads clearly on both light and dark UI surfaces).
6. Write `README.md` with sections: (a) Overview (CLI-first cross-harness primary + optional Antigravity plugin secondary), (b) Quickstart — Skill-Only / CLI-First Mode (`claude`, `codex`, `gemini`, `opencode`, `swarmz init`, `swarmz run`, `swarmz serve --open`), (c) Quickstart — Opt-In `--remote-readonly` LAN Viewer, (d) Optional Antigravity Plugin Mode (symlink/copy into `~/.gemini/config/plugins/swarmz/` or `.agents/plugins/swarmz/`, link semantics `customization://<dir>`, `Swarmz` in side-pane **`+`** menu and sidebar, `SWARMZ_UI_HTML` dev-reload workflow), (e) Architecture & Security Summary (`.swarmz/` single-writer, `127.0.0.1` default, `403` remote-readonly), and (f) Verification Commands (`node --test`, `npm --prefix ui run build:mcp`, `node scripts/doctor.mjs --check-plugin`).

#### 4. Data Contracts & Edge Cases
- **Strict `plugin.json` allowed top-level keys:** `["name", "displayName", "version", "description", "logo", "suggestedPrompts", "author", "homepage", "repository", "disabled"]`. Any extra key (e.g., `hooks`, `mcpServers`, `skills`, `entrypoints`) is silently discarded by Antigravity and **must** fail linting in `P4-F06`.
- **`logo` path invariant:** Must be relative to plugin root, end in `.png | .svg | .jpg | .jpeg | .webp`, and exist on disk. URLs (`https://...`) and absolute paths (`/abs/...`) are silently rejected by Antigravity.
- **`suggestedPrompts` invariant:** Exactly 3 non-empty strings (4th+ silently ignored by loader; empty strings skipped).
- **MCP server naming invariant:** Server key is `swarmz_studio` (prefixed, never generic `studio` or `server`). Remember Antigravity registers it under `swarmz_swarmz_studio` in logs and `RefreshMcpServers` RPCs.
- **Directory vs `name` invariant:** `README.md` instructs users to install into directory `swarmz` and explains that Antigravity `customization://<dir>` links key on the install directory name, never `plugin.json`'s `name` (and warns against `plugin://` links or hand-editing `config.json`).
- **`rules/AGENTS.md` frontmatter edge case:** Adding YAML frontmatter to plugin `rules/AGENTS.md` breaks plain-markdown rule expectations; omit frontmatter completely.
- **Non-executable or missing Node binary edge case:** `mcp_config.json` uses `"command": "node"` (requiring Node `>= 20` on `PATH`). `README.md` documents checking `node -v` and `scripts/doctor.mjs --check-plugin` validates Node `>= 20`.
- **Duplicate plugin collision edge case:** If both `~/.gemini/config/plugins/swarmz/` and `.agents/plugins/swarmz/` exist claiming `"name": "swarmz"`, first-discovered wins and the other is dropped silently. `README.md` calls out workspace vs global deduplication, and `P4-F06` detects duplicates.

#### 5. Acceptance Criteria & Verification Tests
- **AC-01:** `plugin.json` parses cleanly as strict JSON (no comments needed), contains only keys from the documented allowlist, has `"name": "swarmz"`, `"logo": "assets/logo.svg"`, and `suggestedPrompts.length === 3` with all non-empty strings.
- **AC-02:** `mcp_config.json` parses cleanly, exposes `mcpServers.swarmz_studio`, uses `${PLUGIN_ROOT}` and `${PLUGIN_DATA}`, and points to existing `daemon/mcp-bridge.mjs`.
- **AC-03:** `hooks.json` exists directly at repo/plugin root (no `hooks/hooks.json` duplicate) and all referenced `./scripts/hooks/*.mjs` files exist.
- **AC-04:** `rules/AGENTS.md` exists with no leading `---` YAML frontmatter and contains `.swarmz/` single-writer CLI guidance.
- **AC-05:** `assets/logo.svg` is valid SVG XML, square (`width === height >= 128`, `viewBox="0 0 128 128"`), transparent background, and has `~10%` visual margin.
- **AC-06:** `README.md` documents both CLI-first skill-only install and Antigravity plugin install without claiming Antigravity is required.
- **Automated Verification (executed in `P4-F06`):**
  - `node scripts/doctor.mjs --check-plugin` (asserts AC-01..AC-05)
  - `node --test tests/doctor.test.mjs` — cases: `valid plugin bundle passes --check-plugin`, `unknown plugin.json top-level key fails`, `suggestedPrompts != 3 warns/fails`, `nested hooks/hooks.json fails root check`, `logo.svg missing or < 128px fails`.
- **Manual Check:** Symlink repo root to `~/.gemini/config/plugins/swarmz/`, verify Antigravity discovers `Swarmz` with icon, 3 suggested prompts, `swarmz` skill, and `swarmz_swarmz_studio` MCP server (note: if clicking `customization://swarmz` shows "No plugin found", refresh/restart desktop UI cache).

---

### `P4-F02`: Thin MCP App Stdio Server Bridge

#### 1. Header & Metadata
- **Feature ID:** `P4-F02`
- **Title:** Thin MCP App Stdio Server Bridge (`daemon/mcp-bridge.mjs`)
- **Goal:** Implement a thin, audited `@modelcontextprotocol/ext-apps` + `@modelcontextprotocol/sdk` stdio MCP server that serves `ui://swarmz/app.html`, exposes `open_swarmz` for `aux_pane` (`hideFloatingComposer: true`) and `global` sidebar entrypoints with `{}` default input, and exposes 5 `visibility: ["app"]` tools delegating directly to the single-writer `.swarmz/` store (or healthy loopback daemon).
- **Traceability:** [ADR-001](../docs/06-decisions-adr.md#adr-001-cross-harness-cli-first-primary-target), [ADR-004](../docs/06-decisions-adr.md#adr-004-tiered-bidirectional-steering-without-in-browser-pty), [ADR-008](../docs/06-decisions-adr.md#adr-008-nodejs-20-esm-core--react--typescript--vite-studio), [ADR-010](../docs/06-decisions-adr.md#adr-010-security-invariant-for-remote--lan-read-only-mode), Risk **R3** (1 MiB `CallToolResult` cap, no teardown, ephemeral origin); [`04-swarmz-architecture.md`](../docs/04-swarmz-architecture.md) §6.1, §6.4, §6.5; [`02-interactive-ui-research.md`](../docs/02-interactive-ui-research.md) Part A.3 & Part C.
- **Dependencies:** `P1-F02` (`scripts/lib/state-store.mjs`), `P1-F04` (`scripts/lib/leases.mjs`, `worktree.mjs`), `P3-F01` (`daemon/auth.mjs`, control queue contract & `expected_revision` / `idempotency_key` invariants).
- **Parallelizable With:** `P4-F01`, `P4-F04`, `P4-F05`.

#### 2. Exact File Ownership & Module Interfaces
| Action | Exact Path | Responsibility / Exports |
| :--- | :--- | :--- |
| Create | `daemon/mcp-bridge.mjs` | Executable ESM stdio MCP server (`#!/usr/bin/env node`). Exports `createSwarmzMcpServer(options)` (for direct testability) plus `parseBridgeArgs(argv)`, `resolveSwarmzContext(opts)`, `readUiBundleHtml(htmlPath)`, `enforcePayloadBudget(obj, maxBytes)`, and CLI entrypoint when run directly. |
| Edit | `package.json` | Add `"mcp": "node daemon/mcp-bridge.mjs"` and `"test:p4"` scripts. Keep root `"dependencies": {}` strictly empty to preserve the `P1-F01` / `ADR-008` zero-dependency CLI core; place `@modelcontextprotocol/sdk`, `@modelcontextprotocol/ext-apps`, and `zod` exclusively in `optionalDependencies` (or `devDependencies`). |

#### Exact Resource & Tool Surface (`daemon/mcp-bridge.mjs`)

| Identifier | Visibility | `_meta` | Input Schema (Zod) | Return Contract |
| :--- | :--- | :--- | :--- | :--- |
| `ui://swarmz/app.html` | Resource | `{ ui: { prefersBorder: false } }` (default CSP `default-src 'none'`; no `connectDomains`) | URI `ui://swarmz/app.html` | `contents: [{ uri, mimeType: "text/html;profile=mcp-app", text }]` (strictly non-empty, `< 10 MiB`). |
| `open_swarmz` | `["model", "app"]` (omitted/both) | `{ ui: { resourceUri: "ui://swarmz/app.html" }, "com.google.antigravity/ui": { entrypoints: [{ type: "aux_pane", title: "Swarmz", hideFloatingComposer: true }, { type: "global", title: "Swarmz" }] } }` | `{ run_id?: string, workspace_path?: string, view?: enum("stage","workspace","kanban","graph"), focus_task_id?: string, focus_seq?: int }` (every arg optional; accepts `{}`) | `content`: compact model-readable run summary (no secrets/tokens). `structuredContent`: compact initial snapshot (`< 900 KiB` safe ceiling under 1 MiB cap) + `initial_view` / `focus_*` hints. |
| `swarmz_get_snapshot` | `["app"]` | `{ ui: { visibility: ["app"] } }` | `{ run_id?: string, workspace_path?: string }` | `structuredContent`: `{ manifest, tasks, agents, ui_state, latest_seq, capabilities: { read_only_remote, steering_enabled, ui_state_writable, ws_logs_enabled, has_repo, has_daemon, workspace_root }, warnings }`. |
| `swarmz_get_events` | `["app"]` | `{ ui: { visibility: ["app"] } }` | `{ since?: int>=0, beforeSeq?: int>0, limit?: int 1..200 (default 100), task_id?: string, actor?: string, workspace_path?: string }` | `structuredContent`: `{ events, latest_seq, has_more, next_cursor, parse_warning }`. Batch trims oldest/newest edge cleanly if serialized JSON approaches `900_000` bytes. |
| `swarmz_get_diff` | `["app"]` | `{ ui: { visibility: ["app"] } }` | `{ task_id: string, file?: string, offset?: int>=0 (default 0), max_bytes?: int 1..524288 (default 262144), include_verify_log?: bool (default true), log_tail_bytes?: int 1..65536 (default 16384), workspace_path?: string }` | `structuredContent`: `{ task_id, branch, files, out_of_lease, selected_file, chunk, offset, total_bytes, next_offset, has_more, verify_log_tail }`. |
| `swarmz_control` | `["app"]` | `{ ui: { visibility: ["app"] } }` | `{ action: enum("pause","resume","steer","approve","reject","redirect","raise_budget","kill","retry_from_checkpoint","requeue_orphan"), target?: { task_id?: string, agent?: string, gate_id?: string }, payload?: record, expected_revision?: int>=0, idempotency_key: string (min 1, max 128), workspace_path?: string }` | `structuredContent`: `{ ok, cmd_id, revision, deduplicated, conflict, current_revision?, error? }`. Records `source: "studio_mcp"`, `actor: "human"`. |
| `swarmz_save_ui_state` | `["app"]` | `{ ui: { visibility: ["app"] } }` | `{ state: record (serialized <= 65536 bytes), workspace_path?: string }` | `structuredContent`: `{ ok, saved_at, storage: "repo"|"plugin_data", byte_length }`. |

#### 3. Implementation Tasks (Ordered Checklist)
1. Parse CLI args (`--data-dir <path>`, `--workspace <path>`, `--ui-html <path>`, `--daemon-url <url>`) and env vars (`SWARMZ_UI_HTML`, `SWARMZ_DIR`, `PLUGIN_DATA`). Route **all** logging strictly to `console.error` / `process.stderr` — never write non-protocol text to `process.stdout`.
2. Implement `resolveSwarmzContext({ workspace_path })`: resolve `.swarmz/` under explicit `workspace_path`, then `SWARMZ_DIR`, then `process.cwd()`. When no `.swarmz/` exists yet (e.g., empty workspace launch from global sidebar), return a valid idle state (`has_repo: false`, `manifest: null`, `tasks: []`, `agents: []`, `latest_seq: 0`) so `open_swarmz({})` never crashes.
3. Implement `readUiBundleHtml(htmlPath)`: read `process.env.SWARMZ_UI_HTML` (fallback `${pluginRoot}/ui/dist/mcp/app.html`) **fresh on every `resources/read`** call (supports hot UI iteration without restarting the MCP server). Validate non-empty UTF-8 string and `Buffer.byteLength(text, "utf8") < 10 * 1024 * 1024`; return an explicit MCP resource error if missing, empty, or oversized.
4. Register resource `ui://swarmz/app.html` with MIME `text/html;profile=mcp-app`, server capability `resources: {}`, and `_meta: { ui: { prefersBorder: false } }` (keeping default strict `default-src 'none'` CSP with zero `connectDomains`).
5. Implement dual-backend store accessor:
   - Default direct path: use `scripts/lib/state-store.mjs` (`writer.lock` + atomic snapshot reads/writes + `expected_revision` CAS + `idempotency_key` dedup) so Studio works immediately even when no HTTP daemon is running.
   - Optional daemon path: when `--daemon-url` or `.swarmz/daemon.json` (`{ url, pid }`) points to a healthy `127.0.0.1` loopback daemon (with `.swarmz/daemon.token`), forward `swarmz_control` / `swarmz_save_ui_state` via `POST`/`PUT` Bearer-authenticated calls so a live daemon stays in sync and surfaces `403` cleanly if the daemon is running `--remote-readonly`.
6. Register `open_swarmz` with both `aux_pane` (`title: "Swarmz"`, `hideFloatingComposer: true`) and `global` (`title: "Swarmz"`) entrypoints. Ensure `open_swarmz({})` succeeds with zero arguments and trims `structuredContent` below `900_000` bytes (never inline full diffs or `verify.log` bodies inside `open_swarmz`).
7. Register all 5 `visibility: ["app"]` tools (`swarmz_get_snapshot`, `swarmz_get_events`, `swarmz_get_diff`, `swarmz_control`, `swarmz_save_ui_state`) using strict Zod schemas.
8. Enforce `realpath()` path containment inside `swarmz_get_diff`: resolve `repo_root`, `.swarmz/worktrees/<task-id>`, and `.swarmz/artifacts/<task-id>` via `fs.realpath()`; reject any `../` or symlink-escaping `file` or `task_id` with `isError: true` and message `"path outside allowed workspace/worktree root"`.
9. Enforce payload budgeting (`enforcePayloadBudget`) on `open_swarmz`, `swarmz_get_snapshot`, `swarmz_get_events`, and `swarmz_get_diff`: measure `Buffer.byteLength(JSON.stringify(structuredContent), "utf8")` and paginate/trim below `900_000` bytes (leaving comfortable margin under Antigravity's `1_048_576`-byte `CallToolResult` cap).
10. Connect `McpServer` to `StdioServerTransport`, handle `SIGINT` / `SIGTERM` / `stdin` EOF cleanly without leaving stale `writer.lock` files.

#### 4. Data Contracts & Edge Cases
- **10 MiB HTML cap:** `readUiBundleHtml()` strictly checks `< 10_485_760` bytes; if exceeded, throws descriptive error logged to `stderr` and returned as JSON-RPC error.
- **1 MiB `CallToolResult` cap:** Safe internal ceiling is `900_000` bytes. If a single event exceeds `900_000` bytes, truncate its `data.text` / `data.raw` preview, append `truncated: true`, and preserve `seq`, `ts`, `type`, `actor`, `task_id`, `refs`, and `provenance`.
- **`limit <= 200` enforcement:** `swarmz_get_events` schema rejects `limit > 200` or `limit < 1` via Zod validation error (never silently dumps an entire 10,000-line `events.jsonl`).
- **Torn trailing JSONL line:** Reuses `state-store.mjs` defensive reader; returns valid events plus `parse_warning: { byte_offset, message }` so Studio surfaces a degraded-stream badge.
- **Secrets hygiene:** Never include `daemon.token`, `Authorization` headers, or raw environment variables in `content` or `structuredContent` (the model reads `content`).
- **No-repo / empty workspace launch:** Opening `Swarmz` from the global sidebar when no `.swarmz/` exists returns `{ manifest: null, tasks: [], agents: [], capabilities: { has_repo: false, read_only_remote: false, steering_enabled: false, ui_state_writable: true, ws_logs_enabled: false }, latest_seq: 0 }` and persists UI state to `${PLUGIN_DATA}/ui-state.json`.
- **Conflict & duplicate handling:** `swarmz_control` with a duplicate `idempotency_key` returns `{ ok: true, deduplicated: true, cmd_id, revision }`; stale `expected_revision` returns `{ ok: false, conflict: true, current_revision, error: "revision_conflict" }` (does not crash or corrupt `control.jsonl`).
- **Read-only remote daemon:** If proxying to a daemon returning `403` (`read_only_remote`), `swarmz_control` returns `{ ok: false, error: "read_only_remote" }` and `capabilities.read_only_remote` becomes `true` (with `steering_enabled: false` and `ui_state_writable: false`).
- **`stdout` purity:** Any stray `console.log()` corrupts JSON-RPC framing; add a lint/test check asserting `stdout` contains only valid newline-delimited JSON-RPC frames.

#### 5. Acceptance Criteria & Verification Tests
- **AC-01:** `resources/read` for `ui://swarmz/app.html` returns `mimeType: "text/html;profile=mcp-app"`, non-empty HTML `< 10 MiB`, and `_meta.ui.prefersBorder === false`.
- **AC-02:** `tools/list` exposes `open_swarmz` with `aux_pane` (`hideFloatingComposer: true`, `title: "Swarmz"`) and `global` (`title: "Swarmz"`) entrypoints, and exposes all 5 app-only tools with `_meta.ui.visibility` strictly equal to `["app"]`.
- **AC-03:** `tools/call` on `open_swarmz` with `{}` arguments succeeds both in an initialized `.swarmz/` repo and in an empty directory with zero `.swarmz/` state.
- **AC-04:** `swarmz_get_events` rejects `limit: 201`, pages cleanly via `since`/`beforeSeq`, and stays `< 900_000` bytes even with oversized event payloads.
- **AC-05:** `swarmz_get_diff` pages a `> 1.5 MiB` synthetic diff across sequential `offset`/`next_offset` calls with every single `CallToolResult` strictly `< 1 MiB`, and returns `isError: true` for `../` and symlink-escape paths.
- **AC-06:** `swarmz_control` deduplicates repeated `idempotency_key`, returns `conflict: true` on stale `expected_revision`, and writes `source: "studio_mcp"` to `.swarmz/control.jsonl` and `events.jsonl`.
- **AC-07:** `swarmz_save_ui_state` rejects payloads `> 64 KiB`, persists atomically to `.swarmz/ui-state.json` (or `${PLUGIN_DATA}/ui-state.json` when no repo), and reloads identically via `swarmz_get_snapshot`.
- **Automated Verification (executed in `P4-F06`):**
  - `node --test tests/mcp-bridge.test.mjs` — cases: `initialize declares resources and tools`, `resources/read returns html with mcp-app mime and <10MiB`, `tools/list sets entrypoints and visibility:["app"]`, `open_swarmz accepts empty {} in repo and empty dir`, `swarmz_get_events enforces limit<=200 and <1MiB`, `swarmz_get_diff pages >1.5MiB diff and blocks path traversal`, `swarmz_control idempotency and revision conflict`, `swarmz_save_ui_state persists atomically and caps 64KiB`.

---

### `P4-F03`: Single-File MCP Studio Build & Host Client

#### 1. Header & Metadata
- **Feature ID:** `P4-F03`
- **Title:** Single-File MCP Studio Build & Host Client
- **Goal:** Configure the dual Vite build target producing a single self-contained, CSP-clean `ui/dist/mcp/app.html` (`< 10 MiB`) via `vite-plugin-singlefile`, and implement `ui/src/transport/mcp-client.ts` using `@modelcontextprotocol/ext-apps` to integrate live host theming, capability-gated `sendMessage`/`updateModelContext`, `com.google.antigravity/toggle-aux-pane` with `-32601` fallback, and eager `swarmz_save_ui_state` persistence.
- **Traceability:** [ADR-003](../docs/06-decisions-adr.md#adr-003-unified-4-view-swarmz-live-studio), [ADR-004](../docs/06-decisions-adr.md#adr-004-tiered-bidirectional-steering-without-in-browser-pty), [ADR-008](../docs/06-decisions-adr.md#adr-008-nodejs-20-esm-core--react--typescript--vite-studio), Risk **R3** (ephemeral storage, no teardown, CSP, 24 in-flight cap); [`04-swarmz-architecture.md`](../docs/04-swarmz-architecture.md) §6.1, §6.3, §6.4, §6.5; [`02-interactive-ui-research.md`](../docs/02-interactive-ui-research.md) Part A.3 & Part D.
- **Dependencies:** `P2-F02` (`ui/vite.config.ts`, `ui/src/main.tsx`, `ui/src/lib/theme.ts`), `P3-F03` (`ui/src/views/SteeringBar.tsx`, `ui/src/views/InspectorDrawer.tsx`), `P4-F02` (exact MCP tool names & schemas).
- **Parallelizable With:** None within Wave 2 (starts immediately once `P4-F02` schemas freeze; note `P4-F01`, `P4-F04`, `P4-F05` can finish concurrently in Wave 1).

#### 2. Exact File Ownership & Module Interfaces
| Action | Exact Path | Responsibility / Exports |
| :--- | :--- | :--- |
| Edit | `ui/vite.config.ts` | Support `mode === "mcp"` (or `BUILD_TARGET=mcp`) using `vite-plugin-singlefile` outputting `ui/dist/mcp/app.html` with `assetsInlineLimit: Infinity`, `cssCodeSplit: false`, single entry bundle, and zero external CDN/font references. Keep default `web` target outputting `ui/dist/web/` unchanged. |
| Edit | `ui/package.json` | Add `"build:mcp": "tsc --noEmit && vite build --mode mcp"`, plus dependencies `@modelcontextprotocol/ext-apps`, `zod`, and devDependency `vite-plugin-singlefile`. |
| Create | `ui/src/transport/mcp-client.ts` | Exports `StudioTransport` interface (shared with `sse-client.ts`), `McpHostCapabilities` (`{ canCallServerTool, canSendMessage, canUpdateModelContext, canOpenLinks, canToggleAuxPane }`), `isMcpAppEnvironment()`, `createMcpClient(callbacks)`. Wraps `App`, `applyDocumentTheme`, `applyHostStyleVariables` from `@modelcontextprotocol/ext-apps`. |
| Edit | `ui/src/main.tsx` | Auto-selects `createMcpClient(...)` when hosted inside an MCP App iframe (`window.parent !== window` + MCP host probe / build-target flag) vs `createSseTransport(...)` in standalone browser mode. Wires eager debounced `saveUiState()` on every filter/view/steering-draft mutation (`<= 250 ms` debounce + immediate flush on draft submit/view switch). |
| Edit | `ui/src/lib/theme.ts` | Adds `applyMcpHostTokens(vars, theme)` mapping standard MCP `--color-background-*`, `--color-text-*`, `--color-border-*`, `--color-ring-*`, and `--font-sans` tokens onto `--sw-*` semantic variables with full standalone fallbacks and luminance `data-theme="light"|"dark"` sync. |
| Edit | `ui/src/views/SteeringBar.tsx` | Adds optional props `capabilities?: McpHostCapabilities`, `onSendMessage?: (text: string, opts?: { target?: "current"|"new" }) => Promise<void>`, `onUpdateModelContext?: (blocks: ContextBlock[]) => Promise<void>`. Renders `Ask Host Agent` / `Attach Context` buttons **only** when `capabilities.canSendMessage` / `capabilities.canUpdateModelContext` are `true` (hidden in `global` sidebar & standalone browser). |
| Edit | `ui/src/views/InspectorDrawer.tsx` | Adds optional prop `onOpenInHostPane?: (absPath: string) => Promise<{ ok: boolean; fallback?: string }>` wired to `toggle-aux-pane` (`fileView`) in MCP App mode, keeping existing `"Open in tmux"` / copy-attach button intact. |

#### Exact `mcp-client.ts` Lifecycle & Interface
```ts
export interface McpHostCapabilities {
  canCallServerTool: boolean;
  canSendMessage: boolean;
  canUpdateModelContext: boolean;
  canOpenLinks: boolean;
  canToggleAuxPane: boolean; // optimistic until -32601 returned
}

export interface StudioMcpClient {
  connect(): Promise<McpHostCapabilities>;
  getSnapshot(opts?: { workspacePath?: string }): Promise<SnapshotPayload>;
  getEvents(opts: { since?: number; beforeSeq?: number; limit?: number; taskId?: string; actor?: string }): Promise<EventsPage>;
  getDiff(opts: { taskId: string; file?: string; offset?: number; maxBytes?: number; includeVerifyLog?: boolean }): Promise<DiffPage>;
  sendControl(cmd: ControlCommand): Promise<ControlResponse>;
  saveUiState(state: PersistedUiState): Promise<void>;
  sendMessage(text: string, opts?: { target?: "current" | "new" }): Promise<{ conversationId?: string }>;
  updateModelContext(blocks: Array<{ type: "text"; text: string; label?: string; description?: string; groupLabel?: string }>): Promise<void>;
  openFileInAuxPane(filePath: string): Promise<{ ok: boolean; unsupported?: boolean }>;
  openExternalLink(url: string): Promise<void>;
  dispose(): void;
}
```

#### 3. Implementation Tasks (Ordered Checklist)
1. Configure `ui/vite.config.ts` with conditional `mode === "mcp"`: enable `viteSingleFile({ removeViteModuleLoader: true })`, set `build: { outDir: "dist/mcp", emptyOutDir: true, assetsInlineLimit: 100_000_000, cssCodeSplit: false, inlineDynamicImports: true }`, and ensure output filename is strictly `ui/dist/mcp/app.html` (no sidecar `.js`/`.css` chunks left behind). Confirm `npm --prefix ui run build` still outputs multi-file `ui/dist/web/`.
2. Add `"build:mcp"` script to `ui/package.json` and install `@modelcontextprotocol/ext-apps`, `vite-plugin-singlefile`, and `zod`.
3. Implement `ui/src/transport/mcp-client.ts` using `App`, `applyDocumentTheme`, and `applyHostStyleVariables` from `@modelcontextprotocol/ext-apps` (never hand-write a `postMessage` JSON-RPC bridge):
   - Instantiate `const app = new App({ name: "Swarmz Live Studio", version: "0.1.0" }, {});`.
   - **Critical ordering:** Register **all** event handlers (`app.ontoolinput`, `app.ontoolresult`, `app.ontoolcancelled`, `app.onhostcontextchanged`) **before** awaiting `app.connect()` (`ui/initialize` + `ui/notifications/initialized` handshake) so zero host notifications are missed during startup.
   - After `await app.connect()` resolves, read `app.getHostContext()` and immediately apply `applyDocumentTheme(ctx.theme)`, `applyHostStyleVariables(ctx.styles.variables)`, and `applyMcpHostTokens(ctx.styles.variables, ctx.theme)`.
   - Read `app.getHostCapabilities()` to derive exact `McpHostCapabilities` (`serverTools`, `message`, `updateModelContext`, `openLinks`).
4. Implement an in-flight RPC concurrency queue inside `mcp-client.ts` capping simultaneous `app.callServerTool()` calls at `<= 16` (comfortably below Antigravity's `24` in-flight limit), aborting stale event/diff fetches when switching tasks or closing view.
5. Implement adaptive incremental refresh loop (since MCP App default CSP blocks `fetch`/`EventSource`): poll `swarmz_get_events({ since: lastSeq, limit: 200 })` at `1000 ms` while visible and active, backing off to `15_000 ms` when idle/done and `60_000 ms` when `document.hidden === true` (matching `swarm_board` keepalive hygiene). Refresh snapshot metadata when task/agent status events arrive.
6. Implement `openFileInAuxPane(filePath)`: convert POSIX/Windows path to RFC-8089 `file://` URI, call `app.request({ method: "com.google.antigravity/toggle-aux-pane", params: { tabType: "fileView", uri } }, z.object({ isError: z.boolean().optional() }).passthrough())`. Catch JSON-RPC error code **`-32601`** (method not found on non-Antigravity hosts) to flip `canToggleAuxPane = false` cleanly and fall back to inline `InspectorDrawer` diff viewing; handle `{ isError: true }` (e.g., `global` sidebar has no side pane) with a calm inline toast without throwing.
7. Implement `openExternalLink(url)` gating to `http:` / `https:` URLs via `app.openLink()` (with `browserView` optional attempt falling back to `app.openLink()` on `isError: true` or `-32601`).
8. Implement eager `saveUiState(state)` persistence: **never** call `localStorage` or `IndexedDB` in MCP mode. Persist `active_view`, `filters`, `graph_mode`, `inspector_task_id`, and `steering_drafts` eagerly via `swarmz_save_ui_state` on change (`250 ms` debounce for typing, immediate flush on view switch / tab blur / control submit), keeping state strictly `< 64 KiB`.
9. Wire `ui/src/main.tsx`, `ui/src/views/SteeringBar.tsx`, `ui/src/views/InspectorDrawer.tsx`, and `ui/src/lib/theme.ts`:
   - In `main.tsx`, apply `open_swarmz` `initial_view` / `focus_task_id` / `focus_seq` hints from `ontoolresult`, hydrate saved `ui_state` from snapshot, and render `Read-Only Remote View` badge whenever `capabilities.read_only_remote === true`.
   - In `SteeringBar.tsx`, hide `sendMessage` and `updateModelContext` controls completely when absent from `McpHostCapabilities` (such as Antigravity `global` sidebar); keep `pause/resume/steer/approve/reject/kill` working through `swarmz_control` on **both** `aux_pane` and `global`.
   - On `updateModelContext`, invoke **only** on explicit user button click (never automatically in the background), attaching concise labeled pills via `_meta: { "com.google.antigravity/ui": { label, description, group: { label: "Swarmz" } } }`.
   - Keep `NarratorFrameHost` (`P2-F03`) `srcdoc` sandbox unchanged (`sandbox="allow-scripts"`, strict CSP) so nested narrator HTML works safely inside the single-file bundle.

#### 4. Data Contracts & Edge Cases
- **Handler registration order invariant:** `ontoolinput` / `ontoolresult` / `ontoolcancelled` / `onhostcontextchanged` MUST execute synchronously **before** `await app.connect()`. Registering after `connect()` silently drops initial tool payload and leaves a blank screen.
- **No-teardown invariant:** Antigravity never emits `ui/resource-teardown` and aborts in-flight `tools/call` on close/reload. Every steering draft and filter change must persist eagerly via `swarmz_save_ui_state`.
- **Ephemeral storage invariant:** Wrap any standalone-mode `localStorage` access behind `!isMcpMode` guards so opaque-origin iframes never throw `SecurityError`.
- **24 in-flight RPC ceiling:** Queue caps concurrent `callServerTool` at `16`; if a call aborts on reload, ignore `AbortError` silently without flashing an error banner.
- **Zero external URLs CSP invariant:** `ui/dist/mcp/app.html` must contain zero `<script src="http...">`, `<link href="http...">`, external `@import url(...)`, or external `font-face` URLs — only inlined JS/CSS and `data:`/`blob:` URIs so default `default-src 'none'` CSP passes cleanly.
- **Bundle size invariant:** Target `< 2 MiB`; hard ceiling `< 10 MiB` (`10_485_760` bytes). Check gzip/raw byte sizes on build.
- **Global view capability mismatch:** In Antigravity `global` sidebar, `app.getHostCapabilities()` omits `message` and `updateModelContext`; buttons MUST be hidden (not merely disabled/broken).
- **Host theme token fallbacks:** Every CSS rule consuming `--color-*` or `--sw-*` includes standalone fallback values so missing host tokens never yield transparent text or invisible borders.
- **GIF89a export download restriction:** Reuse `swarm_board`'s fallback pattern inside MCP iframes when `allow-downloads` is restricted — display preview/copy modal with `data:`/`blob:` image preview rather than silently failing `<a download>`.

#### 5. Acceptance Criteria & Verification Tests
- **AC-01:** `npm --prefix ui run build:mcp` exits `0` with zero TypeScript errors and outputs a single self-contained `ui/dist/mcp/app.html` `< 10 MiB` containing zero external `http(s)://` script/stylesheet/font/image asset references.
- **AC-02:** `npm --prefix ui run build` (standalone web target) continues to exit `0` and output `ui/dist/web/` unaffected.
- **AC-03:** `mcp-client.ts` registers `ontoolinput`, `ontoolresult`, `ontoolcancelled`, and `onhostcontextchanged` strictly before `await app.connect()`, applies `applyHostStyleVariables` + `applyDocumentTheme` on startup and on every `onhostcontextchanged`.
- **AC-04:** `sendMessage` and `updateModelContext` buttons are absent when capabilities omit `message`/`updateModelContext` (simulating `global` view) and present when enabled (simulating `aux_pane`).
- **AC-05:** `toggle-aux-pane` handles `-32601` gracefully without throwing and handles `{ isError: true }` with non-blocking toast fallback.
- **AC-06:** Steering drafts and view filters persist eagerly via `swarmz_save_ui_state` with zero `localStorage` calls in MCP mode.
- **AC-07:** In-flight `callServerTool` concurrency never exceeds `16` even during rapid view switching + diff paging.
- **Automated Verification (executed in `P4-F06`):**
  - `npm --prefix ui run build:mcp && npm --prefix ui run build`
  - `node --test tests/mcp-bundle.test.mjs` — cases: `app.html exists as single output file`, `app.html size < 10 MiB`, `zero external http(s) script/link/css-url tags`, `zero unguarded localStorage calls in mcp-client`, `handlers registered before app.connect() assertion`.

---

### `P4-F04`: Secondary Antigravity Native Swarm Adapter

#### 1. Header & Metadata
- **Feature ID:** `P4-F04`
- **Title:** Secondary Antigravity Native Swarm Adapter (`scripts/lib/adapters/antigravity-swarm.mjs`)
- **Goal:** Provide the clean bidirectional mapping layer bridging `.swarmz/` tasks, agents, events, and `control.jsonl` steering commands ↔ Antigravity's native `swarm` primitives (`add`, `post_message`, `swarm_wait`, `status`, `model`, `kill`) with `workspace: "share" | "branch" | "inherit"` isolation mapping and quota-exhaustion model switching.
- **Traceability:** [ADR-001](../docs/06-decisions-adr.md#adr-001-cross-harness-cli-first-primary-target), [ADR-005](../docs/06-decisions-adr.md#adr-005-isolated-git-worktrees--file-leases--human-merge-gate), [ADR-007](../docs/06-decisions-adr.md#adr-007-soft-warn-hard-auto-pause-budget--role-based-routing); [`04-swarmz-architecture.md`](../docs/04-swarmz-architecture.md) §3.4 ("Runtime Adapters"), §4.4; [`05-implementation-roadmap.md`](../docs/05-implementation-roadmap.md) Phase 4.
- **Dependencies:** `P1-F02` (`state-store.mjs`), `P1-F05` (`scripts/lib/adapters/base.mjs` adapter interface contract), `P3-F05` (quota `429` detection pattern).
- **Parallelizable With:** `P4-F01`, `P4-F02`, `P4-F05`.

#### 2. Exact File Ownership & Module Interfaces
| Action | Exact Path | Responsibility / Exports |
| :--- | :--- | :--- |
| Create | `scripts/lib/adapters/antigravity-swarm.mjs` | Implements `Adapter` interface (`id: "antigravity-swarm"`, `priority: "secondary"`). Pure, side-effect-injectable mapping engine (works both live from an Antigravity coordinator script and deterministically under `node --test`). |

Exported API:
```js
export const ADAPTER_ID = "antigravity-swarm";
export function mapIsolationToWorkspace(isolationMode, role); // "branch"|"worktree" -> "branch", "share" -> "share", readers/verifiers -> "inherit"
export function buildSwarmAddPayload(task, roleBrief, opts);  // { action: "add", name, brief, workspace, model? }
export function normalizeMemberName(rawName);                 // lowercase [a-z0-9-_], starts w/ alnum, <=24 chars, never "all"|"coordinator"|"coordinator-*"
export function ingestBoardPost(store, post, opts);           // maps native {seq, agent, text, time, kind} -> .swarmz/events.jsonl + agent update
export function syncRosterStatus(store, statusList, opts);    // maps native swarm{status} -> .swarmz/agents/<name>.json heartbeat/status/error
export function translateControlToSwarmAction(cmd, agentRec); // maps .swarmz/control.jsonl cmd -> native swarm/post_message descriptor(s)
export function detectQuotaAndPlanModelSwitch(text, agentRec, fallbackModels); // returns { matched, action: { action: "model", name, model, reason } | null }
export function createAntigravitySwarmAdapter(deps);          // conforms to scripts/lib/adapters/base.mjs
```

#### 3. Implementation Tasks (Ordered Checklist)
1. Extend/implement the `base.mjs` adapter contract with `id: "antigravity-swarm"`, `capabilities: { isolation: ["inherit", "share", "branch"], steering: ["next_turn", "immediate_mention"], telemetry: "steps_only", supportsModelSwitch: true, supportsWorktreeAttach: false }`.
2. Implement `normalizeMemberName(rawName)`: enforce Antigravity native `swarm` naming rules (lowercase, starts with `[a-z0-9]`, only `[a-z0-9-_]`, max `24` chars, reject/prefix reserved names `"all"`, `"coordinator"`, and `"coordinator-*"`). Throw descriptive error if unnormalizable.
3. Implement `mapIsolationToWorkspace(isolationMode, role)`:
   - Read-only roles (`researcher`, `verifier`, `monitor`) → `"inherit"` (no wasted working copy).
   - Code-writing tasks with `isolation.mode === "branch"` or `"worktree"` → `"branch"` (isolated clone).
   - Explicit `"share"` → `"share"` (shared repo working copy).
   - Never pass unsupported mode names.
4. Implement `buildSwarmAddPayload(task, roleBrief, opts)`: construct concise, self-contained brief (native workers start fresh and see zero coordinator history) embedding: owned files/`leases`, forbidden files, verification command, exact `#seq` / `completion.json` reporting instructions, and `@<coordinator-or-peer>` handoff rule. Omit `model` when `opts.model` is unset (defaults to coordinator's own model); include only when role-tiered routing explicitly pins one.
5. Implement `ingestBoardPost(store, post, opts)`:
   - Deduplicate by native post `seq` (track `native_seq` inside `event.data.native_seq` so re-syncing board feed is idempotent).
   - Parse `@mentions`, `[done]` handoff marker, `#<n>` citation refs (mapping native refs via lookup table if diverged), and optional `artifact_path`.
   - Record provenance strictly as `"agent"` for prose body (`type: "board_post"`) and `"system"` only for hard state transitions (`task_claimed`, `task_done`, `stall_alert`).
   - Run `detectQuotaAndPlanModelSwitch` on post text; if matched, emit `hitl_requested` (`gate_type: "quota_exceeded"`) + recommended model switch descriptor (never auto-kill).
6. Implement `syncRosterStatus(store, statusList, opts)`: translate Antigravity states (`waiting` → `"idle"` / `"waiting_on_human"` if holding open `hitl_gate`, `working` → `"running"`, `stopped` → `"paused"`, `killed` → `"killed"`) into `.swarmz/agents/<name>.json` preserving `handle: { adapter: "antigravity-swarm", conversation_id, pid: null, tmux_pane: null }` and updating `heartbeat_at`.
7. Implement `translateControlToSwarmAction(cmd, agentRec)` for every `.swarmz/control.jsonl` action:
   - `pause` → `post_message` `@<name> [control:pause] Pause after current step and park on swarm_wait.`
   - `resume` → `post_message` `@<name> [control:resume] Resume task <task_id>.`
   - `steer` → `post_message` `@<name> [control:steer] <instruction>` (with `timing: "next_turn"` note).
   - `redirect` → `post_message` `@<name> [control:redirect] <instruction> (supersedes prior brief).`
   - `approve` → record `control_applied` + `post_message` `@<target-or-coordinator> [control:approve] Gate <gate_id> approved for <task_id>.`
   - `reject` → `post_message` `@<name> [control:reject] Gate <gate_id> rejected: <reason>.`
   - `raise_budget` → emit updated policy notice (no native kill/respawn).
   - `kill` → return `{ action: "kill", name, warnDirtyWorktree: true, requireLandCheck: true }` (never silently delete a `share`/`branch` workspace containing uncommitted work — check `dirty_files` first!).
   - `retry_from_checkpoint` / `requeue_orphan` → emit `post_message` waking replacement/idle member (or return `add` descriptor if original member is `killed`).
   - Support explicit model switch action payload (`cmd.payload.switch_model`) → `{ action: "model", name, model, reason }` (never `kill` + `add`!).
8. Ensure every outgoing `post_message` obeys native wakeup discipline: `@<target>` only for the actor who must wake next (never `@coordinator` CC noise on peer handoffs).

#### 4. Data Contracts & Edge Cases
- **Never `kill` + `add` on quota exhaustion:** Quota/capacity errors trigger `swarm{action: "model", name, model}` preserving conversation history; `kill` is reserved solely for explicit human confirmation or completed/integrated workers.
- **Dirty `share`/`branch` workspace protection:** `kill` permanently deletes a worker's `share`/`branch` working copy. `translateControlToSwarmAction` must attach `requireLandCheck: true` and `dirty_files` warning whenever `isolation.mode !== "inherit"` ([ADR-005](../docs/06-decisions-adr.md#adr-005-isolated-git-worktrees--file-leases--human-merge-gate)).
- **Idempotent board mirroring:** Re-ingesting the same native board range (`since=0` after coordinator restart) must produce **zero** duplicate `.swarmz/events.jsonl` entries (dedup key: `antigravity_native_seq:<seq>`).
- **Name validation edge cases:** Reject `"coordinator"`, `"coordinator-1"`, `"all"`, strings `> 24` chars, leading hyphens/underscores, or uppercase/spaces unless deterministically sanitized by `normalizeMemberName()`.
- **Model telemetry degradation:** Native `swarm` board posts do not expose token/cost counts; adapter explicitly reports `telemetry_mode: "steps_only"` unless host transcript metrics are supplied externally.
- **Deadlock / parked-on-human distinction:** A native member in `waiting` state while owning an open `hitl_gate` maps to `waiting_on_human` (never `stalled`).
- **`[done]` prose without verification:** An agent posting `[done]` in board prose triggers an `artifact_handoff` / `board_post` event only — it **never** transitions task status straight to `done` (task moves to `verifying` awaiting check exit code + verifier gate per [ADR-006](../docs/06-decisions-adr.md#adr-006-dual-verification-gate--bounded-auto-repair)).

#### 5. Acceptance Criteria & Verification Tests
- **AC-01:** `normalizeMemberName` guarantees valid Antigravity roster names (`^[a-z0-9][a-z0-9-_]{0,23}$`, excluding `all` and `coordinator*`).
- **AC-02:** `mapIsolationToWorkspace` routes read-only roles to `"inherit"`, writers to `"branch"`, and explicit shares to `"share"`.
- **AC-03:** Re-ingesting the same native board feed twice emits zero duplicate events in `.swarmz/events.jsonl`.
- **AC-04:** Native `[done]` prose never transitions a task to `done` without passing verification; it emits `provenance: "agent"` `board_post`.
- **AC-05:** All 10 `control.jsonl` actions translate cleanly into native descriptors; `kill` flags `requireLandCheck: true` for non-`inherit` workspaces; quota errors recommend `action: "model"` (never `kill` + `add`).
- **AC-06:** `waiting` member owning an open `hitl_gate` records `waiting_on_human` and never triggers false stall alerts.
- **Automated Verification (executed in `P4-F06`):**
  - `node --test tests/antigravity-adapters.test.mjs` — swarm cases: `normalizeMemberName enforces rules and reserved names`, `mapIsolationToWorkspace routes readers vs writers`, `ingestBoardPost deduplicates native_seq and keeps agent provenance`, `native [done] post does not mark task done`, `translateControlToSwarmAction covers all 10 actions and flags kill land-check`, `detectQuotaAndPlanModelSwitch returns model switch action not kill`.

---

### `P4-F05`: Safe Antigravity `run_workflow` & Subagent Adapters

#### 1. Header & Metadata
- **Feature ID:** `P4-F05`
- **Title:** Safe Antigravity `run_workflow` & Subagent Adapters (`scripts/lib/adapters/antigravity-workflow.mjs`)
- **Goal:** Provide safe, fault-isolated Antigravity `run_workflow` Python script generation/result-ingestion and `invoke_subagent` brief/lease/result helpers that explicitly mitigate two native `run_workflow` traps: (1) fail-fast `parallel()` destroying healthy sibling branches and ephemeral `share`/`branch` workspaces deleted on exit, and (2) post-turn-only `max_tokens` enforcement (recording `0` tokens on failed/cancelled/timed-out runs).
- **Traceability:** [ADR-001](../docs/06-decisions-adr.md#adr-001-cross-harness-cli-first-primary-target), [ADR-005](../docs/06-decisions-adr.md#adr-005-isolated-git-worktrees--file-leases--human-merge-gate), [ADR-006](../docs/06-decisions-adr.md#adr-006-dual-verification-gate--bounded-auto-repair), [ADR-007](../docs/06-decisions-adr.md#adr-007-soft-warn-hard-auto-pause-budget--role-based-routing), Risk **R4** (`cache_read_tokens` burn) & Risk **R5** (`run_workflow` fail-fast); [`04-swarmz-architecture.md`](../docs/04-swarmz-architecture.md) §3.4; [`05-implementation-roadmap.md`](../docs/05-implementation-roadmap.md) Phase 4.
- **Dependencies:** `P1-F02` (`state-store.mjs`), `P1-F03` (`dag.mjs` wave & `blocked_upstream`), `P1-F04` (`leases.mjs` disjoint-lease check), `P1-F05` (`scripts/lib/adapters/base.mjs`).
- **Parallelizable With:** `P4-F01`, `P4-F02`, `P4-F04`.

#### 2. Exact File Ownership & Module Interfaces
| Action | Exact Path | Responsibility / Exports |
| :--- | :--- | :--- |
| Create | `scripts/lib/adapters/antigravity-workflow.mjs` | Implements safe `run_workflow` Python script generator, branch/patch preservation contract, external retry/wall-time/budget guard wrapper, result ingestor into `.swarmz/`, plus `invoke_subagent` brief/lease validator & result normalizer. |

Exported API:
```js
export const WORKFLOW_ADAPTER_ID = "antigravity-workflow";
export const SUBAGENT_ADAPTER_ID = "antigravity-subagent";

// Safe run_workflow Python generator & ingestion
export function generateSafeWorkflowScript(tasks, manifestPolicy, opts); // returns valid Python 3.8+ source string
export function ingestWorkflowResults(store, workflowOutput, opts);      // records per-branch ok/error, tokens (incl. cache_read_tokens), patches, blocked_upstream
export function computeExternalBudgetEnvelope(policy, attemptState);     // { maxTokens, maxAgents, maxSeconds, remainingWallSeconds, allowRetry }
export function verifyPreservedPatchArtifacts(artifactsDir, results);    // confirms git patch/branch ref recorded for every edited sibling branch

// invoke_subagent adapter helpers
export function buildSubagentDispatch(task, activeTasks, opts);          // validates disjoint leases before concurrent shared-tree dispatch
export function ingestSubagentResult(store, taskId, rawResult, opts);    // normalizes finish output -> artifact + verification queue

export function createAntigravityWorkflowAdapter(deps);                  // conforms to base.mjs
export function createAntigravitySubagentAdapter(deps);                  // conforms to base.mjs
```

#### 3. Implementation Tasks (Ordered Checklist)
1. Implement `computeExternalBudgetEnvelope(policy, attemptState)`:
   - Compute `remainingTokens = Math.max(0, max_total_tokens - spent_total_tokens)` (counting `input_tokens + output_tokens + cache_read_tokens`!).
   - Compute `remainingWallSeconds = Math.max(0, max_wall_seconds - elapsed_seconds)`.
   - Compute `allowRetry = attemptState.attempts < (task.max_attempts ?? default_max_attempts)` **and** `remainingWallSeconds > minRetryMarginSeconds` **and** `remainingTokens > 0`.
   - Enforce `max_agents` cap per wave matching `policy.max_concurrency` so `with_budget` always sets `max_tokens`, `max_agents`, and `max_seconds` together (never `max_tokens` alone!).
2. Implement `generateSafeWorkflowScript(tasks, manifestPolicy, opts)` emitting clean Python 3.8+ compatible with Antigravity `run_workflow`:
   - Group tasks by `wave` (`dag.mjs` wave order) and run each wave sequentially (`phase(f"Wave {w}")`).
   - Inside each wave, execute branches concurrently using `asyncio.gather` / per-item `try ... except Exception` wrapper **inside** each `parallel()` callback (with explicit `except BudgetExceeded: raise` **before** `except Exception` so enclosing `with_budget` cancellations unwind properly and are never swallowed!).
   - Never catch `BaseException` or `asyncio.CancelledError` inside branch wrappers.
   - Wrap wave execution in `with_budget(run_wave, max_tokens=..., max_agents=..., max_seconds=...)` passing a callable (not an eagerly constructed coroutine/agent) so every child `agent()` stays bound to the budget scope.
   - Embed a strict **patch/branch preservation instruction** in every writer agent prompt and JSON result `schema`: before calling `finish`, each writer operating in ephemeral `workspace="branch"` or `"share"` MUST export `git diff HEAD` (or committed patch via `git format-patch <base_commit>..HEAD`) and/or push a named local/remote branch ref (`swarmz/<run-id>/<task-id>`) so zero edits vanish when the ephemeral workspace is deleted on agent exit.
   - Return structured per-task result envelope: `{ task_id, status: "ok"|"error"|"budget_exceeded", summary, patch_text, patch_path, branch_ref, changed_files, verify_exit_code, tokens: { input_tokens, output_tokens, cache_read_tokens, total_tokens }, error }`.
   - Emit external per-attempt wall-time guard (`timeout=per_attempt_seconds`) and track `failed_with_zero_reported_tokens: true` whenever a branch fails/times out with `tokens_used(...)["total_tokens"] == 0`.
   - Pass role-tiered `model` values strictly from Antigravity's documented tiers (`"inherit"`, `"flash_lite"`, `"flash"`, `"pro"`).
3. Implement `ingestWorkflowResults(store, workflowOutput, opts)`:
   - For each branch result with `status === "ok"`: write `.patch` file under `.swarmz/artifacts/<task-id>/branch.patch` (if `patch_text` present), record `completion.json`, run out-of-lease audit against `changed_files`, emit `diff_updated` + `usage_snapshot` (explicitly logging `cache_read_tokens`), and transition task to `verifying` (never straight to `done`).
   - For each branch result with `status === "error"` or `"budget_exceeded"`: preserve all sibling `"ok"` patches, record `tokens_unreported_on_failure: true` when `total_tokens === 0`, apply fault-domain isolation marking **only** transitive dependents as `blocked_upstream` (`dag.mjs`), and trigger `repair` (if `allowRetry`) or `hitl_gate`.
4. Implement `verifyPreservedPatchArtifacts(artifactsDir, results)`: verify every writer branch returning `changed_files.length > 0` produced a non-empty `patch_path` on disk or a valid `branch_ref` string; flag any missing patch as `patch_lost_warning` so it surfaces immediately in Swarmz Live Studio.
5. Implement `buildSubagentDispatch(task, activeTasks, opts)` for `invoke_subagent`:
   - Before allowing concurrent writes on a shared tree (`isolation.mode === "inherit"`), call `leases.mjs` overlap check against all currently active tasks. Reject overlapping writers with a clear error recommending serialization or isolated worktree preparation.
   - Return structured prompt + allowed/forbidden leases + verification rubric + `completion.json` output contract.
6. Implement `ingestSubagentResult(store, taskId, rawResult, opts)`: extract summary, artifact path, changed files, step count (`telemetry_mode: "steps_only"` if tokens absent), audit out-of-lease edits, and transition task to `verifying` (or `repair` / `hitl_gate` on failure).

#### 4. Data Contracts & Edge Cases
- **`BudgetExceeded` unwinding invariant:** Generated Python scripts **always** write:
  ```python
  except BudgetExceeded:
      raise
  except Exception as exc:
      return {"task_id": task_id, "status": "error", "error": str(exc), ...}
  ```
  Never write bare `except:` or `except BaseException:` or `except asyncio.CancelledError:` inside branch helpers.
- **`with_budget` callable invariant:** Pass `async def run_wave(scope): ...` (a callable) to `with_budget(...)`, never an already-invoked `parallel(...)` object created outside the budget scope.
- **Zero-token failure accounting:** Antigravity `run_workflow` reports `0` tokens on failed, cancelled, or timed-out runs. `ingestWorkflowResults` never treats `0` as "free retries" — it deducts wall-time elapsed and increments `attempts` unconditionally toward `max_attempts`.
- **`cache_read_tokens` inclusion:** `total_tokens === input_tokens + output_tokens + cache_read_tokens` is validated on ingest; if missing or smaller than the sum, recompute defensively.
- **Ephemeral workspace teardown invariant:** Writers in `"branch"`/`"share"` MUST return `patch_text` or persist `patch_path`/`branch_ref` before exiting `finish`. Note that `git` paths returned by an isolated agent should be validated before writing locally (`verifyPreservedPatchArtifacts` + `realpath()` containment).
- **Non-fail-fast sibling preservation:** If task `t1` fails in Wave 1 while `t2` succeeds, `t2`'s patch is preserved in `.swarmz/artifacts/t2/branch.patch`, `t2` proceeds to `verifying`, and only `t1`'s transitive dependents become `blocked_upstream`.
- **Subagent lease guard:** `buildSubagentDispatch` throws `LeaseOverlapError` when two concurrent `inherit`-mode `invoke_subagent` writers declare overlapping globs.
- **Model tier allowlist:** `generateSafeWorkflowScript` rejects invalid `run_workflow` model tiers outside `["inherit", "flash_lite", "flash", "pro"]`.

#### 5. Acceptance Criteria & Verification Tests
- **AC-01:** Generated Python script passes `python3 -m py_compile` (when `python3` is installed) and contains `with_budget(`, callable wave function, `max_tokens=`, `max_agents=`, `max_seconds=`, `except BudgetExceeded: raise` **before** `except Exception`, and zero `except BaseException` / `except asyncio.CancelledError`.
- **AC-02:** Every writer task schema in generated Python requires `patch_text`/`patch_path`/`branch_ref` and `changed_files` fields so ephemeral teardown never loses code silently.
- **AC-03:** `ingestWorkflowResults` preserves sibling `"ok"` patches when another sibling fails, marks only transitive dependents `blocked_upstream`, writes `.swarmz/artifacts/<task-id>/branch.patch`, and logs `cache_read_tokens` in `usage_snapshot`.
- **AC-04:** Failed/timed-out branches reporting `0` tokens increment `attempts` and deduct elapsed wall-time so external retry cap triggers `hitl_gate` after `max_attempts`.
- **AC-05:** `buildSubagentDispatch` blocks overlapping concurrent `inherit`-mode writers and allows disjoint writers or read-only tasks.
- **AC-06:** `verifyPreservedPatchArtifacts` flags any writer claiming `changed_files.length > 0` without a non-empty patch or `branch_ref`.
- **Automated Verification (executed in `P4-F06`):**
  - `node --test tests/antigravity-adapters.test.mjs` — workflow & subagent cases: `generateSafeWorkflowScript emits valid Python passing py_compile`, `BudgetExceeded re-raised before except Exception`, `with_budget sets max_tokens + max_agents + max_seconds with callable`, `ingestWorkflowResults preserves healthy sibling patch and isolates blocked_upstream`, `zero-token failure still increments attempts toward max_attempts`, `cache_read_tokens included in total_tokens`, `verifyPreservedPatchArtifacts detects missing patch`, `buildSubagentDispatch rejects overlapping inherit leases`.

---

### `P4-F06`: End-to-End Cross-Harness & Antigravity Verification Suite

#### 1. Header & Metadata
- **Feature ID:** `P4-F06`
- **Title:** End-to-End Cross-Harness & Antigravity Verification Suite
- **Goal:** Extend `scripts/doctor.mjs` with `--check-plugin` validation covering the entire Phase 4 bundle, ship automated integration tests for MCP stdio JSON-RPC, single-file bundle size/CSP invariants, and native adapters, finalize `skills/swarmz/references/adapters.md`, and execute structured manual smoke runbooks for both **CLI-first standalone** and **Antigravity `aux_pane` / `global`** modes.
- **Traceability:** [ADR-001](../docs/06-decisions-adr.md#adr-001-cross-harness-cli-first-primary-target), [ADR-008](../docs/06-decisions-adr.md#adr-008-nodejs-20-esm-core--react--typescript--vite-studio), [ADR-009](../docs/06-decisions-adr.md#adr-009-v1-full-extended-scope), [ADR-010](../docs/06-decisions-adr.md#adr-010-security-invariant-for-remote--lan-read-only-mode), Risks **R1**, **R3**, **R5**, **R7**, **R9**; [`04-swarmz-architecture.md`](../docs/04-swarmz-architecture.md) §2, §5.5, §6.4–6.5; [`05-implementation-roadmap.md`](../docs/05-implementation-roadmap.md) Phase 4 & Cross-Phase Verification Matrix.
- **Dependencies:** `P3-F06` (`scripts/doctor.mjs`, `tests/doctor.test.mjs`), `P4-F01`, `P4-F02`, `P4-F03`, `P4-F04`, `P4-F05`.
- **Parallelizable With:** None (Wave 3 final verification gate).

#### 2. Exact File Ownership & Module Interfaces
| Action | Exact Path | Responsibility / Exports |
| :--- | :--- | :--- |
| Edit | `scripts/doctor.mjs` | Add `--check-plugin` (and `--plugin-root <dir>`, `--check-bundle`, `--json`) checking `plugin.json` strict keys + 3 `suggestedPrompts`, `mcp_config.json` `swarmz_studio` + `${PLUGIN_ROOT}`/`${PLUGIN_DATA}`, root `hooks.json` placement (no `hooks/hooks.json`), `rules/AGENTS.md` (no frontmatter), `assets/logo.svg` (`>=128x128` square SVG), duplicate `swarmz` plugin detection across workspace `.agents/plugins/` & global `~/.gemini/config/plugins/`, and optional `ui/dist/mcp/app.html` size/CSP check. |
| Create | `tests/mcp-bridge.test.mjs` | Spawns `daemon/mcp-bridge.mjs` as a real stdio subprocess and validates JSON-RPC 2.0 `initialize`, `resources/list`, `resources/read`, `tools/list`, `tools/call` across all 6 tools, `< 1 MiB` paging, path traversal, idempotency, conflict, UI-state persistence, and `stdout` purity. |
| Create | `tests/mcp-bundle.test.mjs` | Validates `ui/dist/mcp/app.html` exists as the sole output artifact in `ui/dist/mcp/`, raw size `< 10_485_760` bytes, zero external `http(s)://` `<script src>`, `<link href>`, CSS `url(...)`, or `@import`, zero unguarded `localStorage` in `mcp-client.ts`, and verifies event handlers register before `app.connect()`. |
| Create | `tests/antigravity-adapters.test.mjs` | Unit tests covering all contracts of `scripts/lib/adapters/antigravity-swarm.mjs` (`P4-F04`) and `scripts/lib/adapters/antigravity-workflow.mjs` (`P4-F05`), including `python3 -m py_compile` check when Python 3 is available. |
| Edit | `tests/doctor.test.mjs` | Adds `--check-plugin` regression cases using temp fixture plugin directories (valid bundle, extra key, bad `logo` URL, `< 128px` SVG, bad `suggestedPrompts`, misplaced `hooks/hooks.json`, duplicate plugin name collision, generic MCP key warning). |
| Edit | `skills/swarmz/references/adapters.md` | Updates Phase 4 adapter table with verified operational commands, fallback matrix, and exact Antigravity capability flags (`aux_pane` vs `global`, `steps_only` telemetry, `antigravity-workflow` patch preservation). |

#### 3. Implementation Tasks (Ordered Checklist)
1. Extend `scripts/doctor.mjs` with `--check-plugin` (keeping existing Phase 3 checks passing with zero regressions):
   - Validate `plugin.json`: JSON parse, strict top-level key allowlist (`name`, `displayName`, `version`, `description`, `logo`, `suggestedPrompts`, `author`, `homepage`, `repository`, `disabled`), lowercase kebab-case `name`, relative `logo` ending in allowed extension and existing on disk, `suggestedPrompts` array with exactly 3 non-empty strings.
   - Validate `mcp_config.json`: JSON parse, `mcpServers` object present, server key prefixed with plugin name (`swarmz_studio`, warning on generic unprefixed keys), uses `${PLUGIN_ROOT}` and `${PLUGIN_DATA}`, target script `daemon/mcp-bridge.mjs` exists.
   - Validate root `hooks.json`: exists directly at `<pluginRoot>/hooks.json`; fail if `<pluginRoot>/hooks/hooks.json` exists; re-run protojson camelCase synthetic fixture validation on all 3 hook scripts.
   - Validate `rules/AGENTS.md`: exists, does not start with `---` YAML frontmatter.
   - Validate `assets/logo.svg`: valid SVG containing `viewBox` / `width` / `height` with square dimensions `>= 128`, non-empty graphic elements, no external `<image href="http...">`.
   - Check duplicate plugin discovery: scan `.agents/plugins/` and `~/.gemini/config/plugins/` (when readable — gracefully skip with warning if sandbox blocks home dir read) for any second directory claiming `"name": "swarmz"`.
   - Optional `--check-bundle` (also enabled automatically if `ui/dist/mcp/app.html` exists): verify single file, `< 10 MiB`, and zero external asset URLs.
   - Support `--json` machine-readable report output; exit `0` on zero errors, exit `1` on any error.
2. Implement `tests/mcp-bridge.test.mjs` spawning `node daemon/mcp-bridge.mjs --data-dir <tmpData> --workspace <tmpRepo> --ui-html <tmpHtml>`:
   - Assert every line on `stdout` parses as valid JSON-RPC 2.0 (zero stray logs).
   - Send `initialize` → verify `capabilities.resources` and `capabilities.tools`.
   - Send `resources/read` for `ui://swarmz/app.html` → verify `mimeType: "text/html;profile=mcp-app"` and content matches fixture; test oversized `> 10 MiB` fixture returns error.
   - Send `tools/list` → verify `open_swarmz` entrypoints (`aux_pane` w/ `hideFloatingComposer: true`, `global`) and all 5 app-only tools carry `_meta.ui.visibility: ["app"]`.
   - Exercise `open_swarmz({})` on both populated `.swarmz/` and empty dir; `swarmz_get_events` (`limit: 201` rejected, paging works, oversized event trimmed `< 900_000` bytes); `swarmz_get_diff` (`> 1.5 MiB` synthetic diff paged under `< 1 MiB` per call, `../` and symlink escapes return `isError: true`); `swarmz_control` (idempotency dedup, `expected_revision` conflict, `source: "studio_mcp"`); `swarmz_save_ui_state` (`<= 64 KiB` saved & returned in next snapshot, `> 64 KiB` rejected).
3. Implement `tests/mcp-bundle.test.mjs` scanning `ui/dist/mcp/` and static-checking `ui/src/transport/mcp-client.ts`:
   - Confirm only `app.html` exists in `ui/dist/mcp/` (no stray `.js`/`.css`/`.map` runtime fetches).
   - Assert raw byte size `< 10_485_760` bytes (and emit actual byte/KB measurement via test diagnostic).
   - Regex/HTML scan `app.html` asserting zero `<script ... src="http(s)://">`, `<link ... href="http(s)://">`, `<img ... src="http(s)://">`, CSS `@import`, or CSS `url(http(s)://...)` references (allowlist plain documentation text URLs inside JSON/string literals only if non-loading — fail on any HTML/CSS loader attribute).
   - Static assertion on `ui/src/transport/mcp-client.ts`: `ontoolinput`, `ontoolresult`, `ontoolcancelled`, and `onhostcontextchanged` assignments appear **before** `app.connect()`, and `localStorage` is never referenced directly.
4. Implement `tests/antigravity-adapters.test.mjs` covering every test case listed in `P4-F04` §5 and `P4-F05` §5 (pure Node test runner, zero live Antigravity dependency).
5. Extend `tests/doctor.test.mjs` with `--check-plugin` pass/fail temp-directory fixture tests.
6. Update `skills/swarmz/references/adapters.md` documenting exact runtime selection rules (`portable-cli-worktree` primary, `antigravity-swarm`, `antigravity-subagent`, `antigravity-workflow` secondary).
7. Execute the full manual smoke runbooks below (record outcomes in PR/release notes; never leave unchecked placeholders).

#### 4. Data Contracts & Edge Cases
- **Sandbox-safe duplicate check:** In restricted CI/sandbox environments where `~/.gemini/config/plugins/` is unreadable (`EACCES`/`ENOENT`), `doctor.mjs --check-plugin` emits an informational `skipped` check rather than crashing or false-failing.
- **No false positives on external URL scan:** `tests/mcp-bundle.test.mjs` scans actual HTML resource-loading attributes (`src`, `href`, `poster`, `action`) and CSS loaders (`@import`, `url(...)`) rather than blindly failing on harmless `https://github.com/...` anchor text or license comment headers.
- **Python availability fallback:** In `tests/antigravity-adapters.test.mjs`, if `python3` is missing from `PATH`, log an explicit `{ skip: "python3 not installed" }` on the `py_compile` subtest while still asserting all static Python AST/structure invariants in JS.
- **MCP subprocess cleanup:** `tests/mcp-bridge.test.mjs` always kills spawned bridge subprocesses in `t.after(...)` and removes temp directories so tests never leak zombie processes.
- **Cross-phase regression safety:** Verification command runs **Phases 1–4** together (`node --test tests/*.test.mjs`) to catch any drift introduced by `P4-F02`/`P4-F03` edits to `package.json`, `ui/vite.config.ts`, `SteeringBar.tsx`, or `InspectorDrawer.tsx`.

#### 5. Acceptance Criteria & Verification Tests
- **AC-01:** `npm --prefix ui run build:mcp` exits `0`, outputs `ui/dist/mcp/app.html` (`< 10 MiB`, single file, CSP-clean).
- **AC-02:** `node scripts/doctor.mjs --check-plugin` exits `0` on the repo root and exits `1` with actionable error diagnostics on every synthetic failure fixture.
- **AC-03:** `node --test tests/mcp-bridge.test.mjs tests/mcp-bundle.test.mjs tests/antigravity-adapters.test.mjs tests/doctor.test.mjs` exits `0` with zero failures.
- **AC-04:** Full cross-phase regression gate passes: `node --test tests/*.test.mjs && npm --prefix ui run build && npm --prefix ui run build:mcp`.
- **AC-05:** Manual Smoke Runbook A (Antigravity `aux_pane` + `global`) and Manual Smoke Runbook B (CLI-first standalone, zero Antigravity host) both complete cleanly with expected behavior.

##### Automated Test Commands
```bash
npm --prefix ui run build
npm --prefix ui run build:mcp
node scripts/doctor.mjs --check-plugin --check-bundle
node --test tests/mcp-bridge.test.mjs tests/mcp-bundle.test.mjs tests/antigravity-adapters.test.mjs tests/doctor.test.mjs
node --test tests/*.test.mjs
```

##### Manual Smoke Runbook A — Antigravity `aux_pane` & `global` Integration
1. Symlink repo root to `~/.gemini/config/plugins/swarmz/` (confirm no duplicate `swarmz` plugin exists).
2. Open Antigravity plugin list via `customization://swarmz`; confirm icon renders cleanly on both light & dark themes, 3 suggested prompts appear, and `swarmz_swarmz_studio` MCP server starts green.
3. Run a 3-agent `supervisor-fanout` swarm mapped via `antigravity-swarm.mjs` (writers on `workspace: "branch"`, verifier on `"inherit"`).
4. Open **`Swarmz`** from the side-pane **`+`** menu (`aux_pane`):
   - Confirm `open_swarmz({})` launches immediately with no arguments required.
   - Confirm floating composer is hidden (`hideFloatingComposer: true`) so bottom steering bar is unobstructed.
   - Toggle Antigravity theme light ↔ dark; confirm live token update without reload.
   - Type a steering draft, close & reopen the `Swarmz` pane; confirm draft and active filters persisted via `swarmz_save_ui_state`.
   - Send an inline `next_turn` steer to one worker; confirm `control.jsonl` and `events.jsonl` record `source: "studio_mcp"`.
   - Click a changed file path in `InspectorDrawer`; confirm `toggle-aux-pane` opens it in a side-pane `fileView` tab.
   - Expand a `> 1 MiB` diff in `KanbanDiffView`; confirm paged `swarmz_get_diff` renders completely with zero truncation errors.
5. Open **`Swarmz`** from the left sidebar (`global`):
   - Confirm Studio loads cleanly and conversation-only buttons (`sendMessage`, `updateModelContext`) are **hidden**.
   - Click a file link; confirm non-blocking fallback toast appears when `toggle-aux-pane` returns `isError: true`.

##### Manual Smoke Runbook B — CLI-First Standalone (Zero Antigravity Host)
1. In a clean terminal outside Antigravity with a scratch git repository, install skill-only mode (`.agents/skills/swarmz/`).
2. Run `node scripts/swarmz.mjs init --topology supervisor-fanout --title "Phase 4 standalone smoke"`.
3. Launch a 2-worker `cli-worktree.mjs` run with isolated worktrees + `node scripts/swarmz.mjs serve --open`.
4. Confirm live SSE updates across all 4 views (`1`–`4`), diff review in `KanbanDiffView`, `"Open in tmux"` command copy in `InspectorDrawer`, human approval gate, and zero Antigravity/MCP runtime dependencies required.
5. Verify `git status` in repo root remains clean (`.swarmz/` excluded via `.git/info/exclude`).

---

## 5. Risk Coverage Traceability (Phase 4)

| Risk ID (from `docs/05`) | Phase 4 Mitigating Feature(s) | Automated Verification Gate |
| :--- | :--- | :--- |
| **R1** (Silent fail-open hooks) | `P4-F01` (root `hooks.json` check), `P4-F06` (`doctor.mjs --check-plugin`) | `tests/doctor.test.mjs` (`nested hooks/hooks.json fails`) |
| **R3** (MCP 1 MiB / no teardown / ephemeral origin / CSP) | `P4-F02` (paged `< 900 KiB` RPCs, `visibility: ["app"]`), `P4-F03` (eager `swarmz_save_ui_state`, zero `localStorage`, singlefile `< 10 MiB`) | `tests/mcp-bridge.test.mjs` & `tests/mcp-bundle.test.mjs` |
| **R4** (Hidden `cache_read_tokens` burn / post-turn `max_tokens`) | `P4-F05` (`computeExternalBudgetEnvelope`, zero-token failure attempt deduction, `cache_read_tokens` sum check) | `tests/antigravity-adapters.test.mjs` |
| **R5** (`run_workflow` fail-fast & ephemeral teardown) | `P4-F05` (`try/except` branch isolation, `BudgetExceeded` re-raise, patch/branch export contract) | `tests/antigravity-adapters.test.mjs` |
| **R7** (Global plugin / MCP name collisions) | `P4-F01` (`swarmz_studio` prefix), `P4-F06` (duplicate plugin scan in `doctor.mjs --check-plugin`) | `tests/doctor.test.mjs` |
| **R9** (Cross-platform path / symlink handling) | `P4-F02` (`realpath()` containment in `swarmz_get_diff`), `P4-F03` (RFC-8089 `file://` URI builder) | `tests/mcp-bridge.test.mjs` |
| **R10** (Core bloat / scope creep) | `P4-F01`–`P4-F03` (bridge/build deps isolated from zero-dep CLI core) | Runbook B (standalone zero-Antigravity smoke) |
