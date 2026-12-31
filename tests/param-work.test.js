import test from 'node:test';
import assert from 'node:assert/strict';
import { createDrawBook } from '../src/plugins/draw-book.js';
import { createParamWork } from '../src/plugins/param-work.js';
import { compareText, doneText, errorText, lostText, moreText, nestMore, nestText, notesText, sameText, scaleText, staleText, sumText } from '../src/plugins/param-words.js';
import { removeLinks } from '../src/plugins/draw-links.js';
import { figures } from '../src/plugins/plan-figures.js';
import { recalc } from '../src/plugins/plan-recalc.js';
import { KINDS } from '../src/plugins/plan-types.js';
import { emptyRecipe, recipeReader } from '../src/plugins/plan-recipe.js';
import { planSteps } from '../src/plugins/plan-steps.js';
import { autoName, isDayName, revOf, sideIds } from '../src/plugins/plan-format.js';
import { coordKey } from '../src/game/link-rules.js';
import { inRing } from '../src/plugins/ring.js';
import { district } from './fixtures/districts.js';
import { middle } from './fixtures/calc-run.js';
import { createWorld } from './fixtures/tabs.js';

const D = district({ n: 30, side: 1500, seed: 5, neutral: 0 });
const tick = () => new Promise((done) => setImmediate(done));

// a star worked out in a tab. hold: the calculations wait for land()
async function open({ type = 'star', said = {} } = {}) {
  const world = createWorld(), t = world.openNew(), { plans, bus } = t, byKey = new Map(D.portals.map((p) => [coordKey(p), p]));
  const book = createDrawBook({ plans, portals: () => D.portals, at: (p) => byKey.get(coordKey(p)), save: (s) => bus.emit('drawChanged', s), settled() {} });
  bus.on('drawLoad', (s) => book.load(s));
  bus.on('routeChanged', () => book.take(plans.active()?.shapes ?? []));
  const u = { world, t, plans, book, said: [], thrown: [], error: null, runs: 0, clock: 1_800_000_000_000, waits: [], timers: [], recipe: recipeReader(plans.active, () => D.portals),
    get plan() { return plans.active(); },
    async land() { for (const fn of u.timers.splice(0)) fn(); for (const go of u.waits.splice(0)) go(); await tick(); await tick(); },
    all: () => structuredClone({ shapes: u.plan.shapes, route: u.plan.route ?? null, area: u.plan.area, name: u.plan.name }),
    others: () => D.portals.filter((p) => u.plan.shapes.some((s) => s.latLngs.some((q) => coordKey(q) === coordKey(p))) && coordKey(p) !== coordKey(u.recipe().base[0])),
  };
  let running = null;
  const calc = { get state() { return running && { phase: 'count', since: 0, progress: 0 }; },
    stop() { running?.(null); running = null; },
    start(input) {
      calc.stop(); u.runs++; u.input = input;
      return new Promise((done) => { running = done; u.waits.push(() => { if (running !== done) return; running = null; done(u.error ? { error: u.error } : recalc({ ...input, data: u.data ?? D, faction: 'res', at: ++u.clock })); }); });
    } };
  u.work = createParamWork({ plan: plans.active, recipe: u.recipe, book, calc, facts: () => ({ thrown: u.thrown, tasks: new Map(), color: '#a24ac3' }), onChange() {}, seen: (it) => plans.setSeen(it),
    say: (text, more) => text && u.said.push([text, !!more?.undo]), later: (fn) => { u.timers.push(fn); return fn; }, never: (fn) => { u.timers = u.timers.filter((f) => f !== fn); } });
  plans.startTyped(type, emptyRecipe(type, { ring: D.ring, base: type === 'star' ? [middle(D)] : [], ...said }));
  u.work.run({ what: 'План рассчитан' });
  await u.land();
  assert.ok(u.plan.shapes.length, JSON.stringify(u.work.error));
  return u;
}

