// Link run: the plan's steps (draw-linkorder.js) walked on the ground, the
// «Линковка» place. It shows one step: its portal, the links to throw from it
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
// When the step's links are all done the panel moves on to the next step
// not done. Since it is all read from the map, the sky with the same plan
// sees the same progress, no talk needed.
//
// The run starts on entering the place and lasts while the plan is open: with
// another place open or the plan hidden it goes on unseen, only taking marks,
// and the plan may be edited meanwhile (link-walk.js keeps the marks and finds
// the step to come back to). The map moves only while the place is open.
//
// The line of the step (its number, portal, count; a dot when there is a
// warning) stays when the panel is folded.
//
// Done links are kept per plan (state/plan-marks.js), so a reload or a plan
// switch keeps the count.
//
// Warnings on the panel: a link on the map crossing a link of this step
// (take it down first: the sky), and portals of this step held by the
// other faction.
import L from 'leaflet';
import { bus } from '../state/bus.js';
import { keys } from '../state/keys.js';
import { me } from '../state/me.js';
import { planMarks } from '../state/plan-marks.js';
import { routeVisits, staleKeyTargets, visitText } from './route-visits.js';
import { GAME, MAP } from '../config.js';
import { remainingRoute } from './route-rest.js';
import { plans } from './plans.js';
import { normalizeArea } from './area-session.js';
import { createAreaSnapshotLoader, isCompleteAreaSnapshot } from './area-snapshot.js';
import { preflightCooldown } from '../api/retry-after.js';
import { distanceM, geodesicPath } from '../map/geo.js';
import { myPosition } from '../ui/locate.js';
import { esc } from '../ui/esc.js';
import { notReady, canTurn } from './draw-linkplan.js';
import { hasCaptureTargets, linkBlockText } from './capture-preview.js';
import { createWalk } from './link-walk.js';

const RING = '#ff8c1a';
const DONE = '#3fca4a';
const WALK_M = 2000; // closer than this the route is on foot
const plural = (n, one, few, many) => {
  const d = n % 10, h = n % 100;
  return n + ' ' + (d === 1 && h !== 11 ? one : d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many);
};
const fmtLen = (m) => (m >= 1000 ? (m / 1000).toFixed(m >= 100000 ? 0 : 1) + ' км' : Math.round(m) + ' м');
const nameOf = (p) => p.name || `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`;

