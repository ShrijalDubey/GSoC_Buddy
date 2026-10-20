// ── GSoC Brand & Vibrant Classification Color Palettes ─────────────────────

export const COLOR_MODES = [
  { id: "module",        label: "Module" },
  { id: "language",      label: "Language" },
  { id: "issue_density", label: "Issue Density" },
  { id: "recency",       label: "Recency / Churn" },
];

export const MODULE_PALETTE = [
  "#2563EB", "#7C3AED", "#0891B2", "#D97706", "#DB2777",
  "#DC2626", "#059669", "#0284C7", "#C026D3", "#EA580C",
  "#4F46E5", "#0D9488", "#16A34A", "#9333EA", "#B45309"
];

export const LANGUAGE_PALETTE = {
  python:     "#3572A5",
  typescript: "#3178C6",
  javascript: "#F1E05A",
  go:         "#00ADD8",
  rust:       "#DEA584",
  java:       "#B07219",
  kotlin:     "#7F52FF",
  swift:      "#F05138",
  c:          "#555555",
  cpp:        "#F34B7D",
  csharp:     "#178600",
  ruby:       "#701516",
  php:        "#4F5D95",
  html:       "#E34C26",
  css:        "#563D7C",
  scss:       "#C6538C",
  json:       "#5A9BDE",
  yaml:       "#CB171E",
  markdown:   "#083FA1",
  shell:      "#89E051",
  sql:        "#E38C00",
  config:     "#6B7280",
  other:      "#94A3B8"
};

const EXT_TO_LANG = {
  py: "python",
  ts: "typescript",
  tsx: "typescript",
  js: "javascript",
  jsx: "javascript",
  go: "go",
  rs: "rust",
  java: "java",
  kt: "kotlin",
  swift: "swift",
  rb: "ruby",
  c: "c",
  cpp: "cpp",
  h: "c",
  hpp: "cpp",
  cs: "csharp",
  php: "php",
  html: "html",
  css: "css",
  scss: "scss",
  sass: "scss",
  json: "json",
  yaml: "yaml",
  yml: "yaml",
  toml: "config",
  md: "markdown",
  sh: "shell",
  bash: "shell",
  sql: "sql",
};

export function hashStr(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return h;
}

/**
 * Calculates a meaningful module group for a file path.
 * If files are nested under generic containers (src, application, lib),
 * includes the next subfolder so modules don't all look identical.
 */
export function getEffectiveModule(path) {
  if (!path) return "root";
  const parts = path.split("/").filter(Boolean);
  if (parts.length <= 1) return "root";
  const first = parts[0].toLowerCase();
  const genericContainers = new Set(["application", "src", "app", "lib", "packages", "pkg", "internal"]);
  if (genericContainers.has(first) && parts.length > 2) {
    return `${parts[0]}/${parts[1]}`;
  }
  return parts[0];
}

export function moduleColor(moduleName) {
  const key = moduleName || "root";
  return MODULE_PALETTE[hashStr(key) % MODULE_PALETTE.length];
}

export function getFileLanguage(node) {
  if (node.language && node.language.toLowerCase() !== "unknown") {
    const raw = node.language.toLowerCase().replace(/[^a-z]/g, "");
    if (LANGUAGE_PALETTE[raw]) return raw;
  }
  const ext = (node.path.split(".").pop() || "").toLowerCase();
  return EXT_TO_LANG[ext] || "other";
}

export function languageColor(langKey) {
  return LANGUAGE_PALETTE[langKey] || "#94A3B8";
}

export function getIssueDensityColor(count) {
  if (count <= 0) return "#CBD5E1"; // Subtle clean slate (0 issues)
  if (count === 1) return "#FEBD17"; // GSoC yellow (1 issue)
  if (count <= 3) return "#F59E0B";  // Warm amber (2-3 issues)
  if (count <= 6) return "#EA580C";  // Orange hotspot (4-6 issues)
  return "#DC2626";                  // Crimson critical (7+ issues)
}

export function getRecencyColor(node) {
  if (node.last_commit) {
    const ageMs = Date.now() - new Date(node.last_commit).getTime();
    const ageDays = ageMs / 86400000;
    if (ageDays < 30) return "#10B981";  // Active (<1mo)
    if (ageDays < 90) return "#3B82F6";  // Recent (<3mo)
    if (ageDays < 180) return "#F59E0B"; // Moderate (<6mo)
    return "#94A3B8";                   // Stable (>6mo)
  }
  const churn = node.commit_churn || 0;
  if (churn > 12) return "#10B981";
  if (churn > 4)  return "#3B82F6";
  if (churn > 0)  return "#F59E0B";
  return "#94A3B8";
}