test('a changed parameter is worked out by itself, the numbers told are those of «Шаги»', async () => {
  const u = await open(), first = u.all();
  assert.match(u.said[0][0], /^План рассчитан\. Полей: \d+$/);
  const p = u.others()[0];
  u.work.change('Портал возвращён', { ...u.recipe(), out: [p] }, `Портал «${p.name}» исключён`);
  assert.equal(u.runs, 1, 'not before the player has stopped changing');
  assert.deepEqual(u.plan.area.out.map(coordKey), [coordKey(p)], 'but it is in the plan');
  await u.land();
  const now = planSteps({ shapes: u.plan.shapes, route: u.plan.route, thrown: [], faction: 'res', data: D });
  assert.match(u.said.at(-1)[0], new RegExp(`исключён\\. Полей.* ${now.total.fields}$`));
  assert.equal(u.said.at(-1)[1], true);
  assert.equal(now.total.bad.length, 0);
  assert.equal(u.work.undo(), false);
  u.book.undo();
  assert.deepEqual(u.all(), first);
});

test('changes close together are worked out once and undone at once', async () => {
  const u = await open(), first = u.all(), [a, b] = u.others();
  u.work.change('m', { ...u.recipe(), out: [a] }, 'раз');
  u.work.change('m', { ...u.recipe(), out: [a, b] }, 'два');
  await u.land();
  assert.equal(u.runs, 2);
  u.book.undo();
  assert.deepEqual(u.all(), first);
});

test('a plan edited by hand is not replaced unasked: a parameter changed is compared at once, «Оставить» takes it back, «Применить» replaces the drawing, one undo returns all', async () => {
  const u = await open(), e = planSteps({ shapes: u.plan.shapes, route: null, thrown: [], faction: 'res', data: D }).plan.links[3];
  u.book.edit('Удалённое возвращено', removeLinks(u.plan.shapes, new Set([e.id])));
  const edited = u.all(), told = u.said.length, [a] = u.others();
  u.work.change('Способ прежний', { ...u.recipe(), way: 'wheel' });
  await u.land();
  assert.ok(u.work.ask);
  assert.deepEqual([u.work.edits, u.work.changed, u.plan.shapes], ['links', true, edited.shapes], 'nothing changes before the answer');
  // another one while it is asked, and both go back
  u.work.change('Портал возвращён', { ...u.recipe(), out: [a] });
  assert.equal(u.work.ask, null);
  await u.land();
  assert.ok(u.work.ask);
  u.work.keep();
  assert.deepEqual([u.work.ask, u.work.changed, u.all()], [null, false, edited]);
  u.work.change('Способ прежний', { ...u.recipe(), way: 'wheel' }); await u.land();
  u.work.apply();
  assert.notDeepEqual(u.plan.shapes, edited.shapes);
  assert.deepEqual([u.work.edits, u.work.changed, u.said.length], [null, false, told], 'what is in sight is not told');
  assert.equal(u.book.undo(), 'Способ прежний');
  assert.deepEqual(u.all(), edited);
  // «Пересчитать» is a step of its own, and to leave it as it is changes nothing
  u.work.run(); await u.land();
  assert.ok(u.work.ask); u.work.keep();
  assert.deepEqual(u.all(), edited);
  u.work.run(); await u.land(); u.work.apply();
  assert.equal(u.book.undo(), 'План возвращён');
  assert.deepEqual(u.all(), edited);
  // no answer came: the parameter stays, and the panel says what the drawing is by
  u.error = { code: 'load', why: 'network', wait: 0 };
  u.work.change('Способ прежний', { ...u.recipe(), way: 'wheel' }); await u.land();
  assert.match(staleText(u.work.edits, u.work.changed), /по прежним параметрам/);
  u.error = null; u.work.again(); await u.land(); u.work.keep();
  assert.deepEqual(u.all(), edited);
});

test('a nest of a version before: its zone goes round its tops, «Связать вершины» is compared at once and applied in one step', async () => {
  const u = await open({ type: 'nest', said: { base: D.portals.slice(0, 2), tie: false } });
  u.plan.area = null; u.plan.route = null; u.plan.shapes = u.plan.shapes.map(({ nitc, ...s }) => s);
  u.book.take(u.plan.shapes);
  const old = u.all(), was = figures(planSteps({ shapes: old.shapes, route: null, thrown: [], faction: 'res', data: D }), u.recipe());
  assert.ok(u.recipe().ring);
  assert.deepEqual([u.work.edits, u.work.changed], ['old', false]);
  u.work.change('Вершины как были', { ...u.recipe(), tie: true }); await u.land();
  const { lines } = compareText(u.work.ask.result);
  assert.match(lines[0], new RegExp(`^Слоёв: ${was.layers} → \\d+\\. Полей: ${was.fields} → \\d+$`));
  assert.ok(u.work.ask.result.stats.fields > was.fields);
  u.work.keep(); assert.deepEqual(u.all(), old, 'no trace of it');
  u.work.change('Вершины как были', { ...u.recipe(), tie: true }); await u.land(); u.work.apply();
  assert.deepEqual([u.work.edits, u.work.changed, !!u.plan.area.ring], [null, false, true]);
  u.book.undo(); assert.deepEqual(u.all(), old);
});

