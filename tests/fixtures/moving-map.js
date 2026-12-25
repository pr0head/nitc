// A random war that goes on: whose the portals are, their levels and resonators, links and fields come and
// go, and the app hears of it by loads of the map, whole, cut or of a part, and by COMM.
import { fieldTest, linkKey, coordKey } from '../../src/game/link-rules.js';

const EVERYWHERE = { w: 37, s: 55, e: 39, n: 57 };

// war: randomWar() of random-plans.js. quiet: the share of the news with nothing changed in the world
// → {next(): {data} a load or {events} of COMM, clock}
export function movingMap(r, war, { quiet = 0.5 } = {}) {
  const { data } = war.input, land = new Map(data.portals.map((p) => [coordKey(p), { ...p }]));
  let links = data.links.map(({ a, b, faction }) => ({ a, b, faction })), fields = data.fields.map(({ v, faction }) => ({ v, faction })), told = [];
  const m = { clock: 1000, next };
  const at = (p) => land.get(coordKey(p)) ?? p;
  const falls = (key) => {
    links = links.filter((l) => ![l.a, l.b].some((p) => coordKey(p) === key));
    fields = fields.filter((f) => !f.v.some((p) => coordKey(p) === key));
  };
  function change() {
    const p = r.pick([...land.values()]), x = r.next();
    if (x < 0.2) { p.level = 1 + r.int(8); } else if (x < 0.4) { if (p.faction !== 'neu') p.resoCount = 1 + r.int(8); } else if (x < 0.45) p.name = p.name ? '' : 'И' + r.int(9);
    else if (x < 0.65) {
      falls(coordKey(p));
      const grey = r.chance(0.3);
      Object.assign(p, grey ? { faction: 'neu', level: 0, resoCount: 0 } : { faction: r.pick(['res', 'enl']), level: 1, resoCount: 1 });
      told.push({ kind: grey ? 'neutralize' : 'capture', time: ++m.clock, faction: grey ? 'enl' : p.faction, portals: [p] });
    } else if (x < 0.8 && links.length) {
      const l = r.pick(links), id = linkKey(l.a, l.b);
      links = links.filter((q) => q !== l);
      fields = fields.filter((f) => !f.v.some((v, i) => linkKey(v, f.v[(i + 1) % 3]) === id));
      told.push({ kind: 'link_destroy', time: ++m.clock, faction: l.faction, portals: [l.a, l.b] });
    } else if (x < 0.95) {
      const [a, b] = r.chance(0.6) ? r.pick(war.links) : r.shuffle([...land.values()]).slice(0, 2);
      if (coordKey(a) === coordKey(b) || links.some((l) => linkKey(l.a, l.b) === linkKey(a, b))) return;
      const { faction } = at(a);
      links.push({ a, b, faction: faction === 'neu' ? 'enl' : faction });
      told.push({ kind: 'link_create', time: ++m.clock, faction: links.at(-1).faction, portals: [a, b] });
    } else if (fields.length) fields.splice(r.int(fields.length), 1);
  }
  function load() {
    const c = r.pick([...land.values()]), d = 0.002 + r.next() * 0.02, x = r.next();
    const bbox = x < 0.6 ? EVERYWHERE : { w: c.lng - d * 1.7, e: c.lng + d * 1.7, s: c.lat - d, n: c.lat + d };
    const far = r.chance(0.12), cut = r.chance(0.15), some = r.chance(0.1), inside = (p) => p.lat >= bbox.s && p.lat <= bbox.n && p.lng >= bbox.w && p.lng <= bbox.e;
    const all = [...land.values()].filter(inside), has = (v) => v.some(inside) || inside({ lat: (v[0].lat + v[1].lat) / 2, lng: (v[0].lng + v[1].lng) / 2 }) || v.length > 2 && all.some((p) => fieldTest(v)(p));
    const end = (p) => ({ id: at(p).id ?? p.id, lat: p.lat, lng: p.lng });
    const shown = links.filter((l) => has([l.a, l.b]) && !(cut && r.chance(0.4))), full = far ? [] : all.filter(() => !(some && r.chance(0.4)));
    const seen = new Set(full.map(coordKey));
    return { observedAt: ++m.clock, bbox, lod: { has_portals: !far, min_link_length_m: far ? 300 : 0 }, truncated: { links: cut, portals: some, fields: false },
      portals: full.map((p) => ({ ...p })), links: shown.map((l) => ({ id: linkKey(l.a, l.b), faction: l.faction, a: end(l.a), b: end(l.b) })),
      fields: fields.filter((f) => has(f.v)).map((f) => ({ id: f.v.map(coordKey).join(), faction: f.faction, v: f.v.map(end) })),
      corners: shown.flatMap((l) => [l.a, l.b].filter((p) => !seen.has(coordKey(p))).map((p) => ({ ...end(p), faction: l.faction }))) };
  }
  function next() {
    if (!r.chance(quiet)) for (let n = 1 + r.int(2); n; n--) change();
    // COMM is behind the map, or ahead of it
    if (told.length && r.chance(0.4)) { const events = told; told = []; return { events }; }
    return { data: load() };
  }
  return m;
}
