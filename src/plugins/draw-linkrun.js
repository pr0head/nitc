// Link run: the plan's steps (plan-steps.js) walked on the ground, the «Линковка»
// place. It shows one step: its portal, what to do there as a list of tasks — flip it,
// take it, take it down, take keys, throw — how far it is and the route there, what has
// to be done before. The map rings the step's portal, marks its links still to throw,
// the next portal, and every link done.
//
// Progress comes by itself: a link of the player's side seen on the map or in COMM
// since the run started (link_create) is done, a task the map asks for no more too; a
// link destroyed is undone. The player may be ahead of the map and mark a task by a
// press, the same press takes it back; a throw the map goes on not to show is asked
// about (link-walk.js). "Проверить ещё раз" loads the map and COMM now, the keys too, see KEYS_GAP_MS.
// Each step brings the map to its portal, at a zoom showing every portal. A step done
// stays half a second to be seen so, then the next one not done opens. Since the
// throws are read from the map, everybody with the same plan sees the same progress.
//
// A throw that can't be made has its way out under it: run-fail.js. What is chosen
// there is an edit of the plan, as at «Шаги», and the linking goes on by it.
//
// The marks are kept from the first place of the plan opened, whichever it is, and
// while the plan is open: with another place on screen or the plan hidden they are
// taken all the same, and the plan may be edited meanwhile (link-walk.js keeps
// the marks and finds the step to come back to). The map moves only while this
// place is open.
//
// The head of the dock is the step's: its number, portal, count; a dot when there is
// something to read. It stays when the panel is folded.
//
// The marks are kept per plan (state/plan-marks.js), so a reload or a plan switch keeps
// the count; another tab's are taken over as they come.
import L from 'leaflet';
import { bus } from '../state/bus.js';
import { keys } from '../state/keys.js';
import { me } from '../state/me.js';
import { photoMarks } from '../state/photo-marks.js';
import { MARK_KEYS, planMarks } from '../state/plan-marks.js';
import { MAP } from '../config.js';
import { plans } from './plans.js';
import { recipeReader, zonePoints, zonesOf } from './plan-recipe.js';
import { distanceM, geodesicPath } from '../map/geo.js';
import { planPause } from '../api/budget.js';
import { myPosition } from '../ui/locate.js';
import { esc } from '../ui/esc.js';
import { numberPins } from './draw-linkplan.js';
import { changeText, costText, fieldsText, isBetter, lostIn, nameOf, pathText, quoted, taskText } from './plan-steps.js';
import { plural } from './plan-format.js';
import { virusName } from './plan-problems.js';
import { checkText, STOCK_MS, tellsPause } from './plan-check.js';
import { ROUND_MOST, goRound } from './plan-ways.js';
import { dropOrder, roundGone } from './plan-edits.js';
import { createWalk, readTasks, thrownOf } from './link-walk.js';
import { createKeeper } from './walk-keeper.js';
import { createNext } from './run-next.js';
import { createActs } from './run-acts.js';
import { createPresses, findPressed, findStep, markOf } from './run-presses.js';
import { askHtml, brokenHtml, btn, emptyHtml, photoHtml, sayHtml, waitHtml } from './run-html.js';
import { mapPins } from './map-pins.js';
import { createFail } from './run-fail.js';
import { pauseUntil, tickPauses } from './pause-line.js';
import { traceLine, zoneOutlines } from './plan-trace.js';
import { ROUND_NO, badOf, heldUp, jobWords, lateText, lostText, nextText, roundText, throwWords } from './run-words.js';

const RING = '#ff8c1a', DONE = '#3fca4a';
const WALK_M = 2000; // closer than this the route is on foot
const RECORD = 100; // characters a mark takes in the storage, or more
const SEEN_MS = 500; // a step is seen done that long
const KEYS_GAP_MS = 30_000; // «Проверить ещё раз» asks for the keys so often: they are several requests
const TURN_MS = 250; // the page has its new size that long: the map and the panel have theirs
const TURN_EDGE = 24; // px from the edge of the free part of the map, not to have half of its ring

// the done links of the plan on screen (for the steps list), and their reset
export const doneTasks = () => readTasks(planMarks.tasks(plans.active()?.id));
export const doneLinks = () => thrownOf(planMarks.get(plans.active()?.id), doneTasks());
export function resetDone() {
  planMarks.forget(plans.active()?.id);
  bus.emit('linkRunReset');
}

