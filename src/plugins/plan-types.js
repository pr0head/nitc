// The types a plan can have, each in a file of its own: type-star.js, type-nest.js, type-web.js, type-mosaic.js, type-max.js. What is
// different from type to type is said there and nowhere else, and the rest of the app reads it by the fields
// below. How the drawing is worked out is beside its search (calc-star.js, calc-nest.js, calc-web.js, calc-mosaic.js, calc-max.js), listed
// in calc-types.js: that part is for the worker alone.
//
// A new type: its description here, its generator there, and its plans in tests/type-steps.test.js.
//
//   name, about, icon   in the list, and on the card of a new plan
//   mode                what it is called in the stored parameters (plan-recipe.js)
//   limits              {portals, km}: how much can be worked out, portals in the zones and km across a zone
//   around              the map loaded on each side of a zone, a share of it
//   anchors             how many portals it stands on: 0, 1 or 2
//   picks               the app may find the anchors, in the zones: both of them among so many portals at most. Then the zone is
//                       the first step (zones.first), for that to be known. 0: the player says them
//   anchor              the words of the anchors: title, each: of the buttons, step(k), ask(k, change, off: the app can't find them),
//                       zone(n, max): how many portals it has, many(max): what to do if too many, let(k, change), undo, pressed, found: the app has found one, own: the player has
//   zones               {most, first: it is said before the anchors, holds: the anchors stand in one of them, and the words: title, titles, name, step, …}
//   razes               all of the other faction's that is in the way is planned to be taken down, and the player isn't asked. Without
//                       it that is a parameter, «Мешающие линки»
//   down                how many portals out of the zones the player may have taken down for their links to go (calc-stands.js); none if it isn't said
//   own                 the parameters no other type has: [{key, none: its value in the other types, fresh: in a new plan,
//                       open(area): as the app has it, keep(area, base): whether it is worth storing, control: none, if the player
//                       has no say in it: {title, list: [[value, text]]} to choose from, {text} of a box, {title, scale: {least, most}}
//                       a number, above all the rest; with undo, what is said of it taken back. What a calculation tells of the
//                       number is in stats.scale (calc-web.js), the one drawn and the least there may be are `tall` and `least` of numbers().
//                       A list with `first` is above all the rest too, one of a few numbers: the one drawn (`tall`) is on. off(value, state): why a value
//                       can't be had, '': it can; warn(state), hint(state): what is said under the numbers of the plan and under the list, '': nothing.
//                       state: {asked: the parameter, now: `tall`, 0: not known, begun: something is thrown (so say the marks, or `begun` of numbers()), told: stats.choice of the last calculation or null}}]
//   short(n, keys)      the portals that lack nothing but keys are one line of «Шаги», this one: how many there are, and how many keys
//   ground              what the calculation takes of the map (calc-base.js): beyond: portals and links out of the zones too, over: what
//                       lies across the base may be taken down
//   baseOf(plan)        the anchors of a plan that doesn't say them, by its drawing. None: such a plan has no zone either
//   byLines(shapes)     whether a plan with no type at all is one of these
//   numbers(drawing)    those of its own beside the fields, the links and the way (plan-figures.js)
//   byHub               the plan is called by its portal of the most links
//   refusals            why it can't be worked out: code → text(error, {or, num, quoted}) (param-words.js)
import { max } from './type-max.js';
import { mosaic } from './type-mosaic.js';
import { nest } from './type-nest.js';
import { star } from './type-star.js';
import { web } from './type-web.js';

// one's own drawing: nothing to work it out from
const own = { name: 'Свой рисунок', about: 'Рисуете линки сами', icon: '<path d="M4 32L16 8 30 24 42 6"/>' };
export const KINDS = { own, star, nest, web, mosaic, max };

const calculated = Object.entries(KINDS).filter(([, kind]) => kind.mode), of = (list, value) => Object.fromEntries(list.map(([type, kind]) => [type, value(kind)]));
export const TYPES = of(Object.entries(KINDS), (kind) => kind.name);
export const LIMITS = of(calculated, (kind) => kind.limits);
export const MODE_OF = of(calculated, (kind) => kind.mode);
export const TYPE_OF = Object.fromEntries(calculated.map(([type, kind]) => [kind.mode, type]));
// every parameter some type has to itself, as the rest have it
export const NONE = Object.assign({}, ...calculated.map(([, kind]) => Object.fromEntries(kind.own.map(({ key, none }) => [key, none]))));
// the type of a plan that comes with neither a type nor an area
export const typeByLines = (shapes) => calculated.find(([, kind]) => kind.byLines?.(shapes))?.[0] ?? 'own';
