/** Geographic coordinates for a north-up Web Mercator map image. */
export type MapBounds = { west: number; south: number; east: number; north: number };
export type MapSourceMetadata = {
  provider: 'openstreetmap' | 'mapbox';
  attribution: string;
  locationName?: string;
  bounds: MapBounds;
  northOffset: number;
};
export type MapImportMetadata = MapSourceMetadata & {
  /** Selected user area inside the larger captured image, before any storage optimization. */
  initialFocus?: MapRectangle;
};
export type MapImageSelect = (
  imageData: string,
  dimensions: { naturalWidth: number; naturalHeight: number },
  metadata?: MapImportMetadata,
) => void | Promise<void>;
export type MapPoint = { x: number; y: number };
export type MapLocation = { longitude: number; latitude: number };
export type MapRectangle = MapPoint & { width: number; height: number };
export type LocationResult = MapLocation & { id: string; name: string; detail: string; kind: 'address' | 'place' };

export const TILE_SIZE = 256;
export const MIN_MAP_ZOOM = 5;
export const MAX_MAP_ZOOM = 19;
export const CAPTURE_MARGIN_RATIO = 0.2;
const MAX_LATITUDE = 85.0511287798066;

export function projectLocation({ longitude, latitude }: MapLocation, zoom: number): MapPoint {
  const world = TILE_SIZE * 2 ** zoom;
  const lat = Math.max(-MAX_LATITUDE, Math.min(MAX_LATITUDE, latitude)) * Math.PI / 180;
  return {
    x: ((Math.max(-180, Math.min(180, longitude)) + 180) / 360) * world,
    y: (1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2 * world,
  };
}

export function unprojectPoint({ x, y }: MapPoint, zoom: number): MapLocation {
  const world = TILE_SIZE * 2 ** zoom;
  return {
    longitude: x / world * 360 - 180,
    latitude: Math.atan(Math.sinh(Math.PI * (1 - 2 * y / world))) * 180 / Math.PI,
  };
}

/** The first pointer position stays fixed even when the second crosses it. */
export function selectionRectangle(start: MapPoint, end: MapPoint): MapRectangle {
  return { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), width: Math.abs(end.x - start.x), height: Math.abs(end.y - start.y) };
}

export function rectangleBounds(rect: MapRectangle, viewport: { width: number; height: number }, center: MapLocation, zoom: number): MapBounds {
  const point = projectLocation(center, zoom);
  const topLeft = unprojectPoint({ x: point.x - viewport.width / 2 + rect.x, y: point.y - viewport.height / 2 + rect.y }, zoom);
  const bottomRight = unprojectPoint({ x: point.x - viewport.width / 2 + rect.x + rect.width, y: point.y - viewport.height / 2 + rect.y + rect.height }, zoom);
  return { west: topLeft.longitude, north: topLeft.latitude, east: bottomRight.longitude, south: bottomRight.latitude };
}

/** The imported crop includes adjustment margin on every side of the user's area. */
export function expandedSelectionRectangle(rect: MapRectangle): MapRectangle {
  const marginX = rect.width * CAPTURE_MARGIN_RATIO;
  const marginY = rect.height * CAPTURE_MARGIN_RATIO;
  return { x: rect.x - marginX, y: rect.y - marginY, width: rect.width + marginX * 2, height: rect.height + marginY * 2 };
}

export function viewportRectangleToWorld(rect: MapRectangle, viewport: { width: number; height: number }, center: MapLocation, zoom: number): MapRectangle {
  const point = projectLocation(center, zoom);
  return { x: point.x - viewport.width / 2 + rect.x, y: point.y - viewport.height / 2 + rect.y, width: rect.width, height: rect.height };
}

function canvasPixelSize(value: number): number {
  const nearest = Math.round(value);
  return Math.abs(value - nearest) < 1e-7 ? nearest : Math.max(1, Math.ceil(value));
}

export function clampWorldRectangle(rect: MapRectangle, zoom: number): MapRectangle {
  const world = TILE_SIZE * 2 ** zoom;
  const width = canvasPixelSize(rect.width);
  const height = canvasPixelSize(rect.height);
  const x = Math.max(0, Math.min(Math.max(0, world - width), rect.x));
  const y = Math.max(0, Math.min(Math.max(0, world - height), rect.y));
  return { x, y, width, height };
}

