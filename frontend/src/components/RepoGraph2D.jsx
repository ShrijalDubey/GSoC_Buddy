import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ForceGraph2D from "react-force-graph-2d";
import { ZoomIn, ZoomOut, Crosshair, Layers } from "lucide-react";
import { buildGraphPayload, computeHighlightSets } from "../utils/graph";
import logo from "../../assets/logo.png";

function compactLabel(path) {
  const label = path.split("/").pop() || path;
  return label.length > 22 ? `${label.slice(0, 19)}...` : label;
}

function stableAngle(value) {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return (hash / 0xffffffff) * Math.PI * 2;
}

function makeIssueClusterForce(hasSelection) {
  let nodes = [];

  function force(alpha) {
    if (!hasSelection) return;

    for (const node of nodes) {
      const angle = stableAngle(node.path || node.id || "");
      let radius = 430;
      let strength = 0.022;

      if (node.isMapped) {
        radius = 54;
        strength = 0.18;
      } else if (node.isNeighbor) {
        radius = 150;
        strength = 0.095;
      } else {
        radius = 430 + ((angle * 137) % 180);
      }

      const targetX = Math.cos(angle) * radius;
      const targetY = Math.sin(angle) * radius;
      node.vx += (targetX - node.x) * strength * alpha;
      node.vy += (targetY - node.y) * strength * alpha;
    }
  }

  force.initialize = (nextNodes) => {
    nodes = nextNodes;
  };

  return force;
}

