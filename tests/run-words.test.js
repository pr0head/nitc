import test from 'node:test';
import assert from 'node:assert/strict';
import { planSteps } from '../src/plugins/plan-steps.js';
import { setRaze } from '../src/plugins/plan-edits.js';
import { virusName } from '../src/plugins/plan-problems.js';
import { coordKey } from '../src/game/link-rules.js';
import { lossTitle } from '../src/plugins/sky-words.js';
import { backWords, badOf, badText, flipWords, jobWords, lateText, nextText, offWords, roundText, thingName, throwWords } from '../src/plugins/run-words.js';

const at = (id, lat, lng, faction = 'res', resoCount = 8, name = id) => ({ id, name, lat: 55.7 + lat / 1000, lng: 37.6 + lng / 1000, faction, level: faction === 'neu' ? 0 : 8, resoCount });
const line = (a, b, step) => ({ type: 'polyline', latLngs: [a, b].map(({ lat, lng }) => ({ lat, lng })), nitc: { dir: [1], ...(step && { step: [step] }) } });
const world = (portals, links = [], fields = []) => ({ portals, corners: [], links: links.map(([a, b, faction = 'res']) => ({ id: a.id + b.id, a, b, faction })), fields, names: new Map(portals.map((p) => [coordKey(p), p.name])), whole: () => 1 });
const count = (shapes, data, over = {}) => { const input = { shapes, faction: 'res', data, ...over }; return { input, now: planSteps(input) }; };
const jobs = (now, virus) => now.steps.flatMap((s) => s.tasks).map((t) => { const { text, sub } = jobWords(t, now, virus); return [text, sub]; });
const [A, B, C] = [at('Кафе', 0, 0), at('Гараж', 0, 10), at('Аптека', 8, 5)];

test('a portal to take: grey, the enemy\'s, ours with too few resonators', () => {
  const grey = { ...A, faction: 'neu', level: 0, resoCount: 0 }, enemy = { ...B, faction: 'enl' }, few = { ...C, resoCount: 5 };
  const { now } = count([line(grey, enemy), line(enemy, few)], world([grey, enemy, few]));
  assert.deepEqual(jobs(now).sort(), [['Захватить портал, поставить 8 резонаторов', ''], ['Поставить 8 резонаторов (сейчас 5)', ''], ['Снести и захватить портал, поставить 8 резонаторов', '']]);
});

test('a portal to take down or flip: what falls with it, how many throws are free then, the virus by the side', () => {
  const X = at('X', 4, 5, 'enl'), Y = at('Y', -4, 5, 'enl'), it = [line(A, B)];
  const { now } = count(it, world([A, B, X, Y], [[X, Y, 'enl']]));
  assert.match(jobs(now)[0].join(' | '), /^Снести портал \| Упадёт линк «[XY]» – «[XY]», освободится линков плана: 1$/);
  const [S, T] = [at('S', 4, 5), at('T', -4, 5)], { input, now: own } = count(it, world([A, B, S, T], [[S, T]]));
  const said = planSteps({ ...input, ...setRaze(input, own.hurdles, own.hurdles[0].ends[0]) });
  assert.match(jobs(said, virusName('res'))[0].join(' | '), /^Применить вирус JARVIS \| Упадёт линк «[ST]» – «[ST]», освободится линков плана: 1$/);
  assert.equal(virusName('enl'), 'вирус ADA');
});

test('keys: how many and for which steps; said by the player; not in the inventory', () => {
  const { now } = count([line(A, B, 1), line(C, B, 2)], world([A, B, C]), { stock: () => 0 });
  const t = now.steps.flatMap((s) => s.tasks).find((x) => x.kind === 'keys'), at = now.steps.filter((s) => s.links.length).map((s) => s.n);
  assert.deepEqual(jobWords(t, now), { text: 'Взять 2 ключа', sub: `Пригодятся на шагах ${at.join(', ')}` });
  assert.equal(jobWords({ ...t, mark: 'hand' }, now).sub, 'отмечено вами, ждём инвентарь');
  // up to three steps by their numbers, of more the first alone
  const many = (n) => ({ steps: Array.from({ length: n }, (_, i) => ({ n: 5 + i, todo: [{ id: 'e' + i }] })) }), keys = (n) => jobWords({ kind: 'keys', count: n, of: Array.from({ length: n }, (_, i) => 'e' + i) }, many(n)).sub;
  assert.deepEqual([1, 3, 4, 64].map(keys), ['Пригодится на шаге 5', 'Пригодятся на шагах 5, 6, 7', 'Пригодятся с шага 5', 'Пригодятся с шага 5']);
  assert.deepEqual(jobWords(t, now, '', true), { text: 'Взять 2 ключа', sub: 'Отметка снята: в инвентаре ключей не хватает', bad: true });
});

