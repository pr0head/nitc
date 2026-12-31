// The watching of «Небо» (sky-watch.js) at work: its requests, what it has noticed (sky-news.js), and how the player is told
// at whichever place of the plan is open. A trouble is one message, on the place that is open, unless that is «Небо», where it
// stands under «Новое». A message waits for the end of a drag or of a line half drawn. The first of what came sounds (state/chime.js).
//
// An hour of it ends with a question (sky-hour.js). A page loaded anew goes on with it: the tab's own storage keeps the feed and how much of
// the hour is left. A copy of the tab has that storage too, so what goes on is only what has been written while the page was leaving.
import { getActivity } from '../api/intel.js';
import { planPause } from '../api/budget.js';
import { preflightCooldown } from '../api/retry-after.js';
import { adaptEvent } from '../adapter/model.js';
import { bus } from '../state/bus.js';
import { me } from '../state/me.js';
import { prefs } from '../state/prefs.js';
import { forgetWatch, NEWS, readTab as read, WATCH, writeTab as write } from '../state/watch-memory.js';
import { coordKey, fieldTest, pointSetKey } from '../game/link-rules.js';
import { mapLinks } from './plan-steps.js';
import { plans } from './plans.js';
import { skyMarks } from './sky-ask.js';
import { createNews } from './sky-news.js';
import { cleanRecord, createSkyWatch, HOUR_MS, tabLock } from './sky-watch.js';
import { createHour } from './sky-hour.js';
import { createChime } from '../state/chime.js';
import { clock } from './plan-check.js';
import { createTrust } from './sky-trust.js';
import { endedText, newsTitle, OTHER_TAB, watchText } from './sky-words.js';
import { narrow, phone } from '../ui/phone.js';

const TOLD_MS = 8000, FIRST_MS = 10_000;
const ALIVE_MS = 30_000; // how often the tab writes that it is there
const WHO_MS = 10_000;   // so long a page loaded anew waits to learn who the player is before it goes on
const NAMES_MS = 8000;   // so long a message waits for the names of the ends of a link
const HELD_MS = 60_000; // a pause of the watching so long is told of at the other places

