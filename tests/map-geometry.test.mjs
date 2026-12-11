import test from 'node:test';
import assert from 'node:assert/strict';
import { canFitCellLabel, getCellAtPoint, getCellSizePx, getColumnIndex, getCompassPosition, getGridAxis, getGridPartitions, getGridSplitLimits, getImageTransform, getMapLayout, getNorthBandContent, getSliceRect, normalizeRotation, rotationDelta, transformPoint } from '../src/lib/map-geometry.ts';

const close = (a, b) => assert.ok(Math.abs(a - b) <= Math.max(1e-8, Math.abs(b) * 1e-12), `${a} differs from ${b}`);

test('uneven large-map divisions cover the whole map without gaps or dropped pixels', () => {
  const dimensions = { width: 10001, height: 7013 };
  let totalArea = 0;
  for (let index = 0; index < 12; index++) {
    const slice = getSliceRect(dimensions, 4, 3, index);
    totalArea += slice.width * slice.height;
    if (index % 4 < 3) close(slice.x + slice.width, getSliceRect(dimensions, 4, 3, index + 1).x);
    if (index < 8) close(slice.y + slice.height, getSliceRect(dimensions, 4, 3, index + 4).y);
  }
  close(totalArea, dimensions.width * dimensions.height);
});

test('rotation and zoom are applied once around the complete map, before sheet clipping', () => {
  const dimensions = { width: 1200, height: 800 };
  for (const rotation of [0, 37, 90, 179, 270, 359]) {
    for (const zoom of [0.5, 1, 2.25]) {
      const pan = { x: 44, y: -27 };
      const global = getImageTransform(dimensions, zoom, pan, rotation);
      const globalPoint = transformPoint({ x: 750, y: 250 }, global);
      for (let index = 0; index < 6; index++) {
        const sheet = getSliceRect(dimensions, 3, 2, index);
        const localPoint = transformPoint({ x: 750, y: 250 }, getImageTransform(dimensions, zoom, pan, rotation, sheet));
        close(localPoint.x + sheet.x, globalPoint.x);
        close(localPoint.y + sheet.y, globalPoint.y);
      }
      const center = transformPoint({ x: 600, y: 400 }, global);
      close(center.x, 644); close(center.y, 373);
    }
  }
});

test('incomplete grid fragments are omitted while full cells retain global references', () => {
  const first = getGridAxis(0, 125, 50, 0);
  const second = getGridAxis(125, 125, 50, 0);
  assert.deepEqual(first.cells.map((cell) => cell.index), [0, 1]);
  assert.deepEqual(second.cells.map((cell) => cell.index), [3, 4]);
  assert.deepEqual(first.cells.at(-1), { index: 1, start: 50, end: 100, center: 75 });
  assert.deepEqual(second.cells[0], { index: 3, start: 25, end: 75, center: 50 });
  assert.deepEqual(first.lines, [0, 50, 100]);
  assert.deepEqual(second.lines, [25, 75, 125]);
});

