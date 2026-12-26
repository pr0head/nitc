// Tiny app-wide event bus: features talk through named events instead of
// importing each other (map ↔ portal card ↔ favorites ↔ draw tools).
//
// Events:
//   portalClick portal              a portal dot was clicked on the map
//   openPortal  {portal, detail?}   open the card (favorites, deep link)
//   closePortal                     close the card (another bottom sheet opens)
//   portalCardBox DOMRect|null      where the docked card stands (desktop); null =
//                                   closed or a bottom sheet (the tracker docks by it)
//   openAgent   {id?, nick?}        open an agent card (nickname click)
//   agentLoaded                     whose the map is, is known (state/me.js)
//   favoritesChanged                the starred list changed
//   highlightChanged                highlight prefs changed (area labels)
//   filtersChanged filters          layer filters changed (agent tracker)
//   layerOpacityChanged {row, percent}  an overlay's opacity changed
//   baseThemeChanged tune          the base map's theme or tune changed, or another
//                                  base map came up (engine.baseTuneNow())
//   commEvents  events[]            COMM loaded events (adapted), the panel or the watching of a plan (sky-live.js)
//   focusAgent  {id?, nick?}|null   show one agent's track (agent card); null = none
//   agentFocus  agent|null          the tracker focused an agent (a phone's COMM folds)
//   drawChanged shapes              the player changed the drawing
//   drawSettled shapes              its free vertices took their portals by themselves
//   drawLoad    shapes              plans hands draw tools a model to show
//   routeChanged                    the steps of the open plan changed (plan-route.js),
//                                   and maybe what is pinned to its links with them
//   plansChanged                    the list of plans or one of them changed
//   planForked  {from, to, moved}   a plan went on under a new id; moved: the
//                                   open one did, else a copy appeared beside it
//   planShow    {id, same, made, added}  the player opened a plan (same: it was
//                                   open already), received one (added) or made an
//                                   empty one (made): show it
//   planSaveFailed {id}             a plan or its marks did not fit the storage
//   saveFailed  what                'favorites' or 'prefs' did not fit the storage
//   freeRoom                        the player wants the copy of the old plans gone
//   planMarksKept                   the marks that did not fit are kept now
//   planNotice  text | {text, button: {label, onClick}, ms}  a line about a plan for
//                                   the planning screen
//   mapData     data                the map loaded a viewport (adapted)
//   toolActivated name              a map tool took over map clicks
//   mapTap      {lat, lng, handled?}  a tap no portal took; a handler that
//                                   answers it sets handled, later ones skip it
//                                   (handlers run in the order they subscribed)
//   gpsTracksChanged                the stored GPS tracks changed (Трекинг)
//   gpsRecChanged rec               the track recording's state or points changed
//   locateHold                      a long press on "my location": start/stop recording
//   legalRequired message?          the server wants the game's terms accepted
//   disableNewYear                  switch the New Year dress-up off (layers panel)
//   newYearChanged                  the New Year dress-up switched (tracker pins)
const handlers = new Map();
const MOST = 12;

export const bus = {
  on(ev, fn) {
    if (!handlers.has(ev)) handlers.set(ev, []);
    handlers.get(ev).push(fn);
  },
  emit(ev, data) {
    for (const fn of handlers.get(ev) || []) {
      try { fn(data); } catch (e) { console.error(ev, e); }
    }
  },
  // For a part of the app that comes late: what these events tell from now on is kept, the last MOST
  // of each. → late(mount): mounts it and tells its handlers, and nobody else, what it has missed
  keep(names) {
    let told = [];
    const keeper = new Map(names.map((ev) => [ev, (data) => {
      told.push([ev, data]);
      if (told.filter(([e]) => e === ev).length > MOST) told.splice(told.findIndex(([e]) => e === ev), 1);
    }]));
    for (const [ev, fn] of keeper) this.on(ev, fn);
    return (mount) => {
      const had = new Map(names.map((ev) => [ev, new Set(handlers.get(ev))])), missed = told;
      told = [];
      for (const [ev, fn] of keeper) handlers.set(ev, handlers.get(ev).filter((f) => f !== fn));
      mount();
      for (const [ev, data] of missed) {
        for (const fn of handlers.get(ev)) if (!had.get(ev).has(fn)) try { fn(data); } catch (e) { console.error(ev, e); }
      }
    };
  },
};

// One map tool at a time: a tool announces itself on open and every other tool
// hears 'toolActivated' with a name not its own and closes, so two crosshair
// modes never fight over the same map click. `drawMode` is true while a drawing
// tool captures portal clicks as vertices (the portal card then stays shut).
export const tools = {
  active: null,
  drawMode: false,
  activate(name) { this.active = name; bus.emit('toolActivated', name); },
  release(name) { if (this.active === name) this.active = null; },
};
