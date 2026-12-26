// «Небо»: what stands in the way of the plan, as questions to the player (sky-ask.js). On top the state of the check in one
// line and the questions with their buttons, to be seen on a phone without scrolling; below them the
// crossings of the plan with itself, what there is in all, what is answered, what has been looked at.
//
// Who falls, which step it is and what it costs are the steps' (plan-steps.js), the choices and the edits those of «Земля»
// (plan-hurdles.js): an answer here is the same edit of the plan. «Понятно» is not one, it is kept on the device. Nor is
// «Оставить», that stands in its place at what is of the player's own faction: that stays, and costs throws, till a virus
// is picked, «Перекрасить».
//
// While the plan is watched (sky-live.js) what has just come stands on top with its time, and so do the losses, links of the plan that fell
// and portals taken; what is no question is told of in «К сведению». The line of the state says that the watching goes on.
//
// A question pressed is the focus: its portal pulses on the map while the others fade, its links are traced and
// their crosses enlarged. Pressed again it lets go.
import L from 'leaflet';
import './sky.css';
import { FACTION } from '../config.js';
import { esc } from '../ui/esc.js';
import { narrow } from '../ui/phone.js';
import { X_LINK, X_SELF } from './plan-crosses.js';
import { VIRUS, virusText } from './plan-problems.js';
import { btn, createEdits, createPrices, hurdlesOf, idsAttr, line, partsHtml, row, skipBtn } from './plan-hurdles.js';
import { razePick, tollText, UNPICKED } from './plan-raze.js';
import { inOrder } from './plan-steps.js';
import { traceLine } from './plan-trace.js';
import { adviceText, againText, calmText, checkedText, groupsOf, inWayText, overText, priceText, stateText, sumOf, titleText, toDoText } from './sky-words.js';
import { checkText, clock } from './plan-check.js';
import { anewText, blindText, chatFeed, chatLoss, chatLosses, chatQuestion, feedEmpty, feedText, FLOOD, lossAdvice, lossesTitle, lossTitle, missedText } from './sky-words.js';
import { copyText } from './draw-share.js';
import { portalHash } from '../ui/deep-link.js';
import { COPY, SOUND } from '../ui/icons.js';

const BLOCKS = 5, SELF_ROWS = 30, FEED_ROWS = 10, LONG = 100; // LONG: a title of four lines
const FALLS = 5;         // more links of the plan gone at once are one question
const NEW_MS = 10_000;   // so long what has come is marked as new
const RING_KILL = '#ff2d2d', RING_FLIP = '#ffb86b';