export function worldRectangleBounds(rect: MapRectangle, zoom: number): MapBounds {
  const topLeft = unprojectPoint(rect, zoom);
  const bottomRight = unprojectPoint({ x: rect.x + rect.width, y: rect.y + rect.height }, zoom);
  return { west: topLeft.longitude, north: topLeft.latitude, east: bottomRight.longitude, south: bottomRight.latitude };
}

export function tilesInWorldRectangle(rect: MapRectangle, zoom: number) {
  const count = 2 ** zoom;
  const tiles: { x: number; y: number; left: number; top: number }[] = [];
  const lastTile = (position: number) => Math.min(count - 1, Math.floor((position - 1e-7) / TILE_SIZE));
  for (let y = Math.max(0, Math.floor(rect.y / TILE_SIZE)); y <= lastTile(rect.y + rect.height); y++) {
    for (let x = Math.max(0, Math.floor(rect.x / TILE_SIZE)); x <= lastTile(rect.x + rect.width); x++) {
      tiles.push({ x, y, left: x * TILE_SIZE - rect.x, top: y * TILE_SIZE - rect.y });
    }
  }
  return tiles;
}

export function visibleMapTiles(viewport: { width: number; height: number }, center: MapLocation, zoom: number) {
  const point = projectLocation(center, zoom);
  const left = point.x - viewport.width / 2;
  const top = point.y - viewport.height / 2;
  const count = 2 ** zoom;
  const tiles: { x: number; y: number; left: number; top: number }[] = [];
  // No off-screen prefetch: only images intersecting the currently visible map.
  for (let y = Math.max(0, Math.floor(top / TILE_SIZE)); y <= Math.min(count - 1, Math.floor((top + viewport.height - 1) / TILE_SIZE)); y++) {
    for (let x = Math.max(0, Math.floor(left / TILE_SIZE)); x <= Math.min(count - 1, Math.floor((left + viewport.width - 1) / TILE_SIZE)); x++) {
      tiles.push({ x, y, left: x * TILE_SIZE - left, top: y * TILE_SIZE - top });
    }
  }
  return tiles;
}

type JsonObject = Record<string, unknown>;
const asObject = (value: unknown): JsonObject => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : {};
const asText = (value: unknown) => typeof value === 'string' ? value : '';
const asArray = (value: unknown): unknown[] => Array.isArray(value) ? value : [];

function coordinates(value: unknown): MapLocation | null {
  const point = asObject(value);
  const latitude = point.lat ?? point.nord;
  const longitude = point.lon ?? point['øst'] ?? point['\\u00f8st'];
  return typeof latitude === 'number' && Number.isFinite(latitude) && Math.abs(latitude) <= 85.05113 &&
    typeof longitude === 'number' && Number.isFinite(longitude) && Math.abs(longitude) <= 180
    ? { latitude, longitude } : null;
}

/** Normalize only fields needed by the picker; external results are never HTML. */
export function parseAddressResults(value: unknown): LocationResult[] {
  return asArray(asObject(value).adresser).flatMap((item, index) => {
    const address = asObject(item);
    const location = coordinates(address.representasjonspunkt);
    const name = asText(address.adressetekst);
    if (!location || !name) return [];
    return [{ ...location, id: `address-${index}-${location.latitude}-${location.longitude}`, name, detail: [asText(address.postnummer), asText(address.poststed) || asText(address.kommunenavn)].filter(Boolean).join(' '), kind: 'address' as const }];
  });
}

export function parsePlaceResults(value: unknown): LocationResult[] {
  return asArray(asObject(value).navn).flatMap((item, index) => {
    const place = asObject(item);
    const location = coordinates(place.representasjonspunkt);
    const name = asText(place['skrivemåte'] ?? place['skrivem\\u00e5te']);
    if (!location || !name || place.stedstatus === 'relikt') return [];
    const municipalities = asArray(place.kommuner).map(item => asText(asObject(item).kommunenavn)).filter(Boolean);
    return [{ ...location, id: `place-${asText(place.stedsnummer) || index}-${location.latitude}-${location.longitude}`, name, detail: [asText(place.navneobjekttype), ...municipalities].filter(Boolean).join(' · '), kind: 'place' as const }];
  });
}
