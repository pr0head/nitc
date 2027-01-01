// How the drawing of each type is worked out, for plan-recalc.js, which does the rest the same way for all of
// them: checks the zones, keeps what is the player's, compares the drawing with the one there is. In the worker
// alone. What else a type is made of: plan-types.js.
//
//   make({g, recipe, ground, was, links, shapes, search, stock, progress}) → {g, recipe, made}. g: the ground (calc-base.js),
//            ground(recipe): another one; made: run() of it; recipe: with the anchors picked; was, links, shapes: the portals, the links and the shapes of the drawing there is; stock(id): the keys of a portal in hand, none: not known; search: {fresh: from
//            nothing too, again: it was made by these very parameters and a better one is asked for,
//            step: nothing but a number (`scale` of plan-types.js) was changed, if anything}. Nothing comes of it: refuse(), without() of
//            calc-common.js, or made: null and none: the code, if the drawing there is may still do
//   nothing(g)  the code, and what goes with it, if nothing new is thrown in what was made
//   parts(recipe)    whatever can be built of its drawing is a drawing of the type too; not so where all of it stands on an anchor
//   whole    what is left of a drawing without some of its throws is no drawing of the type: the search itself goes on from it
//   long     the search takes most of the time
//   fieldM(recipe, g)   how many metres of the way a field is worth when two drawings are compared; Infinity, as where it isn't said: any
//   told(g, now, ground, way, progress)   what else is said of a drawing chosen, now: planSteps() of it, ground(recipe, map): on another map, way(made): metres of another drawing, way(): of this one → for stats (plan-recalc.js)
//   follows(recipe)        the drawing follows the one there is: of less of it another may come
import { maker as max } from './calc-max.js';
import { maker as mosaic } from './calc-mosaic.js';
import { maker as nest } from './calc-nest.js';
import { maker as star } from './calc-star.js';
import { maker as web } from './calc-web.js';

export const MAKERS = { star, nest, web, mosaic, max };
