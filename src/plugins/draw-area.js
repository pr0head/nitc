// Редактор контура и предпросмотр плана на карте Leaflet. Воркер получает снимок карты,
// запасы ключей и правила бросков; перед сохранением заново проверяем маршрут.
import L from 'leaflet';
import { pinAreaPlan, sameAreaFields } from './area-plan-save.js';
import { areaCanRefine, areaCovered, clearAreaDraft, loadAreaDraft, normalizeArea, saveAreaDraft, shouldFitArea } from './area-session.js';
import { areaScenario, validateAreaRing } from './area-planner.js';
import { createAreaSnapshotLoader } from './area-snapshot.js';
import { preflightCooldown } from '../api/retry-after.js';
import { captureOrder } from './capture-order.js';
import { shorterOrder } from './draw-linkorder.js';
import { areaRestrictions } from './area-rules.js';
import { linkPlan, planArrows } from './draw-linkplan.js';
import { bus } from '../state/bus.js';
import { keys } from '../state/keys.js';
import { me } from '../state/me.js';
import { distanceM, fmtLength, geodesicPath } from '../map/geo.js';
import { GAME } from '../config.js';
import { esc } from '../ui/esc.js';

const STOCK = (id) => keys.get(id)?.free ?? 0;
const far = (a,b) => distanceM([a.lat,a.lng], [b.lat,b.lng]);
const point = (p) => ({ lat: p.lat, lng: p.lng });
const ERRORS = {
  anchor: 'Выберите портал-опору внутри области.',
  vertices: 'Отметьте хотя бы три разные точки.',
  extent: 'Выберите область поменьше (до 30 км от первой вершины).',
  ring: 'Контур пересекает сам себя или не образует область.',
};

function shapesFor({ base: [a,b], chain }, color, pinned = false, reverse = false) {
  return chain.map((p, index) => ({
    type: 'polygon', color, latLngs: [a,b,p].map(point),
    ...(pinned && { nitc: { dir: [reverse ? 0 : 1, 0, 1], step: [1, index + 2, index + 2] } }),
  }));
}

function analyze(shapes, data, allowed) {
  const plan = linkPlan(shapes, data);
  if (plan.links.some((e)=>e.sides.some(({s,i})=>s.nitc?.live?.[i]))
    || !allowed(plan.links) || plan.order.lost || plan.order.steps.some((s) => s.bad)) return null;
  return { shapes, plan, ...summarize(plan), walk: plan.order.steps.reduce((n, s) => n + s.dist, 0) };
}

function summarize(plan) {
  const needs = plan.portals.filter((p) => p.inc).map((p) => {
    const k = keys.get(p.id);
    return { name: p.name || 'Портал', need: p.inc, free: k?.free ?? 0, inCaps: k?.inCaps ?? 0 };
  });
  const missing = keys.ready ? needs.reduce((n, k) => n + Math.max(0, k.need - k.free), 0) : null;
  return { needs, missing };
}

// a panel beside the draw tools (anchor), as the crossings one; an upright
// phone's bottom sheet, sized in CSS
const narrow = matchMedia('(max-width: 560px)');

