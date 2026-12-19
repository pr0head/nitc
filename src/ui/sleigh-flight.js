const FLIGHT_MS = 5200;
export const sleighInputBusy = ({ active, drawMode }) => drawMode || (active != null && active !== 'draw');

export function sleighProgress(t, t0, retimed) {
  if (!retimed) return (t - t0) / FLIGHT_MS;
  const { start, end, from, to } = retimed;
  if (t >= end) return to + (t - end) / FLIGHT_MS;
  return from + (to - from) * Math.max(0, (t - start) / (end - start));
}

export function sleighFrame(s, w, h, y0) {
  return { x: -190 + (w + 220) * s,
    y: y0 - Math.sin(s * Math.PI) * h * 0.15 + Math.sin(s * 12) * 6,
    angle: -6 + 8 * s };
}

export function sleighRearAt(s, w, h, y0) {
  const frame = sleighFrame(s, w, h, y0);
  const a = frame.angle * Math.PI / 180;
  // The rear at (9,40) rotates around the 170×56 SVG center.
  return { x: frame.x + 85 - 76 * Math.cos(a) - 12 * Math.sin(a),
    y: frame.y + 28 - 76 * Math.sin(a) + 12 * Math.cos(a) };
}

export function sleighCatchPlan(start, from, offset, w, h, y0) {
  const end = start + offset;
  let to = Math.min(1, from + offset / FLIGHT_MS);
  let retimed = null;
  const normal = sleighRearAt(to, w, h, y0);
  if (normal.x < 34 || normal.x > w - 24) {
    // At the pop keep a visible rear runner; never move the sled backward.
    const wanted = normal.x < 34 ? 34 : Math.max(sleighRearAt(from, w, h, y0).x, w - 24);
    let lo = from, hi = 1;
    for (let i = 0; i < 13; i++) {
      const mid = (lo + hi) / 2;
      if (sleighRearAt(mid, w, h, y0).x < wanted) lo = mid;
      else hi = mid;
    }
    to = (lo + hi) / 2;
    retimed = { start, end, from, to };
  }
  return { rear: sleighRearAt(to, w, h, y0), retimed };
}

export const nearSleighPress = (press, ev, limit = 9) =>
  Math.hypot(ev.clientX - press.x, ev.clientY - press.y) <= limit;

// Once a drag exceeds the tolerance, returning to its origin cannot revive a tap.
export const moveSleighPress = (press, ev) =>
  press?.id === ev.pointerId && !nearSleighPress(press, ev) ? null : press;