// goTo(place): the player is sent to another place; zone(points, {refresh, signal}): the
// loader of the plan's area, around(points): of what lies around these; items(),
// askItems(): the inventory by kinds; onStep(), onCheck(): the player is at another step,
// asks for the check; recount(): the steps anew, now; news(): the same, but the player doesn't wait for it; keep(hurdles, alone): «Оставить» in «Не получается», see plan-raze.js; trouble(error): something couldn't be worked
// out, broken() of what is returned comes of it; price(what, done(price)): see plan-prices.js; seen(): the map has shown all of the plan's place;
// wantsPhoto(key): the portal needs a new photo
export function createRun({ map, engine, ov, markerPane, dock, goTo, zone, around, items, askItems, onStep, onCheck, recount, news, keep, trouble, price, seen, wantsPhoto }) {
  const layer = L.layerGroup(), numbers = mapPins({ pane: markerPane });
  const el = document.createElement('div'), head = document.createElement('div');
  el.className = 'lr-body'; head.className = 'lr-head';
  const walk = createWalk({ load: (id) => planMarks.get(id), loadTasks: (id) => planMarks.tasks(id), save: planMarks.save, loadHold: planMarks.hold, saveHold: planMarks.saveHold,
    team: () => me.agent?.faction ?? null, owing: () => keeper.owing() });
  const keeper = createKeeper({ walk, onNews: () => { if (walk.wiped) presses.clear(); if (shown && lp) paint(); bus.emit('linkRunProgress'); } });
  // now: the steps of the plan with their tasks (plan-steps.js), input: what they are
  // counted from, lp: its links
  let shown = false, now = null, input = null, lp = null, idx = 0, checked = null;
  let reloading = false, edited = false, entering = false;
  let behind = false; // the steps are those of before, the ones of now are being counted
  // the walk has just begun and the plan isn't checked yet: what the check brings may
  // put another step first. Over with the first mark or the player's own move
  let early = false, tapped = false, entered = null; // entered: the plan this place has been opened with
  let untold = false; // it has never been opened with this plan before: the player knows of no steps that could change
  let later = null, left = null;             // the next step on its way; the throw put off or left out just now
  // the look at the area; the rest being counted anew; what came of it or of «Проверить ещё раз», a text or a pause
  let request = null, working = false, report = '', mapless = false, patience = null, keysAsked = false; // mapless: it is of a load that failed; keysAsked: by the player, at this step
  let strayId = null, strayIn = '';          // the wrong link shown on the map, and the part of it that was free then
  dock.add('run', { el, title: 'Линковка', head, onFold: () => fail.close() });

  const guard = (fn) => (e) => { try { fn(e); } catch (error) { trouble(error); } };
  const steps = () => now?.steps ?? [];
  const ahead = createNext(); // «Дальше»

  // ---- the marks, whatever place is open ----
  // A mark is shown at once, what comes of it once it is counted, after the page has shown the mark
  function after(does) {
    behind = true;
    const count = () => { does?.(); if (shown) news(); };
    if (document.hidden) setTimeout(count); else requestAnimationFrame(() => setTimeout(count));
    tick();
  }
  const acts = createActs({ walk, plans, dock, keys, recount, after });
  function took({ got }) {
    acts.count();
    if (got) early = false;
    return got;
  }
  const see = (data) => walk.on && !!data && took(walk.seeMap(data));
  bus.on('mapData', (data) => { reloading = false; if (mapless) { mapless = false; report = ''; } if (!shown && see(data)) bus.emit('linkRunProgress'); });
  bus.on('commEvents', (events) => { if (walk.on && took(walk.seeComm(events))) bus.emit('linkRunProgress'); });
  // another tab writes several keys, each with an event of its own: they are read together
  addEventListener('storage', (e) => { if (e.key == null || MARK_KEYS.includes(e.key)) keeper.soon(true); });
  // away, the page may have missed them
  addEventListener('pageshow', () => keeper.soon());
  document.addEventListener('visibilitychange', () => { if (document.hidden) presses.flush(); else keeper.soon(); });
  addEventListener('pagehide', () => { presses.flush(); keeper.flush(); });
  // there may be room now
  for (const freed of ['plansChanged', 'gpsTracksChanged']) bus.on(freed, () => { if (walk.full) keeper.soon(); });
  const redrawn = (shapes) => walk.edit(shapes, plans.active()?.route);
  bus.on('drawChanged', redrawn);
  bus.on('drawSettled', redrawn);
  bus.on('routeChanged', () => redrawn(plans.active()?.shapes ?? []));
  bus.on('drawLoad', (shapes) => {
    if (walk.on && plans.active()?.id !== walk.planId) stop(); else redrawn(shapes);
  });
  // the plan walked goes on under a new id: so does the walk. Its marks may be
  // only here, if another tab deleted the plan with them
  bus.on('planForked', ({ from, to, moved }) => { if (moved && walk.on && walk.planId === from) walk.rename(to); });
  // progress reset (here or from the steps list): back to the first step
  bus.on('linkRunReset', () => {
    if (!walk.on) return;
    presses.clear(); fail.close();
    walk.reset(); idx = 0;
    if (shown) { recount(); go(0); }
  });
  bus.on('keysChanged', () => { if (shown && lp) paint(); });

  // ---- by the player's hand ----
  // What waits for the steps of now (run-presses.js): the marks and all that is counted by the steps
  const presses = createPresses({ ready: () => !behind, mark: guard(mark), act: guard((x) => { if (now) x.act(); }), recount,
    mine: () => plans.active()?.id === walk.planId, slow(is) { slowNote.hidden = !is; } });
  const slowNote = document.createElement('p');
  slowNote.className = 'lr-slow'; slowNote.hidden = true; slowNote.textContent = 'Считаю план…';
  slowNote.setAttribute('role', 'status');
  // x: a task or a throw, {key, throws, on, when it was pressed, size: of its record}
  function mark(x) {
    const got = now && findPressed(steps(), walk, x);
    if (!got) { tick(); return; }
    early = false;
    const { s, ...what } = got;
    if (!acts.press(what, s, now, x.when)) tick();
  }
  function answer(id, yes) {
    acts.answer(id, yes);
    const i = yes ? -1 : steps().findIndex((s) => s.todo.some((e) => e.id === id));
    if (i >= 0) go(i);
  }

  // ---- edits of the plan ----
  // left: the throw put off or left out
  function edit(change, text, { keep = false, left: id = null } = {}) {
    left = id;
    acts.edit(input.shapes, change, text, { keep });
  }
  // the whole area of the plan, loaded now → {data} or {no: why not}
  async function look() {
    request?.abort();
    const mine = request = new AbortController(), id = walk.planId;
    const got = await zone([...zonePoints(planRecipe()), ...lp.portals], { refresh: true, signal: mine.signal }).catch(() => ({ status: 'failed' }));
    if (request === mine) request = null;
    if (!shown || walk.planId !== id || mine.signal.aborted) return { no: '' };
    recount();
    if (got.status === 'ready') return { data: got.data };
    if (got.wait) return { no: pauseUntil(got) };
    return { no: got.status === 'incomplete' ? ROUND_NO.incomplete : 'Не удалось обновить карту. Порядок не изменён' };
  }
  async function recalculate() {
    if (working || !lp) return;
    fail.close();
    if (lp.links.length > ROUND_MOST) { report = ROUND_NO.long; paint(); return; }
    working = true; report = ''; paint();
    try {
      const got = await look();
      working = false;
      if (!shown || !lp) return;
      const way = got.data ? goRound(input, now, got.data) : null;
      if (way?.change) edit(way.change, `Остаток пересчитан, ${changeText(way.fields)}${lateText(way.late)}`, { keep: true });
      else report = way ? ROUND_NO[way.why] : got.no;
      paint();
    } catch (error) { working = false; if (shown) trouble(error); }
  }
  // The list goes round a link that is gone: what the app's own order would give, {now: the steps it was counted by,
  // gone, cost}, and the way back to it. → true: there was an offer, and it is over
  let offer = null;
  function weighBack() {
    const gone = now && seen() ? roundGone(input, now) : null;
    if (!gone) { const had = offer; offer = null; return !!had; }
    if (offer?.now === now) return false;
    // the price of before stands until the new one is there
    const mine = offer = { now, gone, cost: offer?.cost ?? null };
    price({ order: true }, (cost) => { mine.cost = cost; if (offer === mine && shown && lp) paint(); });
    return false;
  }
  const backHtml = () => (offer?.cost && isBetter(offer.cost) ? `<div class="lr-beside"><p>${esc(roundText(offer.gone))}</p></div><div class="pg-row lr-rest">${btn('unorder', `${offer.gone.auto ? 'Вернуть прежний порядок' : 'Сбросить порядок'} · ${costText(offer.cost)}`)}</div>` : '');
  function unorder() {
    const cost = offer?.cost;
    if (cost) edit(dropOrder(input), `Порядок перестроен: ${costText(cost)}`, { keep: true });
  }
  // whether the load of the map on screen shows the step's links
  const inView = (p) => map.getZoom() >= MAP.minPortalZoom && map.getBounds().contains([p.lat, p.lng]);
  function refresh() {
    reloading = true; report = ''; mapless = false; paint();
    engine.load(); bus.emit('commPoll');
    const st = steps()[idx];
    if (st && !inView(st.portal)) around([st.portal, ...st.links.map((e) => e.to)]).then(() => { if (shown) news(); }, () => {});
    if (now?.throws.length) { keysAsked = true; keys.ask({ gap: KEYS_GAP_MS }); if (keys.failed) paint(); }
    if (checked?.state !== 'busy' && !checked?.wait) onCheck();
    clearTimeout(patience);
    patience = setTimeout(() => { if (reloading) failed('Карта не отвечает. Попробуйте ещё раз'); }, 15000);
  }
  // the load asked for has failed: why, and when it can be asked again
  function failed(why) {
    reloading = false; mapless = true; report = why;
    if (shown && lp) paint();
  }
  bus.on('mapFailed', () => {
    if (reloading) failed(planPause.canStart() ? 'Карта не обновилась. Попробуйте ещё раз' : pauseUntil({ why: planPause.why(), wait: planPause.remaining() }));
  });
  setInterval(() => { if (shown && !document.hidden) tickPauses(el); }, 1000);
  const fail = createFail({ edit, look, items, askItems, refresh, keep, onChange: () => { if (shown && lp) paint(); } });

  // ---- the panel ----
  const planRecipe = recipeReader(plans.active);
  const picking = () => document.activeElement?.tagName === 'SELECT' && el.contains(document.activeElement);
  let late = false; // there is something to show once the list under the finger is closed
  function paint() { try { draw(); } catch (error) { trouble(error); } }
  function draw() {
    const s = steps();
    if (!s.length) { empty(); return; }
    if (picking()) { late = true; return; }
    late = false;
    idx = Math.min(idx, s.length - 1);
    if (!behind) walk.show(s, idx);
    const st = s[idx], p = st.portal;
    const count = thrownText();
    const finished = !now.throws.length && s.every((x) => x.done);
    noRoom = unkept();
    const stuck = st.todo.find((e) => e.id === fail.id), asked = walk.question(), warn = finished ? [] : warnings(st);

    writeHead(`<b class="pg-n lr-n${st.done ? ' ok' : ''}">${finished ? '✓' : `${st.n}/${s.length}`}</b><b class="ui-title">${finished ? 'План построен' : `<button type="button" class="pg-to" title="${esc(nameOf(p))}. Показать на карте">${esc(nameOf(p))}</button>`}</b>` +
      (warn.length || asked || noRoom ? '<b class="lr-dot" title="Есть предупреждения"></b>' : '') + `<span class="lr-count" title="Брошено линков">${count}</span>`);
    const title = finished ? null : head.querySelector('.pg-to'), cut = finished || title.scrollWidth > title.clientWidth;

    const sight = dock.sees(p), here = `${acts.edits} ${p.key} ${st.links[0]?.id ?? ''}`;
    if (stuck) write(`<div class="lr-scroll">${unkeptHtml()}${rowHtml(st, stuck)}${fail.html({ input, now, s: st, e: stuck })}${fail.looks ? '' : reportHtml()}</div>`, here, stuck.id);
    else {
      const next = ahead.show(now, st, input);
      if (report.until && heldToo()) { report = ''; mapless = false; }
      write('<div class="lr-scroll">' + unkeptHtml() +
        (asked ? askHtml(lp.links.find((e) => e.id === asked), walk.foreign(asked)) : '') +
        (edited ? '<p class="lr-note" role="status">План изменён, остаток пересчитан</p>' : '') +
        (finished ? '' : backHtml()) +
        (finished ? `<div class="lr-fin"><span>Все линки кинуты: ${lp.links.length}, полей:&nbsp;${now.total.fields}</span>${btn('reset', 'Сбросить отметки')}</div>` : '<div class="lr-check pg-check"></div>') +
        metaHtml(st, cut, count) +
        (warn.length ? `<ul class="lr-warn">${warn.map((w) => `<li>${w}</li>`).join('')}</ul>` : '') + restHtml(st, finished) +
        `<div class="lr-list">${photoRow(p)}${rowsBox(rows = rowsHtml(st))}</div>` +
        (next ? `<p class="lr-note">${esc(nextText(p, next.portal))}</p>` : '') + '</div>' +
        `<div class="lr-nav"><button type="button" class="ui-btn" data-act="prev" title="Предыдущий шаг" aria-label="Предыдущий шаг"${idx ? '' : ' disabled'}>‹</button>` +
        `<button type="button" class="ui-btn lr-reload" data-act="refresh" title="Загрузить карту, COMM и ключи. Ключи — не чаще раза в полминуты"${reloading ? ' disabled' : ''}>${reloading ? 'Проверяю…' : '↻ Проверить ещё раз'}</button>` +
        `<button type="button" class="ui-btn" data-act="next" title="Следующий шаг" aria-label="Следующий шаг"${idx < s.length - 1 ? '' : ' disabled'}>›</button></div>`, here);
    }
    paintCheck();
    paintMap(st);
    // the panel has grown over the portal; over the wrong link, see showStray()
    if (sight && !entering && !fail.stray && !dock.sees(p)) dock.center(p);
    showStray(p);
    if (!dock.moving) watchSight(); // else once it has come
  }
  // The link thrown to the wrong portal: all of it on the map, with the step's portal, and again when
  // the panel takes another part of the map, as it does with the answer; back to the step after it
  function showStray(p) {
    const h = fail.stray, id = h?.id ?? null, room = h ? Object.values(dock.free()).map(Math.round).join() : '';
    if (entering || (id === strayId && room === strayIn)) return;
    const back = strayId != null && !h;
    strayId = id; strayIn = room;
    if (h && (dock.moving || ![...h.ends, p].every((q) => dock.sees(q, 0)))) move(() => dock.fit([...h.ends, p], { maxZoom: map.getZoom() }));
    if (back && (!dock.sees(p) || map.getZoom() < MAP.minPortalZoom)) toStep();
  }
  function metaHtml({ portal: p, fields, todo }, cut, count) {
    const from = myPosition(), away = from ? distanceM(from, [p.lat, p.lng]) : null, foot = away != null && away <= WALK_M;
    const facts = [cut && `<b>${esc(nameOf(p))}</b>`, todo.length > 1 && fields.length && `шаг даст +${fieldsText(fields.length)}`, away != null && `${pathText(away)} от вас`, gotHtml(got = count)].filter(Boolean);
    return `<div class="lr-meta"><span>${facts.join('<i> · </i>')}</span>` +
      `<a href="https://yandex.ru/maps/?rtext=~${p.lat.toFixed(6)},${p.lng.toFixed(6)}&rtt=${foot ? 'pd' : 'auto'}" target="_blank" rel="noopener">маршрут</a></div>`;
  }
  // A photo marked as sent stays in sight while its step is open, to be taken back; after that it isn't told of
  let photoSent = null; // the portal of the step on screen, if it was marked here
  function photoRow({ key }) {
    if (photoSent !== key) photoSent = null;
    const sent = photoMarks.has(key);
    return wantsPhoto(key) && (!sent || photoSent) ? photoHtml(key, sent) : '';
  }
  // with those that wait for the steps
  function shownMark({ t, e }) {
    const want = presses.want(t ? t.key : e.id);
    return want === undefined ? markOf(walk, { t, e }) : want ? 'hand' : null;
  }
  const thrownText = () => `${lp.links.filter((e) => shownMark({ e })).length} из ${lp.links.length}`;
  const rowsHtml = (st) => st.tasks.map((t) => rowHtml(st, null, t)).join('') + st.links.map((e) => rowHtml(st, e)).join('');
  let rows = '', got = '', headed = '';  // as last written
  const rowsBox = (html) => `<div class="lr-tasks">${html}</div>`, gotHtml = (count) => `<span class="lr-got">готово ${count}</span>`;
  // the marks of the step on screen alone, as they are now; what hasn't changed isn't touched: it may be under the finger
  function tick() {
    if (!shown || !lp) return;
    if (unkept() !== noRoom) { paint(); return; }
    const box = el.querySelector('.lr-tasks');
    if (!box) return;
    const html = rowsHtml(steps()[idx]), count = thrownText();
    if (html !== rows) { keepFocus(() => { box.innerHTML = html; }); written = written.replace(rowsBox(rows), () => rowsBox(html)); rows = html; }
    if (count === got) return;
    head.querySelector('.lr-count').textContent = count; headed = '';
    el.querySelector('.lr-got').textContent = `готово ${count}`;
    written = written.replace(gotHtml(got), () => gotHtml(count)); got = count;
  }
  // a task, or throw e; the first one not done stands out
  function rowHtml(st, e, t = null) {
    const mark = shownMark({ t, e }), thrown = !!e && !!mark;
    const { text, sub, bad } = t ? jobWords({ ...t, mark }, now, virusName(now.faction), walk.refused(t.key)) : throwWords(e, now, thrown, mark);
    const cur = !mark && (st.tasks.find((x) => !shownMark({ t: x })) ?? st.links.find((x) => !shownMark({ e: x }))) === (t ?? e);
    return `<div class="lr-task"><button type="button" class="lr-do${cur ? ' cur' : ''}${mark ? (mark === 'map' ? ' ok' : ' hand') : ''}" data-act="press" ${t ? `data-t="${esc(t.key)}"` : `data-e="${esc(e.id)}"`} aria-pressed="${!!mark}">` +
      `<span class="lr-tick">${mark ? '✓' : ''}</span><span class="lr-what"><span>${esc(text)}</span>${sub ? `<small${bad ? ' class="bad"' : ''}>${esc(sub)}</small>` : ''}</span></button>` +
      (e && !thrown ? btn('fail', fail.id === e.id ? 'Скрыть' : 'Не получается', ` data-e="${esc(e.id)}" aria-expanded="${fail.id === e.id}"`) : '') + '</div>';
  }
  // what the throws of the step need elsewhere, and what isn't known
  function warnings(st) {
    const warn = now.before(st).map(({ step, tasks }) =>
      `Сначала: ${esc(tasks.map(taskText).join(', '))} <button type="button" class="lp-to" data-act="to" data-t="${esc(tasks[0].key)}" data-p="${esc(step.portal.key)}">${esc(quoted(step.portal))}, шаг ${step.n}</button>`);
    if (!st.todo.length) return warn;
    for (const q of new Set([st.portal, ...st.todo.map((e) => e.to)])) {
      if (now.faction && q.onPortal && now.side(q) == null) warn.push(esc(q.name ? `Портал «${q.name}» не проверен` : 'Портал без имени не проверен'));
    }
    if (!keys.stock(STOCK_MS)) warn.push('Сколько у вас ключей, неизвестно');
    const lost = lostIn(now, st);
    if (lost) warn.push(lostText(lost));
    const stuck = heldUp(now, steps().slice(idx + 1));
    if (stuck) warn.push(`Впереди ${plural(stuck, 'шаг', 'шага', 'шагов')}, где что-то мешает`);
    return warn;
  }
  // another order may help the throws of this step
  function restHtml(st, finished) {
    const helps = !finished && (lostIn(now, st) > 0 || st.todo.some((e) => { const by = badOf(now, e); return !!by && ('cover' in by || by.self); }));
    return (helps || working ? `<div class="pg-row lr-rest"><button type="button" class="ui-btn" data-act="round"${working ? ' disabled' : ''}>${working ? 'Обновляю карту…' : 'Пересчитать остаток'}</button></div>` : '') +
      reportHtml();
  }
  // the marks don't fit: those made, or those that wait; noRoom: what is said of it on screen
  const unkept = () => walk.full || (tight && presses.size > 0);
  let tight = false, noRoom = false;
  const unkeptHtml = () => (noRoom ? '<p class="pg-warn" role="alert">Отметки не сохранены: в браузере нет места. Не закрывайте страницу</p>' : '');
  const reportHtml = () => (report ? sayHtml(report, mapless) : keysAsked && keys.failed ? sayHtml({ lead: 'Ключи не загрузились', ...keys.failed }) : '');

  // The check of the plan: nothing to say while a whole one is fresh, or once the player has gone on from the step it was
  // said at. It is repeated with the button below
  let passed = null;
  const checkKey = (s) => (s ? [s.state, s.why, ...s.missing].join() : null);
  function isQuiet() {
    if (checkKey(checked) !== passed) passed = null;
    return !checked || !!passed || (checked.state === 'full' && checked.fresh);
  }
  // one pause is told once, by the check: it goes on by itself
  const heldToo = () => !isQuiet() && tellsPause(checked);
  function paintCheck() {
    const box = el.querySelector('.lr-check');
    if (!box) return;
    const quiet = isQuiet();
    const html = quiet ? '' : `<span role="status">${esc(checkText(checked))}</span>`;
    box.hidden = quiet;
    for (const x of el.querySelectorAll('.lr-held')) x.hidden = heldToo();
    if (box.innerHTML !== html) box.innerHTML = html;
  }

  function paintMap(st) {
    layer.clearLayers();
    const recipe = planRecipe();
    zoneOutlines(zonesOf(recipe), ov, layer, 'lr-area-outline', recipe?.names);
    const line = (a, b, o) => L.polyline(geodesicPath([[a.lat, a.lng], [b.lat, b.lng]]), { interactive: false, ...ov, ...o }).addTo(layer);
    const ring = (p, o) => L.circleMarker([p.lat, p.lng], { color: RING, fill: false, interactive: false, ...ov, ...o }).addTo(layer);
    const done = lp.links.filter((e) => walk.thrown.has(e.id));
    if (done.length) L.polyline(done.map(({ from: a, to: b }) => geodesicPath([[a.lat, a.lng], [b.lat, b.lng]])), { color: DONE, weight: 3, opacity: 0.9, interactive: false, ...ov }).addTo(layer);
    for (const e of st.links) if (!walk.thrown.has(e.id)) line(e.from, e.to, { color: RING, weight: 4, opacity: 0.95, dashArray: '10,7' });
    // what falls with the portal, or is in the way of the throw in question
    for (const h of fail.isOpen ? fail.trace : st.tasks.flatMap((t) => t.ends ?? [])) {
      traceLine(h.field ? [...h.ends, h.ends[0]] : h.ends, layer, { ov, pulse: fail.isOpen });
    }
    const next = ahead.show(now, st, input);
    if (next) ring(next.portal, { radius: 12, weight: 2, dashArray: '4,4' });
    numbers.set(numberPins(now, st));
    ring(st.portal, { radius: 16, weight: 4, className: 'dx-pulse' });
  }
  // The panel as last written: a recount that changes nothing leaves it alone. The list stays
  // scrolled as it was; another step's, or the one after an edit, is shown from its beginning,
  // and so is «Не получается» of throw `box`, with the list as it was after it
  let written = '', at = '', open = '', tops = {};
  function write(html, here = '', box = '') {
    if (html === written) return;
    const now = el.querySelector('.lr-scroll')?.scrollTop ?? 0;
    if (here !== at) tops = {}; else tops[open] = now;
    at = here; open = box;
    if (box) tops = { '': tops[''], [box]: tops[box] };
    const top = tops[box] ?? 0;
    keepFocus(() => { el.innerHTML = written = html; (el.querySelector('.lr-nav') ?? el).append(slowNote); if (top) el.querySelector('.lr-scroll').scrollTop = top; });
  }
  // the button just pressed keeps the focus
  function keepFocus(rewrite) {
    const was = el.contains(document.activeElement) ? document.activeElement.dataset : null;
    rewrite();
    if (was?.act) [...el.querySelectorAll(`[data-act="${was.act}"]`)].find((b) => ['e', 't', 'v', 'p'].every((k) => b.dataset[k] === was[k]))?.focus({ preventScroll: true });
  }
  // what hasn't changed isn't touched: the name may be under the finger
  function writeHead(html) {
    if (html === headed) return;
    const had = document.activeElement?.closest?.('.lr-head');
    head.innerHTML = headed = html;
    if (had) head.querySelector('.pg-to')?.focus({ preventScroll: true });
  }
  function bare(html) {
    layer.clearLayers(); numbers.set([]);
    writeHead('<b class="ui-title">Линковка</b>');
    write(html);
  }
  const empty = () => bare(emptyHtml());

  // ---- the map ----
  // every move of it for the linking: none while the place is not open
  function move(how) { if (shown) how(); }
  function fitArea() {
    const points = zonePoints(planRecipe());
    if (!points.length) return false;
    move(() => dock.fit(points, { pad: 24, animate: false }));
    return true;
  }
  const toStep = ({ keep = true } = {}) => {
    const p = steps()[idx]?.portal;
    if (p) move(() => dock.toPortal(p, { keep }));
  };
  // The phone is turned, or the window has another size: the step's portal is brought back, if it was in sight
  // before; the player may have moved the map away
  let turned = null, inSight = false;
  function watchSight() {
    const p = steps()[idx]?.portal;
    if (shown && p && !turned) inSight = dock.sees(p);
  }
  map.on('moveend', watchSight);
  map.on('dragstart', () => { inSight = false; }); // till it stops
  addEventListener('resize', () => {
    if (!shown) return;
    clearTimeout(turned);
    turned = setTimeout(() => {
      turned = null;
      const p = steps()[idx]?.portal;
      if (inSight && p && !entering && !dock.sees(p, -TURN_EDGE)) move(() => dock.center(p));
      watchSight();
    }, TURN_MS);
  });
  // to step i, the map on its portal at a zoom with every portal shown
  function go(i) {
    settleDown();
    if (i !== idx) { dock.retract(); passed = checkKey(checked); } // both were of the step left
    idx = i; edited = early = keysAsked = false; report = '';
    walk.show(steps(), i, true);
    fail.close();
    paint(); toStep(); onStep();
  }
  function settleDown() { clearTimeout(later); later = null; }

  const ACTS = {
    press(d) {
      const key = d.e ?? d.t, throws = d.e != null, st = steps()[idx], x = (throws ? st.links : st.tasks).find((q) => (throws ? q.id : q.key) === key);
      if (!x) return;
      if (throws) fail.close();
      presses.add({ key, throws, on: !shownMark(throws ? { e: x } : { t: x }), when: Date.now() });
      if (!presses.size) return; // it is made, and shown
      tight = !walk.full && !planMarks.room(presses.size * RECORD);
      tick();
    },
    fail(d) {
      const e = steps()[idx].todo.find((x) => x.id === d.e);
      if (fail.id === d.e) fail.close(); else if (e) fail.open(now, e);
    },
    yes: (d) => answer(d.e, true), no: (d) => answer(d.e, false),
    to: (d) => { const i = findStep(steps(), d); if (i >= 0) go(i); },
    prev: () => go(Math.max(0, idx - 1)), next: () => go(Math.min(steps().length - 1, idx + 1)),
    photo({ p }) { photoSent = p; photoMarks.set(p, !photoMarks.has(p)); paint(); },
    round: recalculate, unorder, refresh, reset: resetDone,
  };
  // the name in the head: the map may have been taken far away
  head.addEventListener('click', guard((e) => { if (e.target.closest('.pg-to')) toStep({ keep: false }); }));
  const AT_ONCE = new Set(['to', 'prev', 'next', 'refresh', 'reset']);
  el.addEventListener('click', guard((e) => {
    if (e.target.closest('[data-broken="again"]')) { recount(); return; }
    if (e.target.closest('.plan-empty button')) { goTo('draw'); return; }
    const b = e.target.closest('[data-act]');
    if (!b || !now) return;
    const { act } = b.dataset, d = { ...b.dataset }, does = () => { if (!fail.press(act, d)) ACTS[act]?.(d); };
    // the way about is by the list on screen, a mark waits by itself (press), a photo is none of the steps' business
    if (act === 'press' || act === 'photo' || (AT_ONCE.has(act) && !presses.size)) does(); else presses.add({ act: does });
  }));
  el.addEventListener('change', guard((e) => {
    const s = e.target, { value } = s;
    s.blur();
    const { raze } = s.dataset;
    if (raze != null) presses.add({ act: () => fail.raze(raze, value) });
  }));
  el.addEventListener('focusout', () => setTimeout(() => { if (late && shown && lp) paint(); }));

  function stop() {
    presses.flush();
    strayId = null; behind = false;
    settleDown(); fail.close(); request?.abort();
    walk.stop(); now = input = lp = null; idx = 0; entered = null; report = '';
  }
  // The marks of the plan are held against the map from now on
  function follow(id, shapes) {
    if (id != null && walk.on && walk.planId === id) return;
    stop(); passed = null; ahead.forget();
    if (id != null) walk.start(id, shapes, Date.now(), plans.active()?.route);
  }

  return {
    walk, fail,
    // The place opens. shapes: the plan's; tap: the player came to it, the map may
    // move. The plan itself comes with the recount that follows (update)
    enter(shapes, tap) {
      const id = plans.active()?.id ?? null;
      follow(id, shapes);
      const first = entered !== id || id == null;
      if (first) { entered = id; early = true; untold = !walk.hold.size; }
      tapped = tap;
      shown = entering = true; layer.addTo(map); numbers.addTo(map);
      return (moved = false) => { // once it is here; moved: the map, by the player since
        entering = false;
        if (moved) return;
        const p = steps()[idx]?.portal;
        // the page reloaded: the map stays as it was, unless the panel lies over the portal
        if (!tap) { if (p && inView(p) && !dock.sees(p)) toStep(); return; }
        if (!lp) return;
        if (first) { if (!fitArea()) toStep(); }
        else if (p && !dock.sees(p)) toStep();
      };
    },
    // another place, or the plan hidden: marks only
    park() {
      if (!shown) return;
      presses.flush({ anew: true });
      strayId = null; // the map stays where it is
      fail.close();
      shown = false; edited = behind = false; reloading = false; working = false; report = ''; left = null;
      settleDown(); request?.abort();
      layer.clearLayers(); numbers.set([]); map.removeLayer(layer); map.removeLayer(numbers);
    },
    // a recount (a map load, a mark, an edit): the map's news first, they set the
    // order; then the plan anew, and the step the player was at
    follow, see,
    // the marks against all that is known: sight (plan-sight.js)
    weigh(sight) { if (walk.on && walk.know(sight.world(), sight.seenAt)) took({ got: true }); },
    // the marks of the tasks against the steps just counted → whether they have changed
    settle(next) {
      const stock = keys.stock(STOCK_MS);
      return walk.settle(next, { stockAt: stock?.sure ? stock.from : null, at: Date.now() });
    },
    // The steps couldn't be worked out: nothing is lost, and the step on screen is found again
    // with the next recount that can
    broken() {
      presses.flush();
      behind = false;
      settleDown(); now = input = lp = strayId = null; idx = 0; reloading = working = false; report = '';
      fail.close();
      bare(brokenHtml());
    },
    // The steps are being counted. known: those of before are on screen, only the marks on them are of now
    wait(known) {
      behind = known;
      if (known) { tick(); return; }
      presses.flush(); behind = false;
      settleDown(); fail.close(); now = input = lp = null; idx = 0;
      bare(waitHtml());
    },
    status(status) { checked = status; if (shown && lp) { paintCheck(); if ((!behind && weighBack()) || (report.until && heldToo() && el.querySelector('.lr-check'))) paint(); } },
    update(next, status, from) {
      const was = steps()[idx]?.portal.key, off = left;
      if (walk.changed() && !untold && (walk.thrown.size || walk.tasks.size)) edited = true; // not begun yet, there is no rest of it
      if (next) untold = false;
      behind = false;
      now = next; input = from; lp = next?.plan ?? null; checked = status; left = null;
      if (!lp) { settleDown(); presses.clear(); fail.close(); idx = 0; empty(); return; }
      const known = (p) => p.resos != null, s = steps();
      if (me.agent?.faction) walk.holdOn(lp.links, (e) => known(e.a) && known(e.b), now.ends);
      const to = walk.choose(s, early, off), stay = walk.where(s);
      // the step on screen has just been done
      if (stay != null && stay !== to && s[stay].done && !entering && !early && off == null) {
        idx = stay;
        if (s.every((x) => x.done)) settleDown();
        else later ??= setTimeout(() => { later = null; if (shown && now && !behind && !presses.size) { const i = ahead.after(now, s[stay]); go(i < 0 ? walk.choose(steps()) : i); } }, SEEN_MS);
      } else { settleDown(); idx = to; }
      if (fail.isOpen && !s[idx].todo.some((e) => e.id === fail.id)) fail.close();
      const at = s[idx]?.portal.key;
      weighBack(); paint();
      if (!entering && was && at !== was && (tapped || !early)) toStep();
      if (!['none', 'busy'].includes(status.state) || status.ready) early = false;
      // once all who wait for the steps have them
      if (presses.size) setTimeout(presses.next);
    },
  };
}
