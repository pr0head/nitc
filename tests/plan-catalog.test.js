// The catalog itself (plan-catalog.js) over a stub page: names stay text, another tab is heard, a page with
// an unsaved plan is not left unasked, and what is said when the storage is damaged or full
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { createStorage } from './fixtures/storage.js';

register('data:text/javascript,' + encodeURIComponent('export const load = (url, ctx, next) => (url.endsWith(".css") ? { format: "module", source: "", shortCircuit: true } : next(url, ctx));'));
const listeners = () => { const on = new Map(); return { addEventListener(type, fn) { on.set(type, (on.get(type) ?? new Set()).add(fn)); }, removeEventListener(type, fn) { on.get(type)?.delete(fn); }, tell(type, e = {}) { for (const fn of [...(on.get(type) ?? [])]) fn(e); }, hears: (type) => (on.get(type)?.size ?? 0) > 0 }; };
const made = [];
const el = () => {
  const found = new Map(), kids = [], classes = new Set(), it = { ...listeners(), style: {}, dataset: {}, hidden: false, textContent: '', innerHTML: '', value: '', kids,
    classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), toggle() {}, contains: (c) => classes.has(c) }, append: (...k) => kids.push(...k), before: (x) => kids.push(x), after() {}, remove() {}, setAttribute() {}, focus() {}, select() {}, contains: () => false,
    get firstChild() { return it.querySelector('first'); }, get lastChild() { return it.querySelector('last'); }, children: [], querySelector(s) { if (!found.has(s)) found.set(s, el()); return found.get(s); }, querySelectorAll: () => [] };
  made.push(it);
  return it;
};
const page = listeners(), doc = { ...listeners(), body: el(), documentElement: el(), createElement: el, querySelector: () => null, querySelectorAll: () => [], hidden: false };
const disk = createStorage(), tab = disk.openTab();
Object.assign(globalThis, { window: globalThis, addEventListener: page.addEventListener, removeEventListener: page.removeEventListener, document: doc, localStorage: tab.storage, sessionStorage: createStorage().openTab().storage,
  matchMedia: () => ({ matches: false, addEventListener() {} }), history: { state: null, pushState() {}, replaceState() {}, back() {} }, location: new URL('https://x.test/nitc/') });

const line = (n) => ({ type: 'polyline', color: '#a24ac3', latLngs: [{ lat: 55 + n / 100, lng: 37 }, { lat: 55 + n / 100, lng: 37.01 }] });
const plan = (id, more) => ({ v: 2, id, type: 'own', name: id, auto: false, note: '', created: 1, updated: 1, view: null, shapes: [line(1)], area: null, past: [], ...more });
const put = (p) => disk.data.set('nitc.plan.' + p.id, JSON.stringify(p));
const BAD = '<img src=x onerror=alert(1)>', old = { id: 'pold0000001', name: 'Старый', created: 1, updated: 1, view: null, shapes: [line(5)] };
put(plan('pbadname001', { name: BAD, note: BAD })); put(plan('phurt000001', { shapes: [null, {}, line(1)] }));
disk.data.set('nitc.plans.open', 'pbadname001');

const { bus } = await import('../src/state/bus.js');
const { plans } = await import('../src/plugins/plans.js');
const { planNames } = await import('../src/state/plan-names.js');
const { mountPlans, openPlans } = await import('../src/plugins/plan-catalog.js');
mountPlans({ map: { getCenter: () => ({ lat: 1, lng: 1 }), getZoom: () => 15, once() {}, setView() {} } });
openPlans();
const list = doc.body.kids[0].querySelector('.lm-list'), html = () => list.innerHTML, rows = () => html().split('<div class="lm-item').slice(1);
const room = list.kids[0], said = () => (room.hidden ? null : [room.firstChild.textContent, !room.lastChild.hidden]);
// the last window: its text, and a press of its button
const box = () => made.filter((x) => x.classList.contains('dlg-choice')).at(-1);
const words = (x) => [x.textContent, ...x.kids.map(words), ...['.dlg-body', '.ui-title'].map((s) => x.querySelector(s)).filter((k) => k.kids.length || k.textContent).map(words)].join(' ');

test('a name and a note of markup stay text in the catalog', () => {
  assert.equal(rows().length, 2);
  assert.ok(!html().includes('<img'), html());
  assert.match(html(), /<span class="plan-name">&lt;img src=x onerror=alert\(1\)&gt;<\/span>/);
});

test('a plan with a damaged part is in the catalog, and it says so', () => {
  assert.deepEqual(rows().map((r) => r.includes('часть плана повреждена')).sort(), [false, true]);
});

test('what another tab does to the plans is seen at once', () => {
  const p = plan('pother00001', { name: 'Из другой вкладки' });
  put(p); page.tell('storage', { storageArea: {}, key: 'nitc.plan.pother00001' });
  assert.ok(!html().includes('Из другой вкладки'), 'the storage of the tab alone is not it');
  page.tell('storage', { storageArea: localStorage, key: 'nitc.plan.pother00001' });
  assert.match(html(), /Из другой вкладки/);
  disk.data.delete('nitc.plan.pother00001'); page.tell('storage', { storageArea: localStorage, key: 'nitc.plan.pother00001' });
  assert.ok(!html().includes('Из другой вкладки'));
});

