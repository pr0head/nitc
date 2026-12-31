// «Параметры» of a plan of any type but one's own drawing: what it is worked out from, in one panel, and the
// zones on the map to be moved with the finger. On top what the calculation says (param-work.js),
// then the numbers, those of «Шаги», and the parameters; «Пересчитать» at the bottom. A
// press of a portal leaves it out or takes it back. A portal or a contour is picked by the
// steps of a new plan (plan-create.js).
//
// Any change is in the plan at once and is worked out by itself; while it is, the drawing of
// before stays, pale.
import L from 'leaflet';
import './plan-params.css';
import { MAP } from '../config.js';
import { coordKey, fieldBank } from '../game/link-rules.js';
import { geodesicPath } from '../map/geo.js';
import { esc } from '../ui/esc.js';
import { PENCIL } from '../ui/icons.js';
import { narrow, phone } from '../ui/phone.js';
import { createContour } from './area-contour.js';
import { drawingInk } from './draw-color.js';
import { traceLine } from './plan-trace.js';
import { nameInRow } from './name-row.js';
import { linksOf } from './draw-links.js';
import { beyondText, compareText, errorText, moreText, nestMore, nestText, notesText, roundText, scaleText, staleText, standText, sumText } from './param-words.js';
import { heldHtml, pauseHtml, pauseUntil, tickPauses, waitAttr } from './pause-line.js';
import { heldIn, OUT_MAX, rebased, ZONE_NAME_MAX, zoneNames, zonePoints, zonesOf } from './plan-recipe.js';
import { KINDS } from './plan-types.js';
import { inRing, stretched } from './ring.js';

export { createSteps } from './plan-create.js';

// of the points the one nearest to the middle of them all
function middleOf(points) {
  const mid = (k) => points.reduce((sum, p) => sum + p[k], 0) / points.length, [lat, lng] = [mid('lat'), mid('lng')];
  const far = (p) => (p.lat - lat) ** 2 + ((p.lng - lng) * Math.cos(lat * Math.PI / 180)) ** 2;
  return points.reduce((a, b) => (far(b) < far(a) ? b : a));
}
const GONE = '#ff6b6b', COMES = '#ffe14a'; // .pp-gone, .pp-new
const QUIET_MS = 300; // a calculation as fast as that says nothing
const btn = (act, text, more = '') => `<button type="button" class="ui-btn" data-act="${act}"${more}>${text}</button>`;
const seg = (act, now, list) => list.map(([value, text]) => `<button type="button" data-act="${act}" data-v="${value}" class="${value === now ? 'on' : ''}" aria-pressed="${value === now}">${text}</button>`).join('');
const check = (act, on, text) => `<label class="pp-check"><input type="checkbox" data-act="${act}"${on ? ' checked' : ''}><span>${text}</span></label>`;
const RAZE = [['', 'Обходить'], ['1', 'Планировать снос']];

