const assert = require('node:assert/strict');

function columnLabel(index) {
  let result = '';
  for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) result = String.fromCharCode(65 + (value - 1) % 26) + result;
  return result;
}
const close = (a, b, message) => assert.ok(Math.abs(a - b) < 0.02, `${message}: ${a} != ${b}`);
const range = (start, end) => Array.from({ length: end - start + 1 }, (_, index) => start + index);

// Next's webpack dev server can answer an asset while the compiler is still writing it.
// Fetch the shell assets with retries so the browser never executes a truncated chunk.
async function warmNextDevAssets(base, timeoutMs = 120000) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(base, { headers: { 'Accept-Encoding': 'identity' }, cache: 'no-store' });
      if (!response.ok) throw new Error(`Dev server answered ${response.status}`);
      const html = await response.text();
      const assets = new Set();
      for (const match of html.matchAll(/(?:src|href)="([^"]*\/_next\/[^"]+\.(?:js|css)[^"]*)"/g)) assets.add(match[1].replaceAll('&amp;', '&'));
      if (!assets.size) throw new Error('Dev server HTML has no webpack assets');
      for (const asset of assets) {
        const assetResponse = await fetch(new URL(asset, base), { headers: { 'Accept-Encoding': 'identity' }, cache: 'no-store' });
        if (!assetResponse.ok) throw new Error(`${asset} answered ${assetResponse.status}`);
        const bytes = await assetResponse.arrayBuffer();
        const expected = Number(assetResponse.headers.get('content-length'));
        if (Number.isFinite(expected) && expected > 0 && bytes.byteLength !== expected) throw new Error(`${asset} was truncated: ${bytes.byteLength}/${expected}`);
      }
      return;
    } catch (error) {
      lastError = error;
      await new Promise(resolve => setTimeout(resolve, 500));
    }
  }
  throw lastError || new Error('Timed out while warming webpack assets');
}

async function readGridSheets(page) {
  return page.locator('[data-sheet-index]').evaluateAll(elements => elements.map(element => {
    const index = Number(element.getAttribute('data-sheet-index'));
    const map = element.querySelector(`[data-testid="sheet-map-${index}"]`);
    const panel = element.querySelector(':scope > svg');
    const matrix = map.getScreenCTM();
    const origin = new DOMPoint(0, 0).matrixTransform(matrix);
    const corner = new DOMPoint(map.viewBox.baseVal.width, map.viewBox.baseVal.height).matrixTransform(matrix);
    const labels = [...element.querySelectorAll('[data-grid-axis]')].map(label => {
      const bounds = label.getBoundingClientRect();
      return { axis: label.getAttribute('data-grid-axis'), side: label.getAttribute('data-grid-side'), index: Number(label.getAttribute('data-grid-index')),
        text: label.textContent, bounds: { left: bounds.left, right: bounds.right, top: bounds.top, bottom: bounds.bottom } };
    });
    return {
      index, x: Number(map.dataset.mapX), y: Number(map.dataset.mapY), width: Number(map.dataset.mapWidth), height: Number(map.dataset.mapHeight),
      viewBox: { width: map.viewBox.baseVal.width, height: map.viewBox.baseVal.height },
      mapInset: { x: Number(map.getAttribute('x')), y: Number(map.getAttribute('y')) },
      panel: { width: Number(panel.getAttribute('width')), height: Number(panel.getAttribute('height')) },
      screen: { x: origin.x, y: origin.y, width: corner.x - origin.x, height: corner.y - origin.y },
      labels, rows: labels.filter(label => label.side === 'left').map(label => label.index), columns: labels.filter(label => label.side === 'top').map(label => label.index),
    };
  }));
}

function assertAxisLabelsDoNotOverlap(sheets) {
  for (const sheet of sheets) for (const side of ['left', 'right', 'top', 'bottom']) {
    const labels = sheet.labels.filter(label => label.side === side).sort((a, b) => a.index - b.index);
    for (let index = 1; index < labels.length; index++) {
      const a = labels[index - 1]; const b = labels[index];
      const overlapX = Math.min(a.bounds.right, b.bounds.right) - Math.max(a.bounds.left, b.bounds.left);
      const overlapY = Math.min(a.bounds.bottom, b.bounds.bottom) - Math.max(a.bounds.top, b.bounds.top);
      assert.ok(overlapX <= 0.25 || overlapY <= 0.25,
        `sheet ${sheet.index}, ${side}: axis labels ${a.text} and ${b.text} intersect (${overlapX.toFixed(2)}×${overlapY.toFixed(2)} px)`);
    }
  }
}

