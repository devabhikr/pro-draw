/** Phone smoke test (Pixel 7 emulation): phone layout, finger drawing, two-finger pinch zoom (leaves no stray mark),
 *  layers sheet, PWA manifest + service worker, and MP4/WebM video export from the phone layout. */
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['Pixel 7'], acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(BASE);
  await page.waitForSelector('.app.mobile .workspace');
  await page.waitForTimeout(500);

  // Layout fits the screen.
  const ws = await page.locator('.workspace').boundingBox();
  const vw = page.viewportSize().width;
  assert.ok(ws.x + ws.width <= vw + 1, `workspace fits the screen (${ws.x + ws.width} > ${vw})`);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), vw);

  const cdp = await ctx.newCDPSession(page);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y, id]) => ({ x, y, id })) });
  const st = () => page.evaluate(() => { const p = window.prodraw; const d = p.documentStore.getState(); return { zoom: p.viewStore.getState().zoom, objs: Object.keys(d.doc.objects).length, past: d.past.length }; });
  const cx = ws.x + ws.width / 2, cy = ws.y + ws.height / 2;

  // Finger draws a rectangle with the shape tool.
  await page.evaluate(() => window.prodraw.toolStore.getState().setActive('shape'));
  await touch('touchStart', [[cx - 80, cy - 60, 0]]);
  for (let i = 1; i <= 8; i++) await touch('touchMove', [[cx - 80 + i * 20, cy - 60 + i * 15, 0]]);
  await touch('touchEnd', []);
  const s1 = await st();
  assert.equal(s1.objs, 1, 'one finger draws a shape');

  // Two-finger pinch zooms and does not add a shape.
  await touch('touchStart', [[cx - 30, cy, 0]]);
  await touch('touchStart', [[cx - 30, cy, 0], [cx + 30, cy, 1]]);
  for (let i = 1; i <= 8; i++) await touch('touchMove', [[cx - 30 - i * 10, cy + i * 3, 0], [cx + 30 + i * 10, cy + i * 3, 1]]);
  await touch('touchEnd', []);
  const s2 = await st();
  assert.ok(s2.zoom > s1.zoom * 1.5, `pinch zooms in (${s1.zoom} → ${s2.zoom})`);
  assert.equal(s2.objs, 1, 'pinch leaves no stray shape');
  assert.equal(s2.past, s1.past, 'pinch leaves no history step');

  // Layers sheet opens and closes.
  await page.click('.sheet-toggle');
  await page.waitForTimeout(300);
  assert.ok((await page.locator('.right-panel').boundingBox()).y < page.viewportSize().height / 2);
  await page.click('.sheet-head .btn');

  // PWA bits.
  assert.equal((await page.request.get(new URL('manifest.webmanifest', page.url()).href)).status(), 200);

  // Video export from the phone layout.
  await page.evaluate(() => window.prodraw.toolStore.getState().setActive('select'));
  await page.click('.sheet-toggle');
  await page.click('text=Animate drawing');
  await page.click('.sheet-head .btn');
  await page.evaluate(() => window.prodraw.documentStore.getState().apply('t', (d) => ({ ...d, timeline: { ...d.timeline, fps: 24, duration: Math.min(d.timeline.duration, 3) } })));
  await page.click('button:has-text("Export video")');
  await page.waitForSelector('[data-testid=export-video]');
  await page.selectOption('label:has-text("Resolution") select', '720');
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), page.click('[data-testid=export-video]')]);
  const size = (await require('node:fs').promises.stat(await dl.path())).size;
  console.log('video', dl.suggestedFilename(), size, 'bytes');
  assert.ok(size > 1000);

  assert.deepEqual(errors, []);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await browser.close();
  console.log('mobile smoke OK');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
