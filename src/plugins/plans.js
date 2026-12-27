// Plans: a directory of drawings for the draw tools. One drawing state is never
// enough — you sketch fields in one place, later something unrelated elsewhere,
// then want the first variant back. A plan is one such independent drawing:
// named, listed, switchable, deletable, and it remembers the map position it was
// worked at, so switching takes you back to where it lives.
//
// A plan appears only when it is made and goes only when it is deleted: emptied,
// it keeps its name, type and settings.
//
// The draw tools own the live geometry: they work on the open plan's shapes and
// emit 'drawChanged' on every edit; this module keeps the plan and hands geometry
// back with 'drawLoad'. Storage is state/plan-store.js, the windows are
// plan-catalog.js: no DOM here.
//
// A plan that did not fit stays in memory, unsaved, and is tried again on the next
// edit and whenever room may have appeared.
//
// Another tab may write the same plan. With no edit of our own at stake its
// version is taken; otherwise the two are compared, and if both have changed ours
// goes on as a separate plan under a new id. Neither is lost.
//
// The plans of NITC 1.7.7 come over from their own store (plan-legacy.js) at the
// start and each time that version writes it.
import { hasOwn } from '../compat.js';
import { bus as appBus } from '../state/bus.js';
import { createPlanStore, OLD, PLAN } from '../state/plan-store.js';
import { autoName, cleanText, isDayName, NAME_MAX, newId, revOf, tooBig, uniqueName, validId, VERSION } from './plan-format.js';
import { convertOld, readOld, stampOf, stepOld } from './plan-legacy.js';
import { mergePast, stitch } from './plan-merge.js';
import { cleanRecipe, nameOf } from './plan-recipe.js';

const FIELDS = new Set(['v', 'id', 'type', 'name', 'auto', 'note', 'created', 'updated', 'view', 'shapes', 'area', 'past', 'route']);
const FORKED = ' (из другой вкладки)';
// the drawing without the numbers of the steps: those follow the route; nor what a link was
// worked out with (plan-route.js), but the player's arrow
const lines = (p) => JSON.stringify([p.shapes.map(({ nitc, ...s }) => {
  const { step, seq, calc, dir, ...rest } = nitc || {}, arrows = dir?.map((d, i) => (calc?.[i] ? null : d));
  return [s, { ...rest, ...(arrows?.some((d) => d != null) && { dir: arrows }) }];
}), p.area]);
const FILE_PLANS = 500; // added from one file at a time: the rest come with the next import of it

