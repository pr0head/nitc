import { esc } from './esc.js';

const PHOTO_TIP = 'Старые фото со временем уберут, а порталы, оставшиеся без фото, могут удалить. ' +
  'Сроков пока нет. За одобренную замену +500 AP.';

export function photoRewardNotice(portal) {
  if (!portal.photoRewardAvailable) return '';
  return `<button type="button" class="pd-photo-reward" data-tip="${esc(PHOTO_TIP)}">📷 Нужно новое фото</button>`;
}
