/** Painting smoke test: brush, undo/redo, eraser, paint bucket inside a vector outline, persistence. */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(BASE);
  await page.waitForSelector('.workspace'); await page.waitForTimeout(400);
  const ws = await page.locator('.workspace').boundingBox();
  const at = async (x, y) => { const s = await page.evaluate(([x, y]) => window.prodraw.viewStore.getState().toScreen({ x, y }), [x, y]); return [ws.x + s.x, ws.y + s.y]; };
  const px = (x, y) => page.evaluate(([x, y]) => { const c = document.querySelector('canvas.layer-canvas'); if (!c) return null; return Array.from(c.getContext('2d').getImageData(x, y, 1, 1).data); }, [x, y]);
  const layers = () => page.evaluate(() => { const d = window.prodraw.documentStore.getState().doc; return d.layerOrder.map((id) => d.layers[id].type); });

  // A closed vector circle as the outline (no fill) to bucket-fill inside.
  await page.evaluate(() => window.prodraw.toolStore.setState({ fill: { kind: 'none' } }));
  await page.keyboard.press('u'); await page.click('text=Ellipse');
  let [x, y] = await at(300, 300); await page.mouse.move(x, y); await page.mouse.down(); [x, y] = await at(700, 700); await page.mouse.move(x, y, { steps: 4 }); await page.mouse.up();

  // Brush stroke
  await page.evaluate(() => window.prodraw.toolStore.setState({ fill: { kind: 'solid', color: '#ff0000' } }));
  await page.keyboard.press('b');
  [x, y] = await at(1000, 500); await page.mouse.move(x, y); await page.mouse.down();
  for (let i = 1; i <= 10; i++) { const [a, b] = await at(1000 + i * 40, 500); await page.mouse.move(a, b); }
  await page.mouse.up();
  console.log('layers', await layers());
  assert.deepEqual(await layers(), ['vector', 'raster']);
  let p = await px(1200, 500); console.log('brushed pixel', p); assert.ok(p[3] > 200 && p[0] > 200);
  await page.keyboard.press('Control+z'); p = await px(1200, 500); console.log('after undo', p); assert.equal(p[3], 0);
  await page.keyboard.press('Control+Shift+z'); p = await px(1200, 500); assert.ok(p[3] > 200);

  // Eraser through the middle
  await page.keyboard.press('e');
  [x, y] = await at(1200, 400); await page.mouse.move(x, y); await page.mouse.down(); [x, y] = await at(1200, 600); await page.mouse.move(x, y, { steps: 10 }); await page.mouse.up();
  p = await px(1200, 500); console.log('after erase', p); assert.ok(p[3] < 30);

  // Bucket inside the vector circle on the painting layer
  await page.evaluate(() => window.prodraw.toolStore.setState({ fill: { kind: 'solid', color: '#00aa00' } }));
  await page.keyboard.press('k');
  [x, y] = await at(500, 500); await page.mouse.click(x, y); await page.waitForTimeout(800);
  p = await px(500, 500); console.log('bucket inside', p); assert.ok(p[1] > 150 && p[3] > 200);
  p = await px(200, 200); console.log('bucket outside', p); assert.equal(p[3], 0);

  // Soft brush + airbrush presets render
  await page.keyboard.press('b'); await page.click('.tool-options >> text=Airbrush');
  [x, y] = await at(900, 850); await page.mouse.move(x, y); await page.mouse.down(); await page.waitForTimeout(300); await page.mouse.up();

  await page.keyboard.press('Control+s'); await page.waitForTimeout(800);
  await page.screenshot({ path: 'e2e/paint.png' });
  await page.reload(); await page.waitForSelector('.workspace'); await page.waitForTimeout(1200);
  p = await px(500, 500); console.log('after reload', p); assert.ok(p[1] > 150 && p[3] > 200);
  console.log('errors', JSON.stringify(errors)); assert.deepEqual(errors, []);
  console.log('PAINT OK');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
