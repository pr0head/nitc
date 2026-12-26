// What the panel of the linking says and does, without a page: the box of a throw that can't be
// made, the question about one, an edit and its way back, the pause counted down.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from './fixtures/walk-game.js';
import { pauseHtml, pauseNow, pauseUntil, tickPauses, waitAttr } from '../src/plugins/pause-line.js';
import { tellsPause } from '../src/plugins/plan-check.js';
import { askHtml, brokenHtml, sayHtml } from '../src/plugins/run-html.js';
import { createActs } from '../src/plugins/run-acts.js';
import { virusName } from '../src/plugins/plan-problems.js';
import { leaveOut } from '../src/plugins/plan-ways.js';
import { setRaze } from '../src/plugins/plan-edits.js';
import { openRoute } from '../src/plugins/plan-route.js';
import { linkKey } from '../src/game/link-rules.js';

globalThis.addEventListener ??= () => {};
globalThis.history ??= { pushState() {}, replaceState() {}, back() {} };
const { createFail } = await import('../src/plugins/run-fail.js');

const at = (id, lat, lng, faction = 'res', name = id) => ({ id, name, lat: 55.7 + lat / 1000, lng: 37.6 + lng / 1000, faction, level: 8, resoCount: 8 });
const BAD = '<img src=x onerror=alert(1)>';
const [A, B, C, D] = [at('A', 0, 0), at('B', 0, 10, 'res', BAD), at('C', 8, 5), at('D', 16, 0)];
const tri = (...v) => ({ type: 'polygon', latLngs: v.map(({ lat, lng }) => ({ lat, lng })) });
const line = (...v) => ({ ...tri(...v), type: 'polyline' });
const game = (over = {}) => { const g = createGame({ portals: [A, B, C, D], shapes: [tri(A, B, C)], ...over }); g.turn(g.load()); return g; };

test('a way out has its price beside it, the one its press brings', () => {
  const g = game(), s = g.step(), e = s.todo[0], got = [];
  const fail = createFail({ edit: (change) => got.push(change), look: async () => ({}), items: () => null, askItems: async () => {}, refresh() {}, onChange() {} });
  fail.open(g.now, e);
  const html = fail.html({ input: g.input, now: g.now, s, e });
  assert.match(html, /data-act="out"[^>]*><span>Пропустить<\/span><small>−1 поле<\/small>/);
  assert.equal(leaveOut(g.input, g.now, e).fields, -1);
  assert.ok(!html.includes('<img'));
  fail.press('out', {});
  assert.deepEqual([got.length, fail.isOpen], [1, false]);
});

test('thrown to the wrong portal: the link on the map, the virus by its name, the pause with its button', async () => {
  const S = at('S', 4, -4), T = at('T', 4, 14), g = game({ portals: [A, B, C, S, T], links: [{ a: S, b: T, faction: 'res' }] });
  const s = g.steps().find((x) => x.todo.length), e = s.todo[0], pause = pauseUntil({ why: 'limit', wait: 30_000 });
  const fail = createFail({ edit() {}, look: async () => ({ no: pause }), items: () => new Map(), askItems: async () => {}, refresh() {}, onChange() {} });
  fail.open(g.now, e);
  const show = () => fail.html({ input: g.input, now: g.now, s, e });
  show(); assert.equal(fail.stray, null);
  fail.press('wrong', {}); await null; await null;
  const html = show();
  assert.equal(fail.stray.id, linkKey(S, T));
  assert.match(html, /Нужен вирус JARVIS, в инвентаре нет/);
  assert.match(html, new RegExp(`data-until="${pause.until}"[^>]*>Лимит запросов\\. Повторить можно через (30|29) с<.*data-act="look" data-wait="${pause.until}" disabled>Повторить<`));
  assert.equal(virusName(null), 'вирус');
});

test('«Мешает линк»: «Оставить» in place of a virus or of «Снимут другие» is told of before the edit; of a field nothing is picked about it is all', () => {
  const S = at('S', 4, -4), T = at('T', 4, 14), wide = [at('W1', -9, -9), at('W2', -9, 30), at('W3', 40, 5)], id = linkKey(S, T), log = [];
  const run = (g) => { const s = g.steps().find((x) => x.todo.length), e = s.todo.find((x) => g.now.hurdles.some((h) => h.over.includes(x.id))), fail = createFail({ edit: (change) => log.push(change), keep: (hs, alone) => log.push([hs.map((h) => h.id), alone]), look: async () => ({}), items: () => null, askItems: async () => {}, refresh() {}, onChange: () => log.push('drawn') }); fail.open(g.now, e); const html = fail.html({ input: g.input, now: g.now, s, e }); log.length = 0; return { fail, html }; };
  const over = { portals: [A, B, C, S, T], links: [{ a: S, b: T, faction: 'res' }] }, g0 = game(over), said = setRaze(g0.input, g0.now.hurdles, null);
  let { fail, html } = run(game({ ...over, route: said.route }));
  assert.match(html, /<option value="others" selected>/);
  fail.raze(id, '');
  assert.deepEqual(log[0], [[id], false]); assert.equal(openRoute(log.at(-1).route).raze.size, 0);
  const g = game({ portals: [A, B, C, ...wide], fields: [{ id: 'f', faction: 'res', v: wide }] }), [h] = g.now.hurdles;
  assert.ok(h.field && h.mine);
  ({ fail, html } = run(g));
  assert.match(html, /<option value="ask" selected>Не выбрано</);
  fail.raze(h.id, 'ask'); assert.deepEqual(log, ['drawn']);
  fail.raze(h.id, ''); assert.deepEqual(log, ['drawn', [[h.id], true], 'drawn']); assert.ok(fail.isOpen);
});