// parts, sight, ask: of draw-crosses.js; load(box, zoom, signal) → the map there, told to all; checking(): the check goes on;
// steps(): those of now or null; open(): the portal of the step open in the linking, its key; hands(): what the player has marked: throw → its record;
// lines(): the links of the plan as drawn; shown(): the plan is on screen; empty(): it has no links; place(): the one open; gesture(): a finger draws or drags;
// askNames(): the names of unnamed() are to be asked for; goSky(): «Небо» opens, the map stays; point(what): at that thing; compute(): what is known has changed; resumed(): the watching goes on after the page was loaded anew; repaint(line): only what is said, line: of the state alone; onLive(state): it is 'on', 'held' in a pause or off, null; dock: plan-dock.js
export function createLive({ parts, sight, ask, askNames = () => {}, load, checking, steps, open, hands, lines, shown, empty, place, gesture, goSky, point, compute, resumed, repaint, onLive = () => {}, dock, container }) {
  let name = '', near = [], how;    // the plan watched; its nearest steps; how: of the events on their way to the page
  let heard = [], told = [], till = 0; // [{kind, h | x}]: not told yet; in the message on screen, and till when
  let heardAt = 0, unnamed = []; // since when there is something to tell; the ends whose names it waits for
  let hinted = false, heldAt = 0, okAt = 0, asked = false, seenEnd = 0; // asked: the question of the hour is on screen; seenEnd: the end the player has read of
  let begun = false, wrote = 0, note = null; // begun: the plan has been on screen since the page was loaded; note: why it doesn't go on after that, {id: of the plan, other: another tab has it, or at: when it ended}
  const chime = createChime();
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
    return { events: (got.items ?? []).map(adaptEvent), after: got.after ?? '', more: !!got.more, older: !!got.next };
  }
  const trust = createTrust({ me: () => me.agent });
  const watch = createSkyWatch({
    parts, activity, load, pause: planPause, limited: () => preflightCooldown.why() === 'limit', away, checking, trusts: () => trust.ok, lock: tabLock(),
    plan: () => (idNow() != null && !empty() ? { id: idNow(), near } : null),
    crossed: sight.crossed, owns: (id) => lines().some((p) => p.spot === id), covered, onMap,
    // to all of the page, as its own are: «Линковка» takes its marks by them
    onEvents(events, what) { how = what; try { bus.emit('commEvents', events); } finally { how = undefined; } },
    onNamed: (it, what) => news.named(it, what),
    onGone: (id, at) => news.gone(id, at), // the steps are held against the same load next
    onBack: (b) => news.back(b),
    onStop: stopped, onChange() { light(watch.status()); repaint(); },
  });
  // ---- what the tab keeps ----
  // whose it is; another's is no use: the other faction is another one
  const whose = (x) => me.agent?.id ?? x?.who ?? null, alien = (x) => !!x?.who && !!me.agent && x.who !== me.agent.id;
  // how: 'here', the page is in sight; 'hidden'; 'left', it is being loaded anew or closed
  function remember(how) { wrote = Date.now(); if (watch.on) write(WATCH, { ...watch.record(), how, wrote, who: who = me.agent?.id ?? who }); }
  // a page on its way out is told to be hidden as well, after that: it has left all the same
  let leaving = false;
  addEventListener('pagehide', () => { leaving = true; if (watch.on) { remember('left'); news.leave(); } });
  let who = null, waits = null; // whose the watching is; waits: the timer, till the page knows who the player is
  function resume() {
    begun = true;
    if (me.agent || !read(WATCH)) goOn(); else waits = setTimeout(goOn, WHO_MS);
  }
  function another(ran = watch.on) {
    if (watch.on) { watch.stop(); watch.forgetStop(); }
    if (ran) say('Слежение остановлено: вы вошли под другим аккаунтом', TOLD_MS);
    note = who = null; heard = []; forgetWatch(); news.clear();
  }
  bus.on('agentLoaded', () => {
    if (waits) goOn();
    if (alien({ who }) || alien(read(NEWS))) another();
  });
  function goOn() {
    clearTimeout(waits); waits = null;
    const was = read(WATCH), kept = cleanRecord(was), t = Date.now();
    write(WATCH, null);
    if (alien(was)) { another(true); return; }
    who = typeof was?.who === 'string' ? was.who : null;
    if (!kept || kept.id !== idNow() || empty()) return;
    const goesOn = was.how === 'left' || (was.how === 'hidden' && document.wasDiscarded);
    if (!goesOn || t - kept.left > HOUR_MS) { if (was.how !== 'here') note = { id: kept.id, at: kept.left }; else if (t - was.wrote < 2 * ALIVE_MS) note = { id: kept.id, other: true }; return; }
    name = plans.active().name; hinted = true;
    news.begin(kept.id, { on: true });
    watch.start({ kept });
    remember('here');
    resumed();
  }

  const news = createNews({
    me: () => me.agent?.id ?? null, watch, ask, seenAt: { link: (id) => sight.world().seenAt(id), portal: sight.seenAt }, covered, crossed: sight.crossed,
    silent() { if (trust.lose()) repaint(); },
    byHand: (step) => { const marks = hands(); return step.links.some((e) => ['hand', 'sure'].includes(marks.get(e.id)?.state)); },
    stood: { get: skyMarks.stood, set: skyMarks.setStood }, kept: { get() { const x = read(NEWS); return alien(x) ? null : x; }, set: (x) => write(NEWS, x && { ...x, who: whose(read(NEWS)) }) }, onChange: () => repaint(),
  });

  // ---- what is said ----
  const say = (text, ms, button) => { told = []; dock.say('sky', { text, ...(button && { button }) }, ms); };
  // What is to be told of as it is now: not new any more, it goes; a link that has joined the loss of its portal is that loss; each once
  function current(list) {
    const { hurdles } = steps(), { lost } = news, all = new Map();
    for (const { kind, h, x } of list) {
      if (kind === 'hurdle') { const y = hurdles.find((z) => z.id === h.id); if (y && ask.isNew(y)) all.set(y.id, { kind, h: y }); continue; }
      const y = (kind === 'link' && lost.find((z) => z.id === x.id)) || lost.find((z) => z.kind === 'portal' && (kind === 'link' ? z.ids.some(([id]) => id === x.id) : z.key === x.key));
      if (y) all.set(y.key ?? y.id, { kind: y.kind, x: y });
    }
    return [...all.values()];
  }
  // several links of one portal, by the map alone: COMM may be about to tell that it was the portal
  const ofOne = (all) => all.length > 1 && all.every(({ kind, x }) => kind === 'link' && x.blind) && all[0].x.ends.some((p) => all.every(({ x }) => x.id.split('|').includes(coordKey(p))));
  // COMM takes all of a phone's screen: what is said waits under it
  const under = () => phone.matches && !!document.querySelector('.comm--open');
  function tell() {
    unnamed = [];
    if (!heard.length || away() || gesture() || under() || !steps()) return;
    if (place() === 'sky') { heard = []; return; }
    const now = steps(), fresh = current(heard), all = current([...(Date.now() < till ? told : []), ...heard]);
    if (ofOne(fresh) && Date.now() - heardAt < NAMES_MS && watch.readAt < heardAt) return;
    // a link the map has shown before COMM, a portal of the plan in a page just loaded: they are to be named first
    const { h, x } = all.length === 1 ? all[0] : {}, nameless = (h ? (h.field ? [] : h.ends) : x ? x.ends ?? [x.p] : []).filter((p) => !p.name);
    if (nameless.length && Date.now() - heardAt < NAMES_MS) { unnamed = nameless; askNames(); return; }
    heard = [];
    if (!all.length) return;
    say(newsTitle(now, all), TOLD_MS, { label: 'Показать', onClick() { point(all.at(-1)); goSky(); } });
    told = all; till = Date.now() + TOLD_MS;
  }
  const hush = () => { told = []; till = 0; dock.say('sky', null); };
  const hear = (list) => { if (list.length) { if (!heard.length) heardAt = Date.now(); heard.push(...list); chime.ring(); tell(); } };
  function stopped(why) {
    heard = []; write(WATCH, null);
    if (why === 'plan') { say(`Слежение за планом «${name}» остановлено`, TOLD_MS); watch.forgetStop(); }
    else if (why === 'empty') say('Слежение остановлено: в плане не осталось линков', TOLD_MS);
    else if (['other', 'legal', 'denied'].includes(why) && place() !== 'sky') say(endedText({ why }), TOLD_MS);
  }
  // what it takes for it to work, once it does
  function hint(s) {
    if (hinted || s.state !== 'on') return;
    hinted = true;
    say(narrow.matches || matchMedia('(pointer: coarse)').matches ? 'Слежение работает, пока экран включён и план на виду' : 'Держите карту на виду: в скрытой вкладке слежение на паузе', FIRST_MS);
  }
  // a long pause, once: till something is answered, however often it is asked for meanwhile
  function held(s) {
    if (s.state !== 'held') { if (s.at !== okAt) heldAt = 0; return; }
    okAt = s.at;
    heldAt ||= Date.now();
    if (heldAt > 0 && Date.now() - heldAt >= HELD_MS && place() !== 'sky' && !gesture()) { heldAt = -1; say(watchText(s).replace(/^Пауза/, 'Слежение на паузе'), TOLD_MS); }
  }

  // whether it goes on is to be seen at every place: 'on', 'held' or null
  let lit = null;
  function light({ state }) { const now = !watch.on ? null : state === 'held' ? 'held' : 'on'; if (now !== lit) onLive(lit = now); }

  // ---- the hour ----
  const hour = createHour({ container, onMore() { chime.wake(); watch.more(); if (watch.on) remember('here'); ofHour(); repaint(); }, onStop() { watch.stop(); ofHour(); repaint(); }, onClose() { seenEnd = watch.status().stopped?.at ?? 0; ofHour(); } });
  function ofHour() {
    const { ask, stopped: end } = watch.status(), over = end?.why === 'hour' && end.id === idNow() && end.at !== seenEnd ? end.at : 0;
    if (ask != null && !asked && !away()) chime.ring();
    asked = ask != null;
    hour.show(shown() ? { ask, stoppedAt: over } : {});
  }

  function tick() {
    watch.tick();
    ofHour();
    if (watch.on && !document.hidden && Date.now() - wrote > ALIVE_MS) remember('here');
    hear(news.tick());
    tell();
    const s = watch.status();
    hint(s); held(s); light(s);
    if (watch.on) repaint(true);
  }
  setInterval(tick, 1000);
  document.addEventListener('visibilitychange', () => { leaving &&= document.hidden; tick(); remember(leaving ? 'left' : document.hidden ? 'hidden' : 'here'); });
  addEventListener('pageshow', () => { leaving = false; if (!document.hidden) remember('here'); });
  for (const what of ['click', 'keydown', 'touchend']) addEventListener(what, () => { if (watch.on && chime.asleep) { chime.wake(); repaint(true); } }, true);
  addEventListener('online', () => watch.retry());
  bus.on('planForked', ({ from, to, moved }) => { if (moved) { watch.rename(from, to); news.rename(from, to); } });
  bus.on('linkRunProgress', () => { if (watch.on) watch.stir(); });

  return {
    watch, news, hour,
    start() {
      if (empty()) return false;
      clearTimeout(waits); waits = null;
      name = plans.active().name;
      note = null; chime.wake();
      news.begin(idNow());
      watch.start();
      if (!prefs.skyTried) prefs.set({ skyTried: true });
      remember('here');
      compute(); // what stands now is what may fall
      return true;
    },
    stop: () => watch.stop(),
    // Events of COMM, whoever has asked for them → whether the steps are to be held against them
    hear(events) {
      const trusted = trust.ok;
      trust.hear(events);
      if (!trusted && trust.ok) repaint();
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
    // the plan is shown or hidden; a deleted one has nothing to be told of
    turn(on) {
      if (on && !begun) resume();
      const works = watch.on && !['rest', 'stopped'].includes(watch.status().state);
      tick();
      if (!on && works && plans.active()) say('Слежение на паузе, пока план скрыт', 5000);
    },
    // «Небо» has opened: what a message tells stands there, and it opens at the last of it
    entered() {
      const last = heard.at(-1) ?? (Date.now() < till ? told.at(-1) : null);
      if (last) point(last);
      heard = unnamed = []; if (told.length) hush();
    },
    get unnamed() { return unnamed; },
    // as of when the map is known, see knownAt() of sky-watch.js
    knownAt: watch.knownAt,
    get on() { return watch.on; },
    // whether it was ever switched on here
    get tried() { return prefs.skyTried; },
    // a stretch of COMM isn't known; what the map alone may show, and in how long: {blind: COMM doesn't tell of the other faction's links, missed, ms}, null
    get missed() { return watch.on && watch.status().missed; },
    get slow() { const { trusted, missed } = watch.status(); return watch.on && (!trusted || missed) ? { blind: !trusted, missed, ms: watch.roundMs } : null; },
    get flood() { return watch.on && watch.status().flood; },
    // the line of the state, null: the check has the word
    text(options) {
      if (!watch.on && note?.id === idNow()) return note.other ? OTHER_TAB : `Слежение остановлено в ${clock(note.at)}`;
      const s = watch.status();
      return s.state === 'on' && chime.asleep ? '● Слежу. Звук включится после касания' : watchText(s, options);
    },
    // null: the browser has none
    get sound() { return chime.able ? chime.on : null; },
    mute() { chime.toggle(); repaint(true); },
  };
}
