// «Только с имеющимися ключами» for calc-max.js: a link takes a key of the portal it is thrown to,
// so each has to have one kept for it at one of its ends. The links nobody has a key for go, those
// that are sides of the fewest triangles first. No DOM and no map here.

// The keys and who they are kept for. ends: [[i, j]] of each link; takes(e, p): may the link be
// thrown to p; keys: of each portal
export function purseOf(ends, takes, keys) {
  const spare = Int32Array.from(keys), holder = new Int32Array(ends.length).fill(-1), beside = Array.from(keys, () => []);
  ends.forEach((v, e) => { for (const p of v) beside[p].push(e); });
  let seen = new Set();
  // A key of p for another link: some of those it is kept for are thrown to their other ends
  // instead, theirs in turn too. → true, or false, and then seen: the portals that have none left
  function free(p) {
    if (spare[p] > 0) return true;
    const by = new Map([[p, -1]]); // portal → the link that would take its key
    seen.add(p);
    for (const q of by.keys()) for (const e of beside[q]) {
      if (holder[e] !== q) continue;
      const to = ends[e][0] === q ? ends[e][1] : ends[e][0];
      if (by.has(to) || !takes(e, to)) continue;
      by.set(to, e);
      seen.add(to);
      if (spare[to] <= 0) continue;
      for (let at = to; at !== p;) { const f = by.get(at), from = holder[f]; holder[f] = at; spare[at]--; spare[from]++; at = from; }
      return true;
    }
    return false;
  }
  function drop(e) { if (holder[e] >= 0) spare[holder[e]]++; holder[e] = -1; }
  return {
    drop,
    // a key for the link, at either end. → null: there is one, or the links that would have to go, one of them
    keep(e) {
      seen = new Set();
      for (const p of ends[e]) if (takes(e, p) && free(p)) { holder[e] = p; spare[p]--; return null; }
      return [...seen].flatMap((p) => beside[p].filter((f) => holder[f] === p));
    },
    // the link is thrown to p, the rest still have theirs; false: they wouldn't
    spend(e, p) {
      const was = holder[e];
      drop(e);
      if (free(p)) { spare[p]--; return true; }
      holder[e] = was; spare[was]--;
      return false;
    },
  };
}

// The mesh without the links there is no key for. P: pairsOf() of calc-mesh.js
export function thin(P, mesh, keys) {
  const { N, way, fixed } = P, stands = new Set(fixed);
  for (;;) {
    const links = mesh.pairs.filter((p) => !stands.has(p)).sort((a, b) => mesh.common(b) - mesh.common(a) || a - b), ends = links.map((p) => [Math.floor(p / N), p % N]);
    const purse = purseOf(ends, (e, p) => way[(ends[e][0] === p ? ends[e][1] : ends[e][0]) * N + p] > 0, keys);
    let gone = 0;
    links.forEach((p, e) => {
      if (!mesh.has(p)) return;
      const others = purse.keep(e);
      if (!others) return;
      const worst = others.reduce((x, f) => (mesh.common(links[f]) < mesh.common(links[x]) ? f : x), e);
      purse.drop(worst);
      mesh.del(links[worst]);
      gone++;
      if (worst !== e) purse.keep(e);
    });
    // what closes nothing any more gives its key back
    const idle = mesh.pairs.filter((p) => !stands.has(p) && !mesh.common(p));
    for (const p of idle) mesh.del(p);
    if (!gone && !idle.length) return;
  }
}
