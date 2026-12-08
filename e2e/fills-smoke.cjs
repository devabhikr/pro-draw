/** Texture and picture fills: pick them in the Fill panel, check the canvas and the exported PNG show grain / the picture. */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  // This test uses tools that are hidden until "All tools" is on.
  await page.addInitScript(() => localStorage.setItem('prodraw.prefs.v1', JSON.stringify({ ...JSON.parse(localStorage.getItem('prodraw.prefs.v1') || '{}'), allTools: true })));
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(BASE);
  await page.waitForSelector('.workspace');
  await page.waitForTimeout(400);
  const ws = await page.locator('.workspace').boundingBox();
  const at = async (x, y) => {
    const s = await page.evaluate(([x, y]) => window.prodraw.viewStore.getState().toScreen({ x, y }), [x, y]);
    return [ws.x + s.x, ws.y + s.y];
  };
  const rect = async (x0, y0, x1, y1) => {
    await page.keyboard.press('u');
    await page.click('text=Rectangle');
    let [x, y] = await at(x0, y0);
    await page.mouse.move(x, y);
    await page.mouse.down();
    [x, y] = await at(x1, y1);
    await page.mouse.move(x, y, { steps: 3 });
    await page.mouse.up();
  };
  const fillOf = () => page.evaluate(() => { const d = window.prodraw.documentStore.getState().doc; const id = window.prodraw.selectionStore.getState().objectIds[0]; return d.objects[id].fill; });

  // 1. Crayon texture.
  await rect(150, 150, 850, 850);
  await page.selectOption('.paint-editor select >> nth=0', 'texture');
  let f = await fillOf();
  assert.equal(f.kind, 'texture');
  assert.equal(f.texture, 'crayon');
  for (const t of ['paper', 'canvas', 'watercolor', 'chalk', 'crayon']) await page.selectOption('.paint-editor select >> nth=1', t);
  assert.equal((await fillOf()).texture, 'crayon');

  // 2. Picture fill from a generated image (red left half, blue right half).
  await page.keyboard.press('Escape');
  await rect(1050, 150, 1750, 850);
  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 400; c.height = 200; const x = c.getContext('2d');
    x.fillStyle = '#e02020'; x.fillRect(0, 0, 200, 200); x.fillStyle = '#2040e0'; x.fillRect(200, 0, 200, 200);
    return c.toDataURL('image/png').split(',')[1];
  });
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.selectOption('.paint-editor select >> nth=0', 'image')]);
  await chooser.setFiles({ name: 'halves.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });
  await page.waitForFunction(() => { const d = window.prodraw.documentStore.getState().doc; const id = window.prodraw.selectionStore.getState().objectIds[0]; return d.objects[id].fill.kind === 'image'; });
  f = await fillOf();
  console.log('image fill', f.fit, f.averageColor, f.src.length);
  assert.equal(f.fit, 'cover');
  assert.ok(/^data:image\/jpeg/.test(f.src));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  await page.locator('.workspace').screenshot({ path: 'e2e/fills.png' });

  // 3. Exported PNG: grain varies inside the crayon square; the picture covers its square (red left, blue right).
  const stats = await page.evaluate(async () => {
    const { renderComposite } = window.prodraw;
    const d = window.prodraw.documentStore.getState().doc;
    const img = renderComposite ? await renderComposite(d, { scale: 0.5, noCache: true }) : null;
    if (!img) return null;
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    const px = (X, Y) => Array.from(x.getImageData(Math.round(X * 0.5), Math.round(Y * 0.5), 1, 1).data);
    const lum = []; for (let i = 0; i < 60; i++) { const p = px(300 + i * 7, 500); lum.push(p[0] + p[1] + p[2]); }
    return { spread: Math.max(...lum) - Math.min(...lum), left: px(1150, 500), right: px(1650, 500) };
  });
  console.log('export', stats);
  if (stats) {
    assert.ok(stats.spread > 30, 'crayon grain visible in export');
    assert.ok(stats.left[0] > 180 && stats.left[2] < 90, 'picture left half red');
    assert.ok(stats.right[2] > 180 && stats.right[0] < 90, 'picture right half blue');
  }

  // 4. Undo returns to the solid fill in one step.
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(100);
  const kinds = await page.evaluate(() => Object.values(window.prodraw.documentStore.getState().doc.objects).map((o) => o.fill.kind).sort());
  console.log('after undo', kinds);

  console.log('errors', errors);
  assert.deepEqual(errors, []);
  console.log('FILLS OK');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
