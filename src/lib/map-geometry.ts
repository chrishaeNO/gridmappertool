/** Geometry shared by the editor, shared maps and raster exports. All distances are image pixels. */
export type Point = { x: number; y: number };
export type Dimensions = { width: number; height: number };
export type SliceRect = Point & Dimensions;
export type ImageTransform = { a: number; b: number; c: number; d: number; e: number; f: number };
export type GridAxisCell = { index: number; start: number; end: number; center: number };
export type ReferenceSide = 'top' | 'right' | 'bottom' | 'left';
export type CompassDirection = 'north' | 'east' | 'south' | 'west';

export function normalizeRotation(rotation: number): number {
  if (!Number.isFinite(rotation)) return 0;
  return ((rotation % 360) + 360) % 360;
}

export function rotationDelta(start: number, end: number): number {
  return ((end - start + 540) % 360) - 180;
}

export function getCellSizePx(cellSize: number, unit: 'px' | 'mm', dpi: number): number {
  const value = unit === 'mm' ? cellSize * dpi / 25.4 : cellSize;
  return Number.isFinite(value) && value > 0 ? value : 50;
}

function validateSlice(dimensions: Dimensions, splitCols: number, splitRows: number, index = 0): void {
  if (!Number.isFinite(dimensions.width) || !Number.isFinite(dimensions.height) || dimensions.width <= 0 || dimensions.height <= 0 ||
      !Number.isSafeInteger(splitCols) || !Number.isSafeInteger(splitRows) || splitCols < 1 || splitRows < 1 ||
      !Number.isSafeInteger(index) || index < 0 || index >= splitCols * splitRows) {
    throw new RangeError('Invalid map dimensions or sheet index');
  }
}

/** Snap only floating-point noise near a grid boundary, never an actual partial pixel cell. */
function gridCoordinate(value: number, cellSize: number, offset: number): number {
  const coordinate = (value - offset) / cellSize;
  if (!Number.isFinite(coordinate)) return coordinate;
  const nearest = Math.round(coordinate);
  const tolerance = Math.min(0.25, 1e-7 / cellSize, Number.EPSILON * 16 * Math.max(Number.MIN_VALUE, Math.abs(coordinate), Math.abs(value / cellSize), Math.abs(offset / cellSize)));
  return Math.abs(coordinate - nearest) <= tolerance ? nearest : coordinate;
}

function axisGridLimits(length: number, cellSize: number, offset: number) {
  if (![length, cellSize, offset].every(Number.isFinite) || length <= 0 || cellSize <= 0) {
    throw new RangeError('Kartet har ugyldige mål eller ugyldig rutestørrelse.');
  }
  // Only numbered cells whose complete square lies inside the source image are kept.
  const firstBoundary = Math.max(0, Math.ceil(gridCoordinate(0, cellSize, offset)));
  const lastBoundary = Math.floor(gridCoordinate(length, cellSize, offset));
  const parts = lastBoundary - firstBoundary;
  if (![firstBoundary, lastBoundary, parts].every(Number.isSafeInteger)) {
    throw new RangeError('Rutenettet er for tett. Øk rutestørrelsen før du deler kartet.');
  }
  if (parts < 1) {
    throw new RangeError('Rutene er større enn kartet. Velg mindre gridruter for å få hele kvadratiske ruter.');
  }
  return { firstBoundary, lastBoundary, parts };
}

/** Maximum partitions that keep each numbered grid cell on exactly one sheet. */
export function getGridSplitLimits(dimensions: Dimensions, cellSizePx: number, gridOffset: Point = { x: 0, y: 0 }): { cols: number; rows: number } {
  return { cols: axisGridLimits(dimensions.width, cellSizePx, gridOffset.x).parts, rows: axisGridLimits(dimensions.height, cellSizePx, gridOffset.y).parts };
}

