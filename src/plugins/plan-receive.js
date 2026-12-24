// A plan coming in: pasted or read from a file, checked (plan-format.js,
// readPlan) and put into the catalog.
import { plans } from './plans.js';
import { importPlanBox } from './draw-share.js';
import { cleanText, LINKS_MAX, NAME_MAX, readPlan } from './plan-format.js';
import { alertBox } from '../ui/dialog.js';

const REFUSED = {
  json: 'Не удалось прочитать план: текст повреждён или скопирован не полностью.',
  empty: 'В этом тексте нет плана.',
  damaged: 'План повреждён: часть линков не читается. Попросите прислать его ещё раз.',
  big: `План слишком большой: можно добавить до ${LINKS_MAX} линков.`,
};

// color: for shapes that come without one; added(): the plan is on screen
export async function receivePlan({ color, added }) {
  const got = await importPlanBox();
  if (!got?.text.trim()) return;
  const read = readPlan(got.text, { color });
  if (!read.ok) { alertBox(REFUSED[read.reason] ?? REFUSED.empty); return; }
  const { plan, skipped } = read;
  // named as it was sent, else after the file
  plans.add({ ...plan, name: plan.name || cleanText(got.file, NAME_MAX) });
  added();
  if (skipped) alertBox(`Пропущено фигур: ${skipped}`);
}
