# EVIDENCES.md — Verification Evidence Log

> Every **verified** claim in `STATE.md`, `HANDOFFS.md`, and `CHANGELOG.md` is backed by real, timestamped command output recorded below.

---

## `EV-001` — Initial Commit & Docs / Dev Plan Validation (`2026-12-30`)
- **Status:** **verified**
- **Commit:** `43baab9` (`main`) — `chore: initialize swarmz research, architecture docs, dev plan, and README` (16 files, 4,890 insertions)
- **Checks Run & Observed Results:**
  - `docs/` check: 7 Markdown files (`1,744`+ lines), `ADR-001`–`ADR-011` present, zero `TODO`/`TBD`/`FIXME` placeholders, all relative links resolved.
  - `dev-plan/` check: 5 Markdown files (`2,831` lines), **24** unique feature IDs (`P1-F01`–`P4-F06`), zero `TODO`/`TBD`/`FIXME` placeholders, all relative links resolved.
  - `assets/banner.svg`: parsed cleanly via `xml.etree.ElementTree.parse`.
  - `dev-plan/assets/swarmz-studio-ui-mockup.png`: verified PNG image data, `1344 x 756`, 8-bit/color RGB, 1.2 MB.

## `EV-002` — Initial Graphify Second Brain & Custom UI (`2026-12-30`)
- **Status:** **verified**
- **Checks Run & Observed Results:**
  - `node --check scripts/render-second-brain.mjs`: passed (`exit 0`).
  - Graphify detect & AST: 16 files (`1` code, `14` markdown, `1` image); AST extracted `10 nodes, 17 edges`; semantic coverage `unread=0 (dropped 0), partial=0`.
  - Graph health check: `missing_endpoint_edges: 0`, `dangling_endpoint_edges: 0`, `self_loop_edges: 0`, `collapsed: 0`, `exact_duplicate_edges: 0`.
  - Built graph: `134 nodes`, `350 edges`, `10 curated communities`, `6 hyperedges`.
  - `node scripts/render-second-brain.mjs`: generated `graphify-out/graph.html` (`214.7 KB`), 0 external `http(s)://` `<script>`/`<link>` dependencies, inline JS passed `node --check`, UI controls check passed.
  - Live queries: `graphify query "Swarmz Live Studio"` and `graphify explain "P1-F02: Single-Writer .swarmz/ State Store"` succeeded (`exit 0`).

## `EV-003` — Bookkeeping Pass & Incremental Graphify Refresh (`2026-12-30`)
- **Status:** **verified**
- **Checks Run & Observed Results:**
  - Incremental `graphify` cache check: `14` hit, `5` uncached (`CHANGELOG.md`, `EVIDENCES.md`, `HANDOFFS.md`, `README.md`, `STATE.md`); extracted `18 nodes, 146 edges, 1 hyperedge` with exact full-file line coverage (`5/5`).
  - Rebuilt graph: **`149 nodes`, `484 edges`, `8 communities`, `7 hyperedges`**, `manifest.json` updated.
  - `node scripts/render-second-brain.mjs`: rendered `graphify-out/graph.html` (`244.3 KB`, `0` external `http(s)://` script/link deps, inline JS passed `node --check`).
  - Relative links check (`README.md`, `AGENTS.md`, `STATE.md`, `HANDOFFS.md`, `CHANGELOG.md`, `EVIDENCES.md`): **PASS**.
  - Placeholder check (`TODO`/`TBD`/`FIXME` across root, `docs/`, `dev-plan/`): **PASS (0 hits)**.
  - Live CLI check: `graphify query "bookkeeping"` returned `41` connected nodes starting at `bookkeeping Command` (`Trackers & Governance`).

