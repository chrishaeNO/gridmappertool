/* Integrated editor/browser regression. All auth, save, and access endpoints are mocked.
 * This tests the browser UI and real generated PNG/ZIP bytes, not a live database or authentication deployment.
 * Run after other Next processes stop: CHROMIUM_PATH=/path/to/chromium node tests/editor.browser.cjs
 * After npm run build, add EDITOR_TEST_SERVER_MODE=start to verify production assets.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');
const JSZip = require('jszip');
const { columnLabel, readGridSheets, assertSheetNumbering, assertAxisLabelsDoNotOverlap, gridRanges,
  beginCanvasTextRecording, endCanvasTextRecording, groupCanvasText, assertExportAxes, warmNextDevAssets } = require('./browser-grid-checks.cjs');

const port = Number(process.env.EDITOR_TEST_PORT || 3102);
const base = `http://127.0.0.1:${port}`;
const screenshotDir = process.env.EDITOR_SCREENSHOT_DIR;
const serverMode = process.env.EDITOR_TEST_SERVER_MODE === 'start' ? 'start' : 'dev';
const serverArgs = ['node_modules/next/dist/bin/next', serverMode, ...(serverMode === 'dev' ? ['--webpack'] : []), '--port', String(port), '--hostname', '127.0.0.1'];
const server = spawn(process.execPath, serverArgs, {
  env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' }, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
server.stdout.on('data', chunk => { serverLog += chunk; });
server.stderr.on('data', chunk => { serverLog += chunk; });
const user = { id: 'editor-fixture-user', name: 'Testleder', email: 'editor@example.invalid' };
const state = { saved: null, saves: [], accessAttempts: [], external: [], errors: [] };
const close = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 0.02, `${message}: ${actual} != ${expected}`);
const mapSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="1601" height="1003" viewBox="0 0 1601 1003"><rect width="1601" height="1003" fill="#e8eddd"/><path d="M0 420H1601M740 0V1003" stroke="#cfd6c3" stroke-width="100"/><path d="M0 420H1601M740 0V1003" stroke="#faf9f4" stroke-width="68"/><rect x="120" y="90" width="380" height="230" rx="20" fill="#b8c5a8"/><rect x="1040" y="80" width="420" height="250" rx="18" fill="#c3d1ad"/><rect x="100" y="650" width="420" height="220" rx="18" fill="#b5c9b6"/><rect x="970" y="620" width="460" height="270" rx="16" fill="#cfccb8"/><rect x="210" y="125" width="210" height="100" fill="#536476"/><path d="M180 275H455M180 295H455" stroke="#f9faf5" stroke-width="9"/><rect x="1110" y="145" width="230" height="95" fill="#9ea596"/><rect x="180" y="710" width="220" height="90" fill="#748e91"/><rect x="1070" y="710" width="220" height="90" fill="#9c8e78"/><circle cx="800" cy="475" r="125" fill="#e0dbbf" stroke="#fffdf5" stroke-width="12"/><circle cx="800" cy="475" r="85" fill="#b1c69a"/><g fill="#4b6452"><circle cx="560" cy="140" r="25"/><circle cx="590" cy="220" r="26"/><circle cx="570" cy="310" r="28"/><circle cx="1500" cy="120" r="26"/><circle cx="1510" cy="220" r="29"/><circle cx="1510" cy="310" r="28"/><circle cx="560" cy="720" r="29"/><circle cx="580" cy="830" r="25"/></g><g font-family="Arial,sans-serif" font-size="28" font-weight="700" fill="#384747"><text x="235" y="190" fill="white">SCENE A</text><text x="1125" y="200">SERVERING</text><text x="210" y="765" fill="white">SANITET</text><text x="1090" y="765" fill="white">BACKSTAGE</text><text x="100" y="960">FESTIVALPLAN · TESTOMRÅDE</text><text x="1020" y="535">PUBLIKUM</text></g></svg>';
let browser;

async function mockContext(context, owner = true) {
  let granted = false;
  let signedIn = owner;
  await context.setExtraHTTPHeaders({ 'Accept-Encoding': 'identity' });
  await context.addInitScript(() => {
    window.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = 'nextjs-portal { pointer-events: none !important; }';
      document.head.appendChild(style);
    }, { once: true });
  });
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.hostname !== '127.0.0.1') { state.external.push(url.origin); return route.abort(); }
    if (url.pathname === '/api/auth/me') return route.fulfill({ status: signedIn ? 200 : 401, contentType: 'application/json', body: JSON.stringify({ user: signedIn ? user : null }) });
    if (url.pathname === '/api/auth/login' && request.method() === 'POST') {
      signedIn = true;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user }) });
    }
    if (url.pathname === '/api/grid-maps' && request.method() === 'POST') {
      const data = request.postDataJSON();
      state.saved = { ...data, id: 'fixture-map', userId: user.id, shared: false, createdAt: '2026-12-10T12:00:00.000Z', updatedAt: '2026-12-10T12:00:00.000Z' };
      state.saves.push(structuredClone(data));
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(state.saved) });
    }
    if (url.pathname === '/api/grid-maps/fixture-map/access' && request.method() === 'POST') {
      const data = request.postDataJSON(); state.accessAttempts.push(data);
      granted = data.accessCode === state.saved?.accessCode;
      return route.fulfill({ status: granted ? 200 : 403, contentType: 'application/json', body: JSON.stringify(granted ? { success: true } : { error: 'Invalid code' }) });
    }
    if (url.pathname === '/api/grid-maps/fixture-map') {
      if (request.method() === 'PUT') {
        const data = request.postDataJSON();
        state.saved = { ...state.saved, ...data };
        if (data.imageSrc) state.saves.push(structuredClone(data));
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(state.saved) });
      }
      if (!state.saved) return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
      if (!signedIn && state.saved.accessCode && !granted) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'fixture-map', shared: true, requiresAccessCode: true }) });
      const data = structuredClone(state.saved);
      if (!signedIn) { delete data.accessCode; delete data.userId; }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
    }
    return route.continue();
  });
}
function watch(page) {
  page.on('pageerror', error => { state.errors.push(error.stack || error.message); console.error('BROWSER ERROR', error.stack || error.message); });
  page.on('requestfailed', request => { if (request.url().includes('/_next/')) console.error('FAILED ASSET', request.url(), request.failure()); });
  if (process.env.EDITOR_DEBUG_ASSETS) page.on('response', async response => {
    if (!response.url().includes('/_next/') || !response.url().includes('.js')) return;
    let code;
    try { code = await response.text(); new (require('node:vm').Script)(code, { filename: response.url() }); }
    catch (error) { console.error('INVALID ASSET', response.url(), error.message, response.headers(), code?.length); }
  });
  page.on('dialog', dialog => void dialog.accept());
}
async function number(page, label, value) {
  const field = page.getByLabel(label, { exact: true });
  await field.fill(String(value)); await field.press('Enter');
}
async function save(page) {
  const response = page.waitForResponse(response => /\/api\/grid-maps(?:\/fixture-map)?$/.test(response.url()) && ['POST', 'PUT'].includes(response.request().method()) && response.request().postDataJSON()?.imageSrc);
  await page.getByRole('button', { name: 'Lagre', exact: true }).click();
  await response;
  await page.getByRole('button', { name: 'Lagre', exact: true }).waitFor({ state: 'visible' });
  return structuredClone(state.saves.at(-1));
}
async function shortcutSave(page) {
  const response = page.waitForResponse(response => /\/api\/grid-maps(?:\/fixture-map)?$/.test(response.url()) && ['POST', 'PUT'].includes(response.request().method()) && response.request().postDataJSON()?.imageSrc);
  await page.keyboard.press('Control+s');
  await response;
  await page.getByRole('button', { name: 'Lagre', exact: true }).waitFor({ state: 'visible' });
  return structuredClone(state.saves.at(-1));
}
async function matrices(page) {
  return page.locator('[data-sheet-index]').evaluateAll(elements => Object.fromEntries(elements.map(element => [element.getAttribute('data-sheet-index'), element.querySelector('image').getAttribute('transform')])));
}
async function sheetViewport(page, index) {
  // getBoundingClientRect on a nested SVG can include its clipped image children.
  // Transform the viewport corners to target a point that is actually visible.
  return page.getByTestId(`sheet-map-${index}`).evaluate(element => {
    const matrix = element.getScreenCTM();
    const { width, height } = element.viewBox.baseVal;
    const origin = new DOMPoint(0, 0).matrixTransform(matrix);
    const corner = new DOMPoint(width, height).matrixTransform(matrix);
    return { x: origin.x, y: origin.y, width: corner.x - origin.x, height: corner.y - origin.y,
      mapX: Number(element.dataset.mapX), mapY: Number(element.dataset.mapY), mapWidth: width, mapHeight: height };
  });
}
function matrixValues(matrix) { return matrix.match(/matrix\(([^)]+)\)/)[1].split(/[ ,]+/).map(Number); }
async function screenshot(page, filename) {
  if (screenshotDir) {
    for (const close of await page.locator('[toast-close]').all()) await close.click({ force: true });
    await page.locator('[toast-close]').first().waitFor({ state: 'hidden' });
    fs.mkdirSync(screenshotDir, { recursive: true }); await page.screenshot({ path: path.join(screenshotDir, filename), style: 'nextjs-portal { display: none !important; }' });
  }
}
async function downloadSelection(page, names) {
  await page.getByRole('button', { name: /^Eksporter(?: kartet)?$/, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Eksporter gridkart' });
  await dialog.waitFor();
  if (await dialog.getByRole('button', { name: 'Ingen', exact: true }).count()) {
    await dialog.getByRole('button', { name: 'Ingen', exact: true }).click();
    for (const name of names) await dialog.getByRole('checkbox', { name: `Eksporter ${name}`, exact: true }).check();
  }
  await beginCanvasTextRecording(page);
  const downloading = page.waitForEvent('download');
  await dialog.getByRole('button', { name: /^Last ned / }).click();
  const download = await downloading;
  const bytes = fs.readFileSync(await download.path());
  const textCalls = await endCanvasTextRecording(page);
  await dialog.waitFor({ state: 'hidden' });
  return { bytes, name: download.suggestedFilename(), textCalls };
}
function pngSize(bytes) {
  assert.equal(bytes.subarray(1, 4).toString(), 'PNG', 'actual download is a PNG');
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}
async function checkSeamClicks(page, sheets, map) {
  const cell = map.cellSize;
  const byIndex = new Map(sheets.map(sheet => [sheet.index, sheet]));
  const cases = [];
  for (const sheet of sheets) {
    const right = sheet.index % map.splitCols < map.splitCols - 1 ? byIndex.get(sheet.index + 1) : null;
    const below = sheet.index + map.splitCols < sheets.length ? byIndex.get(sheet.index + map.splitCols) : null;
    if (right) {
      const row = sheet.rowIds[Math.min(1, sheet.rowIds.length - 1)];
      cases.push([sheet, sheet.columnIds.at(-1), row], [right, right.columnIds[0], row]);
    }
    if (below) {
      const col = sheet.columnIds[Math.min(1, sheet.columnIds.length - 1)];
      cases.push([sheet, col, sheet.rowIds.at(-1)], [below, col, below.rowIds[0]]);
    }
  }
  for (const [sheet, column, row] of cases) {
    const point = await page.getByTestId(`sheet-map-${sheet.index}`).evaluate((element, source) => {
      const point = new DOMPoint(source.x - Number(element.dataset.mapX), source.y - Number(element.dataset.mapY)).matrixTransform(element.getScreenCTM());
      return { x: point.x, y: point.y };
    }, { x: map.gridOffset.x + (column + .5) * cell, y: map.gridOffset.y + (row + .5) * cell });
    await page.mouse.click(point.x, point.y);
    await page.getByText(`Rute ${columnLabel(column)}${row + 1}`, { exact: true }).waitFor();
  }
  return cases.length;
}
async function compareSeamPixels(page, unsplit, baselineSheet, parts, sheets, cell) {
  return page.evaluate(async input => {
    async function raster(base64) {
      const image = new Image(); image.src = `data:image/png;base64,${base64}`; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext('2d'); context.drawImage(image, 0, 0);
      return context;
    }
    const baseline = await raster(input.unsplit);
    let matched = 0; let total = 0; const differences = [];
    for (let index = 0; index < input.sheets.length; index++) {
      const sheet = input.sheets[index]; const output = await raster(input.parts[index]);
      const points = [];
      for (let y = 13; y < sheet.height - 3; y += input.cell) for (const x of [5, 9, sheet.width - 9, sheet.width - 5]) points.push([x, y]);
      for (let x = 13; x < sheet.width - 3; x += input.cell) for (const y of [5, 9, sheet.height - 9, sheet.height - 5]) points.push([x, y]);
      for (const [x, y] of points) {
        const gx = sheet.x + x; const gy = sheet.y + y;
        const fx = gx % input.cell; const fy = gy % input.cell;
        if (Math.min(fx, input.cell - fx, fy, input.cell - fy) < 3) continue;
        const a = baseline.getImageData(Math.round((input.baselineSheet.mapInset.x + gx) * 2), Math.round((48 + input.baselineSheet.mapInset.y + gy) * 2), 1, 1).data;
        const b = output.getImageData(Math.round((sheet.mapInset.x + x) * 2), Math.round((48 + sheet.mapInset.y + y) * 2), 1, 1).data;
        const difference = Math.max(...a.map((value, channel) => Math.abs(value - b[channel])));
        total++; if (difference <= 12) matched++; else if (differences.length < 8) differences.push({ index, gx, gy, difference });
      }
    }
    return { matched, total, differences };
  }, { unsplit: unsplit.toString('base64'), baselineSheet, parts: parts.map(bytes => bytes.toString('base64')), sheets, cell });
}
async function checkDenseLabels(page, originalCellSize) {
  const fineGrid = page.getByText('Finjuster rutenettet', { exact: true });
  if (!await fineGrid.evaluate(element => element.closest('details').open)) await fineGrid.click();
  await number(page, 'Rutestørrelse (px)', 5);
  await page.getByRole('button', { name: 'Tilpass visning', exact: true }).click();
  for (let attempt = 0; attempt < 20; attempt++) {
    const sheet = await sheetViewport(page, 0);
    if (sheet.width / sheet.mapWidth >= 2) break;
    await page.getByRole('button', { name: 'Zoom inn i visningen', exact: true }).click();
  }
  const denseSheets = await readGridSheets(page);
  assert.ok(denseSheets[0].screen.width / denseSheets[0].width >= 2, 'dense-grid check runs at least at 200% view zoom');
  assert.ok(denseSheets.flatMap(sheet => sheet.labels).length > 100, 'dense-grid check measures many actual glyph boxes');
  assertAxisLabelsDoNotOverlap(denseSheets);
  await number(page, 'Rutestørrelse (px)', originalCellSize);
  await page.getByRole('button', { name: 'Tilpass visning', exact: true }).click();
  console.log('PASS dense labels: 5px cells at ≥200% view zoom, no adjacent axis text boxes overlap');
}
function twoPagePdf() {
  const first = 'q 0.95 0.9 0.75 rg 0 0 600 400 re f 0.18 0.3 0.25 rg 60 60 180 140 re f Q';
  const second = 'q 0.15 0.25 0.9 rg 0 0 480 640 re f Q';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 400] /Resources << >> /Contents 4 0 R >>',
    `<< /Length ${Buffer.byteLength(first)} >>\nstream\n${first}\nendstream`,
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 480 640] /Resources << >> /Contents 6 0 R >>',
    `<< /Length ${Buffer.byteLength(second)} >>\nstream\n${second}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n'; const offsets = [0];
  objects.forEach((object, index) => { offsets.push(Buffer.byteLength(pdf)); pdf += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf);
}

(async () => {
  let ready = false;
  for (let i = 0; i < 90; i++) { if (serverLog.includes('Ready in')) { ready = true; break; } await new Promise(resolve => setTimeout(resolve, 500)); }
  if (!ready) throw new Error(`Dev server failed to start: ${serverLog}`);
  if (serverMode === 'dev') await warmNextDevAssets(base);
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, headless: true, args: ['--no-sandbox'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  await mockContext(context);
  const page = await context.newPage(); watch(page);
  const authenticated = page.waitForResponse(response => response.url().endsWith('/api/auth/me'));
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await authenticated;
  await page.getByRole('button', { name: 'Brukermeny', exact: true }).waitFor();
  await page.getByLabel('Velg kartfil', { exact: true }).waitFor({ state: 'attached' });
  const pngBase64 = await page.evaluate(async svg => {
    const image = new Image(); image.src = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`; await image.decode();
    const canvas = document.createElement('canvas'); canvas.width = 1601; canvas.height = 1003;
    canvas.getContext('2d').drawImage(image, 0, 0);
    return canvas.toDataURL('image/png').split(',')[1];
  }, mapSvg);
  await page.getByLabel('Velg kartfil', { exact: true }).setInputFiles({ name: 'festivalplan-test.png', mimeType: 'image/png', buffer: Buffer.from(pngBase64, 'base64') });
  await page.getByTestId('sheet-map-0').waitFor();
  await page.getByLabel('Kartnavn', { exact: true }).fill('Festival Sentrum 2026');
  await page.getByText('Finjuster rutenettet', { exact: true }).click();
  await number(page, 'Rutestørrelse (px)', 50);
  await number(page, 'Rotasjon (grader)', 23);
  const sourceZoom = page.getByRole('slider', { name: 'Forstørrelse av kartgrunnlag', exact: true });
  await sourceZoom.focus(); for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowRight');
  await page.getByText('Nordretning og nøyaktig plassering', { exact: true }).click();
  await number(page, 'Nord i originalkartet (grader)', 17);
  await number(page, 'Forskyvning X (px)', -24);
  await number(page, 'Forskyvning Y (px)', 19);
  const unsplitSheet = (await readGridSheets(page))[0];
  const unsplitExport = await downloadSelection(page, ['Del 1']);
  await page.getByRole('button', { name: '3 × 2', exact: true }).click();
  assert.equal(await page.locator('[data-sheet-index]').count(), 6);
  const whole = await save(page);
  assert.deepEqual(whole.imageDimensions, { width: 1601, height: 1003 });
  assert.equal(whole.transformVersion, 2);
  assert.equal(whole.splitCols, 3); assert.equal(whole.splitRows, 2);
  close(whole.imageZoom, 1.12, 'global crop zoom');
  assert.equal(whole.imageRotation, 23); assert.equal(whole.northOffset, 17);
  assert.deepEqual(whole.panOffset, { x: -24, y: 19 });
  const rotationInput = page.getByLabel('Rotasjon (grader)', { exact: true });
  await rotationInput.fill('24');
  assert.equal((await shortcutSave(page)).imageRotation, 24, 'Ctrl+S saves the numeric draft without leaving the field');
  await rotationInput.fill('23');
  assert.equal((await shortcutSave(page)).imageRotation, 23, 'Ctrl+S saves the restored numeric draft');
  const initialSheets = await readGridSheets(page);
  assertSheetNumbering(initialSheets, whole);
  const sharedTransforms = await matrices(page);
  for (let index = 0; index < 6; index++) {
    const current = matrixValues(sharedTransforms[index]);
    if (index % 3 < 2) close(current[4] - matrixValues(sharedTransforms[index + 1])[4], initialSheets[index + 1].x - initialSheets[index].x, 'horizontal split has no crop shift');
    if (index < 3) close(current[5] - matrixValues(sharedTransforms[index + 3])[5], initialSheets[index + 3].y - initialSheets[index].y, 'vertical split has no crop shift');
  }
  const seamClicks = await checkSeamClicks(page, initialSheets, whole);
  const initialArchive = await downloadSelection(page, whole.sliceNames);
  const initialZip = await JSZip.loadAsync(initialArchive.bytes);
  const initialEntries = Object.values(initialZip.files).filter(entry => !entry.dir).sort((a, b) => a.name.localeCompare(b.name));
  assert.equal(initialEntries.length, 6);
  const initialText = groupCanvasText(initialArchive.textCalls);
  assert.equal(initialText.length, 6);
  initialSheets.forEach((sheet, index) => assertExportAxes(initialText[index], sheet));
  const seamPixels = await compareSeamPixels(page, unsplitExport.bytes, unsplitSheet, await Promise.all(initialEntries.map(entry => entry.async('nodebuffer'))), initialSheets, whole.cellSize);
  assert.ok(seamPixels.total >= 200);
  assert.ok(seamPixels.matched / seamPixels.total >= .98, `split map loses or shifts pixels near a seam: ${JSON.stringify(seamPixels)}`);
  console.log(`PASS numbering: adjacent rows/columns disjoint and consecutive, ${seamClicks} seam clicks, six printed axis sets, seam pixels ${seamPixels.matched}/${seamPixels.total}`);
  await checkDenseLabels(page, whole.cellSize);
  await page.getByRole('button', { name: 'Zoom inn i visningen', exact: true }).click();
  await page.getByRole('button', { name: 'Zoom inn i visningen', exact: true }).click();
  await page.getByRole('button', { name: 'Tilpass visning', exact: true }).click();
  const afterView = await save(page);
  assert.deepEqual(afterView, whole, 'view zoom and fit must not modify saved crop or any document setting');
  console.log('PASS desktop: PNG upload, uneven 3×2 split, global transforms, view-only zoom and fit');

  const names = ['Hovedscene', 'Inngang', 'Servering', 'Sanitet', 'Backstage', 'Parkering'];
  for (let index = 0; index < names.length; index++) {
    await page.getByLabel('Endringene gjelder', { exact: true }).selectOption(String(index));
    await page.getByLabel('Navn på valgt del', { exact: true }).fill(names[index]);
  }
  await page.getByLabel('Endringene gjelder', { exact: true }).selectOption('4');
  await page.getByRole('button', { name: 'Fri rotasjon', exact: true }).click();
  const rotationDial = page.getByRole('slider', { name: 'Kartrotasjon', exact: true });
  const dial = await rotationDial.boundingBox();
  const radius = dial.width * .4;
  await page.mouse.move(dial.x + dial.width / 2 + radius, dial.y + dial.height / 2);
  await page.mouse.down();
  await page.mouse.move(dial.x + dial.width / 2 + Math.sin(100 * Math.PI / 180) * radius,
    dial.y + dial.height / 2 - Math.cos(100 * Math.PI / 180) * radius, { steps: 4 });
  await page.mouse.up();
  assert.ok(Math.abs(Number(await rotationDial.getAttribute('aria-valuenow')) - 33) <= 1, 'rotation starts from its existing23° instead of jumping to the pointer angle');
  await page.keyboard.press('Escape');
  await rotationDial.waitFor({ state: 'hidden' });
  await number(page, 'Rotasjon (grader)', 91);
  await sourceZoom.focus(); for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowRight');
  await number(page, 'Forskyvning X (px)', 20);
  await number(page, 'Forskyvning Y (px)', -33);
  await page.getByRole('button', { name: 'Flytt kart', exact: true }).click();
  const sheet = await sheetViewport(page, 4);
  const dragScale = sheet.width / sheet.mapWidth;
  await page.mouse.move(sheet.x + sheet.width * .4, sheet.y + sheet.height * .5);
  await page.mouse.down(); await page.mouse.move(sheet.x + sheet.width * .4 + 24, sheet.y + sheet.height * .5 + 12, { steps: 4 }); await page.mouse.up();
  await page.getByRole('button', { name: 'Se kart', exact: true }).click();
  const cropped = await save(page);
  close(cropped.sliceImageSettings[4].zoom, 1.20, 'slice zoom');
  assert.equal(cropped.sliceImageSettings[4].rotation, 91, 'pan updates must retain rotation');
  close(cropped.sliceImageSettings[4].panOffset.x, 20 + 24 / dragScale, 'scale-correct pointer x');
  close(cropped.sliceImageSettings[4].panOffset.y, -33 + 12 / dragScale, 'scale-correct pointer y');
  assert.equal(cropped.imageRotation, 23); assert.equal(cropped.imageZoom, whole.imageZoom);
  await page.getByLabel('Endringene gjelder', { exact: true }).selectOption('all');
  const referenceSheet = await sheetViewport(page, 2);
  await page.mouse.click(referenceSheet.x + (1325 - referenceSheet.mapX) / referenceSheet.mapWidth * referenceSheet.width,
    referenceSheet.y + (175 - referenceSheet.mapY) / referenceSheet.mapHeight * referenceSheet.height);
  await page.getByText('Rute AA4', { exact: true }).waitFor();
  const editorTransforms = await matrices(page);
  const expectedNorth = await page.locator('[data-sheet-index="4"] svg[role="img"]').getAttribute('aria-label');
  assert.match(expectedNorth, /108/);
  // The reserved north footer makes the six-sheet overview smaller. Zoom the
  // view to exercise readable center labels without changing source geometry.
  await page.getByRole('button', { name: 'Zoom inn i visningen', exact: true }).click();
  const centerLabels = await page.getByTestId('sheet-map-4').locator('text').allTextContents();
  assert.ok(centerLabels.includes('L11'), 'full cells retain center coordinates');
  assert.equal(centerLabels.includes('K11'), false, 'column K belongs to the preceding aligned sheet');
  assert.equal(centerLabels.includes('Q21'), false, 'row 21 is outside the cropped full-cell grid');
  await page.getByLabel('Kartnavn', { exact: true }).evaluate(input => { input.closest('.overflow-y-auto').scrollTop = 0; });
  await page.getByRole('button', { name: 'Tilpass visning', exact: true }).click();
  await screenshot(page, 'gridmapper-six-sheets.png');
  console.log('PASS desktop: named sheets, independent zoom/rotation, scale-correct pointer crop, AA coordinate, north calibration');

  const exported = await downloadSelection(page, ['Backstage']);
  assert.match(exported.name, /-05-Backstage\.png$/);
  const currentSheets = await readGridSheets(page);
  const backstageSheet = currentSheets.find(sheet => sheet.index === 4);
  assertSheetNumbering(currentSheets, cropped);
  const editorRanges = gridRanges(currentSheets);
  assertExportAxes(groupCanvasText(exported.textCalls)[0], backstageSheet);
  assert.deepEqual(pngSize(exported.bytes), { width: Math.ceil(backstageSheet.panel.width * 2), height: Math.ceil((backstageSheet.panel.height + 64 + 48 + 30) * 2) });
  if (screenshotDir) fs.writeFileSync(path.join(screenshotDir, 'gridmapper-export-backstage.png'), exported.bytes);
  // Compare actual rasterized rendered SVG with the downloaded PNG, compensating only for its title strip.
  // Skip anti-aliased grid boundaries: SVG pattern textures and Canvas strokes rasterize those differently.
  await page.getByRole('button', { name: 'Zoom inn i visningen', exact: true }).click();
  const pixels = await page.locator('[data-sheet-index="4"] > svg').evaluate(async (element, input) => {
    const svg = new XMLSerializer().serializeToString(element);
    const image = new Image(); image.src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })); await image.decode();
    const exportedImage = new Image(); exportedImage.src = `data:image/png;base64,${input.png}`; await exportedImage.decode();
    const preview = document.createElement('canvas'); preview.width = exportedImage.width; preview.height = Math.ceil(Number(element.getAttribute('height')) * 2);
    preview.getContext('2d').drawImage(image, 0, 0, Number(element.getAttribute('width')) * 2, Number(element.getAttribute('height')) * 2);
    const output = document.createElement('canvas'); output.width = exportedImage.width; output.height = exportedImage.height; output.getContext('2d').drawImage(exportedImage, 0, 0);
    let matched = 0; let total = 0; let worst = 0; const differences = [];
    for (let y = 71; y < 450; y += 57) for (let x = 63; x < 440; x += 59) {
      const colFraction = (input.sheet.x + x) % 50; const rowFraction = (input.sheet.y + y) % 50;
      if (Math.min(colFraction, 50 - colFraction, rowFraction, 50 - rowFraction) < 2) continue;
      const a = preview.getContext('2d').getImageData(Math.round((input.sheet.mapInset.x + x) * 2), Math.round((input.sheet.mapInset.y + y) * 2), 1, 1).data;
      const b = output.getContext('2d').getImageData(Math.round((input.sheet.mapInset.x + x) * 2), Math.round((48 + input.sheet.mapInset.y + y) * 2), 1, 1).data;
      const difference = Math.max(...a.map((value, index) => Math.abs(value - b[index])));
      total++; if (difference <= 12) matched++; else differences.push({ x, y, a: Array.from(a), b: Array.from(b) }); worst = Math.max(worst, difference);
    }
    URL.revokeObjectURL(image.src);
    return { matched, total, worst, differences };
  }, { png: exported.bytes.toString('base64'), sheet: backstageSheet });
  assert.ok(pixels.total >= 30, 'compare enough map interior landmarks and background pixels');
  assert.ok(pixels.matched / pixels.total >= .9, `rendered SVG and exported map pixels disagree: ${JSON.stringify(pixels)}`);
  const archive = await downloadSelection(page, ['Hovedscene', 'Backstage']);
  assert.match(archive.name, /-kartdeler\.zip$/);
  const zip = await JSZip.loadAsync(archive.bytes);
  const entries = Object.values(zip.files).filter(entry => !entry.dir);
  assert.equal(entries.length, 2);
  assert.ok(entries.some(entry => /-01-Hovedscene\.png$/.test(entry.name)));
  assert.ok(entries.some(entry => /-05-Backstage\.png$/.test(entry.name)));
  const pngs = await Promise.all(entries.map(entry => entry.async('nodebuffer')));
  pngs.forEach(pngSize); assert.equal(pngs[0].equals(pngs[1]), false, 'different selected sheets must not export the same image');
  console.log(`PASS export: single real PNG, ZIP with only selected sheets, preview/export pixel samples ${pixels.matched}/${pixels.total}`);

  await page.getByRole('button', { name: 'Del kart', exact: true }).click();
  const sharing = page.getByRole('dialog', { name: 'Del kartet', exact: true });
  await sharing.getByLabel('Beskytt med tilgangskode', { exact: true }).check();
  await sharing.getByLabel('Tilgangskode', { exact: true }).fill('crew-fixture-2026');
  const sharingSaved = page.waitForResponse(response => response.url().endsWith('/api/grid-maps/fixture-map') && response.request().method() === 'PUT' && response.request().postDataJSON()?.shared === true);
  // The persisted switch changes after its response, not synchronously on click.
  await sharing.getByLabel('Aktiver delingslenke', { exact: true }).click();
  await sharingSaved;
  await sharing.getByLabel('Åpne lenken på', { exact: true }).selectOption('4');
  const shareUrl = await sharing.getByLabel('Delingslenke', { exact: true }).inputValue();
  assert.equal(shareUrl, `${base}/map/fixture-map?slice=5`);
  assert.equal(shareUrl.includes('crew'), false);
  await page.keyboard.press('Escape');

  const reopened = await context.newPage(); watch(reopened);
  await reopened.goto(`${base}/?edit=fixture-map`, { waitUntil: 'domcontentloaded' });
  await reopened.getByTestId('sheet-map-5').waitFor();
  assert.deepEqual(await matrices(reopened), editorTransforms, 'reopened map preserves all source transforms');
  const reopenedSheets = await readGridSheets(reopened);
  assertSheetNumbering(reopenedSheets, cropped);
  assert.deepEqual(gridRanges(reopenedSheets), editorRanges, 'save/reopen keeps sheet bounds and global grid ranges');
  const reSaved = await save(reopened);
  assert.deepEqual(reSaved.sliceImageSettings, cropped.sliceImageSettings);
  assert.equal(reSaved.imageRotation, 23); assert.equal(reSaved.northOffset, 17); assert.equal(reSaved.imageZoom, whole.imageZoom);
  console.log('PASS persistence: browser save/reopen round trip retains crop, orientation, north and every sheet (mocked API)');

  const viewerContext = await browser.newContext({ viewport: { width: 1100, height: 850 } });
  await mockContext(viewerContext, false);
  const viewer = await viewerContext.newPage(); watch(viewer);
  await viewer.goto(shareUrl, { waitUntil: 'domcontentloaded' });
  await viewer.getByRole('dialog', { name: 'Tilgangskode kreves' }).waitFor();
  assert.equal(await viewer.locator('[data-sheet-index]').count(), 0);
  assert.equal((await viewer.content()).includes(pngBase64), false, 'locked UI must not contain the sensitive image');
  await viewer.getByLabel('Tilgangskode', { exact: true }).fill('wrong-code');
  await viewer.getByRole('button', { name: 'Åpne kartet', exact: true }).click();
  await viewer.getByText('Tilgangskoden er feil. Prøv igjen.', { exact: true }).waitFor();
  assert.equal(await viewer.locator('[data-sheet-index]').count(), 0);
  await viewer.getByLabel('Tilgangskode', { exact: true }).fill('crew-fixture-2026');
  await viewer.getByRole('button', { name: 'Åpne kartet', exact: true }).click();
  await viewer.getByTestId('sheet-map-4').waitFor();
  assert.equal(await viewer.locator('[data-sheet-index]').count(), 1);
  assert.equal((await matrices(viewer))[4], editorTransforms[4], 'focused shared sheet must keep editor transform and original sheet origin');
  const sharedSheets = await readGridSheets(viewer);
  assertSheetNumbering(sharedSheets, cropped, { complete: false });
  assert.deepEqual(gridRanges(sharedSheets), [editorRanges.find(sheet => sheet.index === 4)], 'focused sharing keeps the original row and column ranges');
  assert.equal(await viewer.locator('[data-sheet-index="4"] svg[role="img"]').getAttribute('aria-label'), expectedNorth);
  await viewer.getByRole('button', { name: 'Zoom inn i visningen', exact: true }).click();
  await viewer.getByRole('button', { name: 'Tilpass visning', exact: true }).click();
  assert.equal((await matrices(viewer))[4], editorTransforms[4]);
  assert.equal(await viewer.getByRole('button', { name: 'Flytt kart', exact: true }).count(), 0);
  await screenshot(viewer, 'gridmapper-shared-backstage.png');
  assert.deepEqual(state.accessAttempts, [{ accessCode: 'wrong-code' }, { accessCode: 'crew-fixture-2026' }]);
  console.log('PASS shared UI: locked and wrong-code states omit image; accepted mock code opens correct focused sheet with identical geometry');

  const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, acceptDownloads: true });
  await mockContext(mobileContext);
  const mobile = await mobileContext.newPage(); watch(mobile);
  await mobile.goto(`${base}/?edit=fixture-map`, { waitUntil: 'domcontentloaded' });
  await mobile.getByTestId('sheet-map-5').waitFor();
  assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'mobile editor must not overflow horizontally');
  await mobile.getByRole('button', { name: 'Tilpass', exact: true }).click();
  const controls = mobile.getByRole('dialog', { name: 'Tilpass gridkartet' });
  await controls.waitFor();
  await controls.getByText('Nordretning og nøyaktig plassering', { exact: true }).click();
  assert.equal(await controls.getByLabel('Nord i originalkartet (grader)', { exact: true }).inputValue(), '17');
  await controls.getByLabel('Endringene gjelder', { exact: true }).selectOption('4');
  assert.equal(await controls.getByLabel('Rotasjon (grader)', { exact: true }).inputValue(), '91');
  await mobile.keyboard.press('Escape'); await controls.waitFor({ state: 'hidden' });
  await screenshot(mobile, 'gridmapper-editor-mobile.png');
  const mobileExport = await downloadSelection(mobile, ['Backstage']);
  assert.deepEqual(pngSize(mobileExport.bytes), pngSize(exported.bytes));
  await mobile.setViewportSize({ width: 844, height: 390 });
  await mobile.getByRole('button', { name: /^Eksporter(?: kartet)?$/, exact: true }).click();
  const landscapeExport = mobile.getByRole('dialog', { name: 'Eksporter gridkart' });
  await landscapeExport.waitFor();
  const exportMetrics = await landscapeExport.evaluate(element => ({ clientHeight: element.clientHeight, scrollHeight: element.scrollHeight }));
  assert.ok(exportMetrics.clientHeight <= 352, `export dialog is capped inside short landscape viewport: ${JSON.stringify(exportMetrics)}`);
  assert.ok(exportMetrics.scrollHeight > exportMetrics.clientHeight, `export dialog itself scrolls when content is tall: ${JSON.stringify(exportMetrics)}`);
  await landscapeExport.evaluate(element => { element.scrollTop = element.scrollHeight; });
  const downloadBox = await landscapeExport.getByRole('button', { name: /^Last ned / }).boundingBox();
  assert.ok(downloadBox && downloadBox.y >= 0 && downloadBox.y + downloadBox.height <= 390, `download button is reachable inside short landscape viewport: ${JSON.stringify(downloadBox)}`);
  await landscapeExport.getByRole('button', { name: 'Avbryt', exact: true }).click();
  await landscapeExport.waitFor({ state: 'hidden' });
  assert.deepEqual(state.errors, [], 'no unhandled browser runtime errors');
  console.log('PASS mobile: responsive editor, current crop/north in controls, real PNG download');

  const widePage = await context.newPage(); watch(widePage);
  const wideAuth = widePage.waitForResponse(response => response.url().endsWith('/api/auth/me'));
  await widePage.goto(base, { waitUntil: 'domcontentloaded' }); await wideAuth;
  const widePng = await widePage.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 1600; canvas.height = 300;
    const drawing = canvas.getContext('2d'); drawing.fillStyle = '#e8eddd'; drawing.fillRect(0, 0, 1600, 300);
    drawing.fillStyle = '#536476'; drawing.fillRect(100, 80, 500, 120); drawing.fillStyle = '#b1c69a'; drawing.fillRect(800, 40, 650, 200);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await widePage.getByLabel('Velg kartfil', { exact: true }).setInputFiles({ name: 'bredt-omraade.png', mimeType: 'image/png', buffer: Buffer.from(widePng, 'base64') });
  await widePage.getByTestId('sheet-map-0').waitFor();
  await widePage.getByText('Finjuster rutenettet', { exact: true }).click();
  await number(widePage, 'Rutestørrelse (px)', 301);
  await widePage.locator('[role="alert"]').first().waitFor();
  const density = widePage.getByRole('slider', { name: 'Ruter i kartets bredde', exact: true });
  assert.equal(await density.getAttribute('aria-valuenow'), '5', 'an invalid wide map still exposes its requested density');
  await density.focus(); await widePage.keyboard.press('ArrowRight');
  await widePage.getByTestId('sheet-map-0').waitFor();
  assert.equal(await density.getAttribute('aria-valuenow'), '6', 'one keyboard step reaches the first density with a full row');
  await number(widePage, 'Rutestørrelse (px)', 67);
  assert.equal(await density.getAttribute('aria-valuenow'), '23', 'a wide partial column is not counted as a full column');
  await density.focus(); await widePage.keyboard.press('ArrowRight');
  assert.equal(await density.getAttribute('aria-valuenow'), '24', 'keyboard increments add exactly one column');
  console.log('PASS recovery: keyboard density control escapes a too-coarse grid on wide maps without skipping counts');

  const guestContext = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  await mockContext(guestContext, false);
  const guest = await guestContext.newPage(); watch(guest);
  const guestAuth = guest.waitForResponse(response => response.url().endsWith('/api/auth/me'));
  await guest.goto(base, { waitUntil: 'domcontentloaded' }); await guestAuth;
  await guest.getByLabel('Velg kartfil', { exact: true }).setInputFiles({ name: 'pending-save.png', mimeType: 'image/png', buffer: Buffer.from(pngBase64, 'base64') });
  await guest.getByTestId('sheet-map-0').waitFor();
  await guest.getByLabel('Kartnavn', { exact: true }).fill('Innlogging beholder kartet');
  await number(guest, 'Rotasjon (grader)', 26);
  const pendingTransform = (await matrices(guest))[0];
  const previousSaves = state.saves.length;
  await guest.getByRole('button', { name: 'Lagre', exact: true }).click();
  const login = guest.getByRole('dialog', { name: 'Lagre og del kartet' });
  await login.getByLabel('E-post', { exact: true }).fill('editor@example.invalid');
  await login.getByLabel('Passord', { exact: true }).fill('FixtureOnly123');
  const pendingSaved = guest.waitForResponse(response => response.url().endsWith('/api/grid-maps') && response.request().method() === 'POST');
  await login.getByRole('button', { name: 'Logg inn', exact: true }).click();
  await pendingSaved;
  await login.waitFor({ state: 'hidden' });
  assert.equal(state.saves.length, previousSaves + 1, 'login resumes pending save exactly once');
  assert.equal(state.saved.name, 'Innlogging beholder kartet');
  assert.equal(state.saved.imageRotation, 26);
  assert.equal((await matrices(guest))[0], pendingTransform, 'login must not replace or reset the map');
  assert.deepEqual(state.errors, []);
  console.log('PASS login UI: pending save resumes exactly once and retains the edited map (mocked auth)');

  const pdfPage = await context.newPage(); watch(pdfPage);
  const pdfAuth = pdfPage.waitForResponse(response => response.url().endsWith('/api/auth/me'));
  await pdfPage.goto(base, { waitUntil: 'domcontentloaded' }); await pdfAuth;
  const worker = pdfPage.waitForResponse(response => new URL(response.url()).pathname === '/pdf.worker.min.js');
  await pdfPage.getByLabel('Velg kartfil', { exact: true }).setInputFiles({ name: 'beredskapsplan-to-sider.pdf', mimeType: 'application/pdf', buffer: twoPagePdf() });
  assert.equal((await worker).status(), 200, 'PDF worker is deployed and reachable');
  await pdfPage.getByTestId('sheet-map-0').waitFor();
  await pdfPage.getByText('Første PDF-side er importert', { exact: true }).waitFor();
  const pdfMap = await save(pdfPage);
  assert.deepEqual(pdfMap.imageDimensions, { width: 1500, height: 1000 }, 'PDF first-page aspect and raster dimensions are retained');
  assert.equal(pdfMap.imageFile.type, 'application/pdf');
  assert.equal(pdfMap.imageRotation, 0);
  const pdfPixels = await pdfPage.evaluate(async src => {
    const image = new Image(); image.src = src; await image.decode();
    const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
    const context = canvas.getContext('2d'); context.drawImage(image, 0, 0);
    return [Array.from(context.getImageData(100, 100, 1, 1).data), Array.from(context.getImageData(300, 600, 1, 1).data)];
  }, pdfMap.imageSrc);
  assert.ok(pdfPixels[0][0] > 220 && pdfPixels[0][1] > 200 && pdfPixels[0][2] < 210, 'first PDF page is rendered rather than the blue second page');
  assert.ok(pdfPixels[1][0] < 60 && pdfPixels[1][1] < 90 && pdfPixels[1][2] < 80, 'PDF vector geometry appears at the expected position');
  assert.deepEqual(state.errors, []);
  console.log('PASS PDF: real worker, first of two pages, aspect/dimensions, imported pixels, multi-page explanation');
  console.log('ALL EDITOR BROWSER CHECKS PASSED — auth/persistence/access responses mocked; actual UI, geometry, canvas and downloads exercised.');
})().catch(async error => {
  console.error(error);
  console.error('Browser errors:', state.errors);
  if (browser && screenshotDir) {
    for (const context of browser.contexts()) for (const page of context.pages()) { try { await screenshot(page, 'gridmapper-browser-failure.png'); } catch {} }
  }
  console.error(serverLog.slice(-7000)); process.exitCode = 1;
}).finally(async () => { await browser?.close(); try { process.kill(-server.pid, 'SIGTERM'); } catch {} });
