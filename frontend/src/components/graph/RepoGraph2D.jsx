import { useCallback, useEffect, useMemo, useRef, useState, lazy, Suspense } from "react";
import ForceGraph2D from "react-force-graph-2d";
import { ZoomIn, ZoomOut, Crosshair, Layers, Eye, EyeOff, Map, Box, Search, RotateCcw } from "lucide-react";
import {
  buildGraphPayload, computeHighlightSets, buildAdjacency,
  computeEgoGraph, computeBlastImpactScore, describeBlastRadius,
  COLOR_MODES, getNodeColor, getLegendItems,
} from "../../utils/graph";
import { applyGraphForces } from "../../utils/graphForces";
import { makeNodePainter, nodePointerArea } from "../../utils/graphPaint";
import NodeInfoPanel from "./NodeInfoPanel";
import GraphSearchBox from "./GraphSearchBox";
import logo from "../../assets/logo.png";
import "../../styles/map.css";

// Lazy-load 3D graph (large bundle)
const RepoGraph3D = lazy(() => import("./RepoGraph3D"));

const POSITION_SAVE_DEBOUNCE = 3000; // ms

export default function RepoGraph2D({
  graph, selectedIssue, onSelectIssue, issues, focusedFilePath, activeRepo,
  colorMode = "module", onColorModeChange, darkMode = false,
}) {
  const graphRef = useRef(null);
  const hoveredNodeRef = useRef(null);
  const clickedNodeRef = useRef(null);
  const egoSetRef = useRef(new Set());
  const blastScoreRef = useRef(0);
  const posTimerRef = useRef(null);

  const containerRef = useRef(null);
  const [dimensions, setDimensions] = useState(() => ({
    width: typeof window !== "undefined" ? window.innerWidth : 1200,
    height: typeof window !== "undefined" ? window.innerHeight : 800,
  }));

  // Theme-aware background surface
  const bgColor = darkMode ? "#0F172A" : "#F8F9FA";

  const [clickedNode, setClickedNode] = useState(null);
  const [hoveredNodePath, setHoveredNodePath] = useState(null);
  const [focusMode, setFocusMode] = useState(false);
  const [showMiniMap, setShowMiniMap] = useState(true);
  const [graphMode, setGraphMode] = useState("2d");
  const [searchQuery, setSearchQuery] = useState("");
  const [showSearch, setShowSearch] = useState(false);

  // Sync ref with clickedNode state
  useEffect(() => {
    clickedNodeRef.current = clickedNode;
  }, [clickedNode]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateDimensions = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.floor(rect.width);
      const h = Math.floor(rect.height);
      if (w > 10 && h > 10) {
        setDimensions((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
      }
    };

    updateDimensions();

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        const w = Math.floor(width);
        const h = Math.floor(height);
        if (w > 10 && h > 10) {
          setDimensions((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
        }
      }
    });

    observer.observe(el);
    window.addEventListener("resize", updateDimensions);

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", updateDimensions);
    };
  }, []);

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

  // Build enhanced graph payload
  const graphData = useMemo(() => {
    const data = buildGraphPayload(graph, highlight, colorMode, issues, clickedNode?.path);

    if (!selectedIssue && graphMode !== "3d") {
      // Use cached positions if available in 2D, else stable deterministic layout
      data.nodes.forEach((node) => {
        if (node.node_x != null && node.node_y != null) {
          node.fx = node.node_x;
          node.fy = node.node_y;
          node.x = node.node_x;
          node.y = node.node_y;
        } else {
          let hash = 0;
          for (let i = 0; i < node.path.length; i++) hash = (hash * 31 + node.path.charCodeAt(i)) >>> 0;
          const x = ((hash % 1000) / 1000 - 0.5) * 800;
          const y = (((hash >> 5) % 1000) / 1000 - 0.5) * 800;
          node.x = x; node.y = y;
        }
      });
    } else {
      data.nodes.forEach((node) => { node.fx = null; node.fy = null; node.fz = null; });
    }

    // Search query filtering
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      data.nodes.forEach((node) => {
        const matches = node.path.toLowerCase().includes(q);
        if (!matches) {
          node.opacity = Math.min(node.opacity, 0.08);
          node.isSearchDimmed = true;
        } else {
          node.isSearchHighlight = true;
        }
      });
    }

    // Focus mode: show only mapped & neighbors
    if (focusMode && hasIssueSelection) {
      data.nodes.forEach((node) => {
        if (!node.isMapped && !node.isNeighbor) node.opacity = 0;
      });
      data.links.forEach((link) => {
        if (link.opacity < 0.1) link.opacity = 0;
      });
    }

    return data;
  }, [graph, highlight, colorMode, searchQuery, focusMode, hasIssueSelection, selectedIssue, issues, clickedNode, graphMode]);

  // Dynamic legend items
  const dynamicLegendItems = useMemo(
    () => getLegendItems(graphData.nodes, colorMode),
    [graphData.nodes, colorMode]
  );

  // ── Painter ───────────────────────────────────────────────────────────────

  const paintNode = useMemo(
    () => makeNodePainter(hoveredNodeRef, clickedNodeRef, hasIssueSelection, egoSetRef, blastScoreRef, darkMode),
    [hasIssueSelection, darkMode, hoveredNodePath]
  );

  // ── Forces ────────────────────────────────────────────────────────────────

  const tuneForces = useCallback(
    () => applyGraphForces(graphRef.current, hasIssueSelection),
    [hasIssueSelection]
  );

  // ── Focus / Zoom helpers ──────────────────────────────────────────────────

  const focusNode3D = useCallback((fg, node, dist = 160) => {
    if (!fg || !node || typeof fg.cameraPosition !== "function") return;
    const nx = node.x || 0;
    const ny = node.y || 0;
    const nz = node.z || 0;
    const hypot = Math.hypot(nx, ny, nz) || 1;
    const distRatio = 1 + dist / hypot;
    fg.cameraPosition(
      { x: nx * distRatio, y: ny * distRatio, z: nz * distRatio },
      { x: nx, y: ny, z: nz },
      750
    );
  }, []);

  const focusSelection = useCallback(() => {
    const fg = graphRef.current;
    if (!fg || !highlight.mapped.size) return;
    const nodes = graphData.nodes.filter(
      (n) => highlight.mapped.has(n.path) || highlight.neighbors.has(n.path)
    );
    if (!nodes.length) return;
    if (graphMode === "3d") {
      if (nodes.length === 1) {
        focusNode3D(fg, nodes[0], 180);
      } else if (typeof fg.zoomToFit === "function") {
        fg.zoomToFit(750, 80, (n) => highlight.mapped.has(n.path) || highlight.neighbors.has(n.path));
      }
      return;
    }
    if (nodes.length === 1) {
      fg.centerAt(nodes[0].x || 0, nodes[0].y || 0, 750);
      fg.zoom(2.2, 750);
    } else {
      fg.zoomToFit(750, 80, (n) => highlight.mapped.has(n.path) || highlight.neighbors.has(n.path));
    }
  }, [graphData.nodes, highlight, graphMode, focusNode3D]);

  useEffect(() => {
    if (focusedFilePath && graphData.nodes.length && graphRef.current) {
      const node = graphData.nodes.find((n) => n.path === focusedFilePath);
      if (node) {
        if (graphMode === "3d") {
          focusNode3D(graphRef.current, node, 140);
        } else {
          graphRef.current.centerAt(node.x, node.y, 750);
          graphRef.current.zoom(3.0, 750);
        }
        setClickedNode(node);
      }
    }
  }, [focusedFilePath, graphData.nodes, graphMode, focusNode3D]);

  const isInitialFitRef = useRef(false);

  useEffect(() => {
    isInitialFitRef.current = false;
  }, [activeRepo?.id]);

  useEffect(() => {
    tuneForces();
    const fg = graphRef.current;
    if (selectedIssue) {
      const t = window.setTimeout(focusSelection, 300);
      return () => window.clearTimeout(t);
    } else if (fg && graphData.nodes.length && isInitialFitRef.current) {
      const t = window.setTimeout(() => fg.zoomToFit(700, 60), 100);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [selectedIssue, focusSelection, tuneForces, graphData.nodes.length, graphMode]);

  useEffect(() => {
    const fg = graphRef.current;
    if (!fg || !graphData.nodes.length || dimensions.width <= 10) return;
    if (!isInitialFitRef.current) {
      isInitialFitRef.current = true;
      const t = setTimeout(() => {
        if (selectedIssue) {
          focusSelection();
        } else {
          fg.zoomToFit(750, 60);
        }
      }, 350);
      return () => clearTimeout(t);
    }
  }, [graphData.nodes.length, dimensions.width, selectedIssue, focusSelection]);

  // ── Debounced position saving ─────────────────────────────────────────────

  const handleEngineStop = useCallback(() => {
    if (!activeRepo?.id || selectedIssue || graphMode === "3d") return;
    if (posTimerRef.current) clearTimeout(posTimerRef.current);
    posTimerRef.current = setTimeout(async () => {
      const fg = graphRef.current;
      if (!fg) return;
      const positions = {};
      graphData.nodes.forEach((n) => {
        if (n.x != null && n.y != null) {
          positions[n.path] = { x: Math.round(n.x), y: Math.round(n.y) };
        }
      });
      if (Object.keys(positions).length > 0) {
        try {
          await fetch(`/api/repos/${activeRepo.id}/graph/positions`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ positions }),
          });
        } catch {
          // Non-critical background save failure
        }
      }
    }, POSITION_SAVE_DEBOUNCE);
  }, [activeRepo?.id, selectedIssue, graphData.nodes]);

  // ── Node Click & Navigation ───────────────────────────────────────────────

  const handleNodeClick = useCallback((node) => {
    setClickedNode((prev) => (prev?.path === node.path ? null : node));
    if (graphRef.current && node.x != null && node.y != null) {
      if (graphMode === "3d") {
        focusNode3D(graphRef.current, node, 150);
      } else {
        graphRef.current.centerAt(node.x, node.y, 650);
      }
    }
    // Also select related issue if any
    const issue = issues.find((i) => i.mappings?.some((m) => m.file_path === node.path));
    if (issue) onSelectIssue(issue);
  }, [issues, onSelectIssue, graphMode, focusNode3D]);

  const handleNodeRightClick = useCallback((node) => {
    if (!activeRepo) return;
    const branch = activeRepo.default_branch || "main";
    window.open(`https://github.com/${activeRepo.owner}/${activeRepo.repo}/blob/${branch}/${node.path}`, "_blank", "noopener");
  }, [activeRepo]);

  const handleNodeHover = useCallback((node) => {
    hoveredNodeRef.current = node;
    egoSetRef.current = node ? computeEgoGraph(node.path, adjacency) : new Set();
    document.body.style.cursor = node ? "pointer" : "default";
    setHoveredNodePath(node ? node.path : null);
  }, [adjacency]);

  const handleBackgroundClick = useCallback(() => {
    setClickedNode(null);
  }, []);

  const nodeLabel = useCallback(
    (node) => `${node.path}\nModule: ${node.effectiveModule || "root"} | Language: ${node.detectedLanguage || "unknown"}\nFan-in: ${node.fan_in ?? 0} | Fan-out: ${node.fan_out ?? 0}\nIssues: ${node.mappedIssueCount || 0}`,
    []
  );

  const linkColor = useCallback(
    (link) => (link.isHighlighted ? "#1F1F1F" : `rgba(100, 116, 139, ${link.opacity !== undefined ? link.opacity : 0.35})`),
    []
  );

  const linkWidth = useCallback(
    (link) => (link.isHighlighted ? 2.6 : link.opacity > 0.4 ? 1.8 : 0.75),
    []
  );

  const linkParticles = useCallback(
    (link) => (link.isHighlighted ? 4 : link.opacity > 0.5 ? 2 : 0),
    []
  );

  // ── Controls ──────────────────────────────────────────────────────────────

  const handleZoomIn = (e) => {
    e.stopPropagation();
    const fg = graphRef.current;
    if (!fg) return;
    if (graphMode === "3d" && typeof fg.cameraPosition === "function") {
      const pos = fg.cameraPosition();
      fg.cameraPosition({ x: pos.x * 0.75, y: pos.y * 0.75, z: pos.z * 0.75 }, undefined, 350);
    } else if (typeof fg.zoom === "function") {
      fg.zoom(fg.zoom() * 1.35, 400);
    }
  };

  const handleZoomOut = (e) => {
    e.stopPropagation();
    const fg = graphRef.current;
    if (!fg) return;
    if (graphMode === "3d" && typeof fg.cameraPosition === "function") {
      const pos = fg.cameraPosition();
      fg.cameraPosition({ x: pos.x * 1.35, y: pos.y * 1.35, z: pos.z * 1.35 }, undefined, 350);
    } else if (typeof fg.zoom === "function") {
      fg.zoom(fg.zoom() / 1.35, 400);
    }
  };

  const handleFit = (e) => {
    e.stopPropagation();
    graphRef.current?.zoomToFit(700, 60);
  };

  return (
    <div
      ref={containerRef}
      className="repo-graph-container"
      style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden" }}
      onClick={handleBackgroundClick}
    >
      {!graphData.nodes.length ? (
        <div className="graph-empty">
          <img src={logo} className="empty-state-logo" alt="GSoC Buddy logo" />
          <h3>Interactive Codebase Graph</h3>
          <p>Load a public GitHub repository to explore its visual dependency structure and mapped contributor issues.</p>
        </div>
      ) : (
        <>
          {/* Top HUD */}
          <div className="map-hud-top">
            <div className="map-info-pill">
              <div className="map-info-pill-top">
                <div>
                  <h3>Dependency Map</h3>
                  <p>{graphData.nodes.length} files · {graph.edges.length} connections</p>
                </div>
                {selectedIssue && (
                  <button
                    className="clear-issue-btn"
                    title="Deselect issue and view full graph"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectIssue(null);
                    }}
                  >
                    Clear Filter
                  </button>
                )}
                {clickedNode && (
                  <button
                    className="clear-issue-btn"
                    title="Deselect file node"
                    onClick={(e) => {
                      e.stopPropagation();
                      setClickedNode(null);
                    }}
                  >
                    Clear Node
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Floating Controls */}
          <div className="map-controls" onClick={(e) => e.stopPropagation()}>
            <button className="map-btn" onClick={handleZoomIn} title="Zoom in (shows file names)">
              <ZoomIn size={14} />
            </button>
            <button className="map-btn" onClick={handleZoomOut} title="Zoom out (simplifies to points)">
              <ZoomOut size={14} />
            </button>
            <button className="map-btn" onClick={handleFit} title="Fit entire graph to screen">
              <Crosshair size={14} />
            </button>
            <div className="map-ctrl-divider" />
            <button
              className={`map-btn${showSearch ? " map-btn-active" : ""}`}
              onClick={() => setShowSearch((v) => !v)}
              title="Search files in graph"
            >
              <Search size={14} />
            </button>
            <button
              className={`map-btn${graphMode === "3d" ? " map-btn-active" : ""}`}
              onClick={() => setGraphMode((m) => (m === "2d" ? "3d" : "2d"))}
              title={graphMode === "2d" ? "Switch to 3D Force Graph" : "Switch to 2D Graph"}
            >
              <Box size={14} />
            </button>
          </div>

          {/* Search Box */}
          {showSearch && (
            <div onClick={(e) => e.stopPropagation()}>
              <GraphSearchBox onSearch={setSearchQuery} />
            </div>
          )}

          {/* Color Mode Switcher */}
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

          {/* Dynamic Interactive Legend */}
          <div className="map-legend">
            {dynamicLegendItems.map((item, idx) => (
              <span key={idx} className="legend-chip">
                <i className="ldot" style={{ background: item.color }} />
                <span>{item.label}</span>
              </span>
            ))}
            <span className="legend-divider" />
            <span className="legend-chip">
              <i className="ldot ldot-mapped" /> Mapped
            </span>
            <span className="legend-chip">
              <i className="ldot ldot-neighbor" /> Neighbor
            </span>
            {clickedNode && (
              <span className="legend-chip">
                <i className="ldot ldot-selected" /> Selected
              </span>
            )}
          </div>

          {/* Selected Node Inspector Panel */}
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

          {/* Graph Canvas */}
          {graphMode === "3d" ? (
            <Suspense fallback={<div className="graph-loading">Loading 3D Engine…</div>}>
              <RepoGraph3D
                ref={graphRef}
                graphData={graphData}
                width={dimensions.width}
                height={dimensions.height}
                bgColor={bgColor}
                darkMode={darkMode}
                hasIssueSelection={hasIssueSelection}
                nodeLabel={nodeLabel}
                onNodeClick={handleNodeClick}
                onNodeRightClick={handleNodeRightClick}
                onNodeHover={handleNodeHover}
                onBackgroundClick={handleBackgroundClick}
                onEngineStop={handleEngineStop}
                cooldownTime={hasIssueSelection ? 6000 : 4000}
              />
            </Suspense>
          ) : (
            <ForceGraph2D
              ref={graphRef}
              graphData={graphData}
              width={dimensions.width}
              height={dimensions.height}
              backgroundColor={bgColor}
              onEngineReady={tuneForces}
              onEngineStop={handleEngineStop}
              nodeCanvasObject={paintNode}
              nodeCanvasObjectExtend={false}
              nodePointerAreaPaint={nodePointerArea}
              linkColor={linkColor}
              linkWidth={linkWidth}
              linkDirectionalParticles={linkParticles}
              linkDirectionalParticleWidth={2.4}
              linkDirectionalParticleColor={() => "#FEBD17"}
              linkDirectionalParticleSpeed={0.007}
              linkDirectionalArrowLength={3.5}
              linkDirectionalArrowRelPos={0.95}
              onNodeClick={handleNodeClick}
              onNodeRightClick={handleNodeRightClick}
              onNodeHover={handleNodeHover}
              onBackgroundClick={handleBackgroundClick}
              nodeLabel={nodeLabel}
              cooldownTime={hasIssueSelection ? 6000 : 4000}
              d3VelocityDecay={0.35}
            />
          )}
        </>
      )}
    </div>
  );
}
