// The build turns new syntax into old but adds no built-ins: one newer than the oldest browsers
// it is for (Chrome 87, Safari 14, Firefox 78) works here and breaks there. What the app needs
// of them src/compat.js adds; here is what notices the next one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

// as in an old browser: before any module of the app
const LACKS = [[Object, 'hasOwn'], [Array.prototype, 'at'], [String.prototype, 'at'], [Array.prototype, 'findLast'], [Array.prototype, 'findLastIndex'], [Array.prototype, 'toSorted'],
  [Array.prototype, 'toReversed'], [Array.prototype, 'toSpliced'], [Array.prototype, 'with'], [globalThis, 'structuredClone'], [AbortSignal, 'timeout'], [AbortSignal, 'any'], [AbortSignal.prototype, 'throwIfAborted']];
for (const [of, name] of LACKS) delete of[name];

// name → how it looks in the code
const NEW = {
  'Object.hasOwn': /\bObject\.hasOwn\b/, 'Object.groupBy, Map.groupBy': /\bgroupBy\(/, 'Array.fromAsync': /\bfromAsync\(/,
  at: /\.at\(/, 'findLast, findLastIndex': /\.findLast(Index)?\(/, 'toSorted, toReversed, toSpliced': /\.to(Sorted|Reversed|Spliced)\(/, 'Array.with': /\.with\(/,
  structuredClone: /\bstructuredClone\(/, 'crypto.randomUUID': /\brandomUUID\b/, 'crypto.subtle': /\bcrypto\.subtle\b/,
  'AbortSignal.timeout': /\bAbortSignal\.timeout\(/, 'AbortSignal.any': /\bAbortSignal\.any\(/, throwIfAborted: /\.throwIfAborted\(/,
  'signal.reason': /\bsignal\.reason\b/, 'a reason of abort()': /\.abort\([^)]/,
  'navigator.locks': /\bnavigator\??\.locks\b/, 'requestIdleCallback': /\brequestIdleCallback\b/, scheduler: /\bscheduler\./, BroadcastChannel: /\bBroadcastChannel\b/,
  'lookbehind in a RegExp': /\(\?<[=!]/, 'flags d, v of a RegExp': /\/[a-z]*[dv][a-z]*\.(test|exec)\(/,
  'Promise.withResolvers, .try, .any': /\bPromise\.(withResolvers|try|any)\b/, 'methods of an iterator': /\.(keys|values|entries)\(\)\s*\.(map|filter|some|every|find|reduce|forEach|toArray|take|drop|flatMap)\(/,
  'methods of a Set': /\.(union|intersection|difference|symmetricDifference|isSubsetOf|isSupersetOf|isDisjointFrom)\(/, isWellFormed: /\.(is|to)WellFormed\(/,
  'Intl.Segmenter and later': /\bIntl\.(Segmenter|DurationFormat|supportedValuesOf)\b/, 'WeakRef, FinalizationRegistry': /\b(WeakRef|FinalizationRegistry)\b/,
  'dialog and popover': /\.show(Modal|Popover)\(/, checkVisibility: /\.checkVisibility\(/, scrollend: /'scrollend'/, 'CSS typed values, highlights': /\bCSS\.(px|highlights|registerProperty)\b/,
  'CompressionStream': /\b(De)?[Cc]ompressionStream\b/, OffscreenCanvas: /\bOffscreenCanvas\b/, URLPattern: /\bURLPattern\b/, 'URL.canParse, URL.parse': /\bURL\.(canParse|parse)\(/,
};
// src/compat.js adds these
const ADDED = ['at', 'structuredClone', 'AbortSignal.timeout', 'throwIfAborted'];
// and these places do without: what to look for → why it is all right
const GUARDED = {
  'plugins/sky-watch.js navigator.locks': 'tabLock(): without locks the only tab is ours',
  'ui/reference-photo.js signal.reason': 'the caller looks for retryAfterMs of an error, undefined will do',
};
const files = (dir) => readdirSync(new URL(dir, import.meta.url), { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(`${dir}${f.name}/`) : f.name.endsWith('.js') ? [dir + f.name] : []));
const code = (file) => readFileSync(new URL(file, import.meta.url), 'utf8').split('\n').map((l) => l.replace(/(^|\s)\/\/ .*$/, '')).join('\n');

test('no built-in newer than the oldest browsers but those src/compat.js adds', () => {
  const found = [], used = new Set();
  for (const file of files('../src/')) {
    const name = file.slice('../src/'.length), text = code(file);
    if (name === 'compat.js') continue;
    for (const [what, look] of Object.entries(NEW)) {
      if (!look.test(text) || ADDED.includes(what)) continue;
      if (GUARDED[`${name} ${what}`]) used.add(`${name} ${what}`); else found.push(`${name}: ${what}`);
    }
  }
  assert.deepEqual(found, [], 'add it to src/compat.js, or guard it and say so here');
  assert.deepEqual([...used].sort(), Object.keys(GUARDED).sort(), 'a guard that is needed no more');
});

test('the page and the worker take src/compat.js before all the rest', () => {
  for (const file of ['../src/main.js', '../src/plugins/calc-worker.js']) assert.match(/^import .*$/m.exec(code(file))[0], /^import '\.{1,2}\/compat\.js';/, file);
});

test('without them the plans are read, changed, sent and undone', async () => {
  const { hasOwn } = await import('../src/compat.js');
  assert.deepEqual([hasOwn({ a: 1 }, 'a'), hasOwn({}, 'toString'), hasOwn(Object.create(null), 'a')], [true, false, false]);
  assert.deepEqual([[1, 2, 3].at(-1), [1, 2, 3].at(0), [1].at(4), [].at(-1), Object.keys([1])], [3, 1, undefined, undefined, ['0']]);
  const signal = AbortSignal.abort();
  assert.throws(() => signal.throwIfAborted(), { name: 'AbortError' });
  assert.equal(new AbortController().signal.throwIfAborted(), undefined);
  assert.equal(structuredClone(undefined), undefined);

  const { createStorage } = await import('./fixtures/storage.js');
  const { createPlanStore } = await import('../src/state/plan-store.js');
  const { createPlans } = await import('../src/plugins/plans.js');
  const { createPlanMarks } = await import('../src/state/plan-marks.js');
  const { readPlan, writePlan } = await import('../src/plugins/plan-format.js');
  const { createDrawHistory } = await import('../src/plugins/draw-history.js');
  const line = { type: 'polyline', color: '#a24ac3', latLngs: [{ lat: 55.75, lng: 37.6 }, { lat: 55.76, lng: 37.61 }] };
  const disk = createStorage(), { storage } = disk.openTab();
  disk.data.set('nitc.plans', JSON.stringify({ active: 'pold0000001', plans: [{ id: 'pold0000001', name: 'Старый', created: 1, updated: 1, view: null, shapes: [line] }] }));
  const plans = createPlans({ store: createPlanStore({ storage }), bus: { on() {}, emit() {} } });
  plans.attach({ getCenter: () => ({ lat: 1, lng: 1 }), getZoom: () => 15, once() {}, setView() {} });
  assert.deepEqual(plans.list().map((p) => p.name), ['Старый']);
  plans.duplicate('pold0000001');
  assert.equal(plans.list().length, 2);
  assert.equal(readPlan(writePlan(plans.active())).ok, true);
  const marks = createPlanMarks({ storage, bus: { on() {}, emit() {} } });
  marks.save('pold0000001', ['a']); assert.deepEqual(marks.get('pold0000001'), ['a']);
  marks.forget('pold0000001'); assert.deepEqual(marks.get('pold0000001'), []);
  const history = createDrawHistory((p) => `${p.lat},${p.lng}`);
  history.record([line], new Set(), 'Линк удалён', []); line.color = 'red';
  assert.deepEqual([history.last.model[0].color, history.last.after], ['#a24ac3', []]);
});
