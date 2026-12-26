// What of «Небо» goes to the chat, and what the watching says of itself
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planSteps } from '../src/plugins/plan-steps.js';
import { setRaze } from '../src/plugins/plan-edits.js';
import { blindText, chatFeed, chatLoss, chatLosses, chatQuestion, feedText, groupsOf, lossAdvice, lossTitle, newsTitle, watchText } from '../src/plugins/sky-words.js';
import { coordKey } from '../src/game/link-rules.js';
import { portalAt } from './fixtures/districts.js';
import { randomWar, rng } from './fixtures/random-plans.js';

const AT = new Date(2026, 11, 25, 13, 56).getTime(), link = (p) => (p.id ? `https://x.test/nitc/#p=${p.id}` : '');
const named = (id, name, x, y, faction = 'res') => ({ ...portalAt(id, x, y, { faction }), name });
const A = named('A', 'Кафе', 0, 0), B = named('B', 'Музей', 1000, 0), C = named('C', 'Театр', 500, 900), E = named('E', 'Почта', 500, -300, 'enl'), F = named('F', 'Гидрант', 480, 400, 'enl'), G = named('G', 'Котельная', 200, 420, 'enl');
const count = ({ links = [], fields = [], faction = 'res', route = null, portals = [A, B, C, E, F, G] } = {}) => {
  const input = { shapes: [{ type: 'polygon', color: '#a24ac3', latLngs: [A, B, C].map(({ lat, lng }) => ({ lat, lng })) }], route, thrown: [], faction, advise: true, data: { portals, corners: [], links: links.map(([a, b, f = 'enl']) => ({ id: a.id + b.id, a, b, faction: f })), fields, names: new Map([...portals, ...links.flat().filter((p) => p.lat), ...fields.flatMap((f) => f.v)].map((p) => [coordKey(p), p.name])), wholes: new Map(), sinces: new Map() } };
  return { input, now: planSteps(input) };
};
const say = (now, more = {}) => chatQuestion({ now, group: groupsOf(now, now.hurdles)[0], plan: 'Центр', at: AT, link, ...more });

