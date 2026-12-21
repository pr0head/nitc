import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adaptPortalDetail } from '../src/adapter/model.js';
import { photoRewardNotice } from '../src/ui/photo-reward.js';

const flagged = adaptPortalDetail({
  photo_reward_available: true, position: { latitude: 47.4140489, longitude: -40.1050021 },
});

test('portals requiring a replacement request exact coordinate selection', () => {
  const html = photoRewardNotice(flagged);
  assert.match(html, /Требуется обновить фото/);
  assert.match(html, /aria-label="Фото в Ingress: открыть портал"/);
  assert.match(html, /ориентир для пересъёмки/);
  assert.match(html, /class="pd-photo-update"><button[^>]*>[^<]+<\/button><a class="pd-photo-location"/);
  assert.match(html, /href="https:\/\/intel\.ingress\.com\/intel\?ll=47\.414049,-40\.105002&amp;z=17&amp;pll=47\.414049,-40\.105002"/);
  assert.match(html, /target="_blank" rel="noopener noreferrer"/);
  assert.doesNotMatch(html, /<img|<iframe/);
});

test('the Android shell receives a same-frame external navigation', () => {
  const html = photoRewardNotice(flagged, { inAndroidApp: true });
  assert.match(html, /pd-photo-location/);
  assert.doesNotMatch(html, /target=/);
});

test('unflagged portals do not show the notice or link', () => {
  assert.equal(photoRewardNotice({ ...flagged, photoRewardAvailable: false }), '');
});

test('invalid coordinates keep the notice without an external link', () => {
  for (const [lat, lng] of [[undefined, 1], [1, null], [NaN, 1], [1, Infinity], [91, 1], [1, -181], ['1', 1]]) {
    const html = photoRewardNotice({ ...flagged, lat, lng });
    assert.match(html, /pd-photo-reward/);
    assert.doesNotMatch(html, /href=/);
  }
  assert.match(photoRewardNotice({ ...flagged, lat: 0, lng: 0 }), /ll=0\.000000,0\.000000/);
});

test('missing raw coordinates do not become zero through the API adapter', () => {
  const render = (latitude, longitude) => photoRewardNotice(adaptPortalDetail({
    photo_reward_available: true, position: { latitude, longitude },
  }));
  for (const [lat, lng] of [[null, 1], ['', ' '], [false, 0], [1, null]]) {
    assert.doesNotMatch(render(lat, lng), /href=/);
  }
  assert.match(render(0, 0), /ll=0\.000000,0\.000000/);
});
