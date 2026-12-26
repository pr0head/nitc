// The way into the planning (planning-door.js): its file comes late, or not at all, and nothing told meanwhile is lost
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

const box = { open: [] }; // the windows on screen
globalThis.boxes = box;
const dialog = `export const choiceBox = (what) => new Promise((resolve) => {
  const it = { ...what, done(v) { globalThis.boxes.open = globalThis.boxes.open.filter((x) => x !== it); resolve(v); } };
  globalThis.boxes.open.push(it); what.build?.({}, it.done);
});`;
register('data:text/javascript,' + encodeURIComponent(`export const load = (url, ctx, next) => (url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : url.endsWith('/dialog.js') ? { format: 'module', source: ${JSON.stringify(dialog)}, shortCircuit: true } : next(url, ctx));`));
const heard = new Map();
Object.assign(globalThis, { addEventListener(type, fn) { heard.set(type, fn); }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, history: { state: null, pushState() {}, replaceState() {}, back() {} }, document: { createComment: (text) => ({ text }) } });
const { bus } = await import('../src/state/bus.js');
const { prefs } = await import('../src/state/prefs.js');
const { mountPlanningDoor } = await import('../src/plugins/planning-door.js');

// the page as a list
function page() {
  const kids = [];
  const put = (it, at = kids.length) => { const was = kids.indexOf(it); if (was >= 0) { kids.splice(was, 1); if (was < at) at--; } kids.splice(at, 0, it); };
  const node = (it) => Object.defineProperties(it, { nextSibling: { get: () => kids[kids.indexOf(it) + 1] ?? null }, before: { value: (x) => put(x, kids.indexOf(it)) } });
  return { append: (it) => put(node(it)), get lastChild() { return kids.at(-1); }, names: () => kids.map((k) => k.text) };
}
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((ok) => { setImmediate(ok); }); };
function rig(t, { answers }) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(console, 'error', () => {});
  box.open = [];
  const app = page(), item = {}, log = [], loads = [], wait = [];
  const part = { mountPlanning(to, engine, menu) {
    to.append({ text: 'plate' }); to.append({ text: 'dock' });
    for (const name of ['mapData', 'commEvents', 'agentLoaded']) bus.on(name, (x) => log.push([name, x]));
    menu.add({ onClick: () => log.push('catalog') });
  } };
  app.append({ text: 'map' });
  mountPlanningDoor(app, {}, { add: (it) => Object.assign(item, it) }, { reload: () => log.push('reload'),
    load: () => { loads.push(1); const how = answers[loads.length - 1] ?? 'ok'; return new Promise((ok, no) => { wait.push(() => (how === 'ok' ? ok(part) : how === 'bad' ? ok({ mountPlanning() { throw new Error('bad'); } }) : no(new Error('gone')))); }); } });
  app.append({ text: 'comm' });
  return { app, log, loads, press: item.onClick, label: item.label, async come() { wait.shift()(); await settle(); } };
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
  assert.deepEqual(box.open.map((x) => x.text), ['Загружаю…']);
  await r.come();
  assert.deepEqual([box.open.length, r.log], [0, ['catalog']]);
});

test('the wait is left: it comes, and nothing opens', async (t) => {
  const r = rig(t, { answers: ['ok'] });
  r.press(); t.mock.timers.tick(300);
  box.open[0].done('stop'); await settle(); await r.come();
  assert.deepEqual([box.open.length, r.log, r.loads.length], [0, [], 1]);
  r.press();
  assert.deepEqual(r.log, ['catalog']);
});

test('it can not be loaded: said when it is pressed, and at once if a plan was open; «Повторить» and the connection back bring it', async (t) => {
  const r = rig(t, { answers: ['no', 'no', 'ok'] });
  bus.emit('mapFailed', {}); await settle(); await r.come();
  assert.equal(box.open.length, 0, 'no plan was open: nobody waits');
  r.press(); await r.come();
  assert.deepEqual(box.open.map((x) => [x.title, x.buttons.map((b) => b.label)]), [['Планы не загрузились', ['Обновить страницу', 'Повторить', 'Закрыть']]]);
  box.open[0].done('again'); await settle(); await r.come();
  assert.deepEqual([box.open.length, r.log.at(-1), r.loads.length], [0, 'catalog', 3]);
});

test('a plan was open: the failure is said by itself, once, and goes when the connection is back', async (t) => {
  t.after(() => prefs.set({ draw: false }));
  prefs.set({ draw: true });
  const r = rig(t, { answers: ['no', 'ok'] });
  bus.emit('mapData', 1); await settle(); await r.come();
  assert.equal(box.open.length, 1);
  heard.get('online')(); await settle(); await r.come();
  assert.equal(box.open.length, 0);
  assert.ok(!r.log.includes('catalog'), 'nobody has pressed it');
});

test('a file that does not start: only a reload is offered', async (t) => {
  const r = rig(t, { answers: ['bad'] });
  r.press(); await r.come();
  assert.deepEqual(box.open.map((x) => x.buttons.map((b) => b.label)), [['Обновить страницу', 'Закрыть']]);
  box.open[0].done('reload'); await settle();
  assert.equal(r.log.at(-1), 'reload');
  r.press(); await settle();
  assert.equal(r.loads.length, 1);
});
