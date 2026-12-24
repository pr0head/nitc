// Attribution for original additions in NITC PR #33: see repository-root NOTICE.md (GPLv3 section 7(b)).
// The layers toolbar item, a two-column panel (stacked on narrow screens):
//   left  — base map, its theme and tune + portal/field highlight
//   right — portal levels, type × faction filters and layer opacity, applied
//           live against loaded data without a refetch
import { FACTION, TRACK } from '../config.js';
import { ARC_OPTS, TEXT_OPTS, LABEL_OPTS, TOP_COLOR, BOT_COLOR } from '../map/highlight.js';
import { DEFAULT_LAYER_OPACITY, TUNE_RANGE } from '../state/prefs.js';
import { bus } from '../state/bus.js';
import { addToolbarButton } from './toolbar.js';
import { mountExternalPortals } from './external-portals-layer.js';

const LAYERS_ICON =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>';

const LEVEL_OPTS = [['0', 'Нейтр.'], ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => [String(n), String(n)])];
const MATRIX_ROWS = [['portals', 'Порталы'], ['links', 'Линки'], ['fields', 'Поля'], ['agents', 'Агенты']];
const MATRIX_COLS = [['res', 'RES'], ['enl', 'ENL']];
const THEMES = [['light', 'Светлая', ''], ['dark', 'Тёмная', ''], ['auto', 'Авто', 'Как в системе']];
const TUNES = [['b', 'Яркость'], ['c', 'Контраст'], ['s', 'Насыщенность']];

