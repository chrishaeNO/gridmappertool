import type { Dimensions, Point } from './map-geometry';
import { normalizeRotation } from './map-geometry';
import { gridMapSchema, type GridMapInput } from './validation';
import { MAP_TRANSFORM_VERSION, upgradeMapTransform } from './map-transform-upgrade';

export type SliceSettings = { zoom: number; panOffset: Point; rotation?: number };
export type MapDocument = {
  name: string;
  imageSrc: string | null;
  imageFile?: { name: string; size: number; type: string };
  imageDimensions: Dimensions | null;
  cellSize: number;
  unit: 'px' | 'mm';
  dpi: number;
  gridOffset: Point;
  gridColor: string;
  labelColor: string;
  backgroundColor: string;
  gridThickness: number;
  splitCols: number;
  splitRows: number;
  sliceNames: string[];
  showCenterCoords: boolean;
  showScaleBar: boolean;
  imageZoom: number;
  panOffset: Point;
  imageRotation: number;
  transformVersion: 1 | 2;
  sliceImageSettings: Record<number, SliceSettings>;
  showReferencePoints: boolean;
  referenceColors: { top: string; right: string; bottom: string; left: string };
  compassLetters: { north: boolean; south: boolean; east: boolean; west: boolean };
  northOffset: number;
  mapSource: NonNullable<GridMapInput['mapSource']> | null;
};

export function createMapDocument(): MapDocument {
  return {
    name: 'Nytt arrangement', imageSrc: null, imageDimensions: null,
    cellSize: 80, unit: 'px', dpi: 96, gridOffset: { x: 0, y: 0 },
    gridColor: '#172554', labelColor: '#172554', backgroundColor: '#ffffff', gridThickness: 1.5,
    splitCols: 1, splitRows: 1, sliceNames: ['Del 1'], showCenterCoords: true, showScaleBar: false,
    imageZoom: 1, panOffset: { x: 0, y: 0 }, imageRotation: 0, sliceImageSettings: {},
    transformVersion: MAP_TRANSFORM_VERSION,
    showReferencePoints: false,
    referenceColors: { top: '#ffffff', right: '#ff0000', bottom: '#000000', left: '#01b050' },
    compassLetters: { north: false, south: false, east: false, west: false },
    northOffset: 0, mapSource: null,
  };
}

/** Older maps stored some JSON columns as strings or numeric-keyed objects.
 * Missing optional fields may use defaults; malformed saved data must not be
 * silently replaced and subsequently saved over the original map.
 */
export function readJsonField<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value !== 'string') return value as T;
  try { return (JSON.parse(value) ?? fallback) as T; }
  catch { throw new Error('Kartet inneholder ugyldige lagrede data. Originalkartet er ikke endret.'); }
}

function numericValue(value: unknown): unknown {
  return typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
}

