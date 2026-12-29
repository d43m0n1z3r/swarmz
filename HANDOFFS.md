# HANDOFFS.md — Active Handoffs & Next Steps

---

## `H-002` — Phases 1–2 Complete → Phase 3 Kickoff Readiness

- **Date:** `2026-12-30`
- **Status:** **verified** (ready for Phase 3 implementation)
- **Owner:** Unassigned (ready for parallel Phase 3 Wave 1 swarm)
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
