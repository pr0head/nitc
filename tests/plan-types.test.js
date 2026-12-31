// The types of plans are told apart in their own files alone: a change of one is made there, and a new one is
// a description (plan-types.js) and a generator (calc-types.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { MAKERS } from '../src/plugins/calc-types.js';
import { KINDS, NONE, TYPE_OF } from '../src/plugins/plan-types.js';

const DIR = new URL('../src/plugins/', import.meta.url), types = Object.keys(KINDS).filter((type) => KINDS[type].mode);
// what is a type's own
const OWN = /^(type-|plan-types|calc-(types|star|wheel|nest|web|mosaic|max|mesh|pass|walk)\.js)/;

test('no code that all types share asks which type it is', () => {
  const asks = new RegExp(`(\\b(type|mode)|\\]) *[!=]==? *'(${[...types, ...types.map((t) => KINDS[t].mode)].join('|')})'|KINDS\\.(?!own\\b)\\w+`);
  for (const file of readdirSync(DIR).filter((f) => f.endsWith('.js') && !OWN.test(f))) {
    readFileSync(new URL(file, DIR), 'utf8').split('\n').forEach((line, i) => assert.doesNotMatch(line, asks, `${file}:${i + 1}`));
  }
});
test('one type doesn\'t take from another: what two of them need is in calc-common.js or calc-base.js', () => {
  const of = { star: ['type-star.js', 'calc-star.js', 'calc-wheel.js'], nest: ['type-nest.js', 'calc-nest.js'], web: ['type-web.js', 'calc-web.js'], mosaic: ['type-mosaic.js', 'calc-mosaic.js'], max: ['type-max.js', 'calc-max.js', 'calc-mesh.js', 'calc-pass.js', 'calc-walk.js'] };
  assert.deepEqual(Object.keys(of).sort(), [...types].sort(), 'a new type is listed here too');
  for (const [type, files] of Object.entries(of)) for (const file of files) for (const [, to] of readFileSync(new URL(file, DIR), 'utf8').matchAll(/from '\.\/([^']+)'/g)) {
    assert.ok(!Object.entries(of).some(([other, list]) => other !== type && list.includes(to)), `${file} takes from ${to}`);
  }
});
test('every type is described in full and has a generator', () => {
  assert.deepEqual(Object.keys(MAKERS).sort(), [...types].sort());
  assert.equal(Object.keys(TYPE_OF).length, types.length, 'no two have one mode');
  for (const type of types) {
    const kind = KINDS[type], { make, nothing } = MAKERS[type], keys = ['name', 'about', 'icon', 'limits', 'around', 'zones', 'own', 'ground', 'numbers', 'refusals'];
    assert.deepEqual(keys.filter((k) => !kind[k]), [], type);
    assert.deepEqual([typeof make, typeof nothing, typeof kind.anchors, typeof kind.picks], ['function', 'function', 'number', 'number'], type);
    if (kind.picks) assert.ok(kind.zones.first, `${type}: how many portals there are to look through is known before the anchors`);
    if (kind.anchors) assert.deepEqual([kind.anchor.each.length, !!kind.baseOf, !!kind.anchor.let], [kind.anchors, true, kind.picks > 0], type);
    if (kind.zones.most > 1) assert.ok(kind.zones.titles && kind.zones.full && kind.zones.bare, type);
    for (const { key, control } of kind.own) assert.ok(key in NONE && (!control || control.undo && (control.list || control.scale ? control.title : control.text)), `${type}: ${key}`);
  }
});
