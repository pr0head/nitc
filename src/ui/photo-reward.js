// Attribution for original additions in NITC PR #33: see repository-root NOTICE.md (GPLv3 section 7(b)).
import { esc } from './esc.js';

const PHOTO_TIP = 'Портал без фото может быть удалён. За одобренную замену +500 AP.';
const STATUS = {
  loading: 'Загрузка старого фото…',
  found: 'Старое фото для ориентира',
  missing: 'Старое фото не найдено',
  error: 'Не удалось загрузить старое фото',
  limited: 'Слишком много запросов. Повторите позже.',
  'preview-error': 'Миниатюра недоступна. Вы можете открыть полное фото.',
};

export function photoRewardNotice(portal, reference) {
  if (!portal.photoRewardAvailable && !portal.photoPlaceholder) return '';
  const tip = portal.photoRewardAvailable ? PHOTO_TIP : 'У портала нет фото. Старый снимок можно использовать только для ориентира.';
  const label = portal.photoRewardAvailable ? 'Требуется обновить фото' : 'Нет фото';
  const notice = `<button type="button" class="pd-photo-reward" data-tip="${esc(tip)}">📷 ${label}</button>`;
  if (!reference) return `<div class="pd-photo-update">${notice}</div>`;
  const button = reference.status === 'preview-error' ? 'Открыть полное фото' :
    reference.status === 'error' ? 'Повторить запрос' : 'Старое фото';
  const inactive = ['loading', 'missing'].includes(reference.status) ? ' aria-disabled="true"' : '';
  return `<div class="pd-photo-update">${notice}<button type="button" class="pd-photo-reference"${inactive}>${button}</button></div>` +
    `<p class="pd-photo-status" role="status">${STATUS[reference.status] || ''}</p>`;
}
