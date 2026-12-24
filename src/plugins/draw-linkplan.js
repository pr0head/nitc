// The link plan (link-plan.js) as «Земля» shows it: the rows of its panel, and on
// the map an arrow on every link and the numbers of the steps.
import L from 'leaflet';
import { GAME } from '../config.js';
import { geodesicPath, midpoint } from '../map/geo.js';
import { rangeMods } from '../state/mods.js';
import { orderSteps } from './draw-linkorder.js';
import { capturePreview, hasCaptureTargets, linkBlockText } from './capture-preview.js';
import { esc } from '../ui/esc.js';
import { me } from '../state/me.js';
import { keys } from '../state/keys.js';
import { routeVisits, staleKeyTargets, visitText } from './route-visits.js';
import { holdOf as sideOf, planLinks } from './link-plan.js';

export const holdOf = (p) => sideOf(p, me.agent?.faction);
// the plan with its order; thrown: the links marked, in the order of the marks
export function linkPlan(model, data, { thrown, hold, route } = {}) {
  const r = planLinks(model, data, { faction: me.agent?.faction, hold, route });
  r.order = orderSteps(r, data, thrown);
  r.preparation = capturePreview(r, data, me.agent?.faction);
  return r;
}

const plural = (n, one, few, many) => {
  const d = n % 10, h = n % 100;
  return n + ' ' + (d === 1 && h !== 11 ? one : d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many);
};
export const fmtLen = (m) => (m >= 1000 ? (m / 1000).toFixed(m >= 100000 ? 0 : 1) + ' км' : Math.round(m) + ' м');
const fmtNum = (n) => n.toLocaleString('ru-RU');
const RAR = { common: 'Common', rare: 'Rare', very_rare: 'VR' };

// mods as text: "2× Rare Link Amp + VR Link Amp"
function ampsText(amps) {

  // the rarity only where one name comes in several
  const all = rangeMods();
  const groups = [];
  for (const m of amps) {
    const g = groups.find((x) => x.m.kind === m.kind);
    if (g) g.n++; else groups.push({ m, n: 1 });
  }
  return groups.map(({ m, n }) => {
    const r = RAR[m.rarity];
    const name = r && all.some((x) => x.name === m.name && x.rarity !== m.rarity) ? `${r} ${m.name}` : m.name;
    return (n > 1 ? `${n}× ` : '') + name;
  }).join(' + ');
}
const wayText = (w) => `${plural(w.agents, 'агент', 'агента', 'агентов')} + ` + (w.amps ? ampsText(w.amps) : `усиление ×${w.boost.toFixed(1)}`);
// ---- pinning ----
// every link back to the automatic choice: of direction (dir) or order (step)
export function unpinAll(model, field = 'dir') {
  for (const s of model) {
    if (!s.nitc) continue;
    delete s.nitc[field];
    if (field === 'step') delete s.nitc.seq;
    if (!Object.keys(s.nitc).length) delete s.nitc;
  }
}
// the order as it is now, with step i moved by d (-1 up, +1 down), pinned:
// every link gets its step's number
export function moveStep(r, i, d) {
  const st = r.order.steps.slice();
  const j = i + d;
  if (j < 0 || j >= st.length) return;
  [st[i], st[j]] = [st[j], st[i]];
  let nThrow = 0;
  st.forEach((s, k) => {
    for (const e of s.links) {
      nThrow++;
      for (const { s: sh, i: side } of e.sides) {
        const n = sh.type === 'polygon' ? sh.latLngs.length : sh.latLngs.length - 1;
        const step = Array.from({ length: n }, (_, x) => sh.nitc?.step?.[x] ?? null);
        step[side] = k + 1;
        const seq = Array.from({ length: n }, (_, x) => sh.nitc?.seq?.[x] ?? null);
        seq[side] = nThrow;
        sh.nitc = { ...sh.nitc, step, seq };
      }
    }
  });
}

