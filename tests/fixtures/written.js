// A text against the one written down in type-steps/, see type-steps.test.js
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const DIR = new URL('./type-steps/', import.meta.url);
export function same(name, text) {
  const file = new URL(`${name}.txt`, DIR);
  if (process.env.UPDATE) { mkdirSync(DIR, { recursive: true }); writeFileSync(file, text + '\n'); return; }
  const was = readFileSync(file, 'utf8').replace(/\r\n/g, '\n').trimEnd().split('\n'), is = text.split('\n'), off = is.findIndex((x, i) => x !== was[i]), at = off < 0 ? is.length : off;
  assert.ok(off < 0 && is.length === was.length, `«${name}» isn't what it was. Line ${at + 1}, ${is.slice(0, at + 1).findLast((x) => x.startsWith('#'))}\nwas: ${was[at]}\nnow: ${is[at]}`);
}
