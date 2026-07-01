const MODULE_PALETTE = [
  "#38bdf8", "#818cf8", "#34d399", "#fbbf24", "#f472b6",
  "#fb7185", "#a78bfa", "#2dd4bf", "#60a5fa", "#f97316",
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
      const isDimmed = hasSelection && !isMapped && !isNeighbor;
      const centrality = node.centrality || 0;
      const hotspot = node.open_issue_count || 0;

      return {
        ...node,
        id: node.path,
        val: 1.2 + centrality * 14 + Math.min(hotspot, 6) * 0.8,
        color: isMapped ? "#f59e0b" : isNeighbor ? "#22d3ee" : moduleColor(node.module),
        opacity: isDimmed ? 0.12 : isMapped ? 1 : isNeighbor ? 0.92 : 0.82,
        isMapped,
        isNeighbor,
        isDimmed,
        isHotspot: hotspot > 0,
      };
    }),
    links: graph.edges.map((edge) => ({
      source: edge.source,
      target: edge.target,
      type: edge.type,
      opacity: hasSelection
        ? mapped.has(edge.source) || mapped.has(edge.target) ||
          neighbors.has(edge.source) || neighbors.has(edge.target)
          ? 0.55
          : 0.04
        : 0.22,
    })),
  };
}

export function computeHighlightSets(selectedIssue, graph) {
  const mapped = new Set((selectedIssue?.mappings || []).map((m) => m.file_path));
  if (!mapped.size) return { mapped, neighbors: new Set() };

  const adjacency = new Map();
  for (const edge of graph.edges) {
    if (!adjacency.has(edge.source)) adjacency.set(edge.source, new Set());
    if (!adjacency.has(edge.target)) adjacency.set(edge.target, new Set());
    adjacency.get(edge.source).add(edge.target);
    adjacency.get(edge.target).add(edge.source);
  }

  const neighbors = new Set();
  for (const path of mapped) {
    for (const linked of adjacency.get(path) || []) {
      if (!mapped.has(linked)) neighbors.add(linked);
    }
  }

  return { mapped, neighbors };
}

export function describeBlastRadius(selectedIssue, graph) {
  const { mapped, neighbors } = computeHighlightSets(selectedIssue, graph);
  if (!mapped.size) return null;

  const modules = new Set();
  for (const node of graph.nodes) {
    if (mapped.has(node.path) || neighbors.has(node.path)) modules.add(node.module || "root");
  }

  const moduleList = [...modules].slice(0, 3).join(", ") || "unknown";
  return `Touches ${moduleList} · ${mapped.size} mapped file(s) · ${neighbors.size} neighbor(s)`;
}
