// The way into the planning (planning-door.js): its file comes late, or not at all, and nothing told meanwhile is lost
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

const box = { open: [] }; // the windows on screen
globalThis.boxes = box;
const dialog = `export const choiceBox = (what) => new Promise((resolve) => {
  const it = { ...what, done(v) { globalThis.boxes.open = globalThis.boxes.open.filter((x) => x !== it); resolve(v); } };
  globalThis.boxes.open.push(it); what.build?.({}, it.done);
});
export const confirmBox = (text, ok) => choiceBox({ title: text, buttons: [{ label: ok }] });`;
register('data:text/javascript,' + encodeURIComponent(`export const load = (url, ctx, next) => (url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : url.endsWith('/dialog.js') ? { format: 'module', source: ${JSON.stringify(dialog)}, shortCircuit: true } : next(url, ctx));`));
const heard = new Map();
const disk = new Map([['nitc.token', 'ngi_test']]), memory = new Map(), storage = (m) => ({ full: false, getItem: (k) => m.get(k) ?? null, setItem(k, v) { if (this.full) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' }); m.set(k, String(v)); }, removeItem: (k) => m.delete(k) });
Object.assign(globalThis, { addEventListener(type, fn) { heard.set(type, fn); }, localStorage: storage(disk), sessionStorage: storage(memory), history: { state: null, pushState() {}, replaceState() {}, back() {} }, location: new URL('https://x.test/nitc/'),
  document: { createComment: (text) => ({ text }), createElement: () => ({ setAttribute() {}, set textContent(t) { this.text = t; } }) } });
const { bus } = await import('../src/state/bus.js');
const { prefs } = await import('../src/state/prefs.js');
const { mountPlanningDoor } = await import('../src/plugins/planning-door.js');
const { fileOf, offerAgain, there, viewBefore } = await import('../src/ui/late-part.js');
const { favorites } = await import('../src/state/favorites.js');
const { setRec } = await import('../src/state/gps-tracks.js');
const { backOpen, backClosed } = await import('../src/ui/back.js');


// the page as a list
function page() {
  const kids = [];
  const put = (it, at = kids.length) => { const was = kids.indexOf(it); if (was >= 0) { kids.splice(was, 1); if (was < at) at--; } kids.splice(at, 0, it); };
  const node = (it) => 'nextSibling' in it ? it : Object.defineProperties(it, { nextSibling: { get: () => kids[kids.indexOf(it) + 1] ?? null }, before: { value: (x) => put(node(x), kids.indexOf(it)) }, remove: { value: () => kids.splice(kids.indexOf(it), 1) } });
  return { append: (it) => put(node(it)), get lastChild() { return kids.at(-1); }, names: () => kids.map((k) => k.text) };
}
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((ok) => { setImmediate(ok); }); };
function rig(t, { answers, shown = false }) { // shown: a plan was left open
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(console, 'error', () => {});
  box.open = [];
  const app = page(), item = {}, log = [], loads = [], wait = [];
  const part = { mountPlanning(to, engine, menu) {
    to.append({ text: 'plate' }); to.append({ text: 'dock' });
    for (const name of ['mapData', 'commEvents', 'agentLoaded']) bus.on(name, (x) => log.push([name, x]));
    menu.add({ isOn: () => shown, onClick: () => log.push('catalog') });
  } };
  app.append({ text: 'map' });
  mountPlanningDoor(app, {}, { add: (it) => Object.assign(item, it) }, { reload: () => log.push('reload'),
    load: () => { loads.push(1); const how = answers[loads.length - 1] ?? 'ok'; return new Promise((ok, no) => { wait.push(() => (how === 'ok' ? ok(part) : how === 'bad' ? ok({ mountPlanning() { throw new Error('bad'); } }) : no(new Error('gone')))); }); } });
  app.append({ text: 'comm' });
  return { app, log, loads, press: item.onClick, label: item.label, lit: () => item.isOn(), async come() { wait.shift()(); await settle(); } };
}

test('it is asked for after the first answer of the map; what is told meanwhile it hears in order, once, and it stands where it always stood', async (t) => {
  const r = rig(t, { answers: ['ok'] }), all = [];
  bus.on('mapData', (x) => all.push(x));
  assert.deepEqual([r.label, r.loads.length], ['Планы', 0]);
  bus.emit('mapData', 1); await settle();
  assert.equal(r.loads.length, 1);
  bus.emit('commEvents', 'a'); bus.emit('mapData', 2); bus.emit('agentLoaded');
  await r.come();
  assert.deepEqual(r.log, [['mapData', 1], ['commEvents', 'a'], ['mapData', 2], ['agentLoaded', undefined]]);
  assert.deepEqual(all, [1, 2], 'those who heard it hear nothing twice');
  bus.emit('mapData', 3); await settle();
  assert.deepEqual(r.log.at(-1), ['mapData', 3]);
  assert.deepEqual(r.app.names(), ['map', 'plate', 'dock', 'planning', 'comm']);
  r.press(); assert.equal(r.log.at(-1), 'catalog');
  assert.deepEqual([r.loads.length, box.open.length], [1, 0]);
});

test('the map does not answer: it comes all the same', async (t) => {
  const r = rig(t, { answers: ['ok'] });
  t.mock.timers.tick(5000); await settle();
  assert.equal(r.loads.length, 1);
});

test('«Планы» pressed before it is there: the wait is told of, then the catalog', async (t) => {
  const r = rig(t, { answers: ['ok'] });
  r.press(); r.press();
  assert.equal(box.open.length, 0);
  t.mock.timers.tick(300);
  assert.deepEqual(box.open.map((x) => x.text), ['Загружаю… На медленной связи это займёт до полминуты.']);
  await r.come();
  assert.deepEqual([box.open.length, r.log], [0, ['catalog']]);
});

test('«Планы» pressed before it is there with a plan left open: the plan comes up and isn\'t put away by that press; the next one does it', async (t) => {
  const r = rig(t, { answers: ['ok'], shown: true });
  assert.equal(r.lit(), false);
  r.press(); await r.come();
  assert.deepEqual([r.lit(), r.log], [true, []]);
  r.press();
  assert.deepEqual(r.log, ['catalog']);
});

test('the wait is left: it comes, and nothing opens', async (t) => {
  const r = rig(t, { answers: ['ok'] });
  r.press(); t.mock.timers.tick(300);
  box.open[0].done('stop'); await settle(); await r.come();
  assert.deepEqual([box.open.length, r.log, r.loads.length], [0, [], 1]);
  r.press();
  assert.deepEqual(r.log, ['catalog']);
});

test('it can not be loaded: said when it is pressed, and at once if a plan was open; the connection back brings it where the browser asks anew', async (t) => {
  const r = rig(t, { answers: ['no', 'no', 'ok'] });
  bus.emit('mapFailed', {}); await settle(); await r.come();
  assert.equal(box.open.length, 0, 'no plan was open: nobody waits');
  r.press(); await r.come();
  assert.deepEqual(box.open.map((x) => [x.title, x.buttons.map((b) => b.label)]), [['Планы не загрузились', ['Повторить', 'Закрыть']]]);
  box.open[0].done(null); await settle();
  r.press(); await r.come();
  assert.deepEqual([box.open.length, r.log.at(-1), r.loads.length], [0, 'catalog', 3]);
});

const drawn = (t) => { t.after(() => prefs.set({ draw: false })); prefs.set({ draw: true }); };

test('a plan was open: the failure is said by itself; with the connection back once more, and never a reload unasked', async (t) => {
  drawn(t);
  const r = rig(t, { answers: ['no', 'no', 'no', 'ok'] });
  bus.emit('mapData', 1); await settle(); await r.come();
  assert.equal(box.open.length, 1);
  box.open[0].done(null); await settle();
  for (const n of [1, 0]) { heard.get('online')(); await settle(); await r.come(); assert.equal(box.open.length, n); box.open[0]?.done(null); await settle(); }
  heard.get('online')(); await settle(); await r.come();
  assert.deepEqual([box.open.length, r.log], [0, [['mapData', 1]]], 'it is there, nobody has pressed it');
});

test('an open plan is missed while it loads: said in its place, after half a minute with a way out, and gone when it comes', async (t) => {
  drawn(t);
  const r = rig(t, { answers: ['ok'] });
  bus.emit('mapData', 1); await settle();
  t.mock.timers.tick(1499); assert.deepEqual(r.app.names(), ['map', 'planning', 'comm']);
  t.mock.timers.tick(1); assert.deepEqual(r.app.names(), ['map', 'План загружается…', 'planning', 'comm']);
  t.mock.timers.tick(28_000); assert.equal(box.open.length, 0);
  t.mock.timers.tick(500);
  assert.deepEqual(box.open.map((x) => x.title), ['Планы ещё не загрузились']);
  await r.come();
  assert.deepEqual([box.open.length, r.app.names(), r.log], [0, ['map', 'plate', 'dock', 'planning', 'comm'], [['mapData', 1]]]);
});

test('no plan was open: nothing is said till «Планы» is pressed; then the long wait has its way out, and the catalog opens all the same', async (t) => {
  const r = rig(t, { answers: ['ok'] });
  bus.emit('mapData', 1); await settle(); t.mock.timers.tick(20_000);
  r.press(); t.mock.timers.tick(300);
  assert.deepEqual([r.app.names(), box.open.map((x) => x.title)], [['map', 'planning', 'comm'], ['Планы']]);
  t.mock.timers.tick(9700); await settle();
  assert.deepEqual(box.open.map((x) => x.title), ['Планы ещё не загрузились']);
  await r.come();
  assert.deepEqual([box.open.length, r.log.at(-1), r.loads.length], [0, 'catalog', 1]);
});

test('a file that does not start is not asked for again', async (t) => {
  const r = rig(t, { answers: ['bad'] });
  r.press(); await r.come();
  assert.deepEqual(box.open.map((x) => x.title), ['Планы не открылись']);
  box.open[0].done(null); await settle();
  r.press(); await settle();
  assert.deepEqual([r.loads.length, box.open.length], [1, 1]);
});

test('its layers go under those that have opened meanwhile; whatever is told before it comes is kept for it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const closed = [], names = ['mapData', 'mapFailed', 'commEvents', 'agentLoaded', 'keysChanged', 'modsLearned', 'portalCardBox', 'freeRoom'], got = [];
  const card = () => { closed.push('card'); }, plan = () => { closed.push('plan'); };
  let come;
  mountPlanningDoor(page(), {}, { add() {} }, { load: () => new Promise((ok) => { come = () => ok({ mountPlanning() { backOpen(plan); for (const name of names) bus.on(name, () => got.push(name)); } }); }) });
  backOpen(card);
  for (const name of names) bus.emit(name, {});
  await settle(); come(); await settle();
  assert.deepEqual(got, names);
  history.state = { nitc: true };
  heard.get('popstate')(); heard.get('popstate')();
  assert.deepEqual(closed, ['card', 'plan']);
  backClosed(card); backClosed(plan);
});

// ---- «Повторить» (ui/late-part.js) ----
const PART = () => import('./part-AbC1.js'), FILE = new URL('./part-AbC1.js', new URL('../src/ui/late-part.js', import.meta.url)).href, PAGE = '/nitc/';
const NEW_PAGE = '<html>__nitcBooted <script src="index-new.js">', SAME_PAGE = NEW_PAGE + '<script src="late-part.js">';
// answers: address → text, a status, or null: no connection
function net(answers) {
  const log = [];
  globalThis.fetch = async (url) => { log.push(url); const a = answers[url] ?? null; if (a === null) throw new TypeError('Failed to fetch'); return new Response(typeof a === 'string' ? a : '', { status: typeof a === 'string' ? 200 : a }); };
  return log;
}

test('whether a reload would help: the file is asked for, the page only when it is gone; a page of this very release would not', async () => {
  const { signal } = new AbortController(), ask = (answers) => { net(answers); return there(PART, signal); };
  assert.equal(fileOf(PART), FILE);
  assert.equal(fileOf(() => 1), null);
  assert.equal(await ask({ [FILE]: 'export {}' }), true);
  assert.equal(await ask({ [FILE]: null, [PAGE]: NEW_PAGE }), false);
  assert.equal(await ask({ [FILE]: 503, [PAGE]: NEW_PAGE }), false);
  assert.equal(await ask({ [FILE]: ' <!doctype html>', [PAGE]: NEW_PAGE }), false, 'a network that wants a sign-in');
  assert.equal(await ask({ [FILE]: 404, [PAGE]: NEW_PAGE }), true);
  assert.equal(await ask({ [FILE]: 404, [PAGE]: SAME_PAGE }), false);
  assert.equal(await ask({ [FILE]: 404 }), false);
  net({ [PAGE]: NEW_PAGE }); assert.equal(await there(() => 1, signal), true);
});

test('«Повторить»: no answer, and the page stays; an answer, and it is loaded once, with the map where it was', async () => {
  box.open = []; memory.clear();
  const log = [], done = offerAgain({ title: 'Т', text: 'первый', load: PART, reload: () => log.push('reload') }), press = async (v) => { box.open[0].done(v); await new Promise((ok) => { setTimeout(ok, 20); }); };
  prefs.set({ view: { center: [55, 37], zoom: 16 } });
  net({}); await press(true);
  assert.match(box.open[0].text, /^Сервер не отвечает/); assert.deepEqual(log, []);
  net({ [FILE]: 'export {}' }); await press(true); await done;
  assert.deepEqual([log, box.open.length], [['reload'], 0]);
  assert.deepEqual([viewBefore(), viewBefore()], [{ center: [55, 37], zoom: 16 }, null], 'once');
  memory.set('nitc.again', '{"center":["x"]}'); assert.equal(viewBefore(), null);
});

test('a reload takes nothing away: what is not saved stops it, a track being recorded is asked about; the part has come: nothing to do', async (t) => {
  t.after(() => { localStorage.full = false; setRec({ state: 'off' }); disk.set('nitc.token', 'ngi_test'); });
  const { session } = await import('../src/state/session.js');
  session.set('ngi_test');
  const wait = () => new Promise((ok) => { setTimeout(ok, 20); });
  async function run({ loses, needed, then }) {
    box.open = []; const log = []; net({ [FILE]: 'export {}' });
    const done = offerAgain({ title: 'Т', text: 'первый', load: PART, loses, needed, reload: () => log.push('reload') });
    box.open[0].done(true); await wait();
    const said = box.open.map((x) => x.text ?? x.title);
    if (box.open.length) { box.open[0].done(then ?? null); await wait(); }
    await done; return [log.length, said[0]?.split(' ').slice(0, 3).join(' ')];
  }
  assert.deepEqual(await run({}), [1, undefined]);
  assert.deepEqual(await run({ loses: () => 'План не сохранён' }), [0, 'План не сохранён']);
  setRec({ state: 'rec' });
  assert.deepEqual(await run({}), [0, 'Идёт запись трека.']);
  assert.deepEqual(await run({ then: true }), [1, 'Идёт запись трека.']);
  setRec({ state: 'off' });
  let left = 2; assert.deepEqual(await run({ needed: () => left-- > 1 }), [0, undefined]);
  disk.delete('nitc.token'); assert.deepEqual(await run({}), [0, 'Браузер не сохранил']);
  disk.set('nitc.token', 'ngi_test');
  localStorage.full = true; prefs.set({ zz: 1 });
  assert.deepEqual(await run({}), [0, 'Последние настройки карты']);
  assert.deepEqual(await run({ then: true }), [1, 'Последние настройки карты'], 'the settings alone don\'t forbid it');
  assert.deepEqual(await run({ loses: () => 'План не сохранён' }), [0, 'План не сохранён']);
  localStorage.full = false; assert.deepEqual(await run({}), [1, undefined], 'they fit by now');
  localStorage.full = true; prefs.set({ zz: 2 });
  favorites.add({ id: 'p1', name: 'x', lat: 1, lng: 1 }); assert.deepEqual(await run({}), [0, 'Избранное не сохранено:']);
});

test('the page is loaded anew only after our own Back has landed: it would go to the entry before', async () => {
  bus.emit('plansChanged'); // there is room again
  box.open = []; const log = [], card = () => {};
  net({ [FILE]: 'export {}' });
  const done = offerAgain({ title: 'Т', text: 'первый', load: PART, reload: () => log.push('reload') });
  history.state = { nitc: true };
  backOpen(card); backClosed(card); // on its way
  box.open[0].done(true); await done;
  assert.deepEqual(log, []);
  heard.get('popstate')();
  assert.deepEqual(log, ['reload']);
});
