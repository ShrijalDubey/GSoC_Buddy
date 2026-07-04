// ── Color Palettes ─────────────────────────────────────────────────────────

export const COLOR_MODES = [
  { id: "module",        label: "Module" },
  { id: "language",      label: "Language" },
  { id: "issue_density", label: "Issue Density" },
  { id: "recency",       label: "Recency" },
];

const MODULE_PALETTE = [
  "#2563eb","#7c3aed","#0891b2","#d97706","#db2777",
  "#dc2626","#059669","#0284c7","#c026d3","#ea580c",
];

const LANGUAGE_PALETTE = {
  kotlin:     "#7F52FF",
  java:       "#b07219",
  python:     "#3572A5",
  javascript: "#f1e05a",
  typescript: "#3178c6",
  swift:      "#F05138",
  go:         "#00ADD8",
  rust:       "#dea584",
  ruby:       "#701516",
  cpp:        "#f34b7d",
  c:          "#555555",
  cs:         "#178600",
  html:       "#e34c26",
  css:        "#563d7c",
  scss:       "#c6538c",
  dart:       "#00B4AB",
  shell:      "#89e051",
  xml:        "#0060ac",
  json:       "#5a9bde",
  yaml:       "#cb171e",
  gradle:     "#02303a",
  markdown:   "#083fa1",
};

function hashStr(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return h;
}

export function moduleColor(module) {
  const key = module || "root";
  return MODULE_PALETTE[hashStr(key) % MODULE_PALETTE.length];
}

export function languageColor(language) {
  if (!language) return "#94a3b8";
  const key = language.toLowerCase().replace(/[^a-z]/g, "");
  return LANGUAGE_PALETTE[key] || MODULE_PALETTE[hashStr(key) % MODULE_PALETTE.length];
}

// issue_count → color: 0=cool blue → 5+=hot red
export function issueDensityColor(count) {
  const t = Math.min((count || 0) / 5, 1);
  const r = Math.round(37 + t * (239 - 37));
  const g = Math.round(99 + t * (68 - 99));
  const b = Math.round(235 + t * (68 - 235));
  return `rgb(${r},${g},${b})`;
}

// last_commit ISO → color: recent=green, stale=grey
export function recencyColor(lastCommit) {
  if (!lastCommit) return "#94a3b8";
  const ageMs = Date.now() - new Date(lastCommit).getTime();
  const ageDays = ageMs / 86400000;
  if (ageDays < 30) return "#22c55e";
  if (ageDays < 90) return "#84cc16";
  if (ageDays < 180) return "#eab308";
  if (ageDays < 365) return "#f97316";
  return "#94a3b8";
}

export function getNodeColor(node, colorMode) {
  switch (colorMode) {
    case "language":      return languageColor(node.language);
    case "issue_density": return issueDensityColor(node.open_issue_count);
    case "recency":       return recencyColor(node.last_commit);
    default:              return moduleColor(node.module);
  }
}

// ── Graph Payload ──────────────────────────────────────────────────────────

export function buildGraphPayload(graph, highlight, colorMode = "module") {
  const { mapped = new Set(), neighbors = new Set() } = highlight || {};
  const hasSelection = mapped.size > 0;

  return {
    nodes: graph.nodes.map((node) => {
      const isMapped   = mapped.has(node.path);
      const isNeighbor = neighbors.has(node.path);
      const isDimmed   = hasSelection && !isMapped && !isNeighbor;

      const centrality = node.centrality || 0;
      const hotspot    = node.open_issue_count || 0;
      const fanIn      = node.fan_in || 0;
      const fanOut     = node.fan_out || 0;
      const churn      = node.commit_churn || 0;

      // Node size: centrality + fan-in + fan-out + churn
      const val = 2.2
        + centrality * 14
        + Math.min(fanIn + fanOut, 20) * 0.3
        + Math.min(churn, 10) * 0.25
        + Math.min(hotspot, 4) * 0.7;

      const baseColor = isMapped
        ? "#f59e0b"
        : isNeighbor
          ? "#3b82f6"
          : getNodeColor(node, colorMode);

      return {
        ...node,
        id: node.path,
        val,
        color: baseColor,
        opacity: isDimmed ? 0.08 : isMapped ? 1.0 : isNeighbor ? 0.92 : 0.82,
        isMapped,
        isNeighbor,
        isDimmed,
        isHotspot: hotspot > 1,
      };
    }),

    links: graph.edges.map((edge) => {
      const sMapped = mapped.has(edge.source);
      const tMapped = mapped.has(edge.target);
      let opacity = 0.32;
      if (hasSelection) {
        if (sMapped && tMapped)    opacity = 0.88;
        else if (sMapped || tMapped) opacity = 0.14;
        else                         opacity = 0.018;
      }
      return { source: edge.source, target: edge.target, type: edge.type, opacity };
    }),
  };
}

