import test from 'node:test';
import assert from 'node:assert/strict';
import { plateIsLight } from '../src/map/label.js';

test('dark shape colours get white text on their plate, light ones black', () => {
  for (const dark of [[0xa2, 0x4a, 0xc3], [0x1a, 0x3f, 0xd0], [0, 0, 0], [0xe0, 0x20, 0x20]]) assert.equal(plateIsLight(dark), false);
  for (const light of [[0xf2, 0xd2, 0x1b], [255, 255, 255], [0x19, 0xc3, 0x7d], [0xff, 0x7f, 0x00]]) assert.equal(plateIsLight(light), true);
});

test('the chosen text keeps at least 4.2:1 on every colour', () => {
  const lum = (rgb) => { const [r, g, b] = rgb.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  for (let r = 0; r <= 255; r += 15) for (let g = 0; g <= 255; g += 15) for (let b = 0; b <= 255; b += 15) {
    const l = lum([r, g, b]), c = plateIsLight([r, g, b]) ? (l + 0.05) / 0.05 : 1.05 / (l + 0.05);
    assert.ok(c >= 4.2, `${r},${g},${b}: ${c}`);
  }
});