## `EV-004` — Phases 1–2 Implementation Verification (`2026-12-30`)
- **Status:** **verified**
- **Base Commit:** `8703893` (`main`) — Phases 1–2 working-tree verification prior to batch commit
- **Checks Run & Observed Results:**
  - `npm test` (`node --test tests/state-store.test.mjs tests/dag-and-leases.test.mjs tests/cli-drivers.test.mjs tests/daemon-api.test.mjs`):
    - **`tests 47` · `suites 0` · `pass 47` · `fail 0` · `cancelled 0` · `skipped 0` · `todo 0`**
    - **`duration_ms 5039.684792`** (`exit 0`)
    - Covered 4-CLI stream parsing (`claude`, `codex`, `gemini`, `opencode`), `cli-worktree` runner + `tmux` fallback, end-to-end `swarmz` CLI smoke (`741.67 ms`), loopback daemon SSE/resume/reset/security/paging/narrator/`SIGTERM` shutdown, DAG validation/waves/topologies/fault domains, lease overlap/worktree lifecycle, writer lock recovery, CAS, `idempotency_key`, `cache_read_tokens`, and 20-process concurrent claim/emit stress test (`426.59 ms`).
  - `npm --prefix ui run typecheck` (`tsc --noEmit`): passed (`exit 0`, zero errors).
  - `npm --prefix ui run build` (`tsc --noEmit && vite build`): passed (`exit 0`, `vite v6.4.6`, `38 modules transformed`, built in **`1.02s`**):
    - `ui/dist/web/index.html`: **`0.86 kB`** (`859` bytes on disk, `gzip: 0.47 kB`)
    - `ui/dist/web/assets/index-DOtd3UEM.css`: **`9.56 kB`** (`9561` bytes on disk, `gzip: 2.69 kB`)
    - `ui/dist/web/assets/index-D0QW-Hx0.js`: **`298.18 kB`** (`298180` bytes on disk, `gzip: 92.67 kB`)
  - `wc -l skills/swarmz/SKILL.md`: **`78` lines** (`< 200` limit).
  - Root `package.json` dependency audit: `"dependencies": {}` confirmed (`"version": "0.1.0"`, `"engines": { "node": ">=20.0.0" }`, `"type": "module"`).

## `EV-005` — Phase 3 Implementation Verification (`2026-12-30`)
- **Status:** **verified**
- **Base Commit:** `2b53f38` (`main`) — Phase 3 working-tree verification prior to batch commits
- **Checks Run & Observed Results:**
  - `npm test` (`node --test tests/state-store.test.mjs tests/dag-and-leases.test.mjs tests/cli-drivers.test.mjs tests/daemon-api.test.mjs tests/guardrails.test.mjs tests/doctor.test.mjs`):
    - **`tests 82` · `suites 0` · `pass 82` · `fail 0` · `cancelled 0` · `skipped 0` · `todo 0`**
    - **`duration_ms 5056.157267`** (`exit 0`)
    - Covered all Phase 1–2 suites plus `auth` (`daemon.token` `0600`), CSRF (`403`), control queue validation (`413`/`415`), `idempotency_key` deduplication, `409 Conflict` CAS, `ui-state` restart persistence, `/ws` read-only upgrade & `1008` rejection, `--remote-readonly` auth & `403` write block, CLI `UNSAFE_BIND` exit `2`, `doctor.mjs` & hook schema checks (including misplaced `hooks/hooks.json`, snake_case rejection, `--check-plugin` unknown key rejection, `pre-tool-lease-guard`, `post-tool-audit`, `stop-verify-gate`), stall/deadlock/orphan monitor, `cache_read_tokens` budget circuit breaker (`75%`/`100%`), `steps_only` fallback, quota/429 detection, role routing, and bounded repair loop (`max_attempts: 2`).
  - `npm --prefix ui run typecheck` (`tsc --noEmit`): passed (`exit 0`, zero errors).
  - `npm --prefix ui run build` (`tsc --noEmit && vite build`): passed (`exit 0`, `vite v6.4.6`, `39 modules transformed`, built in **`871ms`**):
    - `ui/dist/web/index.html`: **`0.86 kB`** (`859` bytes on disk, `gzip: 0.47 kB`)
    - `ui/dist/web/assets/index-DOtd3UEM.css`: **`9.56 kB`** (`9561` bytes on disk, `gzip: 2.69 kB`)
    - `ui/dist/web/assets/index-BpoWw2DJ.js`: **`311.53 kB`** (`311526` bytes on disk, `gzip: 96.60 kB`)
  - `node scripts/doctor.mjs`: passed (`exit 0`) — **`Summary: 7 pass, 1 warn, 0 fail`**:
    - `[PASS]` `node-version` (`v22.24.0`), `git-worktree` (`git version 2.53.0`), `hooks-location` (`hooks.json` at root), `hooks-schema` (6 synthetic camelCase checks), `plugin-manifest` (no Phase 4 `plugin.json` yet), `duplicate-names`, `cli-drivers` (`claude, codex, opencode, tmux`).
    - `[WARN]` `swarmz-state-dir`: `.swarmz/` not yet listed in `.git/info/exclude` (run `swarmz init`).
  - `(node scripts/swarmz.mjs serve --bind 0.0.0.0; echo EXIT=$?)`:
    - `Error [UNSAFE_BIND]: Refusing non-loopback --bind "0.0.0.0" without --remote-readonly (ADR-010).`
    - **`EXIT=2`** (`ADR-010` verified).
  - Root `package.json` dependency audit: `"dependencies": {}` confirmed (`"version": "0.1.0"`, `"engines": { "node": ">=20.0.0" }`, `"type": "module"`).

