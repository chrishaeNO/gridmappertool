import test from 'node:test';
import assert from 'node:assert/strict';
import './register-ts.mjs';

const { createMapDocument, documentFromApi, getEffectiveSettings, readJsonField } = await import('../src/lib/map-document.ts');

const baseMap = () => ({
  ...createMapDocument(), name: 'Festival', imageSrc: 'data:image/png;base64,test',
  imageDimensions: { width: 1600, height: 900 },
});

test('opening a saved document preserves valid crop, north and all existing preferences', () => {
  const original = {
    ...baseMap(), cellSize: .55, unit: 'mm', dpi: 1800, gridThickness: .1,
    imageZoom: 2.5, panOffset: { x: -234.5, y: 617.25 }, gridOffset: { x: 13.2, y: -44.8 },
    imageRotation: -32.5, northOffset: -12, splitCols: 2, splitRows: 2,
    sliceNames: ['Scene', '', 'Sanitet', 'Inngang'],
    sliceImageSettings: { 1: { zoom: 1.5, panOffset: { x: 55, y: -87 }, rotation: 270 },
      3: { zoom: .75, panOffset: { x: -100, y: 0 }, rotation: 360 } },
  };
  const before = structuredClone(original);
  assert.deepEqual(documentFromApi(original), original);
  assert.deepEqual(original, before, 'reader never mutates the API input');
});

test('legacy JSON strings, natural dimensions, numeric strings and numbered names are normalized', () => {
  const legacy = {
    ...baseMap(), imageDimensions: JSON.stringify({ naturalWidth: 2400, naturalHeight: 1800 }),
    splitCols: '2', splitRows: '1', sliceNames: '{"0":"Scene","1":"Publikum"}',
    gridOffset: '{"x":12,"y":34}', panOffset: '{"x":-40,"y":70}',
    imageZoom: '1.7', imageRotation: '-45', northOffset: '90',
    sliceImageSettings: '{"1":{"zoom":2,"panOffset":{"x":80,"y":-90},"rotation":15}}',
    referenceColors: JSON.stringify(baseMap().referenceColors),
    compassLetters: '{"north":true,"south":false,"east":true,"west":false}',
  };
  const read = documentFromApi(legacy);
  assert.deepEqual(read.imageDimensions, { width: 2400, height: 1800 });
  assert.deepEqual(read.sliceNames, ['Scene', 'Publikum']);
  assert.deepEqual(read.gridOffset, { x: 12, y: 34 });
  assert.deepEqual(read.panOffset, { x: -40, y: 70 });
  assert.equal(read.imageZoom, 1.7);
  assert.equal(read.imageRotation, -45);
  assert.equal(read.northOffset, 90);
  assert.deepEqual(getEffectiveSettings(read, 1), { zoom: 2, panOffset: { x: 80, y: -90 }, rotation: 15 });
});

test('missing legacy preferences use old database defaults, not new-map design presets', () => {
  const read = documentFromApi({ name: 'Eldre kart', imageSrc: 'data:image/png;base64,test', imageDimensions: { width: 800, height: 600 } });
  assert.equal(read.cellSize, 50);
  assert.equal(read.gridThickness, 1);
  assert.equal(read.gridColor, '#000000');
  assert.equal(read.labelColor, '#000000');
  assert.equal(read.showCenterCoords, false);
  assert.equal(read.showScaleBar, true);
  assert.equal(read.unit, 'px');
  assert.equal(read.imageZoom, 1);
  assert.deepEqual(read.panOffset, { x: 0, y: 0 });
  assert.deepEqual(read.sliceNames, ['Del 1']);
});

test('corrupt saved geometry is rejected instead of silently clamped or replaced', () => {
  for (const patch of [
    { imageDimensions: { width: -1, height: 900 } },
    { imageDimensions: { width: Infinity, height: 900 } },
    { imageDimensions: 'broken JSON' },
    { panOffset: { x: NaN, y: 10 } }, { panOffset: [] }, { gridOffset: 'broken JSON' },
    { imageZoom: -1 }, { imageRotation: 999 }, { northOffset: 'NaN' },
    { splitCols: 2.5 }, { cellSize: 0 }, { gridThickness: 0 }, { dpi: 0 },
    { sliceImageSettings: { 0: { zoom: Infinity, panOffset: { x: 0, y: 0 } } } },
    { sliceImageSettings: { 0: { zoom: 2, panOffset: { x: 5 } } } },
    { compassLetters: { north: 'yes', south: false, east: false, west: false } },
  ]) assert.throws(() => documentFromApi({ ...baseMap(), ...patch }), /ugyldige/, JSON.stringify(patch));
});

