// A custom canvas overlay for portal arcs/text, portal captions and field-area labels.
//
// Why a bespoke layer and not L.marker/divIcon (as IITC does): divIcon is one
// DOM node per highlighted portal, and the Text rule applies to *every* portal —
// thousands of nodes would undo the preferCanvas perf win. Here everything is
// drawn onto a single <canvas>, like the portal/link/field renderer.
//
// The transform/zoom-animation plumbing mirrors Leaflet's own L.Renderer so the
// overlay pans and zoom-animates in lockstep with the vector canvas.
import L from 'leaflet';
import { MAP } from '../config.js';
import { labelPx, screenArea, thinOut } from './label.js';
import { createMapPane, paddedLayerBounds } from './panes.js';
import { pinching, redrawOnTurn } from './gestures.js';

const PAD = 0.1; // draw a little beyond the viewport so pans need fewer redraws
// the real device pixel ratio (fractional on scaled desktops, 3 on most
// phones), re-read on every resize: browser zoom and moving the window to
// another monitor change it
const dpr = () => Math.min(3, window.devicePixelRatio || 1);
const MIN_LABEL_PX = 2500; // ~50×50 px of on-screen triangle before it gets an area label
const LABEL_OFF = 150; // px past the canvas a field label can still reach into it from
const FONT = '-apple-system, system-ui, "Segoe UI", Roboto, Arial, sans-serif';
// portal captions (name, links, MU): under the dot, regular weight, up to two
// lines this wide, then "…"
const TOUCH = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
const NAME_PX = TOUCH ? 12 : 11;
const NAME_W = 110;
const NAME_WEIGHT = 500;
const NAME_LINE = NAME_PX + 2;
// px of air kept around a caption, by zoom: a dense city at z15–16 would be a
// wall of text, so far out a caption claims more room (and fewer fit)
const nameGap = (z) => (z < 16 ? 18 : z < 17 ? 9 : 2);
const CELL = 64;      // collision grid
const NAME_ZOOM = MAP.minPortalZoom; // as the map: no portals, no captions below it
const PORTAL_R_GAP = 9; // from the dot's centre to the top of its name (dot radius 7 + 2)

// Own pane between overlayPane (400, where the portal canvas lives) and
// shadowPane (500): the portal canvas is created lazily on first data, so in a
// shared pane it would stack on top and hide the text drawn at portal centres.
const PANE = 'nitcHighlight';

