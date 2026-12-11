/* Optional browser smoke test. Requires playwright + a Chromium executable.
 * All external tile/search requests are mocked; this test never downloads map tiles.
 * Run: CHROMIUM_PATH=/path/to/chromium node tests/map-picker.browser.cjs
 */
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');
const { warmNextDevAssets } = require('./browser-grid-checks.cjs');
const port = Number(process.env.MAP_PICKER_TEST_PORT || 3101);
const base = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '--webpack', '--port', String(port), '--hostname', '127.0.0.1'], { env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' }, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
let serverLog = '';
server.stdout.on('data', chunk => { serverLog += chunk; });
server.stderr.on('data', chunk => { serverLog += chunk; });
const user = { id: 'fixture-user', name: 'Karttest', email: 'test@example.invalid' };
const tileSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#dcebd8"/><path d="M0 90H256M140 0V256" stroke="#fff" stroke-width="25"/><path d="M0 90H256M140 0V256" stroke="#b8bbb6" stroke-width="2"/><text x="15" y="60" font-family="sans-serif" font-size="15">Testkart</text></svg>';
let browser;

async function fixtures(page) {
  const state = { tiles: 0, saved: null, errors: [] };
  page.on('pageerror', error => state.errors.push(error.message));
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.hostname === 'tile.openstreetmap.org') {
      state.tiles++;
      return route.fulfill({ status: 200, contentType: 'image/svg+xml', headers: { 'access-control-allow-origin': '*' }, body: tileSvg });
    }
    if (url.hostname === 'ws.geonorge.no') return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ adresser: [{ adressetekst: 'Storgata 1', postnummer: '0182', poststed: 'Oslo', representasjonspunkt: { lat: 59.914, lon: 10.75 } }] }) });
    if (url.hostname === 'api.kartverket.no') return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ navn: [{ 'skrivemåte': 'Frognerparken', navneobjekttype: 'Park', kommuner: [{ kommunenavn: 'Oslo' }], representasjonspunkt: { nord: 59.92569, 'øst': 10.70478 } }] }) });
    if (url.hostname !== '127.0.0.1') return route.abort();
    if (url.pathname === '/api/auth/me') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user }) });
    if (url.pathname === '/api/grid-maps/fixture-map') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...state.saved, id: 'fixture-map', userId: user.id }) });
    if (url.pathname === '/api/grid-maps' && route.request().method() === 'POST') {
      state.saved = route.request().postDataJSON();
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...state.saved, id: 'fixture-map', userId: user.id }) });
    }
    return route.continue();
  });
  return state;
}

async function readyToImport(page) {
  const button = page.getByRole('button', { name: 'Bruk dette kartutsnittet', exact: true });
  await button.waitFor({ timeout: 20000 });
  await page.waitForFunction(() => Array.from(document.querySelectorAll('button')).some(button => button.textContent === 'Bruk dette kartutsnittet' && !button.disabled));
  return button;
}

