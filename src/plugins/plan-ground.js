// «Земля»: what building the plan takes, in one panel. On top what needs the player's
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
import { distanceM, geodesicPath } from '../map/geo.js';
import { linkRangeM } from '../game/link-rules.js';
import { esc } from '../ui/esc.js';
import { ampsText, planArrows, planNumbers, troubled, wayText } from './draw-linkplan.js';
import { edgesOf, dropArrows, dropOrder, keepOrder, priceOf, returnLinks, rolesOf, setEdge, setRaze, setRole, skipLinks, turnLink } from './plan-edits.js';
import { checkText, clearText } from './plan-check.js';
import { cap, changeText, fieldsText, keysText, linkBlockText, linkName, nameOf, pathText, planSteps, quoted, shortText, taskText, thingsText } from './plan-steps.js';
import { linksText, plural } from './plan-format.js';

const RING = '#ff8c1a', TRACE = '#fff';
const ROWS = 5; // of one kind shown at once
const UNDO_MS = 8000;
const ENDS_MS = 1500; // so much for the prices of the ends
const VIRUS = { ada: 'ADA Refactor', jarvis: 'JARVIS Virus' };
const ROLE = { in: 'Принимает', out: 'Кидает', auto: 'Авто' };
const one = (n) => n % 10 === 1 && n % 100 !== 11;
const num = (n) => n.toLocaleString('ru-RU');
const signed = (m) => (Math.abs(m) < 0.5 ? 'путь тот же' : `путь ${m > 0 ? '+' : '−'}${pathText(Math.abs(m))}`);
const btn = (act, text, more = '') => `<button type="button" class="ui-btn" data-act="${act}"${more}>${text}</button>`;
const option = (value, text, on) => `<option value="${esc(value)}"${on ? ' selected' : ''}>${esc(text)}</option>`;
// a portal's name in the text, that shows it on the map
const go = (p) => `<button type="button" class="pg-to" data-act="portal" data-p="${esc(p.key)}" title="Показать портал">${esc(nameOf(p))}</button>`;
const stepId = (s) => (s.stop ? 'stop ' : '') + s.portal.key + ' ' + (s.links[0]?.id ?? '');
const sideText = { mine: 'наш', neu: 'серый', enemy: 'под противником' };

