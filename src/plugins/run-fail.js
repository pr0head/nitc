// «Не получается» of the linking: why a throw can't be made and the ways out, each with
// what it costs (plan-ways.js). Open under one throw at a time; the panel is
// draw-linkrun.js, this gives it the HTML of the box and answers what is pressed in it.
//
// «Кинули не туда» looks at the whole area of the plan first: the link thrown to the
// wrong portal stands until the player takes it off, and nothing is counted around it
// from half a map.
import { esc } from '../ui/esc.js';
import { backClosed, backOpen } from '../ui/back.js';
import { distanceM } from '../map/geo.js';
import { flip, goRound, leaveOut, putOff, strays, throwBack } from './plan-ways.js';
import { setRaze } from './plan-edits.js';
import { VIRUS, virusName } from './plan-problems.js';
import { pauseHtml, waitAttr } from './pause-line.js';
import { btn } from './run-html.js';
import { alongText, isAdvised, isAsked, leftAlone, razePick, razeText, razeValue, tollsHtml } from './plan-raze.js';
import { planSteps, cap, changeText, linkName, pathText, quoted } from './plan-steps.js';
import { linksText } from './plan-format.js';
import { ROUND_NO, backWords, badOf, badText, flipWords, lateText, offWords, thingName } from './run-words.js';

const REASONS = { key: 'Нет ключа', cross: 'Мешает линк', wrong: 'Кинули не туда' };
const MOST = 3; // hurdles of one throw shown at once
const say = (text, cls = '') => `<p${cls ? ` class="${cls}"` : ''}>${esc(text)}</p>`;
const beside = (text, button, cls = '') => `<div class="lr-beside">${say(text, cls)}${button}</div>`;
// a way out: its name and what it costs
const way = (act, { text, price, no }, more = '') => (no ? say(no) :
  `<button type="button" class="ui-btn lr-way" data-act="${act}"${more} title="${esc(text)}"><span>${esc(text)}</span><small>${esc(price)}</small></button>`);

