import type { Dimensions, Point, SliceRect } from './map-geometry';

export const MAP_TRANSFORM_VERSION = 2 as const;

type TransformSettings = { zoom: number; panOffset: Point; rotation?: number };
export type LegacyTransformMap = {
  imageDimensions: Dimensions | null;
  imageZoom: number;
  imageRotation: number;
  panOffset: Point;
  splitCols: number;
  splitRows: number;
  sliceImageSettings: Record<number, TransformSettings>;
  transformVersion?: number;
};

/**
 * Convert the original sheet-local affine transform into the shared image-centred transform.
 *
 * Original: q = c + R (z p + B - c), B = oldPan - z * sheetOrigin.
 * Current:  q = C + newPan + R z (p - C) - sheetOrigin.
 * Hence newPan = sheetOrigin + c - C + R (oldPan + z(C-sheetOrigin) - c).
 * C is the complete image centre; c is the sheet's LOCAL centre.
 *
 * This preserves known valid landmark positions, zoom and orientation. The old CSS accidentally
 * produced an invalid double minus when oldPan exceeded z * sheetOrigin; the browser's previous
 * style then determined what was visible. That unsaved DOM history cannot be recovered. Here we
 * use the intended numeric background position, rather than guessing a previous visual state.
 * Accidental background tiling and clipping before rotation are deliberately not reproduced.
 */
export function legacyPanToCenteredTransform(dimensions: Dimensions, sheet: SliceRect, zoom: number, oldPan: Point, rotation: number): Point {
  const cx = dimensions.width / 2;
  const cy = dimensions.height / 2;
  const sx = sheet.width / 2;
  const sy = sheet.height / 2;
  const radians = (((rotation % 360) + 360) % 360) * Math.PI / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const vx = oldPan.x + zoom * (cx - sheet.x) - sx;
  const vy = oldPan.y + zoom * (cy - sheet.y) - sy;
  const x = sheet.x + sx - cx + cos * vx - sin * vy;
  const y = sheet.y + sy - cy + sin * vx + cos * vy;
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('Kartplasseringen kan ikke oppgraderes fordi målene er ugyldige.');
  return { x: Math.abs(x) < 1e-10 ? 0 : x, y: Math.abs(y) < 1e-10 ? 0 : y };
}

function samePoint(a: Point, b: Point): boolean {
  return Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9;
}

/** Upgrade in memory once; saving the returned document persists version 2 and prevents repeat shifts. */
export function upgradeMapTransform<T extends LegacyTransformMap>(map: T): T & { transformVersion: typeof MAP_TRANSFORM_VERSION } {
  if (map.transformVersion === MAP_TRANSFORM_VERSION) return map as T & { transformVersion: typeof MAP_TRANSFORM_VERSION };
  if (map.transformVersion !== undefined && map.transformVersion !== 1) {
    throw new Error('Kartet bruker en ukjent versjon av kartplasseringen.');
  }
  const dimensions = map.imageDimensions;
  if (!dimensions) {
    // Identity scale/rotation needs no centre, so older maps missing dimensions can still be read.
    const needsDimensions = (zoom: number, rotation: number) => zoom !== 1 || rotation % 360 !== 0;
    if (needsDimensions(map.imageZoom, map.imageRotation) || Object.values(map.sliceImageSettings).some(settings => needsDimensions(settings.zoom, settings.rotation ?? map.imageRotation))) {
      throw new Error('Det eldre kartet mangler bildemål. Last inn kartbildet på nytt før plasseringen kan oppgraderes.');
    }
    return { ...map, transformVersion: MAP_TRANSFORM_VERSION };
  }
  if (![dimensions.width, dimensions.height].every(value => Number.isFinite(value) && value > 0) ||
      !Number.isInteger(map.splitCols) || !Number.isInteger(map.splitRows) || map.splitCols < 1 || map.splitRows < 1 || map.splitCols > 10 || map.splitRows > 10) {
    throw new Error('Kartet har ugyldige mål eller ugyldig oppdeling.');
  }
  const panOffset = legacyPanToCenteredTransform(dimensions, { ...dimensions, x: 0, y: 0 }, map.imageZoom, map.panOffset, map.imageRotation);
  const sliceImageSettings: Record<number, TransformSettings> = {};
  const width = dimensions.width / map.splitCols;
  const height = dimensions.height / map.splitRows;
  for (let index = 0; index < map.splitCols * map.splitRows; index++) {
    const previous = map.sliceImageSettings[index];
    const zoom = previous?.zoom ?? map.imageZoom;
    const pan = previous?.panOffset ?? map.panOffset;
    const rotation = previous?.rotation ?? map.imageRotation;
    const sheet = { x: (index % map.splitCols) * width, y: Math.floor(index / map.splitCols) * height, width, height };
    const convertedPan = legacyPanToCenteredTransform(dimensions, sheet, zoom, pan, rotation);
    // Preserve explicit overrides. Otherwise create only those required by the old sheet origin.
    if (previous || zoom !== map.imageZoom || rotation !== map.imageRotation || !samePoint(convertedPan, panOffset)) {
      sliceImageSettings[index] = { zoom, panOffset: convertedPan, rotation };
    }
  }
  return { ...map, panOffset, sliceImageSettings, transformVersion: MAP_TRANSFORM_VERSION };
}
