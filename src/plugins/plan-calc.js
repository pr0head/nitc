// A calculation of a plan, from the press to the result: the map of its place loaded, all of
// it handed to the worker (calc-worker.js → plan-recalc.js), how far it is, and stopping it.
// One at a time: the next one ends the one before. No DOM here, and the requests are the
// caller's: the loader is the one the check of the plan has, so what is loaded here isn't
// loaded there again.
//
// A calculation makes twelve requests at most. The zones are loaded whole at zoom 15, with a margin,
// for a point moved a little to cost none; what is loaded is of use for a minute. Where the
// anchors are far from the zones, the land between is asked for its links only.
import { distanceM } from '../map/geo.js';
import { latLng } from '../game/link-rules.js';
import { isCompleteAreaSnapshot, mergeTiles } from './area-snapshot.js';
import { inside } from './plan-sight.js';
import { LIMITS, tooWide, zonePoints, zonesOf } from './plan-recipe.js';
import { inRing, ringSize } from './ring.js';

const sleepFor = (ms, signal) => new Promise((done) => { const timer = setTimeout(done, ms); signal.addEventListener('abort', () => { clearTimeout(timer); done(); }); });

export const MOST = 24, FRESH_MS = 60_000;
const JUST_MS = 15_000;                  // «Пересчитать» takes the map anew, but not what has come just now
const HELD_MS = 120_000;                 // so long in all a calculation waits for the server's pause, or its own minute, to be over
const AGAIN_MS = 180_000;                // what was loaded before a pause serves the next try for as long
const TICK_MS = 5000, SILENT = 6;        // a worker without a word for 30 s won't answer any more: its file didn't come, or it hangs
const KEPT = 10;                         // the areas and the anchors of a nest with room to spare
const NEAR_KM = 5;                       // all of a plan this wide is one load
const MARGIN = { star: 0.2, max: 0.2, nest: 0.25 }; // of the zone on each side; a second anchor is looked for that far out
const AROUND = 0.002;                    // °, a portal by itself

const around = (p) => [-1, 1].map((k) => ({ lat: p.lat + k * AROUND, lng: p.lng + k * AROUND }));

// what to load: {areas: [points, …], between: points whose links in between are needed, or null}
export function partsOf(recipe) {
  const zones = zonesOf(recipe), all = zonePoints(recipe), corners = zones.flat(), inside = zones.map(inRing);
  const far = recipe.base.filter((p) => !inside.some((has) => has(p)));
  if (!far.length && zones.length === 1) return { areas: [corners], between: null };
  if (ringSize(all) <= NEAR_KM * 1000) return { areas: [all], between: null };
  const areas = ringSize(corners) <= NEAR_KM * 1000 ? [corners] : [...zones];
  // an anchor right beside a zone comes with it
  for (const p of far) {
    const beside = areas.find((z) => z.some((q) => distanceM(latLng(p), latLng(q)) < 500) && ringSize([...z, p]) <= NEAR_KM * 1000);
    if (beside) areas[areas.indexOf(beside)] = [...beside, p]; else areas.push(around(p));
  }
  return { areas, between: areas.length > 1 ? all : null };
}

