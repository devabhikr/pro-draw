/** Simple screen: tools a draw-and-colour video does not need are hidden until "All tools" is switched on. */
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
const SHOTS = process.env.SHOTS; // folder for phone screenshots (optional)
(async () => {
  const browser = await chromium.launch();
  const errors = [];

  // Computer size.
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(BASE);
  await page.waitForSelector('.left-tools');
  const tools = () => page.$$eval('.left-tools .tool-btn', (b) => b.map((x) => x.getAttribute('aria-label')));
  let t = await tools();
  for (const hidden of ['Move', 'Pencil', 'Brush', 'Eraser', 'Gradient', 'Eyedropper']) assert.ok(!t.some((x) => x.startsWith(hidden)), `${hidden} hidden: ${t}`);
  assert.ok(t.includes('Select') && t.some((x) => x.startsWith('Fill')), `Select and Fill shown: ${t}`);
  assert.ok(t.includes('Hand'), `Hand (move the canvas) shown: ${t}`);
  assert.equal(await page.locator('.style-swatches').count(), 0, 'colour squares hidden');
  assert.equal(await page.locator('[title="Settings"]').count(), 0, 'Settings hidden');
  assert.equal(await page.locator('[title^="Keyboard shortcuts"]').count(), 0, 'Shortcuts hidden');
  assert.equal(await page.locator('.ruler-corner').count(), 0, 'rulers hidden');
  assert.equal(await page.locator('[title="Frames per second"]').count(), 0, 'fps hidden');
  assert.equal(await page.locator('[title="Add painting layer"]').count(), 0, 'painting layer hidden');
  assert.equal(await page.locator('[title="Merge down into the layer below"]').count(), 0, 'merge hidden');
  assert.equal(await page.locator('[title="Move layer up"]').count(), 1, 'layer up stays');
  // Right-click menu does nothing.
  const ws = await page.locator('.workspace').boundingBox();
  await page.mouse.click(ws.x + ws.width / 2, ws.y + ws.height / 2, { button: 'right' });
  assert.equal(await page.locator('.context-menu').count(), 0, 'no right-click menu');
  // Export: no SVG; video: no WebM.
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const fmts = await page.$$eval('.modal .seg button', (b) => b.map((x) => x.textContent.trim()));
  assert.ok(!fmts.includes('SVG') && fmts.includes('PNG') && fmts.includes('Video'), `export formats ${fmts}`);
  await page.keyboard.press('Escape');

  // Switch all tools on: everything is back, and it is remembered.
  await page.getByTestId('all-tools').click();
  t = await tools();
  assert.ok(t.length >= 16 && t.includes('Brush'), `all tools back: ${t}`);
  assert.equal(await page.locator('[title="Settings"]').count(), 1, 'Settings back');
  assert.equal(await page.locator('[title="Frames per second"]').count(), 1, 'fps back');
  await page.waitForTimeout(400);
  await page.reload();
  await page.waitForSelector('.left-tools');
  assert.ok((await tools()).includes('Brush'), 'switch remembered after reload');
  await page.getByTestId('all-tools').click();
  await page.close();

  // Phone.
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  const phone = await ctx.newPage();
  phone.on('pageerror', (e) => errors.push(String(e)));
  await phone.goto(BASE);
  await phone.waitForSelector('.app.mobile .workspace');
  await phone.waitForTimeout(500);
  const vw = phone.viewportSize().width;
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth), vw, 'phone page fits');
  assert.ok(await phone.getByTestId('all-tools').isVisible(), 'switch visible on phone');
  if (SHOTS) await phone.screenshot({ path: `${SHOTS}/phone-simple.png` });
  // Hand on phone: one finger drag moves the canvas.
  const hand = phone.locator('.left-tools .tool-btn[aria-label="Hand"]');
  assert.ok(await hand.isVisible(), 'Hand visible on phone');
  await hand.tap();
  const paper = () => phone.locator('.workspace .layer-svg').first().boundingBox();
  const before = await paper();
  const box = await phone.locator('.workspace').boundingBox();
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const cdp = await ctx.newCDPSession(phone);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await touch('touchStart', cx, cy);
  for (let i = 1; i <= 6; i++) await touch('touchMove', cx + i * 10, cy + i * 8);
  await touch('touchEnd');
  await phone.waitForTimeout(200);
  const after = await paper();
  assert.ok(Math.abs(after.x - before.x - 60) < 3 && Math.abs(after.y - before.y - 48) < 3, `canvas moved by finger: ${before.x},${before.y} -> ${after.x},${after.y}`);
  await phone.getByTestId('all-tools').click();
  await phone.waitForTimeout(300);
  if (SHOTS) await phone.screenshot({ path: `${SHOTS}/phone-all-tools.png` });

  assert.deepEqual(errors, []);
  await browser.close();
  console.log('simple-mode smoke: OK');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