function partitionAxis(length: number, count: number, cellSize: number, offset: number): number[] {
  const { firstBoundary, lastBoundary, parts } = axisGridLimits(length, cellSize, offset);
  if (count > parts) throw new RangeError('Det er flere kartdeler enn hele ruter. Velg færre kartdeler eller et tettere rutenett.');
  const startPosition = offset + firstBoundary * cellSize;
  const endPosition = offset + lastBoundary * cellSize;
  const boundaries = [startPosition];
  let previous = firstBoundary;
  for (let part = 1; part < count; part++) {
    // Keep historic interior cuts stable when only the outer strips are cropped away.
    const ideal = Math.round(gridCoordinate(length * part / count, cellSize, offset));
    const index = Math.max(previous + 1, Math.min(lastBoundary - (count - part), ideal));
    const position = offset + index * cellSize;
    if (!Number.isFinite(position) || position <= boundaries[boundaries.length - 1] || position >= endPosition) {
      throw new RangeError('Rutenettet er for tett til å dele kartet nøyaktig. Øk rutestørrelsen.');
    }
    boundaries.push(position);
    previous = index;
  }
  boundaries.push(endPosition);
  return boundaries;
}

/** Interior and exterior cuts follow grid lines; incomplete edge strips are cropped away. */
export function getGridPartitions(dimensions: Dimensions, splitCols: number, splitRows: number, cellSizePx: number, gridOffset: Point = { x: 0, y: 0 }): { columns: number[]; rows: number[] } {
  validateSlice(dimensions, splitCols, splitRows);
  return {
    columns: partitionAxis(dimensions.width, splitCols, cellSizePx, gridOffset.x),
    rows: partitionAxis(dimensions.height, splitRows, cellSizePx, gridOffset.y),
  };
}

export function getSliceRect(dimensions: Dimensions, splitCols: number, splitRows: number, index: number, cellSizePx?: number, gridOffset: Point = { x: 0, y: 0 }): SliceRect {
  validateSlice(dimensions, splitCols, splitRows, index);
  if (cellSizePx !== undefined) {
    const { columns, rows } = getGridPartitions(dimensions, splitCols, splitRows, cellSizePx, gridOffset);
    const column = index % splitCols;
    const row = Math.floor(index / splitCols);
    return { x: columns[column], y: rows[row], width: columns[column + 1] - columns[column], height: rows[row + 1] - rows[row] };
  }
  // Frozen legacy geometry, used only to interpret the original saved transform semantics.
  const width = dimensions.width / splitCols;
  const height = dimensions.height / splitRows;
  return { x: (index % splitCols) * width, y: Math.floor(index / splitCols) * height, width, height };
}

/**
 * Rotate/zoom the COMPLETE image about its centre, then translate, then clip a sheet.
 * Sheet overrides are absolute image transforms, using the same centre as the overall map.
 * Canvas: ctx.transform(a,b,c,d,e,f); ctx.drawImage(image,0,0,width,height).
 */
export function getImageTransform(dimensions: Dimensions, zoom: number, pan: Point, rotation: number, slice?: Point): ImageTransform {
  const radians = normalizeRotation(rotation) * Math.PI / 180;
  const safeZoom = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  const a = Math.cos(radians) * safeZoom;
  const b = Math.sin(radians) * safeZoom;
  const c = -b;
  const d = a;
  const cx = dimensions.width / 2;
  const cy = dimensions.height / 2;
  return {
    a, b, c, d,
    e: cx + pan.x - a * cx - c * cy - (slice?.x ?? 0),
    f: cy + pan.y - b * cx - d * cy - (slice?.y ?? 0),
  };
}

export function transformPoint(point: Point, matrix: ImageTransform): Point {
  return { x: matrix.a * point.x + matrix.c * point.y + matrix.e, y: matrix.b * point.x + matrix.d * point.y + matrix.f };
}

