import { esc } from './esc.js';

export const PHOTO_TIP = 'Портал без нового фото удалят 11 января 2027. За одобренное фото +500 AP.';
// the old photo lookup (reference-photo.js), as the button and the line under it show it
const STATUS = {
  loading: 'Загрузка старого фото…',
  found: 'Старое фото для ориентира',
  missing: 'Старое фото не найдено',
  error: 'Не удалось загрузить старое фото',
  limited: 'Слишком много запросов. Повторите позже.',
  'preview-error': 'Миниатюра недоступна. Вы можете открыть полное фото.',
};

// reference: the lookup's state, or null where there is nothing to look up
export function photoRewardNotice(portal, reference = null) {
  if (!portal.photoRewardAvailable) return '';
  const notice = `<button type="button" class="pd-photo-reward" data-tip="${esc(PHOTO_TIP)}">📷 Нужно новое фото</button>`;
  if (!reference) return `<div class="pd-photo-update">${notice}</div>`;
  const button = reference.status === 'preview-error' ? 'Открыть полное фото' :
    reference.status === 'error' ? 'Повторить запрос' : 'Старое фото';
  const inactive = ['loading', 'missing'].includes(reference.status) ? ' aria-disabled="true"' : '';
  return `<div class="pd-photo-update">${notice}<button type="button" class="pd-photo-reference"${inactive}>${button}</button></div>` +
    `<p class="pd-photo-status" role="status">${STATUS[reference.status] || ''}</p>`;
}
