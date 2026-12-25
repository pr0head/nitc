import test from 'node:test';
import assert from 'node:assert/strict';
import { checkText, clearText, createPlanCheck, pauseText } from '../src/plugins/plan-check.js';

const portal = (n) => ({ key: 'p' + n, lat: 0, lng: n });
const load = (w, e, more) => ({ bbox: { s: -1, n: 1, w, e }, portals: [], links: [], fields: [], ...more });
const turn = () => new Promise((ok) => setImmediate(ok));

function setup(over = {}) {
  const t = { now: new Date(2026, 0, 1, 14, 5).getTime(), log: [], stockAt: -Infinity, wait: 0, keysWait: 0, agent: { faction: 'res', level: 8 }, want: { keys: true, cards: [], items: false }, zone: () => ({ status: 'ready', data: load(-1, 9) }) };
  Object.assign(t, over);
  t.plan = { id: 'a', ring: [], portals: [portal(0), portal(5)] };
  t.check = createPlanCheck({
    zone: async (points, options) => { t.log.push(options.refresh ? 'zone!' : 'zone'); return t.zone(points, options); },
    recount: () => {}, wants: () => t.want,
    keys: { reload: async () => { t.log.push('keys'); if (!t.keysFail) t.stockAt = t.now; }, stock: () => (t.stockAt > 0 ? { at: t.stockAt } : null), wait: () => t.keysWait },
    cards: async (ids, signal, again) => { t.log.push((again ? 'cards! ' : 'cards ') + ids); return t.cardsFail ? 0 : ids.length; },
    items: async () => { t.log.push('items'); if (t.itemsFail) throw new Error('down'); },
    pause: { remaining: () => t.wait, canStart: () => !t.wait, note() {}, why: () => (t.wait ? t.why ?? 'limit' : null) },
    agent: () => t.agent, who: async () => { t.log.push('me'); if (t.me) t.agent = t.me; else throw new Error('down'); }, shownAt: () => t.now - 4 * 60_000, onChange() {}, now: () => t.now,
  });
  t.go = async (o) => { const on = t.check.look(t.plan, o); for (let i = 0; i < 5; i++) await turn(); return on; };
  t.status = () => t.check.status(t.plan);
  t.says = () => [checkText(t.status()), clearText(t.status())];
  return t;
}

test('each state and its words, with no problems found', async () => {
  const t = setup();
  assert.deepEqual(t.says(), ['План ещё не проверен', 'Среди загруженного проблем нет']);
  const on = t.go();
  assert.deepEqual(t.says(), ['Проверяю план…', 'Среди загруженного проблем нет']);
  await on;
  assert.deepEqual(t.says(), ['Проверено в 14:05', 'Проблем нет, план можно построить одному']);
  t.now += 119_000;
  assert.equal(clearText(t.status()), 'Проблем нет, план можно построить одному');
  t.now += 1000;
  assert.deepEqual(t.says(), ['Проверено в 14:05', 'На 14:05 проблем не было']);

  const lacks = [[{ keysFail: true }, 'об инвентаре'], [{ cardsFail: true, want: { keys: true, cards: [1], items: false } }, 'о порталах'],
    [{ itemsFail: true, want: { cards: [], items: true } }, 'об инвентаре'], [{ agent: null }, 'о вашей фракции'], [{ agent: { faction: 'res', level: 0 } }, 'о вашем уровне'],
    [{ keysFail: true, itemsFail: true, cardsFail: true, want: { keys: true, cards: [1], items: true } }, 'об инвентаре, о порталах']];
  for (const [over, what] of lacks) {
    const one = setup(over);
    await one.go();
    assert.deepEqual(one.says(), [`Проверено не всё: нет данных ${what}`, 'Среди загруженного проблем нет']);
  }
  const failed = setup({ zone: () => ({ status: 'failed' }) });
  await failed.go();
  assert.deepEqual(failed.says(), ['Проверить не удалось. Показаны данные на 14:01', 'Среди загруженного проблем нет']);
  const rate = setup({ wait: 39_500, zone: () => ({ status: 'rate', wait: 39_500 }) });
  await rate.go();
  assert.deepEqual(rate.says(), ['Лимит запросов. Повторить можно через 40 с', 'Среди загруженного проблем нет']);
  assert.deepEqual(rate.log, ['zone']);
  rate.wait = 0;
  assert.equal(rate.says()[0], 'Проверить не удалось. Показаны данные на 14:01');
  const pages = setup({ keysFail: true, keysWait: 50_000 });
  await pages.go();
  assert.deepEqual([pages.status().state, pages.says()[0]], ['wait', 'Лимит запросов. Повторить можно через 50 с']);
  // a failure is told as what it is, while it may not be asked again and after that
  for (const [why, text] of [['server', 'Ошибка сервера'], ['network', 'Нет связи с сервером']]) {
    const t = setup({ why, wait: 30_000, zone: () => ({ status: 'failed', wait: 30_000, why }) });
    await t.go();
    assert.deepEqual([t.says()[0], t.log], [`${text}. Повторить можно через 30 с`, ['zone']]);
    t.wait = 0;
    assert.equal(t.says()[0], `${text}. Показаны данные на 14:01`);
    assert.equal(pauseText({ why, wait: 100_000 }), `${text}. Повторить можно через 2 мин`);
  }
});

