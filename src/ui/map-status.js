// Map status: the zoom chip in the navigation plate (z15), and on a tap the
// panel of what the map shows right now, from the server's own LOD metadata.
// One table, by owner:
//            всего   ●res  ●enl  ●neu
//   порталы    156     25     1   130   (in the frame)
//   линки       58     50     8
//   поля        29     20     9
// zoom < 15 is the links-only LOD: only portals with links or fields are known
// (link ends, field corners, coloured by their link or field); a note says so,
// and one more says when shorter links are dropped at this zoom.
// A layer cut at the per-response cap shows amber, with a note, and turns the
// chip amber; a failed load turns it red. On loading/error the last good
// counts stay, so the panel never blanks out.
// Below the table: a button that drops the point (pin.js) at the map's centre,
// to share the place — or brings the point there if it is already up.
import { FACTION } from '../config.js';
import { errText } from './errors.js';
import { backOpen, backClosed, afterBack } from './back.js';
import { bus } from '../state/bus.js';

const fmtLen = (m) => (m >= 1000 ? `${+(m / 1000).toFixed(1)} км` : `${m} м`);

export function createMapStatus() {
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.className = 'mstat-chip';
  chip.title = 'Масштаб и данные карты';
  chip.setAttribute('aria-expanded', 'false');
  const panel = document.createElement('div');
  panel.className = 'mstat';
  panel.hidden = true;
  panel.innerHTML =
    '<div class="ui-head"><span class="ui-title">Карта в кадре</span>' +
    '<button type="button" class="ui-icon" title="Закрыть">&times;</button></div>' +
    '<div class="mstat-body"></div>' +
    '<div class="mstat-foot"><button type="button" class="ui-btn mstat-mark">' +
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">' +
    '<circle cx="12" cy="12" r="6"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>' +
    '<span>Отметить центр карты</span></button></div>';
  const body = panel.querySelector('.mstat-body');
  const mark = panel.querySelector('.mstat-mark');
  // after the panel's Back entry is gone, or it would take the new #ll= along
  mark.addEventListener('click', () => { setOpen(false); afterBack(() => bus.emit('markCenter')); });
  bus.on('pinChange', ({ on }) => {
    mark.querySelector('span').textContent = on ? 'Перенести точку в центр' : 'Отметить центр карты';
  });
  panel.querySelector('.ui-icon').addEventListener('click', () => setOpen(false));

  let last = null;               // last successful load
  let state = { text: 'загрузка…' };
  let zoom = null;

  const FACS = ['res', 'enl', 'neu'];
  const note = (text) => `<div class="mstat-note">${text}</div>`;

  function paint() {
    const t = last?.truncated || {};
    chip.textContent = zoom != null ? `z${zoom}` : 'z';
    chip.classList.toggle('is-loading', !!state.loading);
    chip.classList.toggle('is-err', !!state.err);
    chip.classList.toggle('is-warn', !state.err && Object.values(t).some(Boolean));
    let html = '';
    if (last) {
      const c = last.counts;
      const lod = last.portalsOmitted || last.lod?.has_portals === false;
      const minLen = last.lod?.min_link_length_m || 0;
      // a row: name, total, then one cell per faction ('' where it has none)
      const line = (k, n, cut) => {
        const cls = cut ? ' mstat-warn' : '';
        const total = FACS.reduce((s, f) => s + (n[f] || 0), 0);
        return `<span class="mstat-k">${k}</span><span class="mstat-n${cls}">${total}</span>` +
          FACS.map((f) => `<span class="mstat-n${cls}">${n[f] ?? ''}</span>`).join('');
      };
      html += '<div class="mstat-grid"><span></span><span class="mstat-h">всего</span>' +
        FACS.map((f) => `<span class="mstat-h" title="${FACTION[f].name}"><i style="background:${FACTION[f].color}"></i></span>`).join('') +
        line(lod ? 'порталы*' : 'порталы', lod ? c.corners : c.portals, lod ? t.links || t.fields : t.portals) +
        line('линки', c.links, t.links) +
        line('поля', c.fields, t.fields) + '</div>';
      if (lod) html += note('* только с линками и полями');
      if (minLen > 0) html += note(`линки короче ${fmtLen(minLen)} на этом зуме скрыты`);
      if (Object.values(t).some(Boolean)) html += note('<span class="mstat-warn">ответ обрезан, счёт неполный: приблизьте карту</span>');
    }
    html += `<div class="mstat-row"><span class="mstat-k">карта</span>` +
      `<span class="${state.err ? 'mstat-err' : ''}">${state.text}</span></div>`;
    body.innerHTML = html;
  }

  // Portals in the frame only: a long link's far end or a big field's corner
  // may lie outside it; corners carry their link's or field's owner. Links and
  // fields are the ones the server gave for the frame (they cross it).
  function count(data, b) {
    const inside = (p) => p.lat >= b.s && p.lat <= b.n && p.lng >= b.w && p.lng <= b.e;
    const by = (list, n, keep = () => true) => {
      for (const x of list) if (keep(x) && n[x.faction] != null) n[x.faction]++;
      return n;
    };
    return {
      portals: by(data.portals, { res: 0, enl: 0, neu: 0 }, inside),
      corners: by(data.corners, { res: 0, enl: 0 }, inside),
      links: by(data.links, { res: 0, enl: 0 }),
      fields: by(data.fields, { res: 0, enl: 0 }),
    };
  }

  // s: engine onStatus payload
  function update(s) {
    if (s.zoom != null) zoom = Math.round(s.zoom);
    if (s.loading) state = { text: 'загрузка…', loading: true };
    else if (s.error) state = { text: errText(s.error, s.retryAfter), err: true };
    else {
      last = { ...s, counts: count(s.data, s.bbox) };
      state = { text: 'готово' };
    }
    paint();
  }

  // ---- open / close: the chip toggles; ×, Back, a tap elsewhere close ----
  const close = () => setOpen(false);
  function setOpen(open) {
    if (open === !panel.hidden) return;
    panel.hidden = !open;
    chip.setAttribute('aria-expanded', String(open));
    chip.classList.toggle('on', open);
    if (open) backOpen(close); else backClosed(close);
  }
  chip.addEventListener('click', () => setOpen(panel.hidden));
  document.addEventListener('pointerdown', (e) => {
    if (!panel.hidden && !panel.contains(e.target) && !chip.contains(e.target)) setOpen(false);
  });

  // the chip follows the zoom at once, not only after a load
  function mount(map, bar, wrap) {
    map.on('zoomend', () => { zoom = Math.round(map.getZoom()); paint(); });
    zoom = Math.round(map.getZoom());
    bar.prepend(chip);
    wrap.append(panel);
    paint();
  }

  return { update, mount };
}
