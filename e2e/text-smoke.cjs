/** Text tool + pattern fill smoke test: click with T → type → shapes with holes → pattern fill → undo. */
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
  await page.waitForSelector('.workspace');
  await page.waitForTimeout(400);

  // Text tool: click on the artboard opens the dialog.
  await page.keyboard.press('t');
  const ws = await page.locator('.workspace').boundingBox();
  const s = await page.evaluate(() => window.prodraw.viewStore.getState().toScreen({ x: 300, y: 300 }));
  await page.mouse.click(ws.x + s.x, ws.y + s.y);
  await page.waitForSelector('.text-input');
  await page.fill('.text-input', 'Hello');
  await page.click('[data-testid=add-text]');
  await page.waitForSelector('.text-input', { state: 'detached', timeout: 15000 });

  const info = await page.evaluate(() => {
    const d = window.prodraw.documentStore.getState().doc;
    const objs = Object.values(d.objects);
    return { n: objs.length, holes: objs.filter((o) => o.geometry.holes?.length).length, minX: Math.min(...objs.map((o) => o.transform.x)) };
  });
  console.log('text', info);
  assert.ok(info.n >= 4, 'letters became shapes');
  assert.ok(info.holes >= 1, '"o" keeps its hole');

  // Pattern fill through the properties panel.
  await page.keyboard.press('v');
  await page.keyboard.press('Control+a');
  await page.waitForTimeout(150);
  await page.selectOption('.paint-editor select >> nth=0', 'pattern');
  await page.waitForTimeout(150);
  await page.selectOption('.paint-editor select >> nth=1', 'stars');
  await page.waitForTimeout(200);
  const pat = await page.evaluate(() => {
    const d = window.prodraw.documentStore.getState().doc;
    const objs = Object.values(d.objects);
    return { kinds: [...new Set(objs.map((o) => o.fill.kind))], pattern: objs[0].fill.pattern, defs: document.querySelectorAll('.workspace pattern').length };
  });
  console.log('pattern', pat);
  assert.deepEqual(pat.kinds, ['pattern']);
  assert.equal(pat.pattern, 'stars');
  assert.ok(pat.defs >= 1, 'pattern rendered as SVG pattern');
  await page.locator('.workspace').screenshot({ path: 'e2e/text.png' });

  // Coming-later options are clearly disabled.
  const disabled = await page.evaluate(() => [...document.querySelectorAll('.paint-editor option[disabled]')].map((o) => o.textContent));
  assert.ok(disabled.every((t) => /coming later/.test(t)));

  // Undo the pattern change in one step.
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(150);
  const after = await page.evaluate(() => [...new Set(Object.values(window.prodraw.documentStore.getState().doc.objects).map((o) => o.fill.kind))]);
  assert.deepEqual(after, ['solid']);

  assert.deepEqual(errors, []);
  console.log('errors', errors);
  console.log('TEXT OK');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
