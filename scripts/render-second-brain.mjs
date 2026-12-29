#!/usr/bin/env node
/**
 * render-second-brain.mjs
 *
 * Generates a 100% offline, zero-dependency, Pixel-Cyber-Harness interactive
 * HTML viewer at `graphify-out/graph.html` styled in the d43m0n1z3r Daemon Arcade
 * palette (#060912 / #0b0e18 / #101829 / #24324f + cyan/magenta/purple/green/gold).
 *
 * Reads:
 *   - graphify-out/graph.json
 *   - graphify-out/.graphify_analysis.json (optional)
 *   - graphify-out/.graphify_labels.json   (optional)
 *
 * Usage:
 *   node scripts/render-second-brain.mjs [--in graphify-out] [--out graphify-out/graph.html]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

function parseArgs(argv) {
  let inDir = path.join(REPO_ROOT, 'graphify-out');
  let outFile = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--in' && argv[i + 1]) {
      inDir = path.resolve(argv[++i]);
    } else if (arg === '--out' && argv[i + 1]) {
      outFile = path.resolve(argv[++i]);
    } else if (arg === '--help' || arg === '-h') {
      console.log('Usage: node scripts/render-second-brain.mjs [--in <graphify-out>] [--out <graph.html>]');
      process.exit(0);
    }
  }
  return { inDir, outFile: outFile ?? path.join(inDir, 'graph.html') };
}

function readJsonOptional(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function normalizeGraphData(rawGraph, rawAnalysis, rawLabels) {
  const rawNodes = Array.isArray(rawGraph.nodes) ? rawGraph.nodes : [];
  const rawEdges = Array.isArray(rawGraph.links)
    ? rawGraph.links
    : Array.isArray(rawGraph.edges)
      ? rawGraph.edges
      : [];
  const rawHyperedges = Array.isArray(rawGraph.hyperedges)
    ? rawGraph.hyperedges
    : Array.isArray(rawGraph.graph?.hyperedges)
      ? rawGraph.graph.hyperedges
      : [];

  const analysisCommunities = rawAnalysis?.communities ?? {};
  const nodeToComm = new Map();
  for (const [cid, members] of Object.entries(analysisCommunities)) {
    if (Array.isArray(members)) {
      for (const nid of members) nodeToComm.set(String(nid), String(cid));
    }
  }

  const labelMap = rawLabels && typeof rawLabels === 'object' ? rawLabels : {};
  const cohesionMap = rawAnalysis?.cohesion ?? {};

  const nodes = rawNodes.map((n, idx) => {
    const id = String(n.id ?? `node_${idx}`);
    const commId = String(
      n.community !== undefined && n.community !== null
        ? n.community
        : nodeToComm.get(id) ?? '0'
    );
    const fileType = String(n.file_type ?? 'concept').toLowerCase();
    return {
      id,
      label: String(n.label ?? n.name ?? id),
      file_type: ['code', 'document', 'paper', 'image', 'rationale', 'concept'].includes(fileType)
        ? fileType
        : 'concept',
      source_file: n.source_file ? String(n.source_file) : '',
      source_location: n.source_location ? String(n.source_location) : '',
      rationale: n.rationale ? String(n.rationale) : '',
      community: commId,
      community_name: String(n.community_name ?? labelMap[commId] ?? `Cluster ${commId}`),
      author: n.author ? String(n.author) : '',
      source_url: n.source_url ? String(n.source_url) : '',
    };
  });

  const validIds = new Set(nodes.map((n) => n.id));
  const edges = [];
  for (let i = 0; i < rawEdges.length; i++) {
    const e = rawEdges[i];
    const source = String(e.source ?? e.from ?? '');
    const target = String(e.target ?? e.to ?? '');
    if (!validIds.has(source) || !validIds.has(target) || source === target) continue;
    const confidence = String(e.confidence ?? 'INFERRED').toUpperCase();
    const score = typeof e.confidence_score === 'number' ? e.confidence_score : confidence === 'EXTRACTED' ? 1.0 : confidence === 'AMBIGUOUS' ? 0.2 : 0.75;
    edges.push({
      id: `e_${i}`,
      source,
      target,
      relation: String(e.relation ?? e.type ?? 'related_to'),
      confidence: ['EXTRACTED', 'INFERRED', 'AMBIGUOUS'].includes(confidence) ? confidence : 'INFERRED',
      confidence_score: Number(score.toFixed(2)),
      source_file: e.source_file ? String(e.source_file) : '',
      weight: typeof e.weight === 'number' ? e.weight : 1,
    });
  }

  // Degree calculation
  const deg = new Map(nodes.map((n) => [n.id, { total: 0, in: 0, out: 0 }]));
  for (const e of edges) {
    const s = deg.get(e.source);
    const t = deg.get(e.target);
    if (s) { s.total++; s.out++; }
    if (t) { t.total++; t.in++; }
  }
  for (const n of nodes) {
    const d = deg.get(n.id) ?? { total: 0, in: 0, out: 0 };
    n.degree = d.total;
    n.in_degree = d.in;
    n.out_degree = d.out;
  }

  // Communities list
  const commCounts = new Map();
  for (const n of nodes) {
    commCounts.set(n.community, (commCounts.get(n.community) ?? 0) + 1);
  }
  const palette = [
    '#00E5FF', '#FF2A6D', '#8B5CF6', '#39FF88', '#FFD166',
    '#38BDF8', '#F472B6', '#A3E635', '#FB923C', '#C084FC',
    '#2DD4BF', '#FACC15', '#FB7185', '#60A5FA',
  ];
  const communities = [...commCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([id, count], idx) => {
      const sample = nodes.find((n) => n.community === id);
      const rawCohesion = cohesionMap[id];
      return {
        id,
        label: String(labelMap[id] ?? sample?.community_name ?? `Cluster ${id}`),
        color: palette[idx % palette.length],
        count,
        cohesion: typeof rawCohesion === 'number' ? Number(rawCohesion.toFixed(2)) : null,
      };
    });

  // God nodes
  let godNodes = [];
  if (Array.isArray(rawAnalysis?.gods) && rawAnalysis.gods.length > 0) {
    godNodes = rawAnalysis.gods
      .map((g) => {
        const gid = String(g.id ?? g.node_id ?? '');
        const found = nodes.find((n) => n.id === gid) ?? nodes.find((n) => n.label === g.label);
        return found ? { id: found.id, label: found.label, degree: found.degree, community: found.community } : null;
      })
      .filter(Boolean);
  }
  if (godNodes.length === 0) {
    godNodes = [...nodes]
      .sort((a, b) => b.degree - a.degree)
      .slice(0, Math.min(10, nodes.length))
      .map((n) => ({ id: n.id, label: n.label, degree: n.degree, community: n.community }));
  }
  const godIdSet = new Set(godNodes.slice(0, 8).map((g) => g.id));
  for (const n of nodes) n.is_god = godIdSet.has(n.id);

  // Surprising cross-community bridges
  const surprises = Array.isArray(rawAnalysis?.surprises)
    ? rawAnalysis.surprises
        .slice(0, 16)
        .map((s) => ({
          source: String(s.source ?? ''),
          target: String(s.target ?? ''),
          source_label: String(s.source_label ?? s.source ?? ''),
          target_label: String(s.target_label ?? s.target ?? ''),
          relation: String(s.relation ?? s.note ?? 'bridge'),
          why: String(s.why ?? s.reason ?? ''),
          confidence: String(s.confidence ?? ''),
        }))
        .filter((s) => (validIds.has(s.source) && validIds.has(s.target)) || s.why)
    : [];

  const questions = Array.isArray(rawAnalysis?.questions)
    ? rawAnalysis.questions.slice(0, 12).map((q) => (typeof q === 'string' ? q : String(q.question ?? q.text ?? '')))
      .filter(Boolean)
    : [];

  const hyperedges = rawHyperedges.slice(0, 24).map((h, i) => ({
    id: String(h.id ?? `he_${i}`),
    label: String(h.label ?? h.id ?? `Group ${i + 1}`),
    relation: String(h.relation ?? 'participate_in'),
    confidence: String(h.confidence ?? 'INFERRED'),
    nodes: Array.isArray(h.nodes) ? h.nodes.map(String).filter((id) => validIds.has(id)) : [],
  }));

  const extractedCount = edges.filter((e) => e.confidence === 'EXTRACTED').length;
  const inferredCount = edges.filter((e) => e.confidence === 'INFERRED').length;
  const ambiguousCount = edges.filter((e) => e.confidence === 'AMBIGUOUS').length;

  return {
    meta: {
      project: 'SWARMZ // SECOND BRAIN',
      generated_at: new Date().toISOString(),
      node_count: nodes.length,
      edge_count: edges.length,
      cluster_count: communities.length,
      god_count: godNodes.slice(0, 8).length,
      extracted_pct: edges.length ? Math.round((extractedCount / edges.length) * 100) : 0,
      extracted_count: extractedCount,
      inferred_count: inferredCount,
      ambiguous_count: ambiguousCount,
      directed: Boolean(rawGraph.directed),
      graphify_version: rawGraph.graph?.graphify_version ?? rawGraph.graphify_version ?? '0.9.131',
    },
    nodes,
    edges,
    communities,
    godNodes: godNodes.slice(0, 12),
    surprises,
    questions,
    hyperedges,
  };
}

function escapeJsonForScript(obj) {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function buildHtml(payload) {
  const safeJson = escapeJsonForScript(payload);
  return `<!doctype html>
<html lang="en" data-crt="on">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>SWARMZ // SECOND BRAIN — Pixel-Cyber-Harness</title>
<meta name="description" content="Offline interactive Pixel-Cyber-Harness knowledge graph viewer for swarmz." />
<style>
  :root {
    --bg: #060912;
    --panel: #0b0e18;
    --panel-2: #101829;
    --border: #24324f;
    --border-hi: #344a75;
    --ink: #e6edf3;
    --muted: #8b949e;
    --cyan: #00e5ff;
    --magenta: #ff2a6d;
    --purple: #8b5cf6;
    --green: #39ff88;
    --yellow: #ffd166;
    --mono: ui-monospace, "Cascadia Mono", "SFMono-Regular", Menlo, Consolas, "Courier New", monospace;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    height: 100%;
    overflow: hidden;
    background: var(--bg);
    color: var(--ink);
    font-family: var(--mono);
    font-size: 12px;
    line-height: 1.45;
  }
  body {
    display: flex;
    flex-direction: column;
    background-image:
      radial-gradient(ellipse at 12% 0%, rgba(139, 92, 246, 0.14), transparent 46%),
      radial-gradient(ellipse at 92% 100%, rgba(255, 42, 109, 0.10), transparent 45%),
      linear-gradient(rgba(18, 26, 44, 0.34) 1px, transparent 1px),
      linear-gradient(90deg, rgba(18, 26, 44, 0.34) 1px, transparent 1px);
    background-size: 100% 100%, 100% 100%, 48px 48px, 48px 48px;
  }
  /* Whisper CRT scanline overlay */
  html[data-crt="on"] body::after {
    content: "";
    position: fixed;
    inset: 0;
    pointer-events: none;
    z-index: 99;
    background: repeating-linear-gradient(
      to bottom,
      rgba(230, 237, 243, 0.035) 0px,
      rgba(230, 237, 243, 0.035) 1px,
      transparent 1px,
      transparent 3px
    );
  }
  /* CRT cabinet frame */
  #cabinet {
    display: flex;
    flex-direction: column;
    height: 100vh;
    border: 2px solid var(--border);
    box-shadow: inset 0 0 0 1px rgba(0, 229, 255, 0.12), inset 0 0 36px rgba(6, 9, 18, 0.8);
  }
  /* Top HUD */
  #hud {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 50px;
    padding: 6px 12px;
    background: var(--panel);
    border-bottom: 2px solid var(--border);
    box-shadow: 0 2px 0 rgba(0, 229, 255, 0.18);
    flex-wrap: wrap;
    z-index: 10;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 10px;
    white-space: nowrap;
  }
  .brand-title {
    font-weight: 800;
    font-size: 13px;
    letter-spacing: 0.12em;
    color: var(--ink);
  }
  .brand-title span { color: var(--cyan); }
  .status-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 2px 8px;
    background: var(--panel-2);
    border: 1px solid var(--border);
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.1em;
    color: var(--green);
  }
  .px-dot {
    width: 7px;
    height: 7px;
    background: var(--green);
    box-shadow: 0 0 8px var(--green);
    display: inline-block;
  }
  .kpi-strip {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }
  .kpi {
    display: inline-flex;
    align-items: baseline;
    gap: 5px;
    padding: 2px 8px;
    background: var(--bg);
    border: 1px solid var(--border);
    font-size: 10px;
    color: var(--muted);
  }
  .kpi b { color: var(--ink); font-size: 12px; }
  .kpi.cyan b { color: var(--cyan); }
  .kpi.magenta b { color: var(--magenta); }
  .kpi.green b { color: var(--green); }
  .kpi.yellow b { color: var(--yellow); }
  .hud-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }
  .btn {
    appearance: none;
    background: var(--panel-2);
    color: var(--ink);
    border: 1px solid var(--border-hi);
    padding: 4px 9px;
    font-family: var(--mono);
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.08em;
    cursor: pointer;
    text-transform: uppercase;
    transition: border-color 120ms ease, color 120ms ease, background 120ms ease;
  }
  .btn:hover { border-color: var(--cyan); color: var(--cyan); }
  .btn:focus-visible { outline: 2px solid var(--cyan); outline-offset: 1px; }
  .btn[aria-pressed="true"] {
    background: rgba(0, 229, 255, 0.14);
    border-color: var(--cyan);
    color: var(--cyan);
    box-shadow: 0 0 8px rgba(0, 229, 255, 0.25);
  }
  .btn.warn[aria-pressed="true"] {
    background: rgba(255, 42, 109, 0.16);
    border-color: var(--magenta);
    color: var(--magenta);
    box-shadow: 0 0 8px rgba(255, 42, 109, 0.25);
  }
  /* Main 3-pane body */
  #workspace {
    display: grid;
    grid-template-columns: 276px 1fr 330px;
    flex: 1;
    min-height: 0;
  }
  aside {
    background: var(--panel);
    display: flex;
    flex-direction: column;
    min-height: 0;
    overflow: hidden;
  }
  #left-rail { border-right: 2px solid var(--border); }
  #right-rail {
    border-left: 2px solid var(--border);
    box-shadow: -1px 0 0 rgba(255, 42, 109, 0.22);
  }
  .pane-section {
    padding: 10px 12px;
    border-bottom: 1px solid var(--border);
  }
  .sec-title {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 0.14em;
    color: var(--cyan);
    text-transform: uppercase;
    margin-bottom: 8px;
  }
  .sec-title.magenta { color: var(--magenta); }
  .sec-title span.sub { color: var(--muted); font-weight: 600; letter-spacing: 0.05em; }
  /* Search */
  #search {
    width: 100%;
    background: var(--bg);
    color: var(--ink);
    border: 1px solid var(--border-hi);
    padding: 6px 8px;
    font-family: var(--mono);
    font-size: 11px;
    outline: none;
  }
  #search:focus { border-color: var(--cyan); box-shadow: 0 0 0 1px rgba(0, 229, 255, 0.35); }
  #search-results {
    margin-top: 6px;
    max-height: 156px;
    overflow-y: auto;
    display: none;
    background: var(--bg);
    border: 1px solid var(--border);
  }
  .s-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 5px 8px;
    cursor: pointer;
    border-bottom: 1px solid rgba(36, 50, 79, 0.5);
    font-size: 11px;
  }
  .s-item:hover { background: var(--panel-2); color: var(--cyan); }
  .s-item .s-lbl { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; }
  .s-item .s-deg { color: var(--muted); font-size: 10px; flex-shrink: 0; }
  /* Filter Chips */
  .chip-row {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin-bottom: 6px;
  }
  .chip-row:last-child { margin-bottom: 0; }
  .chip {
    background: var(--bg);
    color: var(--muted);
    border: 1px solid var(--border);
    padding: 2px 6px;
    font-family: var(--mono);
    font-size: 10px;
    font-weight: 700;
    cursor: pointer;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .chip.on {
    color: var(--ink);
    border-color: var(--cyan);
    background: rgba(0, 229, 255, 0.12);
  }
  .chip.on[data-conf="EXTRACTED"] { border-color: var(--green); color: var(--green); background: rgba(57, 255, 136, 0.10); }
  .chip.on[data-conf="INFERRED"] { border-color: var(--cyan); color: var(--cyan); background: rgba(0, 229, 255, 0.10); }
  .chip.on[data-conf="AMBIGUOUS"] { border-color: var(--yellow); color: var(--yellow); background: rgba(255, 209, 102, 0.10); }
  /* Scrollable lists */
  .scroll-area {
    flex: 1;
    overflow-y: auto;
    min-height: 0;
  }
  .scroll-area::-webkit-scrollbar, #search-results::-webkit-scrollbar { width: 6px; }
  .scroll-area::-webkit-scrollbar-track, #search-results::-webkit-scrollbar-track { background: var(--bg); }
  .scroll-area::-webkit-scrollbar-thumb, #search-results::-webkit-scrollbar-thumb { background: var(--border-hi); }
  /* Legend */
  .legend-ctrl {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 6px;
    font-size: 10px;
    color: var(--muted);
  }
  .legend-ctrl label { display: flex; align-items: center; gap: 6px; cursor: pointer; }
  .legend-row {
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 4px 5px;
    border: 1px solid transparent;
    cursor: pointer;
    font-size: 11px;
    margin-bottom: 2px;
  }
  .legend-row:hover { background: var(--panel-2); border-color: var(--border); }
  .legend-row.dim { opacity: 0.38; }
  .legend-swatch { width: 9px; height: 9px; flex-shrink: 0; border: 1px solid rgba(255,255,255,0.3); }
  .legend-name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .legend-coh { font-size: 9px; color: var(--yellow); border: 1px solid rgba(255,209,102,0.35); padding: 0 4px; }
  .legend-cnt { font-size: 10px; color: var(--muted); min-width: 22px; text-align: right; }
  input[type="checkbox"] { accent-color: var(--cyan); cursor: pointer; }
  /* God Nodes */
  .god-item {
    display: flex;
    align-items: center;
    gap: 7px;
    width: 100%;
    text-align: left;
    background: var(--bg);
    color: var(--ink);
    border: 1px solid var(--border);
    padding: 5px 7px;
    margin-bottom: 4px;
    cursor: pointer;
    font-family: var(--mono);
    font-size: 11px;
  }
  .god-item:hover { border-color: var(--yellow); color: var(--yellow); }
  .god-rank { color: var(--magenta); font-weight: 800; font-size: 10px; width: 18px; flex-shrink: 0; }
  .god-lbl { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .god-deg { color: var(--green); font-size: 10px; flex-shrink: 0; }
  /* Center Canvas */
  #stage {
    position: relative;
    overflow: hidden;
    min-width: 0;
    min-height: 0;
    background: rgba(6, 9, 18, 0.72);
  }
  #canvas {
    display: block;
    width: 100%;
    height: 100%;
    cursor: grab;
  }
  #canvas:active { cursor: grabbing; }
  #path-banner {
    display: none;
    position: absolute;
    top: 10px;
    left: 50%;
    transform: translateX(-50%);
    padding: 5px 12px;
    background: rgba(11, 14, 24, 0.94);
    border: 1px solid var(--magenta);
    color: var(--ink);
    font-size: 11px;
    box-shadow: 0 0 14px rgba(255, 42, 109, 0.25);
    z-index: 5;
    white-space: nowrap;
  }
  #path-banner b { color: var(--magenta); }
  #tooltip {
    display: none;
    position: fixed;
    pointer-events: none;
    z-index: 50;
    max-width: 280px;
    padding: 7px 9px;
    background: rgba(11, 14, 24, 0.97);
    border: 1px solid var(--cyan);
    box-shadow: 0 6px 22px rgba(0, 0, 0, 0.65);
    font-size: 11px;
  }
  #tooltip .tt-title { font-weight: 800; color: var(--ink); margin-bottom: 2px; }
  #tooltip .tt-meta { color: var(--muted); font-size: 10px; }
  #hotkey-strip {
    position: absolute;
    bottom: 10px;
    left: 10px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding: 5px 10px;
    background: rgba(11, 14, 24, 0.88);
    border: 1px solid var(--border);
    font-size: 10px;
    color: var(--muted);
    pointer-events: none;
  }
  #hotkey-strip kbd {
    background: var(--panel-2);
    border: 1px solid var(--border-hi);
    color: var(--cyan);
    padding: 0 4px;
    font-family: var(--mono);
    font-size: 9px;
    margin-right: 2px;
  }
  #glyph-legend {
    position: absolute;
    bottom: 10px;
    right: 10px;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 5px 10px;
    background: rgba(11, 14, 24, 0.88);
    border: 1px solid var(--border);
    font-size: 10px;
    color: var(--muted);
    pointer-events: none;
  }
  .gl-item { display: inline-flex; align-items: center; gap: 4px; }
  .gl-line { width: 16px; height: 0; border-top: 2px solid var(--green); display: inline-block; }
  .gl-line.inf { border-top: 2px dashed var(--cyan); }
  .gl-line.amb { border-top: 2px dotted var(--yellow); }
  /* Right Inspector Drawer Tabs */
  .tabs {
    display: grid;
    grid-template-columns: 1fr 1fr;
    border-bottom: 2px solid var(--border);
  }
  .tab-btn {
    background: var(--bg);
    color: var(--muted);
    border: 0;
    border-right: 1px solid var(--border);
    padding: 8px 6px;
    font-family: var(--mono);
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 0.14em;
    cursor: pointer;
    text-transform: uppercase;
  }
  .tab-btn:last-child { border-right: 0; }
  .tab-btn[aria-selected="true"] {
    background: var(--panel-2);
    color: var(--cyan);
    box-shadow: inset 0 -2px 0 var(--cyan);
  }
  .tab-pane { display: none; flex: 1; min-height: 0; overflow-y: auto; padding: 12px; }
  .tab-pane.active { display: block; }
  .node-card-title { font-size: 14px; font-weight: 800; color: var(--ink); word-break: break-word; margin-bottom: 6px; }
  .badge-row { display: flex; flex-wrap: wrap; gap: 5px; margin-bottom: 10px; }
  .badge {
    font-size: 9px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    padding: 2px 6px;
    border: 1px solid var(--border-hi);
    background: var(--bg);
    color: var(--ink);
  }
  .badge.god { border-color: var(--yellow); color: var(--yellow); background: rgba(255,209,102,0.10); }
  .badge.type { border-color: var(--purple); color: #c4b5fd; }
  .deg-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 5px;
    margin-bottom: 10px;
  }
  .deg-box {
    background: var(--bg);
    border: 1px solid var(--border);
    padding: 5px 6px;
    text-align: center;
  }
  .deg-box .v { font-size: 14px; font-weight: 800; color: var(--cyan); }
  .deg-box .k { font-size: 9px; color: var(--muted); letter-spacing: 0.08em; }
  .field { margin-bottom: 8px; }
  .field .fk { font-size: 9px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.1em; margin-bottom: 2px; }
  .field .fv {
    background: var(--bg);
    border: 1px solid var(--border);
    padding: 5px 7px;
    word-break: break-word;
    font-size: 11px;
    color: var(--ink);
  }
  .conn-btn {
    display: flex;
    flex-direction: column;
    gap: 2px;
    width: 100%;
    text-align: left;
    background: var(--bg);
    border: 1px solid var(--border);
    border-left: 3px solid var(--cyan);
    color: var(--ink);
    padding: 5px 7px;
    margin-bottom: 4px;
    cursor: pointer;
    font-family: var(--mono);
  }
  .conn-btn:hover { border-color: var(--cyan); background: var(--panel-2); }
  .conn-btn.EXTRACTED { border-left-color: var(--green); }
  .conn-btn.INFERRED { border-left-color: var(--cyan); }
  .conn-btn.AMBIGUOUS { border-left-color: var(--yellow); }
  .conn-top { display: flex; justify-content: space-between; gap: 6px; font-size: 11px; font-weight: 700; }
  .conn-sub { font-size: 9px; color: var(--muted); }
  .path-chain {
    background: var(--bg);
    border: 1px solid var(--magenta);
    padding: 8px;
    margin-bottom: 10px;
  }
  .path-step {
    font-size: 11px;
    padding: 2px 0;
  }
  .path-step .arrow { color: var(--magenta); font-size: 10px; padding-left: 6px; }
  .intel-card {
    background: var(--bg);
    border: 1px solid var(--border);
    padding: 7px 8px;
    margin-bottom: 6px;
    font-size: 11px;
  }
  .intel-card.clickable { cursor: pointer; width: 100%; text-align: left; font-family: var(--mono); color: var(--ink); display: block; }
  .intel-card.clickable:hover { border-color: var(--magenta); background: var(--panel-2); }
  .empty-state {
    padding: 18px 10px;
    border: 1px dashed var(--border-hi);
    color: var(--muted);
    text-align: center;
    font-size: 11px;
  }
  .bar-track {
    height: 8px;
    background: var(--bg);
    border: 1px solid var(--border);
    margin: 6px 0 4px;
    display: flex;
    overflow: hidden;
  }
  .bar-ext { background: var(--green); }
  .bar-inf { background: var(--cyan); }
  .bar-amb { background: var(--yellow); }
  /* Responsive */
  @media (max-width: 1080px) {
    #workspace { grid-template-columns: 230px 1fr 270px; }
    .kpi-strip { display: none; }
  }
  @media (max-width: 820px) {
    html, body { overflow: auto; }
    #cabinet { height: auto; min-height: 100vh; }
    #workspace { grid-template-columns: 1fr; }
    #stage { height: 420px; }
    #left-rail, #right-rail { border: 0; border-top: 2px solid var(--border); max-height: 360px; }
    #glyph-legend, #hotkey-strip { display: none; }
  }
  @media (prefers-reduced-motion: reduce) {
    html[data-crt="on"] body::after { display: none; }
    .btn { transition: none; }
  }
