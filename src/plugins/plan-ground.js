// «Шаги»: what building the plan takes, in one panel. On top what needs the player's
// eye (plan-problems.js) with what can be done about it, below the order of the steps
// (plan-steps.js): where to begin and to finish, each step with the way to move it. On
// the map the arrows of the links, the numbers of the steps, the picked portal.
//
// Whatever the player changes here is an edit of the plan's route and of what is
// pinned to its links (plan-edits.js), applied at once; the message says what it came to
// and takes it back. Prices are counted before the press, by the very order that is
// then kept.
//
// A list open under the finger must not jump: while a <select> has the focus the panel
// waits with what it has to show.
import L from 'leaflet';
import { GAME, MAP } from '../config.js';
import { coordKey, linkRangeM } from '../game/link-rules.js';
import { esc } from '../ui/esc.js';
import { ampsText, arrowPins, numberPins, troubled, wayText } from './draw-linkplan.js';
import { need } from './link-plan.js';
import { edgesOf, dropArrows, dropOrder, keepOrder, priceOf, returnLinks, rolesOf, roundGone, sayEdge, sayRole, turnLink } from './plan-edits.js';
import { checkText, clearText } from './plan-check.js';
import { cap, changeText, costText, fieldsText, isBetter, keysText, linkBlockText, nameOf, pathText, quoted, shortText, signedPath as signed, taskText, thingsText } from './plan-steps.js';
import { VIRUS, virusText } from './plan-problems.js';
import { actsHtml, btn, createEdits, createPrices, hurdlesOf, hurdleText, line, partsHtml, row, showBtn } from './plan-hurdles.js';
import { mapPins } from './map-pins.js';
import { roundText } from './run-words.js';
import { createRows } from './rows.js';
import { isAsked, option, razePick } from './plan-raze.js';
import { KINDS } from './plan-types.js';
import { traceLine } from './plan-trace.js';
import { linksText, plural } from './plan-format.js';
import { endPlace, whyCode } from './plan-prices.js';
import { recipeOf } from './plan-recipe.js';

const RING = '#ff8c1a';
const ROWS = 5; // of one kind shown at once
const SHARE = 'Если вас несколько, ключи можно поделить';
const ENDS_MS = 1500, BARRED_MS = 5000; // so much for the prices of the ends, and for the throws that can't be made for them. Those to finish at are the first: they cost more
const LOST_MS = 5000; // and for what is lost at the ends the app doesn't try
const ROLE = { in: 'Принимает', out: 'Кидает', auto: 'Авто' };
// why a step can't go there: whyCode() of plan-prices.js
const WHY = { covers: 'портал накроет поле', covered: 'портал под полем', self: 'линк пересечёт брошенный', link: 'мешает линк на карте' };
const REFUSED_MS = 5000;
const one = (n) => n % 10 === 1 && n % 100 !== 11;
const num = (n) => n.toLocaleString('ru-RU');
// a portal's name in the text, that shows it on the map
const go = (p) => `<button type="button" class="pg-to" data-act="portal" data-p="${esc(p.key)}" title="Показать портал">${esc(nameOf(p))}</button>`;
const stepId = (s) => (s.stop ? 'stop ' : '') + s.portal.key + ' ' + (s.links[0]?.id ?? '');
const sideText = { mine: 'наш', neu: 'серый', enemy: 'под противником' };