// edit(change, text, {keep, left}): the edit of the plan, see draw-linkrun.js; look() →
// Promise of {data} with the whole area, or {no: why not, a text or the pause {why, until}}, the steps counted anew by then; items():
// how many of each kind the player has, null: not known; askItems(): asked for;
// refresh(): the map loaded anew; keep(): see leftAlone(); onChange(): the box is to be drawn again
export function createFail({ edit, look, items, askItems, refresh, keep, onChange }) {
  let id = null, reason = 'key', nth = 0, all = false; // id: of the throw; nth: of the wrong links, all: of the hurdles
  let zone = null;                        // of «Кинули не туда»: {busy} | {data} | {no}
  let at = null, seen = new Map();        // the steps the ways were counted for, and the ways
  let ctx = null;                         // {input, now, s, e} as last drawn

  const once = (key, count) => { if (!seen.has(key)) seen.set(key, count()); return seen.get(key); };
  const list = () => strays(ctx.now, ctx.s, ctx.e);
  const stray = () => { const hs = list(); return hs[nth % hs.length] ?? null; };

  function close() {
    if (id == null) return;
    id = zone = ctx = at = null; seen.clear();
    backClosed(back);
    onChange();
  }
  const back = () => close();
  async function search() {
    const mine = zone = { busy: true };
    nth = 0;
    onChange();
    if (!items()) askItems().then(() => { if (zone === mine || zone?.of === mine) onChange(); });
    const got = await look();
    if (zone !== mine) return;
    zone = { ...got, of: mine };
    onChange();
  }
  function choose(next) {
    reason = next; all = false;
    if (reason === 'wrong') search(); else { zone = null; onChange(); }
  }

  // ---- the box ----
  const off = () => way('off', offWords(once('off', () => putOff(ctx.input, ctx.now, ctx.s, ctx.e))));
  const out = () => way('out', { text: 'Пропустить', price: changeText(once('out', () => leaveOut(ctx.input, ctx.now, ctx.e)).fields) });
  const turned = () => way('back', backWords(once('back', () => throwBack(ctx.input, ctx.now, ctx.s, ctx.e)), ctx.e));
  function crossHtml() {
    const { now, e } = ctx, by = badOf(now, e), hs = now.hurdles.filter((h) => h.over.includes(e.id)), shown = all ? hs : hs.slice(0, MOST);
    // under a field of the plan itself, or across a link of it: another order may help
    if (!hs.length && by) return beside(cap(badText(by)), btn('round', 'Пересчитать остаток'), 'pg-warn') + off() + out();
    if (!hs.length) return beside('На карте помехи не видно', btn('refresh', 'Проверить ещё раз')) + off() + out();
    const what = (h) => cap(h.mine ? `${h.field ? 'ваше' : 'ваш'} ${thingName(h)}` : thingName(h));
    return shown.map((h) => (h.mine && !h.field && h.said === undefined ? beside(what(h), btn('wrong', 'Что делать'), 'pg-warn') + (alongText(now, [h]) && say(alongText(now, [h])))
      : say(what(h), 'pg-warn') + (now.faction ? razePick(now, [h], isAsked([h])) : ''))).join('') +
      (hs.length > shown.length ? btn('all', `Ещё ${hs.length - shown.length}`) : '') + off() + out();
  }
  function wrongHtml() {
    if (zone?.busy) return `<p role="status">Смотрю карту…</p>`;
    const { input, now } = ctx, hs = list(), h = stray();
    const sorry = !zone?.no ? '' : zone.no.until ? `<div class="lr-beside"><p class="pg-warn">${pauseHtml(zone.no)}</p>${btn('look', 'Повторить', waitAttr(zone.no))}</div>`
      : beside(zone.no, btn('look', 'Повторить'), 'pg-warn');
    const round = (h0) => {
      const got = once('round ' + h0?.id, () => goRound(input, now, zone.data, h0));
      return got.why ? say(ROUND_NO[got.why]) : way('around', { text: h0 ? 'Обойти этот линк: поменять порядок бросков' : 'Пересчитать остаток', price: changeText(got.fields) });
    };
    if (!h) return (sorry || say('Ваших линков поперёк плана не видно')) + (zone?.data ? round(null) : '');
    const [a, b] = h.ends, data = zone?.data ?? input.data, v = VIRUS[now.faction], have = items()?.get(v?.kind);
    const flips = h.ends.map((p) => ({ p, got: once(`flip ${h.id} ${p.key}`, () => flip(input, now, data, h, p)) }));
    return beside(`${cap(linkName(h.ends))}, ${pathText(distanceM([a.lat, a.lng], [b.lat, b.lng]))}. Пересекает ${linksText(h.over.length)} плана`, hs.length > 1 ? btn('next', 'Следующий') : '') + sorry + (zone?.data ? round(h) : '') +
      flips.map(({ p, got }) => way('flip', flipWords(got, p, isAdvised(h, p)), ` data-p="${esc(p.key)}"`)).join('') + tollsHtml(now, h.ends, [h]) +
      flips.filter(({ got }) => got.more).map(({ p, got }) => say(`С порталом ${quoted(p)} упадут и ваши линки не из плана: ${got.more}${got.moreFields ? `, полей: ${got.moreFields}` : ''}`)).join('') +
      (zone?.data ? flips.filter(({ got }) => got.far).map(({ p }) => say(`Портал ${quoted(p)} вне области плана: какие ещё линки с ним упадут, не видно`)).join('') : '') +
      say(`После вируса портал чужой: снести и захватить заново. Нужен ${virusName(now.faction)}` + (have == null && !items() ? '' : `, в инвентаре ${have || 'нет'}`));
  }

  // ---- what is pressed ----
  const besides = (n) => (n ? `, ${changeText(n)}` : ', поля целы');
  const ACTS = {
    reason: (d) => { if (d.v !== reason) choose(d.v); },
    wrong: () => choose('wrong'),
    look: search, refresh,
    all: () => { all = true; onChange(); },
    next: () => { nth++; onChange(); },
    off() {
      const got = seen.get('off');
      take(got, (got.behind ? `Линк отложен, теперь он на шаге ${got.after.steps.find((s) => s.links.some((x) => x.id === id)).n}` : 'Линк отложен на конец') + besides(got.fields), { left: true });
    },
    out() { const got = seen.get('out'); take(got, `Линк пропущен${besides(got.fields)}`, { left: true }); },
    back() { const got = seen.get('back'); take(got, `Линк кинете с ${quoted(ctx.e.to, true)}${besides(got.fields)}`); },
    around() {
      const h = stray(), got = seen.get('round ' + h?.id);
      take(got, `${h ? 'Линк обойдём: порядок бросков изменён' : 'Остаток пересчитан'}${besides(got.fields)}${lateText(got.late)}`, { keep: true });
    },
    flip({ p }) {
      const h = stray(), got = seen.get(`flip ${h.id} ${p}`), step = got.after.steps.find((s) => s.portal.key === p && s.tasks.some((t) => t.kind === 'virus'));
      take(got, `Вирус на ${quoted(h.ends.find((q) => q.key === p))}${step ? `: шаг ${step.n}` : ''}${besides(got.fields)}` + (got.fall ? `. Кинуть заново: ${linksText(got.fall)}` : ''), { keep: true });
    },
  };
  function take(got, text, { keep, left } = {}) {
    const e = ctx.e;
    close();
    edit(got.change, text, { keep, left: left ? e.id : null });
  }

  return {
    get id() { return id; },
    get isOpen() { return id != null; },
    // «Кинули не туда» tells of its own look at the map
    get looks() { return id != null && reason === 'wrong'; },
    // the link thrown to the wrong portal that is being asked about, or null
    get stray() { return id != null && ctx && reason === 'wrong' ? stray() : null; },
    // the link in question, for the map
    get trace() { return id == null || !ctx ? [] : reason === 'wrong' ? [stray()].filter(Boolean) : reason === 'cross' ? ctx.now.hurdles.filter((h) => h.over.includes(id)) : []; },
    open(now, e) {
      close();
      id = e.id; all = false; zone = null;
      reason = now.hurdles.some((h) => h.over.includes(e.id)) || badOf(now, e) ? 'cross' : 'key';
      backOpen(back, { stays: true });
      onChange();
    },
    close,
    // {input, now, s, e}: the throw as it is now in the steps, s: the step on screen
    html(next) {
      if (at !== next.now) { at = next.now; seen.clear(); }
      ctx = { ...next, input: { ...next.input, advise: false } }; // the ways are many counts
      const body = reason === 'wrong' ? wrongHtml() : reason === 'cross' ? crossHtml() : off() + turned() + out();
      return `<div class="lr-fail"><div class="seg" role="group" aria-label="Что случилось">${Object.entries(REASONS).map(([k, text]) =>
        `<button type="button" data-act="reason" data-v="${k}" class="${k === reason ? 'on' : ''}" aria-pressed="${k === reason}">${text}</button>`).join('')}</div>${body}</div>`;
    },
    // whether it was of this box
    press(act, data) {
      if (id == null || !ctx || !ACTS[act]) return false;
      ACTS[act](data);
      return true;
    },
    raze(ids, value) {
      const of = new Set(ids.split(' ')), hs = ctx?.now.hurdles.filter((h) => of.has(h.id)) ?? [];
      if (!hs.length) return;
      if (leftAlone(hs, value, keep)) { onChange(); return; }
      const p = razeValue(hs, value), change = setRaze(ctx.input, hs, p), after = planSteps({ ...ctx.input, ...change }), n = after.total.fields - ctx.now.total.fields;
      take({ change }, razeText(after, hs, p) + besides(n));
    },
  };
}
