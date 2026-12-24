/**
 * Draw numbers in the Layers panel: trace the test butterfly, then check that each
 * shape row in Layers shows the same number as the Order list (Draw & colour panel),
 * and that the numbers follow when the order changes.
 * Saves e2e/layer-order-num.png.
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
  await page.waitForFunction(() => /Create [1-9]/.test(document.querySelector('.modal footer .btn.primary')?.textContent || ''), null, { timeout: 30000 });
  await page.click('.modal footer .btn.primary');
  await page.waitForTimeout(400);

  // Pick the Lines layer (the one without a palette).
  const lines = await page.evaluate(() => {
    const { documentStore, selectionStore } = window.prodraw;
    const d = documentStore.getState().doc;
    const id = d.layerOrder.find((id) => d.layers[id].drawAnim && !d.layers[id].drawAnim.palette);
    selectionStore.setState({ activeLayerId: id, objectIds: [] });
    return id;
  });
  assert.ok(lines, 'lines layer');
  await page.waitForTimeout(300);

  // Name → number, from the Order list and from the Layers panel.
  const read = () =>
    page.evaluate((lid) => {
      const order = {};
      document.querySelectorAll('.order-list li').forEach((li) => (order[li.querySelector('.order-name').textContent] = +li.querySelector('.order-num').textContent));
      const layers = {};
      const block = document.querySelector(`[data-layer-row="${lid}"]`).parentElement;
      block.querySelectorAll('.object-row').forEach((r) => (layers[r.querySelector('.obj-name').textContent] = +(r.querySelector('.obj-num')?.textContent || 0)));
      return { order, layers };
    }, lines);
  const check = async (label) => {
    const { order, layers } = await read();
    const names = Object.keys(order);
    assert.ok(names.length > 3, 'order list has shapes');
    for (const n of names) assert.equal(layers[n], order[n], `${label}: ${n} has the same number`);
    console.log(label, names.length, 'shapes match, e.g.', names.slice(0, 4).map((n) => `${n}=${order[n]}`).join(' '));
    return order;
  };
  const before = await check('smart');
  // Change the order: "Layer order". Numbers in Layers must follow.
  const sel = page.locator('select').filter({ has: page.locator('option[value="stack"]') }).first();
  await sel.selectOption('stack');
  await page.waitForTimeout(300);
  const after = await check('layer order');
  assert.notDeepEqual(after, before, 'order changed');
  // In "Layer order", the Layers list (top = last) counts down from the top.
  const { layers } = await read();
  const seq = Object.values(layers);
  assert.deepEqual(seq, seq.slice().sort((a, b) => b - a), 'layer order: numbers count down the Layers list');
  await page.locator('select').filter({ has: page.locator('option[value="stack"]') }).first().selectOption('smart');
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'e2e/layer-order-num.png' });
  assert.deepEqual(errors, []);
  console.log('layer-order-num OK');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
