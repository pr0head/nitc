// GPX for the tracking section: a recorded track out (GPX 1.1), any track,
// route or waypoints in, plus the length and time a list row shows. No DOM:
// the import scanner reads the text itself, so it runs in tests and never
// turns file content into markup.
//
// A track here is segments of points [lat, lng, t|null, ele|null] (t: ms since
// the epoch, ele: metres above sea level); waypoints are {lat, lng, name}.

const R = 6371008.8; // mean Earth radius, m

const round = (v, d) => { const k = 10 ** d; return Math.round(v * k) / k; };

// ---- export ---------------------------------------------------------------

const XML_ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
export const xmlEsc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => XML_ESC[c]);
// strip control characters XML 1.0 cannot carry at all
const xmlText = (s) => xmlEsc(String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ''));
// UTC, whole seconds unless the fix had a fraction
const isoTime = (t) => new Date(t).toISOString().replace('.000Z', 'Z');

// name: the track's; segs: [[[lat, lng, t, ele], ...], ...] → GPX 1.1 text
export function toGpx(name, segs) {
  const out = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="NITC" xmlns="http://www.topografix.com/GPX/1/1">',
    `  <metadata><name>${xmlText(name)}</name></metadata>`,
    '  <trk>',
    `    <name>${xmlText(name)}</name>`,
  ];
  for (const seg of segs || []) {
    if (!seg?.length) continue;
    out.push('    <trkseg>');
    for (const [lat, lng, t, ele] of seg) {
      let kids = '';
      if (Number.isFinite(ele)) kids += `<ele>${String(ele)}</ele>`;
      if (Number.isFinite(t)) kids += `<time>${isoTime(t)}</time>`;
      const at = `lat="${String(lat)}" lon="${String(lng)}"`;
      out.push(kids ? `      <trkpt ${at}>${kids}</trkpt>` : `      <trkpt ${at}/>`);
    }
    out.push('    </trkseg>');
  }
  out.push('  </trk>', '</gpx>', '');
  return out.join('\n');
}

// ---- import ---------------------------------------------------------------

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function decode(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, e) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return String.fromCodePoint(n); } catch { return ''; }
    }
    return ENT[e.toLowerCase()] ?? m;
  });
}

