// New Year dress-up, 15 Dec – 8 Jan local time: a dark base map, a Santa hat on the logo,
// snow caps on the floating panels, garlands of lights, the tracker's pins in Santa hats,
// a greeting once a day from 25 Dec on (earlier it would only
// nag), a short snowfall now and then, and a
// sleigh flying over when a portal or a tracker pin is tapped. On 31 Dec evening a
// countdown to midnight — the player's own midnight: the device clock and
// time zone — and fireworks in both factions' colours when it strikes.
// Looks only: no game data or rules change, no requests. One menu switch
// turns all of it off; only the sleigh can take taps, and moving parts stay
// home under "reduce motion" and in a hidden tab.
//
// ?newyear previews it any day; ?newyear=2026-12-31T23:59:30 also sets the
// clock (local time) to try the countdown and the fireworks.
import { prefs } from '../state/prefs.js';
import { bus, tools } from '../state/bus.js';
import { FACTION } from '../config.js';
import { sleighFrame, sleighProgress, sleighCatchPlan, sleighInputBusy } from './sleigh-flight.js';

const q = new URLSearchParams(location.search);
const PREVIEW = q.has('newyear');
const SHIFT = (() => {
  const t = q.get('newyear') ? new Date(q.get('newyear')).getTime() : NaN;
  return Number.isFinite(t) ? t - Date.now() : 0;
})();
const now = () => new Date(Date.now() + SHIFT);

export const HAT = '<svg class="ny-hat" width="24" height="20" viewBox="0 0 24 20" aria-hidden="true">' +
  '<path d="M3 15C4.5 8 10 2.5 17 3.5c2.6.4 4.4 3 4.2 8.2-1.6-2.6-4-3.6-6-2.4C13.4 10.6 13 13 13 15z" fill="#d32f2f"/>' +
  '<path d="M17 3.5c2.6.4 4.4 3 4.2 8.2-.6-1-1.4-1.8-2.2-2.2.2-2.8-.6-5-2-6z" fill="#9a1b1b" opacity=".55"/>' +
  '<rect x="1" y="13.6" width="14" height="5" rx="2.5" fill="#f4f8ff"/><circle cx="21.2" cy="12.4" r="2.6" fill="#f4f8ff"/></svg>';
export const SNOWFLAKE = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">' +
  '<path d="M12 2v20M3.3 7l17.4 10M3.3 17L20.7 7M9 3.5l3 2.5 3-2.5M9 20.5l3-2.5 3 2.5M3 11l3.6 1.2L5.8 16M21 11l-3.6 1.2.8 3.8M3 13l3.6-1.2M21 13l-3.6-1.2"/></svg>';
// a string of lights: fixed spacing, so the wire's sags meet the bulbs
export const garland = (cls = '') =>
  `<span class="ny-only ny-garland ${cls}" aria-hidden="true">${'<i></i>'.repeat(40)}</span>`;
const SLEIGH = '<svg viewBox="0 0 170 56" aria-hidden="true">' +
  '<path d="M44 22Q82 30 120 30M138 30h17" fill="none" stroke="#ffd54a" stroke-width="1"/>' +
  deer(100) + deer(135) +
  '<circle cx="22" cy="22" r="8" fill="#8d6e63"/>' +
  '<circle cx="36" cy="24" r="9" fill="#d32f2f"/><circle cx="38" cy="12.5" r="5" fill="#f5c9a8"/>' +
  '<path d="M33.2 13.5q4.8 11 9.6 0z" fill="#f4f8ff"/>' +
  '<path d="M33 10.5q4-9.5 11-2.5l2 1-2 1z" fill="#d32f2f"/><circle cx="46" cy="9" r="2" fill="#f4f8ff"/>' +
  '<rect x="32.5" y="8.6" width="11" height="2.6" rx="1.3" fill="#f4f8ff"/>' +
  '<path d="M12 28h46c6 0 9-4 10-10h4c0 10-6 21-16 21H18c-6 0-8-4-6-11z" fill="#c62828"/>' +
  '<path d="M14 31h48" stroke="#ffd54a" stroke-width="1.2"/>' +
  '<path d="M20 39v6M52 39v6M6 46h58c6 0 9-3 10-6" fill="none" stroke="#ffd54a" stroke-width="2.4" stroke-linecap="round"/></svg>';
function deer(x) {
  const c = '#8d5a3b', a = '#5d3a1a';
  return `<g fill="none" stroke="${c}" stroke-width="2.2" stroke-linecap="round">` +
    `<path d="M${x + 19} 35l5 6M${x + 16} 36l2 7M${x + 4} 34l-5 5M${x + 7} 36l-2 7M${x + 20} 30l5-8"/></g>` +
    `<ellipse cx="${x + 12}" cy="32" rx="11" ry="5" fill="${c}"/>` +
    `<ellipse cx="${x + 27}" cy="21" rx="4.2" ry="2.6" fill="${c}"/>` +
    `<path d="M${x + 25} 19l-2-6m1 3l-3-1M${x + 27} 19l1-6m-.5 3l3-1" fill="none" stroke="${a}" stroke-width="1.3" stroke-linecap="round"/>` +
    `<path d="M${x + 1} 30l-3-2" stroke="${c}" stroke-width="2" stroke-linecap="round"/>`;
}

