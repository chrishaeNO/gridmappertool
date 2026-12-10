/* Reproducible product screenshots and real PNG/ZIP exports.
 * Run only after the production build and other Next processes have stopped:
 * CHROMIUM_PATH=/path/to/chromium DEMO_OUTPUT_DIR=/path/to/output node tests/demo-captures.browser.cjs
 * Auth, persistence and shared access are mocked. The browser UI and download
 * generation are real; the illustrated festival plan is a fictional demo.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');
const JSZip = require('jszip');
const { readGridSheets, assertSheetNumbering, gridRanges, beginCanvasTextRecording, endCanvasTextRecording, groupCanvasText, assertExportAxes } = require('./browser-grid-checks.cjs');

const outputDir = process.env.DEMO_OUTPUT_DIR || path.resolve('demo-captures');
const port = Number(process.env.DEMO_PORT || 3103);
const base = `http://127.0.0.1:${port}`;
const mode = process.env.DEMO_SERVER_MODE === 'dev' ? 'dev' : 'start';
const server = spawn(process.execPath, ['node_modules/next/dist/bin/next', mode, ...(mode === 'dev' ? ['--webpack'] : []), '--port', String(port), '--hostname', '127.0.0.1'], {
  env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' }, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
server.stdout.on('data', chunk => { serverLog += chunk; });
server.stderr.on('data', chunk => { serverLog += chunk; });

const standardColors = { top: '#ffffff', right: '#ff0000', bottom: '#000000', left: '#01b050' };
const customColors = { top: '#2563eb', right: '#f59e0b', bottom: '#7c3aed', left: '#14b8a6' };
const user = { id: 'demo-user', name: 'Planlegger', email: 'demo@example.invalid' };
const fixture = fs.readFileSync(path.join(__dirname, 'fixtures/festival-demo.svg'), 'utf8');
const maps = new Map();
const errors = [];
const unexpectedApis = [];
const manifest = {
  title: 'GridMapper – kartvarianter',
  fixture: { file: 'kartgrunnlag-eksempel.png', width: 1601, height: 1003, description: 'Fiktivt festivalområde. Illustrasjonen viser funksjonene; den er ikke et operativt kart over et virkelig sted.' },
  referenceColors: standardColors,
  referenceDescription: 'Øvre kant hvit, høyre rød, nedre svart og venstre grønn. Dette er appens standardfarger; det fremsettes ingen påstand om en offisiell politistandard.',
  items: [], screenshots: [], exports: [], archives: [], checks: {},
};
let current;
let browser;

function writeManifest() {
  fs.writeFileSync(path.join(outputDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
}
function pngSize(bytes) {
  assert.equal(bytes.subarray(1, 4).toString(), 'PNG');
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}
function variant(map, ranges) {
  return {
    rotation: map.imageRotation, sourceZoom: map.imageZoom, northOffset: map.northOffset,
    splitCols: map.splitCols, splitRows: map.splitRows, sliceNames: map.sliceNames,
    referenceEdges: map.showReferencePoints, referenceColors: map.referenceColors,
    compassLetters: map.compassLetters, sliceImageSettings: map.sliceImageSettings, ...(ranges && { gridRanges: ranges }),
  };
}
async function mockContext(context, owner = true) {
  await context.setExtraHTTPHeaders({ 'Accept-Encoding': 'identity' });
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.hostname !== '127.0.0.1') return route.abort();
    if (url.pathname === '/api/auth/me') return route.fulfill({ status: owner ? 200 : 401, contentType: 'application/json', body: JSON.stringify({ user: owner ? user : null }) });
    if (url.pathname === '/api/grid-maps' && request.method() === 'POST') {
      current = { ...request.postDataJSON(), id: 'demo-map', userId: user.id, shared: false, createdAt: '2026-12-10T12:00:00.000Z', updatedAt: '2026-12-10T12:00:00.000Z' };
      maps.set(current.id, structuredClone(current));
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(current) });
    }
    const mapRoute = url.pathname.match(/^\/api\/grid-maps\/([^/]+)$/);
    if (mapRoute) {
      const id = mapRoute[1];
      if (request.method() === 'PUT') {
        current = { ...maps.get(id), ...request.postDataJSON(), id };
        maps.set(id, structuredClone(current));
      }
      const data = structuredClone(maps.get(id));
      if (data && !owner) { delete data.userId; delete data.accessCode; }
      return route.fulfill({ status: data ? 200 : 404, contentType: 'application/json', body: JSON.stringify(data || {}) });
    }
    if (url.pathname.startsWith('/api/')) {
      unexpectedApis.push(`${request.method()} ${url.pathname}`);
      return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
    }
    return route.continue();
  });
}
function watch(page) {
  page.on('pageerror', error => { errors.push(error.stack || error.message); });
  page.on('dialog', dialog => void dialog.accept());
}
async function number(page, label, value) {
  const field = page.getByLabel(label, { exact: true });
  await field.fill(String(value)); await field.press('Enter');
}
async function toggle(page, label, enabled) {
  const control = page.getByRole('switch', { name: label, exact: true });
  if ((await control.getAttribute('aria-checked')) !== String(enabled)) await control.click();
}
async function details(page, title, open) {
  const summary = page.getByText(title, { exact: true });
  if (await summary.evaluate(element => element.closest('details').open) !== open) await summary.click();
}
async function save(page) {
  const response = page.waitForResponse(response => /\/api\/grid-maps(?:\/demo-map)?$/.test(response.url()) && ['POST', 'PUT'].includes(response.request().method()) && response.request().postDataJSON()?.imageSrc);
  await page.getByRole('button', { name: 'Lagre', exact: true }).click();
  await response;
  return structuredClone(current);
}
async function settle(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
}
async function checkLayout(page, map) {
  const sheetChecks = await page.locator('[data-sheet-index]').evaluateAll(sheets => {
    function viewportBounds(svg) {
      const matrix = svg.getScreenCTM();
      const { width, height } = svg.viewBox.baseVal;
      const a = new DOMPoint(0, 0).matrixTransform(matrix);
      const b = new DOMPoint(width, height).matrixTransform(matrix);
      return { left: a.x, top: a.y, right: b.x, bottom: b.y };
    }
    return sheets.map(sheet => {
      const index = Number(sheet.getAttribute('data-sheet-index'));
      const map = sheet.querySelector(`[data-testid="sheet-map-${index}"]`);
      const band = sheet.querySelector(`[data-testid="sheet-north-band-${index}"]`);
      if (!map || !band) return { index, missingBand: true };
      const arrow = band.querySelector('svg[role="img"]');
      const arrowRect = arrow?.getBoundingClientRect();
      const bandRect = band.getBoundingClientRect();
      const mapRect = viewportBounds(map);
      const panel = sheet.querySelector(':scope > svg');
      const panelRect = panel ? viewportBounds(panel) : mapRect;
      const edges = Object.fromEntries([...sheet.querySelectorAll('[data-reference-side]')].map(edge => [edge.getAttribute('data-reference-side'), edge.getAttribute('fill')?.toLowerCase()]));
      return {
        index, map: mapRect, panel: panelRect,
        band: { top: bandRect.top, bottom: bandRect.bottom },
        arrow: arrowRect ? { top: arrowRect.top, bottom: arrowRect.bottom, left: arrowRect.left, right: arrowRect.right } : null,
        arrowLabel: arrow?.getAttribute('aria-label'), edges,
      };
    });
  });
  assert.ok(sheetChecks.length, 'at least one sheet is visible');
  for (const sheet of sheetChecks) {
    assert.equal(sheet.missingBand, undefined, `sheet ${sheet.index} has a reserved north band`);
    assert.ok(sheet.arrow, `sheet ${sheet.index} has its north arrow`);
    assert.ok(sheet.band.top >= sheet.map.bottom - 0.5, `north band is outside grid: ${JSON.stringify(sheet)}`);
    assert.ok(sheet.band.top >= sheet.panel.bottom - 0.5, 'north band is outside the panel including all axis labels');
    assert.ok(sheet.arrow.top >= sheet.map.bottom - 0.5, `north arrow never covers a grid cell: ${JSON.stringify(sheet)}`);
    const rotation = map.sliceImageSettings[sheet.index]?.rotation ?? map.imageRotation;
    const north = ((map.northOffset + rotation) % 360 + 360) % 360;
    assert.equal(sheet.arrowLabel, `Nord, ${Math.round(north)} grader med klokken`);
    if (map.showReferencePoints) assert.deepEqual(sheet.edges, map.referenceColors, 'edge colors stay on the same frame sides when the source rotates');
    else assert.deepEqual(sheet.edges, {}, 'plain variant has no colored edge strips');
  }
  const toolbarNorth = page.getByTestId('workspace-north-control');
  if (await toolbarNorth.count()) {
    const north = await toolbarNorth.boundingBox();
    for (const sheet of sheetChecks) assert.ok(north.y + north.height <= sheet.map.top + 0.5, 'global north control stays in the toolbar above the map');
  }
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true, 'page fits viewport horizontally');
  return sheetChecks;
}
async function capture(page, id, title, caption, map) {
  for (const close of await page.locator('[toast-close]').all()) await close.click({ force: true });
  await page.locator('[toast-close]').first().waitFor({ state: 'hidden' });
  const nameField = page.getByLabel('Kartnavn', { exact: true });
  if (await nameField.count()) await nameField.evaluate(input => { input.closest('.overflow-y-auto').scrollTop = 0; });
  await page.mouse.move(4, 4);
  await settle(page);
  const layoutChecks = await checkLayout(page, map);
  const sheets = await readGridSheets(page);
  assertSheetNumbering(sheets, map, { complete: sheets.length === map.splitCols * map.splitRows });
  const ranges = gridRanges(sheets);
  if (id.startsWith('09-') || id.startsWith('10-')) {
    const columns = ranges.slice(0, map.splitCols).map(sheet => sheet.columns).join(' / ');
    caption = `Øvre deler: rad ${ranges[0].rows}. Nedre deler: rad ${ranges[map.splitCols].rows}. Kolonner: ${columns}. Ingen ruter gjentas ved delingen.${id.startsWith('10-') ? ' Backstage har egen rotasjon på 90°.' : ''}`;
  } else if (id.startsWith('11-')) {
    caption = `Backstage: kolonner ${ranges[0].columns}, rad ${ranges[0].rows}. Den delte lenken beholder riktige globale koordinater, rotasjon på 90°, referansefarger og nordpil utenfor kartet.`;
  }
  const filename = `${id}.png`;
  await page.screenshot({ path: path.join(outputDir, filename), animations: 'disabled', style: 'nextjs-portal { display: none !important; }' });
  manifest.screenshots.push({ id, file: filename, title, caption, viewport: page.viewportSize(), variant: variant(map, ranges), layoutChecks });
  manifest.items.push({ id, title, description: caption, screenshot: filename, rotation: map.imageRotation, referenceColors: map.showReferencePoints ? map.referenceColors : null,
    gridRanges: ranges, mode: id.includes('mobil') ? 'mobile' : id.includes('delt-kart') ? 'shared' : map.splitCols * map.splitRows > 1 ? 'split' : 'single' });
  writeManifest();
  console.log(`CAPTURE ${filename}`);
}
async function download(page, names) {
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
  const result = await downloading;
  const bytes = fs.readFileSync(await result.path());
  const textCalls = await endCanvasTextRecording(page);
  await dialog.waitFor({ state: 'hidden' });
  return { bytes, originalFilename: result.suggestedFilename(), textCalls };
}
async function exportSingle(page, id, title, map) {
  const result = await download(page, [map.sliceNames[0]]);
  const file = `eksport-${id}.png`;
  const dimensions = pngSize(result.bytes);
  fs.writeFileSync(path.join(outputDir, file), result.bytes);
  const textGroups = groupCanvasText(result.textCalls);
  assert.equal(textGroups.length, 1);
  const pixelChecks = await verifyExport(page, result.bytes, map, 0, textGroups[0]);
  manifest.exports.push({ file, title, screenshotId: id, dimensions, variant: variant(map), pixelChecks, originalFilename: result.originalFilename });
  manifest.items.find(item => item.id === id).exportFile = file;
  writeManifest();
  console.log(`EXPORT ${file} ${dimensions.width}×${dimensions.height}`);
}
async function verifyExport(page, bytes, map, index, textCalls) {
  const sheet = (await readGridSheets(page)).find(sheet => sheet.index === index);
  const printedAxes = assertExportAxes(textCalls, sheet);
  const result = await page.locator(`[data-sheet-index="${index}"]`).evaluate(async (sheet, png) => {
    const panel = sheet.querySelector(':scope > svg');
    const panelWidth = Number(panel.getAttribute('width'));
    const panelHeight = Number(panel.getAttribute('height'));
    const image = new Image(); image.src = `data:image/png;base64,${png}`; await image.decode();
    const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
    const ctx = canvas.getContext('2d'); ctx.drawImage(image, 0, 0);
    const scale = image.width / panelWidth;
    const edges = Object.fromEntries([...panel.querySelectorAll('[data-reference-side]')].map(edge => {
      const x = (Number(edge.getAttribute('x')) + Number(edge.getAttribute('width')) / 2) * scale;
      const y = (48 + Number(edge.getAttribute('y')) + Number(edge.getAttribute('height')) / 2) * scale;
      const [r, g, b] = ctx.getImageData(Math.floor(x), Math.floor(y), 1, 1).data;
      return [edge.getAttribute('data-reference-side'), `#${[r, g, b].map(value => value.toString(16).padStart(2, '0')).join('')}`];
    }));
    const pixels = ctx.getImageData(0, 0, image.width, image.height).data;
    let northPixels = 0; let northTop = Infinity; let northBottom = -1;
    for (let offset = 0; offset < pixels.length; offset += 4) {
      // The north arrow uses this red; the demo source and edge palettes do not.
      if (pixels[offset] === 225 && pixels[offset + 1] === 29 && pixels[offset + 2] === 72) {
        const y = Math.floor(offset / 4 / image.width);
        northPixels++; northTop = Math.min(northTop, y); northBottom = Math.max(northBottom, y);
      }
    }
    return { edgeSamples: edges, northPixels, northTop, northBottom, northBandTop: (48 + panelHeight) * scale, northBandBottom: (48 + panelHeight + 64) * scale,
      dimensions: { width: image.width, height: image.height }, expectedDimensions: { width: Math.ceil(panelWidth * 2), height: Math.ceil((panelHeight + 64 + 48 + 30) * 2) } };
  }, bytes.toString('base64'));
  assert.deepEqual(result.dimensions, result.expectedDimensions, 'PNG includes map panel, reserved north band, title and footer');
  if (map.showReferencePoints) assert.deepEqual(result.edgeSamples, map.referenceColors, 'downloaded PNG has exact reference colors on each fixed frame side');
  else assert.deepEqual(result.edgeSamples, {});
  assert.ok(result.northPixels > 10, 'actual PNG contains the north arrow');
  assert.ok(result.northTop >= result.northBandTop - 1 && result.northBottom <= result.northBandBottom + 1, 'PNG north arrow stays completely outside the map and axis labels');
  return { ...result, printedAxes };
}
async function rotateAndFit(page, angle) {
  await number(page, 'Rotasjon (grader)', angle);
  await page.getByRole('button', { name: 'Tilpass hele kartgrunnlaget', exact: true }).click();
  await page.getByRole('button', { name: 'Tilpass visning', exact: true }).click();
}
async function colorInput(page, side, value) {
  await page.getByLabel(`Referansefarge ${side}`, { exact: true }).evaluate((input, color) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, color);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}

(async () => {
  fs.mkdirSync(outputDir, { recursive: true });
  let ready = false;
  for (let i = 0; i < 90; i++) { if (serverLog.includes('Ready in')) { ready = true; break; } await new Promise(resolve => setTimeout(resolve, 500)); }
  if (!ready) throw new Error(`Next server failed to start: ${serverLog}`);
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, headless: true, args: ['--no-sandbox'] });
  const context = await browser.newContext({ viewport: { width: 1600, height: 1100 }, acceptDownloads: true, locale: 'nb-NO', timezoneId: 'Europe/Oslo' });
  await mockContext(context);
  const page = await context.newPage(); watch(page);
  const authenticated = page.waitForResponse(response => response.url().endsWith('/api/auth/me'));
  await page.goto(base, { waitUntil: 'domcontentloaded' }); await authenticated;
  await page.getByRole('button', { name: 'Brukermeny', exact: true }).waitFor();
  const source = await page.evaluate(async svg => {
    const image = new Image(); image.src = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`; await image.decode();
    const canvas = document.createElement('canvas'); canvas.width = 1601; canvas.height = 1003;
    canvas.getContext('2d').drawImage(image, 0, 0);
    return canvas.toDataURL('image/png').split(',')[1];
  }, fixture);
  const sourceBytes = Buffer.from(source, 'base64');
  fs.writeFileSync(path.join(outputDir, manifest.fixture.file), sourceBytes);
  await page.getByLabel('Velg kartfil', { exact: true }).setInputFiles({ name: 'festivalomrade-eksempel.png', mimeType: 'image/png', buffer: sourceBytes });
  await page.getByTestId('sheet-map-0').waitFor();
  await page.getByLabel('Kartnavn', { exact: true }).fill('Festivalområdet · eksempel');
  await details(page, 'Finjuster rutenettet', true);
  await number(page, 'Rutestørrelse (px)', 100);
  await details(page, 'Finjuster rutenettet', false);
  await toggle(page, 'Fargede referansekanter', false);
  await rotateAndFit(page, 0);
  let map = await save(page);
  await capture(page, '01-enkeltkart-uten-farger', 'Enkeltkart uten referansefarger', 'Nordpil i eget felt utenfor rutenettet. Kartet viser hele demo-området, med nord opp.', map);
  await exportSingle(page, '01-enkeltkart-uten-farger', 'Enkeltkart uten referansefarger', map);

  await toggle(page, 'Fargede referansekanter', true);
  assert.deepEqual((await save(page)).referenceColors, standardColors);
  const rotationExamples = [
    [0, '02-enkeltkart-farger-0', 'Referansefarger · 0°', 'Hvit øvre kant, rød høyre, svart nedre og grønn venstre. Nordpilen står utenfor kart og koordinater.'],
    [90, '03-enkeltkart-farger-90', 'Referansefarger · 90°', 'Kartgrunnlaget er rotert 90° og tilpasset rammen. Nord peker mot høyre; referansefargene beholder sine rammesider.'],
    [180, '04-enkeltkart-farger-180', 'Referansefarger · 180°', 'Kartgrunnlaget er rotert 180°. Nord peker ned; den hvite, røde, svarte og grønne rammen flytter seg ikke.'],
    [270, '05-enkeltkart-farger-270', 'Referansefarger · 270°', 'Kartgrunnlaget er rotert 270° og tilpasset rammen. Nord peker mot venstre.'],
    [45, '06-enkeltkart-farger-45', 'Fri rotasjon · 45°', 'Et eksempel på fri rotasjon. Hele kartgrunnlaget er tilpasset rammen, og nordpilen følger vinkelen uten å dekke rutene.'],
  ];
  for (const [angle, id, title, caption] of rotationExamples) {
    await rotateAndFit(page, angle);
    map = await save(page);
    if (angle === 0) maps.set('demo-single', { ...structuredClone(map), id: 'demo-single' });
    await capture(page, id, title, caption, map);
    await exportSingle(page, id, title, map);
  }

  await rotateAndFit(page, 0);
  await details(page, 'Nordretning og nøyaktig plassering', true);
  await toggle(page, 'Vis N, E, S og W i retningsfeltet', true);
  await details(page, 'Nordretning og nøyaktig plassering', false);
  map = await save(page);
  await capture(page, '07-enkeltkart-med-retningsbokstaver', 'Valgfritt retningsfelt med N, E, S og W', 'Retningsbokstavene vises sammen med nordpilen i det reserverte feltet under kartet.', map);
  await exportSingle(page, '07-enkeltkart-med-retningsbokstaver', 'Kart med retningsbokstaver', map);
  await details(page, 'Nordretning og nøyaktig plassering', true);
  await toggle(page, 'Vis N, E, S og W i retningsfeltet', false);
  await details(page, 'Nordretning og nøyaktig plassering', false);

  for (const [side, value] of Object.entries(customColors)) await colorInput(page, side, value);
  map = await save(page);
  assert.deepEqual(map.referenceColors, customColors);
  await capture(page, '08-enkeltkart-egendefinerte-farger', 'Egendefinerte farger – eksempel', 'Alle fire rammesidene kan få egne farger. Her er øvre kant blå, høyre gul, nedre lilla og venstre turkis.', map);
  await exportSingle(page, '08-enkeltkart-egendefinerte-farger', 'Kart med egendefinerte farger', map);
  await page.getByRole('button', { name: 'Bruk standardfarger', exact: true }).click();

  await page.getByRole('button', { name: '3 × 2', exact: true }).click();
  await page.getByTestId('sheet-map-5').waitFor();
  const names = ['Hovedscene', 'Inngang', 'Servering', 'Sanitet', 'Publikumsfelt', 'Backstage'];
  for (let index = 0; index < names.length; index++) {
    await page.getByLabel('Endringene gjelder', { exact: true }).selectOption(String(index));
    await page.getByLabel('Navn på valgt del', { exact: true }).fill(names[index]);
  }
  await page.getByLabel('Endringene gjelder', { exact: true }).selectOption('all');
  await toggle(page, 'Fargede referansekanter', false);
  await page.getByRole('button', { name: 'Tilpass visning', exact: true }).click();
  map = await save(page);
  await capture(page, '09-seks-kartdeler-uten-farger', 'Seks kartdeler uten referansefarger', 'Kartet er delt i tre kolonner og to rader. Hver del har en egen nordpil utenfor rutenettet, og koordinatene fortsetter mellom delene.', map);

  await toggle(page, 'Fargede referansekanter', true);
  await page.getByLabel('Endringene gjelder', { exact: true }).selectOption('5');
  await number(page, 'Rotasjon (grader)', 90);
  await details(page, 'Nordretning og nøyaktig plassering', true);
  // Keep the Backstage source area centred while rotating it independently.
  const backstage = (await readGridSheets(page)).find(sheet => sheet.index === 5);
  const dx = backstage.x + backstage.width / 2 - 1601 / 2;
  const dy = backstage.y + backstage.height / 2 - 1003 / 2;
  await number(page, 'Forskyvning X (px)', dx + dy);
  await number(page, 'Forskyvning Y (px)', dy - dx);
  await details(page, 'Nordretning og nøyaktig plassering', false);
  await page.getByLabel('Endringene gjelder', { exact: true }).selectOption('all');
  await page.getByRole('button', { name: 'Tilpass visning', exact: true }).click();
  map = await save(page);
  await capture(page, '10-seks-kartdeler-med-farger', 'Seks kartdeler med referansefarger', 'Hver del har farger på rammen og et eget retningsfelt. Backstage er rotert 90° og plassert separat; de fem andre delene beholder nord opp.', map);
  const archive = await download(page, names);
  const zipName = 'eksport-seks-kartdeler.zip';
  fs.writeFileSync(path.join(outputDir, zipName), archive.bytes);
  const zip = await JSZip.loadAsync(archive.bytes);
  const entries = Object.values(zip.files).filter(entry => !entry.dir).sort((a, b) => a.name.localeCompare(b.name));
  assert.equal(entries.length, 6, 'six selected sheets produce six actual PNGs');
  const exportTextGroups = groupCanvasText(archive.textCalls);
  assert.equal(exportTextGroups.length, 6);
  for (let index = 0; index < entries.length; index++) {
    const bytes = await entries[index].async('nodebuffer');
    const file = `eksport-kartdel-${String(index + 1).padStart(2, '0')}.png`;
    fs.writeFileSync(path.join(outputDir, file), bytes);
    const pixelChecks = await verifyExport(page, bytes, map, index, exportTextGroups[index]);
    manifest.exports.push({ file, title: names[index], screenshotId: '10-seks-kartdeler-med-farger', dimensions: pngSize(bytes), sliceIndex: index, variant: variant(map), pixelChecks, originalFilename: entries[index].name });
  }
  manifest.archives.push({ file: zipName, title: 'Alle seks kartdeler', imageCount: 6, originalFilename: archive.originalFilename });
  manifest.items.find(item => item.id === '10-seks-kartdeler-med-farger').exportFile = zipName;
  maps.set('demo-six', { ...structuredClone(map), id: 'demo-six', shared: true });
  writeManifest();

  const viewerContext = await browser.newContext({ viewport: { width: 1600, height: 1100 }, locale: 'nb-NO', timezoneId: 'Europe/Oslo' });
  await mockContext(viewerContext, false);
  const viewer = await viewerContext.newPage(); watch(viewer);
  await viewer.goto(`${base}/map/demo-six?slice=6`, { waitUntil: 'domcontentloaded' });
  await viewer.getByTestId('sheet-map-5').waitFor();
  assert.equal(await viewer.locator('[data-sheet-index]').count(), 1);
  await capture(viewer, '11-delt-kart-backstage', 'Delt kart åpnet direkte på Backstage', 'En delt lenke åpner riktig kartdel. Backstage beholder sine koordinater, sin rotasjon på 90°, referansefargene og nordpilen utenfor kartet.', map);

  const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'nb-NO', timezoneId: 'Europe/Oslo' });
  await mockContext(mobileContext);
  const mobile = await mobileContext.newPage(); watch(mobile);
  await mobile.goto(`${base}/?edit=demo-single`, { waitUntil: 'domcontentloaded' });
  await mobile.getByTestId('sheet-map-0').waitFor();
  await capture(mobile, '12-mobil-med-referansefarger', 'Fargede referansekanter på mobil', 'Mobilvisning av et enkelt kart med nord opp. Nordpilen har eget felt, og tilpassing, lagring og deling ligger i mobilmenyen.', maps.get('demo-single'));

  assert.deepEqual(errors, [], 'no unhandled browser errors');
  assert.deepEqual(unexpectedApis, [], 'no unmocked API actions');
  assert.equal(manifest.screenshots.length, 12);
  assert.equal(manifest.exports.length, 14);
  manifest.checks = { screenshotCount: 12, pngExportCount: 14, zipCount: 1, northArrowsOutsideGrid: true, frameColorsRemainFixed: true,
    consecutiveRowsAcrossSeams: true, consecutiveColumnsAcrossSeams: true, completeMapCoverage: true, axisLabelsDoNotOverlap: true, exportedAxisIdsMatch: true,
    horizontalOverflow: false, unhandledBrowserErrors: errors, unexpectedApis, apiMode: 'mocked', rendering: 'real browser and application canvas export' };
  manifest.completedAt = new Date().toISOString();
  fs.rmSync(path.join(outputDir, 'capture-failure.png'), { force: true });
  writeManifest();
  console.log(`COMPLETE: 12 screenshots, 14 actual PNG exports and one six-sheet ZIP in ${outputDir}`);
})().catch(async error => {
  console.error(error);
  manifest.checks = { failed: true, error: error.message, unhandledBrowserErrors: errors, unexpectedApis };
  try { writeManifest(); } catch {}
  if (browser) for (const context of browser.contexts()) for (const page of context.pages()) {
    try { await page.screenshot({ path: path.join(outputDir, 'capture-failure.png'), style: 'nextjs-portal { display: none !important; }' }); } catch {}
  }
  console.error(serverLog.slice(-5000)); process.exitCode = 1;
}).finally(async () => { await browser?.close(); try { process.kill(-server.pid, 'SIGTERM'); } catch {} });
