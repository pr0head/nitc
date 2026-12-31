// The steps a plan of a type is made by, over the map: the anchor, then the zone round the portals; where the
// app may find the anchors the zone comes first, for it to be known whether it can. The strip asks, a press on the map answers. The same steps change
// a portal of a plan there is or add a zone to it («Изменить», «Добавить зону»). Which step it is
// is the screen's (plan-state.js), what has been answered is here: a step back finds it whole.
// Nothing is stored before all of it is said.
import { distanceM } from '../map/geo.js';
import { coordKey, latLng } from '../game/link-rules.js';
import { createContour } from './area-contour.js';
import { emptyRecipe, LIMITS, zoneNames, zonesOf } from './plan-recipe.js';
import { KINDS } from './plan-types.js';
import { inRing, nextIssue, RING_MIN, ringIssue } from './ring.js';

export function stepsOf({ type, change }) {
  if (change) return [change.what === 'zone' ? 'zone' : 'base' + change.k];
  const { anchors, zones } = KINDS[type], bases = Array.from({ length: anchors }, (_, k) => 'base' + k);
  return zones.first ? ['zone', ...bases] : [...bases, 'zone'];
}
const FAR_OUT = 'Приблизьте карту, чтобы увидеть порталы';
const km = (m) => (m / 1000 < 10 ? (m / 1000).toFixed(1).replace('.', ',') : String(Math.round(m / 1000)));