const GREETED = 'nitc.nyGreeted';
const FIRED = 'nitc.nyFired'; // the year whose midnight was celebrated
const COUNT_FROM_H = 20;      // the countdown shows from 20:00 on 31 Dec
const SALUTE_MS = 60000;      // fireworks at midnight
const SNOW_MS = 25000;        // one snowfall
const SLEIGH_REST_MS = 30000; // between two flights
const FIREWORK = [FACTION.res.color, FACTION.enl.color, '#ffd54a', '#fff3c4'];

export function newYearSeason(d = now()) {
  const m = d.getMonth(), day = d.getDate();
  return (m === 11 && day >= 15) || (m === 0 && day <= 8) || PREVIEW;
}
// the greeting keeps to the holidays themselves: 25 Dec – 8 Jan
const greetingDays = (d) => (d.getMonth() === 11 && d.getDate() >= 25) || d.getMonth() === 0 || PREVIEW;
export const newYearOn = () => newYearSeason() && prefs.newYear;
// the theme class goes on <html> before any screen draws (login included)
export const applyNewYear = () => document.documentElement.classList.toggle('ny', newYearOn());

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};

export function mountNewYear(app, engine, menu, xm) {
  if (!newYearSeason()) return;
  const map = engine.map;
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const moving = () => newYearOn() && !still.matches && !document.hidden;
  // a winter night: the base map goes dark (engine.forceDark), the player's
  // own light/dark choice stays saved for after the season
  engine.forceDark(newYearOn());

  const sky = document.createElement('div');
  sky.className = 'ny-sky';
  const cv = document.createElement('canvas');
  const ctx = cv.getContext('2d');
  sky.append(cv);
  app.append(sky);

  // the menu switch, and the layers panel's «выключите «Новый год»»
  function setEnabled(on) {
    if (prefs.newYear === on) return;
    prefs.set({ newYear: on });
    applyNewYear();
    engine.forceDark(newYearOn());
    bus.emit('newYearChanged'); // the tracker's hatted pins
    if (!on) { stopAll(); xm?.clearEffect(); }
    tick();
  }
  menu.add({
    icon: SNOWFLAKE, label: 'Новый год', isOn: () => prefs.newYear,
    onClick: () => setEnabled(!prefs.newYear),
  });
  bus.on('disableNewYear', () => setEnabled(false));

  // ---- greeting: once a day, a moment after the map shows -----------------
  function hello(text, ms = 4000) {
    const t = document.createElement('div');
    t.className = 'ny-hello';
    t.innerHTML = `${HAT}<span></span>`;
    t.lastChild.textContent = text;
    app.append(t);
    setTimeout(() => t.classList.add('out'), ms);
    setTimeout(() => t.remove(), ms + 600);
  }
  function greeting(d) {
    const m = d.getMonth(), day = d.getDate();
    if (m === 0 && day === 7) return 'С Рождеством, агент!';
    if (m === 0) return `С Новым ${d.getFullYear()} годом, агент!`;
    return 'С наступающим Новым годом, агент!';
  }
  const today = now().toDateString();
  if (newYearOn() && greetingDays(now()) && store.get(GREETED) !== today) {
    store.set(GREETED, today);
    setTimeout(() => { if (newYearOn()) hello(greeting(now())); }, 1200);
  }

  // ---- one canvas, one frame loop: snow, fireworks, sleigh sparkles --------
  let flakes = [], sparks = [], rockets = [];
  let snowUntil = 0, saluteUntil = 0, nextRocket = 0, raf = 0, last = 0;
  let sleigh = null; // { el, t0, y0, retimed? }
  const dpr = () => Math.min(2, devicePixelRatio || 1);

  function kick() {
    if (raf || !moving()) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }
  function stopAll() {
    flakes = []; sparks = []; rockets = []; snowUntil = saluteUntil = 0;
    clearSleigh();
    app.querySelectorAll('.ny-hello').forEach((el) => el.remove());
    sky.classList.remove('night');
    ctx.clearRect(0, 0, cv.width, cv.height);
  }
  function frame(t) {
    raf = 0;
    if (!moving()) { stopAll(); return; }
    const dt = Math.min(50, t - last) / 1000; last = t;
    const w = app.clientWidth, h = app.clientHeight, k = dpr();
    if (cv.width !== Math.round(w * k) || cv.height !== Math.round(h * k)) {
      cv.width = Math.round(w * k); cv.height = Math.round(h * k);
    }
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // snow: a light fall, flakes drifting on a sway
    if (t < snowUntil && flakes.length < 90 && Math.random() < dt * 14) {
      flakes.push({ x: Math.random() * w, y: -6, r: 1.2 + Math.random() * 2.2, vy: 22 + Math.random() * 38,
        sw: 10 + Math.random() * 20, ph: Math.random() * 6.3, a: 0.55 + Math.random() * 0.4 });
    }
    // a faint dark rim keeps white flakes visible on a light base map
    flakes = flakes.filter((f) => {
      f.y += f.vy * dt; f.ph += dt * 1.3;
      if (f.y > h + 6) return false;
      const x = f.x + Math.sin(f.ph) * f.sw;
      ctx.globalAlpha = f.a * 0.35; ctx.fillStyle = '#1c2a3a';
      ctx.beginPath(); ctx.arc(x, f.y, f.r + 0.9, 0, 6.283); ctx.fill();
      ctx.globalAlpha = f.a; ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(x, f.y, f.r, 0, 6.283); ctx.fill();
      return true;
    });

    // fireworks: rockets rise and burst
    if (t < saluteUntil && t >= nextRocket) {
      nextRocket = t + 300 + Math.random() * 600;
      const top = h * (0.12 + Math.random() * 0.33), y = h + 6;
      rockets.push({ x: w * (0.12 + Math.random() * 0.76), y, vx: (Math.random() - 0.5) * 40,
        vy: -Math.sqrt(2 * 240 * (y - top)) });
    }
    ctx.globalCompositeOperation = 'lighter';
    rockets = rockets.filter((r) => {
      r.vy += 240 * dt; r.x += r.vx * dt; r.y += r.vy * dt;
      sparks.push({ x: r.x, y: r.y, vx: 0, vy: 20, life: 0.4, max: 0.4, c: '#ffd9a0', r: 1.2 });
      if (r.vy < 0) return true;
      burst(r.x, r.y);
      return false;
    });

    // the sleigh: flown here so its sparkles start where it is
    if (sleigh) {
      const s = sleighProgress(t, sleigh.t0, sleigh.retimed);
      if (s >= 1) { clearSleigh(); } else {
        const { x, y, angle } = sleighFrame(s, w, h, sleigh.y0);
        sleigh.el.disabled = sleighInputBusy(tools) || sleigh.el.classList.contains('xm-played');
        sleigh.el.tabIndex = !sleigh.el.disabled && x >= -14 && x < w - 24 ? 0 : -1;
        sleigh.el.style.transform = `translate(${x}px, ${y}px) rotate(${angle}deg)`;
        for (let i = 0; i < 2; i++) {
          sparks.push({ x: x + 8 + Math.random() * 20, y: y + 42 + Math.random() * 6, vx: -20 - Math.random() * 30,
            vy: 10 + Math.random() * 30, life: 0.9, max: 0.9, c: '#ffd54a', r: 1 + Math.random() });
        }
      }
    }

    sparks = sparks.filter((p) => {
      p.life -= dt;
      if (p.life <= 0) return false;
      const drag = Math.exp(-1.6 * dt);
      p.vx *= drag; p.vy = p.vy * drag + 90 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      ctx.globalAlpha = Math.min(1, (p.life / p.max) * 1.4);
      ctx.fillStyle = p.c;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283); ctx.fill();
      return true;
    });
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    // the city dims for the salute (and the last seconds before it)
    sky.classList.toggle('night', t < saluteUntil + 1500 || !big.hidden);

    if (flakes.length || sparks.length || rockets.length || sleigh || t < snowUntil || t < saluteUntil) {
      raf = requestAnimationFrame(frame);
    }
  }
  function burst(x, y) {
    const c = FIREWORK[Math.floor(Math.random() * FIREWORK.length)];
    const n = 55 + Math.floor(Math.random() * 30), v = 120 + Math.random() * 90;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283 + Math.random() * 0.1, sp = v * (0.55 + Math.random() * 0.45);
      const life = 1.1 + Math.random() * 0.7;
      sparks.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life, max: life, c, r: 1.3 + Math.random() * 0.9 });
    }
  }

  // ---- snow: a short fall every few minutes ---------------------------------
  function snow() {
    if (!moving()) return;
    snowUntil = performance.now() + SNOW_MS;
    kick();
  }
  setTimeout(function next() {
    snow();
    setTimeout(next, 180000 + Math.random() * 120000);
  }, 6000);

  // ---- fireworks ------------------------------------------------------------
  function salute(ms = SALUTE_MS) {
    if (!moving()) return;
    saluteUntil = performance.now() + ms;
    nextRocket = 0;
    kick();
  }

  // ---- the sleigh: a tap on a portal or a tracker pin -----------------------
  let sleighAt = 0;
  function clearSleigh() {
    sleigh?.unbind?.();
    sleigh?.el.remove();
    sleigh = null;
  }
  function sleighRear(el, offset) {
    if (sleigh?.el !== el) return;
    const start = performance.now();
    const from = sleighProgress(start, sleigh.t0, sleigh.retimed);
    const plan = sleighCatchPlan(start, from, offset, app.clientWidth, app.clientHeight, sleigh.y0);
    sleigh.retimed = plan.retimed;
    return plan.rear;
  }
  // not while a drawing tool takes portal taps as vertices; the draw panel
  // merely open (no tool picked) opens cards, so the sleigh flies
  function fly() {
    if (!moving() || sleigh || sleighInputBusy(tools) || Date.now() - sleighAt < SLEIGH_REST_MS) return;
    sleighAt = Date.now();
    const el = document.createElement('button');
    el.type = 'button';
    el.tabIndex = -1;
    el.className = 'ny-sleigh';
    el.innerHTML = SLEIGH.replace('</svg>',
      '<path class="xm-impact-zone" fill="transparent" stroke="transparent" stroke-width="8" stroke-linejoin="round" d="M7 43h8l-4-10v-6h5l-2-5 3-7h10l4 4 2-4-1-6 7-5 9 2 3 4-5 2-1 6-4 3 3 6h13l6-3 5-7h4v11l-5 10 5 1-3 5-6 4H7z M100 27l14-1 7 2 3-5-3-10 6-2 5 8v5l-7 9 3 9-5 3-5-8h-8l-3 8-7-2 3-7-6-4z M135 27l14-1 7 2 3-5-3-10 6-2 5 8v5l-7 9 3 9-5 3-5-8h-8l-3 8-7-2 3-7-6-4z"/></svg>');
    const unbind = xm?.bindTarget(el, engine, () => { el.classList.add('xm-played'); el.disabled = true; }, () => moving() && !sleighInputBusy(tools) && !el.disabled, (offset) => sleighRear(el, offset));
    sky.append(el);
    sleigh = { el, unbind, t0: performance.now(), y0: app.clientHeight * (0.25 + Math.random() * 0.3) };
    kick();
  }
  bus.on('portalClick', fly);
  map.getContainer().addEventListener('click', (ev) => { if (ev.target.closest?.('.trk-pin')) fly(); });

  // ---- countdown to the player's midnight ----------------------------------
  const chip = document.createElement('div');
  chip.className = 'ny-count';
  chip.hidden = true;
  const big = document.createElement('div');
  big.className = 'ny-big';
  big.hidden = true;
  app.append(chip, big);
  const pad = (v) => String(v).padStart(2, '0');
  let timer = 0;
  function tick() {
    clearTimeout(timer);
    const d = now(), m = d.getMonth(), day = d.getDate(), hr = d.getHours();
    const counting = newYearOn() && m === 11 && day === 31 && hr >= COUNT_FROM_H;
    let left = 0;
    if (counting) {
      left = Math.ceil((new Date(d.getFullYear() + 1, 0, 1).getTime() - d.getTime()) / 1000);
      const H = Math.floor(left / 3600), M = Math.floor((left % 3600) / 60), S = left % 60;
      chip.innerHTML = `${SNOWFLAKE}<span>До Нового года</span><b>${H ? `${H}:` : ''}${pad(M)}:${pad(S)}</b>`;
    }
    chip.hidden = !counting;
    big.hidden = !(counting && left <= 10);
    sky.classList.toggle('night', !big.hidden || performance.now() < saluteUntil);
    if (!big.hidden && big.textContent !== String(left)) {
      // a fresh digit each second: its beat starts anew
      big.innerHTML = '<span></span>';
      big.firstChild.textContent = String(left);
    }
    // midnight (or the app opened in the first hour of the year): once a year
    const year = String(d.getFullYear());
    if (newYearOn() && m === 0 && day === 1 && hr === 0 && store.get(FIRED) !== year && !document.hidden) {
      store.set(FIRED, year);
      store.set(GREETED, d.toDateString());
      hello(`С Новым ${year} годом, агент!`, 8000);
      salute(d.getMinutes() === 0 ? SALUTE_MS : 25000);
    }
    // to the next whole second near midnight, else once a minute
    const near = (m === 11 && day === 31 && hr >= COUNT_FROM_H) || (m === 0 && day === 1 && hr === 0);
    timer = setTimeout(tick, near ? 1000 - (d.getTime() % 1000) + 5 : 60000);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { tick(); kick(); } });
  tick();

  if (import.meta.env.DEV) Object.assign(window, { nySnow: snow, nySalute: salute, nySleigh: () => { sleighAt = 0; fly(); } });
}
