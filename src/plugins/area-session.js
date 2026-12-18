// Хранение черновика области в браузере и кнопки работы с ним. В localStorage
// остаются только вершины и параметры поиска; полноту карты проверяем по bbox и LOD.
const KEY = 'nitc.area.draft';

export function normalizeArea(value) {
  const ring = value?.ring;
  if (!Array.isArray(ring) || ring.length < 3 || ring.length > 40 || !ring.every((p) =>
    Number.isFinite(p?.lat) && Math.abs(p.lat) < 80 && Number.isFinite(p?.lng) && Math.abs(p.lng) <= 180)) return null;
  if (new Set(ring.map((p) => p.lat + ',' + p.lng)).size < 3) return null;
  return {
    ring: ring.map(({ lat, lng }) => ({ lat, lng })),
    mode: ['fields', 'star'].includes(value.mode) ? value.mode : 'layers',
    ...(value.mode === 'star' && typeof value.anchor === 'string' && value.anchor && { anchor: value.anchor }),
    capture: value.capture === true,
    start: typeof value.start === 'string' ? value.start : '',
  };
}

export function loadAreaDraft() {
  try { return normalizeArea(JSON.parse(localStorage.getItem(KEY))); } catch { return null; }
}

export function clearAreaDraft({ fromSavedPlan = false } = {}) {
  if (fromSavedPlan) return false;
  try { localStorage.removeItem(KEY); return true; } catch { return false; }
}

export function saveAreaDraft(value, { fromSavedPlan = false } = {}) {
  if (fromSavedPlan) return false;
  const area = normalizeArea(value);
  if (!area) return false;
  try { localStorage.setItem(KEY, JSON.stringify(area)); return true; } catch { return false; }
}

export function shouldFitArea(ring, bounds, { recalculate = false } = {}) {
  return !recalculate && ring.some((p) => !bounds.contains(p));
}

export function areaButtons(area, draft) {
  const button = (action, label) => '<button type="button" class="ui-btn' + (action === 'recalculate' ? ' primary' : '') +
    ' lr-area-' + action + '" data-area-action="' + action + '">' + label + '</button>';
  return area
    ? button('fit','Вся область') + button('edit','Изменить область') + button('recalculate','Пересчитать область')
    : button('create','Задать область') + (draft ? button('restore','Последний контур') : '');
}

// Не считаем область загруженной, если API проредил или обрезал данные:
// иначе при расчёте можно пропустить мешающий линк или покрывающее поле.
export function areaCoverageIssue(ring, data) {
  const b = data?.bbox;
  if (!b) return 'unloaded';
  if (!ring.every((p) => p.lat >= b.s && p.lat <= b.n && p.lng >= b.w && p.lng <= b.e)) return 'bounds';
  if (data.portalsOmitted || data.lod?.has_portals === false || data.lod?.min_link_length_m) return 'detail';
  if (data.truncated?.portals || data.truncated?.links || data.truncated?.fields) return 'truncated';
  return null;
}

export function areaCanRefine(result) {
  return !!result && !result.error && (result.used < result.total || result.linkSearchLimited === true);
}

export function areaCovered(ring, data) {
  return areaCoverageIssue(ring, data) === null;
}
