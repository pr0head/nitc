// Many small marks of one kind on the map as one layer: the arrows of the links, the numbers of the
// steps. They look and move as markers of Leaflet do, but a plan has a thousand of them, and as many
// markers, each with its listeners, would hold the page for a second.
import L from 'leaflet';

const Pins = L.Layer.extend({
  // list: [{at: [lat, lng], cls, html}]; onClick(i): of the one pressed
  initialize(list, { pane, onClick } = {}) {
    L.setOptions(this, { pane });
    this._list = list.map((p) => ({ ...p, at: L.latLng(p.at) }));
    this._onClick = onClick;
  },
  getEvents() {
    return { zoom: this._place, viewreset: this._place, rotate: this._place, ...(this._animated && { zoomanim: this._animate }) };
  },
  beforeAdd(map) { this._animated = map.options.zoomAnimation && map.options.markerZoomAnimation; },
  onAdd() {
    const cls = `leaflet-marker-icon${this._animated ? ' leaflet-zoom-animated' : ''}${this._onClick ? ' leaflet-interactive' : ''}`;
    const el = this._el = L.DomUtil.create('div', 'map-pins');
    el.innerHTML = this._list.map((p) => `<div class="${p.cls} ${cls}">${p.html}</div>`).join('');
    this._place();
    if (this._onClick) {
      // a press on one is no press on the map, nor is the end of a drag a press
      L.DomEvent.on(el, 'dblclick contextmenu', L.DomEvent.stop);
      L.DomEvent.on(el, 'click', (e) => {
        L.DomEvent.stop(e);
        const pin = e.target.closest('.leaflet-marker-icon');
        if (pin && !this._map.dragging?.moved()) this._onClick([...el.children].indexOf(pin));
      });
    }
    this.getPane().append(el);
  },
  onRemove() { this._el.remove(); this._el = null; },
  _place() { this._put((p) => this._map.latLngToLayerPoint(p.at)); },
  _animate(e) { this._put((p) => this._map._latLngToNewLayerPoint(p.at, e.zoom, e.center)); },
  _put(where) {
    const { children } = this._el, turned = this._map._rotate;
    this._list.forEach((p, i) => {
      const at = where(p).round(), { x, y } = turned ? this._map.rotatedPointToMapPanePoint(at) : at, { style } = children[i];
      style.transform = `translate(${x}px,${y}px)`;
      style.zIndex = Math.round(y);
    });
  },
});
export const mapPins = (list, options) => new Pins(list, options);
