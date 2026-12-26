import test from 'node:test';
import assert from 'node:assert/strict';
import { autoName, dayText, DEF_COLOR, fullName, LINKS_MAX, linkCount, NOTE_MAX, readPlan, revOf, SHAPES_MAX, sideCount, TEXT_MAX,
  overLimit, tooBig, typeByLines, uniqueName, VERTICES_MAX, writePlan } from '../src/plugins/plan-format.js';
import { importJson } from './fixtures/nitc-1.7.7.js';
import { A, B, C, D, NOW, OLD, shapes } from './fixtures/old-plans.js';
import { BASE, nested, OUTER, TOPS } from './fixtures/nested.js';

const { line, tri } = shapes;
const plan = (extra) => ({ v: 2, id: 'pmbabcd1234', type: 'own', name: 'Кафе', auto: false, note: '', created: NOW - 9, updated: NOW - 5,
  view: { lat: 1, lng: 2, zoom: 15 }, shapes: [tri(A, B, C)], area: null, past: [], ...extra });
const TYPE = { layers: 'nest', fields: 'max', star: 'star' };
const kinds = Object.values(OLD).map((old) => plan({ ...old, type: TYPE[old.area?.mode] ?? 'own', note: 'Берём ключи\nу моста', past: ['abc1'] }));
const read = (p) => readPlan(typeof p === 'string' ? p : writePlan(p), { now: NOW });
// of `kinds`, as NITC with the first numbered plans counted them
const REVS = ['fi8u7ss47l', '19bzwt0osd6', '4le83253he', 'kx183omsx4', '1hl6ruk5qca', 'drpjxl7zso', 'oqh14jaiif', '1xnkx26iq09', 'f9c26weybi'];
const edited = (p, fn) => { const arr = JSON.parse(writePlan(p)); fn(arr); return JSON.stringify(arr); };

test('counts a shared side once and leaves out the links that stood before', () => {
  assert.equal(linkCount([tri(A, B, C), tri(A, B, D)]), 5);
  assert.equal(linkCount([tri(A, B, C), tri(C, A, B)]), 3);
  assert.equal(linkCount([tri(A, B, C, { nitc: { live: [true, null, null] } }), line(A, D)]), 3);
  assert.equal(linkCount([{ type: 'polyline', latLngs: [A, B, B, C] }]), 2);
  assert.equal(linkCount([]), 0);
});

test('the revision survives sending and reading, for every kind of plan', () => {
  for (const p of kinds) {
    const got = read(p);
    assert.equal(got.ok, true, p.name);
    assert.equal(got.numbered, true);
    assert.equal(revOf(got.plan), revOf(p), p.name);
    assert.equal(revOf(read(got.plan).plan), revOf(p), p.name);
    assert.deepEqual([got.plan.id, got.plan.type, got.plan.name, got.plan.auto, got.plan.updated, got.plan.note, got.plan.past, got.plan.view],
      [p.id, p.type, p.name, p.auto, p.updated, p.note, p.past, null]);
  }
});

test('the revision follows what the plan is, not what it is called or where it was seen', () => {
  const area = OLD.star.area;
  const base = plan({ area }), rev = revOf(base);
  const nitc = (extra) => ({ shapes: [tri(A, B, C, { nitc: extra })] });
  for (const change of [{ shapes: [tri(A, B, D)] }, nitc({ dir: [1, null, null] }), nitc({ step: [2, null, null] }),
    { shapes: [{ ...tri(A, B, C), color: '#ffffff' }] }, { note: 'Через мост' }, { type: 'star' }, { area: null },
    { area: { ...area, capture: false } }]) {
    assert.notEqual(revOf({ ...base, ...change }), rev, JSON.stringify(change));
  }
  for (const same of [{ name: 'База' }, { view: null }, { updated: 1 }, { created: 1 }, { auto: true }, { past: ['zz'] }]) {
    assert.equal(revOf({ ...base, ...same }), rev, JSON.stringify(same));
  }
});