// ---- the panel tab ----
// cross: what the crossings check found ({links, self, partial}) — the plan
// can't be built as drawn while something crosses it; a tap goes to the sky tab
// view: 'portals' (keys, outgoing, range per portal) or 'steps' (the order);
// done: the link run's done links (ticks in the steps)
function preparationHtml({ targets, order }) {
  const pending = targets.filter((p) => p.status === 'pending').length;
  const unknown = targets.filter((p) => p.status === 'unknown').length;
  const status = { owned: 'уже у своей фракции', pending: 'захватить', unknown: 'нет свежих данных' };
  const rows = targets.map((p) => '<li>' + esc(p.name || 'Портал') + ': ' + status[p.status] + '</li>').join('');
  const summary = order
    ? 'После захватов (симуляция): полей по плану ' + order.steps.flatMap((s) => s.fields).filter((f) => !f.implicit).length +
      ', заблокированных шагов ' + order.steps.filter((s) => s.bad).length + ', потерянных полей ' + order.lost + '. Пересечения проверяются по текущей карте.'
    : pending || unknown ? 'Для проверки плана после захватов нужен полный снимок области.' : 'Все цели захвата сейчас у своей фракции.';
  return '<details class="dx-why"' + (pending || unknown ? ' open' : '') + '><summary>Подготовка: осталось захватить ' +
    pending + (unknown ? ', не проверено ' + unknown : '') + '</summary><ol>' + rows + '</ol><p>' + summary + '</p></details>';
}

