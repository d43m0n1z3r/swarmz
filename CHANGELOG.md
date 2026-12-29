# CHANGELOG.md

All notable changes to **`swarmz`** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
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
- Updated `README.md` repository map with the **Project Operations & Second Brain** section.
- Updated `.gitignore` to exclude transient `graphify-out/` caches, backups, and machine-local sidecars while tracking core second-brain artifacts.
