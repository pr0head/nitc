// «Выбрать»: the links and the portals of the plan under the hand. A tap picks a
// link, one more adds the next, a tap again lets it go; a portal is picked alone. The
// strip says what can be done with the picked. A fill takes no taps, it is not a link.
//
// Every portal of the plan has a handle: dragged, it carries all its links, and
// dropped on another portal of the plan it joins them. Let go near where it stood it
// changes nothing, though its portal may not be on the map now.
//
// «Добавить поле» covers the fields with a vertex at the picked portal by one more,
// over the same base; of several bases the player taps one. Over a picked link
// without a field it puts the first. The new vertex is picked then, for the next layer.
// «Матрёшка» works out the deepest stack over a link (draw-nest.js).
import L from 'leaflet';
import { bus } from '../state/bus.js';
import { distanceM, geodesicPath } from '../map/geo.js';
import { coordKey, fieldBank, fieldSize, latLng, linkKey } from '../game/link-rules.js';
import { addShapes, apexes, arcsOf, basesOf, hasField, hit, linksOf, movePortal, openBases, pickField, removeLinks } from './draw-links.js';
import { drawingInk } from './draw-color.js';
import { fmtLen } from './draw-linkplan.js';
import { createNestBox, nestChains } from './draw-nest.js';
import { LOOSE } from './draw-snap.js';
import { nLinks } from './draw-strip.js';

const CLICK_PX = 6;  // a mouse that moved less has clicked
const FIELD_PX = 60; // how far out a field's vertex waits for its portal
const ADD = 'Добавить поле'; // the first of the buttons, so that it stays under the finger
const NO_FIELD = 'Нет портала, с которым поле не пересечёт другие линки';

