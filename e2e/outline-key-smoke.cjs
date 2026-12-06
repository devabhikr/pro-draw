/**
 * "Trace by outline colours" smoke test: New → Trace AI picture by outline colours,
 * pick a picture whose parts have red / orange / yellow / green / blue outlines, check
 * the parts list, create, and check the Lines and Colours layers draw part by part.
 * Set OUTLINE_IMG to try your own AI picture.
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
const IMG = process.env.OUTLINE_IMG || path.join(__dirname, 'fixtures', 'outline-key-cat.jpg');
const SHOTS = process.env.SHOTS || '/tmp';
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(BASE);
  await page.waitForSelector('.workspace');
  await page.waitForTimeout(400);

  await page.getByTestId('new-button').click();
  await page.getByTestId('new-outline-key').click();
  const prompt = await page.getByTestId('outline-key-prompt').inputValue();
  assert.match(prompt, /part 1 = red #FF0000/);
  await page.getByTestId('outline-key-subject').fill('a happy dog');
  assert.match(await page.getByTestId('outline-key-prompt').inputValue(), /a happy dog/);
  await page.getByTestId('outline-key-input').setInputFiles(IMG);
  await page.waitForSelector('[data-testid=outline-key-parts] li', { timeout: 30000 });
  await page.waitForTimeout(300);
  const parts = await page.$$eval('[data-testid=outline-key-parts] li', (els) => els.map((e) => e.textContent.trim()));
  console.log('parts:', parts);
  await page.screenshot({ path: path.join(SHOTS, 'outline-key-dialog.png') });
  if (!process.env.OUTLINE_IMG) {
    for (const name of ['Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Black']) assert.ok(parts.some((p) => p.startsWith(name)), `part ${name} found`);
    assert.ok(parts.findIndex((p) => p.startsWith('Red')) < parts.findIndex((p) => p.startsWith('Orange')));
  }
  await page.getByTestId('outline-key-create').click();
  await page.waitForTimeout(500);

  // Layer names and the draw order of the Lines layer, read from the layer panel.
  const layers = await page.$$eval('.layer-name', (els) => els.map((e) => e.textContent.trim()));
  console.log('layers:', layers.slice(0, 6));
  assert.ok(layers.some((l) => /Lines/.test(l)), 'Lines layer');
  assert.ok(layers.some((l) => /Colours/.test(l)), 'Colours layer');
  await page.screenshot({ path: path.join(SHOTS, 'outline-key-created.png') });
  // The Lines layer is active: its drawing order follows the part colours.
  const order = (await page.evaluate(() => document.body.innerText)).match(/(Red|Orange|Yellow|Green|Sky blue|Blue|Purple|Pink|Black) part line \d+/g) || [];
  // The page shows the names twice (draw order list, then the layer list): keep the first time each shows.
  order.splice(0, order.length, ...new Set(order));
  console.log('line order:', order.join(', '));
  if (!process.env.OUTLINE_IMG) {
    const rank = ['Red', 'Orange', 'Yellow', 'Green', 'Sky blue', 'Blue', 'Purple', 'Pink', 'Black'];
    const ks = order.map((o) => rank.findIndex((r) => o.startsWith(r + ' ')));
    assert.ok(ks.length > 4, 'order list shows the lines');
    assert.deepEqual(ks, ks.slice().sort((a, b) => a - b), 'lines drawn in part order');
  }
  // Play a little: the first part (red body) is drawn first.
  await page.keyboard.press('Space');
  await page.waitForTimeout(2500);
  await page.screenshot({ path: path.join(SHOTS, 'outline-key-playing.png') });
  await page.keyboard.press('Space');
  assert.deepEqual(errors, []);
  console.log('outline-key smoke OK');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
