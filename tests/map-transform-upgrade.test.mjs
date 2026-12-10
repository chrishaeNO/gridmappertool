import test from 'node:test';
import assert from 'node:assert/strict';
import { MAP_TRANSFORM_VERSION, upgradeMapTransform } from '../src/lib/map-transform-upgrade.ts';
import { getImageTransform, getSliceRect, transformPoint } from '../src/lib/map-geometry.ts';

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) <= 1e-8, `${actual} differs from ${expected}`);
const fixture = (changes = {}) => ({
  name: 'Existing festival plan', transformVersion: 1,
  imageDimensions: { width: 1200, height: 800 }, imageZoom: 1.75,
  imageRotation: 37, panOffset: { x: -45, y: -23 }, splitCols: 3, splitRows: 2,
  sliceImageSettings: {}, ...changes,
});

// Independent reconstruction of the original CSS: scale/position the background, then rotate
// the sheet-sized container about its own centre. Points chosen below are visible before clipping.
function oldLocation(point, sheet, settings) {
  const x = point.x * settings.zoom - sheet.x * settings.zoom + settings.panOffset.x - sheet.width / 2;
  const y = point.y * settings.zoom - sheet.y * settings.zoom + settings.panOffset.y - sheet.height / 2;
  const radians = settings.rotation * Math.PI / 180;
  return { x: sheet.width / 2 + Math.cos(radians) * x - Math.sin(radians) * y,
    y: sheet.height / 2 + Math.sin(radians) * x + Math.cos(radians) * y };
}

function assertLandmarksPreserved(original) {
  const upgraded = upgradeMapTransform(original);
  for (let index = 0; index < original.splitCols * original.splitRows; index++) {
    const sheet = getSliceRect(original.imageDimensions, original.splitCols, original.splitRows, index);
    const oldSettings = { zoom: original.sliceImageSettings[index]?.zoom ?? original.imageZoom,
      panOffset: original.sliceImageSettings[index]?.panOffset ?? original.panOffset,
      rotation: original.sliceImageSettings[index]?.rotation ?? original.imageRotation };
    const settings = { zoom: upgraded.sliceImageSettings[index]?.zoom ?? upgraded.imageZoom,
      panOffset: upgraded.sliceImageSettings[index]?.panOffset ?? upgraded.panOffset,
      rotation: upgraded.sliceImageSettings[index]?.rotation ?? upgraded.imageRotation };
    const matrix = getImageTransform(upgraded.imageDimensions, settings.zoom, settings.panOffset, settings.rotation, sheet);
    // Select source landmarks corresponding to the middle 40% of the old sheet. These survive
    // both the original pre-rotation clipping and final clipping at every tested rotation.
    for (const fraction of [0.3, 0.5, 0.7]) {
      const point = { x: sheet.x + (sheet.width * fraction - oldSettings.panOffset.x) / oldSettings.zoom,
        y: sheet.y + (sheet.height * (1 - fraction) - oldSettings.panOffset.y) / oldSettings.zoom };
      const old = oldLocation(point, sheet, oldSettings);
      const current = transformPoint(point, matrix);
      close(current.x, old.x); close(current.y, old.y);
    }
    assert.equal(settings.zoom, oldSettings.zoom);
    assert.equal(settings.rotation, oldSettings.rotation);
  }
  return upgraded;
}

test('legacy unsplit maps preserve valid saved landmarks for all quadrants and zoom levels', () => {
  for (const imageZoom of [0.5, 1, 2.25]) for (const imageRotation of [0, 37, 90, 180, 270, -90, 360]) {
    assertLandmarksPreserved(fixture({ splitCols: 1, splitRows: 1, imageZoom, imageRotation }));
  }
});

test('legacy split maps retain every sheet origin, including fractional dimensions', () => {
  for (const imageZoom of [0.75, 1, 1.75]) for (const imageRotation of [0, 37, 90, -137]) {
    const upgraded = assertLandmarksPreserved(fixture({ imageDimensions: { width: 1201, height: 803 }, imageZoom, imageRotation }));
    assert.equal(upgraded.transformVersion, MAP_TRANSFORM_VERSION);
  }
});

test('explicit per-sheet settings and inherited global rotation retain their positions', () => {
  const source = fixture({ sliceImageSettings: {
    0: { zoom: 2.5, panOffset: { x: -10, y: -40 }, rotation: 90 },
    3: { zoom: 0.8, panOffset: { x: -18, y: -5 } },
    5: { zoom: 1.25, panOffset: { x: -55, y: -70 }, rotation: -23 },
  } });
  const snapshot = structuredClone(source);
  const upgraded = assertLandmarksPreserved(source);
  assert.deepEqual(source, snapshot, 'upgrade must not mutate fetched server data');
  assert.equal(upgraded.name, source.name);
  assert.equal(upgraded.sliceImageSettings[3].rotation, source.imageRotation);
});

test('version 2 maps pass through unchanged and save/reload cannot apply conversion twice', () => {
  const upgraded = upgradeMapTransform(fixture());
  assert.strictEqual(upgradeMapTransform(upgraded), upgraded);
  const roundtrip = JSON.parse(JSON.stringify(upgraded));
  assert.deepEqual(upgradeMapTransform(roundtrip), upgraded);
  const alreadyCurrent = fixture({ transformVersion: 2 });
  assert.strictEqual(upgradeMapTransform(alreadyCurrent), alreadyCurrent);
});

test('unmoved north-up legacy sheets need no invented overrides', () => {
  const upgraded = upgradeMapTransform(fixture({ imageZoom: 1, imageRotation: 0, panOffset: { x: 0, y: 0 } }));
  assert.deepEqual(upgraded.panOffset, { x: 0, y: 0 });
  assert.deepEqual(upgraded.sliceImageSettings, {});
});

test('missing dimensions are only safe when the transform does not require a centre', () => {
  assert.throws(() => upgradeMapTransform(fixture({ imageDimensions: null })), /bildemål/);
  const source = fixture({ imageDimensions: null, imageZoom: 1, imageRotation: 0 });
  assert.deepEqual(upgradeMapTransform(source).panOffset, source.panOffset);
  assert.throws(() => upgradeMapTransform(fixture({ transformVersion: 3 })), /ukjent versjon/);
});
