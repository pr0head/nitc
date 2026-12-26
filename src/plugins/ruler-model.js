import { distanceM, geodesicPath, fmtLength, destination } from '../map/geo.js';

// The selected points are independent of map zoom, portal snapping and plans.
export function nextRulerPoints(points, point) {
  return points.length === 1 ? [points[0], point] : [point];
}

export function rulerGeometry(points, centerLng) {
  if (!points.length) return { path: [], distance: null, label: '' };
  const distance = points.length === 2 ? distanceM(points[0], points[1]) : null;
  // Antipodal points have no unique shortest arc. Choose one deterministically
  // rather than dividing by sin(pi) in geodesic interpolation.
  const antipodal = distance !== null && distanceM([0, 0], [0, 180]) - distance < 1;
  const path = geodesicPath(antipodal
    ? [points[0], destination(points[0], 90, distance / 2), points[1]] : points);
  // Keep the entire measurement in the same world copy when the map wraps.
  const anchor = (path[0][1] + path.at(-1)[1]) / 2;
  const offset = 360 * Math.round((centerLng - anchor) / 360);
  return {
    path: path.map(([lat, lng]) => [lat, lng + offset]),
    distance,
    label: distance === null ? '' : fmtLength(distance),
  };
}
