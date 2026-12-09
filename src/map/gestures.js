// Two-finger gestures under leaflet-rotate, kept as smooth as a plain pinch.
//
// Its pinch handler settles the zoom to a whole level on every finger move
// (_animateZoomNoDelay): the map steps between levels instead of scaling, and
// each step re-projects and re-rasters every canvas, which stalls the gesture.
// Mid-gesture we let only its fractional _move through (the canvases follow it
// as a CSS transform, as in Leaflet's own pinch) and the zoom settles once,
// when the fingers lift. A turn mid-gesture still redraws the canvases (the
// turned view uncovers their corners), but only a real turn, and at most
// every GAP ms.
import L from 'leaflet';

const TURN = 4;  // degrees turned since the last draw before a mid-gesture redraw
const GAP = 250; // ms between mid-gesture redraws of one layer

export const pinching = (map) => map?.touchGestures?._gesture === 'pinch';

const turned = (a, b) => Math.abs((((a - b) % 360) + 540) % 360 - 180);

// layer: a canvas/renderer with _drawnBearing; run: its full redraw
export function redrawOnTurn(layer, run) {
  const map = layer._map;
  if (layer._turnTimer || turned(map.getBearing(), layer._drawnBearing ?? 0) < TURN) return;
  const wait = Math.max(0, (layer._turnAt || 0) + GAP - performance.now());
  layer._turnTimer = setTimeout(() => {
    layer._turnTimer = 0;
    // a gesture that has ended settles (zoomend/moveend) and redraws by itself
    if (!layer._map || !pinching(layer._map)) return;
    layer._turnAt = performance.now();
    run();
  }, wait);
}

const map = L.Map.prototype;
const animateNoDelay = map._animateZoomNoDelay;
map._animateZoomNoDelay = function (...args) {
  if (pinching(this)) return; // _move has already applied the fractional zoom
  return animateNoDelay.apply(this, args);
};

const renderer = L.Renderer.prototype;
const update = renderer._update, onRotate = renderer._onRotate;
renderer._update = function (...args) {
  const r = update.apply(this, args);
  this._drawnBearing = this._map?.getBearing?.() ?? 0;
  return r;
};
// The pinch moves the pixel origin on every finger move, and leaflet-rotate
// redraws the renderer whenever a turn sees a new origin.
renderer._onRotate = function (...args) {
  if (!pinching(this._map)) return onRotate.apply(this, args);
  redrawOnTurn(this, () => {
    this._rotateOrigin = this._map.getPixelOrigin();
    this._onZoomEnd();
    this._updateAfterRotate();
  });
};
