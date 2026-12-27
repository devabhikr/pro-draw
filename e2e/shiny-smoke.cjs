/**
 * Shiny textures: on a phone, trace the test house, pick a shiny sample next to the
 * colours, tap a shape, and check the live view, the video frame and the SVG.
 * Saves e2e/shiny-*.png.
 */
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ ...devices['Pixel 7'] })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(BASE);
  await page.waitForSelector('.app.mobile .workspace');
  await page.waitForTimeout(400);
  const svg = fs.readFileSync(path.join(__dirname, 'fixtures/cartoon-house.svg'), 'utf8');
  const b64 = await page.evaluate(async (svg) => {
    const im = new Image();
    im.src = 'data:image/svg+xml;base64,' + btoa(svg);
    await im.decode();
    const c = document.createElement('canvas');
    c.width = 800;
    c.height = 800;
    c.getContext('2d').drawImage(im, 0, 0);
    return c.toDataURL('image/png').split(',')[1];
  }, svg);
  await page.setInputFiles('[data-testid=import-image]', { name: 'house.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });
  await page.waitForTimeout(800);
  await page.click('[aria-label="Trace image into editable shapes"], [title="Trace image into editable shapes"]');
  await page.waitForFunction(() => /Create [1-9]/.test(document.querySelector('.modal footer .btn.primary')?.textContent || ''), null, { timeout: 30000 });
  await page.click('.modal footer .btn.primary');
  await page.waitForTimeout(400);
  // Fill tool on the Colours layer.
  await page.evaluate(() => {
    const { documentStore, toolStore, selectionStore } = window.prodraw;
    const d = documentStore.getState().doc;
    selectionStore.setState({ objectIds: [], activeLayerId: d.layerOrder.find((id) => /^Colours/.test(d.layers[id].name)) });
    toolStore.getState().setActive('fill');
  });
  const chips = page.locator('.tool-options .shiny-chip');
  await chips.first().waitFor();
  assert.equal(await chips.count(), 10);
  const fill = () => page.evaluate(() => window.prodraw.toolStore.getState().fill);

  // Rainbow has its own colours: a colour tap goes back to plain. Gold keeps its texture in the new colour.
  await page.tap('.tool-options [data-testid=shiny-rainbow]');
  assert.equal((await fill()).texture, 'rainbow');
  await page.tap('.tool-options [aria-label="Colour #1e63d6"]');
  assert.deepEqual(await fill(), { kind: 'solid', color: '#1e63d6' });
  await page.tap('.tool-options [data-testid=shiny-gold]');
  await page.tap('.tool-options [aria-label="Colour #1e63d6"]');
  assert.equal((await fill()).texture, 'gold');
  assert.equal((await fill()).color, '#1e63d6');

  await page.tap('.tool-options [data-testid=shiny-glitterfade]');
  await page.screenshot({ path: path.join(__dirname, 'shiny-phone-row.png') });
  const ws = await page.locator('.workspace').boundingBox();
  await page.touchscreen.tap(ws.x + ws.width / 2, ws.y + ws.height / 2);
  await page.waitForTimeout(400);
  const used = await page.evaluate(() => Object.values(window.prodraw.documentStore.getState().doc.objects).filter((o) => o.fill.kind === 'texture').map((o) => [o.id, o.fill.texture]));
  assert.equal(used.length, 1, 'the tapped shape is coloured');
  assert.equal(used[0][1], 'glitterfade');
  const live = await page.evaluate(() => [...document.querySelectorAll('.workspace pattern image')].map((i) => i.getAttribute('href')));
  assert.ok(live.length && live.every((h) => h.startsWith('blob:')), 'the live view shows the texture');
  await page.screenshot({ path: path.join(__dirname, 'shiny-phone.png') });

  // Every texture gives a grainy (not flat) picture in a video frame.
  const spread = await page.evaluate(async (id) => {
    const { documentStore, renderComposite } = window.prodraw;
    const doc = documentStore.getState().doc;
    const out = {};
    for (const texture of ['glitterfade', 'metal', 'rainbow', 'bronze', 'gems', 'holo', 'shimmer', 'cream', 'gloss', 'gold']) {
      const o = { ...doc.objects[id], fill: { kind: 'texture', texture, color: '#4488cc', scale: 1, strength: 1 } };
      const c = await renderComposite({ ...doc, objects: { ...doc.objects, [id]: o } }, { time: 9999, noCache: true });
      const flat = await renderComposite({ ...doc, objects: { ...doc.objects, [id]: { ...o, fill: { ...o.fill, strength: 0 } } } }, { time: 9999, noCache: true });
      const a = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      const b = flat.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 12) n++;
      out[texture] = n;
    }
    return out;
  }, used[0][0]);
  console.log('grainy pixels', JSON.stringify(spread));
  for (const [t, n] of Object.entries(spread)) assert.ok(n > 800, `${t} shows in the video frame`);

  assert.deepEqual(errors, []);
  console.log('shiny smoke: OK');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
