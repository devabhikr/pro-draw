/**
 * Matching sides: trace the test butterfly, turn on "↔ Matching sides" in the
 * Draw & colour panel, and check that each wing part's twin on the other side is
 * coloured straight after it with the same colour (no new trip to the colours),
 * and that turning it off brings the old order back.
 * Saves e2e/mirror-panel.png. DEMO=1 also exports e2e/mirror-off.mp4 and e2e/mirror-on.mp4.
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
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
  const svg = fs.readFileSync(path.join(__dirname, 'fixtures/cartoon-butterfly.svg'), 'utf8');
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
  await page.setInputFiles('[data-testid=import-image]', { name: 'butterfly.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });
  await page.waitForTimeout(800);
  await page.click('text=Trace image…');
  await page.waitForFunction(() => /Create [1-9]/.test(document.querySelector('.modal footer .btn.primary')?.textContent || ''), null, { timeout: 30000 });
  await page.click('.modal footer .btn.primary');
  await page.waitForTimeout(400);

  // Colour steps of the colour layer, in time order, with their colour and centre.
  const steps = () =>
    page.evaluate(() => {
      const { documentStore, drawAnim } = window.prodraw;
      const d = documentStore.getState().doc;
      const l = d.layerOrder.map((id) => d.layers[id]).find((l) => l.drawAnim && l.drawAnim.palette);
      return drawAnim
        .drawSchedule(d, l)
        .items.filter((i) => i.fillEnd > i.fillStart && !i.ink)
        .sort((a, b) => a.pickStart - b.pickStart)
        .map((i) => {
          const o = d.objects[i.objectId];
          const xs = drawAnim.objectRings(o)[0].pts.map((p) => p.x);
          return { id: i.objectId, colour: o.fill.color, trip: +(i.fillStart - i.pickStart).toFixed(2), x: (Math.min(...xs) + Math.max(...xs)) / 2, end: i.fillEnd };
        });
    });
  const colourLayer = await page.evaluate(() => {
    const { documentStore, selectionStore } = window.prodraw;
    const d = documentStore.getState().doc;
    const id = d.layerOrder.find((id) => d.layers[id].drawAnim?.palette);
    selectionStore.setState({ activeLayerId: id });
    return id;
  });
  assert.ok(colourLayer, 'colour layer');
  await page.waitForTimeout(300);
  const off = await steps();
  const btn = page.locator('[data-testid=mirror-order]');
  await btn.scrollIntoViewIfNeeded();
  assert.match(await btn.textContent(), /OFF/);
  await btn.click();
  await page.waitForTimeout(300);
  assert.match(await btn.textContent(), /ON/);
  const on = await steps();
  await page.screenshot({ path: 'e2e/mirror-panel.png' });
  const mid = (Math.min(...off.map((x) => x.x)) + Math.max(...off.map((x) => x.x))) / 2;
  const show = (s) => s.map((x) => `${x.colour}${x.x < mid - 10 ? 'L' : x.x > mid + 10 ? 'R' : 'M'}${x.trip ? '' : '*'}`).join(' ');
  console.log('off:', show(off));
  console.log('on: ', show(on));
  // Count colour changes: matching sides should need fewer new colours.
  const changes = (s) => s.filter((x, i) => i && x.colour !== s[i - 1].colour).length;
  console.log('colour changes off', changes(off), 'on', changes(on), 'length', off.at(-1).end.toFixed(1), '->', on.at(-1).end.toFixed(1));
  assert.equal(on.length, off.length, 'same shapes');
  let pairs = 0;
  for (let i = 1; i < on.length; i++) {
    const a = on[i - 1];
    const b = on[i];
    if (b.trip === 0) {
      pairs++;
      assert.equal(a.colour, b.colour, 'twin has the same colour');
      assert.ok((a.x - mid) * (b.x - mid) < 0, 'twin is on the other side');
    }
  }
  assert.ok(pairs >= 4, `at least 4 pairs (got ${pairs})`);
  assert.ok(changes(on) <= changes(off), 'no more colour changes than before');

  if (process.env.DEMO) {
    // Quicker drawing and colouring so the demo is short.
    await page.evaluate(() => {
      const { documentStore } = window.prodraw;
      documentStore.getState().apply('fast', (d) => {
        const layers = { ...d.layers };
        for (const id of d.layerOrder) if (layers[id].drawAnim) layers[id] = { ...layers[id], drawAnim: { ...layers[id].drawAnim, drawSpeed: 2400, maxDraw: 0.45, minDraw: 0.12, fillDuration: 0.9, fillSpeed: undefined, partPause: 0.2, pickDuration: 0.6, gap: 0.05, startAt: 0.3 } };
        return { ...d, layers };
      });
    });
    for (const mode of ['on', 'off']) {
      if (mode === 'off') await btn.click();
      await page.waitForTimeout(200);
      await page.evaluate(() => {
        const { documentStore, drawAnim } = window.prodraw;
        const d = documentStore.getState().doc;
        let total = 0;
        for (const id of d.layerOrder) if (d.layers[id].drawAnim) total = Math.max(total, drawAnim.drawSchedule(d, d.layers[id]).total);
        documentStore.getState().apply('len', (x) => ({ ...x, timeline: { ...x.timeline, duration: total + 1.5 } }));
      });
      const mp4Ok = await page.evaluate(async () => typeof VideoEncoder !== 'undefined' && (await VideoEncoder.isConfigSupported({ codec: 'avc1.640028', width: 1280, height: 720, avc: { format: 'avc' } })).supported);
      const type = mp4Ok ? 'mp4' : 'webm';
      await page.click('button:has-text("Export video")');
      await page.waitForSelector('[data-testid=export-video]');
      await page.selectOption('label:has-text("Resolution") select', '720');
      await page.selectOption('label:has-text("File type") select', type);
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 600000 }), page.click('[data-testid=export-video]')]);
      fs.copyFileSync(await dl.path(), `e2e/mirror-${mode}.${type}`);
      console.log('demo', `e2e/mirror-${mode}.${type}`);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
    }
  } else {
    await btn.click();
  }
  await page.waitForTimeout(200);
  assert.match(await btn.textContent(), /OFF/);
  assert.deepEqual((await steps()).map((x) => x.id), off.map((x) => x.id), 'off again gives the old order');

  assert.deepEqual(errors, []);
  console.log('mirror smoke: OK');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
