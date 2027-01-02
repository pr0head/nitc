// What stands in the way of the plan, as «Шаги» and «Небо» show it: a link or a field in words, what can be
// done about it, what that costs, and the edit it comes to. HTML as text here; the names are the players'
// and are escaped. What is pressed is the panel's (`data-act`, `data-raze`).
import { distanceM } from '../map/geo.js';
import { esc } from '../ui/esc.js';
import { linksText, plural } from './plan-format.js';
import { priceOf, setRaze, skipLinks } from './plan-edits.js';
import { isAsked, leftAlone, razePick, razeText, razeValue, soonerText } from './plan-raze.js';
import { cap, changeText, linkName, pathText, planSteps, quoted } from './plan-steps.js';
import { createEditor } from './plan-undo.js';

export const btn = (act, text, more = '') => `<button type="button" class="ui-btn" data-act="${act}"${more}>${text}</button>`;
export const line = (text, cls = '') => `<p${cls ? ` class="${cls}"` : ''}>${text}</p>`;
export const row = (...buttons) => `<div class="pg-row">${buttons.filter(Boolean).join('')}</div>`;
export const idsAttr = (hurdles) => ` data-h="${esc(hurdles.map((h) => h.id).join(' '))}"`;

// one of them; by: the portal it falls with, told already
export function hurdleText(h, by) {
  if (h.field) return `поле · накрывает ${plural(h.under.size, 'портал', 'портала', 'порталов')}`;
  const [a, b] = h.ends, len = pathText(distanceM([a.lat, a.lng], [b.lat, b.lng]));
  return `${by ? `линк на ${quoted(a.key === by.key ? b : a)}` : linkName(h.ends)}, ${len} · пересекает ${linksText(h.over.length)}`;
}
export const showBtn = (hurdles) => btn('trace', 'Показать', idsAttr(hurdles));

// ---- what the links left out cost ----
const skipKey = (h) => h.over.join(' ');
export function skipBtn(h, prices) {
  if (h.field) return '';
  const n = h.over.length, cost = prices.get(skipKey(h));
  return btn('skip', `Пропустить ${n > 1 ? linksText(n) : 'линк'}${cost == null ? '' : ` · ${changeText(cost)}`}`, ` data-ids="${esc(skipKey(h))}"`);
}
// The prices a panel shows, counted one after another. price(what, done(price, ms)): plan-prices.js; guard: errors of
// what is told don't get lost
export function createPrices({ price, guard }) {
  let got = new Map(), busy = null;
  return {
    get busy() { return !!busy; },
    get: (key) => got.get(key), has: (key) => got.has(key),
    // one that can't be worked out is null and is not shown; the press itself tells of the error
    count(key, what, then) {
      const mine = busy = {}, of = got;
      price(what, guard((cost, ms) => { if (of === got) of.set(key, cost); if (busy !== mine) return; busy = null; then(ms); }));
    },
    // the same of several at once: as many of the first keys as have come, for the rest to be asked for again
    some(keys, what, then) {
      const mine = busy = {}, of = got;
      price(what, guard((costs, ms) => { if (of === got) keys.slice(0, costs?.length ?? keys.length).forEach((key, i) => of.set(key, costs?.[i] ?? null)); if (busy !== mine) return; busy = null; then(ms); }));
    },
    // of the first of these hurdles that has none → whether there is one
    skips(hurdles, then) {
      const h = hurdles.find((x) => !x.field && !got.has(skipKey(x)));
      if (h) this.count(skipKey(h), { skip: h.over }, then);
      return !!h;
    },
    stop() { busy = null; },
    clear() { got = new Map(); busy = null; },
  };
}

// ---- the choices ----
// of one hurdle: what it falls with, to see it, to go without the links in its way
export const actsHtml = (now, h, prices) => (now.faction ? razePick(now, [h], isAsked([h])) : '') +
  (h.said && h.portal && h.said !== h.portal.key ? line(esc(cap(soonerText(h)))) : '') + row(showBtn([h]), skipBtn(h, prices));
// each of several, opened for a choice of its own; folds: the open ones, by: see hurdleText(), acts(h): under an open one
export const partsHtml = (hurdles, { by, folds, acts }) => hurdles.map((h) => {
  const on = folds.has(h.id);
  return `<button type="button" class="pg-fold pg-thing" data-act="fold" data-fold="${esc(h.id)}" aria-expanded="${on}">${on ? '▾' : '▸'} ${esc(hurdleText(h, by))}</button>${on ? `<div class="pg-part">${acts(h)}</div>` : ''}`;
}).join('');

// ---- the edits ----
// The player's changes of the plan, each made at once with a message of what it came to; at(): {input, now} the panel
// shows; foresee(change, after): see plan-now.js; keep(): see leftAlone()
export function createEdits({ plans, dock, foresee, at, keep }) {
  const editor = createEditor({ plans, dock });
  const diff = (after) => after.total.fields - at().now.total.fields;
  const costs = (fields) => (fields == null ? '' : `, ${changeText(fields)}`);
  const besides = (after) => (diff(after) ? costs(diff(after)) : '');
  // say(after): what it came to, by the steps as they are then
  function edit(change, say) {
    const { input } = at(), after = planSteps({ ...input, ...change }), text = say(after);
    foresee(change, after);
    editor(input.shapes, change, text);
  }
  return {
    edit, diff, besides, costs,
    // value: of razePick()
    raze(hurdles, value) {
      if (!hurdles.length || leftAlone(hurdles, value, keep)) return;
      const p = razeValue(hurdles, value);
      edit(setRaze(at().input, hurdles, p), (after) => razeText(after, hurdles, p) + besides(after));
    },
    skip(ids) {
      const { input, now } = at(), change = skipLinks(input, now, ids), auto = !now.own && !!change.route?.steps, cost = priceOf(input, now, change);
      edit(change, () => `Пропущено: ${linksText(ids.length)}${costs(cost)}${auto ? '. Порядок закреплён' : ''}`);
    },
  };
}
export const hurdlesOf = (now, ids) => { const all = new Set(ids.split(' ')); return now.hurdles.filter((h) => all.has(h.id)); };
