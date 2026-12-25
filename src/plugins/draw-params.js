// «Параметры» and the steps of a new plan as «Рисунок» opens them: the panel (plan-params.js)
// and the steps (plan-create.js) come as a part of their own when first asked for, and so does
// the area editor (draw-area.js), which «Максимум полей» still has. What the plan is worked out
// by and what comes of it goes through the drawing's book (draw-book.js).
import { planPause } from '../api/budget.js';
import { me } from '../state/me.js';
import { coordKey, possibleLinkRangeM } from '../game/link-rules.js';
import { isCompleteAreaSnapshot } from './area-snapshot.js';
import { normalizeArea } from './area-session.js';
import { createParamWork } from './param-work.js';
import { calcWorker, createPlanCalc } from './plan-calc.js';
import { LIMITS, recipeReader, tooWide, zonesOf } from './plan-recipe.js';
import { inRing } from './ring.js';

const SAY_MS = 8000;
const coarse = matchMedia('(pointer: coarse)');

// book, crosses (draw-crosses.js), snap, names; ov, pane: where it draws; color(): the drawing tools';
// go(event): of the screen; undo(): of the drawing; redraw(): the drawing is another now;
// pale(on): the drawing of before; flash(text, {err}); hint(): the strip has something else to say
export function createParamsHost({ map, engine, dock, plans, book, crosses, snap, names, ov, pane, color, go, undo, redraw, pale, flash, hint }) {
  const known = () => engine.getData()?.portals ?? [];
  const recipe = recipeReader(plans.active, known);
  const calc = createPlanCalc({ load: crosses.zone, links: crosses.links, agent: () => me.agent, who: me.load, pause: planPause, worker: calcWorker, onChange: () => soon() });
  const work = createParamWork({ plan: plans.active, recipe, calc,
    facts: () => ({ ...crosses.facts(), color: color() }),
    book: {
      // the drawing is as it was until it is worked out
      change(...args) { dock.retract(); book.change(...args); crosses.update(book.shapes); hint(); },
      work(...args) { dock.retract(); book.work(...args); redraw(); },
    },
    say: (text, { undo: back } = {}) => dock.say('flash', text && { text, ...(back && { button: { label: 'Отменить', onClick: undo } }) }, SAY_MS),
    onChange: () => soon(),
  });
  // one thing done is several pieces of news: the panel is drawn anew once for all of them
  let due = false;
  function soon() { if (!due) { due = true; queueMicrotask(() => { due = false; panel?.update(); }); } }

  const enemy = (p) => { const mine = me.agent?.faction; return !!mine && !!p.faction && p.faction !== 'neu' && p.faction !== mine; };
  const reach = (q) => { const p = known().find((x) => coordKey(x) === coordKey(q)); return p && p.faction === me.agent?.faction ? possibleLinkRangeM(p) : Infinity; };
  const sizeText = (type) => `Зона слишком большая: до ${LIMITS[type].km} км`;
  // the portal under the finger, not merely the nearest one
  function portalAt(latlng) {
    const got = snap.nearest(latlng);
    if (!got.p) return got;
    const far = map.latLngToContainerPoint(latlng).distanceTo(map.latLngToContainerPoint([got.p.lat, got.p.lng]));
    return far <= (coarse.matches ? 36 : 24) ? got : {};
  }
  function inZones(r) {
    const zones = zonesOf(r), data = engine.getData();
    if (!zones.length || !isCompleteAreaSnapshot(zones.flat(), data)) return null;
    const has = zones.map(inRing), out = new Set(r.out.map(coordKey));
    return data.portals.filter((p) => !out.has(coordKey(p)) && has.some((fn) => fn(p))).length;
  }

  let panel = null, steps = null, area = null, make = null, asked = null, taps = [];
  const loads = {};
  // what: a part of the page, loaded once; if the player has gone on meanwhile, nothing opens
  function bring(what, load, then) {
    const my = asked = {};
    taps = [];
    loads[what] ||= load().catch((error) => { loads[what] = null; throw error; });
    loads[what].then((part) => { if (asked === my) { asked = null; then(part); hint(); } }, () => {
      if (asked !== my) return;
      asked = null;
      go({ type: make ? 'cancel' : 'home' });
      flash('Не удалось загрузить планировщик. Обновите страницу или повторите попытку.');
    });
  }
  function build({ createParams, createSteps }) {
    if (panel) return;
    panel = createParams({ map, dock, ov, pane, nameAt: (p) => names.at(p)?.name, plan: plans.active, recipe, work, numbers: () => crosses.numbers, known: inZones, portalAt, undo, flash, pale,
      tooBig: (ring) => (tooWide(recipe().type, [ring]) ? sizeText(recipe().type) : null),
      pick: (what, k) => go({ type: 'make', plan: recipe().type, change: { what, k } }),
      goTo: (place) => go({ type: 'place', place, tap: true }) });
    steps = createSteps({ map, ov, pane, portalAt, enemy, reach, flash, go, hint, tooBig: sizeText,
      seesPortals: () => engine.getData()?.lod?.has_portals !== false && snap.targets().length > 0,
      done(next, change) {
        if (!change) {
          plans.startTyped(next.type, next);
          go({ type: 'typed', id: plans.active().id, options: { fresh: true } });
          return;
        }
        go({ type: 'cancel' });
        const { what, k } = change, star = next.type === 'star', added = what === 'zone' && k > 0 && k >= zonesOf(recipe()).length;
        if (what === 'zone') work.change('Зона возвращена', next, added ? 'Зона добавлена' : 'Зона изменена');
        else work.change(star ? 'Опора прежняя' : 'Основание прежнее', next, star ? 'Опора изменена' : 'Основание изменено');
      } });
  }
  const load = () => import('./plan-params.js');
  // The plan just made is worked out and shown whole beside the panel, once; the map moved meanwhile stays
  async function first() {
    const id = plans.active()?.id, where = () => map.getCenter().toString() + map.getZoom(), was = where();
    await work.run({ refresh: false, what: 'План построен' });
    if (plans.active()?.id === id && plans.active().shapes.length && make === null && where() === was) panel.fit({ close: true });
  }

  const old = () => recipe()?.type === 'max';
  return {
    recipe,
    // the key of the dock
    get key() { return old() ? 'area' : 'params'; },
    // fresh: the plan has just been made, and is to be worked out
    open({ fresh, ...options } = {}) {
      if (old()) {
        bring('area', () => import('./draw-area.js'), ({ createAreaTool }) => {
          area ||= createAreaTool({ map, engine, dock, ov, markerPane: pane, getColor: color,
            apply(shapes, anchor, contour, replacement, snapshot) {
              plans.addCalculated(shapes, contour, anchor);
              go({ type: 'made', place: replacement ? 'run' : 'ground', data: snapshot, tap: true });
            } });
          const first = taps, fitted = area.show({ area: normalizeArea(plans.active()?.area), savedPlan: true, recalculate: !!fresh, ...options });
          // Taps made while loading belong to the old viewport.
          if (!fitted) for (const at of first) area.tap(at);
        });
        return;
      }
      bring('params', load, (part) => {
        build(part);
        panel.show();
        if (fresh) first();
      });
    },
    hide() { asked = null; area?.hide(); panel?.hide(); },
    // the steps of the screen; null: none
    make(now) {
      if (now && !make) flash(null); // said of the plan that is put aside, with its «Отменить»
      make = now;
      if (!now) { if (steps) steps.at(null); return; }
      if (steps) { steps.at(now, recipe); hint(); } else bring('params', load, (part) => { build(part); steps.at(make, recipe); for (const at of taps) steps.tap(at); });
    },
    tap(latlng) {
      if (asked) taps.push(latlng); else if (make) steps.tap(latlng); else if (old()) area.tap(latlng); else panel.tap(latlng);
    },
    say: () => (steps && make ? steps.say() : { title: 'Новый план', text: 'Открываю…' }),
    // true: there was a calculation to stop, and that is all of it
    undo: () => work.undo(),
    update: soon,
    // «Удалить точку» by a point of a zone
    point: { open: () => !!panel?.contour.asked, close: () => panel.contour.clear() },
  };
}