test('aligned sheets crop incomplete edges and give consecutive full cells to adjacent sheets', () => {
  const dimensions = { width: 1601, height: 1003 };
  for (const offset of [{ x: 0, y: 0 }, { x: 30, y: 20 }, { x: -30, y: -20 }]) {
    const partition = getGridPartitions(dimensions, 3, 2, 100, offset);
    for (const boundary of partition.columns) {
      assert.ok(boundary >= 0 && boundary <= dimensions.width);
      close((boundary - offset.x) / 100, Math.round((boundary - offset.x) / 100));
    }
    for (const boundary of partition.rows) {
      assert.ok(boundary >= 0 && boundary <= dimensions.height);
      close((boundary - offset.y) / 100, Math.round((boundary - offset.y) / 100));
    }
    let area = 0;
    for (let index = 0; index < 6; index++) {
      const sheet = getSliceRect(dimensions, 3, 2, index, 100, offset);
      area += sheet.width * sheet.height;
      close(sheet.width % 100, 0);
      close(sheet.height % 100, 0);
      if (index % 3 < 2) {
        const next = getSliceRect(dimensions, 3, 2, index + 1, 100, offset);
        close(sheet.x + sheet.width, next.x);
        const a = getGridAxis(sheet.x, sheet.width, 100, offset.x).cells;
        const b = getGridAxis(next.x, next.width, 100, offset.x).cells;
        assert.equal(a.at(-1).index + 1, b[0].index);
      }
      if (index < 3) {
        const next = getSliceRect(dimensions, 3, 2, index + 3, 100, offset);
        close(sheet.y + sheet.height, next.y);
        const a = getGridAxis(sheet.y, sheet.height, 100, offset.y).cells;
        const b = getGridAxis(next.y, next.height, 100, offset.y).cells;
        assert.equal(a.at(-1).index + 1, b[0].index);
      }
    }
    const croppedWidth = partition.columns.at(-1) - partition.columns[0];
    const croppedHeight = partition.rows.at(-1) - partition.rows[0];
    close(area, croppedWidth * croppedHeight);
  }
  assert.deepEqual(getGridPartitions(dimensions, 3, 2, 100), { columns: [0, 500, 1100, 1600], rows: [0, 500, 1000] });
  assert.deepEqual(getGridPartitions({ width: 1599, height: 1000 }, 3, 1, 100).columns, [0, 500, 1100, 1500], 'cropping the last strip does not move a historic interior cut');
});

test('variable card layout uses each source rectangle and focused sheet dimensions', () => {
  const dimensions = { width: 1601, height: 1003 };
  const overview = getMapLayout(dimensions, 3, 2, 100);
  assert.deepEqual(overview.columnBoundaries, [0, 500, 1100, 1600]);
  assert.deepEqual(overview.rowBoundaries, [0, 500, 1000]);
  close(overview.width, overview.columnWidths.reduce((sum, width) => sum + width, 0) + 2 * overview.gap);
  close(overview.height, overview.rowHeights.reduce((sum, height) => sum + height, 0) + overview.gap);
  const focused = getMapLayout(dimensions, 3, 2, 100, true, { x: 0, y: 0 }, 5);
  assert.deepEqual({ x: focused.sliceX, y: focused.sliceY, width: focused.sliceWidth, height: focused.sliceHeight }, { x: 1100, y: 500, width: 500, height: 500 });
  assert.equal(focused.width, overview.columnWidths[2]);
  assert.equal(focused.height, overview.rowHeights[1]);
});

test('aligned clipping preserves absolute image and grid placement without changing saved transforms', () => {
  const dimensions = { width: 1601, height: 1003 };
  const pan = { x: 43, y: -22 };
  const global = getImageTransform(dimensions, 1.2, pan, 37);
  const point = { x: 800, y: 600 };
  const globalPoint = transformPoint(point, global);
  for (let index = 0; index < 6; index++) {
    const legacy = getSliceRect(dimensions, 3, 2, index);
    const aligned = getSliceRect(dimensions, 3, 2, index, 100);
    const oldPoint = transformPoint(point, getImageTransform(dimensions, 1.2, pan, 37, legacy));
    const newPoint = transformPoint(point, getImageTransform(dimensions, 1.2, pan, 37, aligned));
    close(newPoint.x + aligned.x, globalPoint.x);
    close(newPoint.y + aligned.y, globalPoint.y);
    close(newPoint.x - oldPoint.x, legacy.x - aligned.x);
    close(newPoint.y - oldPoint.y, legacy.y - aligned.y);
  }
});

test('insufficient full cells reject a split instead of dividing a numbered cell twice', () => {
  const dimensions = { width: 200, height: 100 };
  assert.deepEqual(getGridSplitLimits(dimensions, 100), { cols: 2, rows: 1 });
  assert.throws(() => getGridPartitions(dimensions, 3, 1, 100), RangeError);
  assert.throws(() => getSliceRect(dimensions, 1, 2, 1, 100), RangeError);
  assert.throws(() => getMapLayout(dimensions, 1, 2, 100), RangeError);
  assert.throws(() => getGridSplitLimits({ width: 160, height: 80 }, 100), RangeError);
  assert.deepEqual(getGridSplitLimits({ width: 1003, height: 1003 }, 100, { x: 100, y: 100 }), { cols: 9, rows: 9 });
  assert.deepEqual(getGridPartitions({ width: 1003, height: 1003 }, 9, 1, 100, { x: 100, y: 100 }).columns.slice(0, 2), [100, 200], 'an incomplete positive-offset prefix is cropped away');
});

