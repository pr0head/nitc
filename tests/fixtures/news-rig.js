// The watching with all it feeds: what is known of the map (plan-sight.js), the steps, the questions and the news, as draw-crosses.js
// puts them together, over the invented world of watch-rig.js
import { createSight } from '../../src/plugins/plan-sight.js';
import { planSteps } from '../../src/plugins/plan-steps.js';
import { planText } from '../../src/plugins/plan-question.js';
import { packed } from '../../src/plugins/plan-aside.js';
import { createAsk, createSkyMarks } from '../../src/plugins/sky-ask.js';
import { createNews } from '../../src/plugins/sky-news.js';
import { createStorage } from './storage.js';
import { createBus } from './tabs.js';
import { createRig, linkKey } from './watch-rig.js';

const pt = ({ lat, lng }) => ({ lat, lng });
export const shapesOf = (lines) => lines.map(([a, b]) => ({ type: 'polyline', color: '#a24ac3', latLngs: [pt(a), pt(b)] }));

export function createNewsRig({ tab = createStorage().openTab(), session = new Map(), me = 'me', ...options }) {
  const r = createRig(options), { clock, parts } = r, now = () => clock.t, sight = createSight();
  Object.assign(r, { sight, lines: options.lines, thrown: new Set(), route: null, faction: 'res', me, heard: [], silences: [], tab, session });
  r.store = createSkyMarks({ storage: tab.storage, bus: createBus(), now });
  r.ask = createAsk({ store: r.store, clock: now });
  r.news = createNews({ me: () => r.me, watch: r.watch, ask: r.ask, clock: now, seenAt: { link: (id) => sight.world().seenAt(id), portal: (key) => sight.seenAt(key) }, crossed: sight.crossed, silent: () => r.silences.push(clock.t), byHand: (s) => s.links.some((e) => r.thrown.has(e.id)),
    stood: { get: r.store.stood, set: r.store.setStood }, kept: { get: () => JSON.parse(session.get('news') ?? 'null'), set: (x) => session.set('news', JSON.stringify(x)) } });
  r.count = () => {
    sight.watch(r.plan.id, shapesOf(r.lines));
    const shapes = shapesOf(r.lines), data = packed(sight.world()), steps = planSteps({ shapes, route: r.route, thrown: [...r.thrown], faction: r.faction, data, advise: true });
    parts.plan(r.plan.id, r.lines.map(([a, b]) => [a, b, linkKey(a, b)]), r.lines.flat());
    r.now = steps;
    r.plan = { ...r.plan, near: [...new Set(steps.steps.filter((s) => !s.done).slice(0, 3).map((s) => s.portal.key))] };
    const input = { id: r.plan.id, now: steps, data, at: r.at ?? now(), plan: planText(r.plan.id, shapes, r.route) };
    r.ask.update({ ...input, whole: parts.links() });
    ring(r.news.update(input));
    return steps;
  };
  // one sound for all that came at once, and one in ten seconds
  const ring = (heard) => {
    for (const x of heard) r.onHeard?.(x);
    r.heard.push(...heard.map((x) => ({ t: clock.t, kind: x.kind, id: x.h?.id ?? x.x.id ?? x.x.key })));
    if (heard.length && !(clock.t - r.rang < 10_000)) { r.rang = clock.t; r.rings++; }
  };
  r.rings = 0; r.rang = -Infinity;
  r.onMap = (key) => { const w = sight.world(); return w.links.some((l) => linkKey(l.a, l.b) === key) || w.fields.some((f) => f.v.map((p) => p.lat).join() === key); };
  r.onLoad = (data) => { r.at = data.observedAt; sight.take(data); };
  r.after = () => r.count();
  r.hear = (events, how) => { r.ask.hear(events); const news = sight.hear(events); r.news.hear(events, how); if (news || events.length) r.count(); };
  r.onEvents = r.hear;
  r.onNamed = (it, what) => r.news.named(it, what);
  r.onGone = (id, at) => { r.news.gone(id, at); r.count(); };
  r.onBack = (b) => r.news.back(b);
  r.questions = () => r.now.hurdles.filter(r.ask.isOpen);
  r.open = () => r.questions().length + r.news.count;
  r.feed = (type) => r.news.feed.filter((x) => !type || x.type === type);
  r.start = (options) => { r.news.begin(r.plan.id, { on: !!options?.kept }); return r.watch.start(options); };
  const { tick } = r.watch;
  r.watch.tick = () => { tick(); ring(r.news.tick()); };
  r.count();
  return r;
}