// recipe(): the parameters of the open plan; work: param-work.js; numbers(): {now, fresh} of the plan (plan-figures.js) or null;
// known(recipe): the portals in the zones by the map loaded, or null; portalAt(latlng): the one pressed, or null;
// nameAt(portal), idAt(portal): by the map; card(portal): opens it; pick(what, k): the steps; undo(): of the drawing; goTo(place); flash(text); tooBig(ring, was); pale(on): the drawing of before;
// beyond(shapes): the portals of the plan, or of these shapes, in no zone;
// ov, pane: where it draws
export function createParams({ map, dock, ov, pane, nameAt, idAt, card, plan, recipe, work, numbers, known, begun = () => false, portalAt, pick, undo, goTo, flash, tooBig, pale, beyond }) {
  // a plan of old knows its portals by their places alone
  const nameOf = (p) => p.name || nameAt(p) || 'Портал без названия';
  const el = document.createElement('div');
  el.className = 'pp-box';
  el.innerHTML = '<div class="pp-scroll"></div>';
  const scroll = el.firstChild, blocks = {};
  for (const [k, where] of [['state', scroll], ['sum', scroll], ['body', scroll], ['foot', el]]) {
    const b = document.createElement('div');
    b.className = 'pp-' + k; where.append(b);
    blocks[k] = { el: b, html: null };
  }
  blocks.state.el.setAttribute('role', 'status');
  let on = false, folded = false, quiet = null, pause = null, pauseOf = null, asking = null, naming = null; // naming: finish() of name-row.js
  const fresh = L.layerGroup(); // the drawing that waits for the answer
  const lit = L.layerGroup(); let litKey = null; // what «Показать» has shown of the links that stand in the way

  const contour = createContour({ map, ov, pane, tooBig, flash,
    change(zones) {
      const [ring, ...rings] = zones;
      work.change('Зона возвращена', { ...recipe(), ring, rings });
    },
    // the sheet out of the way of the finger
    dragging(now) {
      if (now ? narrow.matches && !dock.folded : folded) { folded = now; dock.setFold(now); }
    },
    tapped: (latlng) => tap(latlng),
  });

  // ---- the panel ----
  function put(k, html) {
    const b = blocks[k];
    if (b.html === html) return;
    const was = document.activeElement, act = b.el.contains(was) && was.dataset.act, v = was?.dataset?.v;
    b.el.innerHTML = b.html = html;
    b.el.hidden = !html;
    // the button pressed with the keyboard is still under it
    if (act) (b.el.querySelector(`[data-act="${act}"]${v == null ? '' : `[data-v="${CSS.escape(v)}"]`}`) ?? b.el.querySelector(`[data-act="${act}"]`))?.focus();
  }
  // names of the portals that are in no zone and not in the drawing that is to come
  function goingOut(next) {
    const stay = new Set(next.flatMap((s) => s.latLngs).map(coordKey));
    return beyond().filter((p) => !stay.has(coordKey(p))).map((p) => nameAt(p) ?? '');
  }
  function stateHtml(r) {
    const { busy, ask, error } = work;
    if (busy) {
      const { phase, progress } = busy;
      if (quiet !== true) return '';
      return `<div class="pp-line"><span>${phase === 'held' ? heldHtml(busy) : phase === 'load' ? 'Загружаю карту зоны…' : `Считаю план${progress > 0 ? `: ${Math.round(progress * 100)} %` : '…'}`}</span>${btn('stop', 'Отмена')}</div>`;
    }
    if (ask) {
      const { title, lines, gone, added } = compareText(ask.result, { raze: r.capture, beyond: goingOut(ask.result.next.shapes) });
      // what of it is what on the map, see draw()
      const key = [gone > 0 && `<span><i class="pp-gone"></i>исчезнут: ${gone}</span>`, added > 0 && `<span><i class="pp-new"></i>появятся: ${added}</span>`].filter(Boolean);
      return `<div class="pp-ask"><b>${title}</b>${lines.map((t) => `<p>${esc(t)}.</p>`).join('')}${key.length ? `<p class="pp-key">Линки на карте: ${key.join('')}</p>` : ''}</div>`;
    }
    if (error) {
      const { text, retry, raze, pause: wait } = errorText(error, r.type);
      if (wait && pauseOf !== error) { pauseOf = error; pause = pauseUntil(wait); }
      return `<div class="pp-line pp-bad"><span>${[text && esc(text), wait && pauseHtml(pause)].filter(Boolean).join('. ')}</span>${retry ? btn('again', 'Повторить', wait ? waitAttr(pause) : '') : raze ? btn('raze', 'Планировать снос', ' data-v="1"') : ''}</div>`;
    }
    const stale = staleText(work.edits, work.changed);
    return stale ? `<p class="pp-warn">${stale}</p>` : '';
  }
  // on which side of the base the zones are: 1, -1, 0: on both
  function sideOf(r) {
    if (r.base.length < 2) return null;
    const banks = new Set(zonesOf(r).flat().map((p) => fieldBank(r.base[0], r.base[1], p)).filter(Boolean));
    return banks.size === 1 ? [...banks][0] : banks.size ? 0 : null;
  }
  const crosses = (r) => r.base.length === 2 && zonesOf(r).some((z) => new Set(z.map((p) => fieldBank(r.base[0], r.base[1], p)).filter(Boolean)).size > 1);
  function zoneOf(r, { used }) {
    const all = heldIn(r) ?? known(r); // none is less than the plan has: a portal may be new there
    return { portals: all == null ? null : Math.max(all, used), used };
  }
  function sumHtml(r) {
    const got = numbers(), { last } = work;
    if (!plan().shapes.length || !got) return '';
    const { now } = got;
    // of the anchors as they are now the drawing of before says nothing
    const nest = now.layers > 0 && !rebased(plan().area, r), more = nest ? nestMore(now) : moreText(now, zoneOf(r, now));
    return `<p class="pp-main">${nest ? nestText(now) : sumText(now)}</p><p class="pp-more">${more}</p>` +
      [...choices(r).map(([control, state]) => control.warn(state)).filter(Boolean), ...notesText(last ?? {}, zoneNames(r), r.type)].map((t) => `<p class="pp-note">${esc(t)}</p>`).join('');
  }
  const row = (p, more, acts, card = '') => `<div class="pp-row"><span class="pp-name">${card ? `<button type="button" class="pp-to" ${card} title="Показать портал">${esc(nameOf(p))}</button>` : `<b title="${esc(nameOf(p))}">${esc(nameOf(p))}</b>`}${more ? `<small>${more}</small>` : ''}</span>${acts}</div>`;
  function bodyHtml(r) {
    const { anchors, anchor, zones: said, own, razes } = KINDS[r.type], zones = zonesOf(r), names = zoneNames(r), auto = r.base.some((p) => p.auto), out = [];
    // of the whole plan, so above all that it is made of
    if (zones.length) out.push(`<div class="pg-row">${btn('fit', 'Показать план')}</div>`);
    for (const { key, control } of own) if (control?.scale) out.push(`<h4>${control.title}</h4>`, scaleHtml(r, key, control));
    for (const [control, state, key] of choices(r)) out.push(choiceHtml(key, control, state));
    if (!said.first) baseHtml();
    zoneHtml();
    if (said.first) baseHtml();
    function baseHtml() {
      if (anchors) out.push(`<h4>${anchor.title}</h4>`);
      for (let k = 0; k < anchors; k++) {
        const p = r.base[k], label = anchor.each[k];
        out.push(p ? row(p, p.auto ? 'подобран' : anchor.own, btn('base', 'Изменить', ` data-v="${k}" aria-label="Изменить ${label}"`))
          : `<div class="pp-row"><span class="pp-name">${anchor.none}</span>${btn('base', 'Выбрать', ` data-v="${k}" aria-label="Выбрать ${label}"`)}</div>`);
      }
      if (auto) out.push(`<div class="pg-row">${btn('anew', 'Подобрать заново')}</div>`);
      if (auto) out.push(`<p class="pp-hint">${anchor.found}</p>`);
    }
    function zoneHtml() {
      out.push(`<h4>${zones.length > 1 ? said.titles : said.title}</h4>`);
      if (!zones.length) out.push(`<div class="pp-row"><span class="pp-name">Не задана</span>${btn('zone', 'Обвести на карте', ' data-v="0"')}</div>`);
      else {
        zones.forEach((_, k) => {
          const name = esc(names[k] || said.name), icon = (act, title, text) => `<button type="button" class="ui-icon" data-act="${act}" data-v="${k}" title="${title}" aria-label="${title}: ${name}">${text}</button>`;
          // the only one stays: without it there is nothing to work out
          out.push(`<div class="pp-row"><span class="pp-name"><button type="button" class="pp-to" data-act="see" data-v="${k}" title="Показать на карте">${name}</button></span>${icon('name', 'Переименовать зону', PENCIL)}${zones.length > 1 ? icon('nozone', 'Удалить зону', '×') : ''}</div>`);
        });
        const apart = work.busy ? [] : beyond();
        if (apart.length) out.push(`<div class="pp-line pp-warn"><span>${esc(beyondText(apart.map((p) => nameAt(p) ?? '')))}</span>${btn('take', 'Включить в зону')}</div>`);
        out.push(`<p class="pp-hint">${plan().area?.ring ? '' : 'Зона проведена вокруг вершин плана. '}Точки на карте можно двигать. Кружок на стороне добавит точку, нажатие на точку предложит её удалить</p>`);
        if (said.across && crosses(r)) out.push(`<p class="pp-hint">${said.across}</p>`);
        if (said.most > 1 && zones.length >= said.most) out.push(`<p class="pp-hint">${said.full(said.most)}</p>`);
        else if (said.most > 1) {
          out.push(`<div class="pg-row">${btn('zone', 'Добавить зону', ` data-v="${zones.length}"`)}</div>`);
          if (said.beside && sideOf(r)) out.push(`<p class="pp-hint">${said.beside}</p>`);
        }
      }
    }
    for (const { key, control } of own) {
      if (!control || control.scale || control.first) continue; // the last two are above the zone
      const { title, list, text } = control;
      out.push(list ? `<h4>${title}</h4><div class="seg pp-ways" role="group" aria-label="${title}">${seg(key, r[key], list)}</div>` : check(key, r[key], text));
    }
    const round = !r.capture && roundText(work.last?.stats.zone);
    if (!razes) out.push(`<h4>Мешающие линки</h4><div class="seg pp-raze" role="group" aria-label="Мешающие линки">${seg('raze', r.capture ? '1' : '', RAZE)}</div>`);
    if (razes) out.push('<p class="pp-hint">Порталы и линки противника, которые мешают, план снесёт. Что и когда, показывают <button type="button" class="pp-to" data-act="ground">«Шаги»</button></p>');
    else if (r.capture) out.push('<p class="pp-hint">Что и когда снести, показывают <button type="button" class="pp-to" data-act="ground">«Шаги»</button></p>');
    else if (round) out.push(`<p class="pp-hint">${round}</p>`);
    if (r.capture) {
      (work.last?.stats.stands ?? []).forEach((it, k) => out.push(`<p class="pp-hint pp-note">${esc(standText(it, nameAt))}</p><div class="pg-row">${btn('stand', 'Показать', ` data-v="${k}" aria-pressed="${standKey(it) === litKey}"`)}${razable(it) ? btn('down', 'Снести', ` data-v="${k}"`) : ''}</div>`));
      if (r.down.length) out.push('<h4>Снос за зоной</h4>', ...r.down.map((p, k) => row(p, '', `<button type="button" class="ui-icon" data-act="nodown" data-v="${k}" title="Не сносить" aria-label="Не сносить ${esc(nameOf(p))}">×</button>`)));
    }
    out.push(`<h4>Исключённые порталы${r.out.length > 1 ? `: ${r.out.length}` : ''}</h4>`);
    if (!r.out.length) out.push(`<p class="pp-hint">Нет. ${map.getZoom() >= MAP.minPortalZoom ? 'Нажмите портал на карте, чтобы исключить его' : 'Чтобы исключить портал, приблизьте карту и нажмите его'}${r.capture ? '. Исключённый портал противника план не сносит' : ''}</p>`);
    else r.out.forEach((p, k) => out.push(row(p, '', `<button type="button" class="ui-icon" data-act="back" data-v="${k}" title="Вернуть в план" aria-label="Вернуть в план ${esc(nameOf(p))}">×</button>`, idAt(p) && `data-act="card" data-v="${k}"`)));
    return out.join('');
  }
  // The numbers to choose from that stand above the zone, each with what is known of it (`first` of plan-types.js)
  function choices(r) {
    const list = KINDS[r.type].own.filter(({ control }) => control?.first);
    if (!list.length) return [];
    const got = numbers(), known = !(work.busy || work.ask || (work.error && work.changed)) && got?.fresh;
    return list.map(({ key, control }) => [control, { asked: r[key], now: known ? got.now.tall : 0, begun: begun() || !!got?.now.begun, told: (known && work.still && work.last?.stats.choice) || null }, key]);
  }
  function choiceHtml(key, { title, list, off, hint }, state) {
    const now = state.now || state.asked, said = hint(state);
    const buttons = list.map(([v, text]) => { const why = off(v, state); return `<button type="button" data-act="${key}" data-v="${v}" class="${v === now ? 'on' : ''}" aria-pressed="${v === now}"${why ? ' disabled' : ''}>${why ? text.replace(/<span>.*<\/span>/, `<span>${why}</span>`) : text}</button>`; });
    return `<h4>${title}</h4><div class="seg pp-ways" role="group" aria-label="${title}">${buttons.join('')}</div>${said ? `<p class="pp-hint">${said}</p>` : ''}`;
  }
  let counted = 0; // the number shown: a press of + or − goes from it
  // The number there is in the drawing, or the one asked for while it is worked out or waits for the answer
  function scaleHtml(r, key, { title, scale }) {
    const got = numbers(), told = work.still ? work.last?.stats.scale : null, pending = work.busy || work.ask || work.error || !got?.fresh || !got.now.tall, n = pending ? r[key] : got.now.tall;
    counted = n;
    const { price, notes } = scaleText(pending ? null : told, scale, n, pending ? 0 : got.now.least), least = Math.max(scale.least, pending ? 0 : got.now.least);
    const step = (by, sign, label, off) => `<button type="button" class="ui-btn pp-step" data-act="${key}" data-v="${by}" aria-label="${title}: ${label}"${off ? ' disabled' : ''}>${sign}</button>`;
    return `<div class="pp-scale">${step(-1, '−', 'меньше', n <= least)}<b aria-live="polite">${n}</b>${step(1, '+', 'больше', n >= scale.most || (!pending && told && told.more == null))}${price ? `<span>${price}</span>` : ''}</div>` +
      notes.map((t) => `<p class="pp-hint">${t}</p>`).join('');
  }
  function paint() {
    if (!on) return;
    const r = recipe();
    if (!r) return;
    if (litKey && !stands().some((it) => standKey(it) === litKey)) light(null);
    const { busy, ask } = work;
    // the first moments of a calculation are silent
    if (!busy) { clearTimeout(quiet); quiet = null; } else if (quiet === null) quiet = setTimeout(() => { quiet = true; paint(); }, QUIET_MS);
    pale(!!ask || (!!busy && quiet === true));
    put('state', stateHtml(r)); put('sum', sumHtml(r));
    if (!naming) put('body', bodyHtml(r)); // the row being named stays under the player's hands
    blocks.sum.el.classList.toggle('pp-old', numbers()?.fresh === false);
    // the answer is always in sight
    put('foot', ask ? btn('apply', 'Применить').replace('ui-btn', 'ui-btn primary') + btn('keep', 'Оставить как есть') : `<button type="button" class="ui-btn primary" data-act="count"${busy || !r.ring ? ' disabled' : ''}>${plan().shapes.length ? 'Пересчитать' : 'Рассчитать'}</button>`);
    if (ask !== asking) {
      asking = ask;
      fresh.clearLayers();
      // the answer is asked for in sight
      if (ask) { draw(ask.result.next.shapes, plan().shapes); if (dock.folded) dock.setFold(false); scroll.scrollTop = 0; }
    }
  }
  // the links that would come and go stand out, the rest is as it was
  function draw(shapes, before) {
    const next = linksOf(shapes), had = linksOf(before);
    const line = (e, style) => L.polyline(geodesicPath([[e.a.lat, e.a.lng], [e.b.lat, e.b.lng]]), { weight: 2, interactive: false, ...ov, ...style }).addTo(fresh);
    for (const [id, e] of had) if (!next.has(id)) line(e, { color: GONE, dashArray: '6,7' });
    for (const [id, e] of next) if (had.has(id)) line(e, drawingInk(e.color));
    for (const [id, e] of next) if (!had.has(id)) line(e, { color: COMES, weight: 3 });
  }
  let drawn = '';
  function marks(force) {
    const r = recipe(), key = JSON.stringify([zonesOf(r), zoneNames(r), r?.base, r?.out]);
    if (!r || (key === drawn && !force)) return;
    drawn = key;
    contour.show({ zones: zonesOf(r), names: zoneNames(r), base: r.base, out: r.out, edit: true });
  }

  const stands = () => (recipe()?.capture && work.last?.stats.stands) || [];
  const standKey = ({ at, links }) => [at, ...links.flat()].map(coordKey).join(' ');
  function light(it) {
    lit.clearLayers(); litKey = it && standKey(it);
    if (!it) return;
    for (const ends of it.links) traceLine(ends.length > 2 ? [...ends, ends[0]] : ends, lit, { ov });
    L.circleMarker([it.at.lat, it.at.lng], { radius: 16, color: GONE, weight: 4, fill: false, interactive: false, className: 'dx-pulse', ...ov }).addTo(lit);
  }
  // the player may send the plan out of the zone for it
  const razable = ({ why }) => (why === 'far' || why === 'half') && recipe().down.length < (KINDS[recipe().type].down ?? 0);

  // ---- what is pressed ----
  const change = (message, next, what) => work.change(message, { ...recipe(), ...next }, what);
  const ACTS = {
    stop: () => undo(), again: () => work.again(), apply: () => work.apply(), keep: () => work.keep(),
    count: () => work.run(plan().shapes.length ? {} : { what: 'План рассчитан' }),
    base: (v) => pick('base', +v), zone: (v) => pick('zone', +v),
    anew: () => change(KINDS[recipe().type].anchor.undo, { base: recipe().base.filter((p) => !p.auto) }),
    see: (v) => dock.fit(zonesOf(recipe())[+v], { pad: 24 }),
    name: (v) => rename(+v),
    nozone(v) {
      const r = recipe(), others = (_, k) => k !== +v, [ring, ...rings] = zonesOf(r).filter(others);
      change('Зона возвращена', { ring, rings, names: zonesOf(r).map((_, k) => r.names[k] ?? '').filter(others) });
    },
    fit: () => fit(),
    take() {
      const was = zonesOf(recipe()), zones = stretched(was, beyond()), big = zones?.map((z, k) => z !== was[k] && tooBig(z, was[k])).find(Boolean);
      if (!zones || big) { flash(big || 'Зону не расширить: передвиньте её точки на карте'); return; }
      const [ring, ...rings] = zones;
      change('Зона возвращена', { ring, rings }, 'Зона расширена');
      if (!zones.flat().every((p) => was.flat().includes(p) || dock.sees(p))) fit(); // what the zone has grown by is in sight
    },
    // Which anchors are the best depends on it, so the app's are picked anew; not under links thrown already, nor both of them among too many
    raze(v) {
      const r = recipe(), own = r.base.filter((p) => !p.auto), many = !own.length && (known(r) ?? heldIn(r) ?? 0) - r.out.length > KINDS[r.type].picks;
      if (!!v === r.capture) return;
      const anew = own.length < r.base.length && !many && !begun();
      change('Мешающие линки: как было', { capture: !!v, ...(anew && { base: own }) }, anew ? 'Основание подобрано заново' : undefined);
    },
    // the portal told of; of one link, the whole of it. Pressed again: no longer lit
    stand(v) {
      const it = stands()[+v], [one] = it.links, off = standKey(it) === litKey;
      light(off ? null : it); paint();
      if (off) return;
      if (it.links.length === 1 && one.length === 2) dock.fit(one, { pad: 24 }); else dock.toPortal(it.at);
    },
    down(v) {
      const r = recipe(), { at } = stands()[+v];
      change('Линк снова обходим', { down: [...r.down, { ...at, id: idAt(at), name: at.name || nameAt(at) }] }, 'Снос за зоной добавлен');
    },
    nodown: (v) => change('Снос за зоной возвращён', { down: recipe().down.filter((_, k) => k !== +v) }, 'Снос за зоной убран'),
    back: (v) => toggle(recipe().out[+v]),
    card(v) { const p = recipe().out[+v]; card({ ...p, id: idAt(p), name: p.name || nameAt(p) }); dock.toPortal(p); },
    ground: () => goTo('ground'),
  };
  // The name of a zone in its row. A press of anything else in the panel keeps it first and then does its own: the
  // field holds the focus until the click, or the row would be drawn anew under the finger
  function rename(k) {
    const row = blocks.body.el.querySelector(`[data-act="name"][data-v="${k}"]`)?.closest('.pp-row'), { id } = plan();
    if (!row) return;
    naming = nameInRow(row, { value: recipe().names[k] ?? '', max: ZONE_NAME_MAX, label: 'Название зоны', hint: `Зона ${k + 1}`, done(name, back) {
      naming = null; dock.typing(false);
      if (name != null && plan()?.id === id) work.rename(k, name);
      paint();
      if (back) blocks.body.el.querySelector(`[data-act="name"][data-v="${k}"]`)?.focus();
    } });
    dock.typing(true); // the sheet rises over the keyboard of a phone
  }
  el.addEventListener('mousedown', (e) => { if (naming && !e.target.closest('input[type=text]')) e.preventDefault(); });
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act]');
    if (naming && !e.target.closest('.naming')) {
      // a press of a label gives the focus to its box first, and the row drawn anew would take the box away
      const box = e.target.closest('label')?.querySelector('input'), now = box && (e.target === box ? box.checked : !box.checked);
      if (box) e.preventDefault();
      naming(true);
      if (box) own(now, box.dataset.act);
    }
    if (b) (ACTS[b.dataset.act] ?? own)(b.dataset.v, b.dataset.act);
  });
  // a parameter of the type's own
  function own(value, key) {
    const r = recipe(), it = KINDS[r.type].own.find((o) => o.key === key);
    if (it?.control.scale) value = counted + +value; else if (it?.control.first) value = +value;
    // fewer have come out than were asked for
    if (it?.control.scale && value === r[key]) work.look();
    else if (it && value !== r[key]) change(it.control.undo, { [key]: value });
  }
  el.addEventListener('change', (e) => own(e.target.checked, e.target.dataset.act));

  // a portal left out or taken back: pressed on the map, so it is told
  function toggle(p) {
    const r = recipe(), key = coordKey(p), was = r.out.filter((q) => coordKey(q) !== key);
    if (was.length < r.out.length) { change('Портал снова исключён', { out: was }, `Портал «${nameOf(p)}» вернули`); return; }
    if (r.out.length >= OUT_MAX) { flash(`Исключить можно не больше ${OUT_MAX} порталов`); return; }
    change('Портал возвращён', { out: [...r.out, { lat: p.lat, lng: p.lng, id: p.id, name: p.name }] }, `Портал «${nameOf(p)}» исключён`);
  }
  function tap(latlng) {
    if (contour.asked) { contour.clear(); return; }
    const got = portalAt(latlng), r = recipe();
    if (!got?.p) { if (got?.err) flash(got.err); return; }
    const key = coordKey(got.p);
    if (r.base.some((p) => coordKey(p) === key)) { flash(`Это ${KINDS[r.type].anchor.pressed}, нажмите «Изменить»`); return; }
    if (!r.out.some((p) => coordKey(p) === key) && !zonesOf(r).some((z) => inRing(z)(got.p))) { flash('Этот портал не в зоне плана'); return; }
    toggle(got.p);
  }
  // close: on a phone not so far out that the map shows no portals, if most of the plan is in sight then
  function fit({ close = false } = {}) {
    const r = recipe(), spots = [...new Map(plan().shapes.flatMap((s) => s.latLngs).map((p) => [coordKey(p), p])).values()], points = [...zonePoints(r), ...spots];
    if (points.length) dock.fit(points, { pad: 24, ...(close && phone.matches && spots.length && { minZoom: MAP.minPortalZoom, spots, middle: middleOf(spots) }) });
  }

  map.on('zoomend', paint); // whether there are portals to press
  setInterval(() => { if (on && (pause || work.busy?.phase === 'held')) tickPauses(blocks.state.el); }, 1000);
  dock.add('params', { el, title: 'Параметры' });
  return {
    show() {
      on = true; drawn = ''; fresh.addTo(map); lit.addTo(map);
      scroll.scrollTop = 0;
      marks(true); paint();
    },
    // what is shown is of the plan as it is now
    update() { if (!on) return; marks(); paint(); },
    hide() {
      if (!on) return;
      naming?.(true);
      on = false; work.close(); clearTimeout(quiet); quiet = null; asking = null; pause = pauseOf = null;
      contour.hide(); light(null); lit.remove(); fresh.clearLayers(); fresh.remove(); pale(false);
      folded = false;
    },
    fit, tap, contour,
  };
}
