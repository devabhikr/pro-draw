/**
 * Cartoon trace of a simple house (original test picture, e2e/fixtures/cartoon-house.svg):
 * about one colour shape per part (bricks, roof and chimney are not dozens of pieces),
 * lines kept as lines, no black blobs.
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(BASE);
  await page.waitForSelector('.workspace');
  await page.waitForTimeout(400);
  const svg = fs.readFileSync(path.join(__dirname, 'fixtures/cartoon-house.svg'), 'utf8');
  const b64 = await page.evaluate(async (svg) => {
    const im = new Image();
    im.src = 'data:image/svg+xml;base64,' + btoa(svg);
    await im.decode();
    const c = document.createElement('canvas');
    c.width = 800;
    c.height = 800;
    c.getContext('2d').drawImage(im, 0, 0);
    return c.toDataURL('image/png').split(',')[1];
  }, svg);
  await page.setInputFiles('[data-testid=import-image]', { name: 'house.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });
  await page.waitForTimeout(800);
  await page.click('text=Trace image…');
  await page.waitForSelector('.trace-controls .seg button.active:has-text("Cartoon")');
  await page.waitForFunction(() => /Create [1-9]/.test(document.querySelector('.modal footer .btn.primary')?.textContent || ''), null, { timeout: 30000 });
  const stats = await page.textContent('.trace-stats');
  console.log('stats', stats);
  await page.screenshot({ path: 'e2e/house-trace-dialog.png' });
  await page.click('.modal footer .btn.primary');
  await page.waitForTimeout(400);
  const info = await page.evaluate(() => {
    const d = window.prodraw.documentStore.getState().doc;
    const top = d.layers[d.layerOrder[d.layerOrder.length - 1]];
    const below = d.layers[d.layerOrder[d.layerOrder.length - 2]];
    const fills = below.objectIds.map((id) => d.objects[id].fill.color);
    return { lines: top.objectIds.length, fills };
  });
  console.log('lines', info.lines, 'colour shapes', info.fills.length, [...new Set(info.fills)].join(' '));
  // Before: 38 colour shapes (every brick and pane its own shape). Now about one per part.
  assert.ok(info.fills.length <= 20, `few colour shapes (got ${info.fills.length})`);
  assert.ok(info.fills.length >= 8, `every part still has a colour (got ${info.fills.length})`);
  assert.ok(!info.fills.some((c) => /^#(1[0-9a-f]){3}$/i.test(c)), 'no black blobs');
  assert.ok(info.lines >= 30, `lines kept (got ${info.lines})`);
  await page.screenshot({ path: 'e2e/house-trace-result.png' });
  assert.deepEqual(errors, []);
  console.log('house trace smoke: OK');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
