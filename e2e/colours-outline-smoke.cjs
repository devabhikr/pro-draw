/**
 * Colours mode on a picture with thick black outlines (original test butterfly,
 * e2e/fixtures/cartoon-butterfly.svg): each outline must become ONE line along its
 * middle (like Cartoon), never two thin edges with a white gap between.
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  // This test uses tools that are hidden until "All tools" is on.
  await page.addInitScript(() => localStorage.setItem('prodraw.prefs.v1', JSON.stringify({ ...JSON.parse(localStorage.getItem('prodraw.prefs.v1') || '{}'), allTools: true })));
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(BASE);
  await page.waitForSelector('.workspace');
  await page.waitForTimeout(400);
  const svg = fs.readFileSync(path.join(__dirname, 'fixtures/cartoon-butterfly.svg'), 'utf8');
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
  await page.setInputFiles('[data-testid=import-image]', { name: 'butterfly.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });
  await page.waitForTimeout(800);
  await page.click('text=Trace image…');
  await page.waitForSelector('.trace-controls .seg button.active:has-text("Cartoon")');
  await page.click('.trace-controls .seg button:has-text("Colours")');
  await page.waitForSelector('text=each outline becomes one line', { timeout: 30000 });
  await page.waitForFunction(() => /Create [1-9]/.test(document.querySelector('.modal footer .btn.primary')?.textContent || ''), null, { timeout: 30000 });
  const stats = await page.textContent('.trace-stats');
  console.log('stats', stats);
  await page.screenshot({ path: 'e2e/colours-outline-dialog.png' });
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
  assert.ok(info.lines >= 10, `outlines are lines (got ${info.lines})`);
  assert.ok(info.fills.length >= 10, `areas are colours (got ${info.fills.length})`);
  // No black ring shapes (the two-edge look).
  assert.ok(!info.fills.some((c) => /^#(1[0-9a-f]){3}$/i.test(c) || c === '#111111'), 'no black outline shapes');
  await page.screenshot({ path: 'e2e/colours-outline-result.png' });
  assert.deepEqual(errors, []);
  console.log('colours outline smoke: OK');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