export function planHtml(r, focusKey, unfocus, cross, view = 'portals', done = new Set()) {
  const parts = [];
  parts.push(`<div class="dx-sum lp-sum"><b>${plural(r.portals.length, 'портал', 'портала', 'порталов')}</b> · ` +
    `<b>${plural(r.links.length, 'линк', 'линка', 'линков')}</b> · <b>${plural(r.fields, 'поле', 'поля', 'полей')}</b><br>` +
    `За постройку ≈ ${fmtNum(r.ap)} AP. Ключей всего: ${r.keys}.</div>`);
  if (r.preparation) parts.push(preparationHtml(r.preparation));
  const warn = [];
  const go = (t) => `<button type="button" class="lp-go" data-go="cross">${esc(t)} →</button>`;
  if (cross?.links) warn.push(go(`План пересекают ${plural(cross.links, 'линк', 'линка', 'линков')} — сначала их нужно убрать («Небо»)`));
  if (cross?.self) warn.push(go(`План пересекает сам себя: ${plural(cross.self, 'раз', 'раза', 'раз')} — один из линков не построить`));
  if (cross?.partial && !cross.links && !cross.self) warn.push(go('Пересечения проверены не полностью («Небо»)'));
  if (r.overLimit) warn.push(esc(`${plural(r.overLimit, 'портал', 'портала', 'порталов')} с исходящими сверх ${GAME.outLinks} — нужен SoftBank Ultra Link`));
  if (r.short) warn.push(esc(`${plural(r.short, 'портал', 'портала', 'порталов')} не добивают по уровню на карте — нужно поднять уровень или поставить Link Amp`));
  const bad = r.order.steps.filter((x) => x.bad).length;
  if (hasCaptureTargets(r.preparation, 'pending', 'unknown')) {
    warn.push('Проверка ниже относится к текущей карте, до оставшихся захватов.');
  }
  if (bad) warn.push(esc(`${plural(bad, 'шаг', 'шага', 'шагов')} в этом порядке не сделать: портал уже под полем — разверните линк или переставьте шаги`));
  if (r.order.lost) warn.push(esc(`${plural(r.order.lost, 'поле', 'поля', 'полей')} в этом порядке не образуется: линк делает только одно поле с каждой стороны — переставьте шаги`));
  if (r.loose) warn.push(esc(`${plural(r.loose, 'вершина', 'вершины', 'вершин')} без данных о портале — приблизьте карту к ним`));
  if (warn.length) parts.push(`<ul class="dx-why">${warn.map((w) => `<li>${w}</li>`).join('')}</ul>`);
  parts.push(`<div class="seg lp-view"><button type="button" data-view="portals" class="${view === 'steps' ? '' : 'on'}">Порталы</button>` +
    `<button type="button" data-view="steps" class="${view === 'steps' ? 'on' : ''}">Шаги ${r.order.steps.length}</button></div>`);
  if (view === 'steps') { parts.push(stepsHtml(r, focusKey, done)); return parts.join(''); }

  const anchors = r.portals.filter((p) => p.anchor), rest = r.portals.filter((p) => !p.anchor);
  if (anchors.length) {
    parts.push('<div class="dx-h">Опорные</div>');
    anchors.forEach((p) => parts.push(row(p, focusKey, unfocus, r.links)));
  }
  if (rest.length) {
    parts.push(`<div class="dx-h">${anchors.length ? 'Остальные' : 'Порталы'}</div>`);
    rest.forEach((p) => parts.push(row(p, focusKey, unfocus, r.links)));
  }
  if (r.pinned) parts.push(`<button type="button" class="lp-unpin">Сбросить ручные направления (${r.pinned})</button>`);
  parts.push('<div class="dx-note">Направления выбраны автоматически: линки идут к опорным порталам, ключи нужны от них, исходящие — с остальных. ' +
    'Стрелки выходят из портала, с которого кидается линк, и указывают, куда. Нажмите на стрелку или на ⇄ в строке портала, чтобы развернуть линк: ' +
    'развёрнутый закрепляется (стрелка в красной обводке), остальные подстраиваются. Уровни взяты с карты; точная дальность с модами — в карточке портала.</div>');
  return parts.join('');
}
// a step's number, a tick once its links are done
const stepNo = (st, done) => (st.links.every((e) => done.has(e.id)) ? '<b class="lp-n ok">✓</b>' : `<b class="lp-n">${st.n}</b>`);
// the order: a row per step, with ↑↓ to move it
function stepsHtml(r, focusKey, done) {
  const { steps, manual } = r.order;
  const parts = [];
  const nDone = r.links.filter((e) => done.has(e.id)).length;
  if (steps.length) {
    parts.push('<div class="lp-run">' + `<button type="button" class="lp-unpin lp-start">▶ ${nDone ? 'Продолжить' : 'Начать'} линковку</button>` +
      (nDone ? `<button type="button" class="lp-unpin lp-reprog" title="Снять все отметки">Сбросить ${nDone}/${r.links.length}</button>` : '') + '</div>');
  }
  const inventory = keys.routeSnapshot(10 * 60_000);
  const visits = routeVisits(steps, { done, faction: me.agent?.faction,
    freeKeys: inventory?.complete ? inventory.free : undefined });
  if (steps.some((st) => st.links.some((e) => !done.has(e.id))) && !inventory?.complete) {
    parts.push('<p class="dx-note">Остаток ключей неизвестен. Остановки за ключами появятся после полной загрузки инвентаря.</p>');
  }
  // the portals that only take links: no step of their own, yet the links
  // need them ours (keys too) — easy to miss when going by the steps
  const idle = r.portals.filter((p) => !p.out);
  if (idle.length && steps.length) {
    parts.push('<div class="dx-h">Только принимают линки</div>');
    for (const p of idle) {
      const first = steps.findIndex((st) => st.links.some((e) => e.to === p)) + 1;
      const need = notReady(p, false);
      const h = holdOf(p);
      const meta = [`ключей ${p.inc}`];
      if (need) meta.push(`<span class="lp-bad">${esc(need)} до шага ${first}</span>`);
      else if (h === 'mine') meta.push('<span class="lp-ok">наш</span>');
      else meta.push('<span class="lp-maybe">чей — не известно, загрузите карту у портала</span>');

      // the base link can be thrown from here instead: then this portal is a step
      const turn = r.links.filter((e) => e.to === p && canTurn(e));
      parts.push(`<div class="lm-item lp-step lp-idle${p.key === focusKey ? ' on' : ''}${need ? ' bad' : ''}">` +
        `<button type="button" class="lm-row" data-p="${esc(p.key)}" data-step="1"><span class="lm-name"><b class="lp-n lp-in" title="Принимает линки">←</b>${esc(nameOf(p))}</span>` +
        `<span class="lm-meta lp-meta">${meta.join(' · ')}</span></button>` +
        turn.map((e) => `<button type="button" class="lp-unpin lp-throw" data-e="${esc(e.id)}" title="Развернуть линк: этот портал станет шагом">Кинуть отсюда → ${esc(nameOf(e.from))}</button>`).join('') +
        '</div>');
    }
    parts.push('<div class="dx-h">Шаги</div>');
  }
  steps.forEach((st, i) => {
    const p = st.portal;
    const meta = [`→ ${esc(st.links.map((e) => nameOf(e.to)).join(', '))}`];
    if (st.fields.length) meta.push(`+${plural(st.fields.length, 'поле', 'поля', 'полей')}`);
    if (i) meta.push(`${fmtLen(st.dist)} от шага ${i}`);
    const visit = visits.get(st);
    for (const action of visit.before) {
      parts.push('<div class="lm-item lp-step"><button type="button" class="lm-row" data-p="' + esc(action.portal.key) +
        '" data-step="1"><span class="lm-name">📍 ' + esc(nameOf(action.portal)) + '</span>' +
        '<span class="lm-meta lp-meta">Перед шагом ' + st.n + ': ' + esc(visitText(action)) + '</span></button></div>');
    }
    const here = visit.here.map(visitText);
    for (const portal of staleKeyTargets(st, done, inventory)) {
      here.push(`${nameOf(portal)}: остаток ключей неизвестен до обновления инвентаря`);
    }
    const prep = visit.here.some((action) => action.capture || action.deploy) ? '' : notReady(p, true);

    // a step's own portal is visited anyway: a reminder, not an error
    let badTxt = [...here, prep].filter(Boolean).map((text) => `<span class="lp-alt">${esc(text)}</span>`).join('');
    badTxt += st.bad ? `<span class="lp-alt lp-bad">${esc(linkBlockText(st.bad))}</span>` : '';
    if (st.lost.length) badTxt += `<span class="lp-alt lp-bad">здесь линк закроет сразу ${st.lost.length + 1} поля с одной стороны, а образуется только одно (большее) — поставьте этот шаг раньше</span>`;
    parts.push(`<div class="lm-item lp-step${p.key === focusKey ? ' on' : ''}${st.bad || st.lost.length ? ' bad' : ''}">` +
      `<button type="button" class="lm-row" data-p="${esc(p.key)}" data-step="1"><span class="lm-name">${stepNo(st, done)}${esc(nameOf(p))}</span>` +
      `<span class="lm-meta lp-meta">${meta.join(' · ')}${badTxt}</span></button>` +
      `<span class="lp-move"><button type="button" data-mv="${i}" data-d="-1" title="Раньше"${i ? '' : ' disabled'}>↑</button>` +
      `<button type="button" data-mv="${i}" data-d="1" title="Позже"${i < steps.length - 1 ? '' : ' disabled'}>↓</button></span></div>`);
  });
  if (manual) parts.push('<button type="button" class="lp-unpin lp-unorder">Сбросить порядок к автоматическому</button>');
  parts.push('<div class="dx-note">Шаг — портал и все линки с него. Из-под поля линк не кинуть, поэтому портал идёт раньше, чем закроется поле над ним; ' +
    'линк делает не больше одного поля с каждой стороны, поэтому вложенные поля закрываются по одному (база — первой); дальше — ближайший к предыдущему. Стрелки ↑↓ меняют порядок, он сохраняется в плане. Номера шагов видны на карте у порталов. ' +
    'Линк кидают только со своего портала со всеми 8 резонаторами и только на свой портал — чей портал, видно по последней загрузке карты.</div>');
  return parts.join('');
}