test('a nest is told by its layers and their size', () => {
  assert.equal(nestText({ layers: 8, sizes: [21.4, 28.9], skipped: 0 }), 'Слоёв: 8 · от 21 до 29 км²');
  assert.equal(nestText({ layers: 3, sizes: [0.004, 1.26], skipped: 2 }), 'Слоёв: 3 · от 0,01 до 1,3 км² · пропущено линков: 2');
  assert.equal(nestText({ layers: 1, sizes: [0.42, 0.42], skipped: 0 }), 'Слоёв: 1 · 0,42 км²');
  assert.equal(nestText({ layers: 0, sizes: null, skipped: 0 }), 'Слоёв: 0');
});

test('П5: «Отменить» stops a calculation: of a parameter the parameter goes back too, of «Пересчитать» nothing else', async () => {
  const u = await open(), first = u.all(), [a] = u.others();
  u.work.change('Портал возвращён', { ...u.recipe(), out: [a] }, 'x');
  for (const fn of u.timers.splice(0)) fn(); // begun, not finished
  assert.ok(u.work.busy);
  assert.equal(u.work.undo(), false);
  assert.equal(u.book.undo(), 'Портал возвращён');
  await u.land();
  assert.deepEqual(u.all(), first);
  u.work.run();
  assert.equal(u.work.undo(), true);
  await u.land();
  assert.deepEqual([u.work.busy, u.all()], [null, first]);
});

test('П8: the plan, its steps or what is thrown changed while it was worked out: the result is dropped and it is said', async () => {
  for (const spoil of [(u) => u.plans.setRoute({ at: [{ ...middle(D) }], start: 0 }), (u) => { u.thrown = [planSteps({ shapes: u.plan.shapes, route: null, faction: 'res', data: D }).plan.links[0].id]; },
    (u) => u.book.edit('m', removeLinks(u.plan.shapes, new Set([planSteps({ shapes: u.plan.shapes, route: null, faction: 'res', data: D }).plan.links[0].id])))]) {
    const u = await open();
    u.work.change('m', { ...u.recipe(), way: 'wheel' }, 'Теперь колесо');
    for (const fn of u.timers.splice(0)) fn();
    spoil(u);
    const now = u.all();
    await u.land();
    assert.deepEqual(u.all(), now);
    assert.deepEqual(u.work.error, { code: 'changed' });
    assert.match(errorText(u.work.error).text, /План изменился/);
  }
});

test('nothing comes of it: the drawing is as it was, the parameter stays, it can be tried again; the panel closed stops all', async () => {
  const u = await open(), first = u.all(), [a] = u.others();
  u.error = { code: 'load', why: 'network', wait: 0 };
  u.work.change('m', { ...u.recipe(), out: [a] }, 'Портал исключён');
  await u.land();
  assert.deepEqual([u.work.error.code, u.plan.shapes], ['load', first.shapes]);
  assert.equal(u.plan.area.out.length, 1);
  assert.equal(u.work.changed, true);
  u.error = null;
  u.work.again(); await u.land();
  assert.equal(u.work.error, null);
  assert.equal(u.input.refresh, true);
  u.book.undo();
  assert.deepEqual(u.all(), first, 'it went into the entry of the parameter');
  u.work.change('m', { ...u.recipe(), out: [a] }, 'x');
  u.work.close(); await u.land();
  assert.deepEqual([u.plan.shapes, u.work.changed, u.work.edits], [first.shapes, true, null]);
  assert.match(staleText(null, true), /по прежним параметрам/);
});

