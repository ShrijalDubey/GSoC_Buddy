import { compactLabel } from "./graphForces";

/**
 * Returns a nodeCanvasObject painter.
 * hoveredNodeRef    - ref to currently hovered node
 * clickedNodeRef    - ref to currently clicked/selected node
 * hasIssueSelection - bool for selection dimming logic
 * egoSetRef         - ref to Set<path> of ego-graph neighbors
 * blastScoreRef     - ref to number 0-100 blast score
 */
export function makeNodePainter(hoveredNodeRef, clickedNodeRef, hasIssueSelection, egoSetRef, blastScoreRef, darkMode = false) {
  return function paintNode(node, ctx, globalScale) {
    const originalAlpha = ctx.globalAlpha;
    ctx.globalAlpha = node.opacity !== undefined ? node.opacity : 1.0;

    const isHovered = hoveredNodeRef?.current?.path === node.path;
    const isClicked = clickedNodeRef?.current?.path === node.path || node.isClicked;
    const isEgoNeighbor = egoSetRef?.current?.has(node.path) && !isHovered && !isClicked;

    // Minimum radius in screen space (3.6px) so dots NEVER disappear when completely zoomed out
    const minScreenRadius = 3.6;
    const baseR = Math.max(5, node.val * 1.2);
    const r = Math.max(baseR, minScreenRadius / Math.max(0.01, globalScale));

    // ── LOD (Level of Detail): Zoomed out mode ──────────────────────────────
    // When completely zoomed out, draw clean crisp dot with subtle border and return early
    if (globalScale < 0.38 && !isHovered && !isClicked && !node.isMapped) {
      ctx.beginPath();
      ctx.arc(node.x, node.y, r, 0, Math.PI * 2);
      ctx.fillStyle = node.color;
      ctx.fill();
      ctx.strokeStyle = "rgba(0, 0, 0, 0.25)";
      ctx.lineWidth = 0.8 / globalScale;
      ctx.stroke();
      ctx.globalAlpha = originalAlpha;
      return;
    }

    // ── Rings & Halos (Selected, Hovered, Neighbors, Mapped) ─────────────────
    if (isClicked) {
      // Primary Selected Node Halo in GSoC Yellow
      ring(ctx, node, r + 9 / globalScale, "rgba(254, 189, 23, 0.28)", "#FEBD17", 3.0 / globalScale);
      ring(ctx, node, r + 4 / globalScale, null, "#FFFFFF", 1.8 / globalScale);
    } else if (node.isSameGroup && clickedNodeRef?.current) {
      // Group highlighting: subtle amber boundary ring for nodes in same module
      ring(ctx, node, r + 5 / globalScale, "rgba(254, 189, 23, 0.12)", "#F59E0B", 1.5 / globalScale);
    }

    if (isHovered && !isClicked) {
      ring(
        ctx,
        node,
        r + 8 / globalScale,
        darkMode ? "rgba(250, 204, 21, 0.18)" : "rgba(31, 31, 31, 0.10)",
        darkMode ? "#FEBD17" : "#1F1F1F",
        2.2 / globalScale
      );
    }

    if (isEgoNeighbor) {
      ring(ctx, node, r + 6 / globalScale, "rgba(37, 99, 235, 0.15)", "#2563EB", 1.6 / globalScale);
    }

    if (node.isMapped && !isClicked) {
      ring(ctx, node, r + 6 / globalScale, "rgba(254, 189, 23, 0.22)", "#FEBD17", 2.0 / globalScale);
    } else if (node.isHotspot && !isClicked) {
      ring(ctx, node, r + 5 / globalScale, "rgba(220, 38, 38, 0.14)", "#DC2626", 1.5 / globalScale);
    }

    // ── Main Node Circle ────────────────────────────────────────────────────
    ctx.beginPath();
    ctx.arc(node.x, node.y, r, 0, Math.PI * 2);
    ctx.fillStyle = node.color;
    ctx.fill();
    ctx.strokeStyle = isClicked ? "#1F1F1F" : "#FFFFFF";
    ctx.lineWidth = Math.max(1.0, 1.4 / globalScale);
    ctx.stroke();

    // ── Blast Badge (for mapped nodes when zoomed in) ────────────────────────
    if (node.isMapped && globalScale > 0.8 && blastScoreRef?.current > 0) {
      drawBlastBadge(ctx, node, r, blastScoreRef.current, globalScale);
    }

    // ── Labels: Zooming IN shows names, hovering/clicking ALWAYS shows name ──
    const isZoomedIn = globalScale >= 1.2;
    if (isZoomedIn || isHovered || isClicked || node.isMapped) {
      const label = isHovered || isClicked ? node.path : compactLabel(node.path);
      const fs = isHovered || isClicked
        ? Math.max(10 / globalScale, 12 / Math.max(0.5, globalScale))
        : Math.max(7, 10 / globalScale);

      drawNodeLabel(ctx, node, label, r, fs, isHovered || isClicked, globalScale, darkMode);
    }

    ctx.globalAlpha = originalAlpha;
  };
}