export default function RepoGraph2D({ graph, selectedIssue, onSelectIssue, issues, focusedFilePath }) {
  const graphRef = useRef(null);
  const [hoveredNode, setHoveredNode] = useState(null);
  const highlight = useMemo(() => computeHighlightSets(selectedIssue, graph), [selectedIssue, graph]);
  const graphData = useMemo(() => buildGraphPayload(graph, highlight), [graph, highlight]);
  const hasIssueSelection = highlight.mapped.size > 0;

  const applyGraphForces = useCallback(() => {
    const fg = graphRef.current;
    if (!fg) return;

    fg.d3Force("charge").strength(hasIssueSelection ? -210 : -170).distanceMax(hasIssueSelection ? 680 : 520);
    fg.d3Force("link").distance((link) => {
      if (!hasIssueSelection) return link.opacity > 0.3 ? 120 : 88;
      return link.opacity > 0.3 ? 92 : 170;
    });
    fg.d3Force("center")?.strength(hasIssueSelection ? 0.035 : 0.08);
    fg.d3Force("issueCluster", makeIssueClusterForce(hasIssueSelection));
    fg.d3ReheatSimulation?.();
  }, [hasIssueSelection]);

  /* ── Camera helpers ── */
  const focusSelection = useCallback(() => {
    const fg = graphRef.current;
    if (!fg || !highlight.mapped.size) return;
    const nodes = graphData.nodes.filter(
      (n) => highlight.mapped.has(n.path) || highlight.neighbors.has(n.path)
    );
    if (!nodes.length) return;
    const avg = nodes.reduce((a, n) => ({ x: a.x + (n.x || 0), y: a.y + (n.y || 0) }), { x: 0, y: 0 });
    avg.x /= nodes.length;
    avg.y /= nodes.length;
    fg.centerAt(avg.x * 0.35, avg.y * 0.35, 800);
    fg.zoom(1.75, 800);
  }, [graphData.nodes, highlight]);

  useEffect(() => {
    if (focusedFilePath && graphData.nodes.length && graphRef.current) {
      const node = graphData.nodes.find((n) => n.path === focusedFilePath);
      if (node) {
        graphRef.current.centerAt(node.x, node.y, 700);
        graphRef.current.zoom(3.0, 700);
      }
    }
  }, [focusedFilePath, graphData.nodes]);

  useEffect(() => {
    applyGraphForces();
    if (selectedIssue) {
      const timeout = window.setTimeout(focusSelection, 320);
      return () => window.clearTimeout(timeout);
    }
    return undefined;
  }, [selectedIssue, focusSelection, applyGraphForces]);

  /* fit on first load */
  useEffect(() => {
    const fg = graphRef.current;
    if (!fg || !graphData.nodes.length) return;
    const t = setTimeout(() => fg.zoomToFit(700, 60), 250);
    return () => clearTimeout(t);
  }, [graphData.nodes.length, graph.nodes]);

  /* ── Node click → select issue ── */
  const handleNodeClick = useCallback((node) => {
    const issue = issues.find((i) => i.mappings.some((m) => m.file_path === node.path));
    if (issue) onSelectIssue(issue);
  }, [issues, onSelectIssue]);

  /* ── Custom canvas drawing ── */
  const paintNode = useCallback((node, ctx, globalScale) => {
    const isHovered = hoveredNode?.path === node.path;
    const r = Math.max(10, node.val * 1.5);
    const label = isHovered ? node.path : compactLabel(node.path);
    const fs = isHovered
      ? Math.max(12, 16 / globalScale)
      : Math.max(7, 11 / globalScale);

    // ── outer glow ring for mapped / hotspot ──
    if (node.isMapped) {
      ctx.beginPath();
      ctx.arc(node.x, node.y, r + 6 / globalScale, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(245,158,11,0.14)";
      ctx.fill();
      ctx.strokeStyle = "#f59e0b";
      ctx.lineWidth = 1.8 / globalScale;
      ctx.stroke();
    } else if (node.isHotspot) {
      ctx.beginPath();
      ctx.arc(node.x, node.y, r + 5 / globalScale, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(239,68,68,0.1)";
      ctx.fill();
      ctx.strokeStyle = "#ef4444";
      ctx.lineWidth = 1.5 / globalScale;
      ctx.stroke();
    }

    // ── hover ring ──
    if (isHovered) {
      ctx.beginPath();
      ctx.arc(node.x, node.y, r + 6 / globalScale, 0, Math.PI * 2);
      ctx.strokeStyle = "#22c55e";
      ctx.lineWidth = 2.0 / globalScale;
      ctx.stroke();
    }

    // ── node body ──
    ctx.beginPath();
    ctx.arc(node.x, node.y, r, 0, Math.PI * 2);
    ctx.fillStyle = node.color;
    ctx.fill();
    // crisp white stroke so nodes stay readable on light canvas
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.lineWidth = 1.2 / globalScale;
    ctx.stroke();

    // ── label ──
    const drawLabel = isHovered || node.isMapped || (!hasIssueSelection && globalScale > 2.1) || (node.isNeighbor && globalScale > 2.55);
    if (drawLabel) {
      ctx.font = `${isHovered ? "600 " : ""}${fs}px 'JetBrains Mono', monospace`;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      const tw = ctx.measureText(label).width;
      const lx = node.x;
      const ly = node.y + r + 5 / globalScale;

      // pill background for legibility on the light canvas
      const pad = isHovered ? 6 : 3;
      ctx.fillStyle = isHovered ? "rgba(15, 23, 42, 0.96)" : "rgba(255,255,255,0.9)";
      ctx.beginPath();
      const bx = lx - tw / 2 - pad;
      const by = ly - 1;
      const bw = tw + pad * 2;
      const bh = fs + 4;
      ctx.roundRect(bx, by, bw, bh, isHovered ? 5 : 3);
      ctx.fill();

      // text color
      ctx.fillStyle = isHovered
        ? "#ffffff"
        : node.isMapped
          ? "#b45309"        // amber-700
          : node.isNeighbor
            ? "#1d4ed8"      // blue-700
            : "#374151";     // gray-700
      ctx.fillText(label, lx, ly + 1);
    }
  }, [hasIssueSelection, hoveredNode]);

  /* ── Empty state ── */
  if (!graphData.nodes.length) {
    return (
      <div className="graph-empty">
        <img src={logo} className="empty-state-logo" alt="Atlo logo" />
        <h3>Codebase Map</h3>
        <p>Load a GitHub repository from the left panel to render its interactive 2D dependency graph.</p>
      </div>
    );
  }

  /* ── Graph ── */
  return (
    <div style={{ position: "relative", width: "100%", height: "100%" }}>

      {/* HUD top row */}
      <div className="map-hud-top">
        <div className="map-info-pill">
          <h3>Dependency Map</h3>
          <p>{graphData.nodes.length} files - {graph.edges.length} edges</p>
        </div>
        <div className="map-zoom-group">
          <button className="map-btn" title="Zoom in"
            onClick={() => { const fg = graphRef.current; if (fg) fg.zoom(fg.zoom() * 1.4, 280); }}>
            <ZoomIn size={14} />
          </button>
          <button className="map-btn" title="Zoom out"
            onClick={() => { const fg = graphRef.current; if (fg) fg.zoom(fg.zoom() * 0.72, 280); }}>
            <ZoomOut size={14} />
          </button>
          <button className="map-btn" title="Fit all"
            onClick={() => graphRef.current?.zoomToFit(500, 60)}>
            <Crosshair size={14} />
          </button>
        </div>
      </div>

      {/* Legend */}
      <div className="map-legend">
        <span><i className="ldot ldot-mapped" /> Mapped</span>
        <span><i className="ldot ldot-neighbor" /> Neighbor</span>
        <span><i className="ldot ldot-hotspot" /> Hotspot</span>
      </div>

      <ForceGraph2D
        ref={graphRef}
        graphData={graphData}
        backgroundColor="#f8fafc"

        /* tune forces once the engine has initialised */
        onEngineReady={() => {
          applyGraphForces();
        }}

        nodeCanvasObject={paintNode}
        nodeCanvasObjectExtend={false}
        nodePointerAreaPaint={(node, color, ctx) => {
          const r = Math.max(8, node.val * 0.9) + 10;
          ctx.beginPath();
          ctx.arc(node.x, node.y, r, 0, Math.PI * 2);
          ctx.fillStyle = color;
          ctx.fill();
        }}

        linkColor={(link) => link.opacity > 0.3 ? "#64748b" : "#cbd5e1"}
        linkWidth={(link) => link.opacity > 0.3 ? 2 : 0.85}
        linkDirectionalParticles={(link) => link.opacity > 0.3 ? 4 : 0}
        linkDirectionalParticleWidth={2.4}
        linkDirectionalParticleColor={() => "#16a34a"}
        linkDirectionalParticleSpeed={0.007}

        onNodeClick={handleNodeClick}
        onNodeHover={(node) => {
          setHoveredNode(node);
          document.body.style.cursor = node ? "pointer" : "default";
        }}
        nodeLabel={(node) =>
          `${node.path}\nCentrality: ${(node.centrality || 0).toFixed(3)}\nIssues: ${node.open_issue_count || 0}`
        }
      />
    </div>
  );
}