## `EV-006` — Phase 4, Real-User Fixes & Isometric Ops Bunker Verification (`2026-12-30`)
- **Status:** **verified**
- **Base Commit:** `be887e5` (`main`) — Phase 4 (`P4-F01`–`P4-F06`) + post-Phase-4 real-user fixes & Isometric Ops Bunker UI/UX upgrade
- **Checks Run & Observed Results:**
  - `npm test` (`node --test tests/*.test.mjs`):
    - **`tests 98` · `suites 0` · `pass 98` · `fail 0` · `cancelled 0` · `skipped 0` · `todo 0`**
    - **`duration_ms 4980.810005`** (`exit 0`)
    - Covered all Phase 1–3 suites plus `mcp-bridge` (including symlinked plugin root regression test), `mcp-bundle` (sole `app.html` `< 10 MiB`, zero external loaders, handler registration order after comment stripping), `antigravity-adapters` (native `swarm`, fault-isolated `run_workflow` with `BudgetExceeded` re-raise, subagent lease checks), and `doctor --check-plugin`.
  - `npm --prefix ui run build` (`tsc --noEmit && vite build`): passed (`exit 0`, `3.19s`, `245 modules`):
    - `ui/dist/web/index.html`: **`0.86 kB`** (`gzip: 0.47 kB`)
    - `ui/dist/web/assets/index-BG7ZV--z.css`: **`12.76 kB`** (`gzip: 3.35 kB`)
    - `ui/dist/web/assets/index-11C3LCVm.js`: **`557.28 kB`** (`gzip: 164.21 kB`)
  - `npm --prefix ui run build:mcp` (`tsc --noEmit && vite build --mode mcp`): passed (`exit 0`, `3.21s`, `245 modules`):
    - `ui/dist/mcp/app.html` (sole output file, renamed from `index.html` **`575.11 kB`** / `gzip: 168.40 kB`): **`561.6 KiB`** self-contained.
  - `node scripts/doctor.mjs --check-plugin --check-bundle`: passed (`exit 0`) — **`Summary: 11 pass, 1 warn, 0 fail`**:
    - `[PASS]` `node-version` (`v22.24.0`), `git-worktree` (`git version 2.53.0`), `hooks-location`, `hooks-schema`, `plugin-manifest`, `mcp-config`, `plugin-rules`, `plugin-logo`, `mcp-bundle` (`561.6 KiB`), `duplicate-names`, `cli-drivers` (`claude, codex, opencode, tmux`).
    - `[WARN]` `swarmz-state-dir`: `.swarmz/` not yet listed in `.git/info/exclude` (run `swarmz init`).
  - Root `package.json` dependency audit: `"dependencies": {}` preserved; `optionalDependencies`: `@modelcontextprotocol/ext-apps,@modelcontextprotocol/sdk,zod`.
  - Symlinked MCP bridge handshake (`node "$HOME/.gemini/config/plugins/swarmz/daemon/mcp-bridge.mjs"`): printed `swarmz_studio MCP bridge ready` and returned `serverInfo: { "name": "swarmz_studio", "version": "0.1.0" }`.
  - Local environment wiring verified: `npm link` (`swarmz 0.1.0`), `~/.config/opencode/skills/swarmz/SKILL.md`, and `~/.config/opencode/commands/swarmz.md`.
  - Second brain refresh (`graphify update . && node scripts/render-second-brain.mjs`):
    - Graph rebuilt: **`890 nodes, 2,217 edges, 38 communities`** (curated graph backed up to `2026-12-30/`).
    - `graphify-out/graph.html` rendered: **`890 nodes, 2,212 edges, 38 clusters, 854.0 KB`**.