function recordValue(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function storedPoint(value: unknown, fallback: Point): unknown {
  const point = readJsonField<unknown>(value, fallback);
  return recordValue(point) ? { x: numericValue(point.x), y: numericValue(point.y) } : point;
}

export function documentFromApi(data: Record<string, unknown>): MapDocument {
  // These are the historic database defaults, not the new-map design presets.
  // Opening an older map must preserve its scale, colours and visibility.
  const defaults = createMapDocument();
  const dimensions = readJsonField<unknown>(data.imageDimensions, null);
  const globalPan = storedPoint(data.panOffset, defaults.panOffset);
  const globalZoom = numericValue(data.imageZoom ?? 1);
  const slices = readJsonField<unknown>(data.sliceImageSettings, {});
  const sliceSettings = recordValue(slices) ? Object.fromEntries(Object.entries(slices).map(([index, value]) => {
    if (!recordValue(value)) return [index, value];
    return [index, {
      ...value,
      zoom: numericValue(value.zoom ?? globalZoom),
      panOffset: value.panOffset == null ? globalPan : storedPoint(value.panOffset, defaults.panOffset),
      ...(value.rotation !== undefined && { rotation: numericValue(value.rotation) }),
    }];
  })) : slices;
  const parsed = gridMapSchema.safeParse({
    ...data,
    name: data.name ?? defaults.name,
    imageFile: readJsonField(data.imageFile, undefined),
    imageDimensions: recordValue(dimensions) ? {
      width: numericValue(dimensions.width ?? dimensions.naturalWidth),
      height: numericValue(dimensions.height ?? dimensions.naturalHeight),
    } : dimensions,
    cellSize: numericValue(data.cellSize ?? 50),
    unit: data.unit ?? 'px',
    dpi: numericValue(data.dpi ?? 96),
    gridOffset: storedPoint(data.gridOffset, defaults.gridOffset),
    gridColor: data.gridColor ?? '#000000',
    labelColor: data.labelColor ?? '#000000',
    backgroundColor: data.backgroundColor ?? '#ffffff',
    gridThickness: numericValue(data.gridThickness ?? 1),
    splitCols: numericValue(data.splitCols ?? 1),
    splitRows: numericValue(data.splitRows ?? 1),
    sliceNames: readJsonField(data.sliceNames, []),
    showCenterCoords: data.showCenterCoords ?? false,
    showScaleBar: data.showScaleBar ?? true,
    imageZoom: globalZoom,
    // Keep valid signed/360-degree values as saved; renderers normalize angles.
    imageRotation: numericValue(data.imageRotation ?? 0),
    transformVersion: numericValue(data.transformVersion ?? 1),
    panOffset: globalPan,
    sliceImageSettings: sliceSettings,
    showReferencePoints: data.showReferencePoints ?? false,
    referenceColors: readJsonField(data.referenceColors, defaults.referenceColors),
    compassLetters: readJsonField(data.compassLetters, defaults.compassLetters),
    northOffset: numericValue(data.northOffset ?? 0),
    mapSource: readJsonField(data.mapSource, null),
  });
  if (!parsed.success) {
    const fields = [...new Set(parsed.error.issues.map(issue => issue.path.join('.')))].slice(0, 3).join(', ');
    throw new Error(`Kartet har ugyldige lagrede innstillinger (${fields}). Originalkartet er ikke endret.`);
  }
  const saved = parsed.data;
  const names = saved.sliceNames ?? [];
  const document: MapDocument & { imageDimensions: Dimensions } = {
    name: saved.name,
    imageSrc: saved.imageSrc,
    imageDimensions: saved.imageDimensions,
    ...(saved.imageFile && { imageFile: saved.imageFile }),
    cellSize: saved.cellSize ?? 50,
    unit: saved.unit ?? 'px',
    dpi: saved.dpi ?? 96,
    gridOffset: saved.gridOffset,
    gridColor: saved.gridColor,
    labelColor: saved.labelColor,
    backgroundColor: saved.backgroundColor ?? '#ffffff',
    gridThickness: saved.gridThickness ?? 1,
    splitCols: saved.splitCols,
    splitRows: saved.splitRows,
    sliceNames: Array.from({ length: saved.splitCols * saved.splitRows }, (_, index) =>
      (Array.isArray(names) ? names[index] : names[String(index)]) ?? `Del ${index + 1}`),
    showCenterCoords: saved.showCenterCoords ?? false,
    showScaleBar: saved.showScaleBar ?? true,
    imageZoom: saved.imageZoom,
    imageRotation: saved.imageRotation ?? 0,
    transformVersion: saved.transformVersion ?? 1,
    panOffset: saved.panOffset,
    sliceImageSettings: saved.sliceImageSettings ?? {},
    showReferencePoints: saved.showReferencePoints,
    referenceColors: saved.referenceColors,
    compassLetters: saved.compassLetters ?? defaults.compassLetters,
    northOffset: saved.northOffset ?? 0,
    mapSource: saved.mapSource ?? null,
  };
  return upgradeMapTransform(document);
}

export function getEffectiveSettings(map: MapDocument, index: number | null): SliceSettings {
  const slice = index === null ? undefined : map.sliceImageSettings[index];
  return {
    zoom: slice?.zoom ?? map.imageZoom,
    panOffset: slice?.panOffset ?? map.panOffset,
    rotation: slice?.rotation ?? map.imageRotation,
  };
}

/**
 * Compose a change to the complete map with every customized sheet transform.
 * Sheet differences stay relative to the global transform, including overrides
 * created when upgrading older saved maps. No input objects are mutated.
 */
export function updateGlobalTransform(
  map: MapDocument,
  changes: { zoom?: number; panOffset?: Point; rotation?: number },
): MapDocument {
  if ((changes.zoom !== undefined && !Number.isFinite(changes.zoom)) ||
      (changes.rotation !== undefined && !Number.isFinite(changes.rotation)) ||
      (changes.panOffset !== undefined && ![changes.panOffset.x, changes.panOffset.y].every(Number.isFinite))) {
    return map;
  }

  const overrides = Object.entries(map.sliceImageSettings);
  // Clamp the GLOBAL request once. Every sheet then receives the same scale
  // factor, so customized crops cannot drift when a child reaches its limit.
  let minZoom = 0.1;
  let maxZoom = 10;
  for (const [, settings] of overrides) {
    minZoom = Math.max(minZoom, map.imageZoom * (0.1 / settings.zoom));
    maxZoom = Math.min(maxZoom, map.imageZoom * (10 / settings.zoom));
  }
  // The already-valid current value must remain inside its computed interval
  // even when decimal division rounds an endpoint one ulp inwards.
  minZoom = Math.min(map.imageZoom, minZoom);
  maxZoom = Math.max(map.imageZoom, maxZoom);
  const zoom = changes.zoom === undefined || changes.zoom === map.imageZoom
    ? map.imageZoom : Math.max(minZoom, Math.min(maxZoom, changes.zoom));
  const pan = changes.panOffset ?? map.panOffset;
  const requestedRotation = changes.rotation === undefined ? map.imageRotation : normalizeRotation(changes.rotation);
  const rotationChanged = normalizeRotation(requestedRotation) !== normalizeRotation(map.imageRotation);
  const rotation = rotationChanged ? requestedRotation : map.imageRotation;
  if (zoom === map.imageZoom && pan.x === map.panOffset.x && pan.y === map.panOffset.y && !rotationChanged) return map;

  const factor = zoom / map.imageZoom;
  const delta = rotationChanged ? rotation - map.imageRotation : 0;
  const radians = delta * Math.PI / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const sliceImageSettings: Record<number, SliceSettings> = {};
  for (const [index, settings] of overrides) {
    const x = settings.panOffset.x - map.panOffset.x;
    const y = settings.panOffset.y - map.panOffset.y;
    const next = {
      ...settings,
      // This only absorbs floating-point error at an already global bound.
      zoom: Math.max(0.1, Math.min(10, settings.zoom * factor)),
      panOffset: {
        x: pan.x + factor * (cos * x - sin * y),
        y: pan.y + factor * (sin * x + cos * y),
      },
      ...(settings.rotation !== undefined && rotationChanged && { rotation: normalizeRotation(settings.rotation + delta) }),
    };
    // Refuse an unrepresentable composition rather than introducing Infinity.
    if (![next.panOffset.x, next.panOffset.y].every(Number.isFinite)) return map;
    sliceImageSettings[Number(index)] = next;
  }
  return {
    ...map,
    imageZoom: zoom,
    imageRotation: rotation,
    panOffset: { x: pan.x, y: pan.y },
    sliceImageSettings,
  };
}
