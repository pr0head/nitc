import { esc } from './esc.js';

const PHOTO_TIP = 'За одобренное новое фото +500 AP.';

export function photoRewardNotice(portal, { inAndroidApp = false } = {}) {
  if (!portal.photoRewardAvailable) return '';
  const { lat, lng } = portal;
  const hasLocation = Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lng) && Math.abs(lng) <= 180;
  const tip = hasLocation
    ? PHOTO_TIP + ' Если в Ingress сохранился снимок, используй его как ориентир для пересъёмки.'
    : PHOTO_TIP;
  const notice = `<button type="button" class="pd-photo-reward" data-tip="${esc(tip)}">📷 Требуется обновить фото</button>`;
  if (!hasLocation) {
    return `<div class="pd-photo-update">${notice}</div>`;
  }
  const coords = `${lat.toFixed(6)},${lng.toFixed(6)}`;
  const url = `https://intel.ingress.com/intel?ll=${coords}&z=17&pll=${coords}`;
  const target = inAndroidApp ? '' : ' target="_blank"';
  return `<div class="pd-photo-update">${notice}` +
    `<a class="pd-photo-location" href="${esc(url)}"${target} rel="noopener noreferrer" aria-label="Фото в Ingress: открыть портал">Фото в Ingress <span aria-hidden="true">&nbsp;↗</span></a></div>`;
}