test('the anchors picked anew are the same ones: they are in the plan again, nothing is out of date', async () => {
  const u = await open({ type: 'nest' }), first = u.all();
  assert.equal(u.plan.area.base.filter((p) => p.auto).length, 2);
  u.work.change('Основание прежнее', { ...u.recipe(), base: [] }, 'Основание подобрано заново');
  await u.land();
  assert.deepEqual([u.plan.area, u.plan.shapes, u.work.changed], [first.area, first.shapes, false]);
  u.book.undo();
  assert.deepEqual(u.all(), first);
});

test('marks would go: it asks, for a parameter too; the answer goes into the step of the parameter', async () => {
  const u = await open({ type: 'nest', said: { base: D.portals.slice(0, 2) } }), first = u.all();
  u.thrown = planSteps({ shapes: u.plan.shapes, route: null, thrown: [], faction: 'res', data: D }).steps.flatMap((s) => s.todo).slice(0, 18).map((e) => e.id);
  u.work.change('Основание прежнее', { ...u.recipe(), base: [u.recipe().base[0], D.portals[5]] }, 'Основание изменено');
  await u.land();
  assert.ok(u.work.ask, JSON.stringify([u.work.error, u.said.at(-1), u.runs]));
  const { result } = u.work.ask, { lines } = compareText(result);
  assert.ok(result.lost.marks > 0);
  assert.ok(lines.includes(`Отметок пропадёт: ${result.lost.marks}`), lines.join('\n'));
  u.work.apply();
  u.book.undo();
  assert.deepEqual(u.all(), first);
});

// a type that can be refused so
const typeOf = (code) => Object.keys(KINDS).find((type) => KINDS[type].refusals?.[code]) ?? 'star';
test('the words: numbers, the comparison, every refusal has a text of its own', async () => {
  const u = await open(), now = planSteps({ shapes: u.plan.shapes, route: null, thrown: [], faction: 'res', data: D }), s = figures(now, u.recipe());
  assert.match(sumText(s), /^Полей: \d+ · линков: \d+ · путь \d+,\d км$/);
  assert.match(moreText(s, { portals: 60, used: 59 }), /^Порталов в зоне: 60, в плане: 59, ≈ \d+\s\d+ AP$/);
  assert.equal(nestMore({ portals: 21, links: 60, ap: 1250 }), 'Порталов: 21, линков: 60, ≈ 1\u00a0250 AP');
  const lost = { edits: 'old', marks: 0, order: { fields: 6, bad: 0 }, late: 2, arrows: 1, edges: ['start'], away: [], roles: 0, skips: 0, gone: 1, added: 2 };
  const { title, lines } = compareText({ better: true, was: { fields: 122, links: 160, path: 21000 }, stats: { fields: 128, links: 163, path: 17900 }, lost });
  assert.equal(title, 'Пересчитать план?');
  assert.deepEqual(lines.slice(0, 3), ['Полей: 122 → 128. Линков: 160 → 163. Путь: 21,0 → 17,9 км', 'План из прежней версии. Если вы правили его руками, правки пропадут', 'Порядок шагов будет новым: с вашим план потерял бы 6 полей']);
  assert.match(lines[3], /Отложенных бросков вернулось.*: 2\. Стрелок снято: 1\. «Начать с» сброшено/);
  assert.equal(compareText({ better: true, was: { fields: 5, links: 1, path: 9 }, stats: { fields: 5, links: 1, path: 8 }, lost: { ...lost, order: null } }).title, 'Пересчитать план?', 'a shorter way is better too');
  assert.equal(compareText({ better: false, was: { fields: 5, links: 1, path: 0 }, stats: { fields: 5, links: 1, path: 0 }, lost: { ...lost, order: null } }).title, 'Расчёт не лучше вашего плана');
  assert.equal(doneText('Зона изменена', { was: { fields: 382 }, stats: { fields: 382, bad: 0 }, lost: null }), 'Зона изменена. Полей по-прежнему 382');
  const codes = ['zone', 'size', 'many', 'pick', 'few', 'taken', 'covered', 'gone', 'outside', 'enemy', 'under', 'base', 'layers', 'rays', 'fields', 'begun', 'edited', 'faction', 'cut', 'load', 'changed', 'silent', 'worker'];
  const texts = codes.map((code) => errorText({ code, n: 301, max: 300, km: 6.2, theirs: 4, under: 3, name: 'Кафе', wait: 0 }, typeOf(code)).text);
  assert.equal(new Set(texts).size, codes.length);
  for (const text of texts) assert.doesNotMatch(text, /undefined|NaN|null/);
  assert.deepEqual(errorText({ code: 'load', why: 'limit', wait: 9000 }, 'nest').pause, { why: 'limit', wait: 9000 });
});