export function createPlans({ store = createPlanStore(), bus = appBus, now = () => Date.now() } = {}) {
  let map = null, active = null;
  let drawn = '[]'; // the open plan's shapes as last kept or shown: a save with nothing new is told by it
  let held = false; // the open plan's route was changed with an edit of the drawing about to come
  let waiting = 0; // old plans that did not fit and stay where they were
  let unread = false; // the old store is there and can't be read

  const activePlan = () => (active ? store.get(active) : null);
  const notice = (text) => bus.emit('planNotice', text);
  const changed = () => bus.emit('plansChanged');
  const isUnsaved = (id) => store.unsaved.includes(id);
  const names = (type) => store.all().filter((p) => !type || p.type === type).map((p) => p.name);
  function view() {
    const c = map.getCenter();
    return { lat: c.lat, lng: c.lng, zoom: map.getZoom() };
  }
  function setOpen(id) {
    active = id; held = false;
    store.openId(id);
    drawn = JSON.stringify(activePlan()?.shapes ?? []);
  }
  function show() {
    const shapes = activePlan()?.shapes ?? [];
    drawn = JSON.stringify(shapes);
    bus.emit('drawLoad', shapes);
  }
  function make(fields) {
    const t = now();
    return { v: VERSION, id: newId(), type: 'own', name: '', auto: true, note: '', created: t, updated: t, view: null, shapes: [], area: null, past: [], ...fields };
  }

  // ---- keeping ----
  // auto: not the player's doing (a vertex taking its portal, the place on the
  // map), another tab's version goes first; quiet: may be lost
  function save(plan, { auto = false, quiet = false } = {}) {
    const { id } = plan, was = isUnsaved(id);
    const mends = store.isDamaged(id) && !auto && !quiet;
    const got = store.put(plan, { quiet, auto });
    if (got === 'changed' || got === 'gone') {
      if (auto && !was) take(id); else settle(plan);
    } else if (got === 'fail') {
      if (!quiet) bus.emit('planSaveFailed', { id });
    } else if (mends) notice('План сохранён без повреждённых линий');
    else if (was && !store.unsaved.length) notice('План сохранён');
    changed();
  }

  // the storage's version in place of ours
  function take(id, from = 'tab') {
    const ours = store.get(id), theirs = store.take(id);
    if (id !== active) return;
    if (!theirs) {
      active = null;
      show();
      notice('План удалён в другой вкладке');
      return;
    }
    const steps = JSON.stringify([ours.route, ours.shapes]) !== JSON.stringify([theirs.route, theirs.shapes]);
    if (lines(ours) === lines(theirs)) {
      if (!steps) { theirs.shapes = ours.shapes; return; } // the draw tools hold this very array
      drawn = JSON.stringify(theirs.shapes);
      bus.emit('routeChanged');
    } else show();
    notice(from === 'old' ? 'План изменён в прежней версии NITC' : 'План изменён в другой вкладке');
  }

  // our edit meets a version not seen before: if only one of the two has changed,
  // ours is written, with what it doesn't touch taken from theirs
  function settle(plan) {
    const { now: theirs, seen } = store.versions(plan.id);
    const stamp = theirs && stampOf(theirs);
    if (!theirs || (stamp !== stampOf(plan) && !(seen && stamp === stampOf(seen)))) { fork(plan); return; }
    for (const k of Object.keys(theirs)) if (!FIELDS.has(k)) plan[k] = theirs[k];
    plan.view = theirs.view;
    plan.past = mergePast(plan.past, theirs.past);
    store.accept(plan.id);
    save(plan);
  }

  // ours goes on as a new plan, theirs keeps the id. The open plan stays open, its
  // drawing and undo untouched; the marks follow ('planForked', before any recount)
  function fork(plan) {
    const from = plan.id, to = newId();
    const name = plan.name.endsWith(FORKED) ? plan.name : plan.name + FORKED;
    const theirs = store.take(from);
    const ours = { ...plan, id: to, name: uniqueName(name, names()), past: [] };
    store.hold(ours);
    if (active === from) { active = to; store.openId(to); }
    bus.emit('planForked', { from, to, moved: true });
    save(ours);
    notice(theirs ? 'План изменён в другой вкладке. Ваш вариант сохранён отдельно'
      : 'План удалён в другой вкладке. Ваш вариант сохранён в каталоге');
  }

  function hear(id, from) {
    if (!store.heard(id)) return;
    if (isUnsaved(id)) settle(store.get(id)); else take(id, from);
  }

  // ---- the draw tools ----
  bus.on('drawChanged', (shapes) => {
    const p = activePlan();
    if (!p) return;
    const text = JSON.stringify(shapes);
    p.shapes = shapes;
    if (text === drawn && !held) return;
    drawn = text; held = false;
    p.updated = now();
    p.view = view();
    save(p);
  });

  // where the plan was worked on, on leaving it
  function leave() {
    const p = activePlan();
    if (!p) return;
    p.view = view();
    save(p, { auto: true, quiet: true });
  }

  // a new plan, open; the screen shows it and brings the map to it (planShow)
  function openNew(plan) {
    leave();
    store.hold(plan);
    setOpen(plan.id);
    save(plan);
    show();
    if (!plan.shapes.length) return;
    // remember where it lives once the map has got there
    map.once('moveend', () => {
      const p = activePlan();
      if (p?.id === plan.id) { p.view = view(); save(p, { auto: true, quiet: true }); }
    });
  }

  // ---- the plans of NITC 1.7.7 ----
  const { legacy } = store;
  const step = (record) => {
    const seen = legacy.seen();
    return stepOld(record, hasOwn(seen, record.id) ? seen[record.id] : undefined, legacy.at, { now: now() });
  };
  // the plans just written by a transfer are news to this tab, as another tab's
  // would be; a plan beside the entry's own gets a copy of its marks
  function announce(done) {
    for (const { plan, copy, from } of done) {
      if (!plan) continue;
      hear(plan.id, 'old');
      if (copy) bus.emit('planForked', { from, to: plan.id, moved: false });
    }
    changed();
  }

  function syncOld() {
    const { records, active: open, broken, skipped } = readOld(legacy.raw());
    unread = broken;
    if (broken) console.warn('nitc.plans: not readable, left as it is');
    if (skipped) console.warn('nitc.plans: entries or shapes left out as invalid:', skipped);
    const done = [];
    waiting = 0;
    for (const record of records) {
      const s = step(record);
      if (!s) continue;
      if (legacy.putPair(s.plan, record.id, s.entry, now())) done.push({ ...s, from: record.id });
      else waiting++;
    }
    if (done.length || waiting) announce(done); else changed();
    return { added: done.filter((s) => s.plan).length, waiting, open };
  }

  const plans = {
    // The start: nothing is read before it
    attach(m) {
      map = m;
      store.load();
      const first = !legacy.started, open = store.openId();
      active = store.get(open) ? open : null;
      const old = syncOld();
      const id = first && !active && legacy.seen()[old.open]?.[0];
      setOpen(store.get(id) ? id : active);
      legacy.expire(now());
    },
    list: () => store.all().sort((a, b) => (b.updated || 0) - (a.updated || 0)),
    active: activePlan,
    get: store.get,
    isDamaged: store.isDamaged,
    // plans whose last change is only in memory, and old ones waiting for room
    get unsaved() { return store.unsaved.map(store.get); },
    get waiting() { return waiting; },
    get oldUnread() { return unread; },
    // is the old store there and readable: room that can be freed
    get hasOld() { const raw = legacy.raw(); return raw !== null && !readOld(raw).broken; },
    oldText: () => legacy.raw(),

    // another tab wrote to the storage (null: it was cleared)
    heard(key) {
      if (key === null) for (const p of store.all()) hear(p.id);
      else if (key.startsWith(PLAN)) hear(key.slice(PLAN.length));
      if (key === null || key === OLD) syncOld(); else if (key.startsWith(PLAN)) changed();
    },
    // the storage's version of a plan, if its news hasn't come yet
    refresh(id) { hear(id); },
    retry() {
      for (const id of store.unsaved) save(store.get(id));
      if (waiting) syncOld();
    },

    select(id) {
      if (id === active || !store.get(id)) return;
      leave();
      const p = store.get(id);
      if (!p) return;
      setOpen(id);
      show();
      changed();
      if (p.view) map.setView([p.view.lat, p.view.lng], p.view.zoom);
    },
    // a drawing of one's own
    start({ name = '', shapes = [] } = {}) {
      openNew(make({ name: name || uniqueName(autoName({ now: now() }), names('own')), auto: !name, shapes }));
    },
    // a plan received (plan-format.js, readPlan). separate: beside the one with its id
    add(plan, { separate = false } = {}) {
      const keepId = !separate && validId(plan.id) && legacy.at(plan.id) === null && !store.get(plan.id);
      const fields = { ...plan, id: keepId ? plan.id : newId(), past: separate ? [] : mergePast(plan.past ?? [], [revOf(plan)]) };
      if (!plan.name) Object.assign(fields, { name: uniqueName(autoName({ now: now(), imported: true }), names(plan.type)), auto: true });
      else if (separate) fields.name = uniqueName(plan.name, names());
      const p = make(fields);
      openNew(p);
      return p.id;
    },
    // Another version of a plan we have, received, in place of ours. The id stays,
    // and with it the marks; the name too, unless nobody has given it one
    replace(id, file) {
      const p = store.get(id);
      if (!p) return;
      if (p.auto && file.auto && file.name && file.name !== p.name) {
        p.name = uniqueName(file.name, store.all().filter((q) => q !== p && q.type === p.type).map((q) => q.name));
      }
      const { note, updated } = file, { shapes, route, area } = stitch(file, p);
      Object.assign(p, { note, area, updated, shapes, past: mergePast(p.past, file.past, [revOf(file)]) });
      if (route) p.route = route; else delete p.route;
      if (id === active) show();
      save(p);
    },
    // The player's changes to the steps of the open plan; shapes: the drawing, if
    // the change is in it too. One write and 'routeChanged'. save: false — part of
    // an edit of the drawing, which the next 'drawChanged' saves
    setRoute(route, { shapes, save: write = true } = {}) {
      const p = activePlan();
      if (!p) return;
      if (!write) held ||= (route ?? null) !== (p.route ?? null);
      if (route) p.route = route; else delete p.route;
      if (shapes) p.shapes = shapes;
      if (!write) return;
      drawn = JSON.stringify(p.shapes);
      p.updated = now();
      p.view = view();
      save(p);
      bus.emit('routeChanged');
    },
    // A plan of a type, empty so far: its parameters are given and it is about to be worked out
    startTyped(type, recipe) {
      const area = cleanRecipe(recipe);
      openNew(make({ type, name: uniqueName(autoName({ now: now(), anchor: nameOf(area) }), names(type)), area, view: view() }));
    },
    // The parameters of the open plan. The name it has by default follows its portals; name:
    // this one instead; hub: the portal a plan for as many fields as possible is called by, at its first calculation:
    // one with a drawing or with such a name keeps what it has. save: false — part of an edit, which the next 'drawChanged' saves
    setRecipe(recipe, { save: write = true, name, hub = '' } = {}) {
      const p = activePlan();
      if (!p) return;
      const was = JSON.stringify([p.area ?? null, p.name]), bare = p.name.replace(/ \(\d+\)$/, ''), said = nameOf(recipe) || (!p.shapes.length && isDayName(bare) ? hub : '');
      p.area = cleanRecipe(recipe);
      if (name) p.name = name;
      else if (p.auto && said && bare !== cleanText(said, NAME_MAX)) {
        p.name = uniqueName(autoName({ anchor: said }), store.all().filter((q) => q !== p && q.type === p.type).map((q) => q.name));
      }
      if (JSON.stringify([p.area, p.name]) === was) return;
      if (!write) { held = true; return; }
      p.updated = now();
      save(p);
    },
    // What the last calculation of the open plan has seen and counted (plan-recipe.js): nothing of the player's, no new version
    setSeen({ seen, held }) {
      const p = activePlan();
      if (!p?.area) return;
      p.area = cleanRecipe({ ...p.area, seen, held });
      save(p, { auto: true });
      bus.emit('routeChanged');
    },
    // The name and the note, what is left out or not changed stays; an empty name
    // is not taken. shown: a copy of the plan as the player saw it while writing.
    // If another tab has changed the same field since, or deleted the plan, both
    // texts are kept: ours goes on as a separate plan
    setText(id, { name, note }, shown) {
      const was = shown ?? store.get(id);
      if (!was) return;
      if (!isUnsaved(id)) hear(id); // its news may not have come yet
      const p = store.get(id);
      const next = {};
      if (name && name !== was.name) Object.assign(next, { name, auto: false });
      if (note !== undefined && note !== was.note) next.note = note;
      const fields = ['name', 'note'].filter((k) => k in next);
      if (!fields.length || (p && fields.every((k) => p[k] === next[k]))) return;
      next.updated = now();
      if (!p || fields.some((k) => p[k] !== was[k] && p[k] !== next[k])) { fork({ ...(p ?? was), ...next }); return; }
      Object.assign(p, next);
      save(p);
    },
    // the version of the plan now stored went out to someone
    markSent(id) {
      const p = store.get(id);
      if (!p) return;
      p.past = mergePast(p.past, [revOf(p)]);
      save(p, { quiet: true });
    },
    // a copy in the list, the open plan stays open
    duplicate(id) {
      const p = store.get(id);
      if (!p) return;
      const { type, note, view: at, shapes, area, route } = structuredClone(p);
      const copy = make({ type, name: uniqueName(`${p.name} (копия)`, names()), auto: false, note, view: at, shapes, area, ...(route && { route }) });
      store.hold(copy);
      save(copy);
      notice(isUnsaved(copy.id) ? 'Копия добавлена в каталог, но не сохранена: нет места' : 'Копия добавлена в каталог');
    },
    remove(id) {
      if (!store.get(id)) return;
      store.remove(id);
      if (id === active) { setOpen(null); show(); } // leave the map where it is, just empty
      changed();
      plans.retry();
    },

    syncOld,
    // Room: the old store shrinks to the plans not here yet, and each of those is
    // moved. Only a plan that doesn't fit beside its copy leaves the old store
    // before it is written; one that still doesn't fit goes back. → plans left there
    freeOld() {
      const old = readOld(legacy.raw());
      if (old.broken) return waiting;
      let rest = old.records.filter((r) => step(r));
      const done = [];
      const keep = () => legacy.keepOld(rest, old.active);
      const move = (record) => {
        const s = step(record);
        if (s && !legacy.putPair(s.plan, record.id, s.entry, now())) return false;
        if (s) done.push({ ...s, from: record.id });
        return true;
      };
      keep();
      for (let more = true; more && rest.length;) {
        more = false;
        for (const record of rest) {
          const all = rest;
          let ok = move(record);
          rest = all.filter((r) => r !== record);
          const cut = keep();
          if (!ok && cut) ok = move(record);
          if (!ok) { rest = all; keep(); }
          more ||= ok;
        }
      }
      waiting = rest.length;
      announce(done);
      plans.retry();
      return waiting;
    },
    // A file with the old store. The open plan doesn't change.
    // → {added, same, left: did not fit, more: not taken yet, big: [names]}
    importOld(text) {
      const got = { added: 0, same: 0, left: 0, more: 0, big: [] }, done = [];
      const strict = { now: now(), strict: true };
      for (const record of readOld(text).records) {
        const { shapes, name } = convertOld(record, strict);
        if (!shapes.length) continue;
        if (tooBig(shapes)) { got.big.push(name); continue; }
        const s = stepOld(record, undefined, legacy.at, strict);
        if (!s.plan) got.same++;
        else if (got.added === FILE_PLANS) got.more++;
        else if (legacy.putPair(s.plan)) { got.added++; done.push({ ...s, from: record.id }); }
        else got.left++;
      }
      announce(done);
      return got;
    },
  };

  // vertices took their portals: not an edit
  bus.on('drawSettled', (shapes) => {
    const p = activePlan();
    if (!p) return;
    p.shapes = shapes;
    drawn = JSON.stringify(shapes); held = false;
    save(p, { auto: true });
  });
  bus.on('gpsTracksChanged', () => { if (store.unsaved.length || waiting) plans.retry(); });
  return plans;
}

export const plans = createPlans();