// plans; dock; goTo(place); card(portal), cardBeside(portal): its card; onKeys(): the inventory asked
// again; price(what, done(price, ms)): counted aside, see plan-prices.js; foresee(change, now): the steps with a change that is about to be made; onCheck(): the check asked for; onReset(): the marks taken off;
// keep(hurdles, alone): «Оставить», see leftAlone() of plan-raze.js; trouble(error): something couldn't be worked out; ov, pane: where it draws
export function createGround({ map, dock, plans, ov, pane, goTo, card, cardBeside, onKeys, onCheck, onReset, price, foresee, keep, trouble }) {
  const el = document.createElement('div');
  el.className = 'pg-body';
  const block = (cls, into = el) => { const b = document.createElement('div'); b.className = cls; into.append(b); return { el: b, html: null }; };
  const blocks = { sum: block('pg-sum'), check: block('pg-check'), look: block('pg-look') }, order = block('pg-order').el;
  Object.assign(blocks, { order: block('pg-top', order), list: block('pg-steps', order), rest: block('pg-rest', order), go: block('pg-go') });
  const rows = createRows(blocks.list.el);

  // lean: the panel has just opened, the long lists of «Начать с» come a frame later; it: {input, now, problems, status, items: kind → how many or null, keysState, progress: [marked, all], seen: the map has shown all of the plan's place}
  let it = null, lean = 0, open = null, moving = null, trace = null, late = false, unseenAt = 0;
  const more = new Set(), folds = new Set(); // what is unfolded: kinds of problems, lists
  let spent = 0, sought = 0; // ms on the prices of the ends, and on what those not tried lose

  const input = () => it.input;
  const guard = (fn) => (...args) => { try { fn(...args); } catch (error) { trouble(error); } };
  const prices = createPrices({ price, guard }); // of leaving links out and of the ends
  const stepOf = (id) => it?.now.steps.find((s) => stepId(s) === id);
  const portalOf = (key) => it?.now.plan.portals.find((p) => p.key === key) ?? it?.now.steps.find((s) => s.portal.key === key)?.portal
    ?? it?.now.hurdles.flatMap((h) => h.ends).find((p) => p.key === key);

  // ---- edits ----
  const { edit, diff, besides, costs, raze, skip } = createEdits({ plans, dock, keep, at: () => it, foresee(...what) { foresee(...what); moving = null; } });
  // Its button shows what is pressed at once; the count of the steps, that holds the page of a large plan,
  // begins when that has been seen, and before anything else is pressed
  let pending = null;
  const BEFORE = ['pointerdown', 'click', 'keydown', 'change'];
  function soon(what) {
    const id = plans.active()?.id, does = () => { if (plans.active()?.id === id) what(); };
    pending = does;
    for (const type of BEFORE) addEventListener(type, doIt, true);
    requestAnimationFrame(() => setTimeout(() => { if (pending === does) doIt(); }));
  }
  const doIt = guard(() => {
    const does = pending;
    pending = null;
    for (const type of BEFORE) removeEventListener(type, doIt, true);
    if (does && it) does();
  });
  const turnById = (id) => { const e = it.now.plan.links.find((x) => x.id === id); if (e) turn(e); };
  const turn = (e) => edit(turnLink(input(), e), (after) => `Линк кинете с ${quoted(e.to, true)}${besides(after)}`);
  function role(p, value) {
    const change = sayRole(input(), p, value === 'auto' ? null : value);
    edit(change, (after) => cap({ in: `${quoted(p)} принимает линки`, out: `${quoted(p)} кидает линки`, auto: `${quoted(p)}: направления выбирает приложение` }[value]) +
      besides(after) + (change.arrows ? `. Ручные стрелки у ${quoted(p, true)} сняты: ${change.arrows}` : ''));
  }
  const rebuilt = (after) => `Порядок перестроен: путь ${pathText(after.total.path)}, ${changeText(diff(after))}`;
  function move(s, at) {
    const to = it.now.places(s).find((p) => p.at === at);
    if (to) moved({ ...to, step: s });
  }
  function moved(to) {
    edit(keepOrder(input(), to.steps, { set: to.step.links }), () => `Шаг перенесён. ${signed(to.path)[0].toUpperCase()}${signed(to.path).slice(1)}, ${changeText(to.fields)}`);
  }
  // with a list of the player's the ends are moved in it. → false: refused
  function edge(which, key) {
    const { now } = it;
    if (!now.own) {
      const p = key ? portalOf(key) : null, change = sayEdge(input(), which, p), kept = edgesOf(change.route);
      const { bad } = now.total;
      edit(change, (after) => rebuilt(after) + (after.total.bad.length > bad.length ? `, не кинуть ${linksText(after.total.bad.length - bad.length)}` : '') + (key && kept[which] !== key ? '. Начало и конец на одном портале: конец выбирает приложение' : ''));
      return;
    }
    const to = endPlace(now, which, key);
    // the price may not have been told yet, or at all
    if (to?.why) {
      dock.say('flash', { text: `${which === 'start' ? 'Начать с' : 'Закончить на'} ${quoted(portalOf(key))} нельзя: ${WHY[whyCode(to.why)]}`, err: true }, REFUSED_MS);
      return false;
    }
    if (to) moved(to);
  }
  function giveBack(ids) {
    const change = returnLinks(input(), ids), cost = priceOf(input(), it.now, change);
    edit(change, () => `Вернули: ${linksText(ids.length)}${costs(cost)}`);
  }

  // ---- on the map ----
  // keep: see toPortal() of plan-dock.js
  function show(p, keep = false) {
    if (p.id) cardBeside(p); // first: the portal is to be in sight beside it
    dock.toPortal(p, { keep });
  }
  function pick(id, p, keep) {
    open = id; trace = null; moving = null;
    paint(); it.draw();
    show(p, keep);
    rows.all();
    el.querySelector('.pg-step.on')?.scrollIntoView({ block: 'nearest' });
  }
  // the portal's own step, or its row among those without one
  function pickPortal(key) {
    const p = portalOf(key), s = it.now.steps.find((x) => x.portal.key === key && !x.done) ?? it.now.steps.find((x) => x.portal.key === key);
    if (!p) return;
    if (!s) folds.add('idle');
    pick(s ? stepId(s) : key, p);
  }
  // the arrows of the links and the numbers of the steps
  const arrows = mapPins({ pane, onClick: guard((id) => soon(() => turnById(id))) }), numbers = mapPins({ pane });
  function sign(layer) {
    arrows.set(arrowPins(it.now.plan, map)).addTo(layer);
    numbers.set(numberPins(it.now)).addTo(layer);
  }
  // what is picked in the panel
  function draw(layer) {
    const s = stepOf(open), p = s?.portal ?? portalOf(open);
    if (p) L.circleMarker([p.lat, p.lng], { radius: 16, color: RING, weight: 4, fill: false, interactive: false, className: 'dx-pulse', ...ov }).addTo(layer);
    for (const h of trace ? it.now.hurdles.filter((x) => trace.has(x.id)) : []) {
      traceLine(h.field ? [...h.ends, h.ends[0]] : h.ends, layer, { ov, pulse: true });
    }
  }
  // what the two depend on
  const drawn = () => [open, trace && [...trace].join(), stepOf(open)?.portal.key].join(';');
  const signature = () => [it.now.plan.links.map((e) => e.id + '>' + e.from.key + (e.pin ? '!' : '')).join(),
    it.now.steps.map((s) => (s.done ? '' : s.n) + '@' + s.portal.key + (troubled(it.now, s) ? '!' : '')).join()].join(';');

  // ---- the panel ----
  const setBlock = (name, html) => { const b = blocks[name]; if (b.html !== html) { b.el.innerHTML = b.html = html; b.el.hidden = !html; } };
  const busy = () => document.activeElement?.tagName === 'SELECT' && el.contains(document.activeElement);

  function paint() {
    if (!it) return;
    if (lean === null) lean = requestAnimationFrame(() => { lean = 0; paintPrices(); });
    if (busy()) { late = true; return; }
    late = false;
    // the open row follows its portal: a link turned makes it another step, or none
    if (open && !stepOf(open)) {
      const key = open.replace('stop ', '').split(' ')[0], s = it.now.steps.find((x) => x.portal.key === key);
      open = s ? stepId(s) : it.now.plan.portals.some((p) => p.key === key && p.inc) ? key : null;
      if (open === key) folds.add('idle');
    }
    if (moving && !stepOf(moving)) moving = null;
    setBlock('sum', sumHtml());
    paintCheck();
    setBlock('look', lookHtml());
    setBlock('order', orderHtml());
    rows.fill(it.now.steps.map((s) => [stepId(s), stepHtml(s)]));
    setBlock('rest', restHtml());
    setBlock('go', goHtml());
    ask();
  }
  // where the prices are, nothing else has changed
  function paintPrices() {
    if (!it) return;
    if (busy()) { late = true; return; }
    setBlock('look', lookHtml());
    setBlock('order', orderHtml());
    ask();
  }
  function paintCheck() {
    const s = it.status;
    setBlock('check', `<span role="status">${esc(checkText(s))}</span>` + (s.state === 'busy' ? '' :
      btn('check', s.state === 'none' ? 'Проверить' : 'Проверить ещё раз', s.wait ? ' disabled' : '')));
  }

  function sumHtml() {
    const { now, level } = it, { total, plan } = now;
    const short = shortText(now), fields = short ? `${fieldsText(total.fields)} из ${total.of}: ${short}. ` : `${fieldsText(total.of)}, `;
    return esc(`${fields}${linksText(plan.links.length)}, путь ${pathText(total.path)}, ≈ ${num(total.ap)} AP. ` +
      `Расчёт на одного агента L${level || 8}${level ? '' : ' (ваш уровень не загрузился)'}. На месте всё может измениться.`);
  }

  // the app's order in place of the list, with what it comes to; the list goes round a link that is gone: what to do about it
  const unordered = () => { const c = prices.get('order'); return c ? ` · ${costText(c)}` : ''; };
  function roundLine() {
    const gone = it.seen && it.now.own ? roundGone(input(), it.now) : null, c = prices.get('order');
    return gone && c && isBetter(c) ? line(esc(roundText(gone))) + row(btn('unorder', `${gone.auto ? 'Вернуть прежний порядок' : 'Сбросить порядок'}${unordered()}`)) : '';
  }
  // nothing is left to be done
  const built = () => it.now.plan.links.length > 0 && !it.now.throws.length && it.now.steps.every((s) => s.done);
  // the anchors of the plan, in the order of its parameters, while there is something to throw
  function anchorsOf() {
    const plan = plans.active(), recipe = plan && it.now.throws.length ? recipeOf(plan) : null;
    return recipe ? recipe.base.map((p) => it.now.plan.portals.find((q) => q.key === coordKey(p))).filter(Boolean) : [];
  }
  // problems, in their order; more than ROWS of a kind are folded
  function lookHtml() {
    const parts = ['<h4>На что обратить внимание</h4>'], kinds = new Map();
    const wrong = it.problems.filter((p) => !p.ok), fine = it.problems.filter((p) => p.ok);
    if (roundLine()) parts.push(`<div class="pg-item">${roundLine()}</div>`);
    else if (!wrong.length) parts.push(`<p class="pg-clear">${built() ? 'План построен' : esc(clearText(it.status))}</p>`);
    // the anchors have a place of their own, whatever they lack; others that lack keys alone are one line
    const anchors = anchorsOf(), keys = new Set(anchors.map((p) => p.key)), own = (p) => p.code === 'portal' && keys.has(p.portal.key);
    const { short } = KINDS[plans.active()?.type] ?? {}, few = anchors.length || short ? wrong.filter((p) => p.code === 'portal' && !own(p) && !p.out && !p.range) : [], rest = fine.filter((p) => !own(p));
    if (wrong.length && wrong.every(own) && !roundLine()) parts.length = 0;
    for (const p of wrong) if (!own(p) && !few.includes(p)) { if (!kinds.has(p.code)) kinds.set(p.code, []); kinds.get(p.code).push(p); }
    for (const [kind, rows] of kinds) {
      const shown = more.has(kind) ? rows : rows.slice(0, ROWS);
      parts.push(...shown.map((p) => `<div class="pg-item">${WORDS[p.code](p)}</div>`));
      if (rows.length > shown.length) parts.push(btn('more', `Ещё ${rows.length - shown.length}`, ` data-kind="${kind}"`));
      if (!anchors.length && rows.some((p) => p.keys?.miss)) parts.push(line(SHARE));
    }
    const lack = keysText(few.reduce((s, p) => s + p.keys.miss, 0));
    if (few.length) parts.push(fold('few', short ? short(few.length, lack) : `Не хватает ключей у вершин: ${few.length}, всего ${lack}`, few.length,
      () => few.map((p) => `<div class="pg-item">${portalHtml(p)}</div>`).join('')));
    if (anchors.length) {
      parts.push(`<h4>${anchors.length > 1 ? 'Опорные порталы' : 'Опорный портал'}</h4>`, ...anchors.map((portal) => `<div class="pg-item">${portalHtml(it.problems.find((p) => own(p) && p.portal.key === portal.key) ?? { portal, alone: true })}</div>`));
      if (wrong.some((p) => p.keys?.miss)) parts.push(line(SHARE));
    }
    const unpack = rest.reduce((s, p) => s + p.keys.unpack, 0);
    parts.push(fold('keys', `Ключей хватает: ${plural(rest.length, 'портал', 'портала', 'порталов')}${unpack ? `, ${keysText(unpack)} в капсулах` : ''}`, rest.length,
      () => rest.map((p) => `<div class="pg-item">${portalHtml(p)}</div>`).join('')));
    return parts.join('');
  }
  // What is in the way: a block for each portal it falls with, one choice for all of it.
  // Of several each can be opened for a choice of its own, and then parts from the rest
  function hurdlesHtml(title) {
    return (p) => {
      const { hurdles } = p, head = line(esc(title(p)), 'pg-warn');
      const acts = (h) => actsHtml(it.now, h, prices);
      // a virus the app advises, whether there is one
      const virus = p.code === 'stays' && !hurdles[0].kept && hurdles[0].advice ? line(esc(virusText(it.now.faction, 1, it.items && (it.items.get(VIRUS[it.now.faction]?.kind) || 0)))) : '';
      if (hurdles.length === 1) return head + line(esc(cap(hurdleText(hurdles[0], p.portal)))) + acts(hurdles[0]) + virus;
      const shown = more.has(p.key) ? hurdles : hurdles.slice(0, ROWS);
      return head + (p.code === 'blocked' ? '' : razePick(it.now, hurdles, isAsked(hurdles))) + row(showBtn(hurdles)) + virus + partsHtml(shown, { by: p.portal, folds, acts }) + (hurdles.length > shown.length ? btn('more', `Ещё ${hurdles.length - shown.length}`, ` data-kind="${esc(p.key)}"`) : '');
    };
  }
  // «линк», «2 линка и поле» with the verb and whose they are
  const single = ({ hurdles: hs }) => (hs.every((h) => h.field === hs[0].field) && one(hs.length));
  const things = (p, your) => (your ? (hs => (hs.length > 1 ? 'ваши ' : hs[0].field ? 'ваше ' : 'ваш '))(p.hurdles) : '') + thingsText(p.hurdles);
  const falls = (p, your) => `${single(p) ? 'уйдёт' : 'уйдут'} ${things(p, your)}, шаг ${p.step.n}`;
  const WORDS = {
    agent: () => line('Не знаем вашу фракцию: что снести, что захватить и где не хватит ключей, не посчитать', 'pg-warn') +
      (it.status.state === 'busy' ? line('Загружаем ваш профиль…') : row(btn('check', 'Повторить', it.status.wait ? ' disabled' : ''))),
    self: (p) => line(`План пересекает сам себя: ${plural(p.n, 'раз', 'раза', 'раз')}. В каждом месте из двух линков построится один`, 'pg-warn') + row(btn('draw', 'Исправить в «Рисунке»')),
    blocked: hurdlesHtml((p) => `${single(p) ? 'Мешает' : 'Мешают'} ${things(p)}`),
    stays: hurdlesHtml((p) => `${single(p) ? 'Мешает' : 'Мешают'} ${things(p, true)}: часть линков не кинуть`),
    raze: hurdlesHtml((p) => `Снести ${quoted(p.portal)}: ${falls(p)}`),
    flip: hurdlesHtml((p) => `Вирус на ${quoted(p.portal)}: ${falls(p, true)}`),
    others: hurdlesHtml((p) => `Ждём, пока другие снимут ${things(p, p.hurdles[0].mine)}`),
    virus: (p) => line(virusText(it.now.faction, p.need, p.have), 'pg-warn'),
    step: (p) => line(esc(`Шаг ${p.step.n}, ${quoted(p.step.portal)}: ${p.by ? `портал накроет поле шага ${p.by.n}` : p.step.bad?.marks ? linkBlockText(p.step.bad) : 'портал уже под полем'}`), 'pg-warn') + row(btn('step', 'Показать', ` data-s="${esc(stepId(p.step))}"`)),
    lost: (p) => line(esc(`Шаг ${p.step.n}: линк замыкает ${fieldsText(p.n)} с одной стороны, образуется одно, самое большое`), 'pg-warn') + row(btn('step', 'Показать', ` data-s="${esc(stepId(p.step))}"`)),
    portal: portalHtml,
    unseen: (p) => line(`Порталов без данных: ${p.portals.length}`, 'pg-warn') + row(btn('unseen', 'Показать')),
    loose: (p) => line(`Вершин без портала: ${p.portals.length}. Приблизьте карту к ним`, 'pg-warn'),
    stock: () => (it.keysState === 'loading' ? line('Инвентарь загружается…')
      : line('Инвентарь не загружен: сколько ключей есть, неизвестно', 'pg-warn') + row(btn('keys', 'Повторить', it.status.wait ? ' disabled' : ''))),
  };
  function portalHtml({ portal: p, keys: k, out, range: r, alone }) {
    const said = k && (k.miss ? `<span class="pg-warn">не хватает ${plural(k.miss, 'ключа', 'ключей', 'ключей')}</span>` : '<span class="pg-fine">ключей хватает</span>');
    const text = [];
    if (k) text.push(line(`Нужно ${k.need}, есть ${k.free}${k.caps ? ` и ещё ${k.caps} в капсулах` : ''}` + (k.unpack ? `. ${plural(k.unpack, 'ключ', 'ключа', 'ключей')} достаньте из капсул заранее` : '')));
    if (out) text.push(line(`Кидает ${out.need}, свободно ${out.free}. Нужно SBUL: ${out.sbul}${out.have == null ? '' : `, в инвентаре ${out.have}`}`, 'pg-warn'));
    if (r) text.push(line(esc(rangeText(r)), 'pg-warn'));
    if (!alone) text.push(line(`Одному не поставить: до ${GAME.modsPerAgent} модов на агента`, 'pg-warn'));
    return `<div class="pg-name">${go(p)}${said || ''}</div>${text.join('')}${roleHtml(p)}`;
  }
  function rangeText(r) {
    if (r.mean) return `Сейчас достаёт на ${pathText(r.reaches)}, нужно ${pathText(r.len)}. Поднимите средний уровень резонаторов до ${String(r.mean).replace('.', ',')}`;
    const level = it.level || 8, reach = `Линк ${pathText(r.len)}, агент L${level} один достанет на ${pathText(r.solo)}. `;
    if (r.amps) return reach + 'Нужно: ' + r.amps.map((x) => ampsText(Array(x.n).fill(x.mod)) + (x.have == null ? '' : `, в инвентаре ${x.have}`)).join(' + ');
    if (r.never) return `Линк ${pathText(r.len)} не достать даже со всеми модами`;
    return `${reach}Одному не хватит, нужно агентов L8: ${r.agents}${r.crowdAmps ? ` и ${ampsText(r.crowdAmps)}` : ''}`;
  }

  // «Принимает / Кидает / Авто», and what came of it
  function roleHtml(p) {
    const role = rolesOf(input().route).get(p.key) ?? 'auto', links = it.now.plan.links;
    const full = links.filter((e) => e.from.key === p.key && e.to.out >= GAME.outLinks).length;
    const note = role === 'out' && p.inc && p.out >= GAME.outLinks ? `Кидает ${p.out}, ещё ${p.inc} принимает: больше ${GAME.outLinks} исходящих можно только с SBUL. Чтобы кинуть больше, поверните стрелки`
      : role === 'in' && full ? `${linksText(full)} ${one(full) ? 'кидается' : 'кидаются'} отсюда: у ${quoted(links.find((e) => e.from.key === p.key && e.to.out >= GAME.outLinks).to, true)} кончились исходящие` : '';
    return `<div class="seg pg-role" role="group" aria-label="Направление линков">${Object.entries(ROLE).map(([k, text]) =>
      `<button type="button" data-act="role" data-p="${esc(p.key)}" data-role="${k}" class="${k === role ? 'on' : ''}" aria-pressed="${k === role}">${text}</button>`).join('')}</div>` +
      (note ? line(esc(note)) : '');
  }

  // ---- the order ----
  function orderHtml() {
    const { now } = it, { plan, steps } = now, begun = now.standing.size > 0;
    const parts = ['<h4>Порядок</h4>', !built() && line('Нажмите стрелку на карте, чтобы кинуть линк с другой стороны.')].filter(Boolean);
    parts.push(row(plan.pinned && btn('arrows', `Сбросить ручные направления (${plan.pinned})`), now.own && !roundLine() && btn('unorder', `Сбросить порядок${unordered()}`)));

    const throwing = steps.filter((s) => !s.done), { start, end } = now.own ? { start: throwing[0]?.portal.key, end: throwing.at(-1)?.portal.key } : edgesOf(input().route);
    const of = [...new Map((now.own ? throwing.map((s) => s.portal) : plan.portals.filter((p) => p.inc || p.out)).map((p) => [p.key, p])).values()]
      .sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'ru'));
    const why = (which, p) => WHY[prices.get(which + ' ' + p.key)?.why];
    // of ends not tried only what is lost, and when all of them are there: one without a word is as good as «Авто»
    const whole = (which, value) => now.own || now.tried[which] || of.every((p) => p.key === value || prices.has(which + ' ' + p.key));
    const cost = (which, p) => { if (!now.own && !now.tried[which]) { const n = prices.get(which + ' ' + p.key)?.fields; return n ? ` · ${changeText(n)}` : ''; } const c = spent <= ENDS_MS && prices.get(which + ' ' + p.key); return why(which, p) ? ` · ${why(which, p)}` : c ? ` · ${costText(c)}` : ''; };
    const barred = (which, p) => { const n = prices.get(which + ' ' + p.key)?.bad; return n ? ` · не кинуть ${linksText(n)}` : ''; };
    const edges = (which, text, value, off) => `<label><span>${text}</span><select class="ui-select" data-edge="${which}"${off ? ' disabled title="Линковка уже начата"' : ''}>` +
      (now.own ? '' : option('', 'Авто', !value)) + (lean ? of.filter((p) => p.key === value) : of).map((p) => option(p.key, nameOf(p) + (p.key === value || !told[which] ? '' : barred(which, p) + cost(which, p)), p.key === value, p.key !== value && !!why(which, p))).join('') + '</select></label>';
    const told = { start: whole('start', start), end: whole('end', end) };
    if (throwing.length) parts.push(`<div class="pg-edges">${edges('start', 'Начать с', start, begun && !now.own)}${edges('end', 'Закончить на', end)}</div>`);
    const first = throwing[0];
    if (!now.own && start && !begun && first && first.portal.key !== start) parts.push(line(esc(`На первом портале пока нечего делать: ${quoted(portalOf(start) ?? {})} готов. Сначала ${quoted(first.portal)}`)));
    const last = throwing[throwing.length - 1], to = !now.own && end && last?.portal.key !== end && portalOf(end);
    if (to) parts.push(line(esc(`В конце на ${quoted(to)} кидать нечего, последним будет ${quoted(last.portal)}` + (rolesOf(input().route).get(end) === 'out' ? '' : '. Чтобы закончить там, выберите ему «Кидает»'))));

    return parts.join('');
  }
  function restHtml() {
    const { now } = it, { plan, steps } = now, parts = [];
    const own = new Set(steps.map((s) => s.portal.key)), idle = plan.portals.filter((p) => p.inc && !own.has(p.key));
    parts.push(fold('idle', `Без своих шагов: ${idle.length}`, idle.length, () => idle.map((p) => {
      const side = now.side(p), on = open === p.key;
      return `<div class="pg-step${on ? ' on' : ''}"><button type="button" class="pg-open" data-act="open" data-s="${esc(p.key)}" aria-expanded="${on}"><span class="pg-n in">←</span>` +
        `<span class="pg-what"><b>${esc(nameOf(p))}</b><span>${linksText(p.inc)} сюда · ${sideText[side] ?? 'чей, неизвестно'}</span></span></button>${on ? detailsHtml(p) : ''}</div>`;
    }).join('')));
    parts.push(fold('skipped', `Пропущено линков: ${plan.skipped.length}`, plan.skipped.length, () => (plan.skipped.length > 1 ? row(btn('back', 'Вернуть все', ` data-ids="${esc(plan.skipped.map((e) => e.id).join(' '))}"`)) : '') +
      plan.skipped.map((e) => `<div class="pg-link"><span class="pg-far">${esc(nameOf(e.a))} – ${esc(nameOf(e.b))}</span>${btn('back', 'Вернуть', ` data-ids="${esc(e.id)}"`)}</div>`).join('')));
    return parts.join('');
  }
  const fold = (key, title, n, html) => (!n ? '' : `<button type="button" class="pg-fold" data-act="fold" data-fold="${key}" aria-expanded="${folds.has(key)}">${folds.has(key) ? '▾' : '▸'} ${title}</button>${folds.has(key) ? html() : ''}`);
  function stepHtml(s) {
    const id = stepId(s), on = open === id, p = s.portal, links = s.todo.length ? s.todo : s.links;
    const throwing = links.length ? linksText(links.length) + (s.fields.length ? `, +${fieldsText(s.fields.length)}` : '') : '';
    const meta = [s.tasks.filter((t) => s.done || !t.mark).map(taskText).join(', '), throwing, s.n > 1 ? pathText(s.dist) : ''].filter(Boolean).join(' · ');
    const next = s.late && it.now.steps.slice(s.n).find((x) => !x.stop);
    const notes = [s.bad && !s.done && linkBlockText(s.bad), next && `Стояла позже, чем нужно: перенесена перед шагом ${next.n}`].filter(Boolean);
    const may = !s.done && s.todo.length === s.links.length;
    return `<div class="pg-step${on ? ' on' : ''}${s.done ? ' done' : ''}${troubled(it.now, s) ? ' bad' : ''}"><button type="button" class="pg-open" data-act="open" data-s="${esc(id)}" aria-expanded="${on}"><span class="pg-n">${s.done ? '✓' : s.n}</span>` +
      `<span class="pg-what"><b>${esc(nameOf(p))}</b><span>${esc(meta)}</span>${notes.map((t) => `<span class="pg-warn">${esc(t)}</span>`).join('')}</span></button>` +
      (may && moving !== id ? btn('move', 'Перенести', ` data-s="${esc(id)}"`) : '') + (moving === id ? placesHtml(s) : '') + (on ? detailsHtml(p) : '') + '</div>';
  }
  function placesHtml(s) {
    const places = it.now.places(s);
    return `<select class="ui-select pg-places" data-move="${esc(stepId(s))}" aria-label="Куда перенести">${option('', places.length ? 'Куда…' : 'Переносить некуда', true)}${places.map((p) =>
      `<option value="${p.at}"${p.why ? ' disabled' : ''}>${esc((p.after ? `После ${p.after.n}: ${nameOf(p.after.portal)}` : 'В начало') + ' · ' + (p.why ? WHY[whyCode(p.why)] : `${signed(p.path)}, ${changeText(p.fields)}`))}</option>`).join('')}</select>`;
  }

  // an open row: the portal's role, what it takes, its links
  function detailsHtml(p) {
    const q = it.now.plan.portals.find((x) => x.key === p.key);
    const links = q ? it.now.plan.links.filter((e) => e.from === q || e.to === q).sort((x, y) => (x.from === q) - (y.from === q) || y.len - x.len) : [];
    return `<div class="pg-more">${links.length ? roleHtml(q) + factsHtml(q) : ''}${links.map((e) => {
      const out = e.from === q, o = out ? e.to : e.from;
      return `<div class="pg-link${e.pin ? ' pin' : ''}"><span class="pg-way${out ? ' out' : ''}" title="${out ? 'исходящий: кидать отсюда' : 'входящий: кидают сюда, нужен ключ'}">${out ? '→' : '←'}</span>` +
        `<button type="button" class="pg-far" data-act="portal" data-p="${esc(o.key)}" title="Перейти к порталу">${esc(nameOf(o))}</button><span class="pg-len">${pathText(e.len)}</span>` +
        `<button type="button" class="ui-btn pg-flip" data-act="turn" data-e="${esc(e.id)}" title="Развернуть линк" aria-label="Развернуть линк">⇄</button></div>`;
    }).join('')}${p.id ? btn('card', 'Карточка портала', ` data-p="${esc(p.key)}"`).replace('ui-btn', 'ui-btn pg-card') : ''}</div>`;
  }
  function factsHtml(p) {
    const facts = [], st = it.stock;
    if (p.inc) facts.push(`Ключей нужно ${p.inc}` + (st && p.id ? `, есть ${st.left(p.id)}` : ''));
    facts.push(`Исходящих ${p.out} из ${GAME.outLinks}`);
    const n = p.longest ? need(p.longest) : null;
    if (n) {
      const what = n.mean == null
        ? (n.unreachable ? 'дальности P8 со всеми модами не хватает' : `P8, 8 агентов L8 + ${n.amps ? ampsText(n.amps) : `усиление ×${n.boost.toFixed(1)}`}`)
        : `портал P${Math.ceil(n.mean - 1e-9)}` + (n.agents > 1 ? `, ${plural(n.agents, 'агент', 'агента', 'агентов')} L8` : '');
      facts.push(`Самый длинный линк ${pathText(p.longest)}: нужен ${what}${n.alts.length ? `, или ${n.alts.map(wayText).join(', или ')}` : ''}` + (p.level ? `. Сейчас P${p.level}, достаёт на ${pathText(linkRangeM(p.level))}` : ''));
    }
    return line(facts.map(esc).join('. '));
  }

  function goHtml() {
    const [marked, all] = it.progress;
    const run = built() ? '' : btn('run', `${marked ? 'Продолжить' : 'Начать'} линковку`).replace('ui-btn', 'ui-btn primary');
    return run + (marked ? btn('reset', 'Сбросить отметки', ` title="Отмечено линков: ${marked} из ${all}"`) : '');
  }

  // The prices, one after another: the panel is there already. First those of the links
  // left out, then of every portal to begin and to finish at, shown all at once; of a
  // plan too long to count they are left out
  function ask() {
    if (prices.busy) return;
    if (it.now.own && !built() && !prices.has('order')) { prices.count('order', { order: true }, () => { paintPrices(); }); return; }
    if (prices.skips(it.problems.filter((p) => p.hurdles).flatMap((p) => p.hurdles.filter((h) => p.hurdles.length === 1 || folds.has(h.id))), paintPrices)) return;
    const { own, tried } = it.now;
    const ends = [...el.querySelectorAll('[data-edge]:not(:disabled)')].map((s) => [s.dataset.edge, s]).sort(([x], [y]) => (y === 'end') - (x === 'end'));
    for (const [which, s] of ends) {
      if (own || tried[which] || sought > LOST_MS) continue;
      const left = [...s.options].filter((o) => o.value && !o.selected && !prices.has(`${which} ${o.value}`)).map((o) => o.value);
      if (!left.length) continue;
      prices.some(left.map((key) => `${which} ${key}`), { edge: which, portals: left.map(portalOf) }, (ms) => { sought += ms; ask(); if (!prices.busy) paintPrices(); });
      return;
    }
    const end = ends
      .filter(([which]) => (own || tried[which]) && spent <= (own ? ENDS_MS : BARRED_MS))
      .flatMap(([which, s]) => [...s.options].filter((o) => o.value && !o.selected).map((o) => [which, o.value])).find((x) => !prices.has(x.join(' ')));
    if (end) prices.count(end.join(' '), { edge: end[0], portal: portalOf(end[1]) }, (ms) => { spent += ms; ask(); if (!prices.busy) paintPrices(); });
  }

  // ---- what is pressed ----
  const ACTS = {
    check: onCheck, keys: onKeys, reset: onReset,
    draw: () => goTo('draw'), run: () => goTo('run'),
    more: (d) => { more.add(d.kind); paint(); },
    fold: (d) => { if (!folds.delete(d.fold)) folds.add(d.fold); paint(); },
    portal: (d) => pickPortal(d.p),
    step: (d) => { const s = stepOf(d.s); if (s) pick(d.s, s.portal); },
    open: (d) => {
      const p = stepOf(d.s)?.portal ?? portalOf(d.s);
      if (open === d.s) { open = null; moving = null; paint(); it.draw(); } else if (p) pick(d.s, p, true);
    },
    card: (d) => { const p = portalOf(d.p); if (p?.id) card(p); },
    move: (d) => { moving = d.s; paint(); el.querySelector('.pg-places')?.scrollIntoView({ block: 'nearest' }); },
    role: (d, b) => {
      const other = () => { const p = portalOf(d.p); return p && (rolesOf(input().route).get(p.key) ?? 'auto') !== d.role ? p : null; };
      if (!other()) return;
      for (const x of b.parentElement.children) { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); }
      soon(() => { const p = other(); if (p) role(p, d.role); });
    },
    turn: (d) => soon(() => turnById(d.e)),
    trace: (d) => { const hs = hurdlesOf(it.now, d.h); if (!hs.length) return; trace = new Set(hs.map((h) => h.id)); open = null; paint(); it.draw(); dock.fit(hs.flatMap((h) => h.ends), { maxZoom: Math.max(map.getZoom(), MAP.minPortalZoom) }); },
    skip: (d) => skip(d.ids.split(' ')),
    back: (d) => giveBack(d.ids.split(' ')),
    arrows: () => { const n = it.now.plan.pinned; edit(dropArrows(input()), (after) => `Ручные направления сброшены: ${n}${besides(after)}`); },
    unorder: () => edit(dropOrder(input()), rebuilt),
    // one after another, near enough for the map to show them
    unseen: () => { const { portals } = it.problems.find((p) => p.code === 'unseen'); show(portals[unseenAt++ % portals.length]); },
  };
  el.addEventListener('click', guard((e) => {
    const b = e.target.closest('[data-act]');
    if (b && it) ACTS[b.dataset.act](b.dataset, b);
  }));
  el.addEventListener('change', guard((e) => {
    const s = e.target, d = s.dataset, { value } = s;
    s.blur();
    if (d.raze != null) raze(hurdlesOf(it.now, d.raze), value);
    else if (d.edge) { if (edge(d.edge, value || null) === false) s.value = [...s.options].find((o) => o.defaultSelected)?.value ?? ''; } // nothing is drawn anew then
    else if (d.move) { const step = stepOf(d.move); if (step && value !== '') move(step, +value); }
    paint();
  }));
  // what has waited for the list to close
  el.addEventListener('focusout', () => setTimeout(() => { if (late) paint(); }));

  return {
    el, sign, signature, draw, drawn,
    // a recount: what there is to show, see `it`
    update(next) {
      if (it?.now !== next.now) { prices.clear(); spent = sought = 0; }
      if (!it) lean = null;
      it = next;
      paint();
    },
    status(status) { if (it) { it.status = status; if (busy()) { late = true; return; } paintCheck(); setBlock('look', lookHtml()); } },
    leave() { doIt(); cancelAnimationFrame(lean); lean = 0; arrows.set([]); numbers.set([]); open = moving = trace = it = null; more.clear(); folds.clear(); prices.stop(); },
    top() { el.scrollTop = 0; },
  };
}
