// «Дальше» of the linking: the step it names is the one that opens
import test from 'node:test';
import assert from 'node:assert/strict';
import { createNext } from '../src/plugins/run-next.js';
import { gameOf } from './fixtures/walk-game.js';
import { randomWar, rng } from './fixtures/random-plans.js';

// the keys as the app has them
const asked = ({ input, keys }) => ({ ...input, ...(keys && { stock: undefined, keys: new Map(keys) }) });

test('В9: played on random wars, with steps passed over and an order of the player\'s own, the step named opens', () => {
  let went = 0, back = 0, own = 0, other = 0, looked = 0;
  for (let seed = 1; seed <= 250; seed++) {
    const r = rng(seed), g = gameOf(randomWar(r)), ahead = createNext();
    g.stock(); g.turn(g.load());
    for (let k = 0; k < 40 && g.step() && !g.step().done; k++) {
      let st = g.step(), next = ahead.show(g.now, st, asked(g));
      if (!next) break;
      const was = g.now.steps.indexOf(next) < g.i;
      let can = true;
      for (const t of st.tasks) if (!t.mark) can &&= !g.act(st, t);
      // all but the last throw, and the player looks at it once more
      const { key } = st.portal, last = st.todo[st.todo.length - 1];
      for (const e of st.todo) if (e !== last) can &&= !g.throw(e);
      if (can && last && (st.todo.length > 1 || st.tasks.length)) {
        g.stock(); g.turn(g.load()); st = g.step();
        if (st.portal.key !== key || st.done || st.todo.length !== 1) break;
        const razed = next.tasks.some((t) => t.kind === 'raze'); next = ahead.show(g.now, st, asked(g)); looked += razed;
        if (!next) break;
      }
      const name = next.portal.key;
      if (last) can &&= !g.throw(last);
      if (!can) break;
      g.stock();
      g.turn(g.load());
      const s = g.now.steps, done = s.find((x) => x.portal.key === st.portal.key && x.done && (st.links.length ? x.links.some((e) => st.links.some((v) => v.id === e.id)) : x.stop));
      if (!done) break;
      const to = ahead.after(g.now, done);
      if (to < 0) { assert.ok(!next.tasks.some((t) => t.kind === 'raze'), `seed ${seed} step ${k}`); other++; break; } // there is no need of it any more
      assert.deepEqual([s[to].portal.key, s[to].done], [name, false], `seed ${seed} step ${k}`);
      went++; back += was; own += g.now.own ? 1 : 0;
      g.go(r.chance(0.3) && to + 1 < s.length && !s[to + 1].done ? to + 1 : to); // some are passed over
    }
  }
  assert.ok(went > 800 && back > 70 && own > 300 && went - own > 300 && looked > 15 && other < went / 100, `${went} ${back} ${own} ${other} ${looked}`);
});