test('what is gone with a portal, what stood in the way, and when nothing better is found: each said in words', async () => {
  const none = { late: 0, arrows: 0, edges: [], away: [], roles: 0, skips: 0 };
  assert.equal(lostText(none), '');
  assert.equal(lostText({ ...none, away: ['start', 'end'], roles: 2, skips: 1 }), '«Начать с» сброшено: этого портала в плане нет. «Закончить на» сброшено: этого портала в плане нет. Ролей снято: 2. Пропусков снято: 1');
  const result = { was: { fields: 40, barred: 3 }, stats: { fields: 38, bad: 0 }, lost: none };
  assert.equal(doneText('План пересчитан', result, { asked: true }), 'План пересчитан. Раньше без сноса было не кинуть линков: 3. Полей: 40 → 38');
  assert.equal(doneText('План пересчитан', result, { asked: true, raze: true }), 'План пересчитан. Раньше было не кинуть линков: 3. Полей: 40 → 38');
  assert.equal(doneText('Зона изменена', result), 'Зона изменена. Полей: 40 → 38');
  assert.equal(doneText('План пересчитан', { ...result, was: { fields: 40, barred: 3, bad: 3 } }, { asked: true }), 'План пересчитан. Раньше было не кинуть линков: 3. Полей: 40 → 38', 'the order alone was in the way');
  assert.equal(sameText({ stats: { barred: 0 } }), 'План не изменился: по свежей карте лучше не выходит');
  assert.match(sameText({ stats: { barred: 2 } }), /Не кинуть линков: 2, посмотрите «Шаги»$/);
  const { title, lines, gone, added } = compareText({ better: true, was: { fields: 40, links: 50, path: 9000, barred: 3, can: 30 }, stats: { fields: 38, links: 45, path: 8000 }, lost: { ...none, edits: 'order', order: null, marks: 0, gone: 7, added: 2 } });
  assert.deepEqual([title, lines[1], gone, added], ['Пересчитать план?', 'Сейчас без сноса не кинуть линков: 3, полей выйдет 30', 7, 2]);
  assert.deepEqual(notesText({ stats: { more: true } }), ['С «Планировать снос» полей выйдет больше']);
  assert.deepEqual(notesText({ stats: { more: false } }), []);
  const pair = (why, by) => ({ ends: ['Кафе', 'Мост'], why, by }), untied = (...list) => notesText({ stats: { untied: list } });
  assert.deepEqual(untied(pair('link', ['Парк', 'Маяк'])), ['Не связаны вершины «Кафе» и «Мост»: мешает линк «Парк» – «Маяк»']);
  assert.deepEqual(untied(pair('far', []), pair('under', []), pair('full', []), pair(null, []), pair('field', [])), ['Не связаны вершины «Кафе» и «Мост»: не хватает дальности', 'Не связаны вершины «Кафе» и «Мост»: «Кафе» под полем',
    'Не связаны вершины «Кафе» и «Мост»: у портала «Кафе» нет свободных линков', 'Не связано ещё пар вершин: 2']);
  // taking down is offered only where it helps
  for (const code of ['taken', 'covered', 'enemy', 'under', 'base', 'layers']) {
    const of = (helps) => errorText({ code, n: 9, theirs: 4, under: 3, name: 'Кафе', helps }, 'nest');
    assert.equal(of(true).raze, true);
    assert.match(of(true).text, /Планировать снос/);
    assert.ok(!of(false).raze);
    assert.doesNotMatch(of(false).text, /снос/, code);
  }
});

test('«Пересчитать» that finds nothing better says so, by a parameter the parameter is named', async () => {
  const u = await open();
  u.work.run(); await u.land();
  assert.equal(u.said.at(-1)[0], 'План не изменился: по свежей карте лучше не выходит');
  u.work.change('Мешающие линки: как было', { ...u.recipe(), capture: true }, 'Мешающие линки снесём'); await u.land();
  assert.match(u.said.at(-1)[0], /^Мешающие линки снесём\. Полей по-прежнему \d+$/);
});

