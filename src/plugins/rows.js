// A long list of rows kept in the page: the rows that are as they were stay, with their scroll and focus, and
// only the others are made anew. A list that opens has its first rows at once, the rest in portions, a frame
// between them.
const FIRST = 24, PORTION = 100;

// box: the element of the list, the rows are its only children
export function createRows(box) {
  let kept = new Map(); // id → {html, el}
  let frame = 0;
  function make(most) {
    const fresh = [...kept.values()].filter((row) => !row.el), now = fresh.slice(0, most), made = document.createElement('template');
    made.innerHTML = now.map((row) => row.html).join('');
    [...made.content.children].forEach((el, i) => { now[i].el = el; });
    let at = box.firstChild;
    for (const { el } of kept.values()) if (el && el === at) at = at.nextSibling; else if (el) box.insertBefore(el, at);
    cancelAnimationFrame(frame);
    frame = fresh.length > most ? requestAnimationFrame(() => make(PORTION)) : 0;
  }
  return {
    // list: [[id, html]], each row one element; an id met again is another row
    fill(list) {
      const met = new Map(), next = new Map(), opens = !kept.size || !!frame;
      for (const [id, html] of list) {
        const n = (met.get(id) ?? 0) + 1, key = n > 1 ? `${id} ${n}` : id, was = kept.get(key);
        met.set(id, n);
        next.set(key, was?.html === html ? was : { html, el: null });
      }
      for (const [key, { el }] of kept) if (el && next.get(key)?.el !== el) el.remove();
      kept = next;
      make(opens ? Math.max(FIRST, box.childElementCount) : Infinity);
    },
    // every one of them, now: one is looked for
    all() { if (frame) make(Infinity); },
  };
}