## `EV-007` — `v0.1.0` Release Verification (`2026-12-30`)
- **Status:** **verified**
- **Base Commit:** `1f56ecf` (`main`) → tagged `v0.1.0`
- **Version Alignment:** `package.json` `0.1.0` · `ui/package.json` `0.1.0` · `plugin.json` `0.1.0`
- **Checks Run & Observed Results:**
  - `npm test` (`node --test tests/*.test.mjs`):
    - **`tests 98` · `suites 0` · `pass 98` · `fail 0` · `cancelled 0` · `skipped 0` · `todo 0`**
    - **`duration_ms 4818.698497`** (`exit 0`)
  - `npm --prefix ui run build` (`tsc --noEmit && vite build`): passed (`exit 0`, `1.46s`, `245 modules`):
    - `ui/dist/web/index.html`: **`0.86 kB`** (`gzip: 0.47 kB`)
    - `ui/dist/web/assets/index-BG7ZV--z.css`: **`12.76 kB`** (`gzip: 3.35 kB`)
    - `ui/dist/web/assets/index-11C3LCVm.js`: **`557.28 kB`** (`gzip: 164.21 kB`)
  - `npm --prefix ui run build:mcp` (`tsc --noEmit && vite build --mode mcp`): passed (`exit 0`, `1.42s`, `245 modules`):
    - `ui/dist/mcp/app.html` (renamed from `index.html` **`575.11 kB`** / `gzip: 168.40 kB`): **`561.6 KiB`** self-contained.
  - `node scripts/doctor.mjs --check-plugin --check-bundle`: passed (`exit 0`) — **`Summary: 11 pass, 1 warn, 0 fail`** (expected `swarmz-state-dir` warning until `swarmz init` runs).

## `EV-008` — `v0.2.0` Release & Live Browser QA Verification (`2026-12-30`)
- **Status:** **verified**
- **Base Commit:** `edbf3a9` (`main`) → tagged `v0.2.0`
- **Version Alignment:** `package.json` `0.2.0` · `ui/package.json` `0.2.0` · `plugin.json` `0.2.0` · `scripts/swarmz.mjs` `0.2.0` · `daemon/mcp-bridge.mjs` `0.2.0` · `ui/src/transport/mcp-client.ts` `0.2.0`
- **Checks Run & Observed Results:**
  - `npm --prefix ui run build` (`tsc --noEmit && vite build`): passed (`exit 0`, `2.51s`, `247 modules`):
    - `ui/dist/web/index.html`: **`0.86 kB`** (`gzip: 0.47 kB`)
    - `ui/dist/web/assets/index-B3lBj6bO.css`: **`28.96 kB`** (`gzip: 5.79 kB`)
    - `ui/dist/web/assets/index-BTiERXdM.js`: **`569.92 kB`** (`gzip: 168.38 kB`)
  - `npm --prefix ui run build:mcp` (`tsc --noEmit && vite build --mode mcp`): passed (`exit 0`, `2.58s`, `247 modules`):
    - `ui/dist/mcp/app.html` (renamed from `index.html` **`603.96 kB`** / `gzip: 174.96 kB`): **`589.8 KiB`** self-contained.
  - `npm test` (`node --test tests/*.test.mjs`):
    - **`tests 98` · `suites 0` · `pass 98` · `fail 0` · `cancelled 0` · `skipped 0` · `todo 0`**
    - **`duration_ms 5437.876606`** (`exit 0`)
  - `node scripts/doctor.mjs --check-plugin --check-bundle`: passed (`exit 0`) — **`Summary: 11 pass, 1 warn, 0 fail`** (expected `swarmz-state-dir` warning until `swarmz init` runs).
  - **Live Browser QA (`~/Projects/v1/client-portfolio`, `run_20261229210437_d43389`, 37 events, `lease` mode, no mutations):**
    - Zero console/React errors, all HTTP requests `200`.
    - Confirmed live Bunker animation, non-overlapping selected-only speech bubble with leader line, above-the-fold Replay & Steering (`1280×800` & `1440×900`), `Open in tmux` command notice, segment `3/12` replay lock + `LIVE (#8)`, `Checks` (`verify.log`, `out_of_lease`, `repair`), `Log` pretty-printed JSON, `1 STAGE` (`3 urgent`, no duplicate desktop Fleet, `Event #30`), `3 KANBAN` (`repair` badges, `Preview Diff`), `4 GRAPH` (`DAG Waves` readable light text, full `Mentions SVG` & `Hive Honeycomb` names, Replay `Play` `4×` `Even` `#1 → #10 → #21 → #22` + `Return to Live` resetting `Pause → Play`), `37 steps` header, `[CRT]` → `[HOST]` → `[STL]` → `[CRT]` theme cycle without freeze, and keyboard shortcuts `1`, `2`, `3`, `4`, and `Escape` collapsing the auto-selected Inspector to 2 columns.