test('NITC 1.7.7 reads a sent plan: its shapes, name and directions', () => {
  for (const p of kinds) {
    const got = importJson({ text: writePlan(p), file: '' });
    const six = (v) => Math.round(v * 1e6) / 1e6;
    assert.equal(got.name, p.name);
    assert.equal(got.shapes.length, p.shapes.length);
    got.shapes.forEach((s, i) => {
      assert.equal(s.type, p.shapes[i].type);
      assert.equal(s.color, p.shapes[i].color);
      assert.deepEqual(s.latLngs, p.shapes[i].latLngs.map((v) => ({ lat: six(v.lat), lng: six(v.lng) })));
      for (const k of ['dir', 'step', 'seq', 'live']) assert.deepEqual(s.nitc?.[k], p.shapes[i].nitc?.[k]);
      assert.equal(s.nitc?.capture?.length, p.shapes[i].nitc?.capture?.length);
    });
  }
  // it knows nothing of the colours of the sides and shows the shape's own
  const inked = importJson({ text: writePlan(plan({ shapes: [tri(A, B, C, { nitc: { ink: ['#fff', null, null], dir: [1, null, null] } })] })), file: '' });
  assert.deepEqual([inked.shapes[0].color, inked.shapes[0].nitc.dir], ['#5fe3c4', [1, null, null]]);
  const bare = JSON.parse(writePlan(plan({ shapes: [{ type: 'polyline', latLngs: [A, B] }] })));
  assert.equal(bare[0].color, DEF_COLOR); // or it would take the receiver's tool colour
});

test('nested fields are told by their lines, whatever the order of the shapes and the points', () => {
  assert.equal(typeByLines(nested()), 'nest');
  assert.equal(typeByLines(nested().slice(0, 3)), 'nest');
  const turned = nested().reverse().map((s, i) => {
    const v = i % 2 ? s.latLngs.toReversed() : s.latLngs;
    return { ...s, latLngs: [...v.slice(i % 3), ...v.slice(0, i % 3)] };
  });
  assert.equal(typeByLines(turned), 'nest');
  const [a, b] = BASE, all = nested();
  const path = (...v) => ({ ...line(v[0], v[1]), latLngs: v });
  // from the outermost in: 2, 6, 5, 4, 3, 1, 0, 8, 7; a player links some of the tops, or all of them in one line
  assert.equal(typeByLines([...all, line(TOPS[5], TOPS[6])]), 'nest');
  assert.equal(typeByLines([line(TOPS[7], TOPS[8]), ...all, path(...[2, 6, 5, 4, 3].map((i) => TOPS[i]))]), 'nest');
  const beyond = { lat: 56.34, lng: 37.09 }, aside = { lat: 56.24, lng: 37.2 };
  for (const [why, shapes] of Object.entries({
    'two layers': all.slice(0, 2), nothing: [],
    'a link more': [...all, line(a, OUTER)],
    'a link past a top': [...all, line(OUTER, TOPS[5])],
    'a link to elsewhere': [...all, line(OUTER, aside)],
    'a link of the tops that goes on elsewhere': [...all, path(TOPS[6], OUTER, beyond)],
    'two fields and the link of their tops': [...all.slice(0, 2), line(TOPS[0], TOPS[1])],
    'another shape': [...all, { ...tri(a, b, OUTER), latLngs: [a, b, beyond, OUTER] }],
    'a field on the other side': [...all, tri(a, b, beyond)],
    'a field across the others': [...all, tri(a, b, aside)],
    'the same field twice': [...all, tri(b, OUTER, a)],
    'another base': [...all, tri(a, TOPS[0], TOPS[7])],
    'a flat one': [...all, tri(a, b, a)],
    'a vertex on the side of the next': [tri(a, b, OUTER), tri(a, b, TOPS[0]), tri(a, b, { lat: (a.lat + TOPS[0].lat) / 2, lng: (a.lng + TOPS[0].lng) / 2 }), tri(a, b, beyond)],
  })) assert.equal(typeByLines(shapes), 'own', why);
});

test('the type a plan comes with stays, without one it is told by the lines', () => {
  const bare = read(JSON.stringify(nested())).plan;
  assert.deepEqual([bare.type, bare.name, bare.area], ['nest', '', null]);
  assert.equal(revOf(read(plan({ ...bare, id: 'pmbabcd1234' })).plan), revOf(bare));
  for (const type of ['own', 'max', 'nest']) assert.equal(read(plan({ type, shapes: nested() })).plan.type, type);
  assert.equal(read(JSON.stringify(nested().slice(0, 2))).plan.type, 'own');
});

