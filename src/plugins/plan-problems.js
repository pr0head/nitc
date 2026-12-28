// What «Земля» asks the player to look at: the steps of the plan (plan-steps.js) held
// against what is known of its portals, the keys and the items. Counted for one agent
// of the player's level who builds it all. No DOM here; the words are plan-ground.js's.
import { GAME } from '../config.js';
import { linkRangeM, linkKey, coordKey } from '../game/link-rules.js';
import { rangeMods } from '../state/mods.js';
import { ampsFor, need as takes, soloMean } from './link-plan.js';
import { lostIn } from './plan-steps.js';

const KEYS_FROM = 3; // fewer keys to a portal are left to the steps
export const VIRUS = { enl: { kind: 'ada', name: 'ADA' }, res: { kind: 'jarvis', name: 'JARVIS' } }; // the one that flips a portal of the agent's own faction
// the item: what it is, and its name in the game
export const virusName = (faction) => ['вирус', VIRUS[faction]?.name].filter(Boolean).join(' ');

// have: null, not known
export const virusText = (faction, need, have) => `Нужно вирусов${VIRUS[faction] ? ` ${VIRUS[faction].name}` : ''}: ${need}${have == null ? '' : `, в инвентаре ${have}`}`;

const byPortal = (links, end) => {
  const out = new Map();
  for (const e of links) { const p = e[end]; if (!out.has(p.key)) out.set(p.key, { portal: p, links: [] }); out.get(p.key).links.push(e); }
  return out;
};
const longest = (links) => Math.max(...links.map((e) => e.len));
// the links that go from the portals now: on the map, or marked
function outgoing(now, data) {
  const seen = new Map();
  const add = (id, key) => { if (!seen.has(id)) seen.set(id, key); };
  for (const l of data.links) if (l.a && l.b) add(linkKey(l.a, l.b), coordKey(l.a));
  for (const e of now.plan.links) if (now.standing.has(e.id)) add(e.id, e.from.key);
  const out = new Map();
  for (const key of seen.values()) out.set(key, (out.get(key) || 0) + 1);
  return out;
}

// The portals whose cards tell what the map doesn't: more outgoing links than eight, or
// a throw longer than the level on the map reaches. → [portal ids] in the order of the steps
export function cardsWanted(now, data) {
  const standing = outgoing(now, data), from = byPortal(now.throws, 'from');
  return now.steps.map((s) => from.get(s.portal.key)).filter((g, i, all) => g && all.indexOf(g) === i)
    .filter(({ portal: p, links }) => p.id && now.side(p) === 'mine' &&
      (links.length + (standing.get(p.key) || 0) > GAME.outLinks || (p.resos === 8 && longest(links) > linkRangeM(p.level))))
    .map(({ portal }) => portal.id);
}