test('thrown to the wrong portal: a virus that takes down a link the player keeps says so by its button', async () => {
  const S = at('S', 4, -4), T = at('T', 4, 14), K = at('K', 8, -4, 'res', BAD), g = game({ portals: [A, B, C, S, T, K], links: [{ a: S, b: T, faction: 'res' }, { a: T, b: K, faction: 'res' }] });
  const s = g.steps().find((x) => x.todo.length), e = s.todo.find((x) => g.now.hurdles.some((h) => h.over.includes(x.id))) ?? s.todo[0], fail = createFail({ edit() {}, look: async () => ({}), items: () => new Map(), askItems: async () => {}, refresh() {}, onChange() {} });
  const kept = g.now.hurdles.find((h) => h.id === linkKey(T, K));
  assert.ok(kept);
  const show = (now) => fail.html({ input: g.input, now, s, e }), turn = (on) => ({ ...g.now, hurdles: g.now.hurdles.map((h) => (on && h.id === kept.id ? { ...h, kept: true } : h)).sort((h) => (h.id === kept.id ? 1 : -1)) });
  fail.open(g.now, e); show(turn(false)); fail.press('wrong', {}); await null; await null;
  assert.ok(!/который вы оставили/.test(show(turn(false))));
  const html = show(turn(true));
  assert.equal(fail.stray.id, linkKey(S, T));
  assert.match(html, /<p class="pg-warn">Вирус на «T»\. С ним уйдёт линк, который вы оставили: [^<]*&lt;img[^<]*<\/p>/);
  assert.equal(html.match(/который вы оставили/g).length, 1);
  assert.ok(!html.includes('<img'));
});

test('the pause is counted down where it stands, then the button works again', () => {
  const p = pauseUntil({ why: 'server', wait: 5000 }, 1000);
  assert.deepEqual([pauseNow(p, 1000), pauseNow(p, 5500), pauseNow(p, 6000)], ['Ошибка сервера. Повторить можно через 5 с', 'Ошибка сервера. Повторить можно через 1 с', 'Можно повторить']);
  assert.deepEqual([waitAttr(p, 5999), waitAttr(p, 6000)], [' data-wait="6000" disabled', ' data-wait="6000"']);
  const text = { dataset: { until: '6000', why: 'server' }, textContent: '' }, button = { dataset: { wait: '6000' }, disabled: true };
  const el = { querySelectorAll: (q) => (q === '[data-until]' ? [text] : [button]) };
  tickPauses(el, 3000); assert.deepEqual([text.textContent, button.disabled], ['Ошибка сервера. Повторить можно через 3 с', true]);
  tickPauses(el, 6000); assert.deepEqual([text.textContent, button.disabled], ['Можно повторить', false]);
  assert.match(pauseHtml({ why: '"><b>', until: 0 }), /data-why="&quot;&gt;&lt;b&gt;"/);
});

test('what came of «Проверить ещё раз»: the pause alone goes while the check tells of it, the keys stay named', () => {
  const pause = pauseUntil({ why: 'limit', wait: 30_000 });
  assert.match(sayHtml(pause, true), /^<p class="pg-warn lr-held" role="status"><span data-until/);
  assert.match(sayHtml({ lead: 'Ключи не загрузились', ...pause }), /^<p class="lr-note" role="status">Ключи не загрузились<span class="lr-held">\. <span data-until="\d+"[^>]*>Лимит запросов\. Повторить можно через/);
  assert.equal(sayHtml('<b>'), '<p class="lr-note" role="status">&lt;b&gt;</p>');
  assert.deepEqual([{ state: 'busy', wait: 9 }, { state: 'full', wait: 9 }, { state: 'wait', wait: 9 }, { state: 'busy', wait: 0 }, { state: 'part', wait: 9 }, { state: 'failed', wait: 9 }, null].map(tellsPause), [true, true, true, false, false, false, false]);
});