test('floating-point boundary noise creates no phantom labels or cropped full cells', () => {
  const cell = getCellSizePx(501 / 9 * 25.4 / 300, 'mm', 300);
  assert.deepEqual(getGridAxis(0, 501, cell, 0).cells.map(cell => cell.index), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(getGridAxis(0.3, 0.2, 0.1, 0).cells.map(cell => cell.index), [3, 4]);
  assert.deepEqual(getCellAtPoint({ x: 0.3, y: 0.3 }, 0.1, { x: 0, y: 0 }), { colIndex: 3, rowIndex: 3 });
  assert.deepEqual(getCellAtPoint({ x: 0.2999999999, y: 0.2999999999 }, 0.1, { x: 0, y: 0 }), { colIndex: 2, rowIndex: 2 });
  const lastFullCell = getGridAxis(0, 1601, 100, 0).cells.at(-1);
  assert.deepEqual(lastFullCell, { index: 15, start: 1500, end: 1600, center: 1550 });
  const distantOrigin = getGridAxis(0, 1601, 100, -1e15).cells;
  assert.equal(distantOrigin.length, 16, 'a large saved grid offset must not turn numerical tolerance into full pixels');
  assert.deepEqual(distantOrigin.at(-1), { index: 10000000000015, start: 1500, end: 1600, center: 1550 });
  assert.equal(getGridSplitLimits({ width: 1601, height: 1003 }, 100, { x: -1e15, y: 0 }).cols, 16);
});

test('center coordinates only render when the label fits the available cell', () => {
  assert.equal(canFitCellLabel('Q21', 50, 3, 12.5), false, 'very low available height has no overflowing center text');
  assert.equal(canFitCellLabel('K11', 16.7, 48.5, 12.5), false, 'narrow available width has no overflowing center text');
  assert.equal(canFitCellLabel('L11', 50, 48.5, 12.5), true, 'readable full cell still has its coordinate');
});

test('grid hit-testing does not depend on background pan, zoom, or rotation', () => {
  assert.deepEqual(getCellAtPoint({ x: 1320, y: 120 }, 50, { x: 0, y: 0 }), { colIndex: 26, rowIndex: 2 });
  assert.equal(getColumnIndex('AA'), 26);
  assert.equal(getColumnIndex('AZ'), 51);
  assert.equal(getColumnIndex('BA'), 52);
  assert.equal(getColumnIndex('A1'), -1);
  assert.equal(getCellAtPoint({ x: 3, y: 3 }, 50, { x: 5, y: 5 }), null);
});

test('focused sheet keeps dimensions and grid references while using one-sheet layout', () => {
  const dimensions = { width: 1200, height: 800 };
  const all = getMapLayout(dimensions, 3, 2, 50);
  const focused = getMapLayout(dimensions, 3, 2, 50, true);
  assert.equal(all.tileWidth, focused.tileWidth);
  assert.equal(all.tileHeight, focused.tileHeight);
  assert.equal(focused.width, focused.tileWidth);
  assert.equal(focused.height, focused.tileHeight);
  const sheet = getSliceRect(dimensions, 3, 2, 4);
  assert.equal(getGridAxis(sheet.x, sheet.width, 50, 0).cells[0].index, 8);
});

test('north band and colored edges never intersect map cells or axis labels, including tiny sheets', () => {
  const intersects = (a, b) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
  assert.throws(() => getMapLayout({ width: 1, height: 1 }, 1, 1, 50), RangeError);
  for (const [dimensions, columns, rows] of [[{ width: 1601, height: 1003 }, 3, 2], [{ width: 50, height: 50 }, 1, 1]]) {
    const layout = getMapLayout(dimensions, columns, rows, 50);
    const axisArea = { x: layout.mapOffsetX - layout.labelSize, y: layout.mapOffsetY - layout.labelSize,
      width: layout.sliceWidth + 2 * layout.labelSize, height: layout.sliceHeight + 2 * layout.labelSize };
    const arrow = { ...layout.northArrow, width: layout.northArrow.size, height: layout.northArrow.size };
    assert.equal(intersects(layout.northBand, axisArea), false);
    assert.equal(intersects(arrow, axisArea), false);
    assert.ok(arrow.x >= 0 && arrow.x + arrow.width <= layout.tileWidth);
    assert.ok(arrow.y >= layout.northBand.y && arrow.y + arrow.height <= layout.northBand.y + layout.northBand.height);
    assert.deepEqual(layout.referenceBands.map(band => band.side), ['top', 'right', 'bottom', 'left']);
    layout.referenceBands.forEach(band => assert.equal(intersects(band, axisArea), false, `${band.side} reference band stays outside coordinate labels`));
    const sheet = getSliceRect(dimensions, columns, rows, 0, 50);
    close(layout.sliceWidth, sheet.width);
    close(layout.sliceHeight, sheet.height);
  }
});

test('optional compass directions rotate in the reserved band without moving reference edges', () => {
  const layout = getMapLayout({ width: 1200, height: 800 }, 3, 2, 50);
  const colors = structuredClone(layout.referenceBands);
  const visible = { north: true, east: true, south: true, west: true };
  for (const angle of [0, 90, 180, 270, 359]) {
    const content = getNorthBandContent(layout, angle, visible);
    assert.equal(content.caption.text, `Nord ${angle}°`);
    assert.deepEqual(content.directions.map(direction => direction.text), ['N', 'E', 'S', 'W'].map((letter, index) => `${letter} ${(angle + index * 90) % 360}°`));
    for (const direction of content.directions) assert.ok(direction.y > layout.northBand.y && direction.y < layout.northBand.y + layout.northBand.height);
    assert.deepEqual(layout.referenceBands, colors);
  }
});

test('north follows clockwise image rotation and source north calibration', () => {
  assert.equal(normalizeRotation(-90), 270);
  assert.equal(normalizeRotation(330 + 60), 30);
  const east = getCompassPosition(90, 1000, 600, 20);
  close(east.x, 980); close(east.y, 300);
  const south = getCompassPosition(180, 1000, 600, 20);
  close(south.x, 500); close(south.y, 580);
});

test('rotation drag preserves starting angle and crosses north without a 360 degree jump', () => {
  assert.equal(rotationDelta(170, -170), 20);
  assert.equal(rotationDelta(-170, 170), -20);
  assert.equal(normalizeRotation(75 + rotationDelta(160, 161)), 76);
});

test('invalid dimensions and non-finite input cannot create unbounded rendering loops', () => {
  assert.throws(() => getSliceRect({ width: 100, height: 100 }, 0, 1, 0), RangeError);
  assert.throws(() => getSliceRect({ width: 100, height: 100 }, 2, 2, 4), RangeError);
  assert.deepEqual(getGridAxis(0, 100, 0, 0), { cells: [], lines: [] });
  assert.deepEqual(getGridAxis(0, Infinity, 10, 0), { cells: [], lines: [] });
  assert.ok(getGridAxis(0, 1e8, 1, 0).cells.length <= 5000);
});


test('extreme finite inputs do not overflow into nonterminating axis or column loops', () => {
  assert.deepEqual(getGridAxis(0, 100, Number.MIN_VALUE, 0), { cells: [], lines: [] });
  assert.deepEqual(getGridAxis(Number.MAX_VALUE, Number.MAX_VALUE, 1, 0), { cells: [], lines: [] });
  assert.equal(getCellAtPoint({ x: 100, y: 100 }, Number.MIN_VALUE, { x: 0, y: 0 }), null);
  assert.equal(getCellAtPoint({ x: Number.MAX_VALUE, y: 100 }, 1, { x: -Number.MAX_VALUE, y: 0 }), null);
  assert.deepEqual(getGridAxis(0, 100, 1, -1e20), { cells: [], lines: [] });
  assert.deepEqual(getGridAxis(0, 100, 1e-20, 0), { cells: [], lines: [] });
  assert.equal(getCellAtPoint({ x: 100, y: 100 }, 1, { x: -1e20, y: 0 }), null);
});
