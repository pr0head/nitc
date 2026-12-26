// «Параметры» of a plan of any type but one's own drawing: what it is worked out from, in one panel, and the
// zones on the map to be moved with the finger. On top what the calculation says (param-work.js),
// then the numbers, those of «Земля», and the parameters; «Пересчитать» at the bottom. A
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
import { narrow, phone } from '../ui/phone.js';
import { createContour } from './area-contour.js';
import { drawingInk } from './draw-color.js';
import { linksOf } from './draw-links.js';
import { compareText, errorText, moreText, notesText, roundText, staleText, sumText } from './param-words.js';
import { pauseHtml, pauseUntil, tickPauses, waitAttr } from './pause-line.js';
import { OUT_MAX, zonePoints, zonesOf, ZONES_MAX } from './plan-recipe.js';
import { inRing } from './ring.js';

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
const WAYS = [['fan', '<b>Веер</b><span>больше полей</span>'], ['wheel', '<b>Колесо</b><span>меньше бросков</span>']];
const check = (act, on, text) => `<label class="pp-check"><input type="checkbox" data-act="${act}"${on ? ' checked' : ''}><span>${text}</span></label>`;
const RAZE = [['', 'Обходить'], ['1', 'Планировать снос']];

// recipe(): the parameters of the open plan; work: param-work.js; numbers(): {now, fresh} of the plan (plan-figures.js) or null;
// known(recipe): the portals in the zones by the map loaded, or null; portalAt(latlng): the one pressed, or null;
// nameAt(portal): by the map; pick(what, k): the steps; undo(): of the drawing; goTo(place); flash(text); tooBig(ring, was); pale(on): the drawing of before;
// ov, pane: where it draws
export function createParams({ map, dock, ov, pane, nameAt, plan, recipe, work, numbers, known, portalAt, pick, undo, goTo, flash, tooBig, pale }) {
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
  let on = false, folded = false, quiet = null, pause = null, pauseOf = null, asking = null;
  const fresh = L.layerGroup(); // the drawing that waits for the answer

  const contour = createContour({ map, ov, pane, tooBig, flash,
    change(zones, what) {
      const [ring, ...rings] = zones;
      work.change('Зона возвращена', { ...recipe(), ring, rings }, { move: 'Зона изменена', add: 'Точка добавлена', drop: 'Точка удалена' }[what]);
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
  function stateHtml(r) {
    const { busy, ask, error } = work;
    if (busy) {
      const { phase, progress } = busy;
      if (quiet !== true) return '';
      return `<div class="pp-line"><span>${phase === 'load' ? 'Загружаю карту зоны…' : phase === 'keys' ? 'Загружаю ключи…' : `Считаю план${progress > 0 ? `: ${Math.round(progress * 100)} %` : '…'}`}</span>${btn('stop', 'Отмена')}</div>`;
    }
    if (ask) {
      const { title, lines, gone, added } = compareText(ask.result, { raze: r.capture });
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
    const all = work.last?.stats.zone.portals ?? known(r);
    return all == null ? null : { portals: all, used };
  }
  function sumHtml(r) {
    const got = numbers(), { last } = work;
    if (!plan().shapes.length || !got) return '';
    const { now } = got, { layers, keys, ...all } = now;
    // of the anchors as they are now the drawing of before says nothing
    const s = work.changed ? all : { ...all, layers, keys }, more = moreText(s, zoneOf(r, now));
    return `<p class="pp-main">${sumText(s)}</p>${more ? `<p class="pp-more">${more}</p>` : ''}` +
      notesText(last ?? {}).map((t) => `<p class="pp-note">${t}</p>`).join('');
  }
  const row = (p, more, acts) => `<div class="pp-row"><span class="pp-name"><b title="${esc(nameOf(p))}">${esc(nameOf(p))}</b>${more ? `<small>${more}</small>` : ''}</span>${acts}</div>`;
  function bodyHtml(r) {
    const star = r.type === 'star', nest = r.type === 'nest', zones = zonesOf(r), side = nest ? sideOf(r) : null, auto = r.base.some((p) => p.auto), out = [];
    if (star || nest) out.push(`<h4>${star ? 'Опора' : 'Основание'}</h4>`);
    for (let k = 0; k < (star ? 1 : nest ? 2 : 0); k++) {
      const p = r.base[k], label = star ? 'опору' : `${k ? 'второй' : 'первый'} опорник`;
      out.push(p ? row(p, p.auto && 'подобран', btn('base', 'Изменить', ` data-v="${k}" aria-label="Изменить ${label}"`))
        : `<div class="pp-row"><span class="pp-name">Не ${star ? 'задана' : 'задан'}</span>${btn('base', 'Выбрать', ` data-v="${k}" aria-label="Выбрать ${label}"`)}</div>`);
    }
    if (auto) out.push(`<div class="pg-row">${btn('anew', 'Подобрать заново')}</div>`);
    if (r.base.length === 2 && r.base.every((p) => p.auto)) out.push('<p class="pp-hint">Оба опорника приложение ищет внутри зоны</p>');
    const both = nest && crosses(r);
    out.push(`<h4>${!nest ? 'Зона' : zones.length > 1 ? 'Зоны вершин' : 'Зона вершин'}</h4>`);
    if (!zones.length) out.push(`<div class="pp-row"><span class="pp-name">Не задана</span>${btn('zone', 'Обвести на карте', ' data-v="0"')}</div>`);
    else {
      if (zones.length === 1) out.push(`<div class="pg-row">${btn('zone', 'Обвести заново', ' data-v="0"')}${btn('fit', 'Показать план')}</div>`);
      else {
        zones.forEach((_, k) => out.push(`<div class="pp-row"><span class="pp-name">Зона ${k + 1}</span>${btn('zone', 'Обвести заново', ` data-v="${k}" aria-label="Обвести заново зону ${k + 1}"`)}` +
          `<button type="button" class="ui-icon" data-act="nozone" data-v="${k}" title="Удалить зону" aria-label="Удалить зону ${k + 1}">×</button></div>`));
        out.push(`<div class="pg-row">${btn('fit', 'Показать план')}</div>`);
      }
      out.push('<p class="pp-hint">Точки на карте можно двигать. Кружок на стороне добавит точку, нажатие на точку предложит её удалить</p>');
      if (both) out.push('<p class="pp-hint">Зона пересекает основание: слои строятся с обеих сторон</p>');
      if (nest && zones.length < ZONES_MAX) {
        out.push(`<div class="pg-row">${btn('zone', 'Добавить зону', ` data-v="${zones.length}"`)}</div>`);
        if (side) out.push('<p class="pp-hint">Зона по другую сторону основания достроит матрёшку туда</p>');
      }
    }
    if (star) out.push(`<h4>Что построить</h4><div class="seg pp-ways" role="group" aria-label="Что построить">${seg('way', r.way, WAYS)}</div>`);
    else out.push(nest ? check('tie', r.tie, 'Связать вершины: ещё два поля на слой') : check('owned', r.owned, 'Только с имеющимися ключами'));
    const round = !r.capture && roundText(work.last?.stats.zone);
    out.push(`<h4>Мешающие линки</h4><div class="seg pp-raze" role="group" aria-label="Мешающие линки">${seg('raze', r.capture ? '1' : '', RAZE)}</div>`);
    if (r.capture) out.push('<p class="pp-hint">Что и когда снести, показывает <button type="button" class="pp-to" data-act="ground">«Земля»</button></p>');
    else if (round) out.push(`<p class="pp-hint">${round}</p>`);
    out.push(`<h4>Исключённые порталы${r.out.length > 1 ? `: ${r.out.length}` : ''}</h4>`);
    if (!r.out.length) out.push(`<p class="pp-hint">Нет. ${map.getZoom() >= MAP.minPortalZoom ? 'Нажмите портал на карте, чтобы исключить его' : 'Чтобы исключить портал, приблизьте карту и нажмите его'}</p>`);
    else r.out.forEach((p, k) => out.push(row(p, '', `<button type="button" class="ui-icon" data-act="back" data-v="${k}" title="Вернуть в план" aria-label="Вернуть в план ${esc(nameOf(p))}">×</button>`)));
    return out.join('');
  }
  function paint() {
    if (!on) return;
    const r = recipe();
    if (!r) return;
    const { busy, ask } = work;
    // the first moments of a calculation are silent
    if (!busy) { clearTimeout(quiet); quiet = null; } else if (quiet === null) quiet = setTimeout(() => { quiet = true; paint(); }, QUIET_MS);
    pale(!!ask || (!!busy && quiet === true));
    put('state', stateHtml(r)); put('sum', sumHtml(r)); put('body', bodyHtml(r));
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
    const r = recipe(), key = JSON.stringify([zonesOf(r), r?.base, r?.out]);
    if (!r || (key === drawn && !force)) return;
    drawn = key;
    contour.show({ zones: zonesOf(r), base: r.base, out: r.out, edit: true });
  }

  // ---- what is pressed ----
  const change = (message, next, what) => work.change(message, { ...recipe(), ...next }, what);
  const ACTS = {
    stop: () => undo(), again: () => work.again(), apply: () => work.apply(), keep: () => work.keep(),
    count: () => work.run(plan().shapes.length ? {} : { what: 'План рассчитан' }),
    base: (v) => pick('base', +v), zone: (v) => pick('zone', +v),
    anew: () => change('Основание прежнее', { base: recipe().base.filter((p) => !p.auto) }, 'Основание подобрано заново'),
    nozone(v) { const [ring, ...rings] = zonesOf(recipe()).filter((_, k) => k !== +v); change('Зона возвращена', { ring, rings }, 'Зона удалена'); },
    fit: () => fit(),
    way: (v) => v !== recipe().way && change('Способ прежний', { way: v }, v === 'fan' ? 'Теперь веер' : 'Теперь колесо'),
    raze: (v) => !!v !== recipe().capture && change('Мешающие линки: как было', { capture: !!v }, v ? 'Мешающие линки снесём' : 'Мешающие линки обходим'),
    back: (v) => toggle(recipe().out[+v]),
    ground: () => goTo('ground'),
  };
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-act]');
    if (b) ACTS[b.dataset.act]?.(b.dataset.v);
  });
  const CHECKS = {
    tie: (now) => change('Вершины как были', { tie: now }, now ? 'Вершины связаны' : 'Вершины не связаны'),
    owned: (now) => change('Ключи: как было', { owned: now }, now ? 'Только с имеющимися ключами' : 'Ключи не ограничивают'),
  };
  el.addEventListener('change', (e) => CHECKS[e.target.dataset.act]?.(e.target.checked));

  // a portal left out or taken back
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
    if (r.base.some((p) => coordKey(p) === key)) { flash(`Это ${r.type === 'star' ? 'опора. Чтобы сменить её' : 'опорник. Чтобы сменить его'}, нажмите «Изменить»`); return; }
    if (!r.out.some((p) => coordKey(p) === key) && !zonesOf(r).some((z) => inRing(z)(got.p))) { flash('Этот портал не в зоне плана'); return; }
    toggle(got.p);
  }
  // close: on a phone not so far out that the map shows no portals, if most of the plan is in sight then
  function fit({ close = false } = {}) {
    const r = recipe(), spots = [...new Map(plan().shapes.flatMap((s) => s.latLngs).map((p) => [coordKey(p), p])).values()], points = [...zonePoints(r), ...spots];
    if (points.length) dock.fit(points, { pad: 24, ...(close && phone.matches && spots.length && { minZoom: MAP.minPortalZoom, spots, middle: middleOf(spots) }) });
  }

  map.on('zoomend', paint); // whether there are portals to press
  setInterval(() => { if (on && pause) tickPauses(blocks.state.el); }, 1000);
  dock.add('params', { el, title: 'Параметры' });
  return {
    show() {
      on = true; drawn = ''; fresh.addTo(map);
      scroll.scrollTop = 0;
      marks(true); paint();
    },
    // what is shown is of the plan as it is now
    update() { if (!on) return; marks(); paint(); },
    hide() {
      if (!on) return;
      on = false; work.close(); clearTimeout(quiet); quiet = null; asking = null; pause = pauseOf = null;
      contour.hide(); fresh.clearLayers(); fresh.remove(); pale(false);
      folded = false;
    },
    fit, tap, contour,
  };
}