const HighlightLayer = L.Layer.extend({
  options: { pane: PANE },

  initialize() {
    this._marks = []; this._labels = []; this._names = [];
    this._wrapped = new Map(); // name → lines, at NAME_PX
    this._portalOpacity = this._fieldOpacity = 1;
  },

  beforeAdd(map) {
    createMapPane(map, PANE, 450);
  },

  // marks: [{lat,lng,r,top,bot,text} | {lat,lng,r,half,outline,weight}] · labels: [{ring:[[lat,lng]×3],text,color}]
  // names: portal captions [{lat,lng,text}] in the order they claim room
  setData(marks, labels, names) {
    this._marks = marks || [];
    this._labels = labels || [];
    this._names = names || [];
    this._redraw();
  },

  setOpacity(portals, fields) {
    this._portalOpacity = portals;
    this._fieldOpacity = fields;
    this._redraw();
  },

  onAdd() {
    const c = this._canvas = L.DomUtil.create('canvas', 'nitc-hl');
    c.style.position = 'absolute';
    c.style.pointerEvents = 'none'; // never steal clicks from the portal markers
    this._ctx = c.getContext('2d');
    this.getPane().appendChild(c);
    if (this._map._zoomAnimated) L.DomUtil.addClass(c, 'leaflet-zoom-animated');
    this._update();
  },

  onRemove() {
    L.DomUtil.remove(this._canvas); this._dprWatch?.();
    cancelAnimationFrame(this._frame); this._frame = 0;
  },

  // a DPR change without a resize (another monitor) only shows up here
  _watchDpr() {
    this._dprWatch?.();
    const mq = matchMedia(`(resolution: ${this._dpr}dppx)`);
    const on = () => this._update();
    mq.addEventListener('change', on, { once: true });
    this._dprWatch = () => mq.removeEventListener('change', on);
  },

  getEvents() {
    const e = { viewreset: this._reset, zoom: this._onZoom, moveend: this._update, zoomend: this._update };
    e.rotate = this._onRotate;
    if (this._map._zoomAnimated) e.zoomanim = this._onAnimZoom;
    return e;
  },

  _onAnimZoom(ev) { this._updateTransform(ev.center, ev.zoom); },
  _onZoom() { this._updateTransform(this._map.getCenter(), this._map.getZoom()); },

  _updateTransform(center, zoom) {
    const scale = this._map.getZoomScale(zoom, this._zoom);
    const off = this._origin.multiplyBy(scale).subtract(this._map._getNewPixelOrigin(center, zoom));
    L.DomUtil.setTransform(this._canvas, off, scale);
  },

  _reset() { this._update(); },

  // the labels stay upright, so a turn redraws: once per frame (a compass drag
  // turns the map on every pointer move), and mid-pinch only on a real turn
  _onRotate() {
    if (pinching(this._map)) { redrawOnTurn(this, () => this._update()); return; }
    if (this._frame) return;
    this._frame = requestAnimationFrame(() => { this._frame = 0; if (this._map) this._update(); });
  },

  _update() {
    if (this._map._animatingZoom && this._bounds) return;
    this._bounds = paddedLayerBounds(this._map, PAD);
    this._zoom = this._map.getZoom();
    this._origin = this._map.getPixelOrigin().add(this._bounds.min);
    this._drawnBearing = this._map.getBearing?.() ?? 0;

    const s = this._bounds.getSize(), c = this._canvas;
    L.DomUtil.setPosition(c, this._bounds.min);
    const r = dpr();
    if (r !== this._dpr) { this._dpr = r; this._watchDpr(); }
    // resizing reallocates the bitmap; _redraw clears an unchanged one anyway
    const w = Math.round(r * s.x), h = Math.round(r * s.y);
    if (c.width !== w) c.width = w;
    if (c.height !== h) c.height = h;
    c.style.width = s.x + 'px'; c.style.height = s.y + 'px';
    this._redraw();
  },

  _redraw() {
    const ctx = this._ctx, b = this._bounds, c = this._canvas;
    if (!ctx || !b) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.scale(c.width / (b.max.x - b.min.x), c.height / (b.max.y - b.min.y));
    ctx.translate(-b.min.x, -b.min.y); // now we can draw in map layer-point coords
    if (this._portalOpacity > 0) {
      ctx.globalAlpha = this._portalOpacity;
      this._drawMarks(ctx, b);
      if (this._names.length && this._zoom >= NAME_ZOOM) this._drawNames(ctx, b);
    }
    if (this._fieldOpacity > 0) {
      ctx.globalAlpha = this._fieldOpacity;
      this._drawLabels(ctx, b);
    }
    ctx.globalAlpha = 1;
  },

  _drawMarks(ctx, b) {
    for (const m of this._marks) {
      const p = this._map.latLngToLayerPoint([m.lat, m.lng]);
      if (!b.contains(p)) continue; // cull off-screen
      if (m.half) { this._half(ctx, m, p); continue; }
      const r = m.r + 2.5;
      ctx.lineWidth = 2.6;
      if (m.top) { ctx.strokeStyle = m.top; ctx.beginPath(); ctx.arc(p.x, p.y, r, Math.PI, 2 * Math.PI); ctx.stroke(); }
      if (m.bot) { ctx.strokeStyle = m.bot; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI); ctx.stroke(); }
      if (m.text) this._label(ctx, m.text, p.x, p.y, '#fff', 11);
    }
  },

  // Portal captions, placed greedily in screen space: one whose box would
  // overlap one already placed is skipped (zooming in makes room for more).
  // The box is measured upright under the dot, whatever the map's bearing.
  _drawNames(ctx, b) {
    const map = this._map, size = map.getSize();
    const grid = new Map();
    const cells = (r, fn) => {
      for (let gx = Math.floor(r.x0 / CELL); gx <= Math.floor(r.x1 / CELL); gx++) {
        for (let gy = Math.floor(r.y0 / CELL); gy <= Math.floor(r.y1 / CELL); gy++) if (fn(gx + ',' + gy)) return true;
      }
      return false;
    };
    const hit = (r) => cells(r, (k) => grid.get(k)?.some((o) => r.x0 < o.x1 && r.x1 > o.x0 && r.y0 < o.y1 && r.y1 > o.y0));
    ctx.font = `${NAME_WEIGHT} ${NAME_PX}px ${FONT}`;
    const dy = PORTAL_R_GAP, gap = nameGap(this._zoom);
    for (const n of this._names) {
      const c = map.latLngToContainerPoint([n.lat, n.lng]);
      if (c.x < -NAME_W || c.y < -NAME_W || c.x > size.x + NAME_W || c.y > size.y + NAME_W) continue;
      const lines = this._wrap(ctx, n.text);
      const w = Math.max(...lines.map((l) => ctx.measureText(l).width));
      const r = {
        x0: c.x - w / 2 - gap, x1: c.x + w / 2 + gap,
        y0: c.y + dy - gap, y1: c.y + dy + lines.length * NAME_LINE + gap,
      };
      if (hit(r)) continue;
      cells(r, (k) => { (grid.get(k) || grid.set(k, []).get(k)).push(r); });
      const p = map.latLngToLayerPoint([n.lat, n.lng]);
      if (!b.contains(p)) continue;
      lines.forEach((l, i) => this._label(ctx, l, p.x, p.y, '#fff', NAME_PX, dy + NAME_LINE * (i + 0.5), NAME_WEIGHT));
    }
  },

  // up to two lines of at most NAME_W px; a longer name ends in "…"
  _wrap(ctx, text) {
    let lines = this._wrapped.get(text);
    if (lines) return lines;
    const fits = (t) => ctx.measureText(t).width <= NAME_W;
    const cut = (t) => {
      while (t.length > 1 && !fits(t + '…')) t = t.slice(0, -1);
      return t.trimEnd() + '…';
    };
    const all = [];
    let cur = '';
    for (const w of text.trim().split(/\s+/)) {
      const next = cur ? cur + ' ' + w : w;
      if (!cur || fits(next)) cur = next;
      else { all.push(cur); cur = w; }
    }
    all.push(cur);
    lines = all.length > 2 ? [all[0], all.slice(1).join(' ')] : all;
    lines = lines.map((l) => (fits(l) ? l : cut(l)));
    if (this._wrapped.size > 5000) this._wrapped.clear();
    this._wrapped.set(text, lines);
    return lines;
  },

  // a two-colour own-data marker: the lower half-disc in `half`, then the full
  // outline again so the dot keeps its border
  _half(ctx, m, p) {
    ctx.fillStyle = m.half;
    ctx.beginPath(); ctx.arc(p.x, p.y, m.r, 0, Math.PI); ctx.closePath(); ctx.fill();
    ctx.lineWidth = m.weight; ctx.strokeStyle = m.outline;
    ctx.beginPath(); ctx.arc(p.x, p.y, m.r, 0, 2 * Math.PI); ctx.stroke();
  },

  // the biggest fields on screen first; a label that would cover one of theirs
  // is left out (nested fields share a middle)
  _drawLabels(ctx, b) {
    const seen = L.bounds(b.min.subtract([LABEL_OFF, LABEL_OFF]), b.max.add([LABEL_OFF, LABEL_OFF]));
    const boxes = [];
    for (const lb of this._labels) {
      const pts = lb.ring.map((ll) => this._map.latLngToLayerPoint(ll));
      // on-screen triangle area; skip slivers / tiny fields (they nest heavily)
      const px = screenArea(pts);
      if (px < MIN_LABEL_PX) continue;
      const cx = (pts[0].x + pts[1].x + pts[2].x) / 3;
      const cy = (pts[0].y + pts[1].y + pts[2].y) / 3;
      if (!seen.contains([cx, cy])) continue;
      const size = labelPx(px);
      ctx.font = `700 ${size}px ${FONT}`;
      const { x, y } = this._map.layerPointToContainerPoint([cx, cy]); // upright, whatever the bearing
      boxes.push({ x, y, hw: ctx.measureText(lb.text).width / 2 + 2, hh: size / 2 + 2, px, size, cx, cy, lb });
    }
    boxes.sort((p, q) => q.px - p.px);
    for (const { lb, cx, cy, size } of thinOut(boxes)) this._label(ctx, lb.text, cx, cy, lb.color, size);
  },

  // bold text over a crisp dark outline (a stroke under the fill, not a
  // blurred glow) so it stays legible over any base map and its own field
  // dy: an offset down the screen (after the turn), for captions under a dot;
  // regular weight gets a thinner outline
  _label(ctx, text, x, y, color, size, dy = 0, weight = 700) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-(this._map.getBearing?.() ?? 0) * Math.PI / 180);
    if (dy) ctx.translate(0, dy);
    ctx.font = `${weight} ${size}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = weight >= 700 ? 3.5 : 3;
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.strokeText(text, 0, 0);
    ctx.fillStyle = color;
    ctx.fillText(text, 0, 0);
    ctx.restore();
  },
});

export const createHighlightLayer = () => new HighlightLayer();