// lat="…" or lon='…' in a tag's attributes, wherever they stand
function attr(attrs, name) {
  const m = attrs.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(["'])(.*?)\\1`));
  return m ? Number(decode(m[2]).trim()) : NaN;
}

const POINT = new Set(['trkpt', 'rtept', 'wpt']);
const TEXT = new Set(['name', 'ele', 'time']);

// text: the file's → { name, segs, wpts }; throws Error('not_gpx') when the file
// holds no point at all. name: the file's own ('' if none).
export function parseGpx(text) {
  let src = String(text ?? '');
  // comments may hold tags; CDATA holds text that only looks like them
  src = src.replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (m, s) => xmlEsc(s));

  const segs = [];
  const wpts = [];
  let metaName = '', trkName = '';
  let inMeta = 0, inTrk = 0, inRte = 0;
  let seg = null;       // the segment being filled
  let pt = null;        // the point being read: { kind, lat, lng, t, ele, name }
  let textFrom = -1;    // where the current <name|ele|time> text starts
  let textTag = '';

  const finish = () => {
    const p = pt;
    pt = null;
    if (!(Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180)) return;
    const lat = round(p.lat, 6), lng = round(p.lng, 6);
    if (p.kind === 'wpt') { wpts.push({ lat, lng, name: p.name }); return; }
    if (!seg) { seg = []; segs.push(seg); } // a point outside any segment: one of its own
    seg.push([lat, lng, p.t, p.ele]);
  };

  const re = /<(\/?)(?:[\w.-]+:)?([A-Za-z][\w.-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g;
  let m;
  while ((m = re.exec(src))) {
    const close = m[1] === '/', tag = m[2].toLowerCase(), attrs = m[3], self = m[4] === '/';
    if (TEXT.has(tag)) {
      if (!close && !self) { textFrom = re.lastIndex; textTag = tag; continue; }
      if (close && textTag === tag && textFrom >= 0) {
        const v = decode(src.slice(textFrom, m.index).replace(/<[^>]*>/g, '')).trim();
        textFrom = -1; textTag = '';
        if (pt) {
          if (tag === 'name') pt.name = v;
          else if (tag === 'ele') { const e = Number(v); pt.ele = v && Number.isFinite(e) ? round(e, 1) : null; }
          else { const t = Date.parse(v); pt.t = Number.isFinite(t) ? t : null; }
        } else if (tag === 'name' && v) {
          if (inMeta && !metaName) metaName = v;
          else if ((inTrk || inRte) && !trkName) trkName = v;
        }
      }
      continue;
    }
    if (textFrom >= 0) continue; // markup inside a text element
    if (POINT.has(tag)) {
      if (close) { if (pt && pt.kind === tag) finish(); continue; }
      if (pt) finish(); // an unclosed point before this one
      pt = { kind: tag, lat: attr(attrs, 'lat'), lng: attr(attrs, 'lon'), t: null, ele: null, name: '' };
      if (self) finish();
      continue;
    }
    switch (tag) {
      case 'metadata': inMeta += close ? -1 : self ? 0 : 1; break;
      case 'trk': inTrk += close ? -1 : self ? 0 : 1; if (close) seg = null; break;
      case 'trkseg':
      case 'rte':
        if (tag === 'rte') inRte += close ? -1 : self ? 0 : 1;
        if (close || self) seg = null;
        else { seg = []; segs.push(seg); }
        break;
      default: break;
    }
  }
  if (pt) finish();

  const kept = segs.filter((s) => s.length);
  if (!kept.length && !wpts.length) throw new Error('not_gpx');
  return { name: metaName || trkName, segs: kept, wpts };
}

// Too many points for storage: drop those closer than a growing step to the
// last kept one (each segment keeps its ends) until at most max remain.
export function thinTrack(segs, max) {
  const count = (ss) => ss.reduce((n, s) => n + s.length, 0);
  if (count(segs) <= max) return segs;
  for (const step of [3, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000]) {
    const out = segs.map((s) => {
      const keep = [s[0]];
      for (let i = 1; i < s.length - 1; i++) {
        const a = keep[keep.length - 1];
        if (dist(a, s[i]) >= step) keep.push(s[i]);
      }
      if (s.length > 1) keep.push(s[s.length - 1]);
      return keep;
    });
    if (count(out) <= max) return out;
    segs = out;
  }
  return segs;
}

// ---- measures -------------------------------------------------------------

function dist(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b[0] - a[0]) * rad, dLng = (b[1] - a[1]) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

// metres along each segment; the gap between segments (GPS was off) is not walked
export function trackLength(segs) {
  let m = 0;
  for (const s of segs || []) for (let i = 1; i < s.length; i++) m += dist(s[i - 1], s[i]);
  return m;
}

// ms from the first timed point to the last, or null when no point has a time
export function trackDuration(segs) {
  let a = Infinity, b = -Infinity;
  for (const s of segs || []) for (const p of s) if (Number.isFinite(p[2])) { a = Math.min(a, p[2]); b = Math.max(b, p[2]); }
  return a <= b ? b - a : null;
}

// «850 м», «2,4 км», «128 км»
export function fmtDistance(m) {
  if (!Number.isFinite(m) || m < 0) m = 0;
  if (m < 1000) return `${Math.round(m)} м`;
  const km = m / 1000;
  return km < 100 ? `${km.toFixed(1).replace('.', ',')} км` : `${Math.round(km)} км`;
}

// «38 мин», «1 ч 12 мин»
export function fmtDuration(ms) {
  const min = Math.max(0, Math.round((Number(ms) || 0) / 60000));
  if (min < 60) return `${min} мин`;
  const h = Math.floor(min / 60), rest = min % 60;
  return rest ? `${h} ч ${rest} мин` : `${h} ч`;
}

// a file name from the track's: nothing a file system refuses
export function gpxFileName(name) {
  const base = String(name || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').trim().slice(0, 60);
  return (base || 'трек') + '.gpx';
}