export function mountLayers(container, engine) {
  const f = engine.prefs.filters;
  const { panel } = addToolbarButton(container, { icon: LAYERS_ICON, title: 'Слои и фильтры' });
  panel.classList.add('tb-layers');

  // column 1: base map, its theme and tune, then the highlight overlay
  const col1 = col();
  const bases = Object.entries(engine.baseMaps).map(([id, b]) => [id, b.label]);
  select(col1, 'Подложка', bases, () => engine.prefs.baseMap, (id) => engine.setBaseMap(id));
  themeRow(col1);
  tuneControls(col1);
  const h = engine.prefs.highlight;
  sep(col1); head(col1, 'Подсветка');
  select(col1, 'Верх', ARC_OPTS, () => h.top, (v) => engine.setHighlight({ top: v }), TOP_COLOR);
  select(col1, 'Низ', ARC_OPTS, () => h.bottom, (v) => engine.setHighlight({ bottom: v }), BOT_COLOR);
  select(col1, 'Текст', TEXT_OPTS, () => h.text, (v) => engine.setHighlight({ text: v }));
  select(col1, 'Подписи', LABEL_OPTS, () => h.label, (v) => engine.setHighlight({ label: v }));
  chips(col1, 'Поля', [
    ['Площадь', () => h.fieldArea, (v) => engine.setHighlight({ fieldArea: v })],
    ['MU', () => h.fieldMu, (v) => engine.setHighlight({ fieldMu: v })],
  ]);

  // column 2: filters
  const col2 = col();
  head(col2, 'Фильтры');
  levelRange(col2);
  matrix(col2);
  opacityControls(col2);
  sep(col2); mountExternalPortals(col2, engine);

  panel.append(col1, col2);

  // "from – to": moving one end past the other drags the other along
  function levelRange(parent) {
    const row = document.createElement('div'); row.className = 'tb-sel';
    const lab = document.createElement('span'); lab.className = 'tb-sel-l'; lab.textContent = 'Уровни';
    const box = document.createElement('span'); box.className = 'tb-range';
    const lo = levelSelect('от'), hi = levelSelect('до');
    const sync = () => { lo.value = String(f.minLevel); hi.value = String(f.maxLevel); };
    lo.addEventListener('change', () => {
      const v = +lo.value; engine.setFilter({ minLevel: v, maxLevel: Math.max(v, f.maxLevel) }); sync();
    });
    hi.addEventListener('change', () => {
      const v = +hi.value; engine.setFilter({ maxLevel: v, minLevel: Math.min(v, f.minLevel) }); sync();
    });
    sync();
    box.append(lo, document.createTextNode('–'), hi);
    row.append(lab, box); parent.append(row);
  }
  function levelSelect(title) {
    const sel = document.createElement('select'); sel.title = title; sel.setAttribute('aria-label', 'Уровень ' + title);
    for (const [v, t] of LEVEL_OPTS) {
      const o = document.createElement('option'); o.value = v; o.textContent = t; sel.append(o);
    }
    return sel;
  }

  // type × faction: a cell toggles one pair; a column/row heading turns its
  // whole line on, or off when it is all on already. The agents row (tracker)
  // greys out below the tracker's zoom, with a hint.
  function matrix(parent) {
    const grid = document.createElement('div'); grid.className = 'tb-mx';
    const boxes = []; // [row, fac, input]
    const paint = () => { for (const [r, fac, inp] of boxes) inp.checked = !!f.show[r][fac]; };
    const toggle = (cells) => {
      const on = !cells.every(([r, fac]) => f.show[r][fac]);
      for (const [r, fac] of cells) f.show[r][fac] = on;
      engine.setFilter({}); paint();
    };
    grid.append(document.createElement('span'));
    for (const [fac, name] of MATRIX_COLS) {
      const b = mxBtn(name, 'Все объекты ' + FACTION[fac].name, () => toggle(MATRIX_ROWS.map(([r]) => [r, fac])));
      b.style.color = FACTION[fac].color;
      grid.append(b);
    }
    const gated = [];
    for (const [r, label] of MATRIX_ROWS) {
      const rowBtn = mxBtn(label, label + ': обе фракции', () => toggle(MATRIX_COLS.map(([fac]) => [r, fac])), 'tb-mx-row');
      grid.append(rowBtn);
      if (r === 'agents') {
        const hint = document.createElement('span'); hint.className = 'tb-mx-hint'; hint.textContent = 'приблизьте карту';
        rowBtn.append(hint); gated.push(rowBtn);
      }
      for (const [fac] of MATRIX_COLS) {
        const cell = document.createElement('label'); cell.className = 'tb-mx-cell';
        if (r === 'agents') gated.push(cell);
        const inp = document.createElement('input'); inp.type = 'checkbox';
        inp.setAttribute('aria-label', label + ' ' + FACTION[fac].name);
        inp.addEventListener('change', () => { f.show[r][fac] = inp.checked; engine.setFilter({}); });
        boxes.push([r, fac, inp]);
        cell.append(inp); grid.append(cell);
      }
    }
    paint();
    parent.append(grid);
    const gate = () => {
      const off = engine.map.getZoom() < TRACK.minZoom;
      for (const x of gated) {
        x.classList.toggle('tb-mx-off', off);
        x.querySelectorAll('input, button').forEach((i) => { i.disabled = off; });
        if (x.tagName === 'BUTTON') x.disabled = off;
      }
    };
    engine.map.on('zoomend', gate); gate();
  }
  function mxBtn(text, title, on, cls = '') {
    const b = document.createElement('button'); b.type = 'button';
    b.className = ('tb-mx-h ' + cls).trim(); b.textContent = text; b.title = title;
    b.addEventListener('click', on);
    return b;
  }

  // light | dark | auto, one for every base map; a seasonal theme that forces
  // the dark map locks it; a line under it says why and switches the seasonal
  // theme off in place (the sliders still tune the dark theme)
  function themeRow(parent) {
    const row = document.createElement('div'); row.className = 'tb-sel';
    const lab = document.createElement('span'); lab.className = 'tb-sel-l'; lab.textContent = 'Тема';
    const seg = document.createElement('div'); seg.className = 'seg tb-theme';
    seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'Тема подложки');
    const btns = THEMES.map(([mode, text, title]) => {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = text;
      if (title) b.title = title;
      b.addEventListener('click', () => engine.setBaseTheme(mode));
      seg.append(b);
      return [mode, b];
    });
    // forced: «Тёмная» is what the map shows (the player's choice stays saved)
    const paint = (t) => {
      for (const [mode, b] of btns) {
        const on = (t.forced ? 'dark' : t.mode) === mode;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', String(on));
        b.disabled = t.forced;
      }
      note.hidden = !t.forced;
      if (t.forced) seg.setAttribute('aria-describedby', note.id);
      else seg.removeAttribute('aria-describedby');
    };
    const note = document.createElement('div'); note.className = 'tb-theme-note';
    note.id = 'tb-theme-note'; note.textContent = 'Сменить: ';
    const off = document.createElement('button'); off.type = 'button'; off.className = 'tb-theme-off';
    off.textContent = 'выключите «Новый год»';
    off.addEventListener('click', () => {
      const focused = document.activeElement === off;
      bus.emit('disableNewYear');
      // the line is gone: the keyboard lands on the theme the player had
      if (focused && note.hidden) btns.find(([mode]) => mode === engine.prefs.baseTheme)?.[1].focus();
    });
    note.append(off);
    paint(engine.baseTuneNow());
    bus.on('baseThemeChanged', paint);
    row.append(lab, seg); parent.append(row, note);
  }

  // brightness, contrast and saturation of the theme in effect, over any base map
  // (the theme row above says which one: no caption of its own)
  function tuneControls(parent) {
    const details = document.createElement('details'); details.className = 'tb-opacity tb-tune';
    const summary = document.createElement('summary'); summary.textContent = 'Настройка подложки';
    details.append(summary);
    const rows = TUNES.map(([k, label]) => [k, rangeRow(details, label, label, TUNE_RANGE[k], 5,
      (v) => engine.setBaseTune({ [k]: v }), () => engine.prefs.save())]);
    const reset = document.createElement('button'); reset.type = 'button';
    reset.className = 'tb-chip tb-opacity-reset'; reset.textContent = 'По умолчанию';
    reset.addEventListener('click', () => engine.resetBaseTune());
    details.append(reset);
    const paint = (t) => { for (const [k, r] of rows) r.set(t[k]); };
    paint(engine.baseTuneNow());
    bus.on('baseThemeChanged', paint);
    parent.append(details);
  }

  function opacityControls(parent) {
    const details = document.createElement('details'); details.className = 'tb-opacity';
    const summary = document.createElement('summary'); summary.textContent = 'Непрозрачность слоёв';
    details.append(summary);

    const controls = [];
    for (const [id, label] of [...MATRIX_ROWS, ['drawings', 'Рисунки']]) {
      const r = rangeRow(details, label, `Непрозрачность: ${label}`, [0, 100], 1,
        (v) => engine.setLayerOpacity(id, v), () => engine.prefs.save());
      r.set(engine.prefs.layerOpacity[id]);
      controls.push([id, r]);
    }

    const reset = document.createElement('button'); reset.type = 'button';
    reset.className = 'tb-chip tb-opacity-reset'; reset.textContent = 'По умолчанию';
    reset.addEventListener('click', () => {
      for (const [id, r] of controls) {
        const percent = DEFAULT_LAYER_OPACITY[id];
        r.set(percent);
        engine.setLayerOpacity(id, percent);
      }
      engine.prefs.save();
    });
    details.append(reset);
    parent.append(details);
  }

  // label, slider, value in %: previews on input, saves on change
  function rangeRow(parent, label, aria, [min, max], step, onInput, onChange) {
    const row = document.createElement('label'); row.className = 'tb-opacity-row';
    const name = document.createElement('span'); name.textContent = label;
    const range = document.createElement('input'); range.type = 'range';
    range.min = String(min); range.max = String(max); range.step = String(step);
    range.setAttribute('aria-label', aria);
    const value = document.createElement('span'); value.className = 'tb-opacity-value';
    value.setAttribute('aria-hidden', 'true');
    const paint = () => {
      value.textContent = `${range.value}%`;
      range.setAttribute('aria-valuetext', value.textContent);
    };
    range.addEventListener('input', () => { paint(); onInput(range.valueAsNumber); });
    range.addEventListener('change', onChange);
    row.append(name, range, value); parent.append(row);
    return { set(v) { range.value = String(v); paint(); } };
  }

  // ---- DOM helpers ----
  function col() {
    const c = document.createElement('div'); c.className = 'tb-col'; return c;
  }
  function head(parent, title) {
    const h = document.createElement('div'); h.className = 'tb-col-h'; h.textContent = title;
    parent.append(h);
  }
  function sep(parent) { const d = document.createElement('div'); d.className = 'tb-sep'; parent.append(d); }
  // label + toggle chips in one row; `items` are [text, get, set]
  function chips(parent, label, items) {
    const row = document.createElement('div'); row.className = 'tb-sel';
    const lab = document.createElement('span'); lab.className = 'tb-sel-l'; lab.textContent = label;
    const box = document.createElement('span'); box.className = 'tb-chips';
    for (const [text, get, set] of items) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'tb-chip'; b.textContent = text;
      const paint = () => b.setAttribute('aria-pressed', String(!!get()));
      b.addEventListener('click', () => { set(!get()); paint(); });
      paint(); box.append(b);
    }
    row.append(lab, box); parent.append(row);
  }
  // label + <select>; `opts` are [value,text] pairs; current value via get().
  function select(parent, label, opts, get, set, swatch) {
    const row = document.createElement('label'); row.className = 'tb-sel';
    const lab = document.createElement('span'); lab.className = 'tb-sel-l';
    if (swatch) { const s = document.createElement('span'); s.className = 'tb-sw'; s.style.marginRight = '5px'; s.style.background = swatch; lab.append(s); }
    lab.append(document.createTextNode(label));
    const sel = document.createElement('select');
    const cur = get();
    for (const [v, t] of opts) {
      const o = document.createElement('option'); o.value = v; o.textContent = t;
      if (v === cur) o.selected = true;
      sel.append(o);
    }
    sel.addEventListener('change', () => set(sel.value));
    row.append(lab, sel); parent.append(row);
  }
}