test('«Максимум полей»: made, changed by a parameter, made one pass, undone; no answer: the drawing and the word stay', async () => {
  const u = await open({ type: 'max' }), made = u.all();
  assert.match(u.said.at(-1)[0], /^План рассчитан\. Полей: \d+$/);
  assert.equal(u.work.edits, null);
  u.work.change('Портал возвращён', { ...u.recipe(), out: [D.portals.find((p) => u.plan.shapes[0].latLngs.some((q) => coordKey(q) === coordKey(p)))] }, 'Портал «X» исключён'); await u.land();
  assert.match(u.said.at(-1)[0], /^Портал «X» исключён\. Полей: \d+ → \d+/);
  u.book.undo(); u.work.undo();
  assert.deepEqual(u.all(), made);
  u.error = { code: 'load', why: null, wait: 0 };
  u.work.change('Способ прежний', { ...u.recipe(), pass: 'once' }, 'Как строить: один проход'); await u.land();
  assert.deepEqual([u.work.error.code, u.work.changed, u.plan.area.pass], ['load', true, 'once']);
  assert.deepEqual(u.plan.shapes, made.shapes);
  u.error = null;
  u.input = null;
  u.work.again(); await u.land();
  assert.equal(u.input.recipe.pass, 'once');
});

test('an empty «Максимум» with its contour alone, as the version before could leave it: worked out as a new plan', async () => {
  const u = await open({ type: 'max' });
  u.plans.startTyped('max', emptyRecipe('max', { ring: D.ring }));
  const { id } = u.plan, n = u.plans.list().length;
  assert.deepEqual([u.plan.shapes, u.work.edits, u.work.changed], [[], null, false]);
  u.work.run({ what: 'План рассчитан' }); await u.land();
  assert.equal(u.plan.id, id);
  assert.ok(u.plan.shapes.length > 10);
  assert.equal(u.plans.list().length, n, 'no second plan of it');
});

test('«Максимум полей» is called by the portal with the most links at its first calculation, and so it stays: a name typed, a plan saved before and one without such a name keep theirs', async () => {
  const degree = (u) => { const n = new Map(); for (const id of sideIds(u.plan.shapes)) for (const k of id.split('|')) n.set(k, (n.get(k) ?? 0) + 1); return n; };
  const top = (u) => { const n = degree(u), most = Math.max(...n.values()), key = [...n].filter(([, x]) => x === most).map(([k]) => k).sort()[0]; return D.portals.find((p) => coordKey(p) === key); };
  const u = await open({ type: 'max' }), first = top(u);
  assert.equal(u.plan.name, first.name); assert.equal(u.plan.auto, true);
  // worked out anew it is called as it was, though another portal has the most now
  u.work.change('Портал возвращён', { ...u.recipe(), out: [first] }, 'x'); await u.land();
  assert.notEqual(top(u).name, first.name); assert.deepEqual([u.plan.name, u.plan.auto], [first.name, true]);
  u.work.undo(); u.book.undo();
  assert.equal(u.plan.name, first.name);
  // the calculation itself taken back, and made again
  u.work.undo(); u.book.undo();
  assert.deepEqual([u.plan.shapes, u.plan.name], [[], autoName({ now: u.plan.created })]);
  u.work.run({ what: 'x' }); await u.land();
  assert.equal(u.plan.name, first.name);
  // a second plan of the same place
  u.plans.startTyped('max', emptyRecipe('max', { ring: D.ring })); u.work.run({ what: 'x' }); await u.land();
  assert.equal(u.plan.name, `${first.name} (2)`);
  const { area } = u.plan; u.work.run(); await u.land();
  assert.deepEqual([u.plan.name, u.plan.area.made], [`${first.name} (2)`, area.made]);
  // the player's own
  u.plans.setText(u.plan.id, { name: 'Ночь' }); u.work.change('Портал возвращён', { ...u.recipe(), out: [first] }, 'x'); await u.land();
  assert.deepEqual([u.plan.name, u.plan.auto], ['Ночь', false]);
  // of before, by its day
  const old = await open({ type: 'max' }), day = autoName({ now: old.plan.created });
  old.plan.name = `${day} (3)`;
  assert.deepEqual([day, '1 мая 2025', 'Импорт 3 дек.', 'Кафе', '9 мая у парка'].map(isDayName), [true, true, true, false, false]);
  old.work.change('Портал возвращён', { ...old.recipe(), out: [first] }, 'x'); await old.land();
  assert.equal(old.plan.name, `${day} (3)`);
  // no name on the map
  const { name } = first; first.name = '';
  try { const bare = await open({ type: 'max' }); assert.equal(bare.plan.name, autoName({ now: bare.plan.created })); } finally { first.name = name; }
});