// plans; dock; goTo(place); card(portal), cardBeside(portal): its card; onKeys(): the inventory asked
// again; onCheck(): the check asked for; onReset(): the marks taken off; ov, pane: where it draws
export function createGround({ map, dock, plans, ov, pane, goTo, card, cardBeside, onKeys, onCheck, onReset }) {
  const el = document.createElement('div');
  el.className = 'pg-body';
  const block = (cls) => { const b = document.createElement('div'); b.className = cls; el.append(b); return { el: b, html: null }; };
  const blocks = { sum: block('pg-sum'), check: block('pg-check'), look: block('pg-look'), order: block('pg-order'), go: block('pg-go') };

  // it: {input, now, problems, status, keysState, progress: [marked, all], area}
  let it = null, open = null, moving = null, trace = null, late = false, unseenAt = 0;
  const more = new Set(), folds = new Set(); // what is unfolded: kinds of problems, lists
  let prices = new Map(), pricing = null, spent = 0; // of leaving links out and of the ends: counted one at a time, spent: ms of it

  const input = () => it.input;
  const stepOf = (id) => it?.now.steps.find((s) => stepId(s) === id);
  const portalOf = (key) => it?.now.plan.portals.find((p) => p.key === key) ?? it?.now.steps.find((s) => s.portal.key === key)?.portal
    ?? it?.now.hurdles.flatMap((h) => h.ends).find((p) => p.key === key);

  // ---- edits ----
  // say(after): what it came to, by the steps as they are then
  function edit(change, say) {
    const id = plans.active()?.id, was = { route: plans.active()?.route ?? null, shapes: input().shapes };
    const text = say(planSteps({ ...input(), ...change }));
    moving = null;
    plans.setRoute(change.route, { shapes: change.shapes });
    const mine = JSON.stringify([change.route ?? null, change.shapes]);
    dock.say('flash', { text, button: { label: 'Отменить', onClick() {
      const p = plans.active();
      dock.say('flash', null);
      if (p?.id === id && JSON.stringify([p.route ?? null, p.shapes]) === mine) plans.setRoute(was.route, { shapes: was.shapes });
    } } }, UNDO_MS);
  }
  const diff = (after) => after.total.fields - it.now.total.fields;
  const besides = (after) => (diff(after) ? `, ${changeText(diff(after))}` : '');
  const costs = (fields) => (fields == null ? '' : `, ${changeText(fields)}`);
  const turn = (e) => edit(turnLink(input(), e), (after) => `Линк кинете с ${quoted(e.to, true)}${besides(after)}`);
  function role(p, value) {
    const change = setRole(input(), p, value === 'auto' ? null : value);
    edit(change, (after) => cap({ in: `${quoted(p)} принимает линки`, out: `${quoted(p)} кидает линки`, auto: `${quoted(p)}: направления выбирает приложение` }[value]) +
      besides(after) + (change.arrows ? `. Ручные стрелки у ${quoted(p, true)} сняты: ${change.arrows}` : ''));
  }
  const rebuilt = (after) => `Порядок перестроен: путь ${pathText(after.total.path)}, ${changeText(diff(after))}`;
  function move(s, at) {
    const to = it.now.places(s).find((p) => p.at === at);
    if (!to) return;
    edit(keepOrder(input(), to.steps), () => `Шаг перенесён. ${signed(to.path)[0].toUpperCase()}${signed(to.path).slice(1)}, ${changeText(to.fields)}`);
  }
  // with a list of the player's the ends are moved in it
  function edge(which, key) {
    const { now } = it;
    if (!now.own) {
      const p = key ? portalOf(key) : null, change = setEdge(input(), which, p), kept = edgesOf(change.route);
      edit(change, (after) => rebuilt(after) + (key && kept[which] !== key ? '. Начало и конец на одном портале: конец выбирает приложение' : ''));
      return;
    }
    const to = endPlace(which, key);
    if (to) move(to.step, to.at);
  }
  // in a list of the player's: the first or the last place its step can go to
  function endPlace(which, key) {
    const mine = it.now.steps.filter((s) => s.portal.key === key && !s.done), s = which === 'start' ? mine[0] : mine.at(-1);
    const all = s ? it.now.places(s) : [], to = which === 'start' ? all[0] : all.at(-1);
    return to && { ...to, step: s };
  }
  function raze(hurdles, value) {
    const p = value === '' ? undefined : value === 'others' ? null : portalOf(value), own = hurdles[0].mine;
    const change = setRaze(input(), hurdles, p), ids = new Set(hurdles.map((h) => h.id));
    edit(change, (after) => {
      const fell = p ? after.hurdles.filter((h) => ids.has(h.id) && h.portal) : [], step = fell.find((h) => h.portal.key === p.key)?.step;
      const sooner = !step && fell[0];
      const what = sooner ? cap(soonerText(sooner))
        : p ? `${own ? 'Вирус на' : 'Снести'} ${quoted(p)}` + (step ? `: шаг ${step.n}` : '')
        : p === null ? (own ? 'Снимут другие: своей остановки не будет' : 'Снесут другие: своей остановки не будет')
          : own ? 'Помеха останется' : 'Что снести, выбирает приложение';
      return what + besides(after);
    });
  }
  function skip(ids) {
    const auto = !it.now.own, change = skipLinks(input(), it.now, ids), cost = priceOf(input(), it.now, change);
    edit(change, () => `Пропущено: ${linksText(ids.length)}${costs(cost)}${auto ? '. Порядок закреплён' : ''}`);
  }
  function giveBack(ids) {
    const change = returnLinks(input(), ids), cost = priceOf(input(), it.now, change);
    edit(change, () => `Вернули: ${linksText(ids.length)}${costs(cost)}`);
  }

  // ---- on the map ----
  function show(p, near = true) {
    dock.center(p, near ? Math.max(map.getZoom(), MAP.minPortalZoom) : undefined);
    if (p.id) cardBeside(p);
  }
  function pick(id, p) {
    open = id; trace = null; moving = null;
    paint(); it.draw();
    show(p);
    el.querySelector('.pg-step.on')?.scrollIntoView({ block: 'nearest' });
  }
  // the portal's own step, or its row among those without one
  function pickPortal(key) {
    const p = portalOf(key), s = it.now.steps.find((x) => x.portal.key === key && !x.done) ?? it.now.steps.find((x) => x.portal.key === key);
    if (!p) return;
    if (!s) folds.add('idle');
    pick(s ? stepId(s) : key, p);
  }
  function draw(layer) {
    planArrows(it.now.plan, map, layer, pane, (e) => { const l = it.now.plan.links.find((x) => x.id === e.id); if (l) turn(l); });
    planNumbers(it.now, layer, pane);
    const s = stepOf(open), p = s?.portal ?? portalOf(open);
    if (p) L.circleMarker([p.lat, p.lng], { radius: 16, color: RING, weight: 4, fill: false, interactive: false, className: 'dx-pulse', ...ov }).addTo(layer);
    for (const h of trace ? it.now.hurdles.filter((x) => trace.has(x.id)) : []) {
      const pts = h.ends.map((q) => [q.lat, q.lng]);
      L.polyline(geodesicPath(h.field ? [...pts, pts[0]] : pts), { color: TRACE, weight: 3, opacity: 0.9, dashArray: '7,6', interactive: false, className: 'dx-pulse', ...ov }).addTo(layer);
    }
  }
  // what the drawing depends on
  const drawn = () => [open, trace && [...trace].join(), it.now.plan.links.map((e) => e.id + '>' + e.from.key + (e.pin ? '!' : '')).join(),
    it.now.steps.map((s) => (s.done ? '' : s.n) + '@' + s.portal.key + (troubled(it.now, s) ? '!' : '')).join()].join(';');

  // ---- the panel ----
  const setBlock = (name, html) => { const b = blocks[name]; if (b.html !== html) { b.el.innerHTML = b.html = html; b.el.hidden = !html; } };
  const busy = () => document.activeElement?.tagName === 'SELECT' && el.contains(document.activeElement);

  function paint() {
    if (!it) return;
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
    setBlock('go', goHtml());
    price();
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

  // problems, in their order; more than ROWS of a kind are folded
  function lookHtml() {
    const parts = ['<h4>На что обратить внимание</h4>'], kinds = new Map();
    const wrong = it.problems.filter((p) => !p.ok), fine = it.problems.filter((p) => p.ok);
    if (!wrong.length) parts.push(`<p class="pg-clear">${esc(clearText(it.status))}</p>`);
    for (const p of wrong) { if (!kinds.has(p.code)) kinds.set(p.code, []); kinds.get(p.code).push(p); }
    for (const [kind, rows] of kinds) {
      const shown = more.has(kind) ? rows : rows.slice(0, ROWS);
      parts.push(...shown.map((p) => `<div class="pg-item">${WORDS[p.code](p)}</div>`));
      if (rows.length > shown.length) parts.push(btn('more', `Ещё ${rows.length - shown.length}`, ` data-kind="${kind}"`));
    }
    const unpack = fine.reduce((s, p) => s + p.keys.unpack, 0);
    parts.push(fold('keys', `Ключей хватает: ${plural(fine.length, 'портал', 'портала', 'порталов')}${unpack ? `, ${keysText(unpack)} в капсулах` : ''}`, fine.length,
      () => fine.map((p) => `<div class="pg-item">${portalHtml(p)}</div>`).join('')));
    return parts.join('');
  }
  const line = (text, cls = '') => `<p${cls ? ` class="${cls}"` : ''}>${text}</p>`;
  const row = (...buttons) => `<div class="pg-row">${buttons.filter(Boolean).join('')}</div>`;
  // What is in the way: a block for each portal it falls with, one choice for all of it.
  // Of several each can be opened for a choice of its own, and then parts from the rest
  const choiceOf = (hurdles) => {
    const [h] = hurdles, own = h.mine, ends = h.ends.filter((q) => hurdles.every((x) => x.ends.some((v) => v.key === q.key)));
    const advised = hurdles.every((x) => x.said === undefined), value = advised ? '' : hurdles.every((x) => x.said === h.said) ? h.said ?? 'others' : h.portal.key;
    const options = own
      ? [option('', 'Оставить', advised), ...ends.map((q) => option(q.key, `Вирус на ${quoted(q)}${apart(q)}`, value === q.key)), option('others', 'Снимут другие', value === 'others')]
      : [option('', advised ? `${nameOf(h.portal)} · советуем` : 'Как советует приложение', advised),
        ...ends.filter((q) => !advised || q.key !== h.portal.key).map((q) => option(q.key, nameOf(q) + apart(q), value === q.key)), option('others', 'Снесут другие', value === 'others')];
    return `<label class="pg-pick"><span>${own ? 'Что сделать' : 'Снести'}</span><select class="ui-select" data-raze="${esc(hurdles.map((x) => x.id).join(' '))}">${options.join('')}</select></label>`;
  };
  // the ends without names are told apart by where they are
  const apart = (q) => (q.name ? '' : `, ${pathText(Math.min(...it.now.plan.portals.map((p) => distanceM([p.lat, p.lng], [q.lat, q.lng]))))} от плана`);
  const showBtn = (hurdles) => btn('trace', 'Показать', ` data-h="${esc(hurdles.map((h) => h.id).join(' '))}"`);
  function skipBtn(h) {
    if (h.field) return '';
    const n = h.over.length, cost = prices.get(h.over.join(' '));
    return btn('skip', `Пропустить ${n > 1 ? linksText(n) : 'линк'}${cost == null ? '' : ` · ${changeText(cost)}`}`, ` data-ids="${esc(h.over.join(' '))}"`);
  }
  // one of them; by: the portal it falls with, told already
  function hurdleText(h, by) {
    if (h.field) return `поле · накрывает ${plural(h.under.size, 'портал', 'портала', 'порталов')}`;
    const [a, b] = h.ends, len = pathText(distanceM([a.lat, a.lng], [b.lat, b.lng]));
    return `${by ? `линк на ${quoted(a.key === by.key ? b : a)}` : linkName(h.ends)}, ${len} · пересекает ${linksText(h.over.length)}`;
  }
  const soonerText = (h) => `${h.field ? 'поле' : 'линк'} уйдёт раньше, с порталом ${h.portal.name ? quoted(h.portal) : 'без имени'}: шаг ${h.step.n}`;
  const actsOf = (h) => (it.now.faction ? choiceOf([h]) : '') + (h.said && h.portal && h.said !== h.portal.key ? line(esc(cap(soonerText(h)))) : '') + row(showBtn([h]), skipBtn(h));
  function hurdlesHtml(title) {
    return (p) => {
      const { hurdles } = p, head = line(esc(title(p)), 'pg-warn');
      if (hurdles.length === 1) return head + line(esc(cap(hurdleText(hurdles[0], p.portal)))) + actsOf(hurdles[0]);
      const shown = more.has(p.key) ? hurdles : hurdles.slice(0, ROWS);
      return head + (p.code === 'blocked' ? '' : choiceOf(hurdles)) + row(showBtn(hurdles)) + shown.map((h) => {
        const on = folds.has(h.id);
        return `<button type="button" class="pg-fold pg-thing" data-act="fold" data-fold="${esc(h.id)}" aria-expanded="${on}">${on ? '▾' : '▸'} ${esc(hurdleText(h, p.portal))}</button>${on ? `<div class="pg-part">${actsOf(h)}</div>` : ''}`;
      }).join('') + (hurdles.length > shown.length ? btn('more', `Ещё ${hurdles.length - shown.length}`, ` data-kind="${esc(p.key)}"`) : '');
    };
  }
  // «линк», «2 линка и поле» with the verb and whose they are
  const single = ({ hurdles: hs }) => (hs.every((h) => h.field === hs[0].field) && one(hs.length));
  const things = (p, your) => (your ? (hs => (hs.length > 1 ? 'ваши ' : hs[0].field ? 'ваше ' : 'ваш '))(p.hurdles) : '') + thingsText(p.hurdles);
  const falls = (p, your) => `${single(p) ? 'уйдёт' : 'уйдут'} ${things(p, your)}, шаг ${p.step.n}`;
  const WORDS = {
    agent: () => line('Не знаем вашу фракцию: что снести, что захватить и где не хватит ключей, не посчитать', 'pg-warn') +
      (it.status.state === 'busy' ? line('Загружаем ваш профиль…') : row(btn('check', 'Повторить', it.status.wait ? ' disabled' : ''))),
    self: (p) => line(`План пересекает сам себя: ${plural(p.n, 'раз', 'раза', 'раз')}. Из двух линков построится один`, 'pg-warn') + row(btn('draw', 'Исправить в «Рисунке»')),
    blocked: hurdlesHtml((p) => `${single(p) ? 'Мешает' : 'Мешают'} ${things(p)}`),
    stays: hurdlesHtml((p) => `${single(p) ? 'Мешает' : 'Мешают'} ${things(p, true)}: часть линков не кинуть`),
    raze: hurdlesHtml((p) => `Снести ${quoted(p.portal)}: ${falls(p)}`),
    flip: hurdlesHtml((p) => `Вирус на ${quoted(p.portal)}: ${falls(p, true)}`),
    others: hurdlesHtml((p) => `Ждём, пока другие снимут ${things(p, p.hurdles[0].mine)}`),
    virus: (p) => line(`Нужно ${VIRUS[p.kind]}: ${p.need}, в инвентаре ${p.have}`, 'pg-warn'),
    step: (p) => line(esc(`Шаг ${p.step.n}, ${quoted(p.step.portal)}: ${p.by ? `портал накроет поле шага ${p.by.n}` : p.step.bad?.marks ? linkBlockText(p.step.bad) : 'портал уже под полем'}`), 'pg-warn') + row(btn('step', 'Показать', ` data-s="${esc(stepId(p.step))}"`)),
    lost: (p) => line(esc(`Шаг ${p.step.n}: линк замыкает ${fieldsText(p.n)} с одной стороны, образуется одно, самое большое`), 'pg-warn') + row(btn('step', 'Показать', ` data-s="${esc(stepId(p.step))}"`)),
    portal: portalHtml,
    unseen: (p) => line(`Порталов без данных: ${p.portals.length}`, 'pg-warn') + row(btn('unseen', 'Показать')),
    loose: (p) => line(`Вершин без портала: ${p.portals.length}. Приблизьте карту к ним`, 'pg-warn'),
    stock: () => (it.keysState === 'loading' ? line('Инвентарь загружается…')
      : line('Инвентарь не загружен: сколько ключей есть, неизвестно', 'pg-warn') + row(btn('keys', 'Повторить'))),
  };
  function portalHtml({ portal: p, keys: k, out, range: r, alone }) {
    const said = k && (k.miss ? `<span class="pg-warn">не хватает ${keysText(k.miss)}</span>` : '<span class="pg-fine">ключей хватает</span>');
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
    const parts = ['<h4>Порядок</h4>', line('Нажмите стрелку на карте, чтобы кинуть линк с другой стороны.')];
    parts.push(row(plan.pinned && btn('arrows', `Сбросить ручные направления (${plan.pinned})`), now.own && btn('unorder', 'Сбросить порядок')));

    const throwing = steps.filter((s) => !s.done), { start, end } = now.own ? { start: throwing[0]?.portal.key, end: throwing.at(-1)?.portal.key } : edgesOf(input().route);
    const of = [...new Map((now.own ? throwing.map((s) => s.portal) : plan.portals.filter((p) => p.inc || p.out)).map((p) => [p.key, p])).values()]
      .sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'ru'));
    const cost = (which, p) => { const c = spent <= ENDS_MS && prices.get(which + ' ' + p.key); return c ? ` · ${signed(c.path)}${c.fields ? `, ${changeText(c.fields)}` : ''}` : ''; };
    const edges = (which, text, value, off) => `<label><span>${text}</span><select class="ui-select" data-edge="${which}"${off ? ' disabled title="Линковка уже начата"' : ''}>` +
      (now.own ? '' : option('', 'Авто', !value)) + of.map((p) => option(p.key, nameOf(p) + (p.key === value ? '' : cost(which, p)), p.key === value)).join('') + '</select></label>';
    if (throwing.length) parts.push(`<div class="pg-edges">${edges('start', 'Начать с', start, begun && !now.own)}${edges('end', 'Закончить на', end)}</div>`);
    const first = throwing[0];
    if (!now.own && start && !begun && first?.stop && first.portal.key !== start) parts.push(line(esc(`Сначала остановка: ${first.tasks.map(taskText).join(', ')} ${quoted(first.portal)}`)));

    parts.push(`<div class="pg-steps">${steps.map(stepHtml).join('')}</div>`);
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
  // why the step can't go there
  const whyText = (w) => (w.cover ? 'портал накроет поле' : w.cover === null ? 'портал под полем' : w.self ? 'линк пересечёт брошенный' : 'мешает линк на карте');
  function placesHtml(s) {
    const places = it.now.places(s);
    return `<select class="ui-select pg-places" data-move="${esc(stepId(s))}" aria-label="Куда перенести">${option('', places.length ? 'Куда…' : 'Переносить некуда', true)}${places.map((p) =>
      `<option value="${p.at}"${p.why ? ' disabled' : ''}>${esc((p.after ? `После ${p.after.n}: ${nameOf(p.after.portal)}` : 'В начало') + ' · ' + (p.why ? whyText(p.why) : `${signed(p.path)}, ${changeText(p.fields)}`))}</option>`).join('')}</select>`;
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
    const n = p.need;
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
    return btn('run', `${marked ? 'Продолжить' : 'Начать'} линковку`).replace('ui-btn', 'ui-btn primary') + (marked ? btn('reset', `Сбросить ${marked}/${all}`, ' title="Снять все отметки"') : '');
  }

  // The prices, one after another: the panel is there already. First those of the links
  // left out, then of every portal to begin and to finish at, shown all at once; of a
  // plan too long to count they are left out
  function price() {
    clearTimeout(pricing);
    const left = it.problems.filter((p) => p.hurdles).flatMap((p) => p.hurdles.filter((h) => !h.field && (p.hurdles.length === 1 || folds.has(h.id))))
      .map((h) => h.over).find((ids) => !prices.has(ids.join(' ')));
    if (left) {
      pricing = setTimeout(() => {
        prices.set(left.join(' '), priceOf(input(), it.now, skipLinks(input(), it.now, left)));
        paint();
      }, 30);
      return;
    }
    const ends = [...el.querySelectorAll('[data-edge]:not(:disabled)')].flatMap((s) => [...s.options].filter((o) => o.value && !o.selected).map((o) => [s.dataset.edge, o.value]))
      .filter((x) => !prices.has(x.join(' ')));
    if (ends.length && spent <= ENDS_MS) pricing = setTimeout(() => countEnds(ends), 30);
  }
  function countEnds([[which, key], ...rest]) {
    const t = performance.now();
    prices.set(which + ' ' + key, endPrice(which, key));
    spent += performance.now() - t;
    if (spent > ENDS_MS) return;
    if (rest.length) pricing = setTimeout(() => countEnds(rest)); else paint();
  }
  function endPrice(which, key) {
    if (it.now.own) { const to = endPlace(which, key); return to && { path: to.path, fields: to.fields }; }
    const { total } = planSteps({ ...input(), ...setEdge(input(), which, portalOf(key)) });
    return { path: total.path - it.now.total.path, fields: total.fields - it.now.total.fields };
  }

  // ---- what is pressed ----
  const hurdlesOf = (ids) => { const all = new Set(ids.split(' ')); return it.now.hurdles.filter((h) => all.has(h.id)); };
  const ACTS = {
    check: onCheck, keys: onKeys, reset: onReset,
    draw: () => goTo('draw'), run: () => goTo('run'),
    more: (d) => { more.add(d.kind); paint(); },
    fold: (d) => { if (!folds.delete(d.fold)) folds.add(d.fold); paint(); },
    portal: (d) => pickPortal(d.p),
    step: (d) => { const s = stepOf(d.s); if (s) pick(d.s, s.portal); },
    open: (d) => {
      const p = stepOf(d.s)?.portal ?? portalOf(d.s);
      if (open === d.s) { open = null; moving = null; paint(); it.draw(); } else if (p) pick(d.s, p);
    },
    card: (d) => { const p = portalOf(d.p); if (p?.id) card(p); },
    move: (d) => { moving = d.s; paint(); el.querySelector('.pg-places')?.scrollIntoView({ block: 'nearest' }); },
    role: (d) => { const p = portalOf(d.p); if (p && (rolesOf(input().route).get(p.key) ?? 'auto') !== d.role) role(p, d.role); },
    turn: (d) => { const e = it.now.plan.links.find((x) => x.id === d.e); if (e) turn(e); },
    trace: (d) => { const hs = hurdlesOf(d.h); if (!hs.length) return; trace = new Set(hs.map((h) => h.id)); open = null; paint(); it.draw(); dock.fit(hs.flatMap((h) => h.ends), { maxZoom: Math.max(map.getZoom(), MAP.minPortalZoom) }); },
    skip: (d) => skip(d.ids.split(' ')),
    back: (d) => giveBack(d.ids.split(' ')),
    arrows: () => { const n = it.now.plan.pinned; edit(dropArrows(input()), (after) => `Ручные направления сброшены: ${n}${besides(after)}`); },
    unorder: () => edit(dropOrder(input()), rebuilt),
    // one after another, near enough for the map to show them
    unseen: () => { const { portals } = it.problems.find((p) => p.code === 'unseen'); show(portals[unseenAt++ % portals.length]); },
  };
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (b && it) ACTS[b.dataset.act](b.dataset);
  });
  el.addEventListener('change', (e) => {
    const s = e.target, d = s.dataset, { value } = s;
    s.blur();
    if (d.raze != null) raze(hurdlesOf(d.raze), value);
    else if (d.edge) edge(d.edge, value || null);
    else if (d.move) { const step = stepOf(d.move); if (step && value !== '') move(step, +value); }
    paint();
  });
  // what has waited for the list to close
  el.addEventListener('focusout', () => setTimeout(() => { if (late) paint(); }));

  return {
    el, draw, drawn, turn,
    // a recount: what there is to show, see `it`
    update(next) {
      if (it?.now !== next.now) { prices = new Map(); spent = 0; }
      it = next;
      paint();
    },
    status(status) { if (it) { it.status = status; if (busy()) { late = true; return; } paintCheck(); setBlock('look', lookHtml()); } },
    leave() { open = moving = trace = it = null; more.clear(); folds.clear(); clearTimeout(pricing); },
    top() { el.scrollTop = 0; },
  };
}