test('source metadata is preserved and unrenderable metadata is rejected', () => {
  const mapSource = { provider: 'openstreetmap', attribution: '© OpenStreetMap contributors', northOffset: 0,
    locationName: 'Oslo', bounds: { west: 10.7, south: 59.9, east: 10.8, north: 60 } };
  assert.deepEqual(documentFromApi({ ...baseMap(), mapSource: JSON.stringify(mapSource) }).mapSource, mapSource);
  assert.equal(documentFromApi({ ...baseMap(), mapSource: null }).mapSource, null);
  assert.throws(() => documentFromApi({ ...baseMap(), mapSource: { ...mapSource, bounds: { ...mapSource.bounds, east: -500 } } }), /ugyldige/);
});

test('map settings stay separate from ownership and access-code state', () => {
  const read = documentFromApi({ ...baseMap(), id: 'server-id', userId: 'owner-id', shared: true, accessCode: 'crew-secret' });
  assert.equal('id' in read, false);
  assert.equal('userId' in read, false);
  assert.equal('shared' in read, false);
  assert.equal('accessCode' in read, false);
});

test('effective settings fall back to saved map settings without altering them', () => {
  const map = { ...baseMap(), imageZoom: 1.5, imageRotation: 34, panOffset: { x: -100, y: 27 },
    sliceImageSettings: { 0: { zoom: 2, panOffset: { x: 9, y: 17 } } } };
  assert.deepEqual(getEffectiveSettings(map, null), { zoom: 1.5, panOffset: { x: -100, y: 27 }, rotation: 34 });
  assert.deepEqual(getEffectiveSettings(map, 1), getEffectiveSettings(map, null));
  assert.deepEqual(getEffectiveSettings(map, 0), { zoom: 2, panOffset: { x: 9, y: 17 }, rotation: 34 });
});

test('malformed legacy JSON is never silently discarded', () => {
  assert.deepEqual(readJsonField(undefined, { x: 0, y: 0 }), { x: 0, y: 0 });
  assert.throws(() => readJsonField('{x:', { x: 0, y: 0 }), /ugyldige/);
});

test('legacy transforms upgrade exactly once and the saved version survives the API schema', async () => {
  const { gridMapSchema } = await import('../src/lib/validation.ts');
  const legacy = { ...baseMap(), transformVersion: 1, imageZoom: 2, imageRotation: 0,
    panOffset: { x: 30, y: -40 }, imageDimensions: { width: 1000, height: 800 } };
  const read = documentFromApi(legacy);
  assert.equal(read.transformVersion, 2);
  assert.deepEqual(read.panOffset, { x: 530, y: 360 });
  const persisted = gridMapSchema.parse(JSON.parse(JSON.stringify(read)));
  assert.equal(persisted.transformVersion, 2);
  assert.deepEqual(documentFromApi(persisted), read);
  assert.deepEqual(legacy.panOffset, { x: 30, y: -40 });
});

test('editor and shared viewer use identical upgraded geometry for old split maps', async () => {
  const { parseSharedMap } = await import('../src/lib/shared-map.ts');
  const legacy = { ...baseMap(), transformVersion: 1, splitCols: 3, splitRows: 2, imageZoom: 1.75,
    imageRotation: 37, panOffset: { x: -45, y: -23 },
    sliceNames: ['A', 'B', 'C', 'D', 'E', 'F'],
    sliceImageSettings: { 2: { zoom: .8, panOffset: { x: -15, y: -24 }, rotation: -91 } },
    id: 'test-map', shared: true };
  const editor = documentFromApi(legacy);
  const shared = parseSharedMap(legacy);
  for (const field of Object.keys(editor)) assert.deepEqual(shared[field], editor[field], field);
  assert.equal(shared.id, 'test-map');
});

