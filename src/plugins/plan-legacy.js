// The plans of NITC 1.7.7 and earlier, kept together in 'nitc.plans':
//   { active, plans: [{id, name, created, updated, view, shapes, area?}] }
// Here is what one of them becomes in the present store, and which of ours it
// belongs to. Nothing is written: state/plan-store.js and plans.js do that.
//
// That version may be running still (an old tab, a release taken back) and go on
// editing its plans, so the same entry is met again and again. Remembered per
// entry (`seen`): [our plan's id, the entry's stamp, our plan's stamp]. An entry
// that has not changed is skipped; a changed one updates our plan only while ours
// is as the last transfer left it, else it comes in as a plan of its own.
import { cleanArea, cleanShapes, cleanText, dayText, hashOf, NAME_MAX, timeText, typeByLines, validId, validShape, VERSION } from './plan-format.js';
import { normalizeArea } from './area-session.js';

const AUTO_NAME = /^(Черновик|План|Импорт|Звезда|Поля|Накрытие) (\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d)( \(\d+\))?$/;
const TYPE_OF = { star: 'star', fields: 'max', layers: 'nest' };
const COPY = ' (из прежней версии)';

// A plan's or an entry's content as it is stored. What goes in must never
// change: every old plan would then look edited. A route is there only if set.
export const stampOf = ({ name, note, area, shapes, route }) =>
  hashOf(JSON.stringify([name, note || '', area ?? null, shapes, ...(route ? [route] : [])]));

// raw → {records (raw entries worth taking), active, broken, skipped}
// broken: not a store we can read; skipped: entries or shapes left out as invalid
export function readOld(raw) {
  if (raw == null) return { records: [], active: null, broken: false, skipped: 0 };
  let s = null;
  try { s = JSON.parse(raw); } catch { /* broken */ }
  if (!Array.isArray(s?.plans)) return { records: [], active: null, broken: true, skipped: 0 };
  let skipped = 0;
  const records = s.plans.filter((p) => {
    if (Array.isArray(p?.shapes) && p.id && !p.shapes.length) return false; // emptied: that version drops it too
    const ok = typeof p?.id === 'string' && p.id !== '' && Array.isArray(p.shapes) && p.shapes.some(validShape);
    if (!ok || !p.shapes.every(validShape)) skipped++;
    return ok;
  });
  return { records, active: typeof s.active === 'string' ? s.active : null, broken: false, skipped };
}

// «Звезда 2026-12-14 10:33» → «14 дек., 10:33»: the type stands before the name now
function nameOf(name, now) {
  const m = AUTO_NAME.exec(name);
  if (!m) return { name, auto: false };
  const ts = new Date(+m[2], m[3] - 1, +m[4], +m[5], +m[6]).getTime();
  return { name: `${m[1] === 'Импорт' ? 'Импорт ' : ''}${dayText(ts, now)}, ${timeText(ts)}${m[7] || ''}`, auto: true };
}

// strict: the entry comes from a file, not from this browser
export function convertOld(record, { now = Date.now(), strict = false } = {}) {
  const area = strict ? cleanArea(record.area) : normalizeArea(record.area);
  const time = (t, or) => (Number.isFinite(t) && t > 0 ? (strict ? Math.min(t, now) : t) : or);
  const updated = time(record.updated, now), v = record.view;
  const name = typeof record.name === 'string' ? record.name : '';
  const shapes = strict ? cleanShapes(record.shapes).filter(Boolean) : record.shapes.filter(validShape);
  return {
    v: VERSION, id: record.id, type: area ? TYPE_OF[area.mode] : typeByLines(shapes),
    ...nameOf((strict ? cleanText(name, NAME_MAX) : name) || dayText(updated, now), now),
    note: '', created: time(record.created, updated), updated,
    view: Number.isFinite(v?.lat) && Number.isFinite(v?.lng) && Number.isFinite(v?.zoom) &&
      (!strict || (Math.abs(v.lat) <= 90 && Math.abs(v.lng) <= 360)) ? { lat: v.lat, lng: v.lng, zoom: v.zoom } : null,
    shapes, area, past: [],
  };
}

const linesOf = (plan) => JSON.stringify([cleanShapes(plan.shapes), normalizeArea(plan.area)]);
// but for the type: no edit changes it, and without an area it is only told by the lines
const sameWhole = (a, b) => a.auto === b.auto && stampOf(a) === stampOf(b);

// What to do about one entry. entry: what `seen` has for it; at(id): our plan
// there, null when the id is free, false when it holds something we can't read.
// → null (nothing new) or {plan?, entry, copy}: the plan to write, what to
// remember, and whether the plan is a new one beside the entry's own.
export function stepOld(record, entry, at, { now = Date.now(), strict = false } = {}) {
  const stamp = stampOf(record);
  if (entry?.[1] === stamp) return null;
  const old = convertOld(record, { now, strict });
  const home = entry ? entry[0] : record.id;
  const ours = at(home);
  if (entry && ours && stampOf(ours) === entry[2]) {
    const plan = { ...ours, shapes: old.shapes, area: old.area, updated: old.updated,
      ...(home === record.id && { name: old.name, auto: old.auto }) };
    return { plan, entry: [home, stamp, stampOf(plan)], copy: false };
  }
  for (let n = -1; ; n++) {
    const id = n < 0 ? home : 'p' + hashOf(`${record.id}|${stamp}|${n}`).padStart(11, '0');
    if (!validId(id)) continue;
    const copy = id !== record.id;
    const there = at(id);
    const plan = { ...old, id, name: copy ? old.name + COPY : old.name };
    if (there === null) return { plan, entry: [id, stamp, stampOf(plan)], copy };
    if (!there || linesOf(there) !== linesOf(old)) continue;
    // the same lines are here already: ours stays as it is. Ours known to be
    // untouched may follow the entry later; a changed one never
    const known = id === home && entry ? entry[2] : sameWhole(there, plan) ? stampOf(there) : '';
    return { entry: [id, stamp, known], copy: false };
  }
}