// the done links of the plan on screen (for the steps list), and their reset
export const doneLinks = () => new Set(planMarks.get(plans.active()?.id));
export function resetDone() {
  planMarks.forget(plans.active()?.id);
  bus.emit('linkRunReset');
}
// goTo(place): the player is sent to another place; onSnapshot(data): recount with
// the area's own map; onFlip(edge): a link turned; recount(): the steps anew
export function createRun({ map, engine, ov, dock, goTo, onFlip, onSnapshot, recount }) {
  const layer = L.layerGroup();
  const el = document.createElement('div'), lead = document.createElement('div');
  el.className = 'lr-body'; lead.className = 'lr-head';
  const walk = createWalk({ load: (id) => planMarks.get(id), save: (id, ids) => planMarks.save(id, ids) });
  let shown = false, lp = null, idx = 0, blocked = new Set();
  let reloading = false, partialViewport = false, edited = false, entering = false;
  let remainder = null, version = 0, working = false, report = '';
  let detailRequest = null;
  const snapshots = createAreaSnapshotLoader({
    readViewport: () => engine.getSnapshot(),
    fetchDetail: (bbox, zoom, signal) => engine.loadDetail(bbox, zoom, signal),
    cooldown: preflightCooldown,
  });
  dock.add('run', { el, title: 'Линковка', lead });

  const steps = () => remainder?.steps.length ? remainder.steps : lp?.order.steps || [];
  const stepDone = (st) => st.links.every((e) => walk.thrown.has(e.id));
  const nextOpen = (from) => {
    const s = steps();
    for (let k = 0; k < s.length; k++) { const i = (from + k) % s.length; if (!stepDone(s[i])) return i; }
    return -1;
  };

  // ---- the marks, whatever place is open ----
  // The map/COMM can observe another player or the reverse direction: both ends
  // of a link lose their key counts, without guessing whose key was used
  function took({ got, portals }) {
    if (portals.length) keys.invalidateRouteCounts(new Set(portals.filter(Boolean)));
    return got;
  }
  const see = (data) => walk.on && !!data && took(walk.seeMap(data));
  bus.on('mapData', (data) => { if (!shown && see(data)) bus.emit('linkRunProgress'); });
  bus.on('commEvents', (events) => { if (walk.on && took(walk.seeComm(events))) bus.emit('linkRunProgress'); });
  bus.on('drawChanged', walk.edit);
  bus.on('drawSettled', walk.edit);
  bus.on('drawLoad', (shapes) => {
    if (walk.on && plans.active()?.id !== walk.planId) stop(); else walk.edit(shapes);
  });
  // the plan walked goes on under a new id: so does the walk. Its marks may be
  // only here, if another tab deleted the plan with them
  bus.on('planForked', ({ from, to, moved }) => { if (moved && walk.on && walk.planId === from) walk.rename(to); });
  // progress reset (here or from the steps list): back to the first step
  bus.on('linkRunReset', () => {
    clearRemainder();
    if (!walk.on) return;
    walk.reset(); idx = 0;
    if (shown) { recount(); go(0); }
  });

  bus.on('keysChanged', () => { if (shown && lp) paint(); });

  function clearRemainder() {
    abandon();
    remainder = null;
    report = '';
  }
  // a recount of the rest in flight is dropped, one already made stays
  function abandon() {
    detailRequest?.abort();
    detailRequest = null;
    working = false;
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
      if (!shown || token !== version || detailRequest !== controller || plans.active()?.id !== walk.planId) return;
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
      if (!shown || token !== version) return;
      data = engine.getData();
      if (data === before) data = null;
    }
    working = false;
    if (!data) {
      report = failure || 'Не удалось обновить карту. Маршрут не изменён.';
      paint();
      return;
    }
    see(data);
    partialViewport = isPartialArea(data);
    if (partialViewport) {
      report = 'Для пересчёта нужен полный снимок области. Маршрут не изменён.';
      paint();
      return;
    }
    const next = remainingRoute(lp, walk.thrown, data, GAME.outLinks, blocked);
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
    const deferred=remainder?.deferred.filter(({e})=>!walk.thrown.has(e.id)) || [];
    const scan='<div class="lr-replan"><button type="button" class="ui-btn lr-recalc"'+(working?' disabled':'')+'>'+
      (working?'Обновляю карту…':'Пересчитать остаток')+'</button>'+
      (remainder?'<button type="button" class="ui-btn lr-original">Исходный порядок</button>':'')+
      (deferred.some(({reason})=>reason==='snapshot')?'<button type="button" class="ui-btn lr-fit">Показать весь остаток</button>':'')+'</div>';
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

  function paint() {
    const s = steps(), done = walk.thrown;
    if (!s.length) { empty(); return; }
    idx = Math.min(idx, s.length - 1);
    walk.show(s, idx);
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
    const onFoot = away != null && away <= WALK_M;
    const inventory = keys.routeSnapshot(10 * 60_000);
    if (!finished && !inventory?.complete) meta.push('Остаток ключей неизвестен');
    meta.push(`<a href="https://yandex.ru/maps/?rtext=~${p.lat.toFixed(6)},${p.lng.toFixed(6)}&rtt=${onFoot ? 'pd' : 'auto'}" target="_blank" rel="noopener">маршрут</a>`);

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
      warn.push('Сначала проверьте цели захвата. После подготовки нажмите «Пересчитать остаток»: сделанные броски сохранятся.');
    }
    if (st.bad) warn.push(esc(linkBlockText(st.bad)));
    if (st.lost?.length) {
      const lost = plural(st.lost.length, 'поле', 'поля', 'полей');
      warn.push(esc(`${lost} на этом шаге не образуется.` +
        (lp.preparation ? ' Пересчитайте остаток после подготовки.' : '')));
    }
    const ahead = s.slice(idx + 1).filter((x) => x.links.some((e) => blocked.has(e.id) && !done.has(e.id))).length;
    if (ahead) warn.push(esc(`Дальше: ${plural(ahead, 'шаг', 'шага', 'шагов')} с пересечениями`));

    lead.innerHTML = `<b class="lr-n">${finished ? '✓' : `${st.n}/${s.length}`}</b>` +
      `<span class="lr-name">${finished ? 'План построен' : esc(nameOf(p))}</span>` +
      (warn.length && !finished ? '<b class="lr-dot" title="Есть предупреждения"></b>' : '') +
      `<span class="lr-count" title="Брошено линков">${nDone}/${allLinks}</span>`;
    const html = (edited ? '<p class="lr-deferred" role="status">План изменён, остаток пересчитан</p>' : '') +
      (partialViewport && !finished
        ? '<p class="lr-deferred" role="status">Карта загружена не полностью. Короткие линки могут быть не видны. Прогресс сохранён.</p>'
        : '') +
      (finished ? `<div class="lr-fin">Шаг ${st.n}/${s.length} · ${esc(nameOf(p))}<button type="button" class="lr-reset">Сбросить прогресс</button></div>` : '') +
      `<div class="lr-links">${rows}</div><div class="lr-meta"><span class="lr-got">готово ${nDone} из ${allLinks} · </span>${meta.join(' · ')}</div>` +
      (warn.length && !finished ? `<ul class="lr-warn">${warn.map((w) => `<li>${w}</li>`).join('')}</ul>` : '') +
      remainderHtml(finished);
    const nav = '<button type="button" class="lr-prev" title="Предыдущий шаг"' + (idx ? '' : ' disabled') + '>‹</button>' +
      `<button type="button" class="lr-reload" title="Загрузить карту и COMM сейчас"${reloading ? ' disabled' : ''}>${reloading ? 'Обновляется…' : '↻ Обновить'}</button>` +
      '<button type="button" class="lr-next" title="Следующий шаг"' + (idx < s.length - 1 ? '' : ' disabled') + '>›</button>';
    write(`<div class="lr-scroll">${html}</div><div class="lr-nav">${nav}</div>`);
    paintMap(st);
  }

  function paintMap(st) {
    layer.clearLayers();
    const area = planArea();
    if (area) L.polygon(area.ring, { ...ov, color:'#ffc16e', weight:2,
      dashArray:'5 5', fillOpacity:0.04, interactive:false, className:'lr-area-outline', }).addTo(layer);
    const line = (e, o) => L.polyline(geodesicPath([[e.from.lat, e.from.lng], [e.to.lat, e.to.lng]]), { interactive: false, ...ov, ...o }).addTo(layer);
    for (const e of lp.links) if (walk.thrown.has(e.id)) line(e, { color: DONE, weight: 3, opacity: 0.9 });
    for (const e of st.links) if (!walk.thrown.has(e.id)) line(e, { color: RING, weight: 4, opacity: 0.95, dashArray: '10,7' });
    const nx = steps()[nextOpen(idx + 1)];
    if (nx && nx !== st) L.circleMarker([nx.portal.lat, nx.portal.lng], { radius: 12, color: RING, weight: 2, dashArray: '4,4', fill: false, interactive: false, ...ov }).addTo(layer);
    L.circleMarker([st.portal.lat, st.portal.lng], { radius: 16, color: RING, weight: 4, fill: false, interactive: false, className: 'dx-pulse', ...ov }).addTo(layer);
  }
  // the panel as last written: a recount that changes nothing leaves it alone
  let written = '';
  function write(html) {
    if (html === written) return;
    const top = el.querySelector('.lr-scroll')?.scrollTop;
    el.innerHTML = written = html;
    if (top) el.querySelector('.lr-scroll').scrollTop = top;
  }
  function empty() {
    layer.clearLayers();
    lead.innerHTML = '<span class="lr-name">Линковка</span>';
    write(emptyHtml());
  }

  // ---- the map ----
  // every move of it for the linking: none while the place is not open
  function move(how) { if (shown) how(); }
  function fitArea() {
    const area = planArea();
    if (!area) return false;
    move(() => dock.fit(area.ring, { pad: 24, animate: false }));
    return true;
  }
  const toStep = () => {
    const p = steps()[idx]?.portal;
    if (p) move(() => dock.center(p, Math.max(map.getZoom(), MAP.minPortalZoom)));
  };
  // to step i, the map on its portal at a zoom with every portal shown
  function go(i) {
    idx = i; edited = false;
    walk.show(steps(), i, true);
    paint(); toStep();
  }

  el.addEventListener('click', (e) => {
    const t = e.target;
    if (t.closest('.plan-empty button')) { goTo('draw'); return; }
    const key = t.closest('[data-prep-portal]')?.dataset.prepPortal;
    if (key) {
      const portal = lp?.portals.find((p) => p.key === key);
      if (portal) move(() => dock.center(portal, Math.max(map.getZoom(), MAP.minPortalZoom)));
      return;
    }
    const turn = t.closest('.lr-turn');
    if (turn) { const l = lp?.links.find((x) => x.id === turn.dataset.e); if (l) onFlip(l); return; }
    if (t.closest('.lr-recalc')) { recalculate(); return; }
    if (t.closest('.lr-original')) {
      clearRemainder(); const n=nextOpen(0); go(n>=0?n:0); return;
    }
    if (t.closest('.lr-fit')) {
      const area=lp.links.filter((e)=>!walk.thrown.has(e.id)).flatMap((e)=>[e.from,e.to]);
      move(() => dock.fit(area, { pad: 24 }));
      return;
    }
    if (t.closest('.lr-sky')) { goTo('sky'); return; }
    if (t.closest('.lr-prev')) { go(Math.max(0, idx - 1)); return; }
    if (t.closest('.lr-next')) { go(Math.min(steps().length - 1, idx + 1)); return; }
    if (t.closest('.lr-reload')) {
      reloading = true; paint();
      engine.load(); bus.emit('commPoll');
      setTimeout(() => { if (reloading) { reloading = false; if (shown) paint(); } }, 15000); // no answer: let it be pressed again
      return;
    }
    if (t.closest('.lr-reset')) { resetDone(); return; }
  });

  function stop() {
    clearRemainder();
    walk.stop(); lp = null; idx = 0;
  }

  return {
    walk,
    // The place opens. shapes: the plan's; tap: the player came to it, the map may
    // move. The plan itself comes with the recount that follows (update)
    enter(shapes, tap) {
      const id = plans.active()?.id ?? null, first = !walk.on || walk.planId !== id;
      if (first) { stop(); walk.start(id, shapes, Date.now()); }
      shown = entering = true; layer.addTo(map);
      return () => { // once it is here
        entering = false;
        if (!tap || !lp) return;
        if (first) { if (!fitArea()) toStep(); }
        else if (steps()[idx] && !dock.sees(steps()[idx].portal)) toStep();
      };
    },
    // another place, or the plan hidden: marks only
    park() {
      if (!shown) return;
      shown = false; edited = false; reloading = false;
      abandon();
      layer.clearLayers(); map.removeLayer(layer);
    },
    // a recount (a map load, a mark, an edit): the map's news first, they set the
    // order; then the plan anew, and the step the player was at.
    // observed: the map load itself, where data is the area's own snapshot
    see(data, observed) { see(data); if (observed !== data) see(observed); },
    update(plan, blockedIds, data, observed = data) {
      const was = steps()[idx]?.portal.key;
      partialViewport = isPartialArea(observed);
      if (walk.changed()) { clearRemainder(); edited = true; }
      lp = plan; blocked = blockedIds || new Set();
      reloading = false; // a recount follows each map load
      if (!lp) { idx = 0; empty(); return; }
      const known = (p) => p.resos != null;
      if (me.agent?.faction) walk.holdOn(lp.links, (e) => known(e.a) && known(e.b));
      idx = walk.choose(steps());
      const now = steps()[idx]?.portal.key;
      paint();
      if (!entering && was && now !== was) toStep();
    },
  };
}

export const emptyHtml = () => '<div class="plan-empty"><p>В плане пока нет линков.</p><button type="button" class="ui-btn">К рисунку</button></div>';
