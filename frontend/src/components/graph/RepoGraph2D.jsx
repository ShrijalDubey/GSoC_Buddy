import { useCallback, useEffect, useMemo, useRef, useState, lazy, Suspense } from "react";
import ForceGraph2D from "react-force-graph-2d";
import { ZoomIn, ZoomOut, Crosshair, Layers, Eye, EyeOff, Map, Box, Search } from "lucide-react";
import {
  buildGraphPayload, computeHighlightSets, buildAdjacency,
  computeEgoGraph, computeBlastImpactScore, describeBlastRadius,
  COLOR_MODES, getNodeColor,
} from "../../utils/graph";
import { applyGraphForces } from "../../utils/graphForces";
import { makeNodePainter, nodePointerArea } from "../../utils/graphPaint";
import NodeInfoPanel from "./NodeInfoPanel";
import GraphSearchBox from "./GraphSearchBox";
import logo from "../../assets/logo.png";
import "../../styles/map.css";

// Lazy-load 3D graph (large bundle)
const ForceGraph3D = lazy(() => import("react-force-graph-3d"));

const POSITION_SAVE_DEBOUNCE = 3000; // ms

export default function RepoGraph2D({
  graph, selectedIssue, onSelectIssue, issues, focusedFilePath, activeRepo,
  colorMode = "module", onColorModeChange,
}) {
  const graphRef = useRef(null);
  const hoveredNodeRef  = useRef(null);
  const egoSetRef       = useRef(new Set());
  const blastScoreRef   = useRef(0);
  const posTimerRef     = useRef(null);

  const [clickedNode,  setClickedNode]  = useState(null);
  const [focusMode,    setFocusMode]    = useState(false);
  const [showMiniMap,  setShowMiniMap]  = useState(true);
  const [graphMode,    setGraphMode]    = useState("2d");
  const [searchQuery,  setSearchQuery]  = useState("");
  const [showSearch,   setShowSearch]   = useState(false);

  // ── Core data ─────────────────────────────────────────────────────────────

  const adjacency = useMemo(() => buildAdjacency(graph), [graph]);

  const highlight = useMemo(
    () => computeHighlightSets(selectedIssue, adjacency),
    [selectedIssue, adjacency]
  );

  const hasIssueSelection = highlight.mapped.size > 0;

  // Blast score for badge rendering
  useEffect(() => {
    blastScoreRef.current = selectedIssue
      ? computeBlastImpactScore(selectedIssue, graph)
      : 0;
  }, [selectedIssue, graph]);

  const graphData = useMemo(() => {
    const data = buildGraphPayload(graph, highlight, colorMode);

    if (!selectedIssue) {
      // Use cached positions if available, else random stable spread
      data.nodes.forEach((node) => {
        if (node.node_x != null && node.node_y != null) {
          node.fx = node.node_x;
          node.fy = node.node_y;
          node.x  = node.node_x;
          node.y  = node.node_y;
        } else {
          let hash = 0;
          for (let i = 0; i < node.path.length; i++) hash = (hash * 31 + node.path.charCodeAt(i)) >>> 0;
          const x = ((hash % 1000) / 1000 - 0.5) * 800;
          const y = (((hash >> 5) % 1000) / 1000 - 0.5) * 800;
          node.x = x; node.y = y;
        }
      });
    } else {
      data.nodes.forEach((node) => { node.fx = null; node.fy = null; });
    }

    // Search highlight: override opacity for non-matching nodes
    if (searchQuery) {
      data.nodes.forEach((node) => {
        const matches = node.path.toLowerCase().includes(searchQuery);
        if (!matches) {
          node.opacity = Math.min(node.opacity, 0.08);
          node.isSearchDimmed = true;
        } else {
          node.isSearchHighlight = true;
        }
      });
    }

    // Focus mode: fully hide non-mapped/non-neighbor nodes when issue selected
    if (focusMode && hasIssueSelection) {
      data.nodes.forEach((node) => {
        if (!node.isMapped && !node.isNeighbor) node.opacity = 0;
      });
      data.links.forEach((link) => {
        if (link.opacity < 0.1) link.opacity = 0;
      });
    }

    return data;
  }, [graph, highlight, colorMode, searchQuery, focusMode, hasIssueSelection, selectedIssue]);

  // ── Painter ───────────────────────────────────────────────────────────────

  const paintNode = useMemo(
    () => makeNodePainter(hoveredNodeRef, hasIssueSelection, egoSetRef, blastScoreRef),
    [hasIssueSelection]
  );

  // ── Forces ────────────────────────────────────────────────────────────────

  const tuneForces = useCallback(
    () => applyGraphForces(graphRef.current, hasIssueSelection),
    [hasIssueSelection]
  );

  // ── Focus / Zoom helpers ──────────────────────────────────────────────────

  const focusSelection = useCallback(() => {
    const fg = graphRef.current;
    if (!fg || !highlight.mapped.size) return;
    const nodes = graphData.nodes.filter(
      (n) => highlight.mapped.has(n.path) || highlight.neighbors.has(n.path)
    );
    if (!nodes.length) return;
    const avg = nodes.reduce((a, n) => ({ x: a.x + (n.x || 0), y: a.y + (n.y || 0) }), { x: 0, y: 0 });
    avg.x /= nodes.length; avg.y /= nodes.length;
    fg.centerAt(avg.x * 0.35, avg.y * 0.35, 800);
    fg.zoom(1.85, 800);
  }, [graphData.nodes, highlight]);

  useEffect(() => {
    if (focusedFilePath && graphData.nodes.length && graphRef.current) {
      const node = graphData.nodes.find((n) => n.path === focusedFilePath);
      if (node) { graphRef.current.centerAt(node.x, node.y, 700); graphRef.current.zoom(3.0, 700); }
    }
  }, [focusedFilePath, graphData.nodes]);

  useEffect(() => {
    tuneForces();
    if (selectedIssue) {
      const t = window.setTimeout(focusSelection, 320);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [selectedIssue, focusSelection, tuneForces]);

  useEffect(() => {
    const fg = graphRef.current;
    if (!fg || !graphData.nodes.length) return;
    const t = setTimeout(() => fg.zoomToFit(700, 60), 250);
    return () => clearTimeout(t);
  }, [graphData.nodes.length, graph.nodes]);

  // ── Position caching ──────────────────────────────────────────────────────

  const savePositions = useCallback(() => {
    if (!activeRepo?.id || !graphData.nodes.length || selectedIssue) return;
    const positions = {};
    graphData.nodes.forEach((n) => {
      if (n.x != null) positions[n.path] = { x: n.x, y: n.y };
    });
    fetch(`/api/repos/${activeRepo.id}/graph/positions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ positions }),
    }).catch(() => {}); // Fire-and-forget
  }, [activeRepo, graphData.nodes, selectedIssue]);

  // Debounced position save on engine tick end
  const handleEngineStop = useCallback(() => {
    clearTimeout(posTimerRef.current);
    posTimerRef.current = setTimeout(savePositions, POSITION_SAVE_DEBOUNCE);
  }, [savePositions]);

  // ── Interaction handlers ──────────────────────────────────────────────────

  const handleNodeClick = useCallback((node) => {
    setClickedNode((prev) => prev?.path === node.path ? null : node);
    // Also select related issue if any
    const issue = issues.find((i) => i.mappings?.some((m) => m.file_path === node.path));
    if (issue) onSelectIssue(issue);
  }, [issues, onSelectIssue]);

  const handleNodeRightClick = useCallback((node) => {
    if (!activeRepo) return;
    const branch = activeRepo.default_branch || "main";
    window.open(`https://github.com/${activeRepo.owner}/${activeRepo.repo}/blob/${branch}/${node.path}`, "_blank", "noopener");
  }, [activeRepo]);

  const handleNodeHover = useCallback((node) => {
    hoveredNodeRef.current = node;
    egoSetRef.current = node ? computeEgoGraph(node.path, adjacency) : new Set();
    document.body.style.cursor = node ? "pointer" : "default";
  }, [adjacency]);

  const handleBackgroundClick = useCallback(() => {
    setClickedNode(null);
  }, []);

  const nodeLabel = useCallback(
    (node) => `${node.path}\nFan-in: ${node.fan_in ?? 0} | Fan-out: ${node.fan_out ?? 0}\nCentrality: ${(node.centrality || 0).toFixed(3)} | Issues: ${node.open_issue_count || 0}`,
    []
  );

  const linkColor = useCallback(
    (link) => `rgba(100,116,139,${link.opacity !== undefined ? link.opacity : 0.32})`,
    []
  );
  const linkWidth = useCallback((link) => (link.opacity > 0.4 ? 2.2 : link.opacity > 0.1 ? 1.1 : 0.4), []);
  const linkParticles = useCallback((link) => (link.opacity > 0.5 ? 4 : 0), []);

  const blastText = useMemo(() => describeBlastRadius(selectedIssue, graph), [selectedIssue, graph]);
  const blastScore = blastScoreRef.current;

  // ── Empty state ───────────────────────────────────────────────────────────

  if (!graphData.nodes.length) {
    return (
      <div className="graph-empty">
        <img src={logo} className="empty-state-logo" alt="Atlo logo" />
        <h3>Codebase Map</h3>
        <p>Load a GitHub repository from the left panel to render its interactive 2D dependency graph.</p>
      </div>
    );
  }

  // ── Render ────────────────────────────────────────────────────────────────

  const GraphComponent = graphMode === "3d" ? ForceGraph3D : ForceGraph2D;

  return (
    <div style={{ position: "relative", width: "100%", height: "100%" }} onClick={handleBackgroundClick}>

      {/* Top HUD */}
      <div className="map-hud-top">
        <div className="map-info-pill">
          <h3>Dependency Map</h3>
          <p>{graphData.nodes.length} files · {graph.edges.length} edges · right-click to open on GitHub</p>
          {blastText && hasIssueSelection && (
            <p className="blast-hud-text">
              <span className="blast-score-badge" style={{ background: `hsl(${Math.round((1 - blastScore / 100) * 120)},90%,40%)` }}>
                {blastScore}
              </span>
              {blastText}
            </p>
          )}
        </div>

        <div className="map-controls-col">
          {/* Zoom buttons */}
          <div className="map-zoom-group">
            <button className="map-btn" title="Zoom in"  onClick={(e) => { e.stopPropagation(); graphRef.current?.zoom(graphRef.current.zoom() * 1.4, 280); }}>
              <ZoomIn size={14} />
            </button>
            <button className="map-btn" title="Zoom out" onClick={(e) => { e.stopPropagation(); graphRef.current?.zoom(graphRef.current.zoom() * 0.72, 280); }}>
              <ZoomOut size={14} />
            </button>
            <button className="map-btn" title="Fit all" onClick={(e) => { e.stopPropagation(); graphRef.current?.zoomToFit(500, 60); }}>
              <Crosshair size={14} />
            </button>
          </div>

          {/* Mode buttons */}
          <div className="map-zoom-group">
            <button className={`map-btn${focusMode ? " map-btn-active" : ""}`} title={focusMode ? "Disable focus mode" : "Focus mode: hide unrelated nodes"} onClick={(e) => { e.stopPropagation(); setFocusMode((f) => !f); }}>
              {focusMode ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
            <button className={`map-btn${showMiniMap ? " map-btn-active" : ""}`} title="Toggle minimap" onClick={(e) => { e.stopPropagation(); setShowMiniMap((s) => !s); }}>
              <Map size={14} />
            </button>
            <button className={`map-btn${graphMode === "3d" ? " map-btn-active" : ""}`} title="Toggle 3D view" onClick={(e) => { e.stopPropagation(); setGraphMode((m) => m === "2d" ? "3d" : "2d"); }}>
              <Box size={14} />
            </button>
            <button className={`map-btn${showSearch ? " map-btn-active" : ""}`} title="Search files" onClick={(e) => { e.stopPropagation(); setShowSearch((s) => !s); if (showSearch) setSearchQuery(""); }}>
              <Search size={14} />
            </button>
          </div>
        </div>
      </div>

      {/* Search overlay */}
      {showSearch && (
        <div onClick={(e) => e.stopPropagation()}>
          <GraphSearchBox onSearch={setSearchQuery} />
        </div>
      )}

      {/* Color mode bar */}
      <div className="color-mode-bar" onClick={(e) => e.stopPropagation()}>
        <Layers size={12} className="cmb-icon" />
        {COLOR_MODES.map((m) => (
          <button
            key={m.id}
            className={`cmb-btn${colorMode === m.id ? " cmb-btn-active" : ""}`}
            onClick={() => onColorModeChange?.(m.id)}
          >
            {m.label}
          </button>
        ))}
      </div>

      {/* Legend */}
      <div className="map-legend">
        <span><i className="ldot ldot-mapped" /> Mapped</span>
        <span><i className="ldot ldot-neighbor" /> Neighbor</span>
        <span><i className="ldot ldot-hotspot" /> Hotspot</span>
        {searchQuery && <span><i className="ldot ldot-search" /> Match</span>}
      </div>

      {/* Node info panel */}
      {clickedNode && (
        <div onClick={(e) => e.stopPropagation()}>
          <NodeInfoPanel
            node={clickedNode}
            adjacency={adjacency}
            issues={issues}
            activeRepo={activeRepo}
            onClose={() => setClickedNode(null)}
          />
        </div>
      )}

      {/* Graph canvas */}
      {graphMode === "3d" ? (
        <Suspense fallback={<div className="graph-loading">Loading 3D engine…</div>}>
          <ForceGraph3D
            ref={graphRef}
            graphData={graphData}
            backgroundColor="#f8fafc"
            nodeColor={(n) => n.color}
            nodeOpacity={0.9}
            nodeLabel={nodeLabel}
            linkColor={(l) => `rgba(100,116,139,${l.opacity ?? 0.32})`}
            linkWidth={linkWidth}
            onNodeClick={handleNodeClick}
            onNodeRightClick={handleNodeRightClick}
            onEngineStop={handleEngineStop}
            cooldownTime={hasIssueSelection ? 6000 : 4000}
          />
        </Suspense>
      ) : (
        <ForceGraph2D
          ref={graphRef}
          graphData={graphData}
          backgroundColor="#f8fafc"
          onEngineReady={tuneForces}
          onEngineStop={handleEngineStop}
          nodeCanvasObject={paintNode}
          nodeCanvasObjectExtend={false}
          nodePointerAreaPaint={nodePointerArea}
          linkColor={linkColor}
          linkWidth={linkWidth}
          linkDirectionalParticles={linkParticles}
          linkDirectionalParticleWidth={2.4}
          linkDirectionalParticleColor="#16a34a"
          linkDirectionalParticleSpeed={0.007}
          onNodeClick={handleNodeClick}
          onNodeRightClick={handleNodeRightClick}
          onNodeHover={handleNodeHover}
          onBackgroundClick={handleBackgroundClick}
          nodeLabel={nodeLabel}
          cooldownTime={hasIssueSelection ? 6000 : 4000}
        />
      )}
    </div>
  );
}
