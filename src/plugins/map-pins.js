// Many small marks of one kind on the map as one layer: the arrows of the links, the numbers of the
// steps. They look and move as markers of Leaflet do, but a plan has a thousand of them, and as many
// markers, each with its listeners, would hold the page for a second. For the same reason a mark that is as
// it was stays, and many new ones come in portions, a frame between them.
import L from 'leaflet';

const PORTION = 150;

const Pins = L.Layer.extend({
  // onClick(id): of the one pressed, that has the class `pressed` till the next set()
  initialize({ pane, onClick } = {}) {
    L.setOptions(this, { pane });
    this._pins = new Map(); // id → {id, at, cls, html, el}
    this._onClick = onClick;
  },
  // list: [{id, at: [lat, lng], cls, html}], ids are not met twice
  set(list) {
    const was = this._pins, next = this._pins = new Map();
    for (const { id, at, cls, html } of list) {
      const old = was.get(id), pin = { id, at: L.latLng(at), cls, html, el: old?.el, put: old?.put };
      was.delete(id);
      next.set(id, pin);
      if (!pin.el) continue;
      pin.el.classList.remove('pressed');
      if (old.cls !== cls) { pin.el.classList.remove(...old.cls.split(' ')); pin.el.classList.add(...cls.split(' ')); }
      if (old.html !== html) pin.el.innerHTML = html;
    }
    for (const { el } of was.values()) el?.remove();
    if (!this._map) return this;
    this._place();
    const fresh = this._fresh();
    if (fresh.length <= PORTION) this._make(fresh); else this._later();
    return this;
  },
  getEvents() {
    return { zoom: this._place, viewreset: this._place, rotate: this._place, zoomend: this._later, ...(this._animated && { zoomanim: this._animate }) };
  },
  beforeAdd(map) { this._animated = map.options.zoomAnimation && map.options.markerZoomAnimation; },
  onAdd() {
    const el = this._el = L.DomUtil.create('div', 'map-pins');
    if (this._onClick) {
      // a press on one is no press on the map, nor is the end of a drag a press
      L.DomEvent.on(el, 'dblclick contextmenu', L.DomEvent.stop);
      L.DomEvent.on(el, 'click', (e) => {
        L.DomEvent.stop(e);
        const at = e.target.closest('.leaflet-marker-icon'), pin = at && this._nearest(e, at);
        if (pin && !this._map.dragging?.moved()) { pin.el.classList.add('pressed'); this._onClick(pin.id); }
      });
    }
    this.getPane().append(el);
    this.set([...this._pins.values()]);
  },
  onRemove() {
    cancelAnimationFrame(this._frame); this._frame = 0;
    this._el.remove(); this._el = null;
    for (const pin of this._pins.values()) pin.el = pin.put = null;
  },
  // of marks that lie over one another the one whose middle is the nearest to the press
  _nearest(e, at) {
    let best = null, least = Infinity;
    for (const pin of this._pins.values()) {
      if (!pin.el) continue;
      const r = pin.el.getBoundingClientRect(), d = Math.hypot(r.left + r.width / 2 - e.clientX, r.top + r.height / 2 - e.clientY);
      if (e.clientX || e.clientY ? d < least : pin.el === at) { least = d; best = pin; }
    }
    return best;
  },
  _fresh() { return [...this._pins.values()].filter((p) => !p.el); },
  // the next portion, once the map stands still: a zoom draws them all anew
  _later() {
    if (this._frame || !this._map) return;
    this._frame = requestAnimationFrame(() => {
      this._frame = 0;
      if (this._map._animatingZoom) return; // zoomend
      const fresh = this._fresh();
      this._make(fresh.slice(0, PORTION));
      if (fresh.length > PORTION) this._later();
    });
  },
  _make(pins) {
    if (!pins.length) return;
    const cls = `leaflet-marker-icon${this._animated ? ' leaflet-zoom-animated' : ''}${this._onClick ? ' leaflet-interactive' : ''}`;
    const made = document.createElement('template');
    made.innerHTML = pins.map((p) => `<div class="${p.cls} ${cls}">${p.html}</div>`).join('');
    [...made.content.children].forEach((el, i) => { pins[i].el = el; });
    this._place();
    this._el.append(made.content);
  },
  _place() { this._put((p) => this._map.latLngToLayerPoint(p.at)); },
  _animate(e) { this._put((p) => this._map._latLngToNewLayerPoint(p.at, e.zoom, e.center)); },
  _put(where) {
    const turned = this._map._rotate;
    for (const pin of this._pins.values()) {
      if (!pin.el) continue;
      const at = where(pin).round(), { x, y } = turned ? this._map.rotatedPointToMapPanePoint(at) : at, put = `translate(${x}px,${y}px)`;
      if (put === pin.put) continue;
      pin.put = pin.el.style.transform = put;
      pin.el.style.zIndex = Math.round(y);
    }
  },
});
export const mapPins = (options) => new Pins(options);