export function getGridAxis(start: number, length: number, cellSize: number, offset: number): { cells: GridAxisCell[]; lines: number[] } {
  if (![start, length, cellSize, offset].every(Number.isFinite) || length <= 0 || cellSize <= 0) return { cells: [], lines: [] };
  const first = Math.max(0, Math.ceil(gridCoordinate(start, cellSize, offset)));
  const endBoundary = Math.floor(gridCoordinate(start + length, cellSize, offset));
  const last = endBoundary - 1;
  // Finite inputs can overflow or exceed integer precision during division.
  // An index outside the safe range may never advance when incremented.
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || last < first) return { cells: [], lines: [] };
  const cells: GridAxisCell[] = [];
  const lines: number[] = [];
  const tolerance = Math.min(1e-7, Number.EPSILON * 16 * Math.max(Number.MIN_VALUE, Math.abs(start), Math.abs(start + length), Math.abs(offset)));
  const localPosition = (position: number) => Math.abs(position) <= tolerance ? 0 : Math.abs(position - length) <= tolerance ? length : position;
  // Keep pathological inputs from allocating millions of DOM nodes. Grid lines still use an SVG pattern.
  const stride = Math.max(1, Math.ceil((last - first + 1) / 5000));
  for (let index = first; index <= last; index += stride) {
    const cellStart = localPosition(offset + index * cellSize - start);
    const cellEnd = localPosition(offset + (index + 1) * cellSize - start);
    if (cellEnd > cellStart && cellStart >= -tolerance && cellEnd <= length + tolerance) cells.push({ index, start: cellStart, end: cellEnd, center: (cellStart + cellEnd) / 2 });
  }
  const lineStride = Math.max(1, Math.ceil((endBoundary - first + 1) / 5001));
  for (let index = first; index <= endBoundary; index += lineStride) lines.push(localPosition(offset + index * cellSize - start));
  return { cells, lines };
}

/** Grid references belong to the sheet coordinate system, never to the movable background image. */
export function getCellAtPoint(point: Point, cellSize: number, gridOffset: Point): { colIndex: number; rowIndex: number } | null {
  if (![point.x, point.y, cellSize, gridOffset.x, gridOffset.y].every(Number.isFinite) || cellSize <= 0) return null;
  const colIndex = Math.floor(gridCoordinate(point.x, cellSize, gridOffset.x));
  const rowIndex = Math.floor(gridCoordinate(point.y, cellSize, gridOffset.y));
  return !Number.isSafeInteger(colIndex) || !Number.isSafeInteger(rowIndex) || colIndex < 0 || rowIndex < 0 ? null : { colIndex, rowIndex };
}

/** Keep center text inside the available cell render box. */
export function canFitCellLabel(label: string, width: number, height: number, fontSize: number): boolean {
  if (!label || ![width, height, fontSize].every(Number.isFinite) || fontSize <= 0) return false;
  // Conservative Arial-bold glyph widths plus padding for the text outline/grid stroke.
  // Use the same estimate in SVG and Canvas so labels are identical.
  const glyphWidth = [...label].reduce((total, character) => total + (/[MW]/.test(character) ? 1 : /[A-Z]/.test(character) ? 0.8 : 0.6), 0);
  return width >= glyphWidth * fontSize + 4 && height >= fontSize + 4;
}

export function getColumnIndex(label: string): number {
  if (!/^[A-Z]+$/i.test(label)) return -1;
  return [...label.toUpperCase()].reduce((index, letter) => index * 26 + letter.charCodeAt(0) - 64, 0) - 1;
}

