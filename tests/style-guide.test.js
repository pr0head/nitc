// docs/ui.md, «Токены» and «Шрифт», held against every style sheet: the sizes of the type, 14 px for bold alone,
// the font by var(--font), the colours by tokens. What is allowed or was there before is by name in
// fixtures/style-known.txt; a new line there needs a reason
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const ROOT = new URL('../', import.meta.url), SCALE = [11, 12, 13, 14];
const read = (name) => readFileSync(new URL(name, ROOT), 'utf8').replace(/\r\n/g, '\n');

// → [{selector, decls: [[property, value]]}], those inside @media too
function rulesOf(css) {
  const out = [], open = [];
  let text = '';
  const end = () => { const at = text.indexOf(':'); if (at > 0) open.at(-1)?.decls.push([text.slice(0, at).trim(), text.slice(at + 1).trim().replace(/\s+/g, ' ')]); text = ''; };
  for (const c of css.replace(/\/\*[\s\S]*?\*\//g, '')) {
    if (c === '{') { const rule = { selector: text.trim().replace(/\s+/g, ' '), decls: [] }; out.push(rule); open.push(rule); text = ''; }
    else if (c === '}') { end(); open.pop(); }
    else if (c === ';') end();
    else text += c;
  }
  return out;
}
const COLOUR = /#[0-9a-f]{3,8}\b|\b(?:rgb|hsl)a?\(/i;
// what of a rule the guide is against → [{said: 'property: value', why}]
function faults({ decls }) {
  const out = [], bold = decls.some(([p, v]) => (p === 'font-weight' && (v === 'bold' || +v >= 600)) || (p === 'font' && /\b(?:bold|[6-9]00)\b/.test(v)));
  for (const [p, v] of decls) {
    const add = (why) => out.push({ said: `${p}: ${v}`, why });
    if (p === 'font' || p === 'font-size') {
      const [, n, unit] = /(\d*\.?\d+)(px|r?em|%|v[wh]|pt)/.exec(v) ?? [];
      if (unit && (unit !== 'px' || !SCALE.includes(+n))) add(`a size off the scale (${SCALE.join(', ')} px)`);
      else if (+n === 14 && !bold) add('14 px is for a bold title, the text is 13');
    }
    if ((p === 'font' && !/var\(--font\)|^inherit$/.test(v)) || (p === 'font-family' && !/^(?:var\(--font\)|inherit)$/.test(v))) add('the font is var(--font)');
    // the tokens themselves have numbers, and so do the shadows in the guide
    if (!p.startsWith('--') && !/shadow$/.test(p) && COLOUR.test(v)) add('a colour is a token of :root');
  }
  return out;
}
const sheets = () => readdirSync(new URL('src/', ROOT), { recursive: true }).map((f) => 'src/' + f.replaceAll('\\', '/')).filter((f) => f.endsWith('.css')).sort();
const found = () => sheets().flatMap((file) => rulesOf(read(file)).flatMap((rule) => faults(rule).map(({ said, why }) => ({ line: `${file} | ${rule.selector} | ${said}`, why }))));

test('what the guide is against is seen, what it allows is not', () => {
  const why = (css) => rulesOf(css).flatMap(faults).map((x) => x.why.split(' ').slice(0, 3).join(' '));
  assert.deepEqual(why('.a { font: 14px var(--font); }'), ['14 px is']);
  assert.deepEqual(why('@media (x) { .a { font-size: 15px; } .b { font-size: 0.9em } }'), ['a size off', 'a size off']);
  assert.deepEqual(why('.a { font: 13px Arial; color: #fff; background: var(--x, #123) }'), ['the font is', 'a colour is', 'a colour is']);
  assert.deepEqual(why('/* 15px */ :root { --a: #fff; } .a { font: 600 14px var(--font); box-shadow: 0 0 2px #000; color: var(--a) } .b { font-weight: 700; font-size: 14px } .c { font: inherit }'), []);
});

test('the style sheets keep to docs/ui.md', () => {
  const known = new Set(read('tests/fixtures/style-known.txt').split('\n').filter((l) => l && !l.startsWith('#'))), now = found(), lines = new Set(now.map((x) => x.line));
  assert.ok(sheets().length > 10 && lines.size, 'the sheets are read');
  const fresh = now.filter((x) => !known.has(x.line)).map((x) => `${x.line}\n    ${x.why}`), gone = [...known].filter((l) => !lines.has(l));
  assert.equal(fresh.join('\n'), '', 'against docs/ui.md; if it must be so, add the line to tests/fixtures/style-known.txt with the reason');
  assert.equal(gone.join('\n'), '', 'no longer in the sheets: take these out of tests/fixtures/style-known.txt');
});