function assertSheetNumbering(sheets, map, { complete = true } = {}) {
  const cell = map.unit === 'mm' ? map.cellSize * map.dpi / 25.4 : map.cellSize;
  const offset = map.gridOffset || { x: 0, y: 0 };
  const first = (start, shift) => Math.max(0, Math.ceil((start - shift) / cell - 1e-9));
  const last = (end, shift) => Math.floor((end - shift) / cell + 1e-9) - 1;
  for (const sheet of sheets) {
    close(sheet.width, sheet.viewBox.width, 'metadata width agrees with the actual clip');
    close(sheet.height, sheet.viewBox.height, 'metadata height agrees with the actual clip');
    assert.ok(sheet.width > 0 && sheet.height > 0);
    sheet.rowIds = range(first(sheet.y, offset.y), last(sheet.y + sheet.height, offset.y));
    sheet.columnIds = range(first(sheet.x, offset.x), last(sheet.x + sheet.width, offset.x));
    for (const [shown, all] of [[sheet.rows, sheet.rowIds], [sheet.columns, sheet.columnIds]]) {
      assert.deepEqual(shown, all, `sheet ${sheet.index}: visible axes contain only complete consecutive cells`);
    }
    close(sheet.width / cell, Math.round(sheet.width / cell), 'sheet width is an exact number of full cells');
    close(sheet.height / cell, Math.round(sheet.height / cell), 'sheet height is an exact number of full cells');
    assert.deepEqual(sheet.rows, sheet.labels.filter(label => label.side === 'right').map(label => label.index));
    assert.deepEqual(sheet.columns, sheet.labels.filter(label => label.side === 'bottom').map(label => label.index));
    for (const label of sheet.labels) assert.equal(label.text, label.axis === 'row' ? String(label.index + 1) : columnLabel(label.index));
  }
  assertAxisLabelsDoNotOverlap(sheets);
  if (!complete) return;
  assert.equal(sheets.length, map.splitCols * map.splitRows);
  const byIndex = new Map(sheets.map(sheet => [sheet.index, sheet]));
  for (const sheet of sheets) {
    const column = sheet.index % map.splitCols;
    const row = Math.floor(sheet.index / map.splitCols);
    if (column === 0) {
      assert.ok(sheet.x >= 0 && sheet.x < cell + 0.02, 'left edge starts at the first complete grid cell');
      close((sheet.x - offset.x) / cell, Math.round((sheet.x - offset.x) / cell), 'left edge follows a grid line');
    }
    if (row === 0) {
      assert.ok(sheet.y >= 0 && sheet.y < cell + 0.02, 'top edge starts at the first complete grid cell');
      close((sheet.y - offset.y) / cell, Math.round((sheet.y - offset.y) / cell), 'top edge follows a grid line');
    }
    if (column === map.splitCols - 1) {
      assert.ok(sheet.x + sheet.width <= map.imageDimensions.width + 0.02, 'right incomplete source strip is cropped away');
      assert.ok(map.imageDimensions.width - (sheet.x + sheet.width) < cell + 0.02, 'right crop is smaller than one cell');
      close((sheet.x + sheet.width - offset.x) / cell, Math.round((sheet.x + sheet.width - offset.x) / cell), 'right edge follows a grid line');
    }
    if (row === map.splitRows - 1) {
      assert.ok(sheet.y + sheet.height <= map.imageDimensions.height + 0.02, 'bottom incomplete source strip is cropped away');
      assert.ok(map.imageDimensions.height - (sheet.y + sheet.height) < cell + 0.02, 'bottom crop is smaller than one cell');
      close((sheet.y + sheet.height - offset.y) / cell, Math.round((sheet.y + sheet.height - offset.y) / cell), 'bottom edge follows a grid line');
    }
    const right = column < map.splitCols - 1 ? byIndex.get(sheet.index + 1) : null;
    const below = row < map.splitRows - 1 ? byIndex.get(sheet.index + map.splitCols) : null;
    if (right) {
      close(sheet.x + sheet.width, right.x, 'horizontal seam has no gap or overlap');
      close(sheet.y, right.y, 'neighboring columns share row origin'); close(sheet.height, right.height, 'neighboring columns share row height');
      assert.equal(sheet.columnIds.at(-1) + 1, right.columnIds[0], 'column IDs continue across the seam without repetition');
      assert.equal(sheet.columns.at(-1) + 1, right.columns[0], 'visible column labels continue across the seam without repetition');
      assert.deepEqual(sheet.rows, right.rows, 'side-by-side sheets keep the same global row IDs');
    }
    if (below) {
      close(sheet.y + sheet.height, below.y, 'vertical seam has no gap or overlap');
      close(sheet.x, below.x, 'neighboring rows share column origin'); close(sheet.width, below.width, 'neighboring rows share column width');
      assert.equal(sheet.rowIds.at(-1) + 1, below.rowIds[0], 'row IDs continue downward without repetition');
      assert.equal(sheet.rows.at(-1) + 1, below.rows[0], 'visible row labels continue downward without repetition');
      assert.deepEqual(sheet.columns, below.columns, 'stacked sheets keep the same global column IDs');
    }
  }
  const croppedWidth = Math.max(...sheets.map(sheet => sheet.x + sheet.width)) - Math.min(...sheets.map(sheet => sheet.x));
  const croppedHeight = Math.max(...sheets.map(sheet => sheet.y + sheet.height)) - Math.min(...sheets.map(sheet => sheet.y));
  close(sheets.reduce((sum, sheet) => sum + sheet.width * sheet.height, 0), croppedWidth * croppedHeight, 'every complete-cell source pixel belongs to exactly one sheet');
}

