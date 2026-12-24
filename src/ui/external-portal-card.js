// Attribution for original additions in NITC PR #33: see repository-root NOTICE.md (GPLv3 section 7(b)).
import { bus } from '../state/bus.js';

// An external marker is a read-only reference, not a Netgress portal model.
const EXTERNAL = 'external-reference';
const GUID = /^[a-f0-9]{32}\.\d{1,3}$/i;

export function externalPortalModel(value) {
  if (typeof value?.guid !== 'string' || !GUID.test(value.guid) ||
      !Number.isFinite(value.lat) || Math.abs(value.lat) > 90 ||
      !Number.isFinite(value.lng) || Math.abs(value.lng) > 180) return null;
  return { kind: EXTERNAL, guid: value.guid.toLowerCase(), lat: value.lat, lng: value.lng,
    name: typeof value.name === 'string' && value.name.trim() ? value.name.slice(0, 512) : 'Точка без названия' };
}

export function attachExternalMarker(marker, row, canOpen = () => true) {
  const portal = externalPortalModel(row);
  if (!portal) return;
  const open = (event) => {
    if (canOpen(event?.originalEvent)) bus.emit('openExternalPortal', portal);
  };
  marker.on('click', open);
  const path = marker.getElement();
  path?.setAttribute('tabindex', '0');
  path?.setAttribute('role', 'button');
  path?.setAttribute('aria-label', portal.name + ': Нет в Netgress');
  path?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault(); event.stopPropagation(); open();
    }
  });
}
