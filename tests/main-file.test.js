// The main file of the build is what the map needs at the start: the planning is a file of its own (planning-door.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const imports = (file) => [...readFileSync(file, 'utf8').matchAll(/^(?:import|export)\s(?:[^;'"]*?from\s+)?(['"])(\.[^'"]+)\1/gm)].map(([, , to]) => join(dirname(file), to));
function reached(from) {
  const seen = new Set(), go = (file) => { if (seen.has(file)) return; seen.add(file); if (file.endsWith('.js')) imports(file).forEach(go); };
  go(join(SRC, from));
  return [...seen].map((file) => relative(SRC, file).replaceAll('\\', '/'));
}

test('nothing the map starts with brings the planning along', () => {
  const main = reached('main.js'), planning = reached('plugins/planning.js');
  assert.ok(main.includes('plugins/planning-door.js') && main.length > 50 && planning.length > 80);
  // of the plans' own: the state of the screen among the settings, what is written of an export
  const allowed = ['plugins/plan-state.js'];
  const ours = main.filter((f) => /^(plugins\/(plan-|plans\.js|planning\.js|ring\.js|draw-(?!share)|sky-|run-|calc|type-|link-plan|area-)|state\/plan-)/.test(f) && f.endsWith('.js') && !allowed.includes(f));
  assert.deepEqual(ours, []);
  // and the styles are all in the main file, for their order
  assert.deepEqual(planning.filter((f) => f.endsWith('.css') && !main.includes(f)), []);
});