test('a part of the zone; what the map shows later completes it, a cut load does not', async () => {
  const t = setup({ zone: () => ({ status: 'incomplete' }) });
  await t.go();
  t.check.seen(load(-1, 1));
  assert.deepEqual(t.says(), ['Проверено не всё: 1 портал плана из 2. Остальные увидим, когда карта покажет эти места', 'Среди загруженного проблем нет']);
  t.check.seen(load(-1, 9, { truncated: { fields: true } }));
  t.check.seen(load(-1, 9, { lod: { min_link_length_m: 300 } }));
  assert.equal(t.status().seen, 1);
  t.check.seen(load(4, 6));
  assert.equal(t.status().state, 'full');
});

test('by itself once in two minutes, a failed one too; at a step in ten; at once for a portal it has not asked of', async () => {
  for (const over of [{}, { zone: () => ({ status: 'failed' }) }]) {
    const t = setup(over);
    assert.equal(await t.go(), true);
    t.now += 119_000;
    assert.equal(await t.go(), false);
    assert.equal(await t.go({ hand: true }), true);
    assert.equal(t.log.filter((x) => x === 'zone!').length, 1);
    t.now += 121_000;
    assert.equal(await t.go({ step: true }), false);
    assert.equal(await t.go(), true);
    t.now += 1000;
    t.plan = { ...t.plan, portals: [...t.plan.portals, portal(20)] };
    assert.equal(await t.go(), true);
    assert.equal(await t.go(), false);
    t.now += 601_000;
    assert.equal(await t.go({ step: true }), true);
  }
});

test('by hand the cards are read anew too', async () => {
  const t = setup({ want: { cards: [1, 2] } });
  await t.go(); await t.go({ hand: true });
  assert.deepEqual(t.log, ['zone', 'cards 1,2', 'zone!', 'cards! 1,2']);
});

test('left halfway it is dropped and does not count; another plan starts anew', async () => {
  let open;
  const t = setup({ zone: () => new Promise((ok) => { open = ok; }) });
  t.check.look(t.plan);
  await turn();
  t.check.stop();
  open({ status: 'ready', data: load(-1, 9) });
  await turn();
  assert.equal(t.status().state, 'none');
  assert.deepEqual(t.log, ['zone']);
  t.zone = () => ({ status: 'ready', data: load(-1, 9) });
  assert.equal(await t.go(), true);
  assert.equal(t.status().state, 'full');
  t.plan = { ...t.plan, id: 'b' };
  assert.equal(t.status().state, 'none');
  assert.equal(await t.go(), true);
});

test('asked again halfway the first one is dropped: its requests are called off, its answer is nobody\'s', async () => {
  const signals = [], answers = [];
  const t = setup({ zone: (points, { signal }) => new Promise((ok) => { signals.push(signal); answers.push(ok); }) });
  t.check.look(t.plan);
  await turn();
  t.check.look(t.plan, { hand: true });
  await turn();
  assert.deepEqual(signals.map((s) => s.aborted), [true, false]);
  answers[0]({ status: 'failed' });
  await turn();
  assert.equal(t.status().state, 'busy');
  answers[1]({ status: 'ready', data: load(-1, 9) });
  for (let i = 0; i < 5; i++) await turn();
  assert.equal(t.status().state, 'full');
});

test('whose the agent is came later: the check is not whole, and runs again', async () => {
  const t = setup({ agent: null });
  await t.go();
  t.agent = { faction: 'enl', level: 5 };
  assert.equal(t.status().state, 'part');
  assert.equal(await t.go(), true);
  assert.equal(t.status().state, 'full');
});

test('whose the agent is is asked for by the check, and it is whole then', async () => {
  const t = setup({ agent: null, me: { faction: 'res', level: 8 }, want: { cards: [] } });
  await t.go();
  assert.deepEqual([t.log, t.status().state], [['me', 'zone'], 'full']);
  const held = setup({ agent: null, wait: 1000, zone: () => ({ status: 'rate' }) });
  await held.go();
  assert.deepEqual(held.log, ['zone']);
});

test('the keys loaded since by hand are not missing any more', async () => {
  const t = setup({ keysFail: true });
  await t.go();
  assert.equal(t.says()[0], 'Проверено не всё: нет данных об инвентаре');
  t.stockAt = t.now + 5000;
  assert.equal(t.says()[0], 'Проверено в 14:05');
});

test('a whole check in a pause: when it may be repeated', async () => {
  const t = setup();
  await t.go();
  t.wait = 39_000;
  assert.deepEqual([t.says()[0], t.status().wait], ['Проверено в 14:05. Лимит запросов. Повторить можно через 39 с', 39_000]);
});

test('no request by hand while the limit holds', async () => {
  const t = setup();
  t.wait = 1000;
  assert.equal(await t.go({ hand: true }), false);
  assert.deepEqual(t.log, []);
});