</style>
</head>
<body>
<div id="cabinet">
  <header id="hud">
    <div class="brand">
      <!-- Purple-horned pixel daemon mascot -->
      <svg width="24" height="24" viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">
        <rect x="2" y="1" width="2" height="2" fill="#FF2A6D"/>
        <rect x="12" y="1" width="2" height="2" fill="#FF2A6D"/>
        <rect x="3" y="3" width="10" height="9" fill="#8B5CF6"/>
        <rect x="2" y="4" width="12" height="7" fill="#8B5CF6"/>
        <rect x="4" y="6" width="3" height="3" fill="#060912"/>
        <rect x="9" y="6" width="3" height="3" fill="#060912"/>
        <rect x="5" y="7" width="2" height="2" fill="#00E5FF"/>
        <rect x="10" y="7" width="2" height="2" fill="#00E5FF"/>
        <rect x="4" y="12" width="2" height="2" fill="#6D28D9"/>
        <rect x="10" y="12" width="2" height="2" fill="#6D28D9"/>
        <rect x="4" y="14" width="2" height="1" fill="#00E5FF"/>
        <rect x="10" y="14" width="2" height="1" fill="#00E5FF"/>
      </svg>
      <div class="brand-title">SWARMZ <span>// SECOND BRAIN</span></div>
      <span class="status-pill"><i class="px-dot"></i>INDEXED</span>
    </div>

    <div class="kpi-strip" id="kpi-strip"></div>

    <div class="hud-actions">
      <button class="btn" id="btn-fit" title="Fit graph (F)">Fit</button>
      <button class="btn" id="btn-freeze" aria-pressed="false" title="Pause physics (Space)">Freeze</button>
      <button class="btn" id="btn-hulls" aria-pressed="true" title="Toggle cluster zones (H)">Hulls</button>
      <button class="btn warn" id="btn-path" aria-pressed="false" title="Shortest-path mode (P)">Path Mode</button>
      <button class="btn" id="btn-crt" aria-pressed="true" title="Toggle CRT scanlines">CRT</button>
      <button class="btn" id="btn-reset" title="Reset filters and selection (Esc)">Reset</button>
    </div>
  </header>

  <main id="workspace">
    <!-- Left Tactical Rail -->
    <aside id="left-rail">
      <div class="pane-section">
        <div class="sec-title">SEARCH <span class="sub">/</span></div>
        <input id="search" type="search" placeholder="Search nodes, files, relations..." autocomplete="off" />
        <div id="search-results"></div>
      </div>

      <div class="pane-section">
        <div class="sec-title">FILTERS</div>
        <div class="chip-row" id="conf-filters"></div>
        <div class="chip-row" id="type-filters"></div>
        <div class="chip-row" id="hop-filters"></div>
      </div>

      <div class="pane-section scroll-area">
        <div class="sec-title">CLUSTERS <span class="sub" id="cluster-summary"></span></div>
        <div class="legend-ctrl">
          <label><input type="checkbox" id="select-all-cb" checked /> ALL CLUSTERS</label>
          <span style="font-size:9px">COH · CNT</span>
        </div>
        <div id="legend-list"></div>

        <div class="sec-title magenta" style="margin-top:14px">GOD NODES <span class="sub">TOP HUBS</span></div>
        <div id="god-list"></div>
      </div>
    </aside>

    <!-- Center Interactive Canvas -->
    <section id="stage">
      <canvas id="canvas"></canvas>
      <div id="path-banner"></div>
      <div id="tooltip"></div>
      <div id="hotkey-strip">
        <span><kbd>/</kbd>Search</span>
        <span><kbd>F</kbd>Fit</span>
        <span><kbd>P</kbd>Path</span>
        <span><kbd>H</kbd>Hulls</span>
        <span><kbd>Space</kbd>Freeze</span>
        <span><kbd>Esc</kbd>Clear</span>
      </div>
      <div id="glyph-legend">
        <span class="gl-item"><i class="gl-line"></i>EXTRACTED</span>
        <span class="gl-item"><i class="gl-line inf"></i>INFERRED</span>
        <span class="gl-item"><i class="gl-line amb"></i>AMBIGUOUS</span>
      </div>
    </section>

    <!-- Right Inspector / Intel Drawer -->
    <aside id="right-rail">
      <div class="tabs" role="tablist">
        <button class="tab-btn" id="tab-inspect" role="tab" aria-selected="true" aria-controls="pane-inspect">Inspect</button>
        <button class="tab-btn" id="tab-intel" role="tab" aria-selected="false" aria-controls="pane-intel">Intel</button>
      </div>
      <div class="tab-pane active" id="pane-inspect" role="tabpanel" aria-labelledby="tab-inspect"></div>
      <div class="tab-pane" id="pane-intel" role="tabpanel" aria-labelledby="tab-intel"></div>
    </aside>
  </main>