test('«Пересчитать» finds nothing better, but a link is new on the map: the answer to it is noted, no version and no undo of it', async () => {
  const u = await open({ type: 'max', said: { capture: true } });
  u.work.run(); await u.land();
  const first = u.all(), rev = revOf(u.plan), { updated } = u.plan;
  assert.equal(u.plan.area.seen, undefined);
  const now = planSteps({ shapes: u.plan.shapes, route: u.plan.route, thrown: [], faction: 'res', data: D }), e = now.plan.links.at(-1);
  // its ends are far outside the zone
  const mid = { lat: (e.a.lat + e.b.lat) / 2, lng: (e.a.lng + e.b.lng) / 2 }, off = { lat: 0.05, lng: 0.031 };
  const [a, b] = [1, -1].map((k, i) => ({ id: `new${i}`, name: `new${i}`, level: 1, faction: 'enl', lat: mid.lat + k * off.lat, lng: mid.lng + k * off.lng }));
  u.data = { ...D, portals: [...D.portals, a, b], links: [{ id: 'n', a, b, faction: 'enl' }] };
  u.work.run(); await u.land();
  assert.match(u.said.at(-1)[0], /^План не изменился/);
  assert.equal(u.plan.area.seen?.length, 2);
  assert.deepEqual([revOf(u.plan), u.plan.updated, u.plan.shapes], [rev, updated, first.shapes]);
  assert.deepEqual(u.world.plan(u.plan.id).area.seen, u.plan.area.seen, 'it is in the storage');
});

test('a plan of before is told how many portals its zone holds by «Пересчитать», though nothing else comes of it: the same revision', async () => {
  const u = await open({ type: 'max' });
  u.work.run(); await u.land();
  const { held } = u.plan.area, rev = revOf(u.plan), { updated } = u.plan;
  assert.equal(held[1], D.portals.filter(inRing(u.plan.area.ring)).length);
  u.plans.setSeen({ seen: null, held: null });
  assert.deepEqual([u.plan.area.held, revOf(u.plan)], [undefined, rev]);
  u.work.run(); await u.land();
  assert.match(u.said.at(-1)[0], /^План не изменился/);
  assert.deepEqual([u.plan.area.held, revOf(u.plan), u.plan.updated], [held, rev, updated]);
  assert.deepEqual(u.world.plan(u.plan.id).area.held, held, 'it is in the storage');
});

test('a zone is called anew: no calculation, one step of the undo; while a calculation goes on it is not lost', async () => {
  const far = (d) => D.ring.map(({ lat, lng }) => ({ lat: lat + d, lng })), u = await open({ type: 'nest' }), runs = u.runs, first = u.all();
  u.work.rename(0, 'Юг'); u.work.rename(0, 'Юг');
  assert.deepEqual([u.runs, u.plan.area.names, u.work.changed, revOf(u.plan)], [runs, ['Юг'], false, revOf({ ...u.plan, ...first })]);
  assert.deepEqual(u.world.plan(u.plan.id).area.names, ['Юг'], 'it is in the storage');
  assert.equal(u.book.undo(), 'Прежнее название зоны'); assert.deepEqual(u.all(), first);
  // a zone just added is called while the plan is being worked out
  u.work.rename(0, 'Юг'); const named = u.all();
  u.work.change('Зона убрана', { ...u.recipe(), rings: [far(0.02)] }); for (const fn of u.timers.splice(0)) fn();
  u.work.rename(1, 'Север'); await u.land();
  assert.deepEqual([u.work.error, u.work.ask, u.plan.area.names, u.plan.area.rings.length], [null, null, ['Юг', 'Север'], 1]);
  assert.equal(u.book.undo(), 'Зона убрана'); assert.deepEqual(u.all(), named, 'the zone, its name and the drawing are one step');
  // of another parameter the name is not a part, though it came in the midst of it
  u.work.change('Помехи как были', { ...u.recipe(), capture: true }); u.work.rename(0, 'Центр'); await u.land();
  assert.deepEqual([u.plan.area.names, u.plan.area.capture], [['Центр'], true]);
  u.book.undo(); assert.deepEqual([u.plan.area.names, u.plan.area.capture], [['Центр'], false]);
});