test('locked, private and unknown-version maps cannot enter the shared renderer', async () => {
  const { parseSharedMap } = await import('../src/lib/shared-map.ts');
  assert.throws(() => parseSharedMap({ ...baseMap(), id: 'test-map', shared: true, requiresAccessCode: true }), /tilgjengelig/);
  assert.throws(() => parseSharedMap({ ...baseMap(), id: 'test-map', shared: false }), /tilgjengelig/);
  assert.throws(() => documentFromApi({ ...baseMap(), transformVersion: 3 }), /transformVersion/);
});

test('partial historic sheet overrides inherit the global crop instead of inventing a zero pan', () => {
  const read = documentFromApi({ ...baseMap(), imageZoom: 1.8, panOffset: { x: -43, y: 76 },
    sliceImageSettings: { 0: { rotation: 32 } } });
  assert.deepEqual(read.sliceImageSettings[0], { zoom: 1.8, panOffset: { x: -43, y: 76 }, rotation: 32 });
});

const { updateGlobalTransform } = await import('../src/lib/map-document.ts');
const { getImageTransform, getSliceRect, transformPoint } = await import('../src/lib/map-geometry.ts');
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) <= Math.max(1e-8, Math.abs(expected) * 1e-12), `${actual} differs from ${expected}`);

function compositionFixture() {
  return { ...baseMap(), splitCols: 3, splitRows: 2, imageZoom: 1.2, imageRotation: 31,
    panOffset: { x: 45, y: -73 }, sliceNames: ['A', 'B', 'C', 'D', 'E', 'F'],
    sliceImageSettings: {
      0: { zoom: 2.4, panOffset: { x: -230, y: 140 }, rotation: -97 },
      2: { zoom: .6, panOffset: { x: 370, y: 15 } },
      5: { zoom: 1.7, panOffset: { x: -130, y: -210 }, rotation: 225 },
    } };
}

function verifyGlobalComposition(before, after) {
  const center = { x: before.imageDimensions.width / 2, y: before.imageDimensions.height / 2 };
  const factor = after.imageZoom / before.imageZoom;
  const radians = (after.imageRotation - before.imageRotation) * Math.PI / 180;
  for (let index = 0; index < before.splitCols * before.splitRows; index++) {
    const previousSettings = getEffectiveSettings(before, index);
    const nextSettings = getEffectiveSettings(after, index);
    const sheet = getSliceRect(before.imageDimensions, before.splitCols, before.splitRows, index);
    const oldMatrix = getImageTransform(before.imageDimensions, previousSettings.zoom, previousSettings.panOffset, previousSettings.rotation, sheet);
    const newMatrix = getImageTransform(after.imageDimensions, nextSettings.zoom, nextSettings.panOffset, nextSettings.rotation, sheet);
    for (const point of [{ x: 0, y: 0 }, { x: 211, y: 735 }, { x: 800, y: 450 }, { x: 1300, y: 570 }]) {
      // Independent composition in GLOBAL rendered coordinates, before sheet clipping.
      const oldLocal = transformPoint(point, oldMatrix);
      const oldX = oldLocal.x + sheet.x - center.x - before.panOffset.x;
      const oldY = oldLocal.y + sheet.y - center.y - before.panOffset.y;
      const expected = {
        x: center.x + after.panOffset.x + factor * (Math.cos(radians) * oldX - Math.sin(radians) * oldY) - sheet.x,
        y: center.y + after.panOffset.y + factor * (Math.sin(radians) * oldX + Math.cos(radians) * oldY) - sheet.y,
      };
      const actual = transformPoint(point, newMatrix);
      close(actual.x, expected.x); close(actual.y, expected.y);
    }
  }
}

test('whole-map zoom, pan and rotation compose equally with custom and inherited sheets', () => {
  for (const change of [
    { zoom: 1.8 }, { panOffset: { x: -115, y: 260 } }, { rotation: -44 },
    { zoom: 2.2, panOffset: { x: 205, y: -112 }, rotation: 275 },
  ]) {
    const before = compositionFixture();
    const snapshot = structuredClone(before);
    const after = updateGlobalTransform(before, change);
    verifyGlobalComposition(before, after);
    assert.deepEqual(before, snapshot);
    assert.equal(after.name, before.name);
    assert.deepEqual(Object.keys(after.sliceImageSettings), Object.keys(before.sliceImageSettings));
    assert.equal(after.sliceImageSettings[2].rotation, undefined, 'inherited rotation remains inherited');
  }
});