test('К1: the questions in the words of the plan', () => {
  const { input, now } = count({ links: [[E, F]] });
  const to = now.hurdles[0].portal.id;
  assert.equal(say(now), `План «Центр», 13:56. Линк Enlightened Почта – Гидрант пересёк 1 линк плана.\nСнести: ${to === 'E' ? 'Почта' : 'Гидрант'} https://x.test/nitc/#p=${to}`);
  assert.ok(say(now, { at: 0 }).startsWith('План «Центр». Линк'), 'with no time');
  const others = planSteps({ ...input, route: setRaze(input, now.hurdles, null).route });
  assert.match(say(others), /\nПросим снести: Почта https:\S+ или Гидрант https:\S+$/);
  const mine = count({ links: [[{ ...E, faction: 'res' }, { ...F, faction: 'res' }, 'res']] }).now;
  assert.match(say(mine), /^План «Центр», 13:56\. Мешает линк нашей фракции Почта – Гидрант\. Нужен вирус на (Почта|Гидрант) https:\S+$/);
  const none = count({ links: [[E, F]], faction: null }).now;
  assert.match(say(none), /\nКонцы: Почта https:\S+, Гидрант https:\S+$/);
  const many = count({ links: [[E, F], [E, G]] }).now;
  assert.match(say(many), /^План «Центр», 13:56\. Мешают 2 линка Enlightened, не кинуть \d линк\S* плана\.\nСнести: Почта https:\S+$/);
  const field = count({ fields: [{ id: 'f', faction: 'enl', v: [named('U', 'Угол', -300, -200, 'enl'), named('V', 'Вокзал', 300, -200, 'enl'), named('W', 'Верх', 0, 400, 'enl')] }] }).now;
  assert.match(say(field), /^План «Центр», 13:56\. Мешают линк и поле Enlightened, не кинуть 2 линка плана\.\nСнести: Вокзал https:\S+$/, 'its side is a link');
  const wide = count({ fields: [{ id: 'f', faction: 'enl', v: [named('U', 'Угол', -3000, -2000, 'enl'), named('V', 'Вокзал', 4000, -2000, 'enl'), named('W', 'Верх', 500, 5000, 'enl')] }] }).now;
  assert.match(say(wide), /^План «Центр», 13:56\. Поле Enlightened накрыло порталов: 3, не кинуть 3 линка\.\nСнести: Вокзал https:\S+$/);
  const [f] = wide.hurdles, one = { ...f, under: new Set([coordKey(A)]) };
  assert.match(chatQuestion({ now: wide, group: { hurdles: [one], portal: f.portal }, plan: 'Центр', at: AT, link }), /Поле Enlightened накрыло Кафе, отсюда не кинуть 3 линка\.\nСнести: Вокзал/);
  const bare = count({ portals: [A, B, C], links: [[{ ...E, name: '' }, { ...F, name: '', id: null }]] }).now;
  assert.match(say(bare), /Линк Enlightened портал без имени – портал без имени пересёк 1 линк плана/);
});
test('К1: losses and the feed', () => {
  const p = (x) => ({ id: x.id, name: x.name, lat: x.lat, lng: x.lng });
  assert.equal(chatLoss({ loss: { kind: 'portal', held: true, p: p(A), ids: [1, 2, 3] }, plan: 'Центр', at: AT, link }), 'План «Центр», 13:56. Противник захватил Кафе, упало линков плана: 3. https://x.test/nitc/#p=A');
  assert.equal(chatLoss({ loss: { kind: 'link', ends: [p(A), p(B)] }, plan: 'Центр', at: AT, link }), 'План «Центр», 13:56. Упал линк Кафе – Музей. Кафе https://x.test/nitc/#p=A');
  assert.match(chatLosses({ losses: Array.from({ length: 14 }, () => ({ ends: [p(A), p(B)] })), plan: 'Центр', at: AT }), /^План «Центр», 13:56\. Упало линков плана: 14\. .* и ещё 9$/);
  assert.equal(chatFeed({ rec: { type: 'near', nick: 'ник', what: 'capture', p: p(G), by: p(A), m: 240, at: AT }, plan: 'Центр', link }), '13:56. Противник рядом с планом «Центр»: ник захватил Котельная https://x.test/nitc/#p=G');
});
test('К1: what COMM has named goes with whether the map shows it', () => {
  const p = (x) => ({ id: x.id, name: x.name }), rec = (what, more) => chatFeed({ rec: { type: 'named', what, ends: [p(E), p(F)], at: AT, ...more }, plan: 'Центр', link }).split('\n')[0];
  assert.deepEqual([rec('waits'), rec('missing'), rec('fell')], ['На карте его ещё нет', 'На карте он не появился', 'Он уже упал'].map((x) => `План «Центр», 13:56. COMM сообщает: линк Почта – Гидрант пересёк план. ${x}.`));
  assert.equal(rec('fell', { field: true, ends: [p(E), p(F), p(G)], over: p(A) }), 'План «Центр», 13:56. COMM сообщает: поле Почта – Гидрант – Котельная накрыло Кафе. Оно уже упало.');
});
test('К1: no question, loss or line has coordinates, whatever the plan', () => {
  let n = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const { input } = randomWar(rng(seed));
    for (const faction of ['res', null]) {
      const now = planSteps({ ...input, faction, advise: true });
      for (const group of groupsOf(now, now.hurdles)) {
        const text = chatQuestion({ now, group, plan: 'П', at: seed % 2 ? AT : 0, link });
        assert.doesNotMatch(text, /\d{2}\.\d{3,}|undefined|null|NaN|\[object/);
        assert.match(text, /^План «П»(, 13:56)?\. \S.*[\n ](Снести|Просим снести|Просим применить вирус|Нужен вирус на|Концы)/s);
        n++;
      }
    }
  }
  assert.ok(n > 300, `${n}`);
});
test('К2: a name is text: marks in it stay as they are, a line break doesn\'t', () => {
  const bad = '<img src=x onerror=alert(1)>', { now } = count({ links: [[{ ...E, name: bad + '\nПлан «Чужой»' }, F]] });
  const text = say(now, { plan: '<b>\nЦ' });
  assert.ok(text.includes(bad + ' План «Чужой»'));
  assert.equal(text.split('\n').length, 2);
  assert.ok(chatFeed({ rec: { type: 'near', nick: bad, what: 'raze', p: { id: '1', name: bad }, by: { name: '' }, m: 0, at: AT }, plan: 'Ц', link }).includes(`${bad} снёс ${bad} `));
});
test('the titles of the losses, what is said at another place, the line of the watching', () => {
  const p = { name: 'Кафе', key: 'k' }, q = { name: 'Музей' }, now = { steps: [{ n: 8, done: false, portal: { key: 'k' }, todo: [{ id: 'l' }] }] };
  const taken = { kind: 'portal', key: 'k', held: true, p, ids: [1, 2, 3] }, link1 = { kind: 'link', id: 'l', ends: [p, q] };
  assert.deepEqual([lossTitle(taken), lossAdvice(now, taken)], ['Противник захватил «Кафе», упало линков плана: 3', 'Снести и захватить заново: шаг 8']);
  assert.deepEqual([lossTitle({ ...taken, ids: [] }), lossTitle({ ...taken, held: false })], ['Противник захватил «Кафе»', 'Портал «Кафе» снесли, упало линков плана: 3']);
  assert.deepEqual([lossTitle(link1), lossAdvice(now, link1)], ['Упал линк плана Кафе – Музей', 'Кинуть заново: шаг 8']);
  const { now: war } = count({ links: [[E, F]] }), h = war.hurdles[0];
  assert.equal(newsTitle(war, [{ kind: 'hurdle', h }]), 'Новая помеха: линк Почта – Гидрант пересёк план');
  assert.equal(newsTitle(war, [{ kind: 'hurdle', h }, { kind: 'link', x: link1 }, { kind: 'link', x: link1 }]), 'Новых вопросов в «Небе»: 3');
  assert.equal(newsTitle(war, [{ kind: 'portal', x: { ...taken, ids: new Map([[1, []], [2, []]]) } }]), 'Противник захватил «Кафе», упало линков плана: 2');
  const w = (more, partly) => watchText({ state: 'on', at: AT, since: AT - 1000, ...more }, { partly }, AT + 23_000);
  assert.deepEqual([w({}), w({}, true), w({ at: AT - 200_000, since: 0 }), w({ at: 0 }), w({ at: AT + 22_000 })], ['● Слежу · 20 с назад', '● Слежу · 20 с назад, проверено не всё', '● Слежу · 4 мин назад', '● Слежу', '● Слежу · только что']);
  assert.equal(w({ state: 'held', held: { why: 'limit', until: AT + 48_000 } }), 'Пауза: лимит запросов. Продолжу через 25 с');
  assert.equal(w({ state: 'held', held: { why: 'network', until: AT + 23_000 + 120_000 } }), 'Пауза: нет связи. Повторю через 2 мин');
  assert.deepEqual(['network', 'server'].map((why) => w({ state: 'held', held: { why, until: 0 } })), ['Пауза: нет связи. Пробую снова', 'Пауза: ошибка сервера. Пробую снова']);
  assert.equal(w({ state: 'stopped', stopped: { at: AT, why: 'hour' } }), 'Слежение остановлено в 13:56');
  assert.equal(w({ state: 'stopped', stopped: { at: AT, why: 'other' } }), 'Слежение уже идёт в другой вкладке. Остановите его там или закройте её');
  assert.equal(w({ state: 'stopped', stopped: { at: AT, why: 'legal' } }), 'Слежение остановлено: примите условия Netgress');
  assert.equal(w({ state: 'stopped', stopped: { at: AT, why: 'denied' } }), 'Слежение остановлено: сервер отклонил запрос');
  // the caution of the first minute
  const young = (s, more) => w({ state: 'held', at: 0, held: { why: 'young', until: AT + 23_000 + s * 1000 }, ...more });
  assert.deepEqual([young(3), young(49), young(20, { at: AT })], ['Включаю слежение…', 'Начну через 49 с: бережём лимит запросов', 'Продолжу через 20 с: бережём лимит запросов']);
  // as of when all of the plan's place is known: with COMM's word, or by the map alone
  const of = (known, trusted, partly) => watchText({ state: 'on', at: AT + 22_000, since: AT, trusted }, { known, partly }, AT + 23_000);
  assert.deepEqual([of(AT, true), of(AT, false), of(AT - 17 * 60_000, false), of(AT - 180 * 60_000, false), of(0, false, true), of(0, true, true)], ['● Слежу · 20 с назад', '● Слежу · карта: 20 с назад', '● Слежу · карта: 17 мин назад', '● Слежу · карта: 3 ч назад', '● Слежу, проверено не всё', '● Слежу · только что, проверено не всё']);
  assert.deepEqual([blindText(3.2 * 60_000), blindText(178 * 60_000)], ['COMM пока не показала линков другой фракции: новые помехи ищем по карте, до 4 мин', 'COMM пока не показала линков другой фракции: новые помехи ищем по карте, до 3 ч']);
  assert.equal(w({ state: 'off' }), null);
  assert.equal(feedText({ type: 'named', what: 'fell', field: true, ends: [p, q, p], over: p }), 'COMM сообщает: поле Кафе – Музей – Кафе накрыло «Кафе». Оно уже упало');
});