test('a zone called anew before the answer: «Оставить как есть» returns the parameter and leaves the name', async () => {
  const u = await open({ type: 'nest' });
  u.book.edit('Удалённое возвращено', removeLinks(u.plan.shapes, new Set([planSteps({ shapes: u.plan.shapes, route: u.plan.route, thrown: [], faction: 'res', data: D }).plan.links.at(-1).id])));
  u.work.change('Портал возвращён', { ...u.recipe(), ...{ out: [D.portals.find((p) => u.plan.shapes[0].latLngs.some((q) => coordKey(q) === coordKey(p)) && !u.plan.area.base.some((q) => coordKey(q) === coordKey(p)))] } }); await u.land();
  assert.ok(u.work.ask, JSON.stringify(u.work.error));
  u.work.rename(0, 'Юг'); assert.ok(u.work.ask, 'the question stays');
  u.work.keep();
  assert.deepEqual([u.plan.area.names, u.plan.area.out], [['Юг'], undefined]);
  u.work.change('Портал возвращён', { ...u.recipe(), ...{ out: [D.portals.find((p) => u.plan.shapes[0].latLngs.some((q) => coordKey(q) === coordKey(p)) && !u.plan.area.base.some((q) => coordKey(q) === coordKey(p)))] } }); await u.land(); u.work.rename(0, 'Центр'); u.work.apply();
  assert.deepEqual([u.plan.area.names, u.plan.area.out.length], [['Центр'], 1]);
});

test('a number of the plan: what one more comes to, and why there are no more or no fewer', () => {
  const ends = { least: 3, most: 24 }, told = { now: 8, most: 12, more: 709.4, moves: false, held: false };
  assert.deepEqual(scaleText(told, ends, 8, 0), { price: 'ещё слой: путь около +709 м', notes: ['На этом месте выйдет до 12 слоёв'] });
  assert.deepEqual(scaleText({ ...told, most: 9 }, ends, 8, 0).notes, []);
  assert.deepEqual(scaleText({ ...told, most: 8, moves: true, more: -300 }, ends, 8, 0), { price: 'ещё слой: в другом месте зоны, путь около −300 м', notes: [] });
  assert.deepEqual(scaleText({ ...told, most: 8, more: null, held: true }, ends, 8, 0), { price: '', notes: ['Больше слоёв в этой зоне не выйдет', 'Свои линки план обходит, из-за них слоёв может быть меньше'] });
  assert.deepEqual(scaleText({ ...told, most: 8, more: null }, ends, 8, 8).notes, ['Больше слоёв на этом месте не выйдет', 'Меньше нельзя: линки этих слоёв уже кинуты']);
  assert.deepEqual(scaleText(told, ends, 24, 0), { price: '', notes: ['Больше 24 слоёв план не строит'] });
  // nothing is known but what is thrown
  assert.deepEqual(scaleText(null, ends, 8, 8), { price: '', notes: ['Меньше нельзя: линки этих слоёв уже кинуты'] });
  assert.deepEqual(scaleText(null, ends, 8, 0), { price: '', notes: [] });
});
test('fewer layers have come out than asked for: the same number can be asked for again, and nothing is lost by it', async () => {
  const u = await open({ type: 'web', said: { layers: 24 } }), was = u.all(), runs = u.runs;
  assert.ok(u.work.last.stats.tall < 24);
  assert.equal(u.recipe().layers, 24);
  u.work.look();
  await u.land();
  assert.equal(u.runs, runs + 1);
  assert.equal(u.work.busy, null);
  assert.deepEqual(u.all().shapes, was.shapes);
  assert.equal(u.work.last.stats.scale.more, null);
});
test('what a calculation has told is known to be of before the throws', async () => {
  const u = await open({ type: 'web', said: { layers: 5 } });
  assert.equal(u.work.still, true);
  u.thrown = [...sideIds(u.plan.shapes)].slice(0, 3);
  assert.equal(u.work.still, false);
  u.work.look();
  await u.land();
  assert.equal(u.work.still, true);
});