// ov, pane: where it draws; portalAt(latlng) → {p} or {err}; seesPortals(): the map shows them at this zoom;
// enemy(portal): held by the other faction; reach(portal): as far as it can throw, metres; tooBig(type): the text; count(recipe): how many portals its
// zone has, null: the map on screen doesn't tell, then look(recipe, signal) → the same of a load; flash(text, {err}), null: hush; go(event): of the screen; done(recipe, change): all is said; hint(): the strip says something else now
export function createSteps({ map, ov, pane, portalAt, seesPortals, enemy, reach, tooBig, count, look, flash, go, done, hint }) {
  let make = null, draft = null; // draft: {recipe, points, raze: the parameter as it was, held: the portals picked that the other faction has, has: {ring, n}: how many portals the zone has}
  const contour = createContour({ map, ov, pane, flash, close, tapped: (latlng) => addPoint(latlng) });
  const step = () => make && stepsOf(make)[make.path.at(-1)];
  function next() {
    const to = make.path.at(-1) + 1;
    if (to < stepsOf(make).length) go({ type: 'step', step: to }); else finish();
  }

  function show() {
    const { recipe, points } = draft, zone = step() === 'zone', { change } = make;
    contour.show({ ...(change || !zone ? { zones: zonesOf(recipe), names: zoneNames(recipe) } : { zones: [] }), base: recipe.base.filter(Boolean), points: zone ? points : null });
    if (!zone && !change && KINDS[recipe.type].picks) counted();
    hint();
  }
  // How many portals the zone has, asked once: both anchors are not looked for among too many. Not known: nothing is said of it
  let asking = null;
  const hush = () => { asking?.abort(); asking = null; };
  async function counted() {
    const { recipe } = draft, { ring } = recipe;
    if (draft.has?.ring === ring) return;
    hush();
    const has = draft.has = { ring, n: count(recipe) };
    if (has.n != null) return;
    const { signal } = asking = new AbortController(), n = await look(recipe, signal).catch(() => null);
    if (signal.aborted || draft?.has !== has) return;
    has.n = n;
    hint();
  }

  // ---- a portal ----
  function pickPortal(k, latlng) {
    if (!seesPortals()) return; // the strip says what to do
    const got = portalAt(latlng), { recipe } = draft, p = got?.p;
    if (!p) { flash(got?.err || 'Нажмите ближе к порталу'); return; }
    const other = KINDS[recipe.type].anchors === 2 ? recipe.base[1 - k] : null;
    if (other && coordKey(other) === coordKey(p)) { flash(`Это уже ${k ? 'первый' : 'второй'} опорник. Выберите другой портал`); return; }
    if (other) {
      const far = distanceM(latLng(other), latLng(p)), most = Math.max(reach(other), reach(p));
      if (far > most) { flash(`Опорники слишком далеко друг от друга: ${km(far)} км, порталы достают до ${km(most)}`); return; }
    }
    let told = null;
    const base = [...recipe.base];
    base[k] = { lat: p.lat, lng: p.lng, id: p.id, name: p.name };
    if (enemy(p)) draft.held.add(coordKey(p));
    flash(null); // why the press before did nothing is over
    if (picked(base) && !recipe.capture) told = 'Портал держит противник, поэтому включено «Планировать снос»';
    const { change } = make;
    if (change) finish(); else next();
    if (told && !change) flash(told, { err: false });
  }
  // the anchors are these: links are to be taken down if one of them has to be. → whether they are
  function picked(base) {
    const capture = draft.raze || base.some((p) => p && draft.held.has(coordKey(p)));
    const on = base.filter(Boolean).map(coordKey);
    draft.recipe = { ...draft.recipe, base, capture, out: (draft.recipe.out ?? []).filter((p) => !on.includes(coordKey(p))) };
    return capture;
  }
  // the app is to find it, and the second one if it is the first
  function letPick(k) {
    picked(make.change ? draft.recipe.base.filter((_, i) => i !== k) : draft.recipe.base.slice(0, k));
    finish();
  }

  // ---- the zone ----
  const LIMIT = () => LIMITS[draft.recipe.type].km;
  const said = { many: () => 'Точек не больше 40', points: () => 'Отметьте хотя бы три точки', cross: () => 'Контур не должен пересекать сам себя', holds: () => 'Опора должна быть внутри зоны', size: () => tooBig(draft.recipe.type) };
  function addPoint({ lat, lng }) {
    const p = { lat, lng }, issue = nextIssue(draft.points, p, LIMIT());
    if (issue) { flash(said[issue]()); return; }
    flash(null);
    draft.points = [...draft.points, p];
    show();
  }
  function close() {
    const { recipe, points } = draft, issue = ringIssue(points, LIMIT()) ?? (KINDS[recipe.type].zones.holds && !recipe.base.every(inRing(points)) ? 'holds' : null);
    if (issue) { flash(said[issue]()); return; }
    const zones = zonesOf(recipe);
    zones[make.change ? make.change.k : 0] = points;
    draft.recipe = { ...recipe, ring: zones[0], rings: zones.slice(1) };
    if (make.change) finish(); else next();
  }
  function finish() { hush(); const { recipe } = draft, { change } = make; done(recipe, change); }

  return {
    // the state of the screen; of(): the parameters a change is of
    at(now, of) {
      const begins = now && (!make || now.id !== make.id);
      if (make && now?.path.at(-1) !== make.path.at(-1)) flash(null); // of the step before
      make = now;
      if (!now) { hush(); draft = null; contour.hide(); return; }
      if (begins) {
        const recipe = now.change ? of() : emptyRecipe(now.type);
        draft = { recipe, points: [], raze: recipe.capture, held: new Set() };
      }
      show();
    },
    tap(latlng) {
      const s = step();
      if (s === 'zone') addPoint(latlng); else if (s) pickPortal(+s.at(-1), latlng);
    },
    close,
    // for the strip
    say() {
      const s = step(), cancel = { label: 'Отмена', onClick: () => go({ type: 'cancel' }) };
      if (!s) return null;
      const { type } = draft.recipe;
      if (s === 'zone') {
        const n = draft.points.length;
        const undo = n > 0 && { label: 'Убрать точку', onClick: () => { draft.points = draft.points.slice(0, -1); show(); } };
        return { title: `${KINDS[type].zones.step}. Точек: ${n}`, still: true,
          text: n < RING_MIN ? `Обведите порталы${KINDS[type].zones.holds ? ' вместе с опорой' : ''}: нажимайте на карту по кругу` : 'Чтобы закончить, нажмите первую точку или «Готово»',
          buttons: [n >= RING_MIN && { label: 'Готово', onClick: close, primary: true }, undo, cancel] };
      }
      const k = +s.at(-1), { anchor } = KINDS[type], far = !seesPortals(), change = !!make.change;
      // of the second one, or one changed, nothing is said: it is found among as many as there can be
      const { picks } = KINDS[type], n = k || change ? null : draft.has?.n ?? null, off = n > picks, has = n == null ? '' : anchor.zone(n, picks);
      const text = has + (far ? FAR_OUT + (picks && !off ? ', или доверьте выбор приложению' : '') : anchor.ask(k, change, off));
      return { title: anchor.step(k), text,
        buttons: [anchor.let && { label: anchor.let(k, change), off, onClick: () => (off ? flash(anchor.many(picks)) : letPick(k)) }, cancel] };
    },
  };
}
