// Deterministic angle from a string so nodes keep a stable position across renders.
export function stableAngle(value) {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) hash = (hash * 31 + value.charCodeAt(i)) >>> 0;
  return (hash / 0xffffffff) * Math.PI * 2;
}

export function compactLabel(path) {
  const label = path.split("/").pop() || path;
  return label.length > 22 ? `${label.slice(0, 19)}...` : label;
}

// Custom d3-force that clusters mapped/neighbor/other nodes into concentric rings
// when an issue is selected, and relaxes back to a loose halo otherwise.
export function makeIssueClusterForce(hasSelection) {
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

  force.initialize = (nextNodes) => { nodes = nextNodes; };
  return force;
}

// Tunes the built-in forces on a react-force-graph instance based on selection state.
export function applyGraphForces(fg, hasIssueSelection) {
  if (!fg) return;
  fg.d3Force("charge").strength(hasIssueSelection ? -210 : -170).distanceMax(hasIssueSelection ? 680 : 520);
  fg.d3Force("link").distance((link) => {
    if (!hasIssueSelection) return link.opacity > 0.3 ? 120 : 88;
    return link.opacity > 0.3 ? 92 : 170;
  });
  fg.d3Force("center")?.strength(hasIssueSelection ? 0.035 : 0.08);
  fg.d3Force("issueCluster", makeIssueClusterForce(hasIssueSelection));
  fg.d3ReheatSimulation?.();
}