test('the question about a throw: a portal\'s name is text', () => {
  assert.match(askHtml({ id: 'x', to: { name: 'Альфа' } }), /Линк на «Альфа» не виден на карте\. Кинули\?/);
  assert.match(askHtml({ id: 'x', to: { name: 'Альфа' } }, true), /Линк на «Альфа»: на карте там чужой линк\. Кинули свой\?.*Да, линк есть.*Нет, снять отметку/);
  const html = askHtml({ id: 'x|"y', to: { name: BAD } });
  assert.ok(!html.includes('<img') && html.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(html.includes('data-e="x|&quot;y"'));
  assert.match(brokenHtml(), /План и отметки на месте/);
});

// the plan on screen and the messages, as plans.js and plan-dock.js have them
function acting(g) {
  const t = { flash: null, noticed: [], back: [], retracted: 0 };
  const plan = { id: 'a', shapes: g.shapes, route: null };
  const plans = { active: () => plan, setRoute(route, { shapes }) { Object.assign(plan, { route, shapes }); g.setRoute(route, shapes); } };
  const dock = { say: (slot, what) => { t.flash = what; }, retract() { t.retracted++; t.flash = null; } };
  const keys = { notice: (l) => t.noticed.push(...l.map(([id]) => id)), unnotice: (l) => t.back.push(...l), ask() {} };
  return Object.assign(t, { acts: createActs({ walk: g.walk, plans, dock, keys, recount: () => g.turn(), after: (does) => { does?.(); g.turn(); } }) });
}

test('an edit made at the linking is no news to it; taken back, it is at the step it was', () => {
  const g = game({ shapes: [line(A, B), line(C, D)], links: [] }), t = acting(g);
  const last = () => g.steps().findIndex((s) => !s.done);
  g.press({ e: g.step().todo[0] }); g.turn(); g.go(last());
  const s = g.step(), e = s.todo[0];
  t.acts.edit(g.shapes, leaveOut(g.input, g.now, e).change, 'Линк пропущен');
  assert.equal(g.walk.changed(), false);
  g.turn(null, false, e.id);
  assert.ok(g.step().done); // nothing else to do
  t.flash.button.onClick();
  assert.equal(g.walk.changed(), false);
  g.turn();
  assert.deepEqual([g.step().done, g.step().portal.key, g.step().todo[0].id], [false, s.portal.key, e.id]);
  assert.equal(t.acts.edits, 2);
});

test('«Нет, снять отметку» gives the key back; a virus marked takes «Отменить» of its choice away', () => {
  const g = game({ shapes: [line(A, B)], links: [] }), t = acting(g), e = g.step().todo[0];
  assert.ok(t.acts.press({ e }, g.step(), g.now));
  assert.deepEqual([t.noticed, t.back], [[e.id], []]);
  t.acts.press({ e }, g.step(), g.now); assert.deepEqual(t.back, [e.id]); // pressed again
  t.acts.press({ e }, g.step(), g.now); t.back.length = 0;
  t.acts.answer(e.id, true); assert.deepEqual(t.back, []);
  t.acts.answer(e.id, false); assert.deepEqual([t.back, g.walk.thrown.size], [[e.id], 0]);
  const S = at('S', 4, 5), T = at('T', -4, 5), h = game({ portals: [A, B, S, T], shapes: [line(A, B)], links: [{ a: S, b: T, faction: 'res' }] }), u = acting(h);
  const said = setRaze(h.input, h.now.hurdles, h.now.hurdles[0].ends[0]);
  h.setRoute(said.route, said.shapes); h.turn();
  const i = h.steps().findIndex((s) => s.tasks.some((x) => x.kind === 'virus')); h.go(i);
  u.acts.press({ t: h.step().tasks.find((x) => x.kind === 'virus') }, h.step(), h.now);
  assert.equal(u.retracted, 1);
});

test('thrown but it doesn\'t come out: a link that goes with the virus for another says for which', () => {
  const S = at('S', 4, -4), T = at('T', 4, 14), K = at('K', 8, -4, 'res', BAD), g = game({ portals: [A, B, C, S, T, K], links: [{ a: S, b: T, faction: 'res' }, { a: T, b: K, faction: 'res' }] });
  const [one, two] = g.now.hurdles, t = one.ends.find((p) => p.id === 'T'), s = g.steps().find((x) => x.todo.length), e = g.now.throws.find((x) => two.over.includes(x.id));
  const now = { ...g.now, hurdles: [{ ...one, said: t.key, portal: t }, { ...two, said: undefined, portal: t }] }, fail = createFail({ edit() {}, look: async () => ({}), items: () => new Map(), askItems: async () => {}, refresh() {}, onChange() {} });
  fail.open(now, e); const show = () => fail.html({ input: g.input, now, s, e }); show(); fail.press('reason', { v: 'cross' });
  assert.match(show(), /Уйдёт с вирусом для линка /);
  assert.ok(!show().includes('<img'));
});
