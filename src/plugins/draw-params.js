// «Параметры» and the steps of a new plan as «Рисунок» opens them: the panel (plan-params.js)
// and the steps (plan-create.js) come as a part of their own when first asked for. What the plan
// is worked out by and what comes of it goes through the drawing's book (draw-book.js).
import { bus } from '../state/bus.js';
import { planPause } from '../api/budget.js';
import { me } from '../state/me.js';
import { planMarks } from '../state/plan-marks.js';
import { offerAgain } from '../ui/late-part.js';
import { coordKey, possibleLinkRangeM } from '../game/link-rules.js';
import { isCompleteAreaSnapshot } from './area-snapshot.js';
import { createParamWork } from './param-work.js';
import { calcWorker, createPlanCalc } from './plan-calc.js';
import { droppedText } from './param-words.js';
import { outsideZone } from './plan-figures.js';
import { LIMITS, outgrown, recipeReader, zonesOf } from './plan-recipe.js';
import { KINDS } from './plan-types.js';
import { inRing } from './ring.js';

const SAY_MS = 8000, LONG_MS = 30_000; // LONG_MS: as in planning-door.js
const part = () => import('./plan-params.js');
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
      change(...args) { dock.retract(); const entry = book.change(...args); crosses.update(book.shapes); hint(); return entry; },
      work(...args) { dock.retract(); book.work(...args); redraw(); },
      rename(...args) { book.rename(...args); hint(); },
      drop(...args) { dock.retract(); book.drop(...args); redraw(); },
    },
    seen: (it) => plans.setSeen(it),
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
    const has = zones.map(inRing);
    return data.portals.filter((p) => has.some((fn) => fn(p))).length;
  }

  // the same by a load, one the calculation after it goes by too; null: it hasn't come whole
  async function look(r, signal) {
    const zones = zonesOf(r), got = await crosses.area(zones.flat(), { signal, margin: KINDS[r.type].around }), has = zones.map(inRing);
    return got.status === 'ready' ? got.data.portals.filter((p) => has.some((fn) => fn(p))).length : null;
  }

  // the portals of these shapes, the plan's, that are in no zone of it
  const beyond = (shapes = book.shapes) => { const r = recipe(); return r ? outsideZone(shapes, r, crosses.facts().thrown) : []; };

  let panel = null, steps = null, make = null, asked = null, taps = [], loads = null;
  // the panel and the steps, loaded once; if the player has gone on meanwhile, nothing opens
  function bring(then) {
    const my = asked = {};
    taps = [];
    loads ||= part().catch((error) => { loads = null; throw error; });
    const long = setTimeout(() => { if (asked === my) missing(true); }, LONG_MS);
    loads.then((got) => { if (asked === my) { asked = null; build(got); shut?.(); then(); hint(); } }, () => {
      if (asked !== my) return;
      asked = null;
      const fresh = make && !make.change;
      go({ type: make ? 'cancel' : 'home' });
      missing(false, fresh);
    }).finally(() => clearTimeout(long));
  }
  // It has not come. The parameters changed before are in the plan: what a reload would take is said; fresh: a plan was being made
  let shut = null; // closes the window
  async function missing(slow, fresh = make && !make.change) {
    if (shut) return;
    shut = () => {};
    const loses = () => (plans.unsaved.length || planMarks.failed ? 'План не сохранён: в браузере нет места, и после обновления страницы изменения пропадут. Сохраните его в файл через «Отправить план» или удалите ненужные планы.' : '');
    await offerAgain({ title: slow ? '«Параметры» ещё не загрузились' : '«Параметры» не загрузились',
      text: [slow ? 'Связь медленная или пропала. Можно подождать: если загрузка дойдёт до конца, они откроются сами.' : 'Проверьте интернет.',
        '«Повторить» обновит страницу, если сервер отвечает.', loses() || 'План и его параметры сохранены.', fresh && 'Новый план нужно будет начать заново.',
        book.available && '«Отменить» для прежних правок после этого не сработает.'].filter(Boolean).join(' '),
      load: part, needed: () => !panel, hold(close) { shut = close; }, loses });
    shut = null;
  }
  function build({ createParams, createSteps }) {
    if (panel) return;
    panel = createParams({ map, dock, ov, pane, nameAt: (p) => names.at(p)?.name, idAt: (p) => p.id || names.at(p)?.id,
      card: ({ id, name, lat, lng }) => bus.emit('openPortal', { portal: { id, name, lat, lng } }), plan: plans.active, recipe, work, numbers: () => crosses.numbers, known: inZones, begun: () => crosses.facts().thrown.length > 0, portalAt, undo, flash, pale, beyond,
      tooBig: (ring, was) => (outgrown(recipe().type, ring, was) ? sizeText(recipe().type) : null),
      pick: (what, k) => go({ type: 'make', plan: recipe().type, change: { what, k } }),
      goTo: (place) => go({ type: 'place', place, tap: true }) });
    steps = createSteps({ map, ov, pane, portalAt, enemy, reach, flash, go, hint, tooBig: sizeText, count: inZones, look,
      seesPortals: () => engine.getData()?.lod?.has_portals !== false && snap.targets().length > 0,
      done(next, change) {
        if (!change) {
          plans.startTyped(next.type, next);
          go({ type: 'typed', id: plans.active().id, options: { fresh: true } });
          return;
        }
        go({ type: 'cancel' });
        work.change(change.what === 'zone' ? 'Добавленная зона убрана' : KINDS[next.type].anchor.undo, next);
      } });
  }
  // The plan just made is worked out and shown whole beside the panel, once; the map moved meanwhile stays
  async function first() {
    const id = plans.active()?.id, where = () => map.getCenter().toString() + map.getZoom(), was = where();
    await work.run({ refresh: false, what: 'План рассчитан' });
    if (plans.active()?.id === id && plans.active().shapes.length && make === null && where() === was) panel.fit({ close: true });
  }

  return {
    recipe,
    // what is to be known of a portal of the plan just dropped at p; '': nothing
    dropped(p) {
      const key = coordKey(p), r = recipe();
      return beyond().some((q) => coordKey(q) === key) ? droppedText(r.base.some((q) => coordKey(q) === key)) : '';
    },
    // fresh: the plan has just been made, and is to be worked out
    open({ fresh } = {}) { bring(() => { panel.show(); if (fresh) first(); }); },
    hide() { asked = null; panel?.hide(); },
    // the steps of the screen; null: none
    make(now) {
      if (now && !make) flash(null); // said of the plan that is put aside, with its «Отменить»
      make = now;
      if (!now) { if (steps) steps.at(null); return; }
      if (steps) { steps.at(now, recipe); hint(); } else bring(() => { steps.at(make, recipe); for (const at of taps) steps.tap(at); });
    },
    tap(latlng) {
      if (asked) taps.push(latlng); else if (make) steps.tap(latlng); else panel.tap(latlng);
    },
    say: () => (steps && make ? steps.say() : { title: 'Новый план', text: 'Открываю…' }),
    // true: there was a calculation to stop, and that is all of it
    undo: () => work.undo(),
    update: soon,
    // «Удалить точку» by a point of a zone
    point: { open: () => !!panel?.contour.asked, close: () => panel.contour.clear() },
  };
}
