// What the plan and its recipe are both checked and told apart by: a text cleaned, a
// text's hash, a coordinate as it is sent, a number with its word, the links of a drawing. No imports: both of them need it.

// lines: line breaks may stay (a note)
export function cleanText(value, max, lines = false) {
  if (typeof value !== 'string') return '';
  const s = value.replace(/\r\n?/g, '\n').replace(lines ? /\t/g : /[\t\n]/g, ' ')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/g, '').trim();
  return s.slice(0, max).replace(/[\ud800-\udbff]$/, '').trimEnd();
}

// a 53-bit string hash (cyrb53) in base 36: tells versions apart, guards nothing
export function hashOf(text) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

// coordinates to 6 decimals (~10 cm), as they are sent
export const round6 = (n) => Math.round(n * 1e6) / 1e6;

export const isOne = (n) => n % 10 === 1 && n % 100 !== 11;
export const plural = (n, one, few, many) => {
  const d = n % 10, h = n % 100;
  return n + ' ' + (isOne(n) ? one : d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many);
};

// Every link there is between the portals of a plan, as pairs of points: some types tell by them what the drawing is. links: of the plan;
// fields: as they are drawn, a side that stood before the plan may be of a field alone; beside: ids of those that stand
// between its portals, and may be of none
const pointsOf = (id) => id.split('|').map((key) => { const [lat, lng] = key.split(',').map(Number); return { lat, lng }; });
export const linksIn = (links, fields, beside = []) => [...links.map((e) => [e.a, e.b]), ...beside.map(pointsOf), ...fields.flatMap(({ ps }) => ps.map((p, i) => [p, ps[(i + 1) % 3]]))];
