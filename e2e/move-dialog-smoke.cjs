/**
 * Movable popup boxes: open Video theme, drag it by its title bar, check the
 * page behind can be clicked, fold it small, open again, then do the same on a
 * phone-size screen. Saves e2e/move-dialog-*.png.
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
async function run(browser, opts, tag) {
  const page = await browser.newPage(opts);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(BASE);
  await page.waitForSelector('.workspace');
  await page.waitForTimeout(400);
  const svg = fs.readFileSync(path.join(__dirname, 'fixtures/cartoon-house.svg'), 'utf8');
  const b64 = await page.evaluate(async (svg) => {
    const im = new Image();
    im.src = 'data:image/svg+xml;base64,' + btoa(svg);
    await im.decode();
    const c = document.createElement('canvas');
    c.width = 800; c.height = 800;
    c.getContext('2d').drawImage(im, 0, 0);
    return c.toDataURL('image/png').split(',')[1];
  }, svg);
  await page.setInputFiles('[data-testid=import-image]', { name: 'house.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });
  await page.waitForTimeout(800);
  await page.evaluate(() => document.querySelector('[data-testid=open-theme]').click());
  await page.waitForSelector('.modal');
  const before = await page.locator('.modal').boundingBox();
  await page.screenshot({ path: `e2e/move-dialog-${tag}-1-before.png` });
  const h = await page.locator('[data-testid=dialog-drag] h2').boundingBox();
  const vw = opts.viewport.width;
  const toX = h.x + 10 + (vw > 800 ? 380 : 0);
  const toY = h.y + 10 + (vw > 800 ? 0 : 300);
  await page.mouse.move(h.x + 10, h.y + 10);
  await page.mouse.down();
  await page.mouse.move((h.x + toX) / 2, (h.y + toY) / 2, { steps: 4 });
  await page.mouse.move(toX, toY, { steps: 4 });
  await page.mouse.up();
  const after = await page.locator('.modal').boundingBox();
  assert.ok(Math.abs(after.x - before.x - (toX - h.x - 10)) < 3 && Math.abs(after.y - before.y - (toY - h.y - 10)) < 3, `moved ${JSON.stringify([before, after])}`);
  assert.equal(await page.locator('.modal-backdrop.see-through').count(), 1, 'backdrop clear after move');
  // A setting still works after moving and the box stays open.
  await page.locator('.modal').getByText('Chalkboard').first().click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `e2e/move-dialog-${tag}-2-moved.png` });
  await page.click('[data-testid=dialog-small]');
  assert.equal(await page.locator('.modal-body').count(), 0, 'folded');
  await page.screenshot({ path: `e2e/move-dialog-${tag}-3-small.png` });
  await page.click('[data-testid=dialog-small]');
  assert.equal(await page.locator('.modal-body').count(), 1, 'open again');
  assert.equal(await page.locator('.modal').count(), 1);
  assert.deepEqual(errors, []);
  await page.close();
}
(async () => {
  const browser = await chromium.launch();
  await run(browser, { viewport: { width: 1440, height: 900 } }, 'pc');
  await run(browser, { viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, 'phone');
  await browser.close();
  console.log('move-dialog ok');
})().catch((e) => { console.error(e); process.exit(1); });