// ask: createAsk(); marks(points, colour, class, layer): crosses on the map; cardBeside(portal): its card, if there is room;
// onRefresh(): the map and the check; onCheck(): the check alone; onWho(): who the player is, while the check goes on; onAnswer(): a question is answered on the device;
// live: sky-live.js; onWatch(): it is switched on or off; // the rest as of createGround()
export function createSky({ dock, plans, ov, marks, ask, goTo, bringIn, cardBeside, onRefresh, onCheck, onWho, onAnswer, live, onWatch, price, foresee, trouble }) {
  const el = document.createElement('div');
  el.className = 'sky';
  const block = (cls, into) => { const b = document.createElement('div'); b.className = cls; into.append(b); return { el: b, html: null }; };
  // the words of the state change every few seconds, its buttons stay under the finger
  const state = block('sky-state', el).el, body = block('pg-body sky-body', el).el;
  const blocks = { say: block('sky-say', state), acts: block('sky-acts', state), ask: block('sky-ask', body), self: block('sky-self', body), sum: block('sky-sum', body), done: block('sky-done', body), feed: block('sky-feed', body), rest: block('sky-rest', body) };

  // {input, now, status, load: {busy, refused}, items: kind → how many or null, itemsState, points: the crossings {x, q}, self: [[lat, lng]],
  // seen, some, asOf: see calmText(), known: see watchText(), draw()}
  let it = null, focus = null, late = false, shut = false; // focus: {ids: of hurdles}, {loss: its key} or {self: [lat, lng]}; shut: the panel is folded by «Показать»
  const folds = new Set();
  let all = false, allFeed = false; // every block of questions, every line of the feed
  let held = false, newer, sought = null; // held: a finger is on the panel; newer: the timer of the mark of what is new; sought: the question to open at
  const guard = (fn) => (...args) => { try { fn(...args); } catch (error) { trouble(error); } };
  const prices = createPrices({ price, guard });
  const { raze, skip } = createEdits({ plans, dock, foresee, at: () => it });

  const isOpen = (h) => ask.isOpen(h);
  const questions = () => groupsOf(it.now, it.now.hurdles.filter(isOpen), ask.why);
  const answered = () => groupsOf(it.now, it.now.hurdles.filter((h) => !isOpen(h)));
  const targetOf = (h) => (h.others || ask.isKept(h) ? null : h.portal ?? h.advice ?? null);
  // the portals to take down and to flip
  function targets() {
    const out = new Map();
    for (const h of it?.now.hurdles ?? []) { const p = targetOf(h); if (p && !out.has(p.key)) out.set(p.key, { p, own: h.mine }); }
    return [...out.values()];
  }
  const inFocus = () => (focus?.ids ? it.now.hurdles.filter((h) => focus.ids.has(h.id)) : []);
  const isOn = (hurdles) => !!focus?.ids && hurdles.length === focus.ids.size && hurdles.every((h) => focus.ids.has(h.id));
  const same = (a, b) => a && b && a[0] === b[0] && a[1] === b[1];

  // ---- what the watching has brought ----
  // the losses as they stand in the panel: [{key, at, born, kind: 'link' | 'portal' | 'links', …the loss, or its list}]
  function losses() {
    const { lost } = live.news, links = lost.filter((x) => x.kind === 'link'), many = links.length > FALLS;
    const out = lost.filter((x) => !many || x.kind !== 'link').map((x) => ({ ...x, key: x.kind === 'link' ? x.id : x.key }));
    return many ? [{ kind: 'links', key: 'links', list: links, at: Math.max(...links.map((x) => x.at)), born: Math.max(...links.map((x) => x.born)) }, ...out] : out;
  }
  const endsOf = (x) => (x.kind === 'link' ? [x.ends] : x.kind === 'links' ? x.list.map((y) => y.ends) : x.ids.map(([, ends]) => ends));
  // when the newest of them came, if the plan was watched then
  const timeOf = (hurdles) => hurdles.map((h) => live.news.timeOf(h.id)).filter(Boolean).sort((a, b) => b.at - a.at)[0] ?? null;
  // all that waits: what has come last on top, the rest by the steps
  const waiting = () => [...losses().map((x) => ({ x, at: x.at, born: x.born })), ...questions().map((g) => { const t = timeOf(g.hurdles); return { g, at: t?.at ?? 0, born: t?.born ?? 0 }; })].sort((a, b) => b.at - a.at);
  const isNew = (born) => Date.now() - born < NEW_MS;
  const timed = (at) => (at ? `${clock(at)} ` : '');

  // ---- on the map ----
  function draw(layer) {
    const hs = inFocus(), picked = hs.map(targetOf).find(Boolean)?.key;
    // the links in focus first, under the rings and the enlarged crosses
    for (const h of hs) traceLine(h.field ? [...h.ends, h.ends[0]] : h.ends, layer, { ov });
    if (hs.length) { const ids = new Set(hs.map((h) => h.id)); marks(it.points.filter(({ q }) => ids.has(q.key)).map((h) => h.x), X_LINK, 'draw-x draw-x--focus', layer); }
    const ring = (at, options) => L.circleMarker(at, { fill: false, interactive: false, ...options, ...ov }).addTo(layer);
    for (const { p, own } of targets()) {
      const on = p.key === picked;
      ring([p.lat, p.lng], { radius: on ? 16 : 13, color: own ? RING_FLIP : RING_KILL, weight: on ? 4 : 3, opacity: focus && !on ? 0.35 : 1, className: on ? 'dx-pulse' : '' });
    }
    const loss = focus?.loss && losses().find((x) => x.key === focus.loss);
    if (loss) { for (const ends of endsOf(loss)) traceLine(ends, layer, { ov }); if (loss.p) ring([loss.p.lat, loss.p.lng], { radius: 16, color: RING_KILL, weight: 4, className: 'dx-pulse' }); }
    if (focus?.self) ring(focus.self, { radius: 16, color: X_SELF, weight: 4, className: 'dx-pulse' });
  }
  function look(next, points, portal) {
    focus = next; paint(); it.draw();
    if (!points) return;
    // the sheet of an upright phone would cover the place
    if (narrow.matches && !dock.folded) { shut = true; dock.setFold(true); }
    bringIn(points);
    if (portal) cardBeside(portal);
  }

  // ---- the panel ----
  const setBlock = (name, html) => { const b = blocks[name]; if (b.html !== html) { b.el.innerHTML = b.html = html; b.el.hidden = !html; } };
  // a list open under the finger must not jump
  const busy = () => held || (document.activeElement?.tagName === 'SELECT' && el.contains(document.activeElement));
  function paint() {
    if (!it) return;
    if (busy()) { late = true; return; }
    late = false;
    const wait = waiting(), open = wait.filter(({ g }) => g).map(({ g }) => g), done = answered();
    paintState();
    setBlock('ask', askHtml(wait));
    setBlock('self', selfHtml());
    setBlock('sum', sumHtml());
    setBlock('done', doneHtml(done));
    setBlock('feed', feedHtml());
    paintRest();
    pay(open, done);
    const born = Math.max(0, ...wait.map((w) => w.born));
    clearTimeout(newer);
    if (isNew(born)) newer = setTimeout(() => paint(), NEW_MS - (Date.now() - born) + 50);
  }
  function paintState() {
    const { status: s, load } = it, full = checkText(s), said = s.state !== 'busy' && !load.busy && live.text({ partly: !it.seen, known: it.known }), text = said || stateText(s, load), all = said && live.on ? text : full;
    // the time since the last answer isn't read out every few seconds
    setBlock('say', `<span role="status"${said && live.on ? ' aria-live="off"' : ''} title="${esc(all)}"${text === all ? '' : ` aria-label="${esc(`${text}. ${all}`)}"`}>${esc(text)}</span>`);
    setBlock('acts', `<button type="button" class="ui-icon" data-act="refresh" title="Проверить ещё раз" aria-label="Проверить ещё раз"${load.busy || (s.wait && s.state !== 'busy') ? ' disabled' : ''}>↻</button>` +
      (live.on && live.sound != null ? `<button type="button" class="ui-icon" data-act="sound" title="${live.sound ? 'Выключить звук' : 'Включить звук'}" aria-label="${live.sound ? 'Выключить звук' : 'Включить звук'}">${SOUND(live.sound)}</button>` : '') +
      `<button type="button" class="ui-btn" data-act="watch" title="${live.on ? 'Остановить слежение' : 'Следить за планом'}">${live.on ? 'Остановить' : 'Следить'}</button>`);
  }
  function paintRest() {
    const checked = checkedText(it.status, it), slow = live.on && live.slow, nameless = it.now.hurdles.some((h) => h.ends.some((p) => !p.name));
    setBlock('rest', (checked || slow ? `<h4>Что проверено</h4>${checked ? line(esc(checked)) : ''}` : '') + (slow?.blind ? line(esc(blindText(slow.ms))) : '') + (nameless ? line('Названия части порталов ещё не загружены. Нажмите «Показать», чтобы увидеть место на карте.') : '') + (live.flood ? line(FLOOD) : slow?.missed ? line(esc(missedText(slow.ms))) : ''));
  }

  // the answers in one press
  function answers(hurdles) {
    const [h] = hurdles, to = targetOf(h);
    if (!h.mine) return [btn('ok', 'Понятно', idsAttr(hurdles))];
    return [to && btn('flip', 'Перекрасить', `${idsAttr(hurdles)} data-p="${esc(to.key)}"`), h.others && btn('ok', 'Снимут другие', idsAttr(hurdles)), btn('keep', 'Оставить', idsAttr(hurdles))];
  }
  // several: with a way to answer each apart
  const copyBtn = (kind, key) => btn('copy', 'Скопировать', ` data-kind="${kind}" data-k="${esc(key)}"`);
  const whoHtml = (nick) => (nick ? line(esc(`Агент: ${nick}`)) : '');
  function moreHtml({ key, hurdles, portal }, open) {
    const { now } = it, pick = (hs) => razePick(now, hs, open && hs[0].mine && hs.every((h) => h.said === undefined), open ? portal : null);
    if (hurdles.length === 1) return line(esc(overText(now, hurdles[0]))) + whoHtml(timeOf(hurdles)?.nick) + pick(hurdles) + row(skipBtn(hurdles[0], prices), copyBtn('ask', key));
    return pick(hurdles) + partsHtml(hurdles, { by: portal, folds, acts: (h) => line(esc(overText(now, h))) + pick([h]) + row(...(open ? answers([h]) : []), btn('trace', 'Показать', idsAttr([h])), skipBtn(h, prices)) }) + row(copyBtn('ask', key));
  }
  // The end of the line, with the step, is to be seen whole on a phone on its side: the name gives way (sky.css)
  function adviceHtml(text) {
    const end = text.lastIndexOf('»');
    return `<p class="sky-advice" title="${esc(text)}">${end < 0 || end === text.length - 1 ? esc(text) : `<span>${esc(text.slice(0, end))}</span>${esc(text.slice(end))}`}</p>`;
  }
  function groupHtml(g, open, { at = 0, born = 0 } = {}) {
    const { now } = it, { hurdles, portal } = g, title = timed(at) + titleText(now, g), on = isOn(hurdles), more = folds.has(g.key), advice = adviceText(now, g, { kept: !open && hurdles.every(ask.isKept), turned: open && hurdles.some((h) => ask.why(h) === 'side') }), mine = open && now.faction && hurdles[0].mine, again = open && againText(g, ask.why), toll = mine && portal ? tollText(now, portal, hurdles) : '';
    return `<div class="pg-item sky-q${on ? ' on' : ''}${isNew(born) ? ' new' : ''}"><button type="button" class="sky-title" data-act="trace"${idsAttr(hurdles)}>${esc(title)}</button>` +
      (again ? line(esc(again), 'pg-warn') : '') + (advice ? (mine ? adviceHtml(advice) : line(esc(advice))) : '') + (toll ? `<p class="pg-warn sky-toll${again && title.length > LONG ? ' sky-brief' : ''}" title="${esc(toll)}">${esc(toll)}</p>` : '') + (mine ? line(esc(priceText(now, g))) : '') +
      row(...(open && now.faction ? answers(hurdles) : []), btn('trace', 'Показать', `${idsAttr(hurdles)} aria-pressed="${on && !focus.led}"`),
        now.faction && btn('fold', `Ещё ${more ? '▴' : '▾'}`, ` data-fold="${esc(g.key)}" aria-expanded="${more}"`)) +
      (more ? `<div class="pg-part">${moreHtml(g, open)}</div>` : '') + '</div>';
  }
  function lossHtml(x) {
    const { now } = it, on = focus?.loss === x.key, more = folds.has(`loss ${x.key}`), many = x.kind === 'links', k = ` data-k="${esc(x.key)}"`, ends = endsOf(x);
    const list = ends.slice(0, SELF_ROWS).map(inOrder).map(([a, b]) => line(esc(`${a.name || 'без имени'} – ${b.name || 'без имени'}`))).join('') + (ends.length > SELF_ROWS ? line(`…и ещё ${ends.length - SELF_ROWS}`) : '');
    return `<div class="pg-item sky-q${on ? ' on' : ''}${isNew(x.born) ? ' new' : ''}"><button type="button" class="sky-title" data-act="loss"${k}>${esc(timed(x.at) + (many ? lossesTitle(x.list.length) : lossTitle(x)))}</button>` + (many || !x.anew ? '' : line(esc(anewText(x)), 'pg-warn')) +
      `<p>${esc(many ? 'Они снова в шагах плана' : lossAdvice(now, x))}</p>` + row(btn('seen', 'Понятно', k), btn('loss', 'Показать', `${k} aria-pressed="${on && !focus.led}"`), btn('fold', `Ещё ${more ? '▴' : '▾'}`, ` data-fold="${esc(`loss ${x.key}`)}" aria-expanded="${more}"`)) +
      (more ? `<div class="pg-part">${x.kind === 'link' ? '' : list}${whoHtml(x.nick)}${row(copyBtn('loss', x.key))}</div>` : '') + '</div>';
  }
  function feedHtml() {
    const { feed } = live.news, shown = allFeed ? feed : feed.slice(0, FEED_ROWS);
    return '<h4>К сведению</h4>' + (feed.length ? '' : line(feedEmpty(live.on))) + shown.map((r) => `<div class="sky-event"><p>${esc(`${clock(r.at)} ${feedText(r)}`)}</p>` +
      `<button type="button" class="ui-icon" data-act="copy" data-kind="feed" data-k="${esc(r.key)}" title="Скопировать" aria-label="Скопировать">${COPY}</button></div>`).join('') + row(feed.length > shown.length && btn('feed', `Ещё ${feed.length - shown.length}`));
  }
  function askHtml(wait) {
    const { now } = it, parts = [], n = ask.count(now) + live.news.count, sum = sumOf(now, ask.isKept);
    if (!now.faction) {
      parts.push(line('Не знаем вашу фракцию: что снести, а где нужен вирус, не посчитать', 'pg-warn') +
        (it.status.who ? line('Загружаем ваш профиль…') : row(btn(it.status.state === 'busy' ? 'who' : 'check', 'Повторить', it.status.wait ? ' disabled' : ''))));
    }
    if (!n && live.on && it.seen && !it.asOf && !now.hurdles.length && now.steps.length && now.steps.every((s) => s.done)) return parts.join('') + '<p class="pg-fine">План построен. Слежу, чтобы линки стояли.</p>';
    if (!n) return parts.join('') + `<p class="${it.seen && !it.asOf && !sum.lost ? 'pg-fine' : 'sky-calm'}">${esc(calmText(sum, it))}</p>`;
    const shown = all ? wait : wait.slice(0, BLOCKS), old = now.hurdles.filter((h) => isOpen(h) && !h.mine && !ask.why(h) && !live.news.timeOf(h.id));
    parts.push(`<h4>Требует решения: ${n}</h4>`, ...shown.map((w) => (w.g ? groupHtml(w.g, true, w) : lossHtml(w.x))));
    parts.push(row(wait.length > shown.length && btn('all', `Ещё ${wait.length - shown.length}`), now.faction && old.length > 1 && btn('ok', `Отметить все понятными (${old.length})`, idsAttr(old))));
    return parts.join('');
  }
  function selfHtml() {
    const { self } = it, n = self.length;
    if (!n) return '';
    return '<h4>План пересекает сам себя</h4>' + line('Из каждых двух пересекающихся линков построится только один.') + row(btn('draw', 'Исправить в «Рисунке»')) +
      self.slice(0, SELF_ROWS).map((x, i) => { const on = same(focus?.self, x); return `<button type="button" class="pg-fold pg-thing${on ? ' on' : ''}" data-act="self" data-i="${i}" aria-pressed="${on && !focus.led}" title="Показать на карте">Пересечение ${i + 1}</button>`; }).join('') +
      (n > SELF_ROWS ? line(`…и ещё ${n - SELF_ROWS}`) : '');
  }
  function sumHtml() {
    const { now, items, itemsState } = it, sum = sumOf(now, ask.isKept), { faction } = now;
    if (!now.hurdles.length) return '';
    const by = Object.entries(sum.by).map(([f, n]) => `<span style="color:${(FACTION[f] ?? FACTION.neu).color}">${esc(FACTION[f]?.name ?? f)} ${n}</span>`).join(' · ');
    const have = items && VIRUS[faction] ? items.get(VIRUS[faction].kind) || 0 : null, short = have != null && have < sum.flip;
    const tail = have != null ? (short ? ', не хватает' : '') : itemsState === 'busy' ? ', инвентарь загружается…' : itemsState === 'failed' ? ', инвентарь не загрузился' : '';
    return '<h4>Всего</h4>' + line(`${esc(inWayText(sum))} (${by}). ${esc(toDoText(sum))}`) + (sum.flip ? line(esc(virusText(faction, sum.flip, have) + tail), short ? 'pg-warn' : '') : '');
  }
  function doneHtml(groups) {
    const n = groups.reduce((s, g) => s + g.hurdles.length, 0), on = folds.has('done');
    return n ? `<button type="button" class="pg-fold" data-act="fold" data-fold="done" aria-expanded="${on}">${on ? '▾' : '▸'} Решено: ${n}</button>${on ? groups.map((g) => groupHtml(g, false)).join('') : ''}` : '';
  }

  // the prices of leaving links out, of what is unfolded
  function pay(open, done) {
    if (prices.busy) return;
    const seen = [...(all ? open : open.slice(0, BLOCKS)), ...(folds.has('done') ? done : [])].filter((g) => folds.has(g.key));
    prices.skips(seen.flatMap((g) => (g.hurdles.length === 1 ? g.hurdles : g.hurdles.filter((h) => folds.has(h.id)))), () => paint());
  }

  // the question a message told of: it is lit, the map stays, «Показать» is still to be pressed
  function seek() {
    const { kind, h, x } = sought, key = kind === 'hurdle' ? null : losses().find((y) => [y.key, ...(y.list ?? []).map((z) => z.id)].includes(x.id ?? x.key))?.key, group = h && questions().find((g) => g.hurdles.some((y) => y.id === h.id));
    sought = null;
    if (key || group) focus = { led: true, ...(key ? { loss: key } : { ids: new Set(group.hurdles.map((y) => y.id)) }) };
    if (key || group) requestAnimationFrame(() => el.querySelector('.sky-q.on')?.scrollIntoView?.({ block: 'nearest' }));
  }

  // ---- what is pressed ----
  // the questions these were are not there any more
  function letGo(hs) {
    for (const g of questions()) if (g.hurdles.every((h) => hs.includes(h))) folds.delete(g.key);
    if (hs.some((h) => focus?.ids?.has(h.id))) focus = null;
  }
  // value: of razePick()
  function pick(hs, value) {
    if (!hs.length || value === UNPICKED) return;
    if (value || !hs[0].mine) { raze(hs, value); return; }
    const said = hs.some((h) => h.said !== undefined);
    letGo(hs);
    ask.accept(hs, Date.now(), { leave: true });
    if (said) raze(hs, value); else { onAnswer(); it.draw(); }
  }
  // plain text: names are the players'
  const link = (p) => (p.id ? `${location.origin}${location.pathname}${portalHash(p.id)}` : '');
  function chatOf(kind, key) {
    const plan = plans.active()?.name ?? '', { now } = it;
    if (kind === 'feed') { const rec = live.news.feed.find((r) => r.key === key); return rec && chatFeed({ rec, plan, link }); }
    if (kind === 'loss') { const x = losses().find((y) => y.key === key); return x && (x.kind === 'links' ? chatLosses({ losses: x.list, plan, at: x.at }) : chatLoss({ loss: x, plan, at: x.at, link })); }
    const group = [...questions(), ...answered()].find((g) => g.key === key);
    return group && chatQuestion({ now, group, plan, at: timeOf(group.hurdles)?.at ?? 0, link });
  }
  const ACTS = {
    refresh: onRefresh, check: onCheck, who: onWho, watch: () => onWatch(), sound: () => live.mute(),
    feed() { allFeed = true; paint(); },
    copy({ kind, k }) { const text = chatOf(kind, k); if (text) copyText(text).then((done) => { if (done) dock.say('flash', { text: 'Скопировано' }, 3500); }); },
    // «Понятно» about a loss
    seen({ k }) {
      const x = losses().find((y) => y.key === k);
      if (!x) return;
      folds.delete(`loss ${k}`);
      if (focus?.loss === k) focus = null;
      live.news.accept(x.kind === 'links' ? x.list.map((y) => y.id) : [k]);
      onAnswer(); paint(); it.draw();
    },
    loss({ k }) {
      const x = losses().find((y) => y.key === k);
      if (!x) return;
      if (focus?.loss === k && !focus.led) { look(null); return; }
      look({ loss: k }, (x.p ? [x.p] : endsOf(x).flat()).map((p) => [p.lat, p.lng]), x.p);
    }, draw: () => goTo('draw'),
    all() { all = true; paint(); },
    fold(d) { if (!folds.delete(d.fold)) folds.add(d.fold); paint(); },
    keep(d) { pick(hurdlesOf(it.now, d.h), ''); paint(); },
    ok(d) {
      const hs = hurdlesOf(it.now, d.h);
      if (!hs.length) return;
      letGo(hs);
      ask.accept(hs, Date.now());
      onAnswer(); paint(); it.draw();
    },
    flip(d) {
      const hs = hurdlesOf(it.now, d.h);
      if (!hs.length) return;
      // asked again about what the plan has already
      if (hs.every((h) => h.said === d.p)) { ACTS.ok(d); return; }
      letGo(hs); raze(hs, d.p);
    },
    trace(d) {
      const hs = hurdlesOf(it.now, d.h);
      if (!hs.length) return;
      if (isOn(hs) && !focus.led) { look(null); return; }
      const p = hs.map(targetOf).find(Boolean);
      look({ ids: new Set(hs.map((h) => h.id)) }, (p ? [p] : hs.flatMap((h) => h.ends)).map((q) => [q.lat, q.lng]), p);
    },
    self(d) {
      const x = it.self[+d.i];
      if (x) if (same(focus?.self, x)) look(null); else look({ self: x }, [x]);
    },
    skip: (d) => skip(d.ids.split(' ')),
  };
  // what comes while a button is pressed must not take it from under the finger
  el.addEventListener('pointerdown', () => { held = true; });
  const freed = () => setTimeout(() => { held = false; if (late) paint(); });
  for (const what of ['pointerup', 'pointercancel']) addEventListener(what, () => { if (held) freed(); });
  el.addEventListener('click', guard((e) => {
    held = false;
    const b = e.target.closest('[data-act]');
    if (b && it) ACTS[b.dataset.act](b.dataset);
  }));
  el.addEventListener('change', guard((e) => {
    const { dataset: { raze: ids }, value } = e.target;
    e.target.blur();
    if (it && ids != null) pick(hurdlesOf(it.now, ids), value);
    paint();
  }));
  el.addEventListener('focusout', () => setTimeout(() => { if (late) paint(); }));

  return {
    el, draw, targets, paint: () => paint(),
    // the line of the state alone
    line() { if (it && !busy()) paintState(); },
    // it is to open at this question: {kind, h | x}, see update() of sky-news.js
    point(what) { sought = what; },
    update(next) {
      if (it?.now !== next.now) prices.clear();
      it = next;
      if (focus?.ids && !inFocus().length) focus = null;
      if (focus?.self && !it.self.some((x) => same(x, focus.self))) focus = null;
      if (focus?.loss && !losses().some((x) => x.key === focus.loss)) focus = null;
      if (sought) seek();
      paint();
    },
    // the check goes on, or the map is loaded anew: the rest is as it was
    status(next) {
      if (!it) return;
      const was = it;
      it = { ...it, ...next };
      if (busy()) { late = true; return; }
      paintState(); paintRest();
      if (was.seen !== it.seen || was.some !== it.some || was.asOf !== it.asOf || !it.now.faction) paint();
    },
    // open again, not as «Показать» has left it
    enter() { if (shut && dock.folded) dock.setFold(false); shut = false; },
    leave() { it = focus = null; late = all = allFeed = held = false; folds.clear(); prices.stop(); clearTimeout(newer); },
    top() { body.scrollTop = 0; },
  };
}
