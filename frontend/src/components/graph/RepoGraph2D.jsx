import { useCallback, useEffect, useMemo, useRef } from "react";
import ForceGraph2D from "react-force-graph-2d";
import { ZoomIn, ZoomOut, Crosshair } from "lucide-react";
import { buildGraphPayload, computeHighlightSets, buildAdjacency } from "../../utils/graph";
import { applyGraphForces } from "../../utils/graphForces";
import { makeNodePainter, nodePointerArea } from "../../utils/graphPaint";
import logo from "../../assets/logo.png";
import "../../styles/map.css";

export default function RepoGraph2D({ graph, selectedIssue, onSelectIssue, issues, focusedFilePath, activeRepo }) {
  const graphRef = useRef(null);
  const hoveredNodeRef = useRef(null); // ref, not state -> avoids re-render storms on hover

  // Adjacency built once per graph load, not on every issue click.
  const adjacency = useMemo(() => buildAdjacency(graph), [graph]);
  const highlight = useMemo(() => computeHighlightSets(selectedIssue, adjacency), [selectedIssue, adjacency]);
  const graphData = useMemo(() => {
    const data = buildGraphPayload(graph, highlight);
    if (!selectedIssue) {
      data.nodes.forEach((node) => {
        let hash = 0;
        for (let i = 0; i < node.path.length; i += 1) {
          hash = (hash * 31 + node.path.charCodeAt(i)) >>> 0;
        }
        const x = ((hash % 1000) / 1000 - 0.5) * 800;
        const y = (((hash >> 5) % 1000) / 1000 - 0.5) * 800;
        node.fx = x;
        node.fy = y;
        node.x = x;
        node.y = y;
      });
    } else {
      data.nodes.forEach((node) => {
        node.fx = null;
        node.fy = null;
      });
    }
    return data;
  }, [graph, highlight, selectedIssue]);
  const hasIssueSelection = highlight.mapped.size > 0;

  // Painter is memoized per-selection only; hover doesn't recreate it.
  const paintNode = useMemo(() => makeNodePainter(hoveredNodeRef, hasIssueSelection), [hasIssueSelection]);

  const tuneForces = useCallback(() => applyGraphForces(graphRef.current, hasIssueSelection), [hasIssueSelection]);

  const focusSelection = useCallback(() => {
    const fg = graphRef.current;
    if (!fg || !highlight.mapped.size) return;
    const nodes = graphData.nodes.filter((n) => highlight.mapped.has(n.path) || highlight.neighbors.has(n.path));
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

  const handleNodeClick = useCallback(
    (node) => {
      const issue = issues.find((i) => i.mappings.some((m) => m.file_path === node.path));
      if (issue) onSelectIssue(issue);
    },
    [issues, onSelectIssue]
  );

  const handleNodeDblClick = useCallback(
    (node) => {
      if (!activeRepo) return;
      const branch = activeRepo.default_branch || "main";
      const url = `https://github.com/${activeRepo.owner}/${activeRepo.repo}/blob/${branch}/${node.path}`;
      window.open(url, "_blank", "noopener");
    },
    [activeRepo]
  );

  const handleNodeHover = useCallback((node) => {
    hoveredNodeRef.current = node;
    document.body.style.cursor = node ? "pointer" : "default";
  }, []);

  const nodeLabel = useCallback(
    (node) => `${node.path}\nCentrality: ${(node.centrality || 0).toFixed(3)}\nIssues: ${node.open_issue_count || 0}`,
    []
  );
  const linkColor = useCallback((link) => `rgba(100, 116, 139, ${link.opacity !== undefined ? link.opacity : 0.38})`, []);
  const linkWidth = useCallback((link) => (link.opacity > 0.4 ? 2.5 : link.opacity > 0.1 ? 1.2 : 0.5), []);
  const linkParticles = useCallback((link) => (link.opacity > 0.4 ? 4 : 0), []);

  if (!graphData.nodes.length) {
    return (
      <div className="graph-empty">
        <img src={logo} className="empty-state-logo" alt="Atlo logo" />
        <h3>Codebase Map</h3>
        <p>Load a GitHub repository from the left panel to render its interactive 2D dependency graph.</p>
      </div>
    );
  }

  return (
    <div style={{ position: "relative", width: "100%", height: "100%" }}>
      <div className="map-hud-top">
        <div className="map-info-pill">
          <h3>Dependency Map</h3>
          <p>{graphData.nodes.length} files · {graph.edges.length} edges · right-click a file to open on GitHub</p>
        </div>
        <div className="map-zoom-group">
          <button className="map-btn" title="Zoom in" onClick={() => graphRef.current?.zoom(graphRef.current.zoom() * 1.4, 280)}>
            <ZoomIn size={14} />
          </button>
          <button className="map-btn" title="Zoom out" onClick={() => graphRef.current?.zoom(graphRef.current.zoom() * 0.72, 280)}>
            <ZoomOut size={14} />
          </button>
          <button className="map-btn" title="Fit all" onClick={() => graphRef.current?.zoomToFit(500, 60)}>
            <Crosshair size={14} />
          </button>
        </div>
      </div>

      <div className="map-legend">
        <span><i className="ldot ldot-mapped" /> Mapped</span>
        <span><i className="ldot ldot-neighbor" /> Neighbor</span>
        <span><i className="ldot ldot-hotspot" /> Hotspot</span>
      </div>

      <ForceGraph2D
        ref={graphRef}
        graphData={graphData}
        backgroundColor="#f8fafc"
        onEngineReady={tuneForces}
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
        onNodeRightClick={handleNodeDblClick}
        onNodeHover={handleNodeHover}
        nodeLabel={nodeLabel}
        cooldownTime={hasIssueSelection ? 6000 : 4000}
      />
    </div>
  );
}