export function createAreaTool({ map, engine, container, anchor, ov, markerPane, getColor, apply, close }) {
  const box = document.createElement('div');
  box.className = 'draw-area-box';
  box.hidden = true;
  box.innerHTML = '<div class="ui-head"><b class="ui-title">План по области</b>' +
    '<button type="button" class="ui-icon ui-fold" data-do="toggle" title="Свернуть" aria-expanded="true" aria-controls="draw-area-content">▾</button>' +
    '<button type="button" class="ui-icon" data-do="close" title="Закрыть">×</button></div>' +
    '<p class="draw-area-msg" role="status"></p><p class="draw-area-deep-status" role="status" hidden></p>' +
    '<div id="draw-area-content" class="draw-area-content">' +
    '<div class="draw-area-actions"><button type="button" class="ui-btn" data-do="undo">Убрать точку</button>' +
    '<button type="button" class="ui-btn" data-do="delete-vertex" disabled>Удалить вершину</button>' +
    '<button type="button" class="ui-btn" data-do="layers">Вложенные слои</button>' +
    '<button type="button" class="ui-btn" data-do="fields">Максимум полей</button>' +
    '<button type="button" class="ui-btn" data-do="star">Звезда</button>' +
    '<button type="button" class="ui-btn" data-do="recalculate">Пересчитать</button>' +
    '<button type="button" class="ui-btn" data-do="reset">Новая область</button></div>' +
    '<div class="draw-area-settings"><label>Чужие порталы <select class="ui-select" data-capture disabled><option value="keep">Оставить как есть</option>' +
    '<option value="capture">Захватить для плана</option></select></label>' +
    '<label>Старт обхода <select class="ui-select" data-start><option value="">Не задано</option></select></label>' +
    '<label data-anchor-row hidden>Портал-опора <select class="ui-select" data-anchor><option value="">Выбрать портал</option></select></label></div>' +
    '<div class="draw-area-deep" hidden><button type="button" class="ui-btn" data-do="deep">Глубокий поиск</button>' +
    '<p>Дольше проверяет варианты на том же снимке карты.</p></div><div class="draw-area-results"></div></div>';
  container.append(box);
  // beside the draw panel; the sheet keeps the rest of the layout clear of it
  let sheet = false;
  function place() {
    box.style.left = narrow.matches ? '' : anchor.offsetLeft + anchor.offsetWidth + 8 + 'px';
    box.style.top = narrow.matches ? '' : anchor.offsetTop + 'px';

    // down to just above the compact COMM, as the crossings panel
    box.style.maxHeight = narrow.matches ? '' : `calc(100% - ${anchor.offsetTop}px - var(--comm-compact-h, 0px) - 20px)`;
    const on = narrow.matches && !box.hidden;
    if (on || sheet) document.documentElement.style.setProperty('--sheet-h', on ? box.offsetHeight + 'px' : '0px');
    sheet = on;
  }
  addEventListener('resize', () => { if (!box.hidden) place(); });
  new ResizeObserver(() => { if (!box.hidden) place(); }).observe(box);
  L.DomEvent.disableClickPropagation(box);
  L.DomEvent.disableScrollPropagation(box);
  const content = box.querySelector('.draw-area-content');
  const toggle = box.querySelector('[data-do="toggle"]');
  function setCollapsed(collapsed) {
    content.hidden = collapsed;
    toggle.textContent = collapsed ? '▴' : '▾';
    toggle.title = collapsed ? 'Развернуть' : 'Свернуть';
    toggle.setAttribute('aria-expanded', String(!collapsed));
    if (!box.hidden) place();
  }
  const msg = box.querySelector('.draw-area-msg');
  const capture = box.querySelector('[data-capture]'), startChoice = box.querySelector('[data-start]');
  const anchorRow = box.querySelector('[data-anchor-row]'), anchorChoice = box.querySelector('[data-anchor]');
  const results = box.querySelector('.draw-area-results');
  const deepRow = box.querySelector('.draw-area-deep');
  const deepButton = deepRow.querySelector('button');
  const deepHint = deepRow.querySelector('p');
  const deepStatus = box.querySelector('.draw-area-deep-status');
  const preview = L.layerGroup();
  const highlight = L.layerGroup();
  const arrows = L.layerGroup();
  const handles = L.layerGroup();
  const startMarker = L.layerGroup(), anchorMarker = L.layerGroup();
  let raw = null, scenario = null, latest = null, faction = null;
  let vertex = -1, worker = null, revision = 0, loading = false;
  let pending = null, checking = false;
  const snapshots = createAreaSnapshotLoader({
    readViewport: () => engine.getSnapshot(),
    fetchDetail: (bbox, zoom, signal) => engine.loadDetail(bbox, zoom, signal),
    cooldown: preflightCooldown,
  });
  const resultCurrent = () => !!raw && snapshots.latest(ring, raw) === raw && me.agent?.faction === faction;
  let request = null, deepJob = null, deepDone = false;
  let replacement = false, fromSavedPlan = false, rememberedStart = '', rememberedAnchor = '';
  let focusedLinks = [];
  function showArrows() {
    arrows.clearLayers();
    if (focusedLinks.length) planArrows({ links: focusedLinks }, map, arrows, markerPane);
  }
  map.on('zoomend', showArrows); // a turn only turns them (planArrows)
  let ring = [], options = [], selected = 0, drawn = null, total = 0, mode = 'layers';
  function showMessage(extra = '') {
    msg.textContent = extra || (loading ? 'Обновляю данные карты…' : worker ? 'Рассчитываю план…' : vertex >= 0 ? 'Выбрана вершина ' + (vertex + 1) + ' из ' + ring.length +
      '. Перетащите её или нажмите «Удалить вершину».' : ring.length ?
      'Вершин: ' + ring.length + '. Нажмите на вершину, чтобы изменить контур.' :
      'Поставьте вершины кликами или тапами. Затем выберите вариант расчёта.');
    box.querySelector('[data-do="delete-vertex"]').disabled = vertex < 0;
    capture.disabled = !['res','enl'].includes(me.agent?.faction);
    box.querySelector('[data-do="undo"]').disabled = !ring.length;
    box.querySelector('[data-do="reset"]').disabled = !ring.length;
    box.querySelector('[data-do="recalculate"]').disabled = ring.length < 3 || loading || checking || !!worker;
    anchorRow.hidden = mode !== 'star';
    anchorChoice.disabled = loading || checking || anchorChoice.options.length < 2;
    for (const value of ['layers','fields','star']) {
      const button = box.querySelector('[data-do="' + value + '"]');
      button.disabled = ring.length < 3 || loading || checking;
      button.setAttribute('aria-pressed', String(value === mode && (options.length > 0 || mode === 'star')));
    }
  }
  // Пока вершин две, показываем линию; с третьей рисуем замкнутую границу,
  // не добавляя копию первой вершины в данные контура.
  function paint() {
    preview.clearLayers();
    if (ring.length > 1) {
      const shape = ring.length > 2 ? L.polygon : L.polyline;
      preview.addLayer(shape(ring, { ...ov, className: 'draw-area-outline', weight: 5, fill: false, interactive: false }));
      preview.addLayer(shape(ring, { ...ov, color: '#ffc16e', weight: 2, dashArray: '5 5', fillOpacity: 0.1, interactive: false }));
    }
    for (const shape of drawn || []) {
      preview.addLayer(L.polygon(shape.latLngs, { ...ov, color: '#7de4ce', weight: 2, fillOpacity: 0.13, interactive: false }));
    }
  }
  function selectVertex(i) {
    vertex = i;
    handles.eachLayer((m) => {
      const el = m.getElement();
      if (!el) return;
      const active = m.options.vertexIndex === i;
      el.classList.toggle('on', active);
      el.setAttribute('aria-pressed', String(active));
    });
    showMessage();
  }
  function selectedStart(starts = scenario?.starts) {
    if (!startChoice.value) return null;
    const portals = starts ?? areaScenario(ring, engine.getData(), me.agent?.faction, false).starts;
    return portals.find((p) => String(p.id) === startChoice.value);
  }
  function refreshStarts(starts = areaScenario(ring, engine.getData(), me.agent?.faction, false).starts) {
    const previous = startChoice.value || rememberedStart;
    startChoice.replaceChildren(new Option('Не задано',''), ...starts.filter((p) => p.id != null)
      .sort((a,b) => (a.name || '').localeCompare(b.name || '', 'ru'))
      .map((p) => new Option(p.name || 'Портал', String(p.id))));
    if (starts.some((p) => String(p.id) === previous)) startChoice.value = previous;
    paintStart(starts);
    refreshAnchor(starts);
  }
  function refreshAnchor(starts) {
    anchorMarker.clearLayers();
    if (mode !== 'star') return;
    const player = faction ?? me.agent?.faction;
    const eligible = starts.filter(p => p.id != null &&
      (capture.value === 'capture' || !['res','enl'].includes(player) ||
      !['res','enl'].includes(p.faction) || p.faction === player));
    anchorChoice.replaceChildren(new Option('Выбрать портал',''), ...eligible
      .sort((a,b) => (a.name || '').localeCompare(b.name || '', 'ru'))
      .map(p => new Option(p.name || 'Портал', String(p.id))));
    const portal = eligible.find(p => String(p.id) === rememberedAnchor);
    if (!portal) return;
    anchorChoice.value = rememberedAnchor;
    anchorMarker.addLayer(L.circleMarker([portal.lat,portal.lng], {
      ...ov, color:'#ffc16e', radius:10, weight:3, fill:false, interactive:false,
    }));
  }
  function paintStart(starts) {
    startMarker.clearLayers();
    const candidate = options[selected]?.candidate;
    const start = selectedStart(starts) ?? candidate?.prep[0] ?? candidate?.plan.order.steps[0]?.portal;
    if (!start) return;
    startMarker.addLayer(L.marker([start.lat, start.lng], {
      pane: markerPane, interactive: false, keyboard: false,
      icon: L.divIcon({
        className: 'draw-area-start', iconSize: [14, 14], iconAnchor: [7, 29],
        html: '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 3H12L7 12Z"/></svg>',
      }),
    }));
  }
  // После правки контура прежний результат нельзя применить даже до нового расчёта.
  function changed() {
    clearResult();
    refreshStarts();
    persistDraft();
    paint();
    showMessage();
  }
  function removeVertex(i) {
    if (i < 0 || i >= ring.length) return;
    ring.splice(i, 1);
    vertex = -1;
    changed();
    paintHandles();
  }
  function paintHandles() {
    handles.clearLayers();
    const size = matchMedia('(pointer: coarse)').matches ? 38 : 26;
    ring.forEach((p, i) => {
      const m = L.marker(p, {
        pane: markerPane, draggable: true, keyboard: true, bubblingMouseEvents: false,
        vertexIndex: i, title: 'Вершина ' + (i + 1),
        icon: L.divIcon({ className: 'draw-area-handle', iconSize: [size,size] }),
      }).addTo(handles);
      const el = m.getElement();
      el.setAttribute('role','button');
      el.setAttribute('aria-label',m.options.title);
      el.setAttribute('aria-pressed','false');
      m.on('click', () => selectVertex(i));
      // Пока тянут вершину, обновляем только контур. Список старта нужен после отпускания.
      m.on('dragstart', () => { clearResult(); selectVertex(i); paint(); });
      m.on('drag', () => { ring[i] = point(m.getLatLng()); paint(); });
      m.on('dragend', () => { ring[i] = point(m.getLatLng()); changed(); });
      el.addEventListener('keydown', (e) => {
        if (e.key !== 'Delete' && e.key !== 'Backspace') return;
        e.preventDefault();
        e.stopPropagation();
        removeVertex(i);
        box.querySelector('[data-do="undo"]').focus();
      });
    });
  }
  function canRefine() {
    return mode !== 'star' && areaCanRefine(latest);
  }
  function updateDeep(status = '') {
    deepRow.hidden = !latest || !!latest.error || (!deepDone && !deepJob && !canRefine());
    deepButton.textContent = deepJob ? 'Отменить поиск' : 'Глубокий поиск';
    deepButton.disabled = deepDone;
    deepHint.hidden = !!status;
    deepStatus.hidden = deepRow.hidden || !status;
    deepStatus.textContent = status;
  }
  function stopDeep(status = '') {
    deepJob?.terminate();
    deepJob = null;
    updateDeep(status);
  }
  function searchDeep(allFirst = false) {
    if (deepJob) { stopDeep('Поиск отменён. Быстрый результат не изменился.'); return; }
    if (mode === 'star' || !request || !latest || deepDone || worker || loading || checking) return;
    if (!resultCurrent()) {
      updateDeep('Карта изменилась. Сначала нажмите «Пересчитать».');
      return;
    }
    const job = new Worker(new URL('./area-worker.js', import.meta.url), { type:'module' });
    deepJob = job;
    updateDeep(allFirst ? 'Ищем варианты по всем подходящим порталам…' : 'Проверяем дополнительные варианты…');
    job.onmessage = async ({ data: result }) => {
      if (deepJob !== job) return;
      if (result?.progress) {
        const { used,total } = result.progress;
        updateDeep('Проверено порталов: ' + used + ' из ' + total + '.');
        return;
      }
      if (!result?.deep || result.error) {
        stopDeep('Не удалось закончить поиск. Быстрый результат не изменился.');
        return;
      }
      if (!resultCurrent()) {
        stopDeep('Карта изменилась во время поиска. Нажмите «Пересчитать».');
        return;
      }
      updateDeep('Проверяем порядок линковки…');
      const current = () => deepJob === job && resultCurrent();
      let improved;
      try { improved = await finish(result,scenario.data,current); } catch {
        if (deepJob === job) stopDeep('Не удалось проверить план. Быстрый результат не изменился.');
        return;
      }
      if (deepJob !== job) return;
      if (!current()) {
        stopDeep('Карта изменилась во время поиска. Нажмите «Пересчитать».');
        return;
      }
      deepDone = !result.budgetReached;
      stopDeep((improved ? 'Найден вариант лучше.' : 'Лучших вариантов не найдено.') +
        ' Проверено порталов: ' + result.used + ' из ' + result.total + '.' +
        (result.budgetReached ? ' Достигнут предел времени поиска.' : ''));
    };
    job.onerror = () => {
      if (deepJob === job) stopDeep('Не удалось закончить поиск. Быстрый результат не изменился.');
    };
    job.postMessage({ ...request, deep:true, baseline:latest, allFirst });
  }
  function clearResult() {
    revision++;
    pending?.abort();
    pending = null;
    checking = false;
    loading = false;
    worker?.terminate();
    worker = latest = scenario = raw = faction = request = null;
    deepDone = false;
    stopDeep();
    options = [];
    anchorMarker.clearLayers();
    startMarker.clearLayers();
    drawn = null;
    results.replaceChildren();
    highlight.clearLayers();
    focusedLinks = [];
    showArrows();
  }
  function render() {
    const { candidate: v } = options[selected];
    const refreshed = summarize(v.plan);
    const { plan, walk, shapes, depth, prep, before } = v;
    const repeated = plan.order.steps.filter((s,i,all) => all.slice(0,i).some((other) => other.portal.key === s.portal.key)).length;
    const savings = before && (before.walk - walk > 1 || before.stops > plan.order.steps.length)
      ? '<p>При тех же полях: ' + fmtLength(before.walk) + ' → ' + fmtLength(walk) +
        ' по прямой · остановок линковки: ' + before.stops + ' → ' + plan.order.steps.length + '.</p>' : '';
    const captures = prep.length ? '<details open><summary>До линковки: захватить ' + prep.length + '</summary><ol>' +
      prep.map((p,i) => '<li><button type="button" class="draw-area-portal" data-prep="' + i + '">' + esc(p.name || 'Портал') +
        '</button></li>').join('') + '</ol><p>Снести и развернуть свои резонаторы. Расчёт предполагает, что эти захваты завершены до первого линка.</p></details>' : '';
    const { needs, missing } = refreshed;
    const support = mode === 'star' ? scenario?.starts.find(p => String(p.id) === rememberedAnchor) : null;
    const supportKeys = support ? plan.links.filter(link => String(link.to.id) === rememberedAnchor).length : 0;
    drawn = shapes;
    paintStart();
    const stockText = (k) => keys.ready || k.free || k.inCaps ? k.free + ' свободно, ' + k.inCaps + ' в капсулах' : 'остаток неизвестен';
    const flags = [
      plan.overLimit ? 'часть порталов превышает лимит исходящих' : '',
      plan.short ? 'не хватает текущей дальности' : '',
      plan.portals.some((p) => !p.level) ? 'проверьте захват порталов и наличие восьми резонаторов' : '',
    ].filter(Boolean);
    results.innerHTML = '<p>План по снимку карты, не гарантия игры. Исходящие из-под поля не планируются. Проверьте фракцию, резонаторы, моды и ключи перед выходом.</p><div class="draw-area-actions">' + options.map(({ title, candidate }, i) => {
        const { plan, depth } = candidate, { missing } = summarize(plan);
        const layer = mode === 'layers' ? ' · слоёв: ' + depth : '';
        const stock = missing == null ? 'ключи: ?' : 'не хватает: ' + missing;
        return '<button class="ui-btn draw-area-choice" type="button" data-index="' + i + '" aria-pressed="' + (i === selected) + '">' +
          '<b>' + title + '</b><span>Порталов: ' + plan.portals.length + layer + ' · полей: ' + plan.fields +
          ' · остановок: ' + plan.order.steps.length + ' · ' + stock + '</span></button>';
      }).join('') + '</div>' +
      '<p><b>' + (mode !== 'layers' ? 'Полей: ' + plan.fields : 'Вложенных слоёв: ' + depth + ' · полей всего: ' + plan.fields) + ' · ' + plan.links.length + ' линков · ' + fmtLength(walk) + ' по прямой</b><br>' +
      'Ключи: нужно ' + plan.keys + (missing == null ? '; остаток по инвентарю неизвестен' : ', есть ' + (plan.keys - missing) + ', не хватает ' + missing) + '.</p>' +
      '<p>Порталы в плане: ' + plan.portals.length + ' / ' + total + '.</p>' +
      (mode === 'fields' ? '<p>Поиск пробует заполнить внутренние пустоты; некоторые могут остаться из-за препятствий, порядка бросков или лимита поиска.</p>' : '') +
      (v.exterior ? '<p>Дополнительные поля у края.</p>' : '') +
      (support ? '<p>Опора: ' + esc(support.name || 'Портал') + ' · ключей опоры нужно: ' + supportKeys + '.</p>' : '') +
      savings + (repeated ? '<p>Повторных визитов при линковке: ' + repeated + '.</p>' : '') + captures +
      (flags.length ? '<p class="draw-area-warn">Перед выходом: ' + flags.join('; ') + '.</p>' : '') +
      '<details><summary>Ключи по порталам</summary><ul>' + needs.map((k) =>
        '<li>' + esc(k.name) + ': нужно ' + k.need + ', ' + stockText(k) +
        (keys.ready ? ', добыть ' + Math.max(0, k.need - k.free) : '') + '</li>').join('') + '</ul></details>' +
      '<details open><summary>Шаги линковки</summary><ol class="draw-area-steps">' + plan.order.steps.map((s, i) =>
        '<li><button type="button" class="draw-area-portal" data-step="' + i + '">' + esc(s.portal.name || 'Портал') + '</button>' +
        (s.repeat ? (s.detour ? ' · раньше накроешь «' + esc(s.detour) + '»' : ' · повторный визит') : '') +
        (s.dist ? ' · ' + fmtLength(s.dist) : '') + '<ul>' +
        s.links.map((e,j) => '<li>→ <button type="button" class="draw-area-portal" data-step="' + i +
          '" data-link="' + j + '">' + esc(e.to.name || 'Портал') + '</button> · ' + fmtLength(e.len) + '</li>').join('') +
        '</ul></li>').join('') + '</ol></details>' +
      '<button class="ui-btn primary draw-area-open" type="button" data-do="apply"' + (checking ? ' disabled>' : '>') +
      (replacement ? 'Сохранить новый план и продолжить' : 'Сохранить и открыть план') + '</button>';
    paint();
  }
  const contour = () => normalizeArea({
    ring, mode, capture: capture.value === 'capture', start: startChoice.value || rememberedStart, anchor: rememberedAnchor,
  });
  const persistDraft = () => saveAreaDraft(contour(), { fromSavedPlan });

  function snapshotError({ status, wait }) {
    if (status === 'incomplete') return 'Сервер не отдал полный снимок. Обведите меньший участок и пересчитайте.';
    if (status === 'rate') return `Лимит запросов. Повтори через ${Math.ceil(wait / 1000)} с.`;
    if (status === 'cancelled') return '';
    return 'Не удалось получить свежий снимок карты. Повтори расчёт.';
  }

  async function calculate(nextMode, { refresh = false, network = true } = {}) {
    const previous = network ? null : snapshots.latest(ring, raw);
    clearResult();
    if (mode !== nextMode) {
      mode = nextMode;
      persistDraft();
    }
    const invalid = validateAreaRing(ring);
    if (invalid) { paint(); showMessage(ERRORS[invalid]); return; }
    let data = network ? (refresh ? null : snapshots.peek(ring)) : previous;
    if (!data) {
      if (!network) { paint(); showMessage('Нужны свежие данные. Нажмите «Пересчитать».'); return; }
      const current = revision;
      const controller = pending = new AbortController();
      loading = true;
      showMessage();
      paint();
      const response = await snapshots.load(ring, { refresh, signal: controller.signal });
      if (current !== revision || box.hidden || pending !== controller) return;
      pending = null;
      loading = false;
      if (response.status !== 'ready') { showMessage(snapshotError(response)); return; }
      data = response.data;
    }
    raw = data;
    faction = me.agent?.faction;
    scenario = areaScenario(ring, data, faction, capture.value === 'capture');
    refreshStarts(scenario.starts);
    const stock = new Map(data.portals.map((p)=>[p.id,STOCK(p.id)]));
    const { portals, links, fields } = scenario.data;
    const support = mode === 'star' ? portals.find(p => anchorChoice.value && String(p.id) === anchorChoice.value) : null;
    if (mode === 'star' && !support) {
      paint();
      showMessage(anchorChoice.options.length > 1 ? 'Выберите портал-опору внутри области.' : 'В области нет подходящих порталов для опоры.');
      return;
    }
    const job = new Worker(new URL('./area-worker.js', import.meta.url), { type:'module' });
    worker = job;
    showMessage();
    paint();
    job.onmessage = ({ data: result }) => {
      if (worker !== job) return;
      job.terminate();
      worker = null;
      if (!result) { showMessage('Не удалось рассчитать план.'); return; }
      latest = result;
      finish(result,scenario.data);
      updateDeep();
      if (canRefine()) searchDeep(true);
    };
    job.onerror = () => {
      if (worker !== job) return;
      job.terminate();
      worker = null;
      showMessage('Не удалось запустить расчёт плана.');
    };
    request = { ring:ring.map(point), data:{portals,links,fields}, stock, mode, ...(support && { anchor:point(support) }), rules:{...GAME,faction} };
    job.postMessage(request);
  }
  function finish(result,data,refining = null) {
    if (result.error) { paint(); showMessage(ERRORS[result.error] || 'Не удалось рассчитать план.'); return; }
    if (!refining) persistDraft();
    total = scenario.starts.length;
    const allowed = areaRestrictions(data, GAME.outLinks);
    const seen = new Set();
    // Несколько бросков подряд из одного портала образуют одну остановку.
    // В каждой стороне сохраняем и номер остановки, и общий порядок броска.
    function draft(fields, depth) {
      const sources = new Map(), stops = new Map();
      for (const f of fields) f.sides.forEach(({step,dir}, i) => {
        if (step == null) return;
        const p = f.points[dir === 1 ? i : (i + 1) % 3];
        sources.set(step, p);
      });
      let last = null, stop = 0;
      for (const [seq,p] of [...sources].sort(([a],[b]) => a - b)) {
        if (p !== last) { last = p; stop++; }
        stops.set(seq,stop);
      }
      return { depth, shapes: fields.map((f) => ({
        type: 'polygon', color: getColor(), latLngs: f.points.map(point),
        nitc: { dir: f.sides.map((s) => s.dir), step: f.sides.map((s) => stops.get(s.step) ?? null),
          seq: f.sides.map((s) => s.step), ...(f.sides.some((s)=>s.live) && { live:f.sides.map((s)=>s.live || null) }) },
      })) };
    }
    const drafts = mode !== 'layers' ? [
      ...result.candidates.map((fields)=>draft(fields,0)),
      ...(mode === 'fields' && result.exterior?.length ? [{ ...draft(result.exterior,0), exterior:true }] : []),
    ] : [
      ...result.extras.map(({fields,depth})=>draft(fields,depth)),
      ...result.candidates.flatMap((c) => [
        ...(!refining ? [shapesFor(c,getColor())] : []),
        shapesFor(c,getColor(),true), shapesFor(c,getColor(),true,true),
      ].map((shapes)=>({shapes,depth:c.chain.length}))),
    ];
    const possible = [];
    function check({ shapes,depth,exterior }) {
      const v = analyze(shapes,data,allowed);
      if (!v) return;
      const sig = v.plan.order.steps.flatMap((s) => s.links.map((e) => e.from.key + '>' + e.to.key)).join('|');
      if (seen.has(sig)) return;
      seen.add(sig);
      possible.push({ ...v,depth,exterior });
    }
    if (!refining) {
      drafts.forEach(check);
      return rank();
    }
    return checkRefinement();
    async function checkRefinement() {
      for (const draft of drafts) {
        await new Promise((resolve) => setTimeout(resolve,0));
        if (!refining()) return false;
        check(draft);
      }
      return refining() && rank();
    }
    function rank() {
      const start = selectedStart();
      for (const v of possible) {
        v.prep = captureOrder(scenario.targets,start,v.plan.order.steps[0]?.portal,far);
        if (start || v.prep.length) {
          const points = [start, ...v.prep, v.plan.order.steps[0]?.portal].filter(Boolean);
          v.walk += points.slice(1).reduce((n,p,i) => n + far(points[i],p), 0);
        }
      }
      const violations = (v) => v.plan.overLimit + v.plan.short;
      const modes = [
        [mode === 'star' ? 'Звезда' : mode === 'fields' ? 'Больше полей' : 'Больше слоёв', (a,b) => b.depth - a.depth || b.plan.fields - a.plan.fields || (a.missing ?? 0) - (b.missing ?? 0) || a.walk - b.walk],
        ['Больше порталов', (a,b) => b.plan.portals.length - a.plan.portals.length || b.plan.fields - a.plan.fields || b.depth - a.depth || a.walk - b.walk],
        ...(keys.ready ? [['Меньше добора', (a,b) => a.missing - b.missing || b.plan.fields - a.plan.fields || a.walk - b.walk]] : []),
      ];
      const nextOptions = [];
      let improved = false;
      const visibleModes = mode !== 'layers' ? modes.slice(0,1) : refining ? modes.slice(0,2) : modes;
      for (const [title, compare] of visibleModes) {
        const byQuality = (a,b) => violations(a) - violations(b) || compare(a,b);
        const best = possible.filter((v) => !v.exterior).sort(byQuality)[0];
        if (!best) continue;
        if (refining) {
          if (options.some(({ candidate }) => byQuality(best, candidate) >= 0)) continue;
          improved = true;
        }
        if (!nextOptions.some((o) => o.candidate === best)) nextOptions.push({ title, candidate: best });
      }
      const exterior = possible.find(v => v.exterior);
      if (refining && exterior && !violations(exterior) &&
          [...options, ...nextOptions].every(({candidate}) => candidate.plan.fields < exterior.plan.fields)) {
        nextOptions.push({title:'Глубокий поиск: еще больше полей',candidate:exterior});
        improved = true;
      }
      if (refining && !improved) return false;
      if (refining && mode === 'fields' && nextOptions.length) {
        const deepOption = nextOptions.find(o => o.candidate.exterior) ?? nextOptions[0];
        const title = deepOption.candidate.exterior ? 'Глубокий поиск: еще больше полей' : 'Глубокий поиск: больше полей';
        nextOptions.splice(0, nextOptions.length, { ...deepOption, title });
      }
      if (refining && options.length) {
        for (const { title, candidate } of nextOptions) options.push({ title: mode === 'fields' || candidate.exterior ? title : 'Глубокий поиск: ' + title.toLowerCase(), candidate });
      } else {
        options = nextOptions;
        selected = 0;
      }
      if (options.length && !refining) {
        const base = options[0].candidate;
        const shorter = shorterOrder(base.plan,data,start,base.prep);
        if (shorter && (shorter.before.walk - shorter.walk > 1 || (mode !== 'fields' && shorter.before.stops > shorter.steps.length))) {
          const steps = shorter.steps.map((s,i,all) => ({...s,n:i+1,dist:i ? far(all[i-1].portal,s.portal) : 0}));
          options.push({title:'Короче обход',candidate:{...base,
            walk:shorter.walk,before:shorter.before,originalPlan:base.plan,plan:{...base.plan,order:{...base.plan.order,steps}}}});
        }
      }
      if (!options.length) {
        paint();
        if (mode === 'star' && result.budgetReached) {
          showMessage('Истекло время расчёта. Обведите меньший участок вокруг опоры.');
          return;
        }
        showMessage('Порталов: ' + total + (mode !== 'layers' ? '. Не получилось построить поле с допустимым порядком бросков.' : '. Не нашёлся план хотя бы на два слоя без пересечений.'));
        return;
      }
      showMessage('В области: ' + total + '. В поиске: ' + result.used + ' из ' + result.total + ' подходящих.' +
        (mode === 'star' && result.budgetReached ? ' Достигнут предел времени поиска.' : '') +
        ' Расстояние по прямой. Пересечения проверены по текущему снимку.');
      render();
      return improved;
    }
  }
  capture.addEventListener('change', () => {
    persistDraft();
    if (mode === 'star') calculate(mode, { network: !raw });
    else if (latest || worker || loading || checking) calculate(mode, { network: false });
  });
  anchorChoice.addEventListener('change', () => {
    rememberedAnchor = anchorChoice.value;
    persistDraft();
    calculate('star', { network: !raw });
  });
  startChoice.addEventListener('change', () => {
    rememberedStart = startChoice.value;
    persistDraft();
    deepDone = false;
    stopDeep();
    if (!latest || !scenario) {
      paintStart();
      return;
    }
    if (checking || !resultCurrent()) { calculate(mode, { network: false }); return; }
    options = [];
    highlight.clearLayers();
    focusedLinks = [];
    showArrows();
    finish(latest,scenario.data);
  });
  box.addEventListener('click', (e) => {
    e.stopPropagation(); // A rerender can detach the clicked card before the map handles the event.
    const btn = e.target.closest('button');
    if (!btn) return;
    if (btn.dataset.do === 'toggle') { setCollapsed(!content.hidden); return; }
    if ((loading || checking) && ['layers', 'fields', 'star', 'recalculate', 'apply'].includes(btn.dataset.do)) return;
    if (btn.dataset.prep != null) {
      const target = options[selected]?.candidate.prep[Number(btn.dataset.prep)];
      if (!target) return;
      highlight.clearLayers();
      focusedLinks = [];
      showArrows();
      highlight.addLayer(L.circleMarker([target.lat,target.lng], { ...ov, color:'#ffc16e', radius:8, interactive:false }));
      if (!map.getBounds().contains([target.lat,target.lng])) map.panTo([target.lat,target.lng]);
    }
    else if (btn.dataset.step != null) {
      const step = options[selected]?.candidate.plan.order.steps[Number(btn.dataset.step)];
      if (!step) return;
      const link = btn.dataset.link == null ? null : step.links[Number(btn.dataset.link)];
      const target = link?.to || step.portal;
      highlight.clearLayers();
      focusedLinks = link ? [link] : step.links;
      for (const edge of focusedLinks) {
        const path = geodesicPath([[edge.from.lat, edge.from.lng],[edge.to.lat, edge.to.lng]]);
        highlight.addLayer(L.polyline(path, { ...ov, color: '#ffc16e', weight: 4, interactive: false }));
        highlight.addLayer(L.circleMarker([edge.to.lat, edge.to.lng], { ...ov, color: '#ffc16e', radius: 6, interactive: false }));
      }
      highlight.addLayer(L.circleMarker([step.portal.lat,step.portal.lng], { ...ov, color: '#fff', radius: 8, interactive: false }));
      showArrows();
      if (!map.getBounds().contains([target.lat,target.lng])) map.panTo([target.lat,target.lng]);
      results.querySelector('.draw-area-portal.on')?.classList.remove('on');
      btn.classList.add('on');
    }
    else if (btn.dataset.index != null) { highlight.clearLayers(); focusedLinks = []; showArrows(); selected = Number(btn.dataset.index); render(); }
    else if (['layers','fields','star'].includes(btn.dataset.do)) calculate(btn.dataset.do);
    else if (btn.dataset.do === 'recalculate') calculate(mode, { refresh: true });
    else if (btn.dataset.do === 'deep') searchDeep();
    else if (btn.dataset.do === 'reset') {
      clearAreaDraft({ fromSavedPlan });
      ring = []; vertex = -1; rememberedAnchor = anchorChoice.value = ''; rememberedStart = startChoice.value = '';
      changed(); paintHandles();
    }
    else if (btn.dataset.do === 'close') close();
    else if (btn.dataset.do === 'undo') removeVertex(ring.length - 1);
    else if (btn.dataset.do === 'delete-vertex') removeVertex(vertex);
    else if (btn.dataset.do === 'apply' && options[selected]) savePlan();
  });

  async function savePlan() {
    if (checking) return;
    const choice = options[selected];
    const stamp = revision;
    let current = snapshots.peek(ring);
    if (!current) {
      const controller = pending = new AbortController();
      checking = true;
      results.querySelector('[data-do="apply"]').disabled = true;
      showMessage('Проверяю свежие данные карты…');
      const response = await snapshots.load(ring, { signal: controller.signal });
      if (stamp !== revision || box.hidden || pending !== controller) return;
      pending = null;
      checking = false;
      if (choice !== options[selected] || response.status !== 'ready') {
        results.querySelector('[data-do="apply"]').disabled = false;
        showMessage(snapshotError(response) || 'План изменился. Проверьте выбранный вариант и сохраните снова.');
        return;
      }
      current = response.data;
    }
    const { shapes: draft, plan, prep, originalPlan = plan } = choice.candidate;
    const shapes = pinAreaPlan(draft, plan.order.steps, prep);
    // Снимок мог смениться после предпросмотра; сохранять можно только тот же набор
    // полей с теми же целями захвата и порталами, если порядок всё ещё допустим.
    const fresh = current === raw ? scenario : areaScenario(ring,current,faction,capture.value === 'capture');
    const sameTargets = fresh.targets.length === prep.length && prep.every((p) =>
      fresh.targets.some((q) => p.id === q.id && p.lat === q.lat && p.lng === q.lng));
    const checked = areaCovered(ring,current) && sameTargets && analyze(shapes,fresh.data,areaRestrictions(fresh.data,GAME.outLinks));
    if (me.agent?.faction !== faction || !checked || !sameAreaFields(originalPlan,checked.plan)
      || !plan.portals.every((p) => current.portals.some((q) => p.id === q.id && p.lat === q.lat && p.lng === q.lng))) {
      clearResult(); paint(); showMessage('Карта изменилась. Пересчитайте план перед сохранением.'); return;
    }
    persistDraft();
    const area = contour();
    const support = area?.anchor && current.portals.find((p) => String(p.id) === area.anchor);
    apply(shapes, support?.name || '', area, replacement, current);
  }
  bus.on('mapData', () => {
    if (box.hidden || loading || worker || latest) return;
    refreshStarts(mode === 'star' ? scenario?.starts : undefined);
  });
  bus.on('keysChanged', () => { if (!box.hidden && options.length) render(); });
  return {
    show({ area = loadAreaDraft(), fromRoute = false, savedPlan = false, recalculate = false } = {}) {
      box.hidden = false;
      place();
      replacement = fromRoute;
      fromSavedPlan = savedPlan;
      ring = area?.ring.map(point) || [];
      mode = area?.mode || 'layers';
      rememberedStart = area?.start || '';
      rememberedAnchor = area?.anchor || '';
      capture.value = area?.capture ? 'capture' : 'keep';
      preview.addTo(map); highlight.addTo(map); arrows.addTo(map); handles.addTo(map); startMarker.addTo(map); anchorMarker.addTo(map);
      const fitted = shouldFitArea(ring, map.getBounds(), { recalculate });
      if (fitted) {
        map.fitBounds(L.latLngBounds(ring), { padding: [40,40], maxZoom: 17, animate: false });
      }
      refreshStarts(); paint(); paintHandles();
      showMessage(ring.length ? 'Контур восстановлен. Можно изменить его или пересчитать план.' : '');
      if (recalculate && ring.length >= 3) calculate(mode);
      return fitted;
    },
    hide() {
      box.hidden = true;
      place();
      startMarker.clearLayers(); startMarker.remove(); anchorMarker.clearLayers(); anchorMarker.remove();
      ring = []; vertex = -1; replacement = fromSavedPlan = false;
      rememberedStart = startChoice.value = ''; rememberedAnchor = anchorChoice.value = ''; capture.value = 'keep';
      handles.clearLayers(); handles.remove(); clearResult();
      preview.clearLayers(); preview.remove(); highlight.remove(); arrows.remove();
      setCollapsed(false);
    },
    tap(p) {
      if (ring.length >= 40) { showMessage('Максимум 40 вершин. Уберите последнюю точку или рассчитайте план.'); return; }
      ring.push(point(p)); vertex = -1; changed(); paintHandles();
    },
  };
}
