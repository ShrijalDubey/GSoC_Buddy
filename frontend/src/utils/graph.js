// Colours that read clearly on a white/light-grey canvas
const MODULE_PALETTE = [
  "#2563eb", // blue-600
  "#7c3aed", // violet-600
  "#0891b2", // cyan-600
  "#d97706", // amber-600
  "#db2777", // pink-600
  "#dc2626", // red-600
  "#059669", // emerald-600
  "#0284c7", // sky-600
  "#c026d3", // fuchsia-600
  "#ea580c", // orange-600
];

export function moduleColor(module) {
  const key = module || "root";
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  return MODULE_PALETTE[hash % MODULE_PALETTE.length];
}

export function buildGraphPayload(graph, highlight) {
  const { mapped = new Set(), neighbors = new Set() } = highlight || {};
  const hasSelection = mapped.size > 0;

  return {
    nodes: graph.nodes.map((node) => {
      const isMapped = mapped.has(node.path);
      const isNeighbor = neighbors.has(node.path);
      const isDimmed = hasSelection && !isMapped;
      const centrality = node.centrality || 0;
      const hotspot = node.open_issue_count || 0;

      return {
        ...node,
        id: node.path,
        // val drives node radius; keep base bigger so spacing is comfortable.
        val: 2.6 + centrality * 16 + Math.min(hotspot, 4) * 0.85,
        color: isMapped
          ? "#d97706"  // amber-600 – stands out on white
          : isNeighbor
            ? "#2563eb" // blue-600
            : moduleColor(node.module),
        opacity: isDimmed ? 0.12 : isMapped ? 1.0 : isNeighbor ? 0.95 : 0.85,
        isMapped,
        isNeighbor,
        isDimmed,
        isHotspot: hotspot > 0,
      };
    }),
    links: graph.edges.map((edge) => {
      const sMapped = mapped.has(edge.source);
      const tMapped = mapped.has(edge.target);
      let opacity = 0.38;
      if (hasSelection) {
        if (sMapped && tMapped) {
          opacity = 0.85;
        } else if (sMapped || tMapped) {
          opacity = 0.15;
        } else {
          opacity = 0.02;
        }
      }
      return {
        source: edge.source,
        target: edge.target,
        type: edge.type,
        opacity,
      };
    }),
  };
}

// Built once per graph load (not per issue selection) — O(edges) instead of
// rebuilding the adjacency map on every click, which matters once repos have
// thousands of edges.
export function buildAdjacency(graph) {
  const adjacency = new Map();
  for (const edge of graph.edges) {
    if (!adjacency.has(edge.source)) adjacency.set(edge.source, new Set());
    if (!adjacency.has(edge.target)) adjacency.set(edge.target, new Set());
    adjacency.get(edge.source).add(edge.target);
    adjacency.get(edge.target).add(edge.source);
  }
  return adjacency;
}

export function computeHighlightSets(selectedIssue, adjacency) {
  const mapped = new Set((selectedIssue?.mappings || []).map((m) => m.file_path));
  if (!mapped.size) return { mapped, neighbors: new Set() };

  const neighbors = new Set();
  for (const path of mapped) {
    for (const linked of adjacency.get(path) || []) {
      if (!mapped.has(linked)) neighbors.add(linked);
    }
  }

  return { mapped, neighbors };
}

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
