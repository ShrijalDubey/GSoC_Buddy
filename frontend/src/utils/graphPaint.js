import { compactLabel } from "./graphForces";

// Returns a nodeCanvasObject painter. hoveredNodeRef is a ref (not state) so that
// hovering doesn't force React to re-render the whole graph tree every frame —
// react-force-graph already re-paints continuously on its own animation loop.
export function makeNodePainter(hoveredNodeRef, hasIssueSelection) {
  return function paintNode(node, ctx, globalScale) {
    const originalAlpha = ctx.globalAlpha;
    // Bind drawing alpha to node opacity so unselected nodes are translucent
    ctx.globalAlpha = node.opacity !== undefined ? node.opacity : 1.0;

    const isHovered = hoveredNodeRef.current?.path === node.path;
    const r = Math.max(10, node.val * 1.5);
    const label = isHovered ? node.path : compactLabel(node.path);
    const fs = isHovered ? Math.max(12, 16 / globalScale) : Math.max(7, 11 / globalScale);

    if (node.isMapped) {
      ring(ctx, node, r + 6 / globalScale, "rgba(245,158,11,0.14)", "#f59e0b", 1.8 / globalScale);
    } else if (node.isHotspot) {
      ring(ctx, node, r + 5 / globalScale, "rgba(239,68,68,0.1)", "#ef4444", 1.5 / globalScale);
    }
    if (isHovered) {
      ring(ctx, node, r + 6 / globalScale, null, "#22c55e", 2.0 / globalScale);
    }

    ctx.beginPath();
    ctx.arc(node.x, node.y, r, 0, Math.PI * 2);
    ctx.fillStyle = node.color;
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.lineWidth = 1.2 / globalScale;
    ctx.stroke();

    // Zoomed in permanently shows the name, zoomed out only shows name on hover
    const isZoomedIn = globalScale > 1.8;
    const drawLabel = isZoomedIn || isHovered;
    if (drawLabel) drawNodeLabel(ctx, node, label, r, fs, isHovered, globalScale);

    ctx.globalAlpha = originalAlpha;
  };
}

function ring(ctx, node, radius, fill, stroke, lineWidth) {
  ctx.beginPath();
  ctx.arc(node.x, node.y, radius, 0, Math.PI * 2);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
}

function drawNodeLabel(ctx, node, label, r, fs, isHovered, globalScale) {
  ctx.font = `${isHovered ? "600 " : ""}${fs}px 'JetBrains Mono', monospace`;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  const tw = ctx.measureText(label).width;
  const lx = node.x;
  const ly = node.y + r + 5 / globalScale;

  const pad = isHovered ? 6 : 3;
  ctx.fillStyle = isHovered ? "rgba(15, 23, 42, 0.96)" : "rgba(255,255,255,0.9)";
  ctx.beginPath();
  ctx.roundRect(lx - tw / 2 - pad, ly - 1, tw + pad * 2, fs + 4, isHovered ? 5 : 3);
  ctx.fill();

  ctx.fillStyle = isHovered ? "#ffffff" : node.isMapped ? "#b45309" : node.isNeighbor ? "#1d4ed8" : "#374151";
  ctx.fillText(label, lx, ly + 1);
}

export function nodePointerArea(node, color, ctx) {
  const r = Math.max(8, node.val * 0.9) + 10;
  ctx.beginPath();
  ctx.arc(node.x, node.y, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}
