/** Reveal smoke test: cover layer, recorded reveal strokes, undo, timeline replay, persistence. */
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
  // Pixel of the canvas currently shown for the reveal cover (live surface or replay).
  const px = (x, y) => page.evaluate(([x, y]) => { const c = document.querySelector('.layer-raster[data-reveal] canvas'); if (!c) return null; return Array.from(c.getContext('2d').getImageData(x, y, 1, 1).data); }, [x, y]);
  const cover = () => page.evaluate(() => { const d = window.prodraw.documentStore.getState().doc; const id = d.layerOrder.find((l) => d.layers[l].type === 'mask'); return id ? { strokes: d.layers[id].reveal.strokes.length, duration: d.timeline.duration } : null; });
  const mode = () => page.evaluate(() => document.querySelector('.layer-raster[data-reveal]')?.dataset.reveal);
  const drag = async (x0, y0, x1, y1, n = 12) => { let [x, y] = await at(x0, y0); await page.mouse.move(x, y); await page.mouse.down(); for (let i = 1; i <= n; i++) { [x, y] = await at(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n); await page.mouse.move(x, y); await page.waitForTimeout(15); } await page.mouse.up(); };

  // Artwork: a filled rectangle.
  await page.evaluate(() => window.prodraw.toolStore.setState({ fill: { kind: 'solid', color: '#ff0000' } }));
  await page.keyboard.press('u'); await page.click('text=Rectangle');
  let [x, y] = await at(300, 300); await page.mouse.move(x, y); await page.mouse.down(); [x, y] = await at(1500, 800); await page.mouse.move(x, y, { steps: 4 }); await page.mouse.up();

  // Reveal tool auto-creates a white cover.
  await page.keyboard.press('r');
  await drag(400, 400, 1400, 400);
  await page.waitForTimeout(250);
  await drag(400, 700, 1400, 700);
  let c = await cover(); console.log('cover', c); assert.equal(c.strokes, 2);
  assert.equal(await mode(), 'live');
  let p = await px(900, 400); console.log('revealed', p); assert.ok(p[3] < 40, 'stroke erased the cover');
  p = await px(900, 550); console.log('still covered', p); assert.ok(p[3] > 240 && p[0] > 240);

  // Undo removes the pixels and the recorded stroke together.
  await page.keyboard.press('Control+z');
  c = await cover(); assert.equal(c.strokes, 1);
  p = await px(900, 700); assert.ok(p[3] > 240, 'undo restored cover');
  await page.keyboard.press('Control+Shift+z');
  c = await cover(); assert.equal(c.strokes, 2);

  // Scrub: at the very start the cover is whole, at the end it matches the live cover.
  await page.evaluate(() => window.prodraw.animationStore.getState().setTime(0.01));
  await page.waitForTimeout(100);
  assert.equal(await mode(), 'replay');
  p = await px(900, 400); console.log('t≈0', p); assert.ok(p[3] > 240, 'cover is whole at the start');
  await page.evaluate(() => window.prodraw.animationStore.getState().setTime(window.prodraw.documentStore.getState().doc.timeline.duration));
  await page.waitForTimeout(100);
  p = await px(900, 400); console.log('t=end row1', p); assert.ok(p[3] < 40);
  p = await px(900, 700); console.log('t=end row2', p); assert.ok(p[3] < 40);
  // Mid-way through the first stroke only its start is revealed.
  await page.evaluate(() => window.prodraw.animationStore.getState().setTime(0.6));
  await page.waitForTimeout(100);
  const a = await px(450, 400), b = await px(1350, 400);
  console.log('mid stroke start/end', a, b); assert.ok(a[3] < 40 && b[3] > 240);

  // Playback runs without errors; stop returns to the live cover.
  await page.click('button[title="Play (Space)"]'); await page.waitForTimeout(600);
  await page.click('button[title="Stop"]'); await page.waitForTimeout(100);
  assert.equal(await mode(), 'live');
  assert.ok((await page.locator('.reveal-block').count()) === 2);

  // Persistence.
  await page.keyboard.press('Control+s'); await page.waitForTimeout(800);
  await page.screenshot({ path: 'e2e/reveal.png' });
  await page.reload(); await page.waitForSelector('.workspace'); await page.waitForTimeout(1200);
  c = await cover(); console.log('after reload', c); assert.equal(c.strokes, 2);
  p = await px(900, 400); assert.ok(p[3] < 40);
  p = await px(900, 550); assert.ok(p[3] > 240);
  console.log('errors', JSON.stringify(errors)); assert.deepEqual(errors, []);
  console.log('REVEAL OK');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