export function getNodeColor(node, colorMode) {
  switch (colorMode) {
    case "language": {
      const lang = getFileLanguage(node);
      return languageColor(lang);
    }
    case "issue_density": {
      const issuesCount = node.mappedIssueCount ?? node.open_issue_count ?? 0;
      return getIssueDensityColor(issuesCount);
    }
    case "recency": {
      return getRecencyColor(node);
    }
    default: {
      const mod = getEffectiveModule(node.path);
      return moduleColor(mod);
    }
  }
}

/**
 * Generates dynamic legend items for the active classification mode.
 */
export function getLegendItems(nodes = [], colorMode = "module") {
  if (!nodes || nodes.length === 0) return [];

  if (colorMode === "language") {
    const counts = {};
    nodes.forEach((n) => {
      const lang = getFileLanguage(n);
      counts[lang] = (counts[lang] || 0) + 1;
    });
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([lang, count]) => ({
        label: `${lang} (${count})`,
        color: languageColor(lang),
      }));
  }

  if (colorMode === "module") {
    const counts = {};
    nodes.forEach((n) => {
      const mod = getEffectiveModule(n.path);
      counts[mod] = (counts[mod] || 0) + 1;
    });
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([mod, count]) => ({
        label: `${mod} (${count})`,
        color: moduleColor(mod),
      }));
  }

  if (colorMode === "issue_density") {
    return [
      { label: "0 issues", color: "#CBD5E1" },
      { label: "1 issue", color: "#FEBD17" },
      { label: "2-3 issues", color: "#F59E0B" },
      { label: "4-6 issues", color: "#EA580C" },
      { label: "7+ critical", color: "#DC2626" },
    ];
  }

  if (colorMode === "recency") {
    return [
      { label: "Active (<30d)", color: "#10B981" },
      { label: "Recent (<90d)", color: "#3B82F6" },
      { label: "Moderate (<180d)", color: "#F59E0B" },
      { label: "Stable / Heritage", color: "#94A3B8" },
    ];
  }

  return [];
}

// ── Graph Adjacency & Ego Graph ─────────────────────────────────────────────

export function buildAdjacency(graph) {
  const adj = new Map();
  if (!graph?.nodes) return adj;
  graph.nodes.forEach((n) => adj.set(n.path, new Set()));
  if (!graph?.edges) return adj;
  graph.edges.forEach((e) => {
    if (adj.has(e.source)) adj.get(e.source).add(e.target);
    if (adj.has(e.target)) adj.get(e.target).add(e.source);
  });
  return adj;
}

export function computeHighlightSets(selectedIssue, adjacency) {
  const mapped = new Set();
  const neighbors = new Set();
  if (!selectedIssue?.mappings) return { mapped, neighbors };

  selectedIssue.mappings.forEach((m) => {
    if (m.confidence >= 0.45) {
      mapped.add(m.file_path);
    }
  });

  mapped.forEach((p) => {
    const directNeighbors = adjacency.get(p);
    if (directNeighbors) {
      directNeighbors.forEach((np) => {
        if (!mapped.has(np)) neighbors.add(np);
      });
    }
  });

  return { mapped, neighbors };
}

export function computeEgoGraph(nodePath, adjacency) {
  const ego = new Set();
  if (!nodePath || !adjacency) return ego;
  ego.add(nodePath);
  const nbrs = adjacency.get(nodePath);
  if (nbrs) nbrs.forEach((n) => ego.add(n));
  return ego;
}

export function computeBlastImpactScore(selectedIssue, graph) {
  if (!selectedIssue?.mappings || !graph?.nodes) return 0;
  const mappedPaths = new Set(selectedIssue.mappings.map((m) => m.file_path));
  let totalScore = 0;
  graph.nodes.forEach((n) => {
    if (mappedPaths.has(n.path)) {
      const cent = n.centrality || 0;
      const fanIn = n.fan_in || 0;
      totalScore += Math.round(cent * 60 + Math.min(fanIn * 3, 40));
    }
  });
  return Math.min(100, Math.max(10, Math.round(totalScore / Math.max(1, mappedPaths.size))));
}