export function getMapLayout(dimensions: Dimensions, splitCols: number, splitRows: number, cellSizePx: number, focused = false, gridOffset: Point = { x: 0, y: 0 }, sliceIndex = 0) {
  validateSlice(dimensions, splitCols, splitRows, sliceIndex);
  const { columns: columnBoundaries, rows: rowBoundaries } = getGridPartitions(dimensions, splitCols, splitRows, cellSizePx, gridOffset);
  const labelSize = Math.max(25, Math.min(40, cellSizePx * 0.4));
  const headerHeight = splitCols * splitRows > 1 ? 34 : 0;
  const gap = splitCols * splitRows > 1 ? 36 : 0;
  const column = sliceIndex % splitCols;
  const row = Math.floor(sliceIndex / splitCols);
  const sliceX = columnBoundaries[column];
  const sliceY = rowBoundaries[row];
  const sliceWidth = columnBoundaries[column + 1] - sliceX;
  const sliceHeight = rowBoundaries[row + 1] - sliceY;
  // Reference edges and orientation have their own space, outside every grid cell and axis label.
  // Reserve it even when optional reference edges are hidden, so toggling them never moves the map.
  const framePadding = 12;
  const columnWidths = columnBoundaries.slice(1).map((boundary, index) => Math.max(180, boundary - columnBoundaries[index] + (labelSize + framePadding) * 2));
  const rowHeights = rowBoundaries.slice(1).map((boundary, index) => boundary - rowBoundaries[index] + (labelSize + framePadding) * 2 + 64 + headerHeight);
  const tileWidth = columnWidths[column];
  const mapOffsetX = (tileWidth - sliceWidth) / 2;
  const mapOffsetY = labelSize + framePadding;
  const mapPanelHeight = sliceHeight + (labelSize + framePadding) * 2;
  const northBand = { x: 0, y: mapPanelHeight, width: tileWidth, height: 64 };
  const northArrow = { x: tileWidth - 60, y: northBand.y + 8, size: 48 };
  const referenceBands: (SliceRect & { side: ReferenceSide })[] = [
    { side: 'top', x: 2, y: 2, width: tileWidth - 4, height: 8 },
    { side: 'right', x: tileWidth - 10, y: 12, width: 8, height: mapPanelHeight - 24 },
    { side: 'bottom', x: 2, y: mapPanelHeight - 10, width: tileWidth - 4, height: 8 },
    { side: 'left', x: 2, y: 12, width: 8, height: mapPanelHeight - 24 },
  ];
  const tileHeight = mapPanelHeight + northBand.height + headerHeight;
  return { labelSize, framePadding, gap, headerHeight, sliceX, sliceY, sliceWidth, sliceHeight, tileWidth, tileHeight,
    columnWidths, rowHeights, columnBoundaries, rowBoundaries,
    mapOffsetX, mapOffsetY, mapPanelHeight, northBand, northArrow, referenceBands,
    width: focused ? tileWidth : columnWidths.reduce((total, width) => total + width, 0) + (splitCols - 1) * gap,
    height: focused ? tileHeight : rowHeights.reduce((total, height) => total + height, 0) + (splitRows - 1) * gap };
}

/** Compass information stays in the reserved band; reference-edge colors never rotate with it. */
export function getNorthBandContent(layout: ReturnType<typeof getMapLayout>, northAngle: number, visible: Partial<Record<CompassDirection, boolean>> = {}) {
  const north = normalizeRotation(northAngle);
  const headings: [CompassDirection, string, number][] = [['north', 'N', 0], ['east', 'E', 90], ['south', 'S', 180], ['west', 'W', 270]];
  const directions = headings.filter(([direction]) => visible[direction]).map(([direction, label, offset], index) => ({
    direction,
    text: `${label} ${Math.round(normalizeRotation(north + offset))}°`,
    x: layout.tileWidth - 72 - (index % 2 === 0 ? 48 : 0),
    y: layout.northBand.y + 34 + Math.floor(index / 2) * 14,
  }));
  return {
    caption: { text: `Nord ${Math.round(north)}°`, x: layout.tileWidth - 72, y: layout.northBand.y + (directions.length ? 16 : 32) },
    directions,
  };
}

/** Position a cardinal letter on the actual map boundary after clockwise rotation. */
export function getCompassPosition(angle: number, width: number, height: number, inset = 18): Point {
  const radians = normalizeRotation(angle) * Math.PI / 180;
  const dx = Math.sin(radians);
  const dy = -Math.cos(radians);
  const halfWidth = Math.max(0, width / 2 - inset);
  const halfHeight = Math.max(0, height / 2 - inset);
  const distance = Math.min(Math.abs(dx) > 1e-9 ? halfWidth / Math.abs(dx) : Infinity, Math.abs(dy) > 1e-9 ? halfHeight / Math.abs(dy) : Infinity);
  return { x: width / 2 + dx * distance, y: height / 2 + dy * distance };
}