test('whole-map changes also move overrides introduced by a legacy upgrade', () => {
  const before = documentFromApi({ ...compositionFixture(), transformVersion: 1 });
  assert.ok(Object.keys(before.sliceImageSettings).length >= 3);
  const after = updateGlobalTransform(before, { zoom: 1.5, rotation: 145, panOffset: { x: -91, y: 43 } });
  verifyGlobalComposition(before, after);
});

test('global zoom clamps against the tightest sheet limit with one common scale factor', () => {
  const before = { ...compositionFixture(), imageZoom: 1,
    sliceImageSettings: {
      0: { zoom: 8, panOffset: { x: -70, y: 100 }, rotation: 90 },
      1: { zoom: .2, panOffset: { x: 55, y: -60 }, rotation: 0 },
    } };
  const larger = updateGlobalTransform(before, { zoom: 10 });
  assert.equal(larger.imageZoom, 1.25);
  assert.equal(larger.sliceImageSettings[0].zoom, 10);
  assert.equal(larger.sliceImageSettings[1].zoom, .25);
  verifyGlobalComposition(before, larger);
  const smaller = updateGlobalTransform(before, { zoom: .1 });
  assert.equal(smaller.imageZoom, .5);
  assert.equal(smaller.sliceImageSettings[0].zoom, 4);
  assert.equal(smaller.sliceImageSettings[1].zoom, .1);
  verifyGlobalComposition(before, smaller);
});

test('unchanged, equivalent and nonfinite actions preserve the document object', () => {
  const before = compositionFixture();
  for (const change of [{}, { zoom: before.imageZoom }, { panOffset: { ...before.panOffset } },
    { rotation: before.imageRotation }, { rotation: before.imageRotation + 360 },
    { zoom: NaN }, { rotation: Infinity }, { panOffset: { x: NaN, y: 0 } }]) {
    assert.strictEqual(updateGlobalTransform(before, change), before);
  }
  const atLimit = { ...before, sliceImageSettings: { 0: { zoom: 10, panOffset: { x: 0, y: 0 } } } };
  assert.strictEqual(updateGlobalTransform(atLimit, { zoom: 10 }), atLimit);
  // Decimal min-bound calculations can differ by an ulp; no-op controls must
  // still leave the saved/dirty object identity untouched.
  for (let step = 10; step <= 1000; step++) {
    const decimal = { ...before, imageZoom: step / 100,
      sliceImageSettings: { 0: { zoom: .1, panOffset: { x: 0, y: 0 } } } };
    assert.strictEqual(updateGlobalTransform(decimal, { zoom: decimal.imageZoom }), decimal);
    assert.strictEqual(updateGlobalTransform(decimal, { zoom: .01 }), decimal);
    const maximum = { ...decimal, sliceImageSettings: { 0: { zoom: 10, panOffset: { x: 0, y: 0 } } } };
    assert.strictEqual(updateGlobalTransform(maximum, { zoom: 20 }), maximum);
  }
});

test('opposite global changes return all map landmarks to their original positions', () => {
  const before = compositionFixture();
  const changed = updateGlobalTransform(before, { zoom: 1.8, rotation: 300, panOffset: { x: -88, y: 132 } });
  const restored = updateGlobalTransform(changed, { zoom: before.imageZoom, rotation: before.imageRotation, panOffset: before.panOffset });
  verifyGlobalComposition(before, restored);
  for (const index of Object.keys(before.sliceImageSettings)) {
    close(restored.sliceImageSettings[index].zoom, before.sliceImageSettings[index].zoom);
    close(restored.sliceImageSettings[index].panOffset.x, before.sliceImageSettings[index].panOffset.x);
    close(restored.sliceImageSettings[index].panOffset.y, before.sliceImageSettings[index].panOffset.y);
  }
});