// load(points, options), links(points, options): area-snapshot.js; hand(): the keys the player has now, asked
// for where no others are to be used → {keys} or {why, wait}; agent(): {faction} or null, who(): asks who it is; worker(): a new one; onChange(): state has changed
export function createPlanCalc({ load, links, hand = async () => ({}), agent, who = async () => {}, pause, worker, onChange = () => {}, now = () => Date.now(), sleep = sleepFor }) {
  let run = null; // {controller, worker, state: {phase: 'load', 'held': waits, till `until`, for `why`; 'keys', 'count', since, progress}}
  let begun = null; // when the first of the calculations that have come to a pause has begun: what they have loaded is not asked for again
  let kept = [], between = null; // the last loads of areas far apart: the loader keeps one

  function stop() {
    if (!run) return;
    run.controller.abort();
    run.worker?.terminate();
    run = null;
    onChange();
  }

  // → {data, partial} or {error}
  async function bring(my, recipe, refresh) {
    const { signal } = my.controller, allowance = { left: MOST }, parts = partsOf(recipe), since = now();
    if (since - begun > AGAIN_MS) begun = null;
    const from = Math.min(begun ?? Infinity, since - (refresh ? JUST_MS : FRESH_MS));
    const fresh = (data) => (data?.observedAt ?? -Infinity) >= from;
    let held = 0;
    // more: how many requests are to come at least. A pause is waited out and the part asked for again
    const wait = async (ask, more) => {
      for (;;) {
        const { left } = allowance, part = await ask(), ms = part.wait > 0 ? Math.max(part.wait, pause.remaining(more)) + 50 : 0;
        if (signal.aborted || !ms) return part;
        begun ??= my.state.since;
        if ((held += ms) > HELD_MS) return part;
        allowance.left = left;
        my.state = { ...my.state, phase: 'held', why: part.why ?? 'limit', until: now() + ms };
        onChange();
        await sleep(ms, signal);
        if (signal.aborted) return part;
        my.state = { ...my.state, phase: 'load' };
        onChange();
      }
    };
    const options = { signal, refresh, maxAge: FRESH_MS, margin: MARGIN[recipe.type], allowance }, got = [];
    const failed = ({ status, wait, why }) => ({ error: status === 'incomplete' ? { code: 'cut' } : { code: 'load', why: why ?? (status === 'rate' ? 'limit' : null), wait: wait ?? 0 } });
    for (const [k, points] of parts.areas.entries()) {
      const had = kept.find((d) => fresh(d) && isCompleteAreaSnapshot(points, d));
      const part = had ? { status: 'ready', data: had } : await wait(() => load(points, options), parts.areas.length - k + !!parts.between);
      if (signal.aborted || part.status !== 'ready') return failed(part);
      got.push(part.data);
      if (!had) kept = [part.data, ...kept.filter((d) => d !== part.data)].slice(0, KEPT);
    }
    let partial = false;
    if (parts.between) {
      const had = fresh(between) && parts.between.every((p) => inside(p, between.bbox));
      const part = had ? { status: 'ready', data: between } : await wait(() => links(parts.between, { signal, allowance }), 1);
      if (part.status === 'ready') got.push(between = part.data);
      else if (part.status === 'incomplete') partial = true;
      else return failed(part);
    }
    begun = null;
    const data = got.length === 1 ? got[0] : mergeTiles(got, null, Math.min(...got.map((d) => d.observedAt)));
    return { data, partial };
  }

  // → {keys} or {error}
  async function inHand(my) {
    my.state = { ...my.state, phase: 'keys' };
    onChange();
    const { keys, why = null, wait = 0 } = await hand();
    if (run === my) { my.state = { ...my.state, phase: 'load' }; onChange(); }
    return keys ? { keys } : { error: { code: 'stock', why, wait } };
  }

  function count(my, input) {
    let tick, silent = 0;
    return new Promise((done) => {
      const w = my.worker = worker();
      // in ticks, not by the clock: a phone that slept has slept with its worker
      tick = setInterval(() => { if (++silent >= SILENT) done({ error: { code: 'silent' } }); }, TICK_MS);
      my.controller.signal.addEventListener('abort', () => done(null));
      w.onmessage = ({ data }) => {
        silent = 0;
        if ('progress' in data) { my.state = { phase: 'count', since: my.state.since, progress: data.progress }; if (run === my) onChange(); } else done(data.result ?? { error: { code: 'worker' } });
      };
      w.onerror = (event) => { event?.preventDefault?.(); done({ error: { code: 'worker' } }); };
      w.postMessage(input);
    }).finally(() => { clearInterval(tick); my.worker?.terminate(); my.worker = null; });
  }

  // recipe, plan, thrown, hold, tasks, keys, color: as recalc() has them, but for a plan by the keys in hand
  // those are hand()'s; refresh: the map anew, «Пересчитать».
  // → its result, or null: it was stopped or another one has begun
  async function start({ refresh = false, ...input }) {
    stop();
    const { recipe } = input, my = run = { controller: new AbortController(), worker: null, state: { phase: 'load', since: now(), progress: 0 } };
    onChange();
    const over = () => run !== my;
    let result;
    try {
      const km = tooWide(recipe.type, zonesOf(recipe));
      if (!recipe.ring) result = { error: { code: 'zone' } };
      else if (km) result = { error: { code: 'size', km, max: LIMITS[recipe.type].km } };
      else {
        if (!agent()?.faction && pause.canStart()) await who().catch((error) => pause.note(error));
        if (over()) return null;
        if (!agent()?.faction) result = { error: { code: 'faction' } };
        else {
          const own = recipe.owned ? await inHand(my) : null;
          if (over()) return null;
          const { error, data, partial } = own?.error ? own : await bring(my, recipe, refresh);
          if (over()) return null;
          if (error) result = { error };
          else {
            my.state = { ...my.state, phase: 'count' };
            onChange();
            const { portals, links: lines, fields, corners = [], observedAt } = data;
            result = await count(my, { ...input, ...own, anew: refresh, at: Date.now(), faction: agent().faction, data: { portals, links: lines, fields, corners, shown: partial ? 0 : observedAt ?? now() } });
            if (result && !result.error) result.partial = partial;
          }
        }
      }
    } catch (error) {
      console.error(error);
      result = { error: { code: 'worker' } };
    }
    if (over()) return null;
    run = null;
    onChange();
    return result;
  }

  return { start, stop, get state() { return run?.state ?? null; } };
}
export const calcWorker = () => new Worker(new URL('./calc-worker.js', import.meta.url), { type: 'module' });
