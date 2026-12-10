// Link run: the plan's steps (draw-linkorder.js) walked on the ground. A
// plate at the bottom shows one step: its portal, the links to throw from it
// (each ticked once thrown), the fields it closes, how far it is and the
// route there, and what stands in its way. The map rings the step's portal,
// marks its links still to throw, the next portal, and every link done.
//
// Progress comes by itself: a plan link seen on the map (either way round:
// it stands, whoever threw it) or in COMM since the run started (link_create)
// is done; a link destroyed in COMM is undone. Never by hand: "Обновить"
// loads the map and COMM now instead of at the next tick; progress can be
// reset whole.
// Each step brings the map to its portal, at a zoom showing every portal.
// When the step's links are all done the plate moves on to the next step
// not done. Since it is all read from the map, the sky with the same plan
// sees the same progress, no talk needed.
//
// The plate folds to its head line (step, portal, count; a dot when there
// is a warning) so it leaves a phone's map alone; a tap unfolds it. Folded
// or not is remembered.
//
// Done links are kept per plan (localStorage 'nitc.lp.done': {planId: [link
// ids]}), so a reload or a plan switch keeps the count.
//
// Warnings on the plate: a link on the map crossing a link of this step
// (take it down first: the sky tab), and portals of this step held by the
// other faction.
import L from 'leaflet';
import { bus } from '../state/bus.js';
import { keys } from '../state/keys.js';
import { me } from '../state/me.js';
import { routeVisits, staleKeyTargets, visitText } from './route-visits.js';
import { GAME, MAP } from '../config.js';
import { remainingRoute } from './route-rest.js';
import { plans } from './plans.js';
import { areaButtons, loadAreaDraft, normalizeArea } from './area-session.js';
import { createAreaSnapshotLoader, isCompleteAreaSnapshot } from './area-snapshot.js';
import { preflightCooldown } from '../api/retry-after.js';
import { linkKey } from '../game/link-rules.js';
import { distanceM, geodesicPath } from '../map/geo.js';
import { myPosition } from '../ui/locate.js';
import { backOpen, backClosed } from '../ui/back.js';
import { narrow } from '../ui/phone.js';
import { esc } from '../ui/esc.js';
import { notReady, canTurn } from './draw-linkplan.js';
import { hasCaptureTargets, linkBlockText } from './capture-preview.js';

const KEY = 'nitc.lp.done';
const RING = '#ff8c1a';
const DONE = '#3fca4a';
const WALK_M = 2000; // closer than this the route is on foot
const plural = (n, one, few, many) => {
  const d = n % 10, h = n % 100;
  return n + ' ' + (d === 1 && h !== 11 ? one : d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many);
};
const fmtLen = (m) => (m >= 1000 ? (m / 1000).toFixed(m >= 100000 ? 0 : 1) + ' км' : Math.round(m) + ' м');
const nameOf = (p) => p.name || `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`;

function loadDone() {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; }
}

