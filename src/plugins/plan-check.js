// The check of the plan, one for «Небо», «Земля» and «Линковка»: the map around the plan
// loaded whole, then what the plan makes ask for — the keys, the cards of the
// portals whose range or slots are in doubt, the items. And what is said of it. No
// DOM here, and the requests are the caller's (draw-crosses.js).
//
// One answer of the map may be too small for the plan. Then it is looked at in parts (sky-zone.js), six
// requests a minute: the long links at once, the portals, all that have work left or, of a large plan, those of the
// nearest steps, and after the keys and the cards the links piece by piece. What was seen in the last
// ten minutes isn't asked for again, whatever showed it. A step of the linking looks around itself alone.
//
// It runs by itself when a place that needs it opens, not more often than once in two
// minutes, a failed one too. Whole is a check that got all it needed; fresh, one of
// the last two minutes: only then "no problems" may be said for certain. A portal is
// checked once it was in a load with nothing left out, whichever load that was.
import { areaCovered } from './area-snapshot.js';
import { plural } from './plan-format.js';
import { allPortals } from './sky-zone.js';

export const FRESH_MS = 120_000;        // a check is fresh, and isn't repeated by itself
const STEP_MS = 600_000;                // at a step of the linking
export const KEYS_MS = 120_000;                // the keys loaded that lately are not loaded again
export const STOCK_MS = 600_000;        // the keys count that long
const PIECE_MS = 600_000;               // so do the pieces and the frames of a large plan, FRESH_MS when asked by hand
const PER_MINUTE = 6;                   // requests for those
export const MOST = 40;                 // and at one check
const FRAMES = 6;                       // as many are taken for all the portals at once
const sleepFor = (ms, signal) => new Promise((done) => { const timer = setTimeout(done, ms); timer.unref?.(); signal.addEventListener('abort', () => { clearTimeout(timer); done(); }); });

