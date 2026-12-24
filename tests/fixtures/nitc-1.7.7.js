// NITC 1.7.7 as released, for checking the plans of today against it. The plans
// module is the released file itself (plans-1.7.7.txt), run with the page's parts
// stubbed; the import and what it needs are copied below. Nothing here comes from
// src/: a test must not check the current code against itself.
import { readFileSync } from 'node:fs';

const validPoint = (p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lng);

function normalizeArea(value) {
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

function cleanNitc(it) {
  const n = it.type === 'polygon' ? it.latLngs.length : it.latLngs.length - 1;
  const out = {};
  const take = (k, ok) => {
    const a = it.nitc?.[k];
    if (Array.isArray(a) && a.length === n && a.every((x) => x == null || ok(x)) && a.some((x) => x != null)) out[k] = a.map((x) => x ?? null);
  };
  take('dir', (x) => x === 0 || x === 1);
  take('step', (x) => Number.isInteger(x) && x > 0);
  take('seq', (x) => Number.isInteger(x) && x > 0);
  take('live', (x) => x === true);
  if (Array.isArray(it.nitc?.capture) && it.nitc.capture.length <= 3000) {
    const capture = it.nitc.capture.filter((p) => validPoint(p) && typeof p.id === 'string' && p.id &&
      typeof p.name === 'string').map(({ id, name, lat, lng }) => ({ id, name, lat, lng }));
    if (capture.length) out.capture = capture;
  }
  return Object.keys(out).length ? out : undefined;
}

// importJson() of draw-tools.js: the text → what it hands to plans.adopt()
export function importJson(got, color = '#a24ac3') {
  const raw = got.text;
  let arr;
  try { arr = JSON.parse(raw); } catch { return { alert: 'Некорректный JSON' }; }
  if (!Array.isArray(arr)) return { alert: 'Ожидается массив' };
  const shapes = [];
  for (const it of arr) {
    if (!it || (it.type !== 'polyline' && it.type !== 'polygon') || !Array.isArray(it.latLngs)) continue;
    if (it.latLngs.length < (it.type === 'polyline' ? 2 : 3)) continue;
    if (!it.latLngs.every((c) => c && typeof c.lat === 'number' && typeof c.lng === 'number')) continue;
    const sh = { type: it.type, latLngs: it.latLngs.map((c) => ({ lat: c.lat, lng: c.lng })), color: it.color || color };
    const nitc = cleanNitc(it); // link directions pinned in the link plan
    if (nitc) sh.nitc = nitc;
    shapes.push(sh);
  }
  if (!shapes.length) return { alert: 'Не найдено ни одной корректной фигуры polyline/polygon' };
  const sent = typeof arr[0]?.nitc?.plan === 'string' ? arr[0].nitc.plan : got.file;
  return { shapes, name: String(sent || '').trim().slice(0, 80) };
}

const source = readFileSync(new URL('./plans-1.7.7.txt', import.meta.url), 'utf8')
  .replace(/^import .*$/gm, '').replace(/^export /gm, '');
const run = new Function('localStorage', 'bus', 'normalizeArea', 'createListModal', 'esc', 'PENCIL', 'TRASH', 'Date', 'Math',
  source + '\nreturn { plans, mountPlans, select, create, adopt, remove, rename };');

// One tab with the old version: its plans module, and a drawing that works on
// the very array 'drawLoad' gives it, as the draw tools do.
export function openOldTab({ storage, clock, random, map }) {
  const handlers = {};
  const bus = {
    on: (ev, fn) => { (handlers[ev] ||= []).push(fn); },
    emit: (ev, data) => { for (const fn of handlers[ev] || []) fn(data); },
  };
  class FakeDate extends Date {
    constructor(...args) { if (args.length) super(...args); else super(clock()); }
    static now() { return clock(); }
  }
  const FakeMath = Object.create(Math, { random: { value: random } });
  const modal = { list: { addEventListener() {} }, open() {}, close() {}, isOpen: false };
  const { plans, mountPlans, ...rest } = run(storage, bus, normalizeArea, () => modal, String, '', '', FakeDate, FakeMath);
  mountPlans({ map });
  const tab = {
    ...rest, plans, model: [],
    draw(change) { change(tab.model); bus.emit('drawChanged', tab.model); },
    clear() { tab.model = []; bus.emit('drawChanged', tab.model); },
  };
  bus.on('drawLoad', (shapes) => { tab.model = shapes; });
  tab.model = plans.openLast();
  return tab;
}