(async () => {
  let ready = false;
  for (let i = 0; i < 90; i++) {
    if (serverLog.includes('Ready in')) { ready = true; break; }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  if (!ready) throw new Error(`Dev server failed: ${serverLog}`);
  await warmNextDevAssets(base);
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  // The webpack dev server can truncate large gzip chunk responses; use identity
  // encoding here as in the editor regression test.
  await page.context().setExtraHTTPHeaders({ 'Accept-Encoding': 'identity' });
  const state = await fixtures(page);
  const authenticated = page.waitForResponse(response => response.url().endsWith('/api/auth/me'));
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await authenticated;
  await page.getByRole('button', { name: 'Søk i kart', exact: true }).click();

  await readyToImport(page);
  await page.getByLabel('Adresse eller stedsnavn', { exact: true }).fill('Frognerparken');
  await page.getByRole('button', { name: 'Søk', exact: true }).click();
  await page.getByRole('button', { name: 'Frognerparken Park · Oslo', exact: true }).click();
  await readyToImport(page);
  const region = page.getByRole('region', { name: /^Kartutsnitt/ });
  await region.focus();
  await page.keyboard.press('+');
  await readyToImport(page);
  await page.getByRole('button', { name: 'Tegn utsnitt', exact: true }).click();
  const area = await region.boundingBox();
  const tileCount = state.tiles;
  await page.mouse.move(area.x + 300, area.y + 200);
  await page.mouse.down();
  await page.mouse.move(area.x + 100, area.y + 50);
  await page.mouse.move(area.x + 600, area.y + 400);
  await page.mouse.up();
  const selected = await page.getByText('Valgt område', { exact: true }).locator('..').evaluate(element => ({ x: parseFloat(element.style.left), y: parseFloat(element.style.top), width: parseFloat(element.style.width), height: parseFloat(element.style.height) }));
  assert.deepEqual(selected, { x: 300, y: 200, width: 300, height: 200 });
  const margin = await page.getByTestId('capture-margin').evaluate(element => ({ x: parseFloat(element.style.left), y: parseFloat(element.style.top), width: parseFloat(element.style.width), height: parseFloat(element.style.height) }));
  assert.deepEqual(margin, { x: 240, y: 160, width: 420, height: 280 });
  assert.equal(state.tiles, tileCount, 'selecting must not fetch other map tiles');
  if (process.env.MAP_PICKER_SCREENSHOT_DIR) { require('node:fs').mkdirSync(process.env.MAP_PICKER_SCREENSHOT_DIR, { recursive: true }); await page.screenshot({ style: 'nextjs-portal { display: none !important; }', path: `${process.env.MAP_PICKER_SCREENSHOT_DIR}/gridmapper-map-picker.png` }); }
  await (await readyToImport(page)).click();
  await page.getByTestId('sheet-map-0').waitFor();
  const image = page.getByTestId('sheet-map-0').locator('image');
  assert.equal(await image.getAttribute('width'), '420');
  assert.equal(await image.getAttribute('height'), '280');
  const rotationInput = page.getByLabel('Rotasjon (grader)', { exact: true }).first();
  await rotationInput.fill('10');
  await rotationInput.press('Enter');
  await page.waitForFunction(() => {
    const transform = document.querySelector('[data-testid="sheet-map-0"] image')?.getAttribute('transform') || '';
    const parts = transform.replace(/^matrix\(/, '').replace(/\)$/, '').split(/[ ,]+/).map(Number);
    return parts.length === 6 && Math.abs(parts[1]) > .2;
  });
  const coveredCorners = await page.evaluate(async () => {
    const svg = document.querySelector('[data-testid="sheet-map-0"]');
    if (!(svg instanceof SVGSVGElement)) return { error: 'missing svg' };
    let markup = new XMLSerializer().serializeToString(svg);
    if (!markup.includes('xmlns=')) markup = markup.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
    const raster = new Image();
    raster.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
    await raster.decode();
    const width = Number(svg.getAttribute('width'));
    const height = Number(svg.getAttribute('height'));
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const context = canvas.getContext('2d');
    context.drawImage(raster, 0, 0, width, height);
    const points = [[5, 5], [width - 6, 5], [5, height - 6], [width - 6, height - 6]];
    return points.map(([x, y]) => Array.from(context.getImageData(x, y, 1, 1).data));
  });
  assert.equal(coveredCorners.error, undefined);
  assert.ok(coveredCorners.every(pixel => pixel[0] < 245 || pixel[1] < 245 || pixel[2] < 245), `rotated import leaves no blank map corners: ${JSON.stringify(coveredCorners)}`);
  await page.getByRole('button', { name: /^(Lagre|Save)/ }).first().click();
  await page.waitForFunction(() => document.body.innerText.includes('Lagret') || document.body.innerText.includes('lagret'));
  assert.ok(state.saved, 'map must be saved through API');
  assert.deepEqual(state.saved.imageDimensions, { width: 420, height: 280 });
  assert.ok(state.saved.imageZoom > 1.34 && state.saved.imageZoom < 1.36, `selected area starts zoomed inside its adjustment margin: ${state.saved.imageZoom}`);
  assert.equal(state.saved.cellSize, 18, 'initial grid density matches the zoomed selected area');
  assert.equal(state.saved.imageRotation, 10, 'small straightening rotation is saved');
  assert.equal(state.saved.northOffset, 0);
  assert.equal(state.saved.mapSource.provider, 'openstreetmap');
  assert.match(state.saved.mapSource.attribution, /OpenStreetMap/);
  assert.equal(state.saved.mapSource.locationName, 'Frognerparken');
  assert.ok(state.saved.mapSource.bounds.north > state.saved.mapSource.bounds.south);
  const untouchedBottomPixels = await page.evaluate(async src => {
    const image = new Image(); image.src = src; await image.decode();
    const canvas = document.createElement('canvas'); canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d'); context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, canvas.height - 12, canvas.width, 12).data;
    let count = 0;
    for (let index = 0; index < pixels.length; index += 4) if (pixels[index] === 220 && pixels[index + 1] === 235 && pixels[index + 2] === 216) count++;
    return count;
  }, state.saved.imageSrc);
  assert.ok(untouchedBottomPixels > 100, `imported crop keeps original bottom-edge pixels, found ${untouchedBottomPixels}`);
  assert.deepEqual(state.errors, []);
  if (process.env.MAP_PICKER_SCREENSHOT_DIR) await page.screenshot({ style: 'nextjs-portal { display: none !important; }', path: `${process.env.MAP_PICKER_SCREENSHOT_DIR}/gridmapper-editor.png` });
  console.log('PASS desktop: address/place results, keyboard zoom, immutable selection, expanded crop dimensions, north/source metadata, save');

  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const mobileState = await fixtures(mobile);
  const mobileAuthenticated = mobile.waitForResponse(response => response.url().endsWith('/api/auth/me'));
  await mobile.goto(base, { waitUntil: 'domcontentloaded' });
  await mobileAuthenticated;
  await mobile.getByRole('button', { name: 'Søk i kart', exact: true }).click();
  await readyToImport(mobile);
  let mapSize = await mobile.getByRole('region', { name: /^Kartutsnitt/ }).boundingBox();
  assert.ok(mapSize.height >= 140, `usable mobile map height: ${mapSize.height}`);
  const dialogFits = await mobile.getByRole('dialog').evaluate(element => element.scrollWidth <= element.clientWidth + 1);
  assert.equal(dialogFits, true, 'mobile dialog must not overflow horizontally');
  await mobile.setViewportSize({ width: 844, height: 390 });
  await readyToImport(mobile);
  await mobile.waitForFunction(() => {
    const element = [...document.querySelectorAll('[role="region"]')].find(node => node.getAttribute('aria-label')?.startsWith('Kartutsnitt'));
    return element && element.getBoundingClientRect().width > 600;
  }, null, { timeout: 5000 });
  mapSize = await mobile.getByRole('region', { name: /^Kartutsnitt/ }).boundingBox();
  assert.ok(mapSize.width > 600, `usable landscape map width: ${mapSize.width}`);
  assert.ok(mapSize.height >= 100, `usable landscape map height: ${mapSize.height}`);
  if (process.env.MAP_PICKER_SCREENSHOT_DIR) await mobile.screenshot({ style: 'nextjs-portal { display: none !important; }', path: `${process.env.MAP_PICKER_SCREENSHOT_DIR}/gridmapper-map-picker-mobile.png` });
  await mobile.keyboard.press('Escape');
  await mobile.getByRole('dialog').waitFor({ state: 'hidden' });
  assert.deepEqual(mobileState.errors, []);
  console.log('PASS mobile: responsive map, resize, import readiness, Escape');
})().catch(error => { console.error(error); console.error(serverLog.slice(-7000)); process.exitCode = 1; }).finally(async () => { await browser?.close(); try { process.kill(-server.pid, 'SIGTERM'); } catch {} });