// now: planSteps(); data: the map (plan-sight.js); level: the agent's, 0: not known;
// card(id) → `planning` of a fresh card and `at`, its time, or null; stock: the keys (state/keys.js) or
// null; items: Map kind → how many, or null; self: how many times the plan crosses itself; near: the keys of
// the portals the check has seen to, null: all of the plan; what isn't known of others isn't told here
// → [{code, …}] in the order they are shown; ok: nothing is wrong, only worth knowing
export function planProblems({ now, data, level = 0, card = () => null, stock = null, items = null, self = 0, near = null }) {
  const out = [], { throws, plan } = now;
  const have = (kind) => (items ? items.get(kind) || 0 : null), whole = (key) => data.whole?.(key) ?? 0;
  if (self) out.push({ code: 'self', n: self });

  // What is in the way, by what is done about it: a portal of theirs to take down, one
  // of the player's own to flip, all that falls with it together; what stays, by the portal
  // advised for a virus, and apart what the player keeps; what others see to, or nobody can say about.
  // A field that goes by its own links isn't told of: they are
  const groups = new Map();
  for (const h of now.hurdles.filter((x) => !x.sides)) {
    const code = !now.faction ? 'blocked' : h.others ? 'others' : !h.portal ? 'stays' : h.mine ? 'flip' : 'raze', key = code + (h.portal?.key ?? '') + (h.others && h.mine ? 'mine' : '') + (code === 'stays' && h.kept ? ' kept' : code === 'stays' && h.advice ? ' ' + h.advice.key : '');
    if (!groups.has(key)) groups.set(key, { code, key, portal: h.portal ?? null, step: h.step ?? null, hurdles: [] });
    groups.get(key).hurdles.push(h);
  }
  const HURDLES = ['blocked', 'stays', 'raze', 'flip', 'others'];
  out.push(...[...groups.values()].sort((x, y) => HURDLES.indexOf(x.code) - HURDLES.indexOf(y.code) || (x.step?.n ?? 0) - (y.step?.n ?? 0)));
  const viruses = now.steps.filter((s) => s.tasks.some((t) => t.kind === 'virus' && !t.mark)).length, kind = VIRUS[now.faction]?.kind;
  if (viruses && kind && items && have(kind) < viruses) out.push({ code: 'virus', kind, need: viruses, have: have(kind) });

  // the plan's own order
  for (const s of now.steps) {
    const under = now.total.bad.find((b) => b.step === s && 'cover' in b.by);
    if (under) out.push({ code: 'step', step: s, by: under.by.cover });
  }
  for (const s of now.steps) if (s.todo.length && lostIn(now, s)) out.push({ code: 'lost', step: s, n: lostIn(now, s) + 1 });

  // portals: what one agent lacks there
  const standing = outgoing(now, data), from = byPortal(throws, 'from'), onto = byPortal(throws, 'to');
  const rows = new Map();
  const row = (portal) => { if (!rows.has(portal.key)) rows.set(portal.key, { code: 'portal', portal, ok: true, alone: true }); return rows.get(portal.key); };
  const mods = rangeMods(), solo = linkRangeM(soloMean(level || 8));
  for (const { portal: p, links } of from.values()) {
    const ours = now.side(p) === 'mine', told = ours && p.id ? card(p.id) : null;
    const num = (v) => (v == null || !Number.isFinite(+v) ? null : +v);
    const slots = [num(told?.outgoing_limit), num(told?.outgoing_links)];
    // the card counts the links of its time, the map those of now, once it has shown them all
    const up = standing.get(p.key) || 0, used = whole(p.key) > (told?.at ?? Infinity) ? up : Math.max(slots[1], up);
    const free = Math.max(0, !ours ? GAME.outLinks : slots.includes(null) ? GAME.outLinks - up : slots[0] - used);
    const more = links.length - free, sbul = more > 0 ? Math.ceil(more / GAME.sbulOutLinks) : 0;
    const bank = mods.filter((m) => m.type === 'softbank');
    if (sbul) Object.assign(row(p), { ok: false, out: { need: links.length, free, sbul, have: items && bank.length ? bank.reduce((s, m) => s + have(m.kind), 0) : null } });

    const len = longest(links), level8 = ours && p.resos === 8 ? linkRangeM(p.level) : null;
    const reaches = !ours ? null : (told?.fully_deployed !== false && num(told?.max_link_range_m)) || level8;
    if (len <= Math.max(solo, reaches ?? 0)) {
      // the player's own resonators do, but others stand there
      if (ours && reaches != null && len > reaches) Object.assign(row(p), { ok: false, range: { len, reaches, mean: Math.ceil((len / GAME.linkRangeBaseM) ** 0.25 * 10 - 1e-9) / 10 } });
      continue;
    }
    const boost = len / Math.max(solo, level8 ?? 0);
    const banked = sbul && bank.length ? bank[0].range * GAME.stackLinkAmp.slice(0, sbul).reduce((s, v) => s + v, 0) : 1;
    const amps = banked >= boost ? [] : ampsFor(boost, GAME.modsPerAgent, mods);
    const crowd = amps ? null : takes(len);
    const kinds = amps && [...new Set(amps)].map((m) => ({ mod: m, n: amps.filter((x) => x === m).length, have: have(m.kind) }));
    if (amps && !amps.length) continue;
    Object.assign(row(p), { ok: false, range: { len, solo, amps: kinds, agents: crowd?.agents ?? 0, crowdAmps: crowd?.mean == null ? crowd?.amps ?? null : null, never: !!crowd?.unreachable } });
  }
  for (const r of rows.values()) r.alone = (r.out?.sbul ?? 0) + (r.range?.amps ?? []).reduce((s, x) => s + x.n, 0) <= GAME.modsPerAgent;
  if (stock) {
    for (const { portal: p, links } of onto.values()) {
      if (links.length < KEYS_FROM || !p.id) continue;
      const need = links.length, left = stock.left(p.id), caps = Math.min(stock.caps(p.id), left), free = left - caps;
      const miss = Math.max(0, need - left);
      Object.assign(row(p), { keys: { need, free, caps, miss, unpack: Math.min(caps, Math.max(0, need - free)) } });
      if (miss) row(p).ok = false;
    }
  }
  out.push(...[...rows.values()].filter((r) => !r.ok), ...[...rows.values()].filter((r) => r.ok));

  // what isn't known
  if (now.faction && throws.length) {
    const ends = new Map(throws.flatMap((e) => [e.from, e.to]).map((p) => [p.key, p]));
    const dark = [...ends.values()].filter((p) => p.onPortal && (now.side(p) == null || (now.side(p) === 'mine' && p.resos == null)));
    const told = new Set([...data.portals, ...(data.corners || [])].filter((p) => p.faction).map(coordKey));
    for (const c of plan.capture) if (!told.has(coordKey(c)) && !ends.has(coordKey(c))) dark.push({ ...c, key: coordKey(c) });
    const unseen = near ? dark.filter((p) => near.includes(p.key)) : dark;
    if (unseen.length) out.push({ code: 'unseen', portals: unseen });
  }
  if (!now.faction && throws.length) out.unshift({ code: 'agent' });
  const loose = plan.portals.filter((p) => !p.onPortal && whole(p.key)); // elsewhere there may be one
  if (loose.length) out.push({ code: 'loose', portals: loose });
  if (throws.length && !stock) out.push({ code: 'stock' });
  return out;
}

// whether they take the inventory to answer: mods or viruses
export const wantsItems = (problems) => problems.some((p) => p.out || p.range?.amps) || problems.some((p) => p.hurdles?.some((h) => h.mine && h.said));
