import { useCallback, useEffect, useMemo, useRef } from "react";
import ForceGraph3D from "react-force-graph-3d";
import * as THREE from "three";
import { ZoomIn, ZoomOut, Crosshair } from "lucide-react";
import { buildGraphPayload, computeHighlightSets } from "../utils/graph";

function makeNodeObject(node) {
  const group = new THREE.Group();

  const core = new THREE.Mesh(
    new THREE.SphereGeometry(Math.max(0.35, node.val * 0.11), 16, 16),
    new THREE.MeshStandardMaterial({
      color: node.color,
      transparent: true,
      opacity: node.opacity,
      emissive: node.isMapped ? new THREE.Color("#f59e0b") : node.isHotspot ? new THREE.Color("#ef4444") : new THREE.Color("#000000"),
      emissiveIntensity: node.isMapped ? 0.55 : node.isHotspot ? 0.35 : 0.08,
      metalness: 0.25,
      roughness: 0.45,
    })
  );
  group.add(core);

  if (node.isHotspot) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(node.val * 0.16, node.val * 0.2, 24),
      new THREE.MeshBasicMaterial({
        color: node.isMapped ? "#fcd34d" : "#f87171",
        transparent: true,
        opacity: node.isDimmed ? 0.08 : 0.75,
        side: THREE.DoubleSide,
      })
    );
    ring.rotation.x = Math.PI / 2;
    group.add(ring);
  }

  return group;
}

export default function RepoGraph3D({ graph, selectedIssue, onSelectIssue, issues }) {
  const graphRef = useRef(null);
  const highlight = useMemo(() => computeHighlightSets(selectedIssue, graph), [selectedIssue, graph]);
  const graphData = useMemo(() => buildGraphPayload(graph, highlight), [graph, highlight]);

  const focusSelection = useCallback(() => {
    const fg = graphRef.current;
    if (!fg || !highlight.mapped.size) return;

    const nodes = graphData.nodes.filter((node) => highlight.mapped.has(node.path) || highlight.neighbors.has(node.path));
    if (!nodes.length) return;

    const avg = nodes.reduce(
      (acc, node) => ({ x: acc.x + (node.x || 0), y: acc.y + (node.y || 0), z: acc.z + (node.z || 0) }),
      { x: 0, y: 0, z: 0 }
    );
    avg.x /= nodes.length;
    avg.y /= nodes.length;
    avg.z /= nodes.length;

    const distance = Math.max(90, 40 + nodes.length * 2.5);
    fg.cameraPosition({ x: avg.x, y: avg.y, z: avg.z + distance }, { x: avg.x, y: avg.y, z: avg.z }, 900);
  }, [graphData.nodes, highlight]);

  useEffect(() => {
    if (selectedIssue) focusSelection();
  }, [selectedIssue, focusSelection]);

  useEffect(() => {
    const fg = graphRef.current;
    if (!fg || !graphData.nodes.length) return;
    const timeout = setTimeout(() => fg.zoomToFit(700, 80), 250);
    return () => clearTimeout(timeout);
  }, [graphData.nodes.length, graph.nodes]);

  const handleNodeClick = useCallback(
    (node) => {
      const issue = issues.find((item) => item.mappings.some((mapping) => mapping.file_path === node.path));
      if (issue) onSelectIssue(issue);
    },
    [issues, onSelectIssue]
  );

  if (!graphData.nodes.length) {
    return (
      <div className="graph-empty">
        <div className="graph-empty-inner">
          <Crosshair size={28} />
          <strong>Repository map</strong>
          <p>Load a repo to render its dependency graph in 3D.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="graph-stage">
      <div className="graph-toolbar">
        <button type="button" className="graph-tool" onClick={() => graphRef.current?.zoomToFit(500, 80)} title="Fit view">
          <ZoomOut size={16} />
        </button>
        <button type="button" className="graph-tool" onClick={focusSelection} title="Focus selection">
          <Crosshair size={16} />
        </button>
        <button
          type="button"
          className="graph-tool"
          onClick={() => {
            const fg = graphRef.current;
            if (!fg) return;
            const { x, y, z } = fg.cameraPosition();
            fg.cameraPosition({ x, y, z: z * 0.72 }, undefined, 500);
          }}
          title="Zoom in"
        >
          <ZoomIn size={16} />
        </button>
      </div>

      <div className="graph-legend">
        <span><i className="dot mapped" /> Mapped</span>
        <span><i className="dot neighbor" /> Neighbor</span>
        <span><i className="dot hotspot" /> Hotspot</span>
      </div>

      <ForceGraph3D
        ref={graphRef}
        graphData={graphData}
        backgroundColor="#0b1220"
        showNavInfo={false}
        nodeThreeObject={makeNodeObject}
        nodeThreeObjectExtend={false}
        linkColor={() => "#64748b"}
        linkOpacity={(link) => link.opacity ?? 0.22}
        linkWidth={(link) => (link.opacity > 0.3 ? 0.7 : 0.15)}
        linkDirectionalParticles={(link) => (link.opacity > 0.3 ? 2 : 0)}
        linkDirectionalParticleWidth={1.2}
        onNodeClick={handleNodeClick}
        nodeLabel={(node) =>
          `${node.path}\ncentrality ${(node.centrality || 0).toFixed(2)} · ${node.open_issue_count || 0} issue(s)`
        }
      />
    </div>
  );
}