</div>

<script id="brain-data" type="application/json">${safeJson}</script>
<script>
(() => {
  'use strict';

  const DATA = JSON.parse(document.getElementById('brain-data').textContent);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Color & lookup maps
  const commMap = new Map(DATA.communities.map((c) => [c.id, c]));
  const nodeMap = new Map(DATA.nodes.map((n) => [n.id, n]));
  const adj = new Map(DATA.nodes.map((n) => [n.id, []]));
  for (const e of DATA.edges) {
    if (adj.has(e.source)) adj.get(e.source).push({ neighbor: e.target, edge: e, dir: 'out' });
    if (adj.has(e.target)) adj.get(e.target).push({ neighbor: e.source, edge: e, dir: 'in' });
  }

  // Deterministic seeded PRNG for stable layouts across reloads
  let seed = 0x5A771F;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Seed node positions grouped by community ring
  const nComms = Math.max(1, DATA.communities.length);
  const ringR = Math.max(190, Math.min(460, 140 + Math.sqrt(DATA.nodes.length) * 32));
  const commAnchor = new Map();
  DATA.communities.forEach((c, idx) => {
    const a = (idx / nComms) * Math.PI * 2 - Math.PI / 2;
    commAnchor.set(c.id, { x: Math.cos(a) * ringR, y: Math.sin(a) * ringR });
  });

  const simNodes = DATA.nodes.map((n) => {
    const anc = commAnchor.get(n.community) ?? { x: 0, y: 0 };
    const spread = 45 + Math.sqrt(Math.max(1, commMap.get(n.community)?.count ?? 4)) * 22;
    const theta = rand() * Math.PI * 2;
    const r = Math.sqrt(rand()) * spread;
    return {
      ...n,
      x: anc.x + Math.cos(theta) * r,
      y: anc.y + Math.sin(theta) * r,
      vx: 0,
      vy: 0,
      pinned: false,
      radius: Math.max(7, Math.min(20, 6.5 + Math.sqrt(n.degree || 0) * 2.2)),
      color: commMap.get(n.community)?.color ?? '#00E5FF',
    };
  });
  const simNodeMap = new Map(simNodes.map((n) => [n.id, n]));

  // Interactive State
  const state = {
    activeClusters: new Set(DATA.communities.map((c) => c.id)),
    activeConfs: new Set(['EXTRACTED', 'INFERRED', 'AMBIGUOUS']),
    activeTypes: new Set(['document', 'concept', 'rationale', 'code', 'image', 'paper']),
    hopDepth: 0, // 0 = all, 1 = 1-hop, 2 = 2-hop
    selectedId: null,
    hoveredId: null,
    frozen: false,
    showHulls: true,
    crtOn: true,
    pathMode: false,
    pathStartId: null,
    pathResult: null, // { nodes: [id...], edges: Set<edgeId> }
    tab: 'inspect',
    searchQuery: '',
    alpha: reducedMotion ? 0.25 : 1.0,
    pulsePhase: 0,
    cam: { x: 0, y: 0, zoom: 1 },
  };

  // Precompute visible sets
  function getHopSet(rootId, maxHops) {
    if (!rootId || maxHops <= 0) return null;
    const visited = new Set([rootId]);
    let frontier = [rootId];
    for (let d = 0; d < maxHops; d++) {
      const next = [];
      for (const id of frontier) {
        for (const item of (adj.get(id) ?? [])) {
          if (!visited.has(item.neighbor) && state.activeConfs.has(item.edge.confidence)) {
            visited.add(item.neighbor);
            next.push(item.neighbor);
          }
        }
      }
      frontier = next;
    }
    return visited;
  }

  function findShortestPath(startId, endId) {
    if (!startId || !endId || startId === endId) return null;
    const queue = [startId];
    const prev = new Map([[startId, null]]);
    while (queue.length > 0) {
      const cur = queue.shift();
      if (cur === endId) break;
      for (const item of (adj.get(cur) ?? [])) {
        if (!prev.has(item.neighbor) && state.activeConfs.has(item.edge.confidence)) {
          prev.set(item.neighbor, { from: cur, edge: item.edge });
          queue.push(item.neighbor);
        }
      }
    }
    if (!prev.has(endId)) return null;
    const nodes = [];
    const edgeIds = new Set();
    const steps = [];
    let cur = endId;
    while (cur !== null) {
      nodes.unshift(cur);
      const p = prev.get(cur);
      if (p) {
        edgeIds.add(p.edge.id);
        steps.unshift({ from: p.from, to: cur, relation: p.edge.relation, confidence: p.edge.confidence });
        cur = p.from;
      } else {
        cur = null;
      }
    }
    return { nodes, edgeIds, steps };
  }

  function computeVisibility() {
    const hopSet = state.selectedId ? getHopSet(state.selectedId, state.hopDepth) : null;
    const visibleNodes = new Set();
    for (const n of simNodes) {
      if (!state.activeClusters.has(n.community)) continue;
      if (!state.activeTypes.has(n.file_type)) continue;
      if (hopSet && !hopSet.has(n.id)) continue;
      visibleNodes.add(n.id);
    }
    const visibleEdges = DATA.edges.filter((e) =>
      state.activeConfs.has(e.confidence) && visibleNodes.has(e.source) && visibleNodes.has(e.target)
    );
    const focusSet = new Set();
    if (state.selectedId && visibleNodes.has(state.selectedId)) {
      focusSet.add(state.selectedId);
      for (const e of visibleEdges) {
        if (e.source === state.selectedId) focusSet.add(e.target);
        if (e.target === state.selectedId) focusSet.add(e.source);
      }
    }
    if (state.pathResult) {
      for (const id of state.pathResult.nodes) focusSet.add(id);
    }
    return { visibleNodes, visibleEdges, focusSet };
  }

  // DOM Builders
  function renderHudKpis() {
    const m = DATA.meta;
    document.getElementById('kpi-strip').innerHTML = [
      ['NODES', m.node_count, 'cyan'],
      ['EDGES', m.edge_count, ''],
      ['CLUSTERS', m.cluster_count, ''],
      ['GODS', m.god_count, 'yellow'],
      ['EXTRACTED', m.extracted_pct + '%', 'green'],
    ].map(([k, v, cls]) => \`<div class="kpi \${cls}"><span>\${k}</span><b>\${esc(v)}</b></div>\`).join('');
  }

  function renderFilterChips() {
    const confs = ['EXTRACTED', 'INFERRED', 'AMBIGUOUS'];
    document.getElementById('conf-filters').innerHTML = confs.map((c) =>
      \`<button class="chip \${state.activeConfs.has(c) ? 'on' : ''}" data-conf="\${c}">\${c.slice(0, 3)}</button>\`
    ).join('');

    const presentTypes = [...new Set(DATA.nodes.map((n) => n.file_type))].sort();
    document.getElementById('type-filters').innerHTML = presentTypes.map((t) =>
      \`<button class="chip \${state.activeTypes.has(t) ? 'on' : ''}" data-type="\${esc(t)}">\${esc(t)}</button>\`
    ).join('');

    const hops = [[0, 'ALL HOPS'], [1, '1-HOP'], [2, '2-HOP']];
    document.getElementById('hop-filters').innerHTML = hops.map(([h, lbl]) =>
      \`<button class="chip \${state.hopDepth === h ? 'on' : ''}" data-hop="\${h}">\${lbl}</button>\`
    ).join('');

    document.querySelectorAll('#conf-filters .chip').forEach((el) => {
      el.addEventListener('click', () => {
        const c = el.dataset.conf;
        if (state.activeConfs.has(c) && state.activeConfs.size > 1) state.activeConfs.delete(c);
        else state.activeConfs.add(c);
        renderFilterChips();
        renderInspect();
      });
    });
    document.querySelectorAll('#type-filters .chip').forEach((el) => {
      el.addEventListener('click', () => {
        const t = el.dataset.type;
        if (state.activeTypes.has(t) && state.activeTypes.size > 1) state.activeTypes.delete(t);
        else state.activeTypes.add(t);
        renderFilterChips();
      });
    });
    document.querySelectorAll('#hop-filters .chip').forEach((el) => {
      el.addEventListener('click', () => {
        state.hopDepth = Number(el.dataset.hop);
        renderFilterChips();
      });
    });
  }

  function renderLegend() {
    document.getElementById('cluster-summary').textContent = \`\${state.activeClusters.size}/\${DATA.communities.length}\`;
    const allCb = document.getElementById('select-all-cb');
    allCb.checked = state.activeClusters.size === DATA.communities.length;
    allCb.indeterminate = state.activeClusters.size > 0 && state.activeClusters.size < DATA.communities.length;

    const list = document.getElementById('legend-list');
    list.innerHTML = DATA.communities.map((c) => {
      const active = state.activeClusters.has(c.id);
      return \`<div class="legend-row \${active ? '' : 'dim'}" data-comm="\${esc(c.id)}">
        <input type="checkbox" class="comm-cb" data-comm="\${esc(c.id)}" \${active ? 'checked' : ''} />
        <span class="legend-swatch" style="background:\${esc(c.color)}"></span>
        <span class="legend-name" title="\${esc(c.label)}">\${esc(c.label)}</span>
        \${c.cohesion !== null ? \`<span class="legend-coh" title="Cohesion score">\${c.cohesion.toFixed(2)}</span>\` : ''}
        <span class="legend-cnt">\${c.count}</span>
      </div>\`;
    }).join('');

    list.querySelectorAll('.comm-cb').forEach((cb) => {
      cb.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const cid = cb.dataset.comm;
        if (cb.checked) state.activeClusters.add(cid);
        else state.activeClusters.delete(cid);
        renderLegend();
      });
    });
    list.querySelectorAll('.legend-row').forEach((row) => {
      row.addEventListener('click', () => {
        const cid = row.dataset.comm;
        if (!state.activeClusters.has(cid)) {
          state.activeClusters.add(cid);
          renderLegend();
        }
        zoomToCluster(cid);
      });
    });
  }

  function renderGodNodes() {
    const el = document.getElementById('god-list');
    el.innerHTML = DATA.godNodes.slice(0, 8).map((g, i) =>
      \`<button class="god-item" data-id="\${esc(g.id)}">
        <span class="god-rank">#\${i + 1}</span>
        <span class="god-lbl" title="\${esc(g.label)}">\${esc(g.label)}</span>
        <span class="god-deg">\${g.degree}</span>
      </button>\`
    ).join('') || '<div class="empty-state">No hubs indexed.</div>';

    el.querySelectorAll('.god-item').forEach((b) => {
      b.addEventListener('click', () => focusNode(b.dataset.id, true));
    });
  }

  function renderPathBanner() {
    const el = document.getElementById('path-banner');
    if (!state.pathMode && !state.pathResult) {
      el.style.display = 'none';
      return;
    }
    el.style.display = 'block';
    if (state.pathMode && !state.pathStartId) {
      el.innerHTML = '<b>PATH MODE:</b> click the source node to start trace';
    } else if (state.pathMode && state.pathStartId && !state.pathResult) {
      const s = nodeMap.get(state.pathStartId);
      el.innerHTML = \`<b>PATH MODE:</b> from \${esc(s?.label ?? state.pathStartId)} → click target node\`;
    } else if (state.pathResult) {
      el.innerHTML = \`<b>SHORTEST PATH:</b> \${state.pathResult.steps.length} hop(s) across \${state.pathResult.nodes.length} nodes\`;
    }
  }

  function renderInspect() {
    const pane = document.getElementById('pane-inspect');
    let html = '';

    if (state.pathResult) {
      html += '<div class="sec-title magenta">ACTIVE PATH TRACE</div><div class="path-chain">';
      for (let i = 0; i < state.pathResult.nodes.length; i++) {
        const nd = nodeMap.get(state.pathResult.nodes[i]);
        html += \`<div class="path-step">▸ <b>\${esc(nd?.label ?? state.pathResult.nodes[i])}</b>\`;
        if (i < state.pathResult.steps.length) {
          const st = state.pathResult.steps[i];
          html += \`<div class="arrow">└─ [\${esc(st.relation)} · \${esc(st.confidence)}]</div>\`;
        }
        html += '</div>';
      }
      html += '</div>';
    }

    if (!state.selectedId || !simNodeMap.has(state.selectedId)) {
      html += \`<div class="empty-state">
        Click any node on the canvas, pick a <b>God Node</b>, or press <kbd>/</kbd> to search.<br/><br/>
        Toggle <b>Path Mode</b> (<kbd>P</kbd>) and click two nodes to trace the shortest conceptual chain.
      </div>\`;
      pane.innerHTML = html;
      return;
    }

    const n = simNodeMap.get(state.selectedId);
    const comm = commMap.get(n.community);
    const conns = (adj.get(n.id) ?? [])
      .filter((c) => state.activeConfs.has(c.edge.confidence))
      .sort((a, b) => b.edge.confidence_score - a.edge.confidence_score);

    html += \`
      <div class="node-card-title">\${esc(n.label)}</div>
      <div class="badge-row">
        \${n.is_god ? '<span class="badge god">★ GOD NODE</span>' : ''}
        <span class="badge type">\${esc(n.file_type)}</span>
        <span class="badge" style="border-color:\${esc(comm?.color ?? '#00E5FF')};color:\${esc(comm?.color ?? '#00E5FF')}">\${esc(comm?.label ?? n.community_name)}</span>
      </div>
      <div class="deg-grid">
        <div class="deg-box"><div class="v">\${n.degree}</div><div class="k">TOTAL</div></div>
        <div class="deg-box"><div class="v">\${n.in_degree}</div><div class="k">IN</div></div>
        <div class="deg-box"><div class="v">\${n.out_degree}</div><div class="k">OUT</div></div>
      </div>
      \${n.source_file ? \`<div class="field"><div class="fk">Source File</div><div class="fv">\${esc(n.source_file)}\${n.source_location ? ' · ' + esc(n.source_location) : ''}</div></div>\` : ''}
      \${n.rationale ? \`<div class="field"><div class="fk">Rationale</div><div class="fv">\${esc(n.rationale)}</div></div>\` : ''}
      <div class="field"><div class="fk">Node ID</div><div class="fv" style="color:var(--muted);font-size:10px">\${esc(n.id)}</div></div>
      <div class="sec-title" style="margin-top:12px">CONNECTIONS <span class="sub">\${conns.length}</span></div>
    \`;

    if (conns.length === 0) {
      html += '<div class="empty-state">No visible connections under current filters.</div>';
    } else {
      for (const c of conns.slice(0, 60)) {
        const nb = nodeMap.get(c.neighbor);
        const arrow = c.dir === 'out' ? '→' : '←';
        html += \`<button class="conn-btn \${esc(c.edge.confidence)}" data-id="\${esc(c.neighbor)}">
          <div class="conn-top"><span>\${arrow} \${esc(nb?.label ?? c.neighbor)}</span><span>\${c.edge.confidence_score.toFixed(2)}</span></div>
          <div class="conn-sub">\${esc(c.edge.relation)} · \${esc(c.edge.confidence)}</div>
        </button>\`;
      }
      if (conns.length > 60) {
        html += \`<div style="color:var(--muted);font-size:10px;padding:4px 0">+ \${conns.length - 60} more connections</div>\`;
      }
    }

    pane.innerHTML = html;
    pane.querySelectorAll('.conn-btn').forEach((b) => {
      b.addEventListener('click', () => focusNode(b.dataset.id, true));
    });
  }

  function renderIntel() {
    const pane = document.getElementById('pane-intel');
    const m = DATA.meta;
    const total = Math.max(1, m.edge_count);
    const pExt = (m.extracted_count / total) * 100;
    const pInf = (m.inferred_count / total) * 100;
    const pAmb = (m.ambiguous_count / total) * 100;

    let html = \`
      <div class="sec-title">CONFIDENCE AUDIT</div>
      <div class="intel-card">
        <div class="bar-track">
          <div class="bar-ext" style="width:\${pExt}%"></div>
          <div class="bar-inf" style="width:\${pInf}%"></div>
          <div class="bar-amb" style="width:\${pAmb}%"></div>
        </div>
        <div style="display:flex;justify-content:space-between;font-size:10px;color:var(--muted)">
          <span style="color:var(--green)">EXT \${m.extracted_count}</span>
          <span style="color:var(--cyan)">INF \${m.inferred_count}</span>
          <span style="color:var(--yellow)">AMB \${m.ambiguous_count}</span>
        </div>
      </div>
      <div class="intel-card" style="font-size:10px;color:var(--muted)">
        <div>GRAPHIFY: <b style="color:var(--ink)">v\${esc(m.graphify_version)}</b></div>
        <div>RENDERED: <b style="color:var(--ink)">\${esc(m.generated_at.slice(0, 19).replace('T', ' '))}Z</b></div>
        <div>MODE: <b style="color:var(--cyan)">\${m.directed ? 'DIRECTED' : 'UNDIRECTED'} · OFFLINE</b></div>
      </div>
    \`;

    html += \`<div class="sec-title magenta" style="margin-top:12px">SURPRISING BRIDGES <span class="sub">\${DATA.surprises.length}</span></div>\`;
    if (DATA.surprises.length === 0) {
      html += '<div class="intel-card" style="color:var(--muted)">No cross-community surprises recorded.</div>';
    } else {
      for (const s of DATA.surprises.slice(0, 10)) {
        const clickable = s.source && s.target && nodeMap.has(s.source) && nodeMap.has(s.target);
        if (clickable) {
          html += \`<button class="intel-card clickable surprise-btn" data-src="\${esc(s.source)}" data-tgt="\${esc(s.target)}">
            <div><b style="color:var(--cyan)">\${esc(s.source_label)}</b> ⇄ <b style="color:var(--magenta)">\${esc(s.target_label)}</b></div>
            <div style="color:var(--muted);font-size:10px;margin-top:2px">\${esc(s.relation)}\${s.why ? ' — ' + esc(s.why) : ''}</div>
          </button>\`;
        } else {
          html += \`<div class="intel-card">\${esc(s.source_label)} ⇄ \${esc(s.target_label)}<div style="color:var(--muted);font-size:10px">\${esc(s.why || s.relation)}</div></div>\`;
        }
      }
    }

    if (DATA.questions.length > 0) {
      html += \`<div class="sec-title" style="margin-top:12px">SUGGESTED QUESTIONS</div>\`;
      for (const q of DATA.questions.slice(0, 8)) {
        html += \`<div class="intel-card" style="color:var(--ink)">▸ \${esc(q)}</div>\`;
      }
    }

    if (DATA.hyperedges.length > 0) {
      html += \`<div class="sec-title" style="margin-top:12px">HYPEREDGES <span class="sub">\${DATA.hyperedges.length}</span></div>\`;
      for (const h of DATA.hyperedges.slice(0, 10)) {
        html += \`<div class="intel-card">
          <div style="color:var(--yellow);font-weight:700">\${esc(h.label)}</div>
          <div style="color:var(--muted);font-size:10px">\${esc(h.relation)} · \${h.nodes.length} nodes · \${esc(h.confidence)}</div>
        </div>\`;
      }
    }

    pane.innerHTML = html;
    pane.querySelectorAll('.surprise-btn').forEach((b) => {
      b.addEventListener('click', () => {
        const res = findShortestPath(b.dataset.src, b.dataset.tgt);
        state.pathResult = res;
        state.pathMode = false;
        state.pathStartId = null;
        document.getElementById('btn-path').setAttribute('aria-pressed', 'false');
        state.selectedId = b.dataset.src;
        switchTab('inspect');
        renderInspect();
        renderPathBanner();
        const a = simNodeMap.get(b.dataset.src);
        const c = simNodeMap.get(b.dataset.tgt);
        if (a && c) {
          state.cam.x = (a.x + c.x) / 2;
          state.cam.y = (a.y + c.y) / 2;
        }
      });
    });
  }

  function switchTab(tab) {
    state.tab = tab;
    document.getElementById('tab-inspect').setAttribute('aria-selected', String(tab === 'inspect'));
    document.getElementById('tab-intel').setAttribute('aria-selected', String(tab === 'intel'));
    document.getElementById('pane-inspect').classList.toggle('active', tab === 'inspect');
    document.getElementById('pane-intel').classList.toggle('active', tab === 'intel');
  }

  // Camera & Canvas Helpers
  const canvas = document.getElementById('canvas');
  const ctx = canvas.getContext('2d');
  let cw = 800, ch = 600, dpr = 1;

  function resize() {
    const rect = canvas.parentElement.getBoundingClientRect();
    dpr = Math.min(2, window.devicePixelRatio || 1);
    cw = Math.max(100, Math.floor(rect.width));
    ch = Math.max(100, Math.floor(rect.height));
    canvas.width = Math.floor(cw * dpr);
    canvas.height = Math.floor(ch * dpr);
  }

  const worldToScreen = (wx, wy) => ({
    x: (wx - state.cam.x) * state.cam.zoom + cw / 2,
    y: (wy - state.cam.y) * state.cam.zoom + ch / 2,
  });
  const screenToWorld = (sx, sy) => ({
    x: (sx - cw / 2) / state.cam.zoom + state.cam.x,
    y: (sy - ch / 2) / state.cam.zoom + state.cam.y,
  });

  function fitView(nodeFilter = null) {
    const targets = simNodes.filter((n) => nodeFilter ? nodeFilter(n) : state.activeClusters.has(n.community));
    if (targets.length === 0) return;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const n of targets) {
      minX = Math.min(minX, n.x - 40);
      maxX = Math.max(maxX, n.x + 40);
      minY = Math.min(minY, n.y - 40);
      maxY = Math.max(maxY, n.y + 40);
    }
    const w = Math.max(120, maxX - minX);
    const h = Math.max(120, maxY - minY);
    state.cam.x = (minX + maxX) / 2;
    state.cam.y = (minY + maxY) / 2;
    state.cam.zoom = Math.max(0.18, Math.min(2.2, Math.min((cw * 0.84) / w, (ch * 0.82) / h)));
  }

  function zoomToCluster(cid) {
    fitView((n) => n.community === cid);
  }

  function focusNode(id, zoomIn = false) {
    const n = simNodeMap.get(id);
    if (!n) return;
    if (!state.activeClusters.has(n.community)) {
      state.activeClusters.add(n.community);
      renderLegend();
    }
    state.selectedId = id;
    state.cam.x = n.x;
    state.cam.y = n.y;
    if (zoomIn && state.cam.zoom < 1.05) state.cam.zoom = 1.15;
    switchTab('inspect');
    renderInspect();
    renderPathBanner();
  }

  // Force-directed physics step
  function stepPhysics() {
    if (state.frozen || state.alpha < 0.012) return;
    const nCount = simNodes.length;
    const repulsion = Math.min(9000, 2600 + nCount * 16);
    const springLen = 84;
    const springK = 0.045;
    const grav = 0.016;
    const commGravity = 0.022;

    // Pairwise repulsion (spatial grid skip threshold for smoothness)
    for (let i = 0; i < nCount; i++) {
      const a = simNodes[i];
      if (!state.activeClusters.has(a.community)) continue;
      for (let j = i + 1; j < nCount; j++) {
        const b = simNodes[j];
        if (!state.activeClusters.has(b.community)) continue;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let d2 = dx * dx + dy * dy + 0.1;
        if (d2 > 220000) continue;
        const d = Math.sqrt(d2);
        const f = (repulsion / d2) * state.alpha;
        const fx = (dx / d) * f;
        const fy = (dy / d) * f;
        if (!a.pinned) { a.vx -= fx; a.vy -= fy; }
        if (!b.pinned) { b.vx += fx; b.vy += fy; }
      }
    }

    // Spring attraction along edges
    for (const e of DATA.edges) {
      if (!state.activeConfs.has(e.confidence)) continue;
      const a = simNodeMap.get(e.source);
      const b = simNodeMap.get(e.target);
      if (!a || !b || !state.activeClusters.has(a.community) || !state.activeClusters.has(b.community)) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.sqrt(dx * dx + dy * dy) || 0.01;
      const target = a.community === b.community ? springLen : springLen * 1.9;
      const f = (d - target) * springK * (e.confidence === 'EXTRACTED' ? 1.15 : 0.7) * state.alpha;
      const fx = (dx / d) * f;
      const fy = (dy / d) * f;
      if (!a.pinned) { a.vx += fx; a.vy += fy; }
      if (!b.pinned) { b.vx -= fx; b.vy -= fy; }
    }

    // Gravity toward origin & community anchor
    for (const n of simNodes) {
      if (n.pinned || !state.activeClusters.has(n.community)) continue;
      const anc = commAnchor.get(n.community) ?? { x: 0, y: 0 };
      n.vx += (-n.x * grav + (anc.x - n.x) * commGravity) * state.alpha;
      n.vy += (-n.y * grav + (anc.y - n.y) * commGravity) * state.alpha;
      n.vx *= 0.80;
      n.vy *= 0.80;
      const maxV = 24;
      n.vx = Math.max(-maxV, Math.min(maxV, n.vx));
      n.vy = Math.max(-maxV, Math.min(maxV, n.vy));
      n.x += n.vx;
      n.y += n.vy;
    }

    state.alpha *= 0.986;
  }

  // Convex hull (Andrew monotone chain)
  function convexHull(pts) {
    if (pts.length < 3) return pts;
    const sorted = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
    const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    const lo = [];
    for (const p of sorted) {
      while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop();
      lo.push(p);
    }
    const hi = [];
    for (let i = sorted.length - 1; i >= 0; i--) {
      const p = sorted[i];
      while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop();
      hi.push(p);
    }
    lo.pop();
    hi.pop();
    return lo.concat(hi);
  }

  function drawNodeGlyph(n, sx, sy, r, isFocused, isDim) {
    ctx.save();
    ctx.globalAlpha = isDim ? 0.16 : 1;

    // God node corner-bracket halo
    if (n.is_god && !isDim) {
      const b = r + 6;
      const len = 5;
      ctx.strokeStyle = '#FFD166';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(sx - b, sy - b + len); ctx.lineTo(sx - b, sy - b); ctx.lineTo(sx - b + len, sy - b);
      ctx.moveTo(sx + b - len, sy - b); ctx.lineTo(sx + b, sy - b); ctx.lineTo(sx + b, sy - b + len);
      ctx.moveTo(sx - b, sy + b - len); ctx.lineTo(sx - b, sy + b); ctx.lineTo(sx - b + len, sy + b);
      ctx.moveTo(sx + b - len, sy + b); ctx.lineTo(sx + b, sy + b); ctx.lineTo(sx + b, sy + b - len);
      ctx.stroke();
    }

    // Selected / Hover glow rim
    if (isFocused || state.hoveredId === n.id || state.pathStartId === n.id) {
      ctx.shadowColor = state.pathStartId === n.id ? '#FF2A6D' : n.color;
      ctx.shadowBlur = 14;
    }

    ctx.fillStyle = '#0B0E18';
    ctx.strokeStyle = state.selectedId === n.id ? '#FFFFFF' : n.color;
    ctx.lineWidth = state.selectedId === n.id ? 2.4 : 1.7;

    if (n.file_type === 'code') {
      // Pixel IC chip square
      ctx.beginPath();
      ctx.rect(sx - r, sy - r, r * 2, r * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = n.color;
      ctx.fillRect(sx - r * 0.4, sy - r * 0.4, r * 0.8, r * 0.8);
    } else if (n.file_type === 'concept' || n.file_type === 'rationale') {
      // Diamond rune
      ctx.beginPath();
      ctx.moveTo(sx, sy - r * 1.15);
      ctx.lineTo(sx + r * 1.15, sy);
      ctx.lineTo(sx, sy + r * 1.15);
      ctx.lineTo(sx - r * 1.15, sy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = n.color;
      ctx.fillRect(sx - 2.5, sy - 2.5, 5, 5);
    } else if (n.file_type === 'image') {
      // Image frame glyph
      ctx.beginPath();
      ctx.rect(sx - r * 1.15, sy - r * 0.9, r * 2.3, r * 1.8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FF2A6D';
      ctx.fillRect(sx - r * 0.55, sy - r * 0.35, r * 0.4, r * 0.4);
      ctx.fillStyle = n.color;
      ctx.fillRect(sx - r * 0.1, sy, r * 0.7, r * 0.45);
    } else {
      // Document / Paper cartridge (beveled octagon)
      const c = Math.max(3, r * 0.42);
      ctx.beginPath();
      ctx.moveTo(sx - r + c, sy - r);
      ctx.lineTo(sx + r - c, sy - r);
      ctx.lineTo(sx + r, sy - r + c);
      ctx.lineTo(sx + r, sy + r - c);
      ctx.lineTo(sx + r - c, sy + r);
      ctx.lineTo(sx - r + c, sy + r);
      ctx.lineTo(sx - r, sy + r - c);
      ctx.lineTo(sx - r, sy - r + c);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = n.color;
      ctx.fillRect(sx - r * 0.45, sy - 2, r * 0.9, 4);
    }

    ctx.restore();
  }

  function renderFrame() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    const { visibleNodes, visibleEdges, focusSet } = computeVisibility();
    const hasFocus = focusSet.size > 0;

    // 1. Cluster Hulls
    if (state.showHulls) {
      for (const c of DATA.communities) {
        if (!state.activeClusters.has(c.id)) continue;
        const pts = [];
        for (const n of simNodes) {
          if (n.community === c.id && visibleNodes.has(n.id)) {
            pts.push(worldToScreen(n.x, n.y));
          }
        }
        if (pts.length === 0) continue;
        ctx.save();
        const pad = 26 * Math.max(0.55, Math.min(1.2, state.cam.zoom));
        if (pts.length >= 3) {
          const hull = convexHull(pts);
          const cx = hull.reduce((s, p) => s + p.x, 0) / hull.length;
          const cy = hull.reduce((s, p) => s + p.y, 0) / hull.length;
          ctx.beginPath();
          hull.forEach((p, idx) => {
            const dx = p.x - cx, dy = p.y - cy;
            const d = Math.hypot(dx, dy) || 1;
            const px = p.x + (dx / d) * pad;
            const py = p.y + (dy / d) * pad;
            if (idx === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          });
          ctx.closePath();
          ctx.fillStyle = c.color + '0C';
          ctx.strokeStyle = c.color + '3D';
          ctx.lineWidth = 1.2;
          ctx.setLineDash([5, 5]);
          ctx.fill();
          ctx.stroke();
        }
        // Cluster label at top-center
        let topP = pts[0];
        for (const p of pts) if (p.y < topP.y) topP = p;
        ctx.setLineDash([]);
        ctx.font = '700 10px ui-monospace, "Cascadia Mono", Menlo, monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = c.color + 'CC';
        ctx.fillText(c.label.toUpperCase(), topP.x, topP.y - pad * 0.85 - 6);
        ctx.restore();
      }
    }

    // 2. Edges
    const pathEdges = state.pathResult?.edgeIds ?? new Set();
    for (const e of visibleEdges) {
      const a = simNodeMap.get(e.source);
      const b = simNodeMap.get(e.target);
      const pa = worldToScreen(a.x, a.y);
      const pb = worldToScreen(b.x, b.y);
      const isPath = pathEdges.has(e.id);
      const isSelEdge = state.selectedId && (e.source === state.selectedId || e.target === state.selectedId);
      const isDim = hasFocus && !isPath && !isSelEdge;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      if (e.confidence === 'INFERRED') ctx.setLineDash([5, 4]);
      else if (e.confidence === 'AMBIGUOUS') ctx.setLineDash([2, 4]);
      ctx.strokeStyle = isPath
        ? '#FF2A6D'
        : isSelEdge
          ? (e.confidence === 'EXTRACTED' ? '#39FF88' : e.confidence === 'AMBIGUOUS' ? '#FFD166' : '#00E5FF')
          : e.confidence === 'EXTRACTED'
            ? 'rgba(57, 255, 136, 0.34)'
            : e.confidence === 'AMBIGUOUS'
              ? 'rgba(255, 209, 102, 0.34)'
              : 'rgba(0, 229, 255, 0.25)';
      ctx.globalAlpha = isDim ? 0.08 : 1;
      ctx.lineWidth = isPath ? 2.6 : isSelEdge ? 1.9 : 1;
      ctx.stroke();

      // Animated fiber packet pulse on focused or path edges
      if (!reducedMotion && (isPath || isSelEdge)) {
        const t = (state.pulsePhase * (isPath ? 1.1 : 0.7) + (Number(e.id.slice(2)) * 0.13)) % 1;
        const px = pa.x + (pb.x - pa.x) * t;
        const py = pa.y + (pb.y - pa.y) * t;
        ctx.setLineDash([]);
        ctx.fillStyle = isPath ? '#FFD166' : '#FFFFFF';
        ctx.fillRect(px - 2.5, py - 2.5, 5, 5);
      }
      ctx.restore();
    }

    // 3. Nodes
    for (const n of simNodes) {
      if (!visibleNodes.has(n.id)) continue;
      const p = worldToScreen(n.x, n.y);
      if (p.x < -60 || p.x > cw + 60 || p.y < -60 || p.y > ch + 60) continue;
      const isFocused = focusSet.has(n.id);
      const isDim = hasFocus && !isFocused;
      const r = Math.max(4, n.radius * Math.min(1.25, Math.max(0.55, state.cam.zoom)));
      drawNodeGlyph(n, p.x, p.y, r, isFocused, isDim);
    }

    // 4. Crisp Node Labels (zoom/focus-gated to stay uncluttered)
    ctx.save();
    ctx.font = '600 10px ui-monospace, "Cascadia Mono", Menlo, monospace';
    ctx.textAlign = 'center';
    for (const n of simNodes) {
      if (!visibleNodes.has(n.id)) continue;
      const showLabel =
        n.is_god ||
        n.id === state.selectedId ||
        n.id === state.hoveredId ||
        focusSet.has(n.id) ||
        state.cam.zoom >= 0.92;
      if (!showLabel) continue;
      const p = worldToScreen(n.x, n.y);
      if (p.x < -80 || p.x > cw + 80 || p.y < -40 || p.y > ch + 40) continue;
      const isDim = hasFocus && !focusSet.has(n.id);
      const r = Math.max(4, n.radius * Math.min(1.25, Math.max(0.55, state.cam.zoom)));
      const text = n.label.length > 26 ? n.label.slice(0, 24) + '…' : n.label;
      ctx.globalAlpha = isDim ? 0.16 : 0.95;
      const tw = ctx.measureText(text).width;
      ctx.fillStyle = 'rgba(6, 9, 18, 0.78)';
      ctx.fillRect(p.x - tw / 2 - 3, p.y + r + 4, tw + 6, 13);
      ctx.fillStyle = n.id === state.selectedId ? '#00E5FF' : n.is_god ? '#FFD166' : '#E6EDF3';
      ctx.fillText(text, p.x, p.y + r + 14);
    }
    ctx.restore();
  }

  // Hit-testing & Pointer Interactions
  function hitTest(sx, sy) {
    const { visibleNodes } = computeVisibility();
    let best = null;
    let bestD = Infinity;
    for (const n of simNodes) {
      if (!visibleNodes.has(n.id)) continue;
      const p = worldToScreen(n.x, n.y);
      const r = Math.max(10, n.radius * Math.min(1.25, Math.max(0.55, state.cam.zoom)) + 5);
      const d = Math.hypot(sx - p.x, sy - p.y);
      if (d <= r && d < bestD) { best = n; bestD = d; }
    }
    return best;
  }

  let dragMode = null; // 'pan' | 'node'
  let dragNode = null;
  let lastPtr = { x: 0, y: 0 };
  let movedDist = 0;

  canvas.addEventListener('pointerdown', (e) => {
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const hit = hitTest(sx, sy);
    lastPtr = { x: sx, y: sy };
    movedDist = 0;
    if (hit) {
      dragMode = 'node';
      dragNode = hit;
      hit.pinned = true;
    } else {
      dragMode = 'pan';
      dragNode = null;
    }
    canvas.setPointerCapture(e.pointerId);
  });

  canvas.addEventListener('pointermove', (e) => {
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const dx = sx - lastPtr.x;
    const dy = sy - lastPtr.y;
    movedDist += Math.hypot(dx, dy);
    lastPtr = { x: sx, y: sy };

    if (dragMode === 'node' && dragNode) {
      const w = screenToWorld(sx, sy);
      dragNode.x = w.x;
      dragNode.y = w.y;
      state.alpha = Math.max(state.alpha, 0.28);
      return;
    }
    if (dragMode === 'pan') {
      state.cam.x -= dx / state.cam.zoom;
      state.cam.y -= dy / state.cam.zoom;
      return;
    }

    const hit = hitTest(sx, sy);
    state.hoveredId = hit ? hit.id : null;
    canvas.style.cursor = hit ? 'pointer' : 'grab';
    const tt = document.getElementById('tooltip');
    if (hit) {
      const comm = commMap.get(hit.community);
      tt.style.display = 'block';
      tt.style.left = Math.min(window.innerWidth - 290, e.clientX + 14) + 'px';
      tt.style.top = Math.min(window.innerHeight - 90, e.clientY + 14) + 'px';
      tt.innerHTML = \`<div class="tt-title">\${esc(hit.label)}</div>
        <div class="tt-meta">\${esc(hit.file_type)} · \${esc(comm?.label ?? hit.community_name)} · deg \${hit.degree}</div>
        \${hit.source_file ? \`<div class="tt-meta">\${esc(hit.source_file)}</div>\` : ''}\`;
    } else {
      tt.style.display = 'none';
    }
  });

  canvas.addEventListener('pointerup', (e) => {
    if (movedDist < 5) {
      const rect = canvas.getBoundingClientRect();
      const hit = hitTest(e.clientX - rect.left, e.clientY - rect.top);
      if (hit) {
        if (state.pathMode) {
          if (!state.pathStartId) {
            state.pathStartId = hit.id;
            state.pathResult = null;
            state.selectedId = hit.id;
          } else if (state.pathStartId !== hit.id) {
            state.pathResult = findShortestPath(state.pathStartId, hit.id);
            state.pathMode = false;
            state.pathStartId = null;
            state.selectedId = hit.id;
            document.getElementById('btn-path').setAttribute('aria-pressed', 'false');
          }
          switchTab('inspect');
          renderInspect();
          renderPathBanner();
        } else {
          state.selectedId = hit.id;
          switchTab('inspect');
          renderInspect();
        }
      } else if (!state.pathMode) {
        state.selectedId = null;
        renderInspect();
      }
    }
    dragMode = null;
    dragNode = null;
  });

  canvas.addEventListener('dblclick', (e) => {
    const rect = canvas.getBoundingClientRect();
    const hit = hitTest(e.clientX - rect.left, e.clientY - rect.top);
    if (hit) {
      hit.pinned = false;
      state.alpha = 0.55;
    }
  });

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const before = screenToWorld(sx, sy);
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    state.cam.zoom = Math.max(0.16, Math.min(3.5, state.cam.zoom * factor));
    const after = screenToWorld(sx, sy);
    state.cam.x += before.x - after.x;
    state.cam.y += before.y - after.y;
  }, { passive: false });

  // Search Input
  const searchInput = document.getElementById('search');
  const searchResults = document.getElementById('search-results');
  searchInput.addEventListener('input', () => {
    const q = searchInput.value.trim().toLowerCase();
    state.searchQuery = q;
    if (!q) {
      searchResults.style.display = 'none';
      return;
    }
    const matches = simNodes
      .filter((n) =>
        n.label.toLowerCase().includes(q) ||
        n.id.toLowerCase().includes(q) ||
        n.source_file.toLowerCase().includes(q) ||
        n.community_name.toLowerCase().includes(q)
      )
      .sort((a, b) => b.degree - a.degree)
      .slice(0, 18);
    searchResults.style.display = 'block';
    searchResults.innerHTML = matches.map((m) =>
      \`<div class="s-item" data-id="\${esc(m.id)}">
        <span class="s-lbl" title="\${esc(m.source_file)}">\${esc(m.label)}</span>
        <span class="s-deg">\${m.degree}</span>
      </div>\`
    ).join('') || '<div class="s-item"><span class="s-lbl" style="color:var(--muted)">No matching nodes</span></div>';

    searchResults.querySelectorAll('.s-item[data-id]').forEach((item) => {
      item.addEventListener('click', () => {
        focusNode(item.dataset.id, true);
        searchResults.style.display = 'none';
      });
    });
  });

  // Buttons & Controls
  document.getElementById('select-all-cb').addEventListener('change', (e) => {
    if (e.target.checked) DATA.communities.forEach((c) => state.activeClusters.add(c.id));
    else state.activeClusters.clear();
    renderLegend();
  });
  document.getElementById('btn-fit').addEventListener('click', () => fitView());
  document.getElementById('btn-freeze').addEventListener('click', (e) => {
    state.frozen = !state.frozen;
    e.currentTarget.setAttribute('aria-pressed', String(state.frozen));
    if (!state.frozen) state.alpha = Math.max(state.alpha, 0.35);
  });
  document.getElementById('btn-hulls').addEventListener('click', (e) => {
    state.showHulls = !state.showHulls;
    e.currentTarget.setAttribute('aria-pressed', String(state.showHulls));
  });
  document.getElementById('btn-path').addEventListener('click', (e) => {
    state.pathMode = !state.pathMode;
    state.pathStartId = null;
    if (state.pathMode) state.pathResult = null;
    e.currentTarget.setAttribute('aria-pressed', String(state.pathMode));
    renderPathBanner();
    renderInspect();
  });
  document.getElementById('btn-crt').addEventListener('click', (e) => {
    state.crtOn = !state.crtOn;
    document.documentElement.setAttribute('data-crt', state.crtOn ? 'on' : 'off');
    e.currentTarget.setAttribute('aria-pressed', String(state.crtOn));
  });
  document.getElementById('btn-reset').addEventListener('click', resetAll);
  document.getElementById('tab-inspect').addEventListener('click', () => switchTab('inspect'));
  document.getElementById('tab-intel').addEventListener('click', () => switchTab('intel'));

  function resetAll() {
    state.activeClusters = new Set(DATA.communities.map((c) => c.id));
    state.activeConfs = new Set(['EXTRACTED', 'INFERRED', 'AMBIGUOUS']);
    state.activeTypes = new Set(['document', 'concept', 'rationale', 'code', 'image', 'paper']);
    state.hopDepth = 0;
    state.selectedId = null;
    state.pathMode = false;
    state.pathStartId = null;
    state.pathResult = null;
    document.getElementById('btn-path').setAttribute('aria-pressed', 'false');
    searchInput.value = '';
    searchResults.style.display = 'none';
    renderFilterChips();
    renderLegend();
    renderInspect();
    renderPathBanner();
    fitView();
  }

  // Hotkeys
  window.addEventListener('keydown', (e) => {
    const tag = (document.activeElement?.tagName || '').toLowerCase();
    const inInput = tag === 'input' || tag === 'textarea';
    if (e.key === 'Escape') {
      if (inInput) { searchInput.blur(); searchResults.style.display = 'none'; return; }
      state.selectedId = null;
      state.pathMode = false;
      state.pathStartId = null;
      state.pathResult = null;
      document.getElementById('btn-path').setAttribute('aria-pressed', 'false');
      renderInspect();
      renderPathBanner();
      return;
    }
    if (inInput) return;
    if (e.key === '/') { e.preventDefault(); searchInput.focus(); }
    else if (e.key === 'f' || e.key === 'F') fitView();
    else if (e.key === 'h' || e.key === 'H') document.getElementById('btn-hulls').click();
    else if (e.key === 'p' || e.key === 'P') document.getElementById('btn-path').click();
    else if (e.key === ' ') { e.preventDefault(); document.getElementById('btn-freeze').click(); }
  });

  // Boot & Loop
  resize();
  window.addEventListener('resize', () => { resize(); fitView(); });
  for (let i = 0; i < 65; i++) stepPhysics(); // Pre-settle slightly for instant clean frame
  fitView();
  renderHudKpis();
  renderFilterChips();
  renderLegend();
  renderGodNodes();
  renderInspect();
  renderIntel();
  renderPathBanner();

  function tick() {
    stepPhysics();
    if (!reducedMotion) state.pulsePhase = (state.pulsePhase + 0.012) % 1000;
    renderFrame();
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
})();
</script>
</body>
</html>
`;
}

function main() {
  const { inDir, outFile } = parseArgs(process.argv.slice(2));
  const graphPath = path.join(inDir, 'graph.json');
  if (!fs.existsSync(graphPath)) {
    console.error(`ERROR: missing ${graphPath}. Run graphify build/update first.`);
    process.exit(1);
  }
  const rawGraph = JSON.parse(fs.readFileSync(graphPath, 'utf8'));
  const rawAnalysis = readJsonOptional(path.join(inDir, '.graphify_analysis.json'), null);
  const rawLabels = readJsonOptional(path.join(inDir, '.graphify_labels.json'), null);

  const payload = normalizeGraphData(rawGraph, rawAnalysis, rawLabels);
  const html = buildHtml(payload);

  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const tmpFile = path.join(path.dirname(outFile), `.graph.html.tmp.${process.pid}`);
  fs.writeFileSync(tmpFile, html, 'utf8');
  fs.renameSync(tmpFile, outFile);

  console.log(
    `Rendered Pixel-Cyber-Harness Second Brain -> ${outFile} (${payload.meta.node_count} nodes, ${payload.meta.edge_count} edges, ${payload.meta.cluster_count} clusters, ${(Buffer.byteLength(html) / 1024).toFixed(1)} KB)`
  );
}

main();
