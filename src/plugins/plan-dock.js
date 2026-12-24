// Where the panels of the plan stand: beside the draw tools, down to the compact
// COMM; on an upright phone one of them is a sheet at the bottom, as high as
// --dock-h, and the rest of the layout keeps clear of it.
import { narrow } from '../ui/phone.js';

const root = document.documentElement.style;

// anchor: the draw tools the panels stand by
export function createPlanDock({ container, anchor }) {
  const panels = []; // [{el, beside}]
  const shown = () => panels.find(({ el }) => el.offsetHeight)?.el;

  function place() {
    for (const { el, beside } of panels) {
      if (!beside) continue;
      const wide = !narrow.matches, top = anchor.offsetTop;
      el.style.left = wide ? anchor.offsetLeft + anchor.offsetWidth + 8 + 'px' : '';
      el.style.top = wide ? top + 'px' : '';
      el.style.maxHeight = wide ? `calc(100% - ${top}px - var(--comm-compact-h, 0px) - 20px)` : '';
    }
    root.setProperty('--dock-h', (narrow.matches && shown()?.offsetHeight || 0) + 'px');
  }
  addEventListener('resize', place);
  const resized = new ResizeObserver(place);

  return {
    // beside: it stands by the tools, not at a place of its own (the CSS says)
    add(el, { beside = true } = {}) { panels.push({ el, beside }); resized.observe(el); },
    place,
    // the map's part left free, in its pixels
    free() {
      const m = container.getBoundingClientRect(), el = shown(), r = el?.getBoundingClientRect();
      const f = { l: 16, t: 70, r: m.width - 16, b: m.height - 16 };
      if (!r) return f;
      if (narrow.matches) f.b = Math.min(f.b, r.top - m.top - 12);
      else f.l = Math.max(f.l, r.right - m.left + 16);
      return f;
    },
  };
}
