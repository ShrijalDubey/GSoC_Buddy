import { compactLabel } from "./graphForces";

/**
 * Returns a nodeCanvasObject painter.
 * hoveredNodeRef   - ref (not state) so hovering never forces React re-render
 * hasIssueSelection - bool for selection dimming logic
 * egoSetRef        - ref to Set<path> of ego-graph neighbors for hovered node
 * blastScoreRef    - ref to number 0-100 blast score for selected issue
 */
export function makeNodePainter(hoveredNodeRef, hasIssueSelection, egoSetRef, blastScoreRef) {
  return function paintNode(node, ctx, globalScale) {
    const originalAlpha = ctx.globalAlpha;
    ctx.globalAlpha = node.opacity !== undefined ? node.opacity : 1.0;

    const isHovered    = hoveredNodeRef.current?.path === node.path;
    const isEgoNeighbor = egoSetRef?.current?.has(node.path) && !isHovered;

    // r: base radius drives hover area
    const r = Math.max(6, node.val * 1.3);

    // LOD: very zoomed out → draw only a tiny coloured dot, skip all labels/rings
    if (globalScale < 0.35 && !isHovered && !node.isMapped) {
      ctx.beginPath();
      ctx.arc(node.x, node.y, Math.max(2, r * 0.3), 0, Math.PI * 2);
      ctx.fillStyle = node.color;
      ctx.fill();
      ctx.globalAlpha = originalAlpha;
      return;
    }

    // Rings: outermost first
    if (isEgoNeighbor) {
      ring(ctx, node, r + 7 / globalScale, "rgba(251,191,36,0.10)", "#fbbf24", 1.6 / globalScale);
    }
    if (node.isMapped) {
      ring(ctx, node, r + 6 / globalScale, "rgba(245,158,11,0.14)", "#f59e0b", 1.8 / globalScale);
    } else if (node.isHotspot) {
      ring(ctx, node, r + 5 / globalScale, "rgba(239,68,68,0.10)", "#ef4444", 1.5 / globalScale);
    }
    if (isHovered) {
      ring(ctx, node, r + 8 / globalScale, "rgba(34,197,94,0.08)", "#22c55e", 2.2 / globalScale);
    }

    // Main circle
    ctx.beginPath();
    ctx.arc(node.x, node.y, r, 0, Math.PI * 2);
    ctx.fillStyle = node.color;
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.lineWidth = 1.2 / globalScale;
    ctx.stroke();

    // Blast score badge on mapped nodes (when zoomed in)
    if (node.isMapped && globalScale > 0.8 && blastScoreRef?.current > 0) {
      drawBlastBadge(ctx, node, r, blastScoreRef.current, globalScale);
    }

    // Labels: always on hover or zoomed in; full path on hover
    const isZoomedIn = globalScale > 1.6;
    const label = isHovered ? node.path : compactLabel(node.path);
    const fs = isHovered
      ? Math.max(11, 14 / globalScale)
      : Math.max(6, 10 / globalScale);

    if (isZoomedIn || isHovered || isEgoNeighbor) {
      drawNodeLabel(ctx, node, label, r, fs, isHovered, globalScale);
    }

    ctx.globalAlpha = originalAlpha;
  };
}

function ring(ctx, node, radius, fill, stroke, lineWidth) {
  ctx.beginPath();
  ctx.arc(node.x, node.y, radius, 0, Math.PI * 2);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
}

function drawBlastBadge(ctx, node, r, score, globalScale) {
  const bx = node.x + r * 0.7;
  const by = node.y - r * 0.7;
  const br = Math.max(7, 9 / globalScale);
  const hue = Math.round((1 - score / 100) * 120); // green→red
  ctx.beginPath();
  ctx.arc(bx, by, br, 0, Math.PI * 2);
  ctx.fillStyle = `hsl(${hue},90%,45%)`;
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.font = `700 ${Math.max(6, 8 / globalScale)}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(score), bx, by);
}

function drawNodeLabel(ctx, node, label, r, fs, isHovered, globalScale) {
  ctx.font = `${isHovered ? "600 " : ""}${fs}px 'JetBrains Mono', monospace`;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  const tw = ctx.measureText(label).width;
  const lx = node.x;
  const ly = node.y + r + 4 / globalScale;
  const pad = isHovered ? 6 : 3;

  ctx.fillStyle = isHovered ? "rgba(15,23,42,0.96)" : "rgba(255,255,255,0.92)";
  ctx.beginPath();
  ctx.roundRect(lx - tw / 2 - pad, ly - 1, tw + pad * 2, fs + 5, isHovered ? 5 : 3);
  ctx.fill();

  ctx.fillStyle = isHovered
    ? "#ffffff"
    : node.isMapped
      ? "#b45309"
      : node.isNeighbor
        ? "#1d4ed8"
        : "#374151";
  ctx.fillText(label, lx, ly + 1);
}

export function nodePointerArea(node, color, ctx) {
  const r = Math.max(8, node.val * 0.9) + 10;
  ctx.beginPath();
  ctx.arc(node.x, node.y, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}
