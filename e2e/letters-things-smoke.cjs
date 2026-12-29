/**
 * Letter videos, "Things to draw": one thing is ticked, its steps can be renamed and get new words,
 * another thing can be used instead, and "Add your own" opens on "Step by step".
 * PHONE=1 runs it on a phone. SHOTS=dir saves screenshots, OUT=file keeps the video.
 */
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
const SHOTS = process.env.SHOTS || '';

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...(process.env.PHONE ? devices['Pixel 7'] : { viewport: { width: 1366, height: 768 } }), acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const shot = (n) => SHOTS && page.screenshot({ path: path.join(SHOTS, `${n}.png`) });
  const lv = page.getByTestId('letters-studio');
  const items = page.getByTestId('letters-item');
  const pixels = () => page.getByTestId('letters-canvas').evaluate((c) => c.toDataURL('image/jpeg', 0.5));
  const seek = (t) =>
    page.locator('.lv-play input').evaluate((el, t) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, t);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, t);

  await page.goto(BASE);
  await page.waitForSelector('.workspace');
  await page.click('[aria-label^="Letter videos"]');
  await page.waitForSelector('[data-testid=letters-canvas]');
  await lv.getByRole('tab', { name: 'Things to draw' }).click();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid=letters-item]').length === 6);
  assert.equal(await lv.locator('.lv-item input:checked').count(), 1);
  assert.equal(await page.getByTestId('letters-voices').count(), 0, 'every voice is ready');
  await shot('things-1-open');

  // A new name for step 1 is seen on the page, with no new voice needed.
  await seek(4);
  await page.waitForTimeout(200);
  const before = await pixels();
  await page.getByTestId('letters-step-name-1').fill('अंडा');
  await page.waitForTimeout(200);
  assert.notEqual(await pixels(), before);
  assert.equal(await page.getByTestId('letters-voices').count(), 0);
  // New words need one.
  await page.getByTestId('letters-line-step1').locator('textarea').fill('पहले एक अंडा।');
  assert.match(await page.getByTestId('letters-voices').textContent(), /1 line needs a voice/);
  await lv.getByLabel('Undo').click();
  assert.equal(await page.getByTestId('letters-voices').count(), 0);

  // The car instead of the mango.
  await items.nth(0).locator('input[type=checkbox]').uncheck();
  await items.nth(3).locator('input[type=checkbox]').check();
  await items.nth(3).locator('.lv-item-main').click();
  assert.equal(await page.getByTestId('letters-voices').count(), 0);
  await seek(await page.locator('.lv-play input').getAttribute('max'));
  await page.waitForTimeout(200);
  await shot('things-2-all-steps');

  await page.getByTestId('letters-own').click();
  assert.equal(await page.getByRole('button', { name: 'Step by step' }).getAttribute('aria-pressed'), 'true');
  assert.equal(await page.getByTestId('own-letter').count(), 0);
  await shot('things-3-own');
  await page.getByLabel('Close this box').click();

  if (process.env.OUT) {
    await lv.locator('.lv-side').getByRole('tab', { name: 'Export' }).click();
    const [file] = await Promise.all([page.waitForEvent('download', { timeout: 300000 }), page.getByTestId('letters-export').click()]);
    await file.saveAs(process.env.OUT);
  }
  assert.deepEqual(errors, []);
  await browser.close();
  console.log(`letters-things-smoke OK${process.env.PHONE ? ' (phone)' : ''}`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