test('an id that is not ours makes it a plan without a number', () => {
  for (const id of ['__proto__', 'constructor', 'pshort', 'p' + 'a'.repeat(31), 'pABCDEFGHIJ', 'qmbabcd1234', '', null, 7, { a: 1 }]) {
    const got = read(edited(plan({ type: 'star' }), (arr) => { arr[0].nitc.meta.id = id; }));
    assert.deepEqual([got.ok, got.numbered, got.plan.id, got.plan.type], [true, false, '', 'own'], String(id));
  }
  for (const v of ['2', null, 2.5]) {
    assert.equal(read(edited(plan(), (arr) => { arr[0].nitc.meta.v = v; })).numbered, false);
  }
  assert.equal(read('[{"type":"polyline","latLngs":[{"lat":1,"lng":2},{"lat":1,"lng":3}]}]').numbered, false);
});

test('limits: the text, the shapes, the different sides', () => {
  const many = (n) => Array.from({ length: n }, (_, i) => line(A, { lat: 50 + i / 1000, lng: 37 }));
  const why = (shapes) => read(JSON.stringify(shapes)).reason;
  assert.equal(read(' '.repeat(TEXT_MAX) + '[]').reason, 'big');
  assert.equal(why(Array.from({ length: SHAPES_MAX + 1 }, () => line(A, B))), 'big');
  assert.equal(why(many(LINKS_MAX)), undefined);
  // few shapes, too many sides
  const path = { type: 'polyline', latLngs: Array.from({ length: LINKS_MAX + 2 }, (_, i) => ({ lat: 50 + i / 1000, lng: 37 })) };
  assert.equal(why([path]), 'big');
  assert.equal(tooBig([path]), true);
  assert.deepEqual(overLimit([path]), ['1001 линк', LINKS_MAX]);
  const back = { type: 'polyline', latLngs: Array.from({ length: VERTICES_MAX + 1 }, (_, i) => (i % 2 ? A : B)) }; // one link, over and over
  assert.deepEqual(overLimit([back]), ['4001 вершина', VERTICES_MAX]);
  assert.deepEqual(overLimit(many(LINKS_MAX + 1)), ['1001 фигура', SHAPES_MAX]);
  assert.equal(tooBig(many(LINKS_MAX)), false);
  assert.equal(tooBig(many(LINKS_MAX + 1)), true);
  // the sides of nested fields are shared: 600 triangles, 1000 links or fewer
  assert.equal(tooBig(Array.from({ length: 450 }, (_, i) => tri(A, B, { lat: 50 + i / 1000, lng: 37 }))), false);
});

test('no vertex passes the limits uncounted: points that differ past the 6th digit are one', () => {
  // one line to and fro between two portals, each vertex a hair off the last
  const hair = (n) => ({ type: 'polyline', latLngs: Array.from({ length: n }, (_, i) => ({ lat: (i % 2 ? A : B).lat + i * 1e-12, lng: (i % 2 ? A : B).lng })) });
  assert.equal(read(JSON.stringify([hair(100000)])).reason, 'big');
  const few = read(JSON.stringify([hair(VERTICES_MAX)])).plan;
  assert.equal(new Set(few.shapes[0].latLngs.map((p) => p.lat + ',' + p.lng)).size, 2);
  const near = read(JSON.stringify([line(A, B), line({ ...A, lat: A.lat + 1e-7 }, B)])).plan; // as sent, to the 6th digit
  assert.equal(sideCount(near.shapes), 1);
  // the most a plan of a thousand fields can have passes
  assert.equal(tooBig(Array.from({ length: SHAPES_MAX }, (_, i) => tri(A, B, { lat: 50 + (i % 400) / 1000, lng: 37 }))), false);
  // only the first list of portals to capture is read, so only it is kept
  const target = { id: 'a1', name: 'Музей', lat: 1, lng: 2 };
  const two = plan({ shapes: [line(A, B), line(B, C, { nitc: { capture: [target], dir: [1] } }), line(C, D, { nitc: { capture: [target] } })] });
  const got = read(two).plan;
  assert.deepEqual(got.shapes.map((s) => s.nitc), [undefined, { dir: [1], capture: [target] }, undefined]);
  assert.equal(revOf(got), revOf(two));
});