function row(p, focusKey, unfocus, links) {
  const title = p.name || (p.onPortal ? `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}` : 'портал не загружен');
  const meta = [];
  let alt = '';
  if (p.inc) meta.push(`<span class="lp-keys">ключей ${p.inc}</span>`);
  meta.push(`<span class="${p.out > GAME.outLinks ? 'lp-bad' : ''}">исх ${p.out}/${GAME.outLinks}</span>`);
  if (p.need) {
    const n = p.need;

    // the sure level is the next whole one; the exact mean in the tooltip
    const what = n.mean == null
      ? (n.unreachable ? 'дальности P8 со всеми модами не хватает' : `P8 · 8 агентов L8 + ${n.amps ? ampsText(n.amps) : `усиление ×${n.boost.toFixed(1)}`}`)
      : `P${Math.ceil(n.mean - 1e-9)}+` + (n.agents > 1 ? ` · ${plural(n.agents, 'агент', 'агента', 'агентов')} L8` : '');
    const tip = n.mean == null ? `дальности P8 не хватает в ${n.boost.toFixed(1)} раза`
      : `средний уровень резонаторов ≥ ${(Math.ceil(n.mean * 10) / 10).toFixed(1)}; один агент L8 поднимает портал до 5.6, каждый ставит до ${GAME.modsPerAgent} модов`;
    const now = p.level ? ` · сейчас P${p.level}` : '';
    const cls = p.reach === false ? 'lp-bad' : p.reach === 'maybe' ? 'lp-maybe' : 'lp-ok';
    meta.push(`<span class="${cls}" title="${esc(tip)}">до ${fmtLen(p.longest)}: ${esc(what)}${now}</span>`);
    if (n.alts.length) alt = `<span class="lp-alt">или ${esc(n.alts.map(wayText).join(', или '))}</span>`;
  }
  const on = p.key === focusKey;
  return `<div class="lm-item${on ? ' on' : ''}"><button type="button" class="lm-row" data-p="${esc(p.key)}">` +
    `<span class="lm-name">${p.anchor ? '<b class="lp-anchor">◆</b>' : ''}${esc(title)}</span>` +
    `<span class="lm-meta lp-meta">${meta.join(' · ')}${alt}${on ? `<span class="lp-alt">${unfocus}</span>` : ''}</span></button>` +
    (on ? linksOf(p, links) : '') + '</div>';
}
// the picked portal's links, each with a button to turn it; a name goes to
// that portal
const nameOf = (p) => p.name || `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`;
// what a portal still needs before links go on: thrown from (out) it needs
// to be ours with all 8 resonators, a target only ours → text, or ''
export function notReady(p, out) {
  const h = holdOf(p);
  if (h === 'neu') return out ? 'серый — захватить и поставить 8 резонаторов' : 'серый — захватить';
  if (h === 'enemy') return out ? 'под противником — снести, захватить, 8 резонаторов' : 'под противником — снести и захватить';
  if (h === 'mine' && out && p.resos != null && p.resos < 8) return `поставить все 8 резонаторов (сейчас ${p.resos})`;
  return '';
}
// a link between two anchors that could be thrown the other way: its target
// has room for one more outgoing (turning a vertex's link onto an anchor
// would only swap which one walks)
export const canTurn = (e) => !!(e.from.anchor && e.to.anchor && e.to.out < GAME.outLinks);
function linksOf(p, links) {
  const mine = links.filter((e) => e.from === p || e.to === p)
    .sort((x, y) => (x.from === p) - (y.from === p) || y.len - x.len);
  return '<div class="lp-links">' + mine.map((e) => {
    const out = e.from === p, o = out ? e.to : e.from;
    return `<div class="lp-link${e.pin ? ' pin' : ''}"><span class="lp-way" title="${out ? 'исходящий: кидать отсюда' : 'входящий: кидают сюда, нужен ключ'}">${out ? '→' : '←'}</span>` +
      `<button type="button" class="lp-to" data-go-p="${esc(o.key)}" title="Перейти к порталу">${esc(nameOf(o))}</button><span class="lp-len">${fmtLen(e.len)}</span>` +
      `<button type="button" class="lp-flip" data-e="${esc(e.id)}" title="Развернуть линк">⇄</button></div>`;
  }).join('') + (p.id ? '<button type="button" class="lp-card">Карточка портала</button>' : '') + '</div>';
}
// the step numbers by their portals
export function planNumbers(r, map, into, pane) {
  for (const st of r.order.steps) {
    L.marker([st.portal.lat, st.portal.lng], {
      interactive: false, keyboard: false, pane,
      icon: L.divIcon({ className: 'lp-num' + (st.bad || st.lost.length ? ' bad' : ''), iconSize: [0, 0], html: `<b>${st.n}</b>` }),
    }).addTo(into);
  }
}
// an arrow on every link just past the portal it is thrown from (clear of the
// vertex handle), pointing the way it goes: standing at a portal, its own
// links show what to throw from there; an anchor's incoming links leave it
// bare. A link too short on screen for that gets the arrow midway. A tap
// on an arrow turns its link (onFlip); a pinned one has a red outline.
// An arrow keeps its angle on the map, not on the screen: a turn of the map
// turns every arrow with one CSS variable on its container (--map-bearing),
// in the same frame, without drawing them again.
const HEAD_PX = 30;
const following = new WeakSet();
function followBearing(map) {
  if (following.has(map)) return;
  following.add(map);
  const set = () => map.getContainer().style.setProperty('--map-bearing', (map.getBearing?.() || 0) + 'deg');
  map.on('rotate', set);
  set();
}
export function planArrows(r, map, into, pane, onFlip) {
  followBearing(map);
  const bearing = map.getBearing?.() || 0;
  for (const e of r.links) {
    const a = map.latLngToContainerPoint([e.from.lat, e.from.lng]), b = map.latLngToContainerPoint([e.to.lat, e.to.lng]);
    const d = a.distanceTo(b);
    if (d < 24) continue; // too short on screen to carry an arrow
    // HEAD_PX along the drawn geodesic (not its tangent: a long link curves
    // away from a straight line on screen), pointing the way it runs there
    const pts = geodesicPath([[e.from.lat, e.from.lng], [e.to.lat, e.to.lng]]).map((q) => map.latLngToContainerPoint(q));
    const want = d >= HEAD_PX * 2.5 ? HEAD_PX : null;
    let at = midpoint([e.from.lat, e.from.lng], [e.to.lat, e.to.lng]);
    let dir = b.subtract(a);
    if (want) {
      let walked = 0;
      for (let k = 1; k < pts.length; k++) {
        const seg = pts[k].subtract(pts[k - 1]), sl = Math.hypot(seg.x, seg.y);
        if (!sl) continue;
        dir = seg;
        if (walked + sl >= want) {
          at = map.containerPointToLatLng(pts[k - 1].add(seg.multiplyBy((want - walked) / sl)));
          break;
        }
        walked += sl;
      }
    } else {

      // midway: the way the curve runs at its middle
      const m = map.latLngToContainerPoint(at);
      const k = pts.findIndex((q) => q.distanceTo(a) >= m.distanceTo(a));
      if (k > 0) dir = pts[k].subtract(pts[k - 1]);
    }
    const deg = (Math.atan2(dir.y, dir.x) * 180) / Math.PI - bearing; // on the map, unturned
    const stroke = e.pin ? 'stroke="#ff2d2d" stroke-width="2.5"' : 'stroke="#000" stroke-width="1.5"';
    L.marker(at, {
      interactive: !!onFlip, keyboard: false, pane, bubblingMouseEvents: false,

      // a finger-sized target around the small arrow
      icon: L.divIcon({ className: 'lp-arrow', iconSize: [32, 32],
        html: `<svg width="16" height="16" viewBox="0 0 16 16" style="transform:rotate(calc(${deg.toFixed(2)}deg + var(--map-bearing)))"><path d="M3 2l11 6-11 6z" fill="#ffe14a" ${stroke} stroke-linejoin="round"/></svg>` }),
    }).on('click', (ev) => { L.DomEvent.stop(ev); onFlip?.(e); }).addTo(into);
  }
}