// the done links of the plan on screen (for the steps list), and their reset
export const doneLinks = () => new Set(loadDone()[plans.active()?.id] || []);
export function resetDone() {
  const all = loadDone();
  delete all[plans.active()?.id];
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch {}
  bus.emit('linkRunReset');
}
export function createRun({ map, engine, ov, container, onOpenSky, onFlip, onArea, onSnapshot }) {
  const layer = L.layerGroup();
  let on = false, lp = null, idx = 0, blocked = new Set();
  let folded = false;
  try { folded = localStorage.getItem('nitc.lp.fold') === '1'; } catch {}
  let done = new Set(), planId = null;
  let reloading = false, panelOpen = false, editingArea = false, partialViewport = false;
  let remainder = null, version = 0, working = false, report = '';
  let detailRequest = null;
  const snapshots = createAreaSnapshotLoader({
    readViewport: () => engine.getSnapshot(),
    fetchDetail: (bbox, zoom, signal) => engine.loadDetail(bbox, zoom, signal),
    cooldown: preflightCooldown,
  });
  const fingerprint = (plan) => plan?.order.steps.map((step) =>
    step.links.map((link) => `${link.id}>${link.from.key}`).join(',')).join(';');
  let startedAt = 0; // COMM counts from here (see 'commEvents')

  const bar = document.createElement('div');
  bar.className = 'lr-bar'; bar.hidden = true;
  container.append(bar);
  L.DomEvent.disableClickPropagation(bar);
  L.DomEvent.disableScrollPropagation(bar);

  function keep() {
    const all = loadDone();
    if (done.size) all[planId] = [...done]; else delete all[planId];
    try { localStorage.setItem(KEY, JSON.stringify(all)); } catch {}
    bus.emit('linkRunProgress'); // the steps list ticks along
  }
  let progressFrom = 0, progressData = null;
  function adopt() {
    const id = plans.active()?.id || null;
    if (id === planId) return;
    clearRemainder();
    planId = id;
    progressFrom = 0;
    progressData = null;
    done = new Set(loadDone()[id] || []);
  }
  const steps = () => remainder?.steps.length ? remainder.steps : lp?.order.steps || [];
  const stepDone = (st) => st.links.every((e) => done.has(e.id));
  const nextOpen = (from) => {
    const s = steps();
    for (let k = 0; k < s.length; k++) { const i = (from + k) % s.length; if (!stepDone(s[i])) return i; }
    return -1;
  };
  function markDone(id, links, affected) {
    if (done.has(id)) return false;
    const edge = links.get(id);
    if (!edge) return false;
    done.add(id);
    // The map/COMM can observe another player or the reverse direction.
    // Invalidate both ends without guessing whose key was used.
    affected.add(edge.from.id);
    affected.add(edge.to.id);
    return true;
  }
  // links seen on the map are done
  function fromMap(d = engine.getData()) {
    if (!lp || d === progressData || (d.observedAt ?? 0) < progressFrom) return false;
    progressData = d;
    progressFrom = d.observedAt ?? 0;
    const links = new Map(lp.links.map((e) => [e.id, e]));
    const affected = new Set();
    let got = false;
    const see = (a, b) => {
      if (!a || !b || !Number.isFinite(a.lat) || !Number.isFinite(b.lat)) return;
      const id = linkKey(a, b);
      if (markDone(id, links, affected)) got = true;
    };
    for (const l of d.links) see(l.a, l.b);
    for (const f of d.fields) if (f.v.length === 3) { see(f.v[0], f.v[1]); see(f.v[1], f.v[2]); see(f.v[2], f.v[0]); }
    keys.invalidateRouteCounts(affected);
    return got;
  }

  // progress reset (here or from the steps list): back to the first step
  bus.on('linkRunReset', () => {
    clearRemainder();
    done = new Set(); planId = plans.active()?.id || null;
    if (on) go(0);
  });
  // COMM: a plan link made or destroyed
  // Only events since the run started: a new area brings COMM's history, and
  // an old link_create may be of a link long gone (a neutralized portal drops
  // its links without a destroy line). What stands from before, the map shows.
  bus.on('commEvents', (evs) => {
    if (!on || !lp) return;
    const links = new Map(lp.links.map((e) => [e.id, e]));
    const affected = new Set();
    let got = false;
    for (const ev of evs) {
      if (ev.time < startedAt) continue;
      if ((ev.kind !== 'link_create' && ev.kind !== 'link_destroy') || ev.portals.length < 2) continue;
      const id = linkKey(ev.portals[0], ev.portals[1]);
      if (!links.has(id)) continue;
      if (ev.kind === 'link_create' && markDone(id, links, affected)) got = true;
      if (ev.kind === 'link_destroy' && done.has(id)) { done.delete(id); got = true; }
    }
    keys.invalidateRouteCounts(affected);
    if (got) progressed();
  });
  // something got done: move on once the step is, then show
  function progressed() {
    keep();
    const st = steps()[idx];
    if (st && stepDone(st)) {
      const n = nextOpen(idx);
      if (n >= 0 && n !== idx) { go(n); return; }
    }
    paint();
  }

  bus.on('keysChanged', () => { if (on && !bar.hidden) paint(); });

  function clearRemainder() {
    detailRequest?.abort();
    detailRequest = null;
    remainder = null;
    working = false;
    report = '';
    version++;
  }

  async function recalculate() {
    if (!lp || working) return;
    if (lp.links.length > 180) {
      report = 'Для пересчёта выберите план до 180 линков.';
      paint();
      return;
    }
    const token = ++version;
    const before = engine.getData();
    working = true;
    report = '';
    paint();
    const area = planArea();
    let data, failure = '';
    if (area) {
      const controller = detailRequest = new AbortController();
      const response = await snapshots.load(area.ring, { signal: controller.signal });
      if (!on || token !== version || detailRequest !== controller || plans.active()?.id !== planId) return;
      detailRequest = null;
      if (response.status === 'ready') {
        data = response.data;
        const updated = onSnapshot(data);
        data = updated.plan ? updated.data : null;
        if (updated.plan) { lp = updated.plan; blocked = updated.blockedIds; }
      } else if (response.status === 'incomplete') {
        failure = 'Для расчёта нужен полный снимок области. Прогресс не изменён.';
      } else if (response.status === 'rate') {
        failure = `Лимит запросов. Повторите через ${Math.ceil(response.wait / 1000)} с.`;
      }
    } else {
      try { await engine.load(); } catch {}
      if (!on || token !== version) return;
      data = engine.getData();
      if (data === before) data = null;
    }
    working = false;
    if (!data) {
      report = failure || 'Не удалось обновить карту. Маршрут не изменён.';
      paint();
      return;
    }
    if (fromMap(data)) keep();
    partialViewport = isPartialArea(data);
    if (partialViewport) {
      report = 'Для пересчёта нужен полный снимок области. Маршрут не изменён.';
      paint();
      return;
    }
    const next = remainingRoute(lp, done, data, GAME.outLinks, blocked);
    if (!next.steps.length && !next.deferred.length) {
      clearRemainder();
      paint();
      return;
    }
    remainder = next;
    report = next.steps.length
      ? `Остановок: ${next.steps.length} · отложено линков: ${next.deferred.length}. Прогресс сохранён.`
      : 'На этом снимке нет подтверждённого продолжения. Прогресс сохранён.';
    if (next.steps.length) go(0); else paint();
  }

  function remainderHtml(finished) {
    if (finished) return '';
    const deferred=remainder?.deferred.filter(({e})=>!done.has(e.id)) || [];
    const scan='<div class="lr-replan"><button type="button" class="lr-recalc"'+(working?' disabled':'')+'>'+
      (working?'Обновляю карту…':'Пересчитать остаток')+'</button>'+
      (remainder?'<button type="button" class="lr-original">Исходный порядок</button>':'')+
      (deferred.some(({reason})=>reason==='snapshot')?'<button type="button" class="lr-fit">Показать весь остаток</button>':'')+'</div>';
    const reasons={snapshot:'нет полного снимка этого участка',crossed:'пересекает действующий линк',
      covered:'исходный портал накрыт полем',unsafe:'не прошёл проверку порядка, поля или слотов'};
    const rows=deferred.slice(0,30).map(({e,reason})=>'<li>'+esc(nameOf(e.from)+' → '+nameOf(e.to)+': '+reasons[reason])+'</li>');
    const waiting=remainder?.steps.length && nextOpen(0)<0 && deferred.length;
    return scan+(waiting?'<p class="lr-deferred" role="status">'+'В пересчитанном маршруте больше нет доступных шагов. Остались отложенные линки.'+'</p>':'')+(report?'<p class="lr-deferred" role="status">'+esc(report)+'</p>':'')+
      (rows.length?'<details class="lr-deferred"><summary>Отложенные линки: '+deferred.length+'</summary><ul>'+rows.join('')+
        (deferred.length>rows.length?'<li>…</li>':'')+'</ul></details>':'');
  }

  const planArea = () => normalizeArea(plans.active()?.area);
  function isPartialArea(data) {
    const area = planArea();
    return !!area && !isCompleteAreaSnapshot(area.ring, data);
  }

  function areaHtml() {
    const area = planArea();
    return '<div class="lr-area" role="group" aria-label="Область плана">' +
      areaButtons(area, !area && loadAreaDraft()) + '</div>';
  }
  function paint() {
    if (!on) return;
    const s = steps();
    if (!s.length) { stop(); return; }
    idx = Math.min(idx, s.length - 1);
    const st = s[idx];
    const p = st.portal;
    const allLinks = lp.links.length, nDone = lp.links.filter((e) => done.has(e.id)).length;
    const finished = nDone === allLinks;

    const rows = st.links.map((e) => {
      const ok = done.has(e.id);
      return `<div class="lr-link${ok ? ' ok' : ''}">` +
        `<span class="lr-tick">${ok ? '✓' : '○'}</span><span class="lr-to">→ ${esc(nameOf(e.to))}</span>` +
        `<span class="lr-len">${fmtLen(e.len)}</span></div>`;
    }).join('');

    const meta = [];
    if (st.fields.length) meta.push(`+${plural(st.fields.length, 'поле', 'поля', 'полей')}`);
    const me0 = myPosition();
    const away = me0 ? distanceM(me0, [p.lat, p.lng]) : null;
    if (away != null) meta.push(`${fmtLen(away)} от вас`);
    const walk = away != null && away <= WALK_M;
    const inventory = keys.routeSnapshot(10 * 60_000);
    if (!finished && !inventory?.complete) meta.push('Остаток ключей неизвестен');
    meta.push(`<a href="https://yandex.ru/maps/?rtext=~${p.lat.toFixed(6)},${p.lng.toFixed(6)}&rtt=${walk ? 'pd' : 'auto'}" target="_blank" rel="noopener">маршрут</a>`);

    const warn = [];
    const crossed = st.links.filter((e) => blocked.has(e.id) && !done.has(e.id));
    if (crossed.length) warn.push(`<button type="button" class="lr-sky">${esc(crossed.length === 1 ? `Линк на ${nameOf(crossed[0].to)} пересекает линк на карте` : `${plural(crossed.length, 'линк', 'линка', 'линков')} шага пересекают линки на карте`)} — сначала убрать →</button>`);

    // the portal and the targets of links still to throw, not ready for them
    const visit = routeVisits(s, { done, faction: me.agent?.faction, prepare: !partialViewport,
      freeKeys: inventory?.complete ? inventory.free : undefined }).get(st);
    for (const portal of staleKeyTargets(st, done, inventory)) {
      warn.push(esc(`${nameOf(portal)}: остаток ключей неизвестен до обновления инвентаря`));
    }
    for (const action of visit.before) {
      warn.push('Сначала зайти: <button type="button" class="lp-to" data-prep-portal="' + esc(action.portal.key) +
        '">' + esc(nameOf(action.portal)) + '</button> · ' + esc(visitText(action)));
    }
    for (const action of visit.here) warn.push('На этой остановке: ' + esc(visitText(action)));
    const prep = visit.here.some((action) => action.capture || action.deploy) ? '' : notReady(p, true);
    if (prep && !stepDone(st)) warn.push(esc(`${nameOf(p)}: ${prep}`));
    for (const e of st.links.filter((x) => !done.has(x.id))) {
      const t = notReady(e.to, false);
      if (!t || warn.some((w) => w.startsWith(esc(nameOf(e.to)) + ':'))) continue;

      // a base link onto a portal not ours: thrown from there, once it is taken
      warn.push(esc(`${nameOf(e.to)}: ${t}`) + (canTurn(e)
        ? ` <button type="button" class="lr-turn" data-e="${esc(e.id)}" title="Развернуть линк: тот портал станет шагом">Кинуть оттуда</button>` : ''));
    }
    if (remainder && !remainder.steps.length && !finished) warn.push(esc('Шаг из исходного плана. Пересчёт не подтвердил, что сейчас его можно выполнить.'));
    if (!finished && hasCaptureTargets(lp.preparation, 'pending')) {
      warn.push('Сначала проверь цели захвата. После подготовки нажми «Пересчитать остаток»: сделанные броски сохранятся.');
    }
    if (st.bad) warn.push(esc(linkBlockText(st.bad)));
    if (st.lost?.length) {
      const lost = plural(st.lost.length, 'поле', 'поля', 'полей');
      warn.push(esc(`${lost} на этом шаге не образуется.` +
        (lp.preparation ? ' Пересчитайте остаток после подготовки.' : '')));
    }
    const ahead = s.slice(idx + 1).filter((x) => x.links.some((e) => blocked.has(e.id) && !done.has(e.id))).length;
    if (ahead) warn.push(esc(`Дальше: ${plural(ahead, 'шаг', 'шага', 'шагов')} с пересечениями`));

    bar.innerHTML =
      `<div class="lr-head"><b class="lr-n">${finished ? '✓' : `${st.n}/${s.length}`}</b>` +
      `<span class="lr-name">${finished ? 'План построен' : esc(nameOf(p))}</span>` +
      `<span class="lr-count">${nDone}/${allLinks}</span>` +
      (folded && warn.length && !finished ? '<b class="lr-dot" title="Есть предупреждения"></b>' : '') +
      `<button type="button" class="lr-fold" title="${folded ? 'Развернуть' : 'Свернуть'}">${folded ? '▴' : '▾'}</button>` +
      '<button type="button" class="lr-x" title="Закончить">×</button></div>' +
      areaHtml() + (partialViewport && !finished
        ? '<p class="lr-deferred" role="status">Карта загружена не полностью. Короткие линки могут быть не видны. Прогресс сохранён.</p>'
        : '') + (folded ? '' :
      (finished ? `<div class="lr-fin">Шаг ${st.n}/${s.length} · ${esc(nameOf(p))}<button type="button" class="lr-reset">Сбросить прогресс</button></div>` : '') +
      `<div class="lr-links">${rows}</div><div class="lr-meta">${meta.join(' · ')}</div>` +
      (warn.length && !finished ? `<ul class="lr-warn">${warn.map((w) => `<li>${w}</li>`).join('')}</ul>` : '') +
      remainderHtml(finished) + '<div class="lr-nav"><button type="button" class="lr-prev" title="Предыдущий шаг"' + (idx ? '' : ' disabled') + '>‹</button>' +
      `<button type="button" class="lr-reload" title="Загрузить карту и COMM сейчас"${reloading ? ' disabled' : ''}>${reloading ? 'Обновляется…' : '↻ Обновить'}</button>` +
      '<button type="button" class="lr-next" title="Следующий шаг"' + (idx < s.length - 1 ? '' : ' disabled') + '>›</button></div>');
    bar.classList.toggle('folded', folded);
    place();
    paintMap(st);
  }
  // the rest of the layout keeps clear of the plate on an upright phone (the
  // panel's sheet sets the same while it is up: only what the plate set is
  // taken back)
  let owns = false;
  function place() {
    const show = narrow.matches && on && !bar.hidden;
    if (show) { document.documentElement.style.setProperty('--sheet-h', bar.offsetHeight + 'px'); owns = true; }
    else if (owns) { document.documentElement.style.setProperty('--sheet-h', '0px'); owns = false; }
  }
  addEventListener('resize', () => { if (on) place(); });

  function paintMap(st) {
    layer.clearLayers();
    const area = planArea();
    if (area && !editingArea) L.polygon(area.ring, { ...ov, color:'#ffc16e', weight:2,
      dashArray:'5 5', fillOpacity:0.04, interactive:false, className:'lr-area-outline', }).addTo(layer);
    const line = (e, o) => L.polyline(geodesicPath([[e.from.lat, e.from.lng], [e.to.lat, e.to.lng]]), { interactive: false, ...ov, ...o }).addTo(layer);
    for (const e of lp.links) if (done.has(e.id)) line(e, { color: DONE, weight: 3, opacity: 0.9 });
    for (const e of st.links) if (!done.has(e.id)) line(e, { color: RING, weight: 4, opacity: 0.95, dashArray: '10,7' });
    const nx = steps()[nextOpen(idx + 1)];
    if (nx && nx !== st) L.circleMarker([nx.portal.lat, nx.portal.lng], { radius: 12, color: RING, weight: 2, dashArray: '4,4', fill: false, interactive: false, ...ov }).addTo(layer);
    L.circleMarker([st.portal.lat, st.portal.lng], { radius: 16, color: RING, weight: 4, fill: false, interactive: false, className: 'dx-pulse', ...ov }).addTo(layer);
  }
  function fitArea() {
    const area = planArea();
    if (!area) return false;
    map.fitBounds(L.latLngBounds(area.ring), { padding: [40,40], maxZoom: 17, animate: false });
    return true;
  }
  // to step i, the map on its portal at a zoom with every portal shown
  function go(i) {
    idx = i; paint();
    const p = steps()[idx]?.portal;
    if (p) map.setView([p.lat, p.lng], Math.max(map.getZoom(), MAP.minPortalZoom));
  }

  bar.addEventListener('click', (e) => {
    const t = e.target;
    if (t.closest('.lr-x')) { stop(); return; }
    const key = t.closest('[data-prep-portal]')?.dataset.prepPortal;
    if (key) {
      const portal = lp?.portals.find((p) => p.key === key);
      if (portal) map.setView([portal.lat, portal.lng], Math.max(map.getZoom(), MAP.minPortalZoom));
      return;
    }
    const turn = t.closest('.lr-turn');
    if (turn) { const l = lp?.links.find((x) => x.id === turn.dataset.e); if (l) onFlip?.(l); return; }

    // the fold button, or anywhere on a folded plate's head: fold/unfold
    if (t.closest('.lr-fold') || (folded && t.closest('.lr-head'))) {
      folded = !folded;
      try { localStorage.setItem('nitc.lp.fold', folded ? '1' : '0'); } catch {}
      paint(); return;
    }
    if (t.closest('.lr-recalc')) { recalculate(); return; }
    const action = t.closest('[data-area-action]')?.dataset.areaAction;
    if (action) { if (action === 'fit') fitArea(); else onArea?.(action); return; }
    if (t.closest('.lr-original')) {
      clearRemainder(); const n=nextOpen(0); go(n>=0?n:0); return;
    }
    if (t.closest('.lr-fit')) {
      const area=lp.links.filter((e)=>!done.has(e.id)).flatMap((e)=>[[e.from.lat,e.from.lng],[e.to.lat,e.to.lng]]);
      if(area.length) map.fitBounds(area,{padding:[40,40],maxZoom:17});
      return;
    }
    if (t.closest('.lr-sky')) { onOpenSky?.(); return; }
    if (t.closest('.lr-prev')) { go(Math.max(0, idx - 1)); return; }
    if (t.closest('.lr-next')) { go(Math.min(steps().length - 1, idx + 1)); return; }
    if (t.closest('.lr-reload')) {
      reloading = true; paint();
      engine.load(); bus.emit('commPoll');
      setTimeout(() => { if (reloading) { reloading = false; paint(); } }, 15000); // no answer: let it be pressed again
      return;
    }
    if (t.closest('.lr-reset')) { resetDone(); return; }
  });

  function start(plan, i, data, blockedIds) {
    clearRemainder();
    lp = plan; blocked = blockedIds; adopt();
    if (data && !isPartialArea(data)) progressFrom = Math.max(progressFrom, data.observedAt ?? 0);
    if (!on) { on = true; startedAt = Date.now(); layer.addTo(map); backOpen(stop); }
    updateVisibility();
    const current = data ?? engine.getData();
    partialViewport = isPartialArea(current);
    fromMap(current);
    keep();
    const n = i != null ? i : nextOpen(0);
    if (i == null && fitArea()) { idx = Math.max(0,n); paint(); }
    else go(Math.max(0,n));
  }
  function stop() {
    if (!on) return;
    clearRemainder();
    on = false; bar.hidden = true; backClosed(stop);
    layer.clearLayers(); map.removeLayer(layer);
    place();
  }

  // a recount (a map load, an edit): the plan anew, its progress, the plate
  function update(plan, blockedIds, data, observed) {
    if (!on) return;
    partialViewport = isPartialArea(observed ?? data);
    if (fingerprint(lp)!==fingerprint(plan)) clearRemainder();
    lp = plan; blocked = blockedIds || new Set();
    reloading = false; // a recount follows each map load
    adopt();
    const progress = fromMap(data);
    if ((observed !== data && fromMap(observed)) || progress) { progressed(); return; }
    paint();
  }

  function updateVisibility() {
    bar.hidden = !on || editingArea || (narrow.matches && panelOpen);
    if (bar.hidden && panelOpen) owns = false; else place();
  }
  function sheet(open) { panelOpen = open; updateVisibility(); }
  function areaEditor(open) { editingArea = open; updateVisibility(); if (on) paint(); }

  return { start, stop, update, sheet, areaEditor, active: () => on };
}