test('a vertex that repeats the one before goes with its side, what is pinned stays with its link', () => {
  const near = { lat: A.lat + 1e-9, lng: A.lng }, k = (p) => [p.lat.toFixed(4), p.lng.toFixed(4)].join();
  const from = (s) => read(JSON.stringify([s])).plan?.shapes[0];
  const path = from({ type: 'polyline', latLngs: [A, near, B, C], nitc: { dir: [0, 1, 0], step: [7, 1, 2] } });
  assert.deepEqual([path.latLngs.map(k), path.nitc], [[A, B, C].map(k), { dir: [1, 0], step: [1, 2] }]);
  const ring = from({ type: 'polygon', latLngs: [A, B, C, near], nitc: { dir: [1, 0, 1, 0], live: [null, null, null, true] } });
  assert.deepEqual([ring.latLngs.map(k), ring.nitc], [[A, B, C].map(k), { dir: [1, 0, 1] }]);
  assert.equal(read(JSON.stringify([{ type: 'polyline', latLngs: [A, near] }])).reason, 'empty');
  // such a side in a plan of one's own does not spoil it for the receiver
  const own = plan({ shapes: [tri(A, B, C), { type: 'polyline', color: 'red', latLngs: [A, near] }] });
  assert.deepEqual([read(own).ok, revOf(read(own).plan)], [true, revOf(own)]);
});

test('the colours of the sides survive sending; broken ones are dropped', () => {
  const inked = plan({ shapes: [tri(A, B, C, { nitc: { ink: ['#b563d6', null, '#ffffff80'], dir: [1, null, null] } }), line(A, D)] });
  const got = read(inked).plan;
  assert.deepEqual(got.shapes[0].nitc, { dir: [1, null, null], ink: ['#b563d6', null, '#ffffff80'] });
  assert.deepEqual([revOf(got), revOf(inked) === revOf(plan({ shapes: [tri(A, B, C, { nitc: { dir: [1, null, null] } }), line(A, D)] }))], [revOf(inked), false]);
  for (const ink of [['#fff', '#fff'], ['#fff', null, 'red;top:0'], [null, null, null], '#fff', [7, null, null]]) {
    assert.equal(read(plan({ shapes: [tri(A, B, C, { nitc: { ink } })] })).plan.shapes[0].nitc, undefined, JSON.stringify(ink));
  }
  const near = { lat: A.lat + 1e-9, lng: A.lng };
  const path = read(JSON.stringify([{ type: 'polyline', latLngs: [A, near, B, C], nitc: { dir: [0, 1, 0], ink: ['red', null, 'blue'] } }])).plan.shapes[0];
  assert.deepEqual(path.nitc, { dir: [1, 0], ink: [null, 'blue'] });
});

test('the revision of a plan without such colours is the one it has always had', () => {
  assert.deepEqual(kinds.map(revOf), REVS);
});

test('a broken shape refuses a numbered plan and is skipped in one without a number', () => {
  const bad = [null, { type: 'marker', latLngs: [A] }, line(A, { lat: 91, lng: 0 }), line(A, { lat: 0, lng: 361 }), line(A, { lat: '1', lng: 2 }),
    { type: 'polygon', latLngs: [A, B] }, { type: 'polyline', latLngs: [A] }];
  for (const s of bad) {
    assert.equal(read(edited(plan(), (arr) => { arr.push(s); })).reason, 'damaged', JSON.stringify(s));
    const got = read(JSON.stringify([line(A, B), s]));
    assert.deepEqual([got.ok, got.skipped, got.plan.shapes.length], [true, 1, 1], JSON.stringify(s));
  }
  assert.equal(read('[{"type":"polyline","latLngs":[{"lat":1e999,"lng":2},{"lat":1,"lng":3}]}]').reason, 'empty');
  for (const color of ['url(//x)', 'red;top:0', '#12', 'rgb(1,2,3);x', 'a'.repeat(41), 7, '"><b>']) {
    assert.equal(read(JSON.stringify([{ ...line(A, B), color }])).plan.shapes[0].color, DEF_COLOR, String(color));
  }
  for (const color of ['#abc', '#a24ac380', 'red', 'rgba(1, 2, 3, 0.5)', 'hsl(120 50% 50%)']) {
    assert.equal(read(JSON.stringify([{ ...line(A, B), color }])).plan.shapes[0].color, color);
  }
  assert.equal(readPlan(JSON.stringify([{ type: 'polyline', latLngs: [A, B] }]), { color: '#112233' }).plan.shapes[0].color, '#112233');
});

