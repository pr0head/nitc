// The steps a plan of a type is made by, over the map: the anchor or the two of a base, then
// the zone round the portals. The strip asks, a press on the map answers. The same steps change
// a portal or a contour of a plan there is («Изменить», «Обвести заново»). Which step it is
// is the screen's (plan-state.js), what has been answered is here: a step back finds it whole.
// Nothing is stored before all of it is said.
import { distanceM } from '../map/geo.js';
import { coordKey, latLng } from '../game/link-rules.js';
import { createContour } from './area-contour.js';
import { emptyRecipe, LIMITS, zonesOf } from './plan-recipe.js';
import { nextIssue, RING_MIN, ringIssue } from './ring.js';

// the steps of a type; the zone is the last
export const STEPS = { star: ['base0', 'zone'], nest: ['base0', 'base1', 'zone'], max: ['zone'] };
export const stepsOf = ({ type, change }) => (change ? [change.what === 'zone' ? 'zone' : 'base' + change.k] : STEPS[type]);
const FAR_OUT = 'Приблизьте карту, чтобы увидеть порталы';
const km = (m) => (m / 1000 < 10 ? (m / 1000).toFixed(1).replace('.', ',') : String(Math.round(m / 1000)));

// ov, pane: where it draws; portalAt(latlng) → {p} or {err}; seesPortals(): the map shows them at this zoom;
// enemy(portal): held by the other faction; reach(portal): as far as it can throw, metres; tooBig(type): the text; flash(text, {err}), null: hush; go(event): of the
// screen; done(recipe, change): all is said; hint(): the strip says something else now
export function createSteps({ map, ov, pane, portalAt, seesPortals, enemy, reach, tooBig, flash, go, done, hint }) {
  let make = null, draft = null; // draft: {recipe, points, raze: the parameter as it was, held: the portals picked that the other faction has}
  const contour = createContour({ map, ov, pane, flash, close, tapped: (latlng) => addPoint(latlng) });
  const step = () => make && stepsOf(make)[make.path.at(-1)];
  const next = () => go({ type: 'step', step: make.path.at(-1) + 1 });

  function show() {
    const { recipe, points } = draft, zone = step() === 'zone', { change } = make;
    // of a contour being drawn anew the one of before is not shown
    const zones = zonesOf(recipe).filter((_, k) => !(change?.what === 'zone' && change.k === k));
    contour.show({ zones: change ? zones : [], base: recipe.base.filter(Boolean), points: zone ? points : null });
    hint();
  }

  // ---- a portal ----
  function pickPortal(k, latlng) {
    if (!seesPortals()) return; // the strip says what to do
    const got = portalAt(latlng), { recipe } = draft, star = recipe.type === 'star', p = got?.p;
    if (!p) { flash(got?.err || 'Нажмите ближе к порталу'); return; }
    const other = star ? null : recipe.base[1 - k];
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
    if (make.change) finish(); else next();
    if (told && make) flash(told, { err: false });
  }
  // the anchors are these: links are to be taken down if one of them has to be. → whether they are
  function picked(base) {
    const capture = draft.raze || base.some((p) => p && draft.held.has(coordKey(p)));
    draft.recipe = { ...draft.recipe, base, capture };
    return capture;
  }
  // the app is to find it once the zone is known
  function letPick(k) {
    picked(make.change ? draft.recipe.base.filter((_, i) => i !== k) : draft.recipe.base.slice(0, k));
    if (make.change) finish(); else go({ type: 'step', step: stepsOf(make).length - 1 });
  }

  // ---- the zone ----
  const LIMIT = () => LIMITS[draft.recipe.type].km;
  const said = { many: () => 'Точек не больше 40', points: () => 'Отметьте хотя бы три точки', cross: () => 'Контур не должен пересекать сам себя', size: () => tooBig(draft.recipe.type) };
  function addPoint({ lat, lng }) {
    const p = { lat, lng }, issue = nextIssue(draft.points, p, LIMIT());
    if (issue) { flash(said[issue]()); return; }
    flash(null);
    draft.points = [...draft.points, p];
    show();
  }
  function close() {
    const issue = ringIssue(draft.points, LIMIT());
    if (issue) { flash(said[issue]()); return; }
    const { recipe, points } = draft, zones = zonesOf(recipe);
    zones[make.change ? make.change.k : 0] = points;
    draft.recipe = { ...recipe, ring: zones[0], rings: zones.slice(1) };
    finish();
  }
  function finish() { const { recipe } = draft, { change } = make; done(recipe, change); }

  return {
    // the state of the screen; of(): the parameters a change is of
    at(now, of) {
      const begins = now && (!make || now.id !== make.id);
      if (make && now?.path.at(-1) !== make.path.at(-1)) flash(null); // of the step before
      make = now;
      if (!now) { draft = null; contour.hide(); return; }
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
      const n = draft.points.length, { type } = draft.recipe;
      if (s === 'zone') {
        const undo = n > 0 && { label: 'Убрать точку', onClick: () => { draft.points = draft.points.slice(0, -1); show(); } };
        return { title: `${type === 'nest' ? 'Зона вершин' : 'Зона плана'}. Точек: ${n}`, still: true,
          text: n < RING_MIN ? 'Обведите порталы: нажимайте на карту по кругу' : 'Чтобы закончить, нажмите первую точку или «Готово»',
          buttons: [n >= RING_MIN && { label: 'Готово', onClick: close, primary: true }, undo, cancel] };
      }
      const k = +s.at(-1), star = type === 'star', far = !seesPortals();
      const ask = star ? 'Нажмите портал, к которому сойдутся линки' : make.change ? 'Нажмите портал или доверьте выбор приложению' : k ? 'Нажмите второй опорник или доверьте выбор приложению' : 'Нажмите первый опорник';
      return { title: star ? 'Опора звезды' : `Основание, ${k + 1} из 2`, text: far ? FAR_OUT : ask,
        buttons: [!star && { label: k || make.change ? 'Подобрать' : 'Подобрать оба', onClick: () => letPick(k) }, cancel] };
    },
  };
}
