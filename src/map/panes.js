// Leaflet positions markers in screen coordinates; vectors and custom canvases
// use layer coordinates. Mixing both in one pane applies the bearing twice to
// marker icons or not at all to geometry.
import L from 'leaflet';

export function createMapPane(map, name, zIndex, { upright = false, interactive = false } = {}) {
  const parent = map.getPane(upright ? 'norotatePane' : 'rotatePane') || map.getPane('mapPane');
  const pane = map.getPane(name) || map.createPane(name, parent);
  pane.style.zIndex = zIndex;
  if (!interactive) pane.style.pointerEvents = 'none';
  return pane;
}

export function paddedLayerBounds(map, padding) {
  const pad = map.getSize().multiplyBy(padding);
  const max = map.getSize().add(pad);
  const corners = [[-pad.x, -pad.y], [-pad.x, max.y], [max.x, -pad.y], [max.x, max.y]];
  const bounds = L.bounds(corners.map((point) => map.containerPointToLayerPoint(point)));
  return L.bounds(bounds.min.floor(), bounds.max.ceil());
}
