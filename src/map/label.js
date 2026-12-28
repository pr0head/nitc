// Field-label sizing shared by the field overlay and drawn polygons: the
// bigger a field is on screen, the bigger its label (11…13 px, +1 on touch
// screens, read at arm's length).
const TOUCH = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 1 : 0;

// areaPx: the shape's on-screen area in CSS px²
export function labelPx(areaPx) {
  const side = Math.sqrt(Math.max(0, areaPx));
  return TOUCH + Math.round(Math.min(13, Math.max(11, 11 + (side - 50) / 100)));
}

// A drawn shape's label is a plate in the shape's colour (.map-lbl span). The
// player picks the colour, so the text on it is black or white, whichever
// reads better: true → black. rgb: [r, g, b], 0…255.
export function plateIsLight(rgb) {
  const [r, g, b] = rgb.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.2;
}

// any CSS colour (old imports keep theirs) → [r, g, b]; a broken one → black
let probe = null;
function rgbOf(color) {
  probe ||= document.createElement('canvas').getContext('2d');
  probe.fillStyle = '#000';
  probe.fillStyle = color;
  const s = probe.fillStyle; // '#rrggbb', or 'rgba(r, g, b, a)' with alpha
  return s[0] === '#' ? [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)) : s.match(/[\d.]+/g).slice(0, 3).map(Number);
}

// its HTML: text and extra CSS are ours, the colour goes in as plain numbers
export function plateHtml(text, color, css = '') {
  const rgb = rgbOf(color);
  return `<span${plateIsLight(rgb) ? ' class="on-light"' : ''} style="background:rgb(${rgb});${css}">${text}</span>`;
}

// Nested fields share a middle, and so would their labels. Upright boxes
// {x, y, hw, hh} (centre, half sizes; px), the important first → those that
// cover none kept before them. Zooming in makes room for the rest.
export function thinOut(boxes, gap = 2) {
  const kept = [];
  for (const b of boxes) {
    if (!kept.some((k) => Math.abs(k.x - b.x) < k.hw + b.hw + gap && Math.abs(k.y - b.y) < k.hh + b.hh + gap)) kept.push(b);
  }
  return kept;
}

// Absolute area of an on-screen polygon (points with x/y), shoelace formula.
export function screenArea(pts) {
  let s = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) s += (pts[j].x + pts[i].x) * (pts[j].y - pts[i].y);
  return Math.abs(s) / 2;
}
