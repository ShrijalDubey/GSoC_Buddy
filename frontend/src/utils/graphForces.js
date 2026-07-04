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

// Issue-cluster force: concentrically arranges mapped/neighbor/other nodes when issue selected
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
        strength = 0.20;
      } else if (node.isNeighbor) {
        radius = 160;
        strength = 0.10;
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

/**
 * Folder-cluster force: when no issue is selected, gently pull nodes toward
 * their folder centroid so same-folder files cluster visually.
 */
export function makeFolderClusterForce(enabled) {
  let nodes = [];

  function force(alpha) {
    if (!enabled) return;

    // Build folder centroids
    const sums = new Map();
    const counts = new Map();
    for (const node of nodes) {
      const folder = (node.path || "").split("/")[0] || "__root__";
      if (!sums.has(folder)) sums.set(folder, { x: 0, y: 0 });
      const s = sums.get(folder);
      s.x += node.x || 0;
      s.y += node.y || 0;
      counts.set(folder, (counts.get(folder) || 0) + 1);
    }

    const centroids = new Map();
    for (const [folder, s] of sums) {
      centroids.set(folder, { x: s.x / counts.get(folder), y: s.y / counts.get(folder) });
    }

    // Pull each node gently toward its folder centroid
    const strength = 0.012 * alpha;
    for (const node of nodes) {
      const folder = (node.path || "").split("/")[0] || "__root__";
      const c = centroids.get(folder);
      if (!c) continue;
      node.vx += (c.x - node.x) * strength;
      node.vy += (c.y - node.y) * strength;
    }
  }

  force.initialize = (nextNodes) => { nodes = nextNodes; };
  return force;
}

// Tunes all d3 forces on a react-force-graph instance.
export function applyGraphForces(fg, hasIssueSelection) {
  if (!fg) return;
  fg.d3Force("charge")
    .strength(hasIssueSelection ? -220 : -160)
    .distanceMax(hasIssueSelection ? 700 : 500);
  fg.d3Force("link").distance((link) => {
    if (!hasIssueSelection) return link.opacity > 0.3 ? 120 : 90;
    return link.opacity > 0.3 ? 92 : 180;
  });
  fg.d3Force("center")?.strength(hasIssueSelection ? 0.03 : 0.07);
  fg.d3Force("issueCluster", makeIssueClusterForce(hasIssueSelection));
  fg.d3Force("folderCluster", makeFolderClusterForce(!hasIssueSelection));
  fg.d3ReheatSimulation?.();
}