function ring(ctx, node, radius, fill, stroke, lineWidth) {
  ctx.beginPath();
  ctx.arc(node.x, node.y, Math.max(1, radius), 0, Math.PI * 2);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = Math.max(0.5, lineWidth);
    ctx.stroke();
  }
}

function drawBlastBadge(ctx, node, r, score, globalScale) {
  const bx = node.x + r * 0.72;
  const by = node.y - r * 0.72;
  const br = Math.max(7, 9 / globalScale);
  const hue = Math.round((1 - score / 100) * 120);
  ctx.beginPath();
  ctx.arc(bx, by, br, 0, Math.PI * 2);
  ctx.fillStyle = `hsl(${hue}, 90%, 42%)`;
  ctx.fill();
  ctx.strokeStyle = "#FFFFFF";
  ctx.lineWidth = 1.2 / globalScale;
  ctx.stroke();
  ctx.fillStyle = "#FFFFFF";
  ctx.font = `700 ${Math.max(6, 8 / globalScale)}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(score), bx, by);
}

function drawNodeLabel(ctx, node, label, r, fs, isProminent, globalScale, darkMode) {
  ctx.font = `${isProminent ? "700 " : "500 "}${fs}px 'JetBrains Mono', monospace`;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  const tw = ctx.measureText(label).width;
  const lx = node.x;
  const ly = node.y + r + 4 / globalScale;
  const padH = isProminent ? 6 / Math.max(0.6, Math.min(1.2, globalScale)) : 3;
  const padV = isProminent ? 3 / Math.max(0.6, Math.min(1.2, globalScale)) : 2;

  // Background badge pill
  ctx.fillStyle = isProminent
    ? "#0F172A"
    : darkMode
      ? "rgba(30, 41, 59, 0.94)"
      : "rgba(255, 255, 255, 0.94)";
  ctx.beginPath();
  if (ctx.roundRect) {
    ctx.roundRect(lx - tw / 2 - padH, ly - padV, tw + padH * 2, fs + padV * 2 + 2, isProminent ? 5 : 3);
  } else {
    ctx.rect(lx - tw / 2 - padH, ly - padV, tw + padH * 2, fs + padV * 2 + 2);
  }
  ctx.fill();

  // Border on pill
  ctx.strokeStyle = isProminent ? "#FEBD17" : darkMode ? "rgba(71, 85, 105, 0.85)" : "rgba(209, 213, 219, 0.8)";
  ctx.lineWidth = 1 / globalScale;
  ctx.stroke();

  // Label text color
  ctx.fillStyle = isProminent
    ? "#FFFFFF"
    : node.isMapped
      ? (darkMode ? "#FACC15" : "#B45309")
      : node.isNeighbor
        ? (darkMode ? "#60A5FA" : "#1D4ED8")
        : (darkMode ? "#F1F5F9" : "#1F1F1F");
  ctx.fillText(label, lx, ly);
}

export function nodePointerArea(node, color, ctx) {
  const r = Math.max(10, node.val * 1.1) + 12;
  ctx.beginPath();
  ctx.arc(node.x, node.y, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}