// ── Adjacency & Highlight ─────────────────────────────────────────────────

export function buildAdjacency(graph) {
  const adj = new Map();
  for (const edge of graph.edges) {
    if (!adj.has(edge.source)) adj.set(edge.source, { out: new Set(), in: new Set() });
    if (!adj.has(edge.target)) adj.set(edge.target, { out: new Set(), in: new Set() });
    adj.get(edge.source).out.add(edge.target);
    adj.get(edge.target).in.add(edge.source);
  }
  return adj;
}

export function computeHighlightSets(selectedIssue, adjacency) {
  const mapped = new Set((selectedIssue?.mappings || []).map((m) => m.file_path));
  if (!mapped.size) return { mapped, neighbors: new Set() };

  const neighbors = new Set();
  for (const path of mapped) {
    const entry = adjacency.get(path);
    if (!entry) continue;
    for (const linked of [...entry.out, ...entry.in]) {
      if (!mapped.has(linked)) neighbors.add(linked);
    }
  }
  return { mapped, neighbors };
}

export function computeEgoGraph(nodePath, adjacency) {
  const entry = adjacency.get(nodePath);
  if (!entry) return new Set();
  return new Set([...entry.out, ...entry.in]);
}

// ── Blast Radius ──────────────────────────────────────────────────────────

export function describeBlastRadius(selectedIssue, graph) {
  const { mapped, neighbors } = computeHighlightSets(selectedIssue, buildAdjacency(graph));
  if (!mapped.size) return null;

  const modules = new Set();
  for (const node of graph.nodes) {
    if (mapped.has(node.path) || neighbors.has(node.path)) modules.add(node.module || "root");
  }

  const moduleList = [...modules].slice(0, 3).join(", ") || "unknown";
  return `Touches ${moduleList} - ${mapped.size} mapped file(s) - ${neighbors.size} neighbor(s)`;
}

export function computeBlastImpactScore(selectedIssue, graph) {
  const { mapped, neighbors } = computeHighlightSets(selectedIssue, buildAdjacency(graph));
  if (!mapped.size) return 0;

  const totalNodes = graph.nodes.length || 1;
  const crossModules = new Set();
  for (const node of graph.nodes) {
    if (mapped.has(node.path) || neighbors.has(node.path)) crossModules.add(node.module || "root");
  }

  const spread = (mapped.size + neighbors.size * 0.4) / totalNodes;
  const modulePenalty = Math.min((crossModules.size - 1) * 0.12, 0.5);
  return Math.round(Math.min(spread + modulePenalty, 1) * 100);
}

// ── Folder Clusters ───────────────────────────────────────────────────────

export function detectFolderClusters(nodes) {
  const clusters = new Map();
  for (const node of nodes) {
    const parts = node.path.split("/");
    const folder = parts.length > 1 ? parts[0] : "__root__";
    if (!clusters.has(folder)) clusters.set(folder, []);
    clusters.get(folder).push(node.path);
  }
  return clusters; // Map<folderName, path[]>
}
