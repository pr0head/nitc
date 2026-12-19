
import './xm-signal.css';
import { bus, tools } from '../state/bus.js';
import { grinchSprite } from './grinch-art.js';
import { moveSleighPress, nearSleighPress, sleighInputBusy } from './sleigh-flight.js';

const scannerLines = [
  'Тебе никто не поверит',
  'Ты ничего не докажешь',
  'Ключ не выпал. Сканер всё видел',
  'Агент, в журнале пусто',
  'XM собрана. Свидетелей нет',
  'Нет ключа — нет линка',
];

export function mountXmSignal(app) {
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const overlay = document.createElement('div');
  overlay.className = 'xm-sky';
  const notice = document.createElement('div');
  notice.className = 'xm-notice';
  notice.setAttribute('role', 'status');
  notice.setAttribute('aria-atomic', 'true');
  app.append(overlay, notice);

  let burst = null, hide = 0, nextLine = 0;
  const unobtrusive = () => !still.matches && !document.hidden && !sleighInputBusy(tools);

  function intercept(target, rear) {
    clearEffect();
    const box = app.getBoundingClientRect();
    const hit = target.getBoundingClientRect();
    const predicted = rear?.(700);
    const x = Math.max(26, Math.min(box.width - 26, predicted?.x ?? hit.left - box.left));
    const y = Math.max(28, Math.min(box.height - 70, predicted?.y ?? hit.top + hit.height / 2 - box.top));
    burst = document.createElement('div');
    burst.className = 'xm-burst';
    burst.setAttribute('aria-hidden', 'true');
    burst.style.left = `${x}px`;
    burst.style.top = `${y}px`;
    const originX = Math.max(54, Math.min(box.width - 54, x - 65));
    const originY = Math.max(y + 45, box.height - 102);
    const bloomX = Math.max(15, x - 9);
    const bloomY = Math.max(15, y - 11);
    const launcher = document.createElement('span');
    launcher.className = 'xm-launcher';
    launcher.innerHTML = grinchSprite('peek');
    launcher.style.left = `${originX - x}px`;
    launcher.style.top = `${originY - y}px`;
    const comet = document.createElement('span');
    comet.className = 'xm-comet';
    // Draw the same small holiday arc for the bright head and its growing ribbon.
    const fromX = originX - x + 24, fromY = originY - y - 10;
    const toX = bloomX - x, toY = bloomY - y;
    const bendX = fromX + (toX - fromX) * .34 + (fromX < toX ? 22 : -22);
    const bendY = fromY + (toY - fromY) * .54;
    const curve = `M ${fromX} ${fromY} Q ${bendX} ${bendY} ${toX} ${toY}`;
    const tailTrim = .12;
    const advance = (start, bend, end) => (1 - tailTrim) ** 2 * start + 2 * tailTrim * (1 - tailTrim) * bend + tailTrim ** 2 * end;
    const trimX = advance(fromX, bendX, toX), trimY = advance(fromY, bendY, toY);
    const trimBendX = bendX + (toX - bendX) * tailTrim, trimBendY = bendY + (toY - bendY) * tailTrim;
    const ribbon = `M ${trimX} ${trimY} Q ${trimBendX} ${trimBendY} ${toX} ${toY}`;
    comet.innerHTML = `<svg width="1" height="1" aria-hidden="true">
      <path class="xm-ribbon-glow" d="${ribbon}" pathLength="1"/>
      <path class="xm-ribbon-core" d="${ribbon}" pathLength="1"/>
      <g class="xm-light">
                <g transform="scale(1.5)">
        <circle class="xm-paper-ember" cx="-1" r="4.3"/>
        <circle class="xm-paper-ember-core" cx="-.3" r="1.8"/>
        <path d="M-9 2 7 2" fill="none" stroke="#483222" stroke-width="2.1" stroke-linecap="round"/>
        <path d="M-9 2 7 2" fill="none" stroke="#d7a260" stroke-width="1" stroke-linecap="round"/>
        <path d="M2-4h13v8H2L.5 2v-4z" fill="#fff1ce" stroke="#552e2a" stroke-width="1.2" stroke-linejoin="round"/>
        <path d="M3-3.5h2.5L9 3.5H6zm6 0h3L15 2v1.5h-2.5z" fill="#d84e43"/>
        <path d="M2.5-2.9h12" fill="none" stroke="#fff9e6" stroke-width=".6" opacity=".8"/>
        <path d="M14-5 23 0 14 5z" fill="#d7554c" stroke="#5d2b2b" stroke-width="1.15" stroke-linejoin="round"/>
        <path d="m15-3.7 5.7 3.3L15-1z" fill="#ffb182"/>
        </g>
        <animateMotion begin=".185s" dur=".510s" fill="freeze" path="${curve}" calcMode="paced" rotate="auto"/>
      </g>
    </svg>`;
    const bloom = document.createElement('span');
    bloom.className = 'xm-bloom';
    bloom.style.left = `${bloomX - x}px`;
    bloom.style.top = `${bloomY - y}px`;
    const fireworkScale = Math.min(1, Math.max(.64, box.width / 670));
    const edgeMargin = 135 * fireworkScale;
    const nearLeft = bloomX < edgeMargin, nearRight = bloomX > box.width - edgeMargin;
    for (let i = 0; i < 42; i++) {
      const spark = document.createElement('em');
      const inner = i >= 30;
      const fraction = inner ? (i - 30 + .55) / 12 : (i + .5) / 30;
      const sweep = nearLeft || nearRight ? Math.PI * .99 : Math.PI * 2;
      const toward = nearRight ? Math.PI : 0;
      const angle = toward + (fraction - .5) * sweep + (Math.random() - .5) * .1;
      const radius = fireworkScale * (inner ? 44 + Math.random() * 31 : 92 + Math.random() * 46);
      const dx = Math.cos(angle) * radius;
      const yScale = Math.sin(angle) < 0 ? Math.min(1, (bloomY - 5) / (135 * fireworkScale)) : 1;
      const dy = Math.sin(angle) * radius * .85 * yScale;
      spark.className = `${fraction < .5 ? 'xm-blue' : 'xm-green'}${inner ? ' xm-inner-spark' : ''}`;
      spark.style.setProperty('--spark-dx', `${dx}px`);
      spark.style.setProperty('--spark-dy', `${dy}px`);
      spark.style.setProperty('--spark-turn', `${Math.atan2(dy, dx)}rad`);
      spark.style.setProperty('--spark-tail', `${(inner ? 2 : 8) + Math.random() * (inner ? 3 : 7)}px`);
      spark.style.setProperty('--spark-delay', `${inner ? 410 + Math.floor(Math.random() * 90) : Math.floor(Math.random() * 100)}ms`);
      bloom.append(spark);
    }
    burst.append(launcher, comet, bloom);
    const motes = document.createElement('span');
    motes.className = 'xm-motes';
    motes.style.left = `${bloomX - x + 3}px`;
    motes.style.top = `${bloomY - y + 44}px`;
    for (let i = 0; i < 24; i++) {
      const spark = document.createElement('i');
      const a = i * 2.399963 + Math.random() * .28;
      const r = 27 + 49 * Math.sqrt(Math.random());
      spark.style.setProperty('--dx', `${Math.cos(a) * r}px`);
      spark.style.setProperty('--dy', `${Math.sin(a) * r * .52}px`);
      spark.style.setProperty('--delay', `${Math.floor(Math.random() * 45)}ms`);
      spark.style.setProperty('--drift', `${Math.random() * 5 - 2.5}px`);
      spark.style.setProperty('--mote-size', `${1.8 + Math.random() * 2.35}px`);
      spark.style.setProperty('--light', String(.26 + Math.random() * .53));
      spark.style.setProperty('--gather-x', `${12 + Math.random() * 6}px`);
      spark.style.setProperty('--gather-y', `${-6 + Math.random() * 6}px`);
      motes.append(spark);
    }
    burst.append(motes);
    const thief = document.createElement('span');
    thief.className = 'xm-thief';
    burst.style.setProperty('--escape', x > box.width - 135 ? '-1' : '1');
    const cube = document.createElement('span');
    cube.className = 'xm-cube';
    cube.innerHTML = '<svg viewBox="0 0 52 54"><path d="m6 12 27-6 14 10-2 28-29 7L5 35z" fill="#141820" fill-opacity=".26"/><path d="m7 13 25-6 15 9M7 13 6 36l10 14m-10-14 26-7 13 15M32 7v22" stroke="#718094" stroke-width="3.3" fill="none" stroke-linejoin="bevel"/><path d="m32 8 2 0 1 21-3 2-2-2zM6 35l4-2 11 13-4 3z" fill="#b277a4"/><path d="m13 24 6-7 13-2 7 4 2 17-7 6-12 3-8-4z" fill="#9981b8"/><path d="m13 22 10-6 10 1 6 5-6 7-13 2z" fill="#e2bbec"/><path d="m15 26 6-3 5 2 8-5 5 3 1 14-9 5-9 2-7-5z" fill="#ce9fd8"/><path d="m17 26 6 1 7-4 7 1-3 4 3 3-4 3 3 4-9 1-4 4-6-4 2-5-3-3z" fill="#f3def7"/><path d="m19 28 7-1 5 2-1 6-6 1-3 5-3-3 2-5z" fill="#fffbff"/><path d="M5 12 8 10l13 12-4 4zM17 23l30-7 2 3-29 9z" fill="#a5b2b9"/><path d="m17 24 4 2 0 23-5 2zM45 18l4 0-2 27-3 1zM17 49l29-7 1 3-29 8z" fill="#677785"/><path d="m18 27 3-1 28-7-1 2-27 7v20l-2 1zM5 12l2-1 11 11-2 2z" fill="#ca43ac"/></svg>';
    const key = document.createElement('span');
    key.className = 'xm-key';
    key.innerHTML = '<svg viewBox="0 0 62 47"><path d="M3 16v-8h8m40 0h8v8m0 15v8h-8m-40 0H3v-8" fill="none" stroke="#7ab5b6" stroke-width=".85"/><path d="m6 15 9-5 11 5-1 9-10 5-8-5z" fill="#a47e35"/><path d="m6 15 9-5 11 5-10 4z" fill="#dbba68"/><path d="m12 13 10-6 17 10 16 15 3 7-9 5-8-4-16-13z" fill="#8a672d"/><path d="m12 13 10-6 17 10 16 15-8 6-8-3-16-14z" fill="#e0bf6f"/><path d="m12 13 6 2 8 9 15 13 6 1 1 6-8-4-14-12-5-6-6 1z" fill="#b48b3a"/><path d="m19 12 4-3 14 9 15 13-5 3-7-4-14-12z" fill="#f5dc8e"/><path d="m27 17 6-3 2 1-6 3z m3 3 6-4 2 2-6 3z m3 2 6-3 2 2-6 3z m4 3 6-3 2 2-6 3z" fill="#795724"/><path d="m40 28 5-3 9 7-5 4z" fill="#784c7a"/><path d="m43 28 2-1 6 5-2 2z" fill="#b479aa"/><path d="m48 38 7-6 3 7-9 5z" fill="#c4984b"/><path d="m49 39 7-5m-8 2 7-4" fill="none" stroke="#f1d488" stroke-width=".7"/></svg>';
    cube.style.left = `${bloomX - x - 18}px`;
    cube.style.top = `${bloomY - y - 18}px`;
    key.style.left = `${bloomX - x - 25}px`;
    key.style.top = `${bloomY - y - 17}px`;
    thief.style.left = `${originX - x - 34}px`;
    thief.style.top = `${originY - y - 19}px`;
    thief.style.setProperty('--run-x', `${bloomX - originX + 8}px`);
    thief.style.setProperty('--run-y', `${bloomY - originY + 45}px`);
    thief.innerHTML = grinchSprite('run');
    burst.append(cube, key, thief);
    overlay.append(burst);
    hide = setTimeout(() => {
      burst?.remove();
      burst = null;
      notice.textContent = scannerLines[nextLine];
      nextLine = (nextLine + 1) % scannerLines.length;
      notice.classList.add('is-visible');
      hide = setTimeout(clearEffect, 1650);
    }, 3170);
  }

  function clearEffect() {
    clearTimeout(hide);
    burst?.remove();
    burst = null;
    notice.classList.remove('is-visible');
    notice.replaceChildren();
  }

  function bindTarget(target, { map, portalAtPointer }, onCatch, enabled = unobtrusive, rear) {
    target.type = 'button';
    target.classList.add('xm-target');
    target.setAttribute('aria-label', 'Поймать сани');
    const outline = target.querySelector('.xm-impact-zone');
    const mapRoot = map.getContainer();
    const lifetime = new AbortController();
    const options = { capture: true, signal: lifetime.signal };
    let press = null, tap = null;
    const overSleigh = (ev) => {
      const matrix = outline?.getScreenCTM();
      if (!matrix) return false;
      const p = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(matrix.inverse());
      return outline.isPointInFill(p) || outline.isPointInStroke(p);
    };
    const activate = (ev) => {
      if (!enabled()) return;
      ev.stopImmediatePropagation();
      ev.preventDefault();
      tap = null;
      intercept(target, rear);
      onCatch();
    };

    // The sleigh is pointer-transparent so Leaflet receives the real pan
    // gesture. Only a verified short tap is consumed, before the map's click.
    app.addEventListener('pointerdown', (ev) => {
      tap = press = null;
      if (!enabled() || !ev.isPrimary || ev.button !== 0 || !mapRoot.contains(ev.target) ||
          ev.target.closest?.('.leaflet-control, .leaflet-interactive') || !overSleigh(ev) || portalAtPointer?.(ev)) return;
      press = { id: ev.pointerId, x: ev.clientX, y: ev.clientY };
    }, options);
    window.addEventListener('pointermove', (ev) => {
      press = moveSleighPress(press, ev);
    }, options);
    window.addEventListener('pointerup', (ev) => {
      if (press?.id !== ev.pointerId) return;
      if (nearSleighPress(press, ev)) tap = { x: ev.clientX, y: ev.clientY, at: performance.now() };
      press = null;
    }, options);
    window.addEventListener('pointercancel', (ev) => {
      if (press?.id === ev.pointerId) press = null;
    }, options);
    app.addEventListener('click', (ev) => {
      if (ev.target === target && ev.detail === 0) activate(ev); // native button keyboard input
      else if (tap && performance.now() - tap.at < 650 && nearSleighPress(tap, ev, 10) && !portalAtPointer?.(ev)) activate(ev);
    }, options);
    const cancelMapGesture = () => { tap = press = null; };
    map.on?.('dragstart zoomstart', cancelMapGesture);
    return () => {
      map.off?.('dragstart zoomstart', cancelMapGesture);
      lifetime.abort();
    };
  }
  bus.on('toolActivated', () => { if (!unobtrusive()) clearEffect(); });
  document.addEventListener('visibilitychange', () => { if (!unobtrusive()) clearEffect(); });
  still.addEventListener('change', () => { if (still.matches) clearEffect(); });
  return { bindTarget, clearEffect };
}
