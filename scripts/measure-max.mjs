// What «Максимум полей» comes to and how long it takes, on invented districts (tests/fixtures/districts.js);
// nothing is asked of any server.
//
//   node scripts/measure-max.mjs           fields, empty ground, way and time by kind and size
//   node scripts/measure-max.mjs chrome    the whole of a calculation in Chrome (CHROME: its path) at full
//                                          speed and slowed 4 and 6 times
//
// The browser slows a page and not its workers, so there the calculation runs on the page itself.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CHROME = process.env.CHROME || (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : 'google-chrome');
console.log(process.version, cpus()[0]?.model);

if (process.argv[2] === 'chrome') await inChrome(); else await table();

async function table() {
  const { measured } = await import('../tests/fixtures/max-run.js');
  const rows = measured();
  const mean = (list, of) => list.reduce((s, x) => s + of(x), 0) / list.length, km = (m) => +(m / 1000).toFixed(1), share = (x) => (100 * x).toFixed(1) + ' %';
  const lines = (groups) => Object.fromEntries(Object.entries(groups).map(([name, list]) => [name, {
    portals: Math.round(mean(list, (x) => x.n)), fields: Math.round(mean(list, (x) => x.fields)), empty: share(mean(list, (x) => x.empty)), emptiest: share(Math.max(...list.map((x) => x.empty))), km: km(mean(list, (x) => x.path)), ms: Math.round(mean(list, (x) => x.ms)) }]));
  const by = (of) => { const out = {}; for (const x of rows) (out[of(x)] ??= []).push(x); return out; };
  console.table(lines(by((x) => `${x.size} ${x.how}`)));
  console.table(lines(by((x) => `${x.kind} ${x.how}`)));
  console.log(`${rows.length} districts, ${rows.reduce((s, x) => s + x.fields, 0)} fields; throws that can't be made: ${rows.reduce((s, x) => s + x.bad, 0)}`);
}

async function inChrome() {
  const { build } = await import('esbuild');
  const { outputFiles: [{ text }] } = await build({ stdin: { contents: "import { timed } from './tests/fixtures/max-run.js'; window.timed = timed;", resolveDir: ROOT }, bundle: true, write: false, format: 'iife', define: { 'import.meta.env': '{}' } });
  const dir = mkdtempSync(join(tmpdir(), 'nitc-max-')), chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', '--no-first-run', `--user-data-dir=${dir}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  try {
    const port = await new Promise((done, fail) => {
      let said = '';
      chrome.on('error', fail).on('exit', () => fail(new Error('Chrome has closed')));
      chrome.stderr.on('data', (x) => { said += x; const got = /127\.0\.0\.1:(\d+)/.exec(said); if (got) done(got[1]); });
    });
    const page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((x) => x.type === 'page'), socket = new WebSocket(page.webSocketDebuggerUrl), waits = new Map();
    await new Promise((done) => { socket.onopen = done; });
    let n = 0;
    socket.onmessage = ({ data }) => { const { id, result, error } = JSON.parse(data); waits.get(id)?.(error || result?.exceptionDetails ? Promise.reject(new Error(JSON.stringify(error ?? result.exceptionDetails))) : result); };
    const ask = (method, params = {}) => new Promise((done) => { waits.set(++n, done); socket.send(JSON.stringify({ id: n, method, params })); });
    const run = async (expression) => (await ask('Runtime.evaluate', { expression, returnByValue: true })).result.value;
    await run(text);
    for (const n of [60, 100]) await run(`void timed(${JSON.stringify({ kind: 'even', n, how: 'clean', seed: 9 })})`); // warm
    for (const rate of [1, 4, 6]) {
      await ask('Emulation.setCPUThrottlingRate', { rate });
      const rows = [];
      for (const n of [100, 200, 300]) for (const how of ['clean', 'busy']) for (const kind of ['clusters', 'streets']) rows.push(await run(`timed(${JSON.stringify({ kind, n, how, seed: 5 })})`));
      console.log(`Chrome ×${rate}, ms: a new plan, a portal left out, «Пересчитать»`);
      console.table(rows.map(({ kind, n, how, fields, ...ms }) => ({ kind, n, how, fields, ...Object.fromEntries(Object.entries(ms).filter(([k]) => k !== 'seed').map(([k, x]) => [k, Math.round(x)])) })));
    }
    socket.close();
  } finally {
    const closed = new Promise((done) => { chrome.once('close', done); });
    if (chrome.kill()) await closed;
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}
