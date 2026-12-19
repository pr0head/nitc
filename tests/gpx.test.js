import test from 'node:test';
import assert from 'node:assert/strict';
import {
  toGpx, parseGpx, thinTrack, trackLength, trackDuration, fmtDistance, fmtDuration, gpxFileName,
} from '../src/plugins/gpx.js';

const T0 = Date.UTC(2026, 11, 19, 10, 0, 0);

test('a recorded track survives export and import', () => {
  const segs = [
    [[55.751244, 37.618423, T0, 150.5], [55.7513, 37.6185, T0 + 1000, null]],
    [[55.752, 37.62, T0 + 60000, 151], [55.7521, 37.6201, null, null]],
  ];
  const gpx = toGpx('Утро', segs);
  assert.match(gpx, /^<\?xml version="1.0" encoding="UTF-8"\?>/);
  assert.match(gpx, /xmlns="http:\/\/www.topografix.com\/GPX\/1\/1"/);
  assert.match(gpx, /creator="NITC"/);
  assert.match(gpx, /<time>2026-12-19T10:00:00Z<\/time>/);
  assert.doesNotMatch(gpx, /<wpt/);
  const back = parseGpx(gpx);
  assert.equal(back.name, 'Утро');
  assert.deepEqual(back.segs, segs);
  assert.deepEqual(back.wpts, []);
});

test('names are escaped on export and decoded on import', () => {
  const name = `<b>&"'`;
  const gpx = toGpx(name, [[[1, 2, null, null]]]);
  assert.ok(!gpx.includes('<b>'));
  assert.match(gpx, /&lt;b&gt;&amp;&quot;&apos;/);
  assert.equal(parseGpx(gpx).name, name);
});

test('routes and waypoints come in; any attribute order and quotes', () => {
  const gpx = `<?xml version="1.0"?>
  <gpx version="1.1" creator="x">
    <wpt lon='37.5' lat='55.5'><name>Фонтан &amp; сквер</name></wpt>
    <wpt lat="91" lon="10"><name>bad</name></wpt>
    <rte><name>Маршрут</name>
      <rtept lon="37.1" lat="55.1"/>
      <rtept lat = "55.2" lon = "37.2" ></rtept>
    </rte>
  </gpx>`;
  const r = parseGpx(gpx);
  assert.equal(r.name, 'Маршрут');
  assert.deepEqual(r.segs, [[[55.1, 37.1, null, null], [55.2, 37.2, null, null]]]);
  assert.deepEqual(r.wpts, [{ lat: 55.5, lng: 37.5, name: 'Фонтан & сквер' }]);
});

test('entities, CDATA, comments and metadata name', () => {
  const gpx = `<gpx><metadata><name><![CDATA[Мой <трек> & ко]]></name></metadata>
    <!-- <trkpt lat="1" lon="1"/> -->
    <trk><name>второе &#1080;&#x43C;&#x44f;</name><trkseg>
      <trkpt lat="10" lon="20"><ele>abc</ele><time>not a time</time><name>&lt;x&gt;</name></trkpt>
      <trkpt lat="x" lon="20"/>
      <trkpt lat="10.0000004" lon="20.0000006"><ele>12.34</ele></trkpt>
    </trkseg></trk></gpx>`;
  const r = parseGpx(gpx);
  assert.equal(r.name, 'Мой <трек> & ко');
  assert.deepEqual(r.segs, [[[10, 20, null, null], [10, 20.000001, null, 12.3]]]);
  const noMeta = parseGpx(gpx.replace(/<metadata>.*<\/metadata>/, ''));
  assert.equal(noMeta.name, 'второе имя');
});

test('anything else is not GPX', () => {
  for (const junk of ['', '{"type":"FeatureCollection"}', '<kml><coordinates>1,2</coordinates></kml>', '<gpx></gpx>', 'lat="1" lon="2"', null]) {
    assert.throws(() => parseGpx(junk), /not_gpx/);
  }
});

test('segments split at trkseg; no jump between them', () => {
  const r = parseGpx('<gpx><trk><trkseg><trkpt lat="0" lon="0"/><trkpt lat="0" lon="0.001"/></trkseg>' +
    '<trkseg><trkpt lat="1" lon="1"/><trkpt lat="1" lon="1.001"/></trkseg></trk></gpx>');
  assert.equal(r.segs.length, 2);
  const len = trackLength(r.segs);
  assert.ok(len > 220 && len < 225, String(len)); // ~111 m + ~111 m, not the ~157 km between
});

test('duration, formats and file names', () => {
  assert.equal(trackDuration([[[0, 0, T0, null]], [[0, 0, T0 + 3600000, null]]]), 3600000);
  assert.equal(trackDuration([[[0, 0, null, null]]]), null);
  assert.equal(fmtDistance(849.6), '850 м');
  assert.equal(fmtDistance(2412), '2,4 км');
  assert.equal(fmtDistance(128400), '128 км');
  assert.equal(fmtDuration(38 * 60000), '38 мин');
  assert.equal(fmtDuration(72 * 60000), '1 ч 12 мин');
  assert.equal(fmtDuration(120 * 60000), '2 ч');
  assert.equal(gpxFileName('Трек 2026-12-19 10:00'), 'Трек 2026-12-19 10_00.gpx');
  assert.equal(gpxFileName('  '), 'трек.gpx');
});

test('a huge import is thinned, keeping segment ends', () => {
  const seg = [];
  for (let i = 0; i < 3000; i++) seg.push([0, i * 0.00001, null, null]); // ~1.1 m apart
  const out = thinTrack([seg], 1000);
  assert.ok(out[0].length <= 1000);
  assert.deepEqual(out[0][0], seg[0]);
  assert.deepEqual(out[0].at(-1), seg.at(-1));
  assert.equal(thinTrack([seg], 5000)[0], seg);
});