export function describeBlastRadius(score) {
  if (score < 30) return { label: "Low Blast Radius", color: "#10B981" };
  if (score < 65) return { label: "Moderate Blast Radius", color: "#F59E0B" };
  return { label: "High Blast Radius", color: "#DC2626" };
}

// ── Graph Payload Builder ───────────────────────────────────────────────────

export function buildGraphPayload(graph, highlight, colorMode = "module", issues = [], clickedNodePath = null) {
  const { mapped = new Set(), neighbors = new Set() } = highlight || {};
  const hasIssueSelection = mapped.size > 0;
  const hasClickedSelection = !!clickedNodePath;

  // Pre-calculate mapped issues count per file from loaded issues
  const issueCountMap = new Map();
  if (issues && issues.length > 0) {
    issues.forEach((iss) => {
      if (iss.mappings) {
        iss.mappings.forEach((m) => {
          if (m.confidence >= 0.45) {
            issueCountMap.set(m.file_path, (issueCountMap.get(m.file_path) || 0) + 1);
          }
        });
      }
    });
  }

  // Pre-determine clicked node's module group
  let clickedModule = null;
  if (clickedNodePath) {
    clickedModule = getEffectiveModule(clickedNodePath);
  }

  return {
    nodes: graph.nodes.map((node) => {
      const isMapped   = mapped.has(node.path);
      const isNeighbor = neighbors.has(node.path);
      const isClicked  = node.path === clickedNodePath;
      const isSameGroup = clickedModule && getEffectiveModule(node.path) === clickedModule;

      const dynamicIssueCount = issueCountMap.get(node.path) || node.open_issue_count || 0;
      const enrichedNode = { ...node, mappedIssueCount: dynamicIssueCount };

      const centrality = node.centrality || 0;
      const fanIn      = node.fan_in || 0;
      const fanOut     = node.fan_out || 0;
      const churn      = node.commit_churn || 0;

      // Base node radius
      const val = 2.4
        + centrality * 16
        + Math.min(fanIn + fanOut, 20) * 0.35
        + Math.min(churn, 10) * 0.25
        + Math.min(dynamicIssueCount, 5) * 0.8;

      let baseColor = getNodeColor(enrichedNode, colorMode);
      if (isMapped) {
        baseColor = "#FEBD17"; // GSoC yellow for mapped files
      } else if (isNeighbor) {
        baseColor = "#2563EB"; // Clean blue for neighbors
      }

      // Determine opacity
      let opacity = 0.90;
      let isDimmed = false;

      if (hasClickedSelection) {
        if (isClicked) {
          opacity = 1.0;
        } else if (isSameGroup) {
          opacity = 0.85;
        } else {
          opacity = 0.16;
          isDimmed = true;
        }
      } else if (hasIssueSelection) {
        if (isMapped) {
          opacity = 1.0;
        } else if (isNeighbor) {
          opacity = 0.88;
        } else {
          opacity = 0.12;
          isDimmed = true;
        }
      }

      return {
        ...enrichedNode,
        id: node.path,
        val,
        color: baseColor,
        opacity,
        isMapped,
        isNeighbor,
        isClicked,
        isSameGroup,
        isDimmed,
        isHotspot: dynamicIssueCount > 1,
        effectiveModule: getEffectiveModule(node.path),
        detectedLanguage: getFileLanguage(enrichedNode),
      };
    }),

    links: graph.edges.map((edge) => {
      const sMapped = mapped.has(edge.source);
      const tMapped = mapped.has(edge.target);
      const sClicked = edge.source === clickedNodePath;
      const tClicked = edge.target === clickedNodePath;

      let opacity = 0.38;
      let isHighlighted = false;

      if (hasClickedSelection) {
        if (sClicked || tClicked) {
          opacity = 0.92;
          isHighlighted = true;
        } else {
          opacity = 0.04;
        }
      } else if (hasIssueSelection) {
        if (sMapped && tMapped) {
          opacity = 0.92;
          isHighlighted = true;
        } else if (sMapped || tMapped) {
          opacity = 0.22;
        } else {
          opacity = 0.03;
        }
      }

      return {
        source: edge.source,
        target: edge.target,
        type: edge.type,
        opacity,
        isHighlighted,
      };
    }),
  };
}