// zone(points, {refresh, signal}) → as the loader of area-snapshot.js; recount(data):
// the steps anew, with what it brought; wants() → {keys, cards: [portal ids], items}: what the plan needs now;
// keys: state/keys.js; cards(ids, signal, again) → how many came, again: not from what is kept; items(signal): throws if
// they didn't; pause: api/budget.js; agent() → {faction, level} or null, who(): asks who it is; shownAt(): the
// time of the last load of the map; parts: sky-zone.js, it has the lines of the plan; load(box, zoom, signal) → the map there: without
// the two only what comes in one answer is checked
export function createPlanCheck({ zone, recount, wants, keys, cards, items, pause, agent, who = async () => {}, shownAt = () => 0, parts = null, load = null, sleep = sleepFor, onChange, now = () => Date.now() }) {
  let last = null; // {id, at, busy, controller, seen, zone: status, missing}; of a large plan with pieces: true, from: what was seen since counts
  let timer, sent = []; // sent: the times of the last requests for the parts
  let looked = null;    // {id, at}: when the last check of a large plan was over

  const inZone = (plan) => !!last && last.id === plan.id && plan.portals.every((p) => last.asked.has(p.key) || last.seen.has(p.key));
  function mark(run, data) {
    let news = false;
    for (const p of run.portals) if (!run.seen.has(p.key) && areaCovered([p], data)) { run.seen.add(p.key); news = true; }
    return news;
  }

  // here: only around these, {portals: [keys], links: ids}, as after the check before
  async function run(plan, refresh, here = null) {
    last?.controller?.abort();
    const controller = new AbortController(), { signal } = controller;
    const was = here && last, extras = !was || now() - was.at >= STEP_MS;
    const my = last = { id: plan.id, at: extras ? now() : was.at, busy: true, controller, portals: plan.portals, asked: new Set(plan.portals.map((p) => p.key)),
      seen: new Set(was?.seen), zone: null, missing: new Set(extras ? [] : was.missing), blind: !agent()?.faction, // blind: whose the agent is wasn't known
      plan, here, pieces: !!here, from: now() - (refresh ? FRESH_MS : PIECE_MS), done: 0, left: 0, all: was?.all ?? false, ready: false, held: false, asking: 0 };
    const over = () => last !== my || signal.aborted;
    onChange();
    // the start of the app may have failed to learn it
    const told = my.blind && pause.canStart() ? who().catch((error) => pause.note(error)) : null;
    let got = { status: 'incomplete' };
    if (!here && !parts?.isLarge(my.from)) try { got = await zone([...plan.ring, ...plan.portals], { refresh, signal, ...(parts && { allowance: { left: 1 } }) }); } catch { got = { status: 'failed' }; }
    await told;
    if (over()) return;
    my.blind = !agent()?.faction;
    my.zone = got.status;
    if (got.data) { mark(my, got.data); recount(got.data); }
    my.why = got.why ?? null;
    if (parts && !got.data && (got.status === 'incomplete' || (got.status === 'failed' && !got.wait && pause.canStart()))) {
      my.pieces = true;
      if (!here) { if (!parts.isLarge(my.from)) parts.tooLarge(now()); parts.again(); }
      await around(my, over);
      if (over()) return;
    }
    if (extras && got.status !== 'rate' && !got.wait) {
      const first = wants();
      const part = async (name, need, load) => {
        if (!need) return;
        let ok = false;
        try { ok = await load(); } catch (error) { pause.note(error); }
        if (!ok) my.missing.add(name);
      };
      await Promise.all([
        part('keys', first.keys, async () => { await keys.reload({ maxAge: KEYS_MS }); return (keys.stock(STOCK_MS)?.at ?? -Infinity) > my.at - KEYS_MS; }),
        part('cards', first.cards.length, async () => (await cards(first.cards, signal, refresh)) >= first.cards.length),
      ]);
      if (over()) return;
      if (first.cards.length) recount();
      await part('items', wants().items, async () => { if (!pause.canStart()) return false; await items(signal); return true; });
      if (over()) return;
    }
    if (my.pieces) {
      my.ready = true;
      onChange();
      await along(my, over);
      if (over()) return;
      my.version = was ? was.version : parts.version;
      if (my.done || looked?.id !== my.id) looked = { id: my.id, at: my.done ? now() : my.from };
    }
    my.busy = false;
    clearTimeout(timer);
    timer = setTimeout(onChange, FRESH_MS + 50); // it is fresh no more
    timer.unref?.();
    recount();
    onChange();
  }

  // ---- in parts ----
  // One request more, when it may be made → the map there; null: it can't be had
  async function ask(my, over, box, zoom) {
    for (;;) {
      const pace = sent.length < PER_MINUTE ? 0 : sent[0] + 60_000 - now(), wait = Math.max(pause.remaining(), pace);
      if (wait > 0) {
        my.held = pause.remaining() > 0;
        onChange();
        await sleep(wait, my.controller.signal);
        if (over()) return null;
        continue;
      }
      my.held = false; my.done++;
      sent = [...sent, now()].slice(-PER_MINUTE);
      try {
        my.asking = 1;
        const data = await load(box, zoom, my.controller.signal).finally(() => { my.asking = 0; });
        if (over()) return null;
        if (data) recount(data);
        onChange();
        return data ?? null;
      } catch (error) {
        if (over()) return null;
        pause.note(error);
        if (pause.canStart()) return null;
        my.done--; // it is asked for again
      }
    }
  }
  // the long links and the portals
  async function around(my, over) {
    const { plan, here, from } = my, far = here ? null : parts.far(from);
    if (far) {
      my.left = 1;
      if (await ask(my, over, far.box, far.zoom)) far.done(now());
      if (over()) return;
    }
    let frames = parts.frames(here ? here.portals : plan.todo, from);
    if (!here && !(my.all = frames.length <= FRAMES)) frames = parts.frames(plan.near, from);
    while (frames.length && my.done < MOST) {
      my.left = frames.length;
      const f = parts.frame(frames.shift()), data = await ask(my, over, f.box, f.zoom);
      if (over()) return;
      if (data && !allPortals(data)) frames.unshift(...f.halves());
    }
    my.left = 0;
  }
  // and the links of the plan's lines
  async function along(my, over) {
    for (let next; my.done < MOST && (next = parts.next(my.from, my.here?.links)); ) {
      const data = await ask(my, over, next.box, next.zoom);
      if (over()) return;
      parts.came(next.piece, data);
    }
  }

  return {
    // The place is on screen. plan: {id, ring: the area's points, portals; for a large one todo: the portals with work
    // left, near: those of the nearest steps, both as keys, here: the open step, {portals, links}}; step: one of the
    // linking's; hand: the player asked. → whether it has started
    look(plan, { step = false, hand = false } = {}) {
      if (!plan?.portals.length) return false;
      const same = last?.id === plan.id;
      if (same && last.busy && !hand && (last.pieces ? !last.here : inZone(plan))) { last.plan = plan; return false; }
      const blind = last?.blind && agent()?.faction;
      if (!hand && same && step && last.pieces && !blind) {
        const { here } = plan, from = now() - PIECE_MS;
        if (!here || !(parts.frames(here.portals, from).length || parts.due(from, here.links).length)) return false;
        run(plan, false, here);
        return true;
      }
      if (hand ? pause.remaining() > 0 : same && (last.pieces ? last.version === parts.version : inZone(plan)) && !blind && now() - last.at < (step ? STEP_MS : FRESH_MS)) return false;
      run(plan, hand);
      return true;
    },
    // any load of the map: it may show what the check has missed
    seen(data) { parts?.seen(data); if (last && (mark(last, data) || last.pieces) && !last.busy) onChange(); },
    // both places are left, or the plan: what is asked for is dropped, and doesn't count
    stop() {
      if (last?.busy) { last.controller.abort(); last = null; }
    },
    // → {state: 'none' | 'busy' | 'full' | 'part' | 'failed' | 'wait', at, fresh, seen, of, missing: [names],
    // wait: ms, why: what for, or what has failed (api/budget.js), shownAt}. Of a large plan the state may be 'links': only the
    // portals of the far steps are left, and there are pieces: {seen, of} of its links, busy with progress: {done, of} and ready: the
    // nearest steps are known; near: the keys of the portals seen to, null: all of them
    status(plan) {
      const missing = new Set(last?.missing), player = agent();
      if (!player?.faction || last?.blind) missing.add('faction'); else if (!player.level) missing.add('level');
      // loaded since, by somebody's hand
      if (last && (keys.stock(STOCK_MS)?.at ?? -Infinity) > last.at - KEYS_MS) missing.delete('keys');
      if (!last || last.id !== plan?.id) return { state: 'none', at: 0, fresh: false, seen: 0, of: plan?.portals.length ?? 0, missing: [], wait: 0 };
      const { pieces: large, from } = last, checked = large ? plan.todo.filter((key) => parts.portal(key, from)).length : 0, near = !large || plan.near.every((key) => parts.portal(key, from));
      const seen = large ? checked : plan.portals.filter((p) => last.seen.has(p.key)).length, of = large ? plan.todo.length : plan.portals.length;
      const pieces = large ? parts.pieces(from) : null, links = large && pieces.seen === pieces.of;
      if (!near && !last.busy) missing.add('cards');
      const whole = seen === of && !missing.size && (!large || links);
      const pages = missing.has('keys') ? keys.wait() : 0; // a long inventory needs more room in the minute
      const wait = last.busy ? (last.held ? pause.remaining() : 0) : Math.max(pause.remaining(), pages), why = !wait ? last.why : pages > pause.remaining() ? 'limit' : pause.why();
      const state = last.busy ? 'busy' : whole ? 'full' : links && !missing.size ? 'links' : wait ? 'wait' : large ? (links && near ? 'links' : 'part') : ['failed', 'rate'].includes(last.zone) && seen < of ? 'failed' : 'part';
      const at = large && !last.busy ? looked.at : last.at;
      return { state, at, fresh: now() - at < FRESH_MS, ...(large && { pieces, near: last.all ? null : plan.near, ready: last.ready,
        progress: { done: last.done, of: Math.min(MOST, last.done - last.asking + last.left + parts.due(from, last.here?.links).length) } }), seen, of, missing: [...missing], wait, why, shownAt: shownAt() };
    },
  };
}

