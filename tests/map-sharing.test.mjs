import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { gridMapSchema, gridMapUpdateSchema } from '../src/lib/validation.ts';
import { generateMapAccessToken, verifyMapAccessToken } from '../src/lib/map-access.ts';
import { mapSharePath, parseSliceParameter } from '../src/lib/map-share-links.ts';

const savedMap = {
  name: 'Festivalområde', imageSrc: 'data:image/png;base64,example',
  imageDimensions: { width: 4096, height: 3072 },
  splitCols: 3, splitRows: 2, gridOffset: { x: 12, y: 17 },
  panOffset: { x: -190, y: 250 }, imageZoom: 1.75, imageRotation: 33,
  northOffset: -12, compassLetters: { north: true, south: false, east: false, west: true },
  mapSource: { provider: 'openstreetmap', attribution: '© OpenStreetMap contributors', locationName: 'Oslo',
    bounds: { west: 10.7, south: 59.9, east: 10.8, north: 60 }, northOffset: 0 },
  showReferencePoints: true, gridColor: '#ffffff', labelColor: '#112233',
  referenceColors: { top: '#ffffff', right: '#ff0000', bottom: '#000000', left: '#01b050' },
  sliceNames: ['Scene', 'Publikum', 'Inngang', 'Sanitet', 'Backstage', 'Utgang'],
  sliceImageSettings: { 0: { zoom: 2, panOffset: { x: 18, y: -4 }, rotation: 90 },
    4: { zoom: 0.8, panOffset: { x: -35, y: 109 }, rotation: -22 } },
  cellSize: 5.5, unit: 'mm', dpi: 96, backgroundColor: '#ffffff', gridThickness: 1,
  showCenterCoords: false, showScaleBar: true,
};

test('save validation preserves north, orientation, crop and all slice settings', () => {
  const parsed = gridMapSchema.parse(savedMap);
  assert.deepEqual(parsed, savedMap);
  assert.deepEqual(gridMapSchema.parse(JSON.parse(JSON.stringify(parsed))), savedMap);
});

test('unknown database properties are removed instead of passed to Prisma', () => {
  const parsed = gridMapSchema.parse({ ...savedMap, id: 'injected', userId: 'someone-else', accessCode: 'leak', admin: true });
  assert.equal('id' in parsed, false);
  assert.equal('userId' in parsed, false);
  assert.equal('accessCode' in parsed, false);
  assert.equal('admin' in parsed, false);
});

test('sharing-only updates do not reset or require persisted map properties', () => {
  assert.deepEqual(gridMapUpdateSchema.parse({ shared: true, accessCode: ' crew 2026 ' }), { shared: true, accessCode: 'crew 2026' });
  assert.deepEqual(gridMapUpdateSchema.parse({ shared: false }), { shared: false });
  assert.deepEqual(gridMapUpdateSchema.parse({ accessCode: null }), { accessCode: null });
  assert.deepEqual(gridMapUpdateSchema.parse({ mapSource: null }), { mapSource: null });
});

test('invalid map geometry and empty access codes are rejected', () => {
  for (const patch of [
    { imageZoom: NaN }, { imageZoom: Infinity }, { imageZoom: 0 },
    { imageRotation: Infinity }, { northOffset: NaN }, { splitCols: 1.5 },
    { splitRows: 0 }, { splitCols: 11 }, { cellSize: 0 }, { dpi: 0 },
    { imageDimensions: { width: -100, height: 100 } }, { gridOffset: { x: Infinity, y: 0 } },
    { accessCode: '' }, { accessCode: '   ' }, { sliceImageSettings: { 100: { zoom: 1, panOffset: { x: 0, y: 0 } } } },
  ]) assert.equal(gridMapUpdateSchema.safeParse(patch).success, false, JSON.stringify(patch));
});

test('map metadata bounds must be valid and nonzero', () => {
  for (const bounds of [
    { west: 12, south: 59, east: 11, north: 60 },
    { west: 11, south: 60, east: 12, north: 60 },
    { west: 11, south: 89, east: 12, north: 90 },
    { west: -200, south: 59, east: 12, north: 60 },
  ]) assert.equal(gridMapUpdateSchema.safeParse({ mapSource: { ...savedMap.mapSource, bounds } }).success, false);
});

test('human-friendly slice links preserve zero-based indices and contain no access codes', () => {
  assert.equal(mapSharePath('festival'), '/map/festival');
  assert.equal(mapSharePath('festival', 0), '/map/festival?slice=1');
  assert.equal(mapSharePath('festival', 5), '/map/festival?slice=6');
  assert.equal(mapSharePath('festival', -1), '/map/festival');
  assert.equal(mapSharePath('bad?accessCode=secret', 1), '/map/bad%3FaccessCode%3Dsecret?slice=2');
  assert.equal(parseSliceParameter('1', 6), 0);
  assert.equal(parseSliceParameter('6', 6), 5);
  assert.equal(parseSliceParameter('6', 5), null);
  for (const value of [null, '', '0', '-1', '2.5', '01', 'abc', '99999999999999999999']) {
    assert.equal(parseSliceParameter(value, 6), null);
  }
});

test('protected-map cookies are scoped to map, current code and purpose', () => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'only-for-local-map-sharing-regression-tests';
  try {
    const token = generateMapAccessToken('festival-a', 'crew-code');
    assert.equal(verifyMapAccessToken(token, 'festival-a', 'crew-code'), true);
    assert.equal(verifyMapAccessToken(token, 'festival-b', 'crew-code'), false);
    assert.equal(verifyMapAccessToken(token, 'festival-a', 'changed-code'), false);
    assert.equal(verifyMapAccessToken(`${token}modified`, 'festival-a', 'crew-code'), false);
    assert.equal(JSON.stringify(jwt.decode(token)).includes('crew-code'), false);
    const oldUnversionedToken = jwt.sign({ mapId: 'festival-a', purpose: 'grid-map-access' }, process.env.JWT_SECRET);
    assert.equal(verifyMapAccessToken(oldUnversionedToken, 'festival-a', 'crew-code'), false);
    const wrongPurpose = jwt.sign({ mapId: 'festival-a', purpose: 'user-login', accessVersion: jwt.decode(token).accessVersion }, process.env.JWT_SECRET);
    assert.equal(verifyMapAccessToken(wrongPurpose, 'festival-a', 'crew-code'), false);
  } finally {
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});