// ov, marks, loose, shapes(): as in draw-pen.js; touch(): a finger, not a mouse;
// edit(message, shapes, moved): a new version of the plan (draw-tools.js), moved: {from, to, free};
// carry(key, to): the plan as it is dragged, no `to`: as it was; repaint(): the
// colours, for the picked links; undo(): the last edit back
export function createSelect({ map, ov, marks, dock, strip, snap, names, loose, touch, shapes, edit, carry, repaint, undo, flash, changed }) {
  const layer = L.layerGroup(), handles = L.layerGroup();
  let on = false, picked = new Set(), portal = null, side = null; // side: where the link was tapped
  let over = null, drag = null, links = new Map();
  let asked = null; // the bases to tap one of, for the next field of the picked portal
  const handleSize = () => (touch() ? 44 : 20);
  const px = (p) => map.latLngToContainerPoint([p.lat, p.lng]);
  const back = { label: 'Отменить', onClick: undo };
  const hush = () => dock.say('flash', null); // why the tap before did nothing is over

  // ---- what is under the hand ----
  let seen = null; // the plan in screen pixels, until the map moves
  const forget = () => { seen = null; };
  map.on('move zoom zoomend rotate resize', forget);
  function geometry() {
    if (seen) return seen;
    const portals = new Map(), out = [];
    for (const { id, a, b } of links.values()) {
      const ka = coordKey(a), kb = coordKey(b);
      for (const [k, p] of [[ka, a], [kb, b]]) if (!portals.has(k)) { const { x, y } = px(p); portals.set(k, { key: k, x, y }); }
      out.push({ id, ka, kb, path: geodesicPath([latLng(a), latLng(b)]).map((p) => { const { x, y } = map.latLngToContainerPoint(p); return [x, y]; }) });
    }
    return (seen = { portals: [...portals.values()], links: out });
  }
  function under(latlng) {
    let { portals, links: lines } = geometry();
    if (asked) {
      lines = lines.filter(({ id }) => asked.has(id));
      portals = portals.filter(({ key }) => lines.some(({ ka, kb }) => key === ka || key === kb));
    }
    const got = hit(map.latLngToContainerPoint(latlng), { portals, links: lines }, touch() ? { portal: 22, link: 14 } : { portal: 10, link: 8 });
    return asked && got?.portal ? null : got; // where two bases meet neither is meant
  }

  function tap(latlng) {
    const got = under(latlng);
    if (asked) {
      if (got) addField(asked.get(got.link), where(portal)); else flash('Нажмите один из подсвеченных линков');
      return;
    }
    if (got?.link) {
      portal = null; side = { lat: latlng.lat, lng: latlng.lng };
      if (!picked.delete(got.link)) picked.add(got.link);
    } else {
      picked.clear();
      portal = got && got.portal !== portal ? got.portal : null;
    }
    nest.close(); draw(); changed();
  }
  let frame = 0, at = null;
  function hover(latlng) {
    if (!on || drag) return;
    at = latlng;
    if (!frame) frame = requestAnimationFrame(() => {
      frame = 0;
      const got = on && !drag && at ? under(at) : null, was = JSON.stringify(over);
      if (JSON.stringify(got) === was) return;
      over = got;
      map.getContainer().style.cursor = got ? 'pointer' : '';
      draw(); changed();
    });
  }

  // ---- on the map ----
  const of = (key) => [...links.values()].filter((e) => coordKey(e.a) === key || coordKey(e.b) === key);
  const where = (key) => { const e = of(key)[0]; return e && (coordKey(e.a) === key ? e.a : e.b); };
  // a light halo under the link's own colour
  function halo(e, strong, ends = [e.a, e.b]) {
    const path = geodesicPath(ends.map(latLng)), { color, opacity } = drawingInk(e.color);
    L.polyline(path, { color: '#fff', weight: strong ? 9 : 7, opacity: strong ? 0.6 : 0.3, interactive: false, ...ov }).addTo(layer);
    L.polyline(path, { color, opacity, weight: 3, interactive: false, ...ov }).addTo(layer);
  }
  function draw() {
    layer.clearLayers();
    if (!on) return;
    if (drag) {
      for (const e of of(drag.key)) halo(e, true, [e.a, e.b].map((p) => (coordKey(p) === drag.key ? drag.at : p)));
      return;
    }
    if (asked) for (const id of asked.keys()) halo(links.get(id), true);
    const near = !asked && (portal || over?.portal);
    if (near) for (const e of of(near)) halo(e, near === portal);
    if (over?.link && !picked.has(over.link) && links.has(over.link)) halo(links.get(over.link), false);
    for (const id of picked) halo(links.get(id), true);
    const p = portal && where(portal);
    if (p) L.circleMarker(latLng(p), { radius: 13, color: '#fff', weight: 3, fill: false, interactive: false, ...ov }).addTo(layer);
  }
  function drawHandles() {
    handles.clearLayers();
    const size = handleSize(), ends = new Map();
    for (const { a, b } of links.values()) for (const p of [a, b]) ends.set(coordKey(p), p);
    for (const [key, p] of ends) {
      const m = L.marker(latLng(p), { draggable: true, keyboard: false, pane: marks, icon: L.divIcon({ className: 'draw-handle', iconSize: [size, size] }) });
      m.on('click', (ev) => tapped(map.mouseEventToLatLng(ev.originalEvent)));
      m.on('add', () => m.getElement().addEventListener('contextmenu', (e) => e.preventDefault())); // no menu on a long press
      m.on('dragstart', () => { drag = { key, from: { lat: p.lat, lng: p.lng }, at: p, marker: m }; over = asked = null; nest.close(); draw(); changed(); });
      m.on('drag', () => {
        if (drag?.marker !== m) return;
        const { lat, lng } = m.getLatLng();
        drag.at = { lat, lng };
        carry(key, drag.at); draw();
      });
      m.on('dragend', () => { if (drag?.marker === m) drop(); });
      m.addTo(handles);
    }
  }
  let tapped = tap; // through the filter of the doubled taps, see use()

  function drop() {
    const { key, from, at } = drag;
    drag = null;
    const click = !touch() && px(at).distanceTo(px(from)) <= CLICK_PX;
    const r = click ? { same: true } : snap.drop(at, handleSize() / 2, from, geometry().portals.map(({ key: k }) => where(k)));
    if (r.same) { carry(null); if (click) tapped(L.latLng(from)); return; }
    const to = r.p ? { lat: r.p.lat, lng: r.p.lng } : at;
    if (portal === key) portal = coordKey(to);
    const a = names.at(from)?.name, b = !r.free && names.at(to)?.name;
    edit('Вершина возвращена на место', movePortal(shapes(), key, to), { from, to, free: r.free });
    flash(`Вершина перенесена${a && b ? `: ${a} → ${b}` : ''}${r.free ? `. ${r.msg}` : ''}`, { err: false, button: back });
  }

  // ---- what can be done ----
  function remove(ids) {
    const n = ids.size;
    edit('Удалённое возвращено', removeLinks(shapes(), ids));
    flash(`Удалено: ${nLinks(n)}`, { err: false, button: back });
  }
  // over the link a–b; top: a vertex of the fields to cover
  function addField({ a, b, color }, top) {
    // with the portals not all known the vertex waits out past the field it
    // covers, or aside of the link; only a portal right there is taken
    const expect = (cover) => {
      const pa = px(a), pb = px(b), mid = pa.add(pb).divideBy(2), top = cover ? px(cover) : mid;
      const dir = cover ? top.subtract(mid) : L.point(pa.y - pb.y, pb.x - pa.x), len = Math.hypot(dir.x, dir.y) || 1;
      const spot = top.add(dir.multiplyBy(FIELD_PX / len)), { lat, lng } = map.containerPointToLatLng(spot);
      return { at: { lat, lng }, near: (p) => px(p).distanceTo(spot) <= handleSize() / 2 };
    };
    const got = pickField(shapes(), a, b, snap.targets().map((t) => t.p), { top, expect: snap.full() ? null : expect }), p = got.p || got.at;
    if (!p) { flash(NO_FIELD); return; }
    if (!got.p) loose.add(coordKey(p));
    picked.clear(); portal = coordKey(p);
    hush();
    edit('Добавление поля отменено', addShapes(shapes(), [{ type: 'polygon', color, latLngs: [a, b, p].map(({ lat, lng }) => ({ lat, lng })) }]));
    if (!got.p) flash(LOOSE, { err: false });
  }
  // the next field of the picked portal; pressed again while a base is asked for, it is off
  function nextField() {
    if (asked) { stopAsking(); return; }
    const top = where(portal), open = openBases(shapes(), top);
    if (!open.length) flash(NO_FIELD);
    else if (basesOf(shapes(), top).length === 1) addField(links.get(open[0].id), top);
    else { asked = new Map(open.map(({ id }) => [id, links.get(id)])); over = null; draw(); changed(); }
  }
  function stopAsking() { asked = over = null; hush(); map.getContainer().style.cursor = ''; draw(); changed(); }

  // the triangles standing on the link, the farthest vertex of the tapped side first
  function tops({ id, a, b }) {
    const at = side ? fieldBank(a, b, side) : 0;
    return shapes().filter((s) => s.type === 'polygon' && s.latLngs.length === 3).flatMap((s) => {
      const C = s.latLngs.find((v) => ![a, b].some((p) => coordKey(p) === coordKey(v)));
      return C && s.latLngs.some((v, i) => linkKey(v, s.latLngs[(i + 1) % 3]) === id) ? [{ s, C, near: fieldBank(a, b, C) === at, size: fieldSize([a, b, C]) }] : [];
    }).sort((x, y) => y.near - x.near || y.size - x.size);
  }
  const nest = createNestBox({
    map, pane: ov.pane, container: dock.strip, onToggle: (open) => { strip.cover(open); changed(); },
    onApply(s, C, o) {
      if (!shapes().includes(s) || (!o.add.length && !o.drop)) return;
      const added = o.add.map((p) => ({ type: 'polygon', color: s.color,
        latLngs: s.latLngs.map((v) => (coordKey(v) === coordKey(C) ? { lat: p.lat, lng: p.lng } : { lat: v.lat, lng: v.lng })) }));
      edit('Матрёшка отменена', addShapes(shapes(), added, { drop: o.drop && s }));
      flash(`Добавлено полей: ${o.add.length}`, { err: false, button: back });
    },
  });
  function openNest(link) {
    const [top] = tops(link);
    if (!top) return;
    if (!snap.full()) { flash('Приблизьте карту: для матрёшки нужны все порталы на экране (зум 15 и ближе)'); return; }
    const { a, b } = link, { s, C } = top;
    const chains = nestChains(a, b, C, snap.targets().map((t) => t.p), arcsOf(shapes().filter((x) => x !== s)));
    if (chains.inside.length < 2 && chains.free.length <= chains.inside.length) {
      flash('Вложить нечего: на экране нет порталов для полей над этим основанием'); return;
    }
    nest.show(s, a, b, C, chains, (p) => hasField(shapes(), [a, b, p]));
  }

  // ---- the strip ----
  const linkName = ({ a, b }) => {
    const [x, y] = [a, b].map((p) => names.at(p)?.name), len = fmtLen(distanceM(latLng(a), latLng(b)));
    return x && y ? `Линк «${x}» – «${y}», ${len}` : `Линк, ${len}`;
  };
  const portalName = (key) => { const name = names.at(where(key))?.name; return name ? `Портал «${name}»` : 'Портал плана'; };
  function say() {
    if (!links.size) return { title: 'Выбрать', text: 'В плане пока нет линков, менять нечего.' };
    if (portal) {
      const p = where(portal), id = names.at(p)?.id, own = of(portal), field = basesOf(shapes(), p).length > 0;
      const [title, text] = asked ? ['Выберите основание поля', 'Нажмите подсвеченный линк, над которым нужно поле.']
        : [`${portalName(portal)}, ${nLinks(own.length)}`, field ? 'Новое поле накроет прежние над тем же основанием.' : ''];
      return { title, text, still: true, buttons: [
        field && { label: ADD, onClick: nextField, on: asked ? true : null },
        { label: 'Удалить его линки', onClick: () => remove(new Set(own.map((e) => e.id))) },
        id && { label: 'Карточка', onClick: () => bus.emit('openPortal', { portal: { id, name: names.at(p).name, lat: p.lat, lng: p.lng } }) },
      ] };
    }
    if (picked.size) {
      const one = picked.size === 1 && links.get([...picked][0]);
      return { title: one ? linkName(one) : `Выбрано: ${nLinks(picked.size)}`, text: 'Можно выбрать ещё линки. Нажатие снимает выбор.', still: true, buttons: [
        one && !apexes(shapes(), one.a, one.b).length && { label: ADD, onClick: () => addField(one) },
        { label: 'Удалить', onClick: () => remove(new Set(picked)) },
        { label: 'Перекрасить', onClick: repaint },
        one && tops(one).length && { label: 'Матрёшка', onClick: () => openNest(one) },
      ] };
    }
    if (over?.link && links.has(over.link)) return { title: linkName(links.get(over.link)), text: 'Нажмите, чтобы выбрать. Можно выбрать несколько.' };
    if (over?.portal && where(over.portal)) return { title: portalName(over.portal), text: 'Потяните, чтобы перенести его линки на другой портал. Нажмите, чтобы увидеть действия.' };
    return { title: 'Выбрать', text: 'Нажмите линк или портал плана. Портал можно перетащить.' };
  }

  // the plan is another now: what is gone from it is not picked either
  function sync() {
    if (!on) return;
    links = linksOf(shapes()); forget();
    for (const id of picked) if (!links.has(id)) picked.delete(id);
    if (portal && !where(portal)) portal = null;
    over = asked = null;
    drawHandles(); draw();
  }

  return {
    // tapThrough: the taps on the handles go by it
    use(now, tapThrough) {
      if (drag) { drag = null; carry(null); }
      on = now; tapped = tapThrough;
      picked.clear(); portal = over = at = asked = null; nest.close();
      if (on) { layer.addTo(map); handles.addTo(map); sync(); }
      else { layer.clearLayers(); handles.clearLayers(); layer.remove(); handles.remove(); map.getContainer().style.cursor = ''; }
    },
    tap, hover, sync, say, nest,
    // Escape: the question of the base first, then what is picked
    clear() {
      if (asked) { stopAsking(); return; }
      picked.clear(); portal = null; draw(); changed();
    },
    // a free vertex has taken its portal: it stays picked
    settle(key, p) { if (portal === key) portal = coordKey(p); },
    get links() { return picked; },
    get any() { return picked.size > 0 || !!portal; },
    get dragging() { return !!drag; },
  };
}
