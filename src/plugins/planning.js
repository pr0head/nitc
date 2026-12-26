// All of the planning, one file of the build. It is loaded once the map is up (planning-door.js):
// nothing the map needs at the start may import it or what only it needs.
import { mountPlans } from './plan-catalog.js';
import { mountDrawTools } from './draw-tools.js';

export function mountPlanning(app, engine, menu) {
  mountPlans(engine); // before draw tools: they open the last plan
  mountDrawTools(app, engine, menu);
}