test('texts stay the text they are, without control characters and within their length', () => {
  const html = '<img src=x onerror=alert(1)>';
  const target = { id: 'a1', name: html, lat: 1, lng: 2 };
  const got = read(edited(plan(), (arr) => {
    arr[0].nitc.plan = html; arr[0].nitc.meta.note = html;
    arr[0].nitc.capture = [target, { ...target, id: 'x'.repeat(65) }, { ...target, name: 'x'.repeat(201) }];
  })).plan;
  assert.deepEqual([got.name, got.note, got.shapes[0].nitc.capture], [html, html, [target]]);
  const odd = read(edited(plan(), (arr) => {
    arr[0].nitc.plan = ' Ка\u0000фе\u202e\nу\tмоста ' + 'я'.repeat(99); arr[0].nitc.meta.note = 'раз\r\nдва\u0007\n' + 'я'.repeat(NOTE_MAX);
  })).plan;
  assert.equal(odd.name, ('Кафе у моста ' + 'я'.repeat(99)).slice(0, 80));
  assert.equal(odd.note, ('раз\nдва\n' + 'я'.repeat(NOTE_MAX)).slice(0, NOTE_MAX));
  const wild = read(edited(plan(), (arr) => {
    Object.assign(arr[0].nitc.meta, { type: 'toString', updated: NOW + 1e9, area: { ring: 'x' }, past: ['ok1', '<b>', 5, 'x'.repeat(17), ...Array(30).fill('y')] });
  })).plan;
  assert.deepEqual([wild.type, wild.updated, wild.area, wild.past], ['own', NOW, null, Array(20).fill('y')]);
  assert.equal(read(edited(plan({ area: OLD.star.area }), (arr) => { arr[0].nitc.meta.area.anchor = 'x'.repeat(65); })).plan.area, null);
});

test('what is not a plan is told apart', () => {
  assert.equal(read('[{"type":').reason, 'json');
  assert.equal(read('[]').reason, 'empty');
  assert.equal(read('{"a":1}').reason, 'empty');
  assert.equal(read('null').reason, 'empty');
  assert.equal(read(JSON.stringify({ active: null, plans: [OLD.drawn] })).reason, 'store');
  const newer = read(edited(plan(), (arr) => { arr[0].nitc.meta.v = 3; }));
  assert.deepEqual(newer, { ok: false, reason: 'newer' });
});

test('names: the day, the anchor, a number when the name is taken', () => {
  assert.equal(dayText(NOW, NOW), '24 дек.');
  assert.equal(dayText(new Date(2025, 4, 3).getTime(), NOW), '3 мая 2025');
  assert.equal(autoName({ now: NOW }), '24 дек.');
  assert.equal(autoName({ now: NOW, anchor: 'Старый дуб' }), 'Старый дуб');
  assert.equal(autoName({ now: NOW, imported: true }), 'Импорт 24 дек.');
  assert.equal(uniqueName('Кафе', ['Музей']), 'Кафе');
  assert.equal(uniqueName('Кафе', ['Кафе', 'Кафе (2)']), 'Кафе (3)');
  assert.equal(uniqueName('я'.repeat(80), ['я'.repeat(80)]).length <= 80, true);
  assert.equal(fullName(plan({ type: 'star' })), 'Звезда · Кафе');
  assert.equal(read(edited(plan(), (arr) => { arr[0].nitc.plan = ' \u0001 '; })).plan.auto, true);
});
