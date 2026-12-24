import test from 'node:test';
import assert from 'node:assert/strict';
import { convertOld, readOld, stampOf, stepOld } from '../src/plugins/plan-legacy.js';
import { BROKEN, HALF, NOW, OLD, oldStore } from './fixtures/old-plans.js';

test('every kind of old plan comes over as it was, with its type and name', () => {
  const want = {
    drawn: ['own', 'Кафе', false], nest: ['own', 'Вокзал', false], layers: ['nest', '3 дек., 10:33', true],
    fields: ['max', '4 дек., 10:33 (2)', true], star: ['star', '14 дек. 2025, 10:33', true], named: ['own', 'От команды', false],
    unnamed: ['own', 'Импорт 14 дек., 10:33', true], draft: ['own', '8 дек., 09:05', true], noView: ['own', 'Без места', false],
  };
  const { records, active, broken, skipped } = readOld(oldStore());
  assert.deepEqual([records.length, active, broken, skipped], [Object.keys(OLD).length, OLD.noView.id, false, 0]);
  for (const [kind, old] of Object.entries(OLD)) {
    const { plan, entry, copy } = stepOld(records.find((r) => r.id === old.id), undefined, () => null, { now: NOW });
    assert.deepEqual([plan.type, plan.name, plan.auto], want[kind], kind);
    for (const k of ['id', 'created', 'updated', 'view', 'shapes']) assert.deepEqual(plan[k], old[k], `${kind}: ${k}`);
    assert.deepEqual([plan.area, plan.note, plan.past, plan.v], [old.area ?? null, '', [], 2]);
    assert.deepEqual([entry, copy], [[old.id, stampOf(old), stampOf(plan)], false]);
  }
});

test('broken entries are left out, the good ones beside them are not', () => {
  const { records, skipped } = readOld(oldStore([...BROKEN, OLD.drawn, HALF]));
  assert.deepEqual(records.map((r) => r.id), [OLD.drawn.id, HALF.id]);
  assert.equal(skipped, BROKEN.length - 1 + 1); // all but the emptied one, and the half
  assert.equal(convertOld(HALF, { now: NOW }).shapes.length, 1);
  for (const raw of ['{"active":', 'null', '{}', '[]']) assert.equal(readOld(raw).broken, true, raw);
  assert.equal(readOld(null).broken, false);
});
