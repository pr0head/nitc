// The check as it was at f019ccf, before a plan could be looked at in parts: what it cost is held against now
// The check of the plan, one for «Земля» and «Линковка»: the map around the plan
// loaded whole, then what the plan makes ask for — the keys, the cards of the
// portals whose range or slots are in doubt, the items. And what is said of it. No
// DOM here, and the requests are the caller's (draw-crosses.js).
//
// It runs by itself when a place that needs it opens, not more often than once in two
// minutes, a failed one too. Whole is a check that got all it needed; fresh, one of
// the last two minutes: only then "no problems" may be said for certain. A portal is
// checked once it was in a load with nothing left out, whichever load that was.
import { areaCovered } from '../../src/plugins/area-snapshot.js';
import { plural } from '../../src/plugins/plan-format.js';

export const FRESH_MS = 120_000;        // a check is fresh, and isn't repeated by itself
const STEP_MS = 600_000;                // at a step of the linking
const KEYS_MS = 120_000;                // the keys loaded that lately are not loaded again
export const STOCK_MS = 600_000;        // the keys count that long

// zone(points, {refresh, signal}) → as the loader of area-snapshot.js; recount(data):
// the steps anew, with what it brought; wants() → {keys, cards: [portal ids], items}: what the plan needs now;
// keys: state/keys.js; cards(ids, signal, again) → how many came, again: not from what is kept; items(signal): throws if
// they didn't; pause: api/budget.js; agent() → {faction, level} or null, who(): asks who it is; shownAt(): the
// time of the last load of the map
export function createPlanCheck({ zone, recount, wants, keys, cards, items, pause, agent, who = async () => {}, shownAt = () => 0, onChange, now = () => Date.now() }) {
  let last = null; // {id, at, busy, controller, seen, zone: status, missing}
  let timer;

  const inZone = (plan) => !!last && last.id === plan.id && plan.portals.every((p) => last.asked.has(p.key) || last.seen.has(p.key));
  function mark(run, data) {
    let news = false;
    for (const p of run.portals) if (!run.seen.has(p.key) && areaCovered([p], data)) { run.seen.add(p.key); news = true; }
    return news;
  }

  async function run(plan, refresh) {
    last?.controller?.abort();
    const controller = new AbortController(), { signal } = controller;
    const my = last = { id: plan.id, at: now(), busy: true, controller, portals: plan.portals, asked: new Set(plan.portals.map((p) => p.key)),
      seen: new Set(), zone: null, missing: new Set(), blind: !agent()?.faction }; // blind: whose the agent is wasn't known
    const over = () => last !== my || signal.aborted;
    onChange();
    // the start of the app may have failed to learn it
    const told = my.blind && pause.canStart() ? who().catch((error) => pause.note(error)) : null;
    let got;
    try { got = await zone([...plan.ring, ...plan.portals], { refresh, signal }); } catch { got = { status: 'failed' }; }
    await told;
    if (over()) return;
    my.blind = !agent()?.faction;
    my.zone = got.status;
    if (got.data) { mark(my, got.data); recount(got.data); }
    my.why = got.why ?? null;
    if (got.status !== 'rate' && !got.wait) {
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
    my.busy = false;
    clearTimeout(timer);
    timer = setTimeout(onChange, FRESH_MS + 50); // it is fresh no more
    timer.unref?.();
    recount();
    onChange();
  }

  return {
    // The place is on screen. plan: {id, ring: the area's points, portals}; step: one of the
    // linking's; hand: the player asked. → whether it has started
    look(plan, { step = false, hand = false } = {}) {
      if (!plan?.portals.length) return false;
      const same = last?.id === plan.id;
      if (same && last.busy && !hand && inZone(plan)) return false;
      if (hand ? pause.remaining() > 0 : same && inZone(plan) && !(last.blind && agent()?.faction) && now() - last.at < (step ? STEP_MS : FRESH_MS)) return false;
      run(plan, hand);
      return true;
    },
    // any load of the map: it may show what the check has missed
    seen(data) { if (last && mark(last, data) && !last.busy) onChange(); },
    // both places are left, or the plan: what is asked for is dropped, and doesn't count
    stop() {
      if (last?.busy) { last.controller.abort(); last = null; }
    },
    // → {state: 'none' | 'busy' | 'full' | 'part' | 'failed' | 'wait', at, fresh, seen, of, missing: [names],
    // wait: ms, why: what for, or what has failed (api/budget.js), shownAt}
    status(plan) {
      const missing = new Set(last?.missing), player = agent();
      if (!player?.faction || last?.blind) missing.add('faction'); else if (!player.level) missing.add('level');
      // loaded since, by somebody's hand
      if (last && (keys.stock(STOCK_MS)?.at ?? -Infinity) > last.at - KEYS_MS) missing.delete('keys');
      if (!last || last.id !== plan?.id) return { state: 'none', at: 0, fresh: false, seen: 0, of: plan?.portals.length ?? 0, missing: [], wait: 0 };
      const seen = plan.portals.filter((p) => last.seen.has(p.key)).length, of = plan.portals.length;
      const whole = seen === of && !missing.size;
      const pages = missing.has('keys') ? keys.wait() : 0; // a long inventory needs more room in the minute
      const wait = last.busy ? 0 : Math.max(pause.remaining(), pages), why = !wait ? last.why : pages > pause.remaining() ? 'limit' : pause.why();
      const state = last.busy ? 'busy' : whole ? 'full' : wait ? 'wait' : ['failed', 'rate'].includes(last.zone) && seen < of ? 'failed' : 'part';
      return { state, at: last.at, fresh: now() - last.at < FRESH_MS, seen, of, missing: [...missing], wait, why, shownAt: shownAt() };
    },
  };
}

// ---- in words ----------------------------------------------------------------
const clock = (at) => new Date(at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
const LACK = { keys: 'об инвентаре', items: 'об инвентаре', cards: 'о порталах', faction: 'о вашей фракции', level: 'о вашем уровне' };
const WHY = { limit: 'Лимит запросов', server: 'Ошибка сервера', network: 'Нет связи с сервером' };
const waitText = (ms) => 'Повторить можно через ' + (ms > 90_000 ? `${Math.ceil(ms / 60_000)} мин` : `${Math.ceil(ms / 1000)} с`);
// a request that can't be made now
export const pauseText = ({ why, wait }) => `${WHY[why ?? 'limit']}. ${waitText(wait)}`;
export function checkText(s) {
  switch (s.state) {
    case 'none': return 'План ещё не проверен';
    case 'busy': return 'Проверяю план…';
    case 'full': return `Проверено в ${clock(s.at)}` + (s.wait ? `. ${pauseText(s)}` : '');
    case 'failed': return `${WHY[s.why] ?? 'Проверить не удалось'}.` + (s.shownAt ? ` Показаны данные на ${clock(s.shownAt)}` : '');
    case 'wait': return pauseText(s);
    default: {
      const lack = [...new Set(s.missing.map((m) => LACK[m]))], no = lack.length ? `нет данных ${lack.join(', ')}` : '';
      if (s.seen === s.of) return `Проверено не всё: ${no}`;
      return `Проверено не всё: ${plural(s.seen, 'портал', 'портала', 'порталов')} плана из ${s.of}. Остальные увидим, когда карта покажет эти места` + (no ? `. ${no[0].toUpperCase()}${no.slice(1)}` : '');
    }
  }
}
// what an empty list of problems means
export function clearText(s) {
  if (s.state !== 'full') return 'Среди загруженного проблем нет';
  return s.fresh ? 'Проблем нет, план можно построить одному' : `На ${clock(s.at)} проблем не было`;
}
