// Attribution for original additions in NITC PR #33: see repository-root NOTICE.md (GPLv3 section 7(b)).
// Cluster only external reference markers by projected screen pixel distance.
// A stable GUID key keeps the same marker instance across panning.
const GAP = 42; // greater than the 36 px cluster icon; single dots are smaller
const close = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) < GAP;
const guidOrder = (a,b) => a.guid.localeCompare(b.guid);

function group(points) {
  const count = points.length;
  const rows = points.map((p) => p.row).sort(guidOrder);
  return {
    key: (count === 1 ? 'p:' : 'g:') + rows.map((r) => r.guid).join('|'),
    rows, points,
    x: points.reduce((s,p) => s + p.x, 0) / count,
    y: points.reduce((s,p) => s + p.y, 0) / count,
  };
}

export function clusterExternalRows(rows, project) {
  const points = [...rows].sort(guidOrder).map((row) => {
    const p = project(row);
    return { row, x: p.x, y: p.y };
  }).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  const parent = points.map((_,i) => i);
  const root = (i) => {
    while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; }
    return i;
  };
  // Connected components prevent a chain of overlapping points being split
  // merely because the previous group's centroid has moved.
  for (let i=0;i<points.length;i++) for (let j=i+1;j<points.length;j++) {
    if (close(points[i], points[j])) parent[root(j)] = root(i);
  }
  const components = new Map();
  for (let i=0;i<points.length;i++) {
    const k = root(i);
    if (!components.has(k)) components.set(k, []);
    components.get(k).push(points[i]);
  }
  const groups = [...components.values()].map(group);
  // Centred cluster icons can still overlap even if the original groups don't.
  // Merge colliding icons too; there are at most 100 displayed points.
  for (let i=0;i<groups.length;i++) {
    for (let j=i+1;j<groups.length;j++) {
      if (!close(groups[i],groups[j])) continue;
      groups[i] = group([...groups[i].points,...groups[j].points]);
      groups.splice(j,1);
      i = -1; break;
    }
  }
  return groups.sort((a,b) => a.key.localeCompare(b.key));
}

// The first closer zoom at which something can actually be separated. If the
// points are coincident or the map can't go closer, show a list instead.
export function firstSplitZoom(rows, zoom, maxZoom, projectAt) {
  for (let z=Math.floor(zoom)+1;z<=Math.floor(maxZoom);z++) {
    if (clusterExternalRows(rows, (row) => projectAt(row,z)).length > 1) return z;
  }
  return null;
}