function gridRanges(sheets) {
  return sheets.map(sheet => ({ index: sheet.index, x: sheet.x, y: sheet.y, width: sheet.width, height: sheet.height,
    rowStart: (sheet.rowIds || sheet.rows)[0] + 1, rowEnd: (sheet.rowIds || sheet.rows).at(-1) + 1,
    columnStart: columnLabel((sheet.columnIds || sheet.columns)[0]), columnEnd: columnLabel((sheet.columnIds || sheet.columns).at(-1)),
    rows: `${(sheet.rowIds || sheet.rows)[0] + 1}–${(sheet.rowIds || sheet.rows).at(-1) + 1}`,
    columns: `${columnLabel((sheet.columnIds || sheet.columns)[0])}–${columnLabel((sheet.columnIds || sheet.columns).at(-1))}`,
    visibleRows: sheet.rows.map(index => index + 1), visibleColumns: sheet.columns.map(columnLabel) }));
}

async function beginCanvasTextRecording(page) {
  await page.evaluate(() => {
    if (!window.__gridCanvasRecorder) {
      const original = CanvasRenderingContext2D.prototype.fillText;
      const state = { enabled: false, calls: [], canvases: new WeakMap(), nextId: 0 };
      window.__gridCanvasRecorder = state;
      CanvasRenderingContext2D.prototype.fillText = function (...args) {
        if (state.enabled) {
          if (!state.canvases.has(this.canvas)) state.canvases.set(this.canvas, state.nextId++);
          const transform = this.getTransform();
          const point = new DOMPoint(Number(args[1]), Number(args[2])).matrixTransform(transform);
          state.calls.push({ canvas: state.canvases.get(this.canvas), text: String(args[0]), x: point.x, y: point.y, width: this.canvas.width, height: this.canvas.height });
        }
        return original.apply(this, args);
      };
    }
    Object.assign(window.__gridCanvasRecorder, { enabled: true, calls: [], canvases: new WeakMap(), nextId: 0 });
  });
}
async function endCanvasTextRecording(page) {
  return page.evaluate(() => { window.__gridCanvasRecorder.enabled = false; return window.__gridCanvasRecorder.calls; });
}
function groupCanvasText(calls) {
  const groups = new Map();
  for (const call of calls) { if (!groups.has(call.canvas)) groups.set(call.canvas, []); groups.get(call.canvas).push(call); }
  return [...groups.values()];
}
function assertExportAxes(calls, sheet) {
  assert.ok(calls?.length, 'actual export canvas text calls were recorded');
  const scale = calls[0].width / sheet.panel.width;
  const map = { left: sheet.mapInset.x * scale, right: (sheet.mapInset.x + sheet.width) * scale,
    top: (48 + sheet.mapInset.y) * scale, bottom: (48 + sheet.mapInset.y + sheet.height) * scale };
  const panelBottom = (48 + sheet.panel.height) * scale;
  const rows = calls.filter(call => /^\d+$/.test(call.text) && call.x < map.left && call.y > map.top && call.y < map.bottom).map(call => Number(call.text) - 1);
  const columns = calls.filter(call => /^[A-Z]+$/.test(call.text) && call.x > map.left && call.x < map.right && call.y > 48 * scale && call.y < map.top).map(call => call.text);
  assert.deepEqual(rows, sheet.rows, `PNG sheet ${sheet.index} prints the same global row IDs as the editor`);
  assert.deepEqual(columns, sheet.columns.map(columnLabel), `PNG sheet ${sheet.index} prints the same global column IDs as the editor`);
  const rightRows = calls.filter(call => /^\d+$/.test(call.text) && call.x > map.right && call.y > map.top && call.y < map.bottom).map(call => Number(call.text) - 1);
  const bottomColumns = calls.filter(call => /^[A-Z]+$/.test(call.text) && call.x > map.left && call.x < map.right && call.y > map.bottom && call.y < panelBottom).map(call => call.text);
  assert.deepEqual(rightRows, rows); assert.deepEqual(bottomColumns, columns);
  return { rows: rows.map(index => index + 1), columns, mirroredAxesMatch: true };
}

module.exports = { columnLabel, readGridSheets, assertAxisLabelsDoNotOverlap, assertSheetNumbering, gridRanges,
  beginCanvasTextRecording, endCanvasTextRecording, groupCanvasText, assertExportAxes, warmNextDevAssets };