// ---- in words ----------------------------------------------------------------
export const clock = (at) => new Date(at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
const LACK = { keys: 'об инвентаре', items: 'об инвентаре', cards: 'о порталах', faction: 'о вашей фракции', level: 'о вашем уровне' };
export const WHY = { limit: 'Лимит запросов', server: 'Ошибка сервера', network: 'Нет связи с сервером' };
const HELD = { limit: 'лимит запросов. Продолжу', server: 'ошибка сервера. Повторю', network: 'нет связи. Повторю' };
export const inText = (ms) => (ms > 90_000 ? `${Math.ceil(ms / 60_000)} мин` : `${Math.ceil(ms / 1000)} с`);
// a request that can't be made now
export const pauseText = ({ why, wait }) => `${WHY[why ?? 'limit']}. Повторить можно через ${inText(wait)}`;
export const heldText = ({ why, wait }) => `Пауза: ${HELD[why ?? 'limit']} через ${inText(wait)}`;
// what the check has no word about
export function lackText(s) {
  const lack = [...new Set(s.missing.map((m) => LACK[m]))];
  return lack.length ? `нет данных ${lack.join(', ')}` : '';
}
export const piecesText = (n) => plural(n, 'участок', 'участка', 'участков');
export function checkText(s) {
  switch (s.state) {
    case 'none': return 'План ещё не проверен';
    case 'busy': return s.wait ? heldText(s) : s.progress ? `Проверяю: ${Math.max(1, s.progress.done)} из ${s.progress.of}` : 'Проверяю план…';
    case 'full': return `Проверено в ${clock(s.at)}` + (s.wait ? `. ${pauseText(s)}` : '');
    case 'failed': return `${WHY[s.why] ?? 'Проверить не удалось'}.` + (s.shownAt ? ` Показаны данные на ${clock(s.shownAt)}` : '');
    case 'wait': return pauseText(s);
    default: {
      const no = lackText(s);
      if (s.state === 'links') return `Линки проверены${no && `, ${no}`}. Резонаторы дальних порталов посмотрим, когда до них дойдёт очередь`;
      if (s.pieces) return `Проверено не всё: ${[s.pieces.seen < s.pieces.of && `${piecesText(s.pieces.seen)} из ${s.pieces.of}`, no].filter(Boolean).join(', ')}`;
      if (s.seen === s.of) return `Проверено не всё: ${no}`;
      return `Проверено не всё: ${plural(s.seen, 'портал', 'портала', 'порталов')} плана из ${s.of}. Остальные увидим, когда карта покажет эти места` + (no ? `. ${no[0].toUpperCase()}${no.slice(1)}` : '');
    }
  }
}
// what an empty list of problems means
export function clearText(s) {
  if (s.state !== 'full') return s.pieces ? 'Среди проверенного проблем нет' : 'Среди загруженного проблем нет';
  return s.fresh ? 'Проблем нет, план можно построить одному' : `На ${clock(s.at)} проблем не было`;
}
