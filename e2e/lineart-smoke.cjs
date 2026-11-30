/**
 * Line art trace smoke test: a black-line bunny traces into ONE line along the middle
 * of each drawn line (not two edges), the thickness slider sets every line's width,
 * and the "Line thickness" slider in the right panel changes it again after tracing.
 * Set LINEART_IMG to a PNG to trace your own picture.
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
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

  let buffer;
  if (process.env.LINEART_IMG) buffer = fs.readFileSync(process.env.LINEART_IMG);
  else {
    const b64 = await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 500;
      c.height = 800;
      const g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, 500, 800);
      g.strokeStyle = '#111';
      g.lineWidth = 7;
      g.lineCap = 'round';
      const ell = (x, y, rx, ry, r) => {
        g.beginPath();
        g.ellipse(x, y, rx, ry, r, 0, Math.PI * 2);
        g.stroke();
      };
      ell(250, 300, 120, 110, 0);
      ell(250, 560, 140, 170, 0);
      ell(190, 120, 35, 100, -0.1);
      ell(310, 120, 35, 100, 0.1);
      g.lineWidth = 4;
      for (const [x1, y1, x2, y2] of [[100, 310, 200, 320], [100, 340, 200, 330], [400, 310, 300, 320], [400, 340, 300, 330]]) {
        g.beginPath();
        g.moveTo(x1, y1);
        g.lineTo(x2, y2);
        g.stroke();
      }
      return c.toDataURL('image/png').split(',')[1];
    });
    buffer = Buffer.from(b64, 'base64');
  }
  await page.setInputFiles('[data-testid=import-image]', { name: 'bunny.png', mimeType: 'image/png', buffer });
  await page.waitForTimeout(800);
  await page.click('text=Trace image…');
  await page.click('.trace-controls .seg button:has-text("Line art")');
  await page.waitForSelector('text=One line (along the middle, not two edges)');
  // Thickness slider: 6 px.
  const slider = page.locator('.trace-controls label.slider', { hasText: 'Line thickness' }).locator('input');
  await slider.fill('6');
  await page.waitForFunction(() => /Create [1-9]/.test(document.querySelector('.modal footer .btn.primary')?.textContent || ''), null, { timeout: 30000 });
  console.log('stats', await page.textContent('.trace-stats'));
  await page.screenshot({ path: 'e2e/lineart-dialog.png' });
  await page.click('.modal footer .btn.primary');
  await page.waitForTimeout(400);

  const lines = () =>
    page.evaluate(() => {
      const d = window.prodraw.documentStore.getState().doc;
      const top = d.layers[d.layerOrder[d.layerOrder.length - 1]];
      const objs = top.objectIds.map((id) => d.objects[id]);
      return { name: top.name, n: objs.length, open: objs.filter((o) => !o.geometry.closed).length, stroked: objs.every((o) => o.stroke.paint.kind === 'solid' && o.fill.kind === 'none'), widths: [...new Set(objs.map((o) => o.stroke.width))], anim: !!top.drawAnim };
    });
  const a = await lines();
  console.log('after trace', a);
  assert.match(a.name, /^Lines/);
  // 4 ovals + 4 whiskers: about one line each (touching ovals may split at a joint), not two edges each (16+).
  assert.ok(a.n >= 8 && a.n <= 11, 'one line per drawn line');
  assert.ok(a.open >= 4, 'whiskers are open lines');
  assert.ok(a.stroked, 'lines are strokes, not filled outlines');
  assert.deepEqual(a.widths, [6]);
  assert.ok(a.anim, 'draw animation added');

  // Change thickness after tracing.
  const panel = page.locator('.line-thickness input');
  await panel.fill('12');
  await page.waitForTimeout(700);
  const b = await lines();
  console.log('after panel change', b.widths);
  assert.deepEqual(b.widths, [12]);
  await page.screenshot({ path: 'e2e/lineart-after.png' });
  // One undo step brings 6 px back.
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(200);
  assert.deepEqual((await lines()).widths, [6]);

  assert.deepEqual(errors, []);
  console.log('lineart smoke OK');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
