// The watching of «Небо» (sky-watch.js) at work: its requests, what it has noticed (sky-news.js), and how the player is told
// at whichever place of the plan is open. A trouble is one message, on the place that is open, unless that is «Небо», where it
// stands among the questions. A message waits for the end of a drag or of a line half drawn.
import { getActivity } from '../api/intel.js';
import { planPause } from '../api/budget.js';
import { preflightCooldown } from '../api/retry-after.js';
import { adaptEvent } from '../adapter/model.js';
import { bus } from '../state/bus.js';
import { me } from '../state/me.js';
import { coordKey, fieldTest, pointSetKey } from '../game/link-rules.js';
import { mapLinks } from './plan-steps.js';
import { plans } from './plans.js';
import { skyMarks } from './sky-ask.js';
import { createNews } from './sky-news.js';
import { createSkyWatch, tabLock } from './sky-watch.js';
import { newsTitle, OTHER_TAB, watchText } from './sky-words.js';
import { narrow } from '../ui/phone.js';

const TOLD_MS = 8000, FIRST_MS = 10_000;
const HELD_MS = 60_000; // a pause of the watching so long is told of at the other places

// parts, sight, ask: of draw-crosses.js; load(box, zoom, signal) → the map there, told to all; checking(): the check goes on;
// steps(): those of now or null; open(): the portal of the step open in the linking, its key; hands(): what the player has marked: throw → its record;
// lines(): the links of the plan as drawn; shown(): the plan is on screen; empty(): it has no links; place(): the one open; gesture(): a finger draws or drags;
// goSky(): «Небо» opens, the map stays; point(what): to that question; compute(): what is known has changed; repaint(line): only what is said, line: of the state alone; dock: plan-dock.js
export function createLive({ parts, sight, ask, load, checking, steps, open, hands, lines, shown, empty, place, gesture, goSky, point, compute, repaint, dock }) {
  let name = '', near = [], how;    // the plan watched; its nearest steps; how: of the events on their way to the page
  let heard = [], told = [], till = 0; // [{kind, h | x}]: not told yet; in the message on screen, and till when
  let hinted = false, heldAt = 0;
  const idNow = () => plans.active()?.id ?? null;
  const away = () => document.hidden || !shown();

  // ---- what is on the map now ----
  let of = null, up = new Set();
  function onMap(id) {
    const world = sight.world();
    if (world !== of) { of = world; up = new Set([...mapLinks(world).map((q) => q.key), ...world.fields.map((f) => pointSetKey(f.v))]); }
    return up.has(id);
  }
  // the portals with throws left that a field over them would bar
  const covered = (vertices) => { const inside = fieldTest(vertices), from = new Map((steps()?.throws ?? []).map((e) => [e.from.key, e.from])); return [...from.values()].filter(inside); };

  // ---- the watching ----
  async function activity(box, after, signal) {
    const got = await getActivity(box, after ? { after } : {}, signal);
    return { events: (got.items ?? []).map(adaptEvent), after: got.after ?? '', more: !!got.more };
  }
  const watch = createSkyWatch({
    parts, activity, load, pause: planPause, limited: () => preflightCooldown.why() === 'limit', away, checking, lock: tabLock(),
    plan: () => (idNow() != null && !empty() ? { id: idNow(), near } : null),
    crossed: sight.crossed, owns: (id) => lines().some((p) => p.spot === id), covered, onMap,
    // to all of the page, as its own are: «Линковка» takes its marks by them
    onEvents(events, what) { how = what; try { bus.emit('commEvents', events); } finally { how = undefined; } },
    onNamed: (it, what) => news.named(it, what),
    onGone(id, at) { news.gone(id, at); compute(); },
    onBack: (b) => news.back(b),
    onStop: stopped, onChange: () => repaint(),
  });
  const news = createNews({
    me: () => me.agent?.id ?? null, watch, ask, seenAt: { link: (id) => sight.world().seenAt(id), portal: sight.seenAt }, covered, crossed: sight.crossed,
    byHand: (step) => { const marks = hands(); return step.links.some((e) => ['hand', 'sure'].includes(marks.get(e.id)?.state)); },
    stood: { get: skyMarks.stood, set: skyMarks.setStood }, onChange: () => repaint(),
  });

  // ---- what is said ----
  const say = (text, ms, button) => { told = []; dock.say('sky', { text, ...(button && { button }) }, ms); };
  const isOpen = ({ kind, h, x }) => (kind === 'hurdle' ? !!steps()?.hurdles.some((y) => y.id === h.id && ask.isOpen(y)) : news.lost.some((y) => (kind === 'link' ? y.id === x.id : y.key === x.key)));
  function tell() {
    if (!heard.length || away() || gesture() || !steps()) return;
    if (place() === 'sky') { heard = []; return; }
    const now = steps(), all = [...(Date.now() < till ? told : []), ...heard].filter(isOpen).map((it) => (it.h ? { ...it, h: now.hurdles.find((h) => h.id === it.h.id) } : it));
    heard = [];
    if (!all.length) return;
    say(newsTitle(now, all), TOLD_MS, { label: 'Что делать', onClick() { hush(); point(all.at(-1)); goSky(); } });
    told = all; till = Date.now() + TOLD_MS;
  }
  const hush = () => { told = []; till = 0; dock.say('sky', null); };
  const hear = (list) => { if (list.length) { heard.push(...list); tell(); } };
  function stopped(why) {
    heard = [];
    if (why === 'plan') { say(`Слежение за планом «${name}» остановлено`, TOLD_MS); watch.forgetStop(); }
    else if (why === 'empty') say('Слежение остановлено: в плане не осталось линков', TOLD_MS);
    else if (why === 'other' && place() !== 'sky') say(OTHER_TAB, TOLD_MS);
  }
  // a long pause, once
  function held(s) {
    if (s.state !== 'held') { heldAt = 0; return; }
    heldAt ||= Date.now();
    if (heldAt > 0 && Date.now() - heldAt >= HELD_MS && place() !== 'sky' && !gesture()) { heldAt = -1; say(`Слежение: ${watchText(s).replace(/^./, (c) => c.toLowerCase())}`, TOLD_MS); }
  }

  function tick() {
    watch.tick();
    hear(news.tick());
    tell();
    held(watch.status());
    if (watch.on) repaint(true);
  }
  setInterval(tick, 1000);
  document.addEventListener('visibilitychange', tick);
  addEventListener('online', () => watch.retry());
  bus.on('planForked', ({ from, to, moved }) => { if (moved) { watch.rename(from, to); news.rename(from, to); } });
  bus.on('linkRunProgress', () => { if (watch.on) watch.stir(); });

  return {
    watch, news,
    start() {
      if (empty()) return false;
      name = plans.active().name;
      news.begin(idNow());
      watch.start();
      compute(); // what stands now is what may fall
      if (!hinted) say(narrow.matches || matchMedia('(pointer: coarse)').matches ? 'Слежение работает, пока экран включён и план на виду' : 'Держите карту на виду: в скрытой вкладке слежение на паузе', FIRST_MS);
      hinted = true;
      return true;
    },
    stop: () => watch.stop(),
    // Events of COMM, whoever has asked for them → whether the steps are to be held against them
    hear(events) {
      if (how !== undefined) { news.hear(events, how); return true; }
      const fresh = watch.hear(events), known = new Set(fresh);
      if (fresh.length) news.hear(fresh, 'news');
      news.hear(events.filter((e) => !known.has(e)));
      return fresh.length > 0;
    },
    // the plan open now, before it is counted: another one ends the watching at once
    follow() { if (watch.on) { const { id } = watch.record(); if (id !== idNow()) watch.tick(); else name = plans.active().name; } },
    // The steps of now and what they were counted from, after ask.update()
    update(what) {
      const s = what.now.steps.filter((x) => !x.done), key = open();
      near = [...new Set([key, ...s.map((x) => x.portal.key ?? coordKey(x.portal))].filter(Boolean))].slice(0, 3);
      hear(news.update(what));
    },
    // the plan is shown or hidden
    turn(on) {
      const works = watch.on && !['rest', 'stopped'].includes(watch.status().state);
      tick();
      if (!on && works) say('Слежение на паузе, пока план скрыт', 5000);
    },
    // «Небо» has opened: what a message has told stands there
    entered() { heard = []; if (told.length) hush(); },
    // as of when the map is known, see knownAt() of sky-watch.js
    knownAt: watch.knownAt,
    get on() { return watch.on; },
    get flood() { return watch.on && watch.status().flood; },
    // the line of the state, null: the check has the word
    text: (options) => watchText(watch.status(), options),
  };
}