## `EV-009` — `v0.3.0` Release & Pixel-Art Bunker Visual QA Verification (`2026-12-30`)
- **Status:** **verified**
- **Base Commit:** `d93f20f` (`main`) → tagged `v0.3.0`
- **Version Alignment:** `package.json` `0.3.0` · `ui/package.json` `0.3.0` · `plugin.json` `0.3.0` · `scripts/swarmz.mjs` `0.3.0` · `daemon/mcp-bridge.mjs` `0.3.0` · `ui/src/transport/mcp-client.ts` `0.3.0`
- **Checks Run & Observed Results:**
  - `npm --prefix ui run build` (`tsc --noEmit && vite build`): passed (`exit 0`, `2.79s`, `252 modules`):
    - `ui/dist/web/index.html`: **`0.86 kB`** (`gzip: 0.47 kB`)
    - `ui/dist/web/assets/index-B3lBj6bO.css`: **`28.96 kB`** (`gzip: 5.79 kB`)
    - `ui/dist/web/assets/index-B75ZtVLP.js`: **`618.45 kB`** (`gzip: 182.44 kB`)
  - `npm --prefix ui run build:mcp` (`tsc --noEmit && vite build --mode mcp`): passed (`exit 0`, `2.88s`, `252 modules`):
    - `ui/dist/mcp/app.html` (renamed from `index.html` **`652.49 kB`** / `gzip: 189.03 kB`): **`637.2 KiB`** self-contained.
  - `npm test` (`node --test tests/*.test.mjs`):
    - **`tests 98` · `suites 0` · `pass 98` · `fail 0` · `cancelled 0` · `skipped 0` · `todo 0`**
    - **`duration_ms 5489.291325`** (`exit 0`)
  - `node scripts/doctor.mjs --check-plugin --check-bundle`: passed (`exit 0`) — **`Summary: 11 pass, 1 warn, 0 fail`** (expected `swarmz-state-dir` warning until `swarmz init` runs).
  - **Visual & Functional QA (`qa-verifier` — dark 4-station demo, light `host-adaptive`, and read-only `~/Projects/v1/client-portfolio`):**
    - `0` console errors, `0` page errors, `0` HTTP `>= 400`.
    - Pixel-art bunker verified against mockup: 3 left + 5 right tall server racks, 3 animated retro arcade cabinets, 20 glowing cyan/magenta floor conduits, 6 cyan 3D floor junction cubes, 4 depth-layered workstations (`Coding Desk`, `Test Bench`, `Verifier Table`, `Waiting Lounge` tufted sofa/armchair/coffee table), and 4-palette chunky horned pixel daemons (`purple`/`cyan`/`magenta`/`amber`).
    - Animation verified (`t0 → t2`: **`18,959 / 279,650`** pixels changed, **`6.78%`**); hit-testing passed on all 4 stations; Replay & GIF export passed.
    - Zero overlapping labels across dark demo, light demo, and real `client-portfolio`; double `#` fixed (`#19 tests pass`); zero vertical letterbox seam (`leftMaxDelta=0`, `rightMaxDelta=0` in dark `[6,9,18]` and light `[216,225,238]`).