test('a throw: its length and fields, or what is in the way', () => {
  const { now } = count([line(A, B, 1), line(B, C, 2), line(C, A, 3)], world([A, B, C])), last = now.throws.at(-1);
  assert.match(throwWords(now.throws[0], now, false).sub, /^\d+ м$/);
  assert.match(throwWords(last, now, false).sub, /м, \+1 поле$/);
  assert.equal(throwWords(last, now, true, 'map').sub.endsWith('линк стоит'), true);
  assert.equal(throwWords(last, now, true, 'hand').sub, 'отмечено вами, ждём карту');
  assert.equal(throwWords(last, now, true, 'sure').sub, 'отмечено вами, на карте не виден');
  const [S, T] = [at('S', 4, 5), at('T', -4, 5)], { now: own } = count([line(A, B)], world([A, B, S, T], [[S, T]]));
  const said = throwWords(own.throws[0], own, false);
  assert.ok(said.bad);
  assert.match(said.sub, /^Мешает ваш линк «[ST]» – «[ST]»$/);
  // under a field closed two steps before
  const D = at('Музей', 2, 5), { now: under } = count([line(A, B, 1), line(C, A, 2), line(C, B, 2), line(D, A, 3)], world([A, B, C, D]));
  const e = under.throws.find((x) => x.from.key === under.total.bad[0]?.e.from.key);
  assert.match(badText(badOf(under, e)), /^портал накроет поле шага \d$/);
});

test('a portal with no name, a corner with no portal: no bare coordinates', () => {
  const nameless = { ...B, name: '' }, { now } = count([line(A, nameless)], world([A, nameless]));
  assert.equal(throwWords(now.throws[0], now, false).text, 'Кинуть на портал без имени');
  const { now: bare } = count([line(A, at('Z', 3, 17))], world([A])); // seen in no test before
  assert.equal(throwWords(bare.throws[0], bare, false).text, 'Кинуть на вершину без портала');
});

test('the ways out: a price for one there is, a reason for one there isn\'t', () => {
  const to = { name: 'Кафе' }, change = {};
  assert.deepEqual(offWords({ change, fields: 0 }), { text: 'Отложить на конец', price: 'поля целы' });
  assert.deepEqual(offWords({ change, fields: -2, behind: { n: 7 } }), { text: 'Отложить, после шага 7', price: '−2 поля' });
  assert.deepEqual(['last', 'cover', 'other'].map((why) => offWords({ why, to, n: 4 }).no),
    ['Откладывать некуда: дальше шагов нет', 'Отложить нельзя: на шаге 4 портал накроет поле', 'Отложить нельзя: тогда не кинуть линк на «Кафе»']);
  assert.deepEqual(backWords({ change, fields: -1 }, { to }), { text: 'Кинуть с «Кафе»', price: '−1 поле' });
  for (const why of ['slots', 'range', 'covered', 'cover', 'other']) assert.match(backWords({ why, to, n: 2 }, { to }).no, /^С «Кафе» не кинуть: [^:]+$/);
  assert.deepEqual([flipWords({ fields: 0, fall: 3 }, to), flipWords({ fields: 1, fall: 0 }, to).price], [{ text: 'Вирус на «Кафе»', price: 'упадёт линков плана: 3, поля целы' }, '+1 поле']);
  assert.equal(lateText([1, 2]), '. В конце то, что сейчас не кинуть: 2 линка');
});

test('the step after: its portal and how far it is; at the same portal it is said so', () => {
  const p = (q) => ({ ...q, key: coordKey(q) });
  assert.match(nextText(p(A), p(B)), /^Дальше: Гараж, \d+ м$/);
  assert.equal(nextText(p(A), p({ ...A })), 'Дальше: здесь же');
});

test('a link on the map is named the same way round everywhere', () => {
  const said = 'линк «Кафе» – «Гараж»', X = { ...A, key: coordKey(A) }, Y = { ...B, key: coordKey(B) };
  for (const ends of [[X, Y], [Y, X]]) {
    assert.equal(thingName({ ends }), said);
    assert.equal(roundText({ links: [ends] }), `Порядок обходит ${said}, а его больше нет`);
    assert.equal(lossTitle({ kind: 'link', ends }), 'Упал линк плана Кафе – Гараж');
  }
});
