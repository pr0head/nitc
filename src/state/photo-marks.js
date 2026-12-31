// The portals the player has sent a new photo of, marked by hand at a step of the linking: the server's flag
// may stay until the photo is approved. By the portal and not by the plan, so another plan, or the marks of
// one reset, doesn't ask again. localStorage 'nitc.lp.photo': [coordKeys], the oldest first; on this
// device only, never sent. Read anew each time: another tab writes it too.
import { browserStorage, writeOver } from './plan-store.js';

const KEY = 'nitc.lp.photo';
export const PHOTOS_MOST = 500;

export function createPhotoMarks({ storage = browserStorage } = {}) {
  let unsaved = null; // the list that did not fit: it holds till the page is closed
  function all() {
    if (unsaved) return unsaved;
    try { const list = JSON.parse(storage.getItem(KEY)); return Array.isArray(list) ? list : []; } catch { return []; }
  }
  return {
    has: (key) => all().includes(key),
    set(key, on) {
      const list = all().filter((k) => k !== key);
      if (on) list.push(key);
      const kept = list.slice(-PHOTOS_MOST);
      unsaved = writeOver(storage, KEY, JSON.stringify(kept)) ? null : kept;
    },
  };
}

export const photoMarks = createPhotoMarks();
