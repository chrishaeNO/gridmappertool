import assert from 'node:assert/strict';
import test from 'node:test';
import { projectLocation, unprojectPoint, selectionRectangle, rectangleBounds, visibleMapTiles, parseAddressResults, parsePlaceResults } from '../src/lib/map-source.ts';

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-7, `${actual} ≠ ${expected}`);

test('Web Mercator preserves Norwegian coordinates at all supported zoom levels', () => {
  for (const location of [{ longitude: 10.7522, latitude: 59.9139 }, { longitude: 18.9553, latitude: 69.6492 }, { longitude: -73.9, latitude: 40.7 }]) {
    for (const zoom of [5, 12, 16, 19]) {
      const roundtrip = unprojectPoint(projectLocation(location, zoom), zoom);
      close(roundtrip.longitude, location.longitude);
      close(roundtrip.latitude, location.latitude);
    }
  }
});

test('selection retains its fixed first corner while crossing every direction', () => {
  const anchor = { x: 200, y: 300 };
  const move1 = selectionRectangle(anchor, { x: 100, y: 100 });
  assert.deepEqual(move1, { x: 100, y: 100, width: 100, height: 200 });
  const move2 = selectionRectangle(anchor, { x: 400, y: 500 });
  assert.deepEqual(move2, { x: 200, y: 300, width: 200, height: 200 });
  assert.deepEqual(anchor, { x: 200, y: 300 });
  assert.deepEqual(selectionRectangle(anchor, { x: 100, y: 500 }), { x: 100, y: 300, width: 100, height: 200 });
});

test('viewport and crop bounds have correct north-up orientation and aspect', () => {
  const center = { longitude: 10.7522, latitude: 59.9139 };
  const viewport = { width: 1000, height: 600 };
  const whole = rectangleBounds({ x: 0, y: 0, ...viewport }, viewport, center, 16);
  const crop = rectangleBounds({ x: 250, y: 150, width: 500, height: 300 }, viewport, center, 16);
  assert.ok(whole.north > center.latitude && whole.south < center.latitude);
  assert.ok(whole.west < crop.west && whole.east > crop.east);
  assert.ok(whole.north > crop.north && whole.south < crop.south);
  close(crop.east - crop.west, (whole.east - whole.west) / 2);
  const nw = projectLocation({ longitude: crop.west, latitude: crop.north }, 16);
  const se = projectLocation({ longitude: crop.east, latitude: crop.south }, 16);
  close((se.x - nw.x) / (se.y - nw.y), 500 / 300);
});

test('only tiles intersecting the displayed viewport are requested', () => {
  const viewport = { width: 1000, height: 600 };
  const tiles = visibleMapTiles(viewport, { longitude: 10.7522, latitude: 59.9139 }, 17);
  assert.ok(tiles.length <= 20);
  for (const tile of tiles) {
    assert.ok(tile.left < viewport.width && tile.left + 256 > 0);
    assert.ok(tile.top < viewport.height && tile.top + 256 > 0);
    assert.ok(tile.x >= 0 && tile.y >= 0 && tile.x < 2 ** 17 && tile.y < 2 ** 17);
  }
});

test('address result parser keeps only valid locations and meaningful labels', () => {
  const results = parseAddressResults({ adresser: [
    { adressetekst: 'Storgata 1', postnummer: '0182', poststed: 'Oslo', representasjonspunkt: { lat: 59.9, lon: 10.7 } },
    { adressetekst: 'Invalid', representasjonspunkt: { lat: 500, lon: 10.7 } },
    { adressetekst: 'Missing', representasjonspunkt: null },
  ] });
  assert.equal(results.length, 1);
  assert.equal(results[0].name, 'Storgata 1');
  assert.equal(results[0].detail, '0182 Oslo');
  assert.equal(results[0].kind, 'address');
  assert.deepEqual(parseAddressResults(null), []);
});

test('place result parser supports official and legacy escaped Norwegian keys', () => {
  const results = parsePlaceResults({ navn: [
    { 'skrivemåte': 'Frognerparken', navneobjekttype: 'Park', kommuner: [{ kommunenavn: 'Oslo' }], representasjonspunkt: { nord: 59.92569, 'øst': 10.70478 } },
    { 'skrivem\\u00e5te': 'Frognerparken', representasjonspunkt: { nord: 59.92569, '\\u00f8st': 10.70478 } },
    { 'skrivemåte': 'Historisk', stedstatus: 'relikt', representasjonspunkt: { nord: 59, 'øst': 10 } },
  ] });
  assert.equal(results.length, 2);
  assert.equal(results[0].name, 'Frognerparken');
  assert.equal(results[1].longitude, 10.70478);
  assert.equal(results[0].detail, 'Park · Oslo');
});
