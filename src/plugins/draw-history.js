// A bounded, in-memory history for one drawing. Only user edits push a step.
export function createDrawHistory(keyOf, limit = 50) {
  const entries = [];
  return {
    snapshot(model, plan, loose, message) {
      // Geometry is copied separately; never keep a reference to the live plan.
      const { shapes: _shapes, ...meta } = plan ?? {};
      const keys = new Set(model.flatMap((shape) => shape.latLngs.map(keyOf)));
      return { model: structuredClone(model), plan: plan ? structuredClone(meta) : null,
        loose: new Set([...loose].filter((key) => keys.has(key))), message };
    },
    push(entry) {
      entries.push(entry);
      if (entries.length > limit) entries.shift();
    },
    pop: () => entries.pop(),
    get available() { return entries.length > 0; },
    clear() { entries.length = 0; },
    // A portal becoming visible is not a user edit. Carry its snap forward
    // into snapshots of the same loose point instead of undoing that snap.
    settle(key, portal) {
      const snapped = keyOf(portal);
      for (const entry of entries) {
        if (!entry.loose.has(key)) continue;
        let pending = false;
        for (const { latLngs } of entry.model) {
          const i = latLngs.findIndex((point) => keyOf(point) === key);
          if (i < 0) continue;
          if (latLngs.some((point, j) => j !== i && keyOf(point) === snapped)) {
            pending = true; continue;
          }
          latLngs[i] = { lat: portal.lat, lng: portal.lng };
        }
        if (!pending) entry.loose.delete(key);
      }
    },
  };
}

export function isDrawUndoKey(event) {
  return !event.defaultPrevented && !event.repeat && !event.isComposing && !event.shiftKey && !event.altKey &&
    (event.ctrlKey || event.metaKey) && (event.code === 'KeyZ' || event.key?.toLowerCase() === 'z') &&
    !event.target?.isContentEditable && !event.target?.closest?.('input, textarea, select, [role="textbox"]');
}
