import { coordKey, validPoint } from '../game/link-rules.js';
import { areaCovered } from './area-session.js';
import { orderSteps } from './draw-linkorder.js';

export function capturePreview(plan, data, faction) {
  if (!plan.capture?.length) return null;
  const teamKnown = faction === 'res' || faction === 'enl';
  const portals = new Map((data.portals || []).filter(validPoint).map((p) => [p.id, p]));
  const targets = plan.capture.map((target) => {
    const current = portals.get(target.id);
    const matches = validPoint(target) && current && coordKey(target) === coordKey(current);
    const status = !teamKnown || !matches || !['res', 'enl', 'neu'].includes(current.faction) ? 'unknown'
      : current.faction === faction ? 'owned' : 'pending';
    return { ...target, status, faction: current?.faction };
  });
  const result = { targets, order: null };
  if (targets.some((p) => p.status === 'unknown') || !targets.some((p) => p.status === 'pending')
    || !areaCovered([...plan.portals, ...targets], data)) return result;

  const enemyTargets = targets.filter((p) => p.status === 'pending' && p.faction !== 'neu');
  const ids = new Set(enemyTargets.map((p) => p.id));
  const coords = new Set(enemyTargets.map(coordKey));
  const touches = (p) => validPoint(p) && (p.id == null ? coords.has(coordKey(p)) : ids.has(p.id));
  const enemy = (p) => (p.faction === 'res' || p.faction === 'enl') && p.faction !== faction;
  result.order = orderSteps(plan, {
    links: (data.links || []).filter((l) => !enemy(l) || !(touches(l.a) || touches(l.b))),
    fields: (data.fields || []).filter((f) => !enemy(f) || !f.v?.some(touches)),
  });
  return result;
}

export function hasCaptureTargets(preparation, ...statuses) {
  return preparation?.targets.some((target) => statuses.includes(target.status)) ?? false;
}

export function linkBlockText(block) {
  if (!block) return '';
  if (block.marks) return 'По отметкам портал под полем. Если линки упали, сбросьте прогресс';
  return block.by == null ? 'Портал уже под полем' : 'Под полем шага ' + block.by + ': отсюда не кинуть';
}