test('a page with an unsaved plan is not left unasked, one with all of them saved is', () => {
  const leave = () => { let asked = false; page.tell('beforeunload', { preventDefault() { asked = true; } }); return asked; };
  assert.equal(leave(), false);
  disk.setLimit(disk.size());
  bus.emit('drawChanged', [line(1), line(2), line(3)]);
  assert.equal(plans.unsaved.length, 1);
  assert.equal(leave(), true);
  assert.match(html(), /не сохранён/);
  disk.setLimit(Infinity); plans.retry();
  assert.equal(leave(), false);
});

test('the copy of the old plans: offered to be freed when little room is left, and told of when it can not be read', async () => {
  assert.equal(said(), null);
  disk.data.set('nitc.plans', JSON.stringify({ active: null, plans: [old] })); page.tell('storage', { storageArea: localStorage, key: 'nitc.plans' });
  openPlans(); assert.equal(said(), null, 'there is room enough');
  disk.setLimit(disk.size() + 100_000);
  openPlans(); assert.deepEqual(said(), ['В браузере мало места. Часть его занимает копия планов из прежней версии.', true]);
  const size = disk.size(); openPlans(); assert.equal(disk.size(), size, 'the look for room leaves nothing');
  bus.emit('freeRoom'); // of the message about a track, or the favourites
  assert.match(words(box()), /Сохраните её в файл/);
  disk.setLimit(Infinity); openPlans(); assert.equal(said(), null);
  const broken = '{"active":null,"plans":[{"id"'; disk.data.set('nitc.plans', broken); page.tell('storage', { storageArea: localStorage, key: 'nitc.plans' });
  assert.deepEqual(said(), ['Планы из прежней версии не удалось прочитать. Они остались в браузере без изменений.', false]);
  assert.equal(disk.data.get('nitc.plans'), broken);
});

test('a name is changed in its row: kept by Enter, the tick, a tap elsewhere and the closing of the window, not by Escape', () => {
  const id = 'pnaming0001', name = () => plans.get(id).name, key = (k, more) => ({ key: k, stopPropagation() {}, preventDefault() {}, ...more });
  put(plan(id, { name: 'Было', auto: true })); page.tell('storage', { storageArea: localStorage, key: 'nitc.plan.' + id });
  const begin = (text) => {
    const item = { ...el(), dataset: { id } };
    list.tell('click', { target: { closest: (s) => (s === '.plan-ren' ? {} : s === '.lm-item' ? item : null) } });
    const [field, tick] = item.kids.slice(-2);
    assert.equal(field.value, name());
    field.value = text;
    return { field, tick };
  };
  begin('Не то').field.tell('keydown', key('Escape')); assert.equal(name(), 'Было');
  let { field } = begin('Раз'); const before = html();
  field.tell('keydown', key('Enter', { isComposing: true })); assert.equal(name(), 'Было');
  bus.emit('plansChanged'); assert.equal(html(), before, 'the list is not drawn over the field');
  field.tell('keydown', key('Enter')); assert.deepEqual([name(), plans.get(id).auto, html().includes('>Раз<')], ['Раз', false, true]);
  field.value = 'Позже'; field.tell('blur'); assert.equal(name(), 'Раз');
  begin('Два').tick.tell('click'); assert.equal(name(), 'Два');
  ({ field } = begin('Три')); doc.activeElement = field; field.tell('blur'); assert.equal(name(), 'Два', 'the page itself is put aside');
  doc.activeElement = null; field.tell('blur'); assert.equal(name(), 'Три');
  begin('  ').field.tell('keydown', key('Enter')); assert.equal(name(), 'Три', 'an empty one is no name');
  openPlans(); begin('Четыре'); doc.body.kids[0].querySelector('.lm-close').tell('click'); assert.equal(name(), 'Четыре');
  openPlans();
});

test('a plan deleted takes the names of its portals with it, and those of the others stay', async () => {
  put(plan('pnames00001', { name: 'Лишний' })); put(plan('pnames00002'));
  for (const id of ['pnames00001', 'pnames00002']) { page.tell('storage', { storageArea: localStorage, key: 'nitc.plan.' + id }); planNames.save(id, new Map([['55.0,37.0', { name: 'Кафе' }]])); }
  list.tell('click', { target: { closest: (s) => (s === '.lm-del' ? {} : s === '.lm-item' ? { dataset: { id: 'pnames00001' } } : null) } });
  for (const x of made) x.value ??= 'ok'; // the stub finds a field in any window
  made.findLast((x) => x.textContent === 'Удалить').tell('click');
  await new Promise((ok) => { setImmediate(ok); });
  assert.deepEqual([plans.get('pnames00001'), planNames.get('pnames00001').size, planNames.get('pnames00002').size], [null, 0, 1]);
});
