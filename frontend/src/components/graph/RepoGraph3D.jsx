import { forwardRef, useCallback } from "react";
import ForceGraph3D from "react-force-graph-3d";
import * as THREE from "three";

/**
 * Creates a crisp 3D sprite label for important nodes (mapped files, search hits, selected node).
 */
function makeLabelSprite(text, { isMapped, isClicked, darkMode }) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  const fontSize = 28;
  const paddingX = 16;
  const paddingY = 10;

  ctx.font = `700 ${fontSize}px Inter, -apple-system, sans-serif`;
  const textWidth = ctx.measureText(text).width;

  canvas.width = Math.ceil(textWidth + paddingX * 2);
  canvas.height = fontSize + paddingY * 2;

  // Background pill
  ctx.fillStyle = isMapped
    ? "rgba(254, 189, 23, 0.95)"
    : isClicked
      ? "rgba(15, 23, 42, 0.92)"
      : darkMode
        ? "rgba(30, 41, 59, 0.9)"
        : "rgba(255, 255, 255, 0.92)";

  const r = 10;
  const w = canvas.width;
  const h = canvas.height;
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.lineTo(w - r, 0);
  ctx.quadraticCurveTo(w, 0, w, r);
  ctx.lineTo(w, h - r);
  ctx.quadraticCurveTo(w, h, w - r, h);
  ctx.lineTo(r, h);
  ctx.quadraticCurveTo(0, h, 0, h - r);
  ctx.lineTo(0, r);
  ctx.quadraticCurveTo(0, 0, r, 0);
  ctx.closePath();
  ctx.fill();

  // Border
  ctx.lineWidth = 2;
  ctx.strokeStyle = isMapped
    ? "#B45309"
    : isClicked
      ? "#FEBD17"
      : darkMode
        ? "#475569"
        : "#CBD5E1";
  ctx.stroke();

  // Text
  ctx.font = `700 ${fontSize}px Inter, -apple-system, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = isMapped
    ? "#0F172A"
    : isClicked
      ? "#FFFFFF"
      : darkMode
        ? "#F1F5F9"
        : "#0F172A";
  ctx.fillText(text, w / 2, h / 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  const material = new THREE.SpriteMaterial({ map: texture, depthTest: false, transparent: true });
  const sprite = new THREE.Sprite(material);
  const scale = 0.22;
  sprite.scale.set(w * scale, h * scale, 1);
  sprite.position.set(0, 12, 0);
  return sprite;
}

const RepoGraph3D = forwardRef(function RepoGraph3D(
  {
    graphData,
    width,
    height,
    bgColor,
    darkMode,
    hasIssueSelection,
    nodeLabel,
    onNodeClick,
    onNodeRightClick,
    onNodeHover,
    onBackgroundClick,
    onEngineStop,
    cooldownTime,
  },
  ref
) {
  const getNodeColor = useCallback(
    (n) => {
      if (n.isMapped) return "#FEBD17";
      if (n.isClicked) return "#10B981";
      if (n.isSearchHighlight) return "#F59E0B";
      if (n.isNeighbor) return "#2563EB";
      if (n.isSearchDimmed || (hasIssueSelection && !n.isMapped && !n.isNeighbor)) {
        return darkMode ? "rgba(100, 116, 139, 0.16)" : "rgba(148, 163, 184, 0.22)";
      }
      return n.color || "#64748B";
    },
    [hasIssueSelection, darkMode]
  );

  const getNodeVal = useCallback(
    (n) => {
      if (n.isMapped) return 10;
      if (n.isClicked) return 8;
      if (n.isSearchHighlight) return 7;
      if (n.isNeighbor) return 4.5;
      if (n.isSearchDimmed || (hasIssueSelection && !n.isMapped && !n.isNeighbor)) return 0.8;
      return 2.5;
    },
    [hasIssueSelection]
  );

  const nodeThreeObject = useCallback(
    (node) => {
      if (!node.isMapped && !node.isClicked && !node.isSearchHighlight) {
        return null;
      }
      const fileName = (node.path || node.name || "").split("/").pop() || node.path;
      return makeLabelSprite(fileName, {
        isMapped: !!node.isMapped,
        isClicked: !!node.isClicked,
        darkMode,
      });
    },
    [darkMode]
  );

  return (
    <ForceGraph3D
      ref={ref}
      graphData={graphData}
      width={width}
      height={height}
      backgroundColor={bgColor}
      nodeColor={getNodeColor}
      nodeVal={getNodeVal}
      nodeOpacity={0.92}
      nodeResolution={14}
      nodeThreeObjectExtend={true}
      nodeThreeObject={nodeThreeObject}
      nodeLabel={nodeLabel}
      linkColor={(l) =>
        l.isHighlighted
          ? darkMode
            ? "#FEBD17"
            : "#1F1F1F"
          : darkMode
            ? "rgba(148, 163, 184, 0.16)"
            : `rgba(100, 116, 139, ${l.opacity ?? 0.26})`
      }
      linkWidth={(l) => (l.isHighlighted ? 2.4 : l.opacity > 0.4 ? 1.4 : 0.6)}
      linkDirectionalParticles={(l) => (l.isHighlighted ? 4 : 0)}
      linkDirectionalParticleWidth={2.5}
      linkDirectionalParticleColor={() => "#FEBD17"}
      linkDirectionalParticleSpeed={0.007}
      linkDirectionalArrowLength={3}
      linkDirectionalArrowRelPos={0.95}
      onNodeClick={onNodeClick}
      onNodeRightClick={onNodeRightClick}
      onNodeHover={onNodeHover}
      onBackgroundClick={onBackgroundClick}
      onEngineStop={onEngineStop}
      cooldownTime={cooldownTime}
    />
  );
});

export default RepoGraph3D;
